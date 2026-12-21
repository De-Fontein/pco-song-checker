// Writes src/propresenter/template.ts from ProPresenter's protobuf definitions and one song saved by ProPresenter.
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
const hasLyrics = (cue) =>
  /CocoaLigature0 [^\\]/.test(
    cue.actions[0].slide.presentation.base_slide.elements[0].element.text
      .rtf_data,
  );
const cue = structuredClone(song.cues.find(hasLyrics));
const element =
  cue.actions[0].slide.presentation.base_slide.elements[0].element;
const rtf = element.text.rtf_data;
const rtfHead = rtf.slice(
  0,
  rtf.indexOf("\\CocoaLigature0 ") + "\\CocoaLigature0 ".length,
);
// The style only: no lyrics or IDs of the song it came from. cueOf fills the gaps in, so these placeholders
// stand where its parameters go.
const withUuid = (message, placeholder) => ({
  ...message,
  uuid: { string: placeholder },
});
const action = cue.actions[0];
const baseSlide = action.slide.presentation.base_slide;
element.text.rtf_data = "@rtf";
element.text.attributes.custom_attributes[0].range = { end: "@length" };
baseSlide.elements[0].element = withUuid(element, "@ids.element");
action.slide.presentation.base_slide = withUuid(baseSlide, "@ids.slide");
cue.actions[0] = withUuid(action, "@ids.action");
const cueTemplate = withUuid(cue, "@ids.cue");

const groupColours = Object.fromEntries(
  song.cue_groups.map((g) => [g.group.name, g.group.color]),
);

// Only the messages and fields a generated presentation uses, so the extension carries a small table.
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
walk(song, presentationType);
for (const name of ["selected_arrangement", "ccli"]) {
  use(presentationType, name);
}
for (const name of [
  "author",
  "song_title",
  "publisher",
  "copyright_year",
  "song_number",
]) {
  use(root.lookupType("rv.data.Presentation.CCLI"), name);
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

// protobufjs skips fields the definitions lack. The song must encode back byte for byte, or the template would
// silently miss part of ProPresenter's style.
if (!songBytes.equals(encode(song, "Presentation", schema))) {
  throw new Error(`${songFile} doesn't encode back byte for byte`);
}

// JSON drops the sign of -0, which ProPresenter wrote and the encoder should write back.
const literal = (v) =>
  JSON.stringify(
    v,
    (_, x) => (Object.is(x, -0) ? "__minus_zero__" : x),
    2,
  ).replaceAll('"__minus_zero__"', "-0");
// The placeholders become the parameters of cueOf.
const cueLiteral = literal(cueTemplate)
  .replaceAll('"@ids.', "ids.")
  .replace(/ids\.(\w+)"/g, "ids.$1")
  .replaceAll('"@rtf"', "rtf")
  .replaceAll('"@length"', "length");
const style = `export const schema: Schema = ${literal(schema)};

export const rtfHead = ${literal(rtfHead)};

export const applicationInfo: Message = ${literal(song.application_info)};

export const chordChart: Message = ${literal(song.chord_chart)};

export const timeline: Message = ${literal(song.timeline)};

export const groupColours: Record<string, Message> = ${literal(groupColours)};

export function cueOf(
  ids: { cue: string; action: string; slide: string; element: string },
  rtf: string,
  length: number,
): Message {
  return ${cueLiteral};
}
`;
process.stdout
  .write(`// Generated by scripts/propresenter-template.mjs from ProPresenter's protobuf definitions and a song saved by
// ProPresenter ${song.application_info.application_version.major_version}.${song.application_info.application_version.minor_version}. Don't edit by hand: run the script again.
import type { Message, Schema } from "./proto.ts";

// A hash of everything below, part of each fingerprint: a new template makes every attached file out of date.
export const styleHash = "${createHash("sha256").update(style).digest("hex").slice(0, 16)}";

${style}`);
