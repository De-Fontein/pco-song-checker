// Writes the templates of the slides from ProPresenter's protobuf definitions and songs saved by ProPresenter.
// Run it again when a ProPresenter update changes the file format or De Fontein changes the slide style.
// What a presentation holds besides its slides, from any song:
//   node scripts/propresenter-template.mjs <ProPresenter7-Proto/autogen-proto> <song.pro> > src/propresenter/template.ts
// With --slide the slides themselves, from a song with English and Dutch boxes on each slide:
//   node scripts/propresenter-template.mjs --slide <autogen-proto> <EN-NL.pro> > src/propresenter/slide-template.ts
// The definitions are reverse engineered: https://github.com/greyshirtguy/ProPresenter7-Proto
import { createHash } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import protobuf from "protobufjs";
import { encode } from "../src/propresenter/proto.ts";

const forSlide = process.argv[2] === "--slide";
const [protoDir, songFile] = process.argv.slice(forSlide ? 3 : 2);
if (!protoDir || !songFile) {
  console.error(
    "usage: node scripts/propresenter-template.mjs [--slide] <autogen-proto dir> <song.pro>",
  );
  process.exit(1);
}

// keepCase: the field names as ProPresenter's definitions spell them, which the template and slides.ts use.
const root = new protobuf.Root()
  .loadSync(
    readdirSync(protoDir)
      .filter((f) => f.endsWith(".proto"))
      .map((f) => join(protoDir, f)),
    { keepCase: true },
  )
  .resolveAll();

const kindOf = (field) => {
  if (field.map) {
    throw new Error(`map fields are not supported (${field.fullName})`);
  }
  if (field.resolvedType) {
    return field.resolvedType instanceof protobuf.Type ? "message" : "varint";
  }
  if (["int32", "int64", "uint32", "uint64"].includes(field.type)) {
    return "varint";
  }
  if (["double", "float", "bool", "string", "bytes"].includes(field.type)) {
    return field.type;
  }
  throw new Error(`unsupported type ${field.type} (${field.fullName})`);
};

// Plain data as the encoder takes it, in field number order: enums and 64-bit numbers as numbers, bytes as a
// string of byte values. protobufjs puts empty lists on every message, which the file doesn't hold.
function plain(message, type) {
  const out = {};
  for (const field of [...type.fieldsArray].sort((a, b) => a.id - b.id)) {
    const value = message[field.name];
    if (
      !Object.hasOwn(message, field.name) ||
      (field.repeated && !value.length)
    ) {
      continue;
    }
    const one = (v) =>
      kindOf(field) === "message"
        ? plain(v, field.resolvedType)
        : field.bytes
          ? Buffer.from(v).toString("latin1")
          : field.long
            ? v.toNumber()
            : v;
    out[field.name] = field.repeated ? value.map(one) : one(value);
  }
  return out;
}

const songBytes = readFileSync(songFile);
const presentationType = root.lookupType("rv.data.Presentation");
const song = plain(presentationType.decode(songBytes), presentationType);
const elementsOf = (cue) =>
  cue.actions[0].slide.presentation.base_slide.elements;

function presentationTemplate() {
  const usedMessage = { ...song };
  delete usedMessage.cues;
  const groupColours = Object.fromEntries(
    song.cue_groups.map((g) => [g.group.name, g.group.color]),
  );
  const { major_version, minor_version } =
    song.application_info.application_version;
  return {
    usedMessage,
    source: `scripts/propresenter-template.mjs from ProPresenter's protobuf definitions and a song saved by
// ProPresenter ${major_version}.${minor_version}`,
    hashName: "styleHash",
    write: (schema) => `export const schema: Schema = ${schema};

export const applicationInfo: Message = ${literal(song.application_info)};

export const chordChart: Message = ${literal(song.chord_chart)};

export const timeline: Message = ${literal(song.timeline)};

export const groupColours: Record<string, Message> = ${literal(groupColours)};
`,
  };
}

// A run of RTF control words, which ends where a paragraph's text starts.
const controlWords = /^(\\[a-zA-Z]+-?\d* ?)+/;

// A text box whose lines are paragraphs: its header up to the first line's text, and what goes between two
// lines ("\par" and the next paragraph's style).
function paragraphStyleOf(rtf) {
  const first = rtf.indexOf("\\pard");
  const next = rtf.indexOf("\\par\\pard") + "\\par".length;
  return {
    head: rtf.slice(0, first) + rtf.slice(first).match(controlWords)[0],
    separator: `\\par${rtf.slice(next).match(controlWords)[0]}`,
  };
}

// What ProPresenter notes for each line of a text box besides its range: the font. Taken from the box, not from the
// sample's lines: its English lines named a regular font in a bold box, and ProPresenter then showed them regular.
function lineAttributeOf(element) {
  const originalFont = { ...element.text.attributes.font };
  delete originalFont.size;
  return { original_font: originalFont };
}

