// Writes src/propresenter/template.ts from ProPresenter's protobuf definitions and one song saved by ProPresenter,
// with an English text box above a Dutch one on its slides.
// Run it again when a ProPresenter update changes the file format or De Fontein changes the slide style:
//   node scripts/propresenter-template.mjs <ProPresenter7-Proto/autogen-proto> <song.pro> > src/propresenter/template.ts
// The definitions are reverse engineered: https://github.com/greyshirtguy/ProPresenter7-Proto
import { createHash } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import protobuf from "protobufjs";
import { encode } from "../src/propresenter/proto.ts";

const [protoDir, songFile] = process.argv.slice(2);
if (!protoDir || !songFile) {
  console.error(
    "usage: node scripts/propresenter-template.mjs <autogen-proto dir> <song.pro>",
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

const slideActionOf = (cue) => cue.actions.find((a) => a.slide?.presentation);
// The presenter's slides also hold a full-screen background image. Left out: the file only points to it in that
// computer's media folder.
const textBoxesOf = (cue) =>
  (slideActionOf(cue)?.slide.presentation.base_slide.elements ?? []).filter(
    (e) => e.element.text && !e.element.fill?.media,
  );
// Its RTF shows what goes between two lines.
const hasTwoLines = (box) => box.element.text.rtf_data.includes("\\par\\pard");

const sampleCue = song.cues.find(
  (cue) => textBoxesOf(cue).length === 2 && textBoxesOf(cue).every(hasTwoLines),
);
if (!sampleCue) {
  throw new Error(
    `${songFile} needs a slide with two text boxes, one above the other, of two lines each`,
  );
}

// The slide's style only: none of the sample's other actions, notes or names.
const boxes = textBoxesOf(sampleCue).sort(
  (a, b) => a.element.bounds.origin.y - b.element.bounds.origin.y,
);
const slideAction = slideActionOf(sampleCue);
const baseSlide = slideAction.slide.presentation.base_slide;
const cueWith = (elements, ids) => {
  const { name: _name, ...cue } = sampleCue;
  return {
    ...cue,
    uuid: { string: ids.cue },
    actions: [
      {
        ...slideAction,
        uuid: { string: ids.action },
        slide: {
          presentation: {
            base_slide: { ...baseSlide, uuid: { string: ids.slide }, elements },
          },
        },
      },
    ],
  };
};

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
const schema = schemaOf(
  { ...song, cues: [cueWith(boxes, { cue: "", action: "", slide: "" })] },
  filledIn,
);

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

// Code that makes the message: "@ids.cue" in it stands for the parameter ids.cue.
const codeOf = (message) => literal(message).replace(/"@([\w.]+)"/g, "$1");

function boxCode(box) {
  const { element } = box;
  const { attributes } = element.text;
  const withText = {
    ...box,
    element: {
      ...element,
      uuid: { string: "@uuid" },
      name: "@name",
      text: {
        ...element.text,
        rtf_data: "@text.rtf",
        attributes: {
          ...attributes,
          custom_attributes: "@text.lineAttributes",
        },
      },
    },
  };
  const { head, separator } = paragraphStyleOf(element.text.rtf_data);
  return `{
  head: ${literal(head)},
  separator: ${literal(separator)},
  lineAttribute: ${literal(lineAttributeOf(element))},
  elementOf: (uuid, name, text) => (${codeOf(withText)}),
}`;
}

const cue = cueWith("@boxes", {
  cue: "@ids.cue",
  action: "@ids.action",
  slide: "@ids.slide",
});
const template = `export const schema: Schema = ${literal(schema)};

export const timeline: Message = ${literal(song.timeline)};

// A text box: the RTF header up to its first line, what goes between two lines, what ProPresenter notes for each
// line besides its range, and the box around the text.
export type Box = {
  head: string;
  separator: string;
  lineAttribute: Message;
  elementOf: (
    uuid: string,
    name: string,
    text: { rtf: string; lineAttributes: Message[] },
  ) => Message;
};

export const upperBox: Box = ${boxCode(boxes[0])};

export const lowerBox: Box = ${boxCode(boxes[1])};

export function cueOf(
  ids: { cue: string; action: string; slide: string },
  boxes: Message[],
): Message {
  return ${codeOf(cue)};
}
`;
const hash = createHash("sha256").update(template).digest("hex").slice(0, 16);
process.stdout
  .write(`// Generated by scripts/propresenter-template.mjs from ProPresenter's protobuf definitions and a song saved by
// ProPresenter. Don't edit by hand: run the script again.
import type { Message, Schema } from "./proto.ts";

// A hash of everything below, part of each fingerprint: a new template makes every attached file out of date.
export const styleHash = "${hash}";

${template}`);