// A slide and its two text boxes, one above the other, each line a paragraph. The style only: no lyrics, names or
// IDs of the song it came from. Placeholders stand where the functions' parameters go.
function slideTemplate() {
  // The presenter's slides also hold a full-screen background image. Left out: the file only points to it in that
  // computer's media folder.
  const textBoxesOf = (cue) =>
    elementsOf(cue).filter((e) => !e.element.fill.media);
  // A slide with two lines in each box: its RTF shows what goes between two lines.
  const twoLines = (cue) =>
    textBoxesOf(cue).length === 2 &&
    textBoxesOf(cue).every((e) =>
      e.element.text.rtf_data.includes("\\par\\pard"),
    );
  const cue = structuredClone(song.cues.find(twoLines));
  delete cue.name;
  const boxes = textBoxesOf(cue).sort(
    (a, b) => a.element.bounds.origin.y - b.element.bounds.origin.y,
  );
  const action = cue.actions[0];
  const baseSlide = action.slide.presentation.base_slide;
  baseSlide.elements = boxes;
  const usedMessage = { cues: [structuredClone(cue)] };

  const [upperStyle, lowerStyle] = boxes.map(({ element }) => ({
    ...paragraphStyleOf(element.text.rtf_data),
    lineAttribute: lineAttributeOf(element),
  }));
  for (const { element } of boxes) {
    element.uuid = { string: "@uuid" };
    element.name = "@name";
    element.text.rtf_data = "@text.rtf";
    element.text.attributes.custom_attributes = "@text.lineAttributes";
  }
  const [upperBox, lowerBox] = boxes;
  baseSlide.elements = "@boxes";
  baseSlide.uuid = { string: "@ids.slide" };
  action.uuid = { string: "@ids.action" };
  cue.uuid = { string: "@ids.cue" };

  return {
    usedMessage,
    source: `scripts/propresenter-template.mjs --slide from ProPresenter's protobuf definitions and a song with
// English and Dutch boxes on each slide`,
    hashName: "slideStyleHash",
    write: (schema) => `export const slideSchema: Schema = ${schema};

export type BoxText = { rtf: string; lineAttributes: Message[] };

export const upperStyle = ${literal(upperStyle)};

export const lowerStyle = ${literal(lowerStyle)};

export function upperBoxOf(uuid: string, name: string, text: BoxText): Message {
  return ${withParameters(upperBox)};
}

export function lowerBoxOf(uuid: string, name: string, text: BoxText): Message {
  return ${withParameters(lowerBox)};
}

export function cueOf(
  ids: { cue: string; action: string; slide: string },
  boxes: Message[],
): Message {
  return ${withParameters(cue)};
}
`,
  };
}

const template = forSlide ? slideTemplate() : presentationTemplate();

// Only the messages and fields that a presentation uses, so the extension carries a small table.
function schemaOf(presentation, extraFields = []) {
  const used = new Map();
  const use = (type, name) => {
    const f = type.fields[name];
    if (!f) {
      throw new Error(`no field ${name} in ${type.fullName}`);
    }
    (used.get(type) ?? used.set(type, new Map()).get(type)).set(name, f);
    return f;
  };
  function walk(value, type) {
    if (!used.has(type)) {
      used.set(type, new Map());
    }
    for (const [name, v] of Object.entries(value)) {
      const f = use(type, name);
      if (kindOf(f) === "message") {
        for (const item of f.repeated ? v : [v]) {
          walk(item, f.resolvedType);
        }
      }
    }
  }
  walk(presentation, presentationType);
  for (const [type, name] of extraFields) {
    use(root.lookupType(type), name);
  }

  const short = (type) => type.fullName.replace(/^\.rv\.data\./, "");
  const schema = {};
  for (const [type, fields] of [...used].sort(([a], [b]) =>
    a.fullName.localeCompare(b.fullName),
  )) {
    schema[short(type)] = Object.fromEntries(
      [...fields.values()]
        .sort((a, b) => a.id - b.id)
        .map((f) => {
          const kind = kindOf(f);
          const entry = [
            f.id,
            kind,
            kind === "message" ? short(f.resolvedType) : "",
          ];
          return [f.name, f.repeated ? [...entry, true] : entry];
        }),
    );
  }
  return schema;
}

// What slides.ts fills in itself, so the sample song may lack it.
const filledIn = [
  ["rv.data.Presentation", "selected_arrangement"],
  ["rv.data.Presentation", "ccli"],
  ...["author", "song_title", "publisher", "copyright_year", "song_number"].map(
    (name) => ["rv.data.Presentation.CCLI", name],
  ),
];
const schema = schemaOf(template.usedMessage, forSlide ? [] : filledIn);

// protobufjs skips fields the definitions lack. The song must encode back byte for byte, or the template would
// silently miss part of ProPresenter's style.
if (!songBytes.equals(encode(song, "Presentation", schemaOf(song)))) {
  throw new Error(`${songFile} doesn't encode back byte for byte`);
}

// JSON drops the sign of -0, which ProPresenter wrote and the encoder should write back.
function literal(v) {
  return JSON.stringify(
    v,
    (_, x) => (Object.is(x, -0) ? "__minus_zero__" : x),
    2,
  ).replaceAll('"__minus_zero__"', "-0");
}

// "@ids.cue" in the template becomes ids.cue in the code.
function withParameters(v) {
  return literal(v).replace(/"@([\w.]+)"/g, "$1");
}

const style = template.write(literal(schema));
const hash = createHash("sha256").update(style).digest("hex").slice(0, 16);
process.stdout
  .write(`// Generated by ${template.source}. Don't edit by hand: run the script again.
import type { Message, Schema } from "./proto.ts";

// A hash of everything below, part of each fingerprint: a new template makes every attached file out of date.
export const ${template.hashName} = "${hash}";

${style}`);
