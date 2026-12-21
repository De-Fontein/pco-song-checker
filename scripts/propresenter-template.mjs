// Writes src/propresenter/template.ts from ProPresenter's protobuf definitions and one song saved by ProPresenter.
// Run it again when a ProPresenter update changes the file format or De Fontein changes the slide style:
//   node scripts/propresenter-template.mjs <ProPresenter7-Proto/autogen-proto> <song.pro> > src/propresenter/template.ts
// The definitions are reverse engineered: https://github.com/greyshirtguy/ProPresenter7-Proto
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

const [protoDir, songFile] = process.argv.slice(2);
if (!protoDir || !songFile) {
  console.error(
    "usage: node scripts/propresenter-template.mjs <autogen-proto dir> <song.pro>",
  );
  process.exit(1);
}

const messages = new Map(); // full name -> { fields: Map<number, field> }
const enums = new Set();
const scalars = new Set([
  "double",
  "float",
  "int32",
  "int64",
  "uint32",
  "uint64",
  "sint32",
  "sint64",
  "fixed32",
  "fixed64",
  "sfixed32",
  "sfixed64",
  "bool",
  "string",
  "bytes",
]);

function parseFile(src) {
  const t =
    src
      .replace(/\/\/.*$/gm, "")
      .replace(/\/\*[\s\S]*?\*\//g, "")
      .match(/"(?:[^"\\]|\\.)*"|[A-Za-z_.][\w.]*|-?\d+|[{}()<>=;,[\]]/g) ?? [];
  let i = 0;
  let pkg = "";
  const skipStatement = () => {
    let depth = 0;
    while (i < t.length) {
      const x = t[i++];
      if (x === "{") {
        depth++;
      }
      if (x === "}" && --depth <= 0) {
        return;
      }
      if (x === ";" && depth === 0) {
        return;
      }
    }
  };
  const parseEnum = (scope) => {
    enums.add(`${scope}.${t[i++]}`);
    skipStatement();
  };
  const parseBody = (msg, full) => {
    while (t[i] !== "}") {
      const x = t[i];
      if (x === "message") {
        i++;
        parseMessage(full);
        continue;
      }
      if (x === "enum") {
        i++;
        parseEnum(full);
        continue;
      }
      if (["option", "reserved", "extensions", ";"].includes(x)) {
        skipStatement();
        continue;
      }
      if (x === "oneof") {
        i += 3;
        parseBody(msg, full);
        i++;
        continue;
      }
      let repeated = false;
      if (x === "repeated") {
        repeated = true;
        i++;
      } else if (x === "optional") {
        i++;
      }
      if (t[i] === "map") {
        throw new Error(`map fields are not supported (${full})`);
      }
      const type = t[i++];
      const name = t[i++];
      i++;
      const num = Number(t[i++]);
      while (t[i] !== ";") {
        i++;
      }
      i++;
      msg.raw.push({ name, type, num, repeated, scope: full });
    }
  };
  const parseMessage = (scope) => {
    const full = `${scope}.${t[i++]}`;
    const msg = { raw: [], fields: new Map() };
    messages.set(full, msg);
    i++;
    parseBody(msg, full);
    i++;
  };
  while (i < t.length) {
    const x = t[i];
    if (x === "package") {
      pkg = `.${t[i + 1]}`;
      i += 3;
      continue;
    }
    if (x === "message") {
      i++;
      parseMessage(pkg);
      continue;
    }
    if (x === "enum") {
      i++;
      parseEnum(pkg);
      continue;
    }
    skipStatement();
  }
}

function resolve(type, scope) {
  if (scalars.has(type) || type.startsWith(".")) {
    return type;
  }
  for (let s = scope; ; s = s.slice(0, s.lastIndexOf("."))) {
    const candidate = `${s}.${type}`;
    if (messages.has(candidate) || enums.has(candidate)) {
      return candidate;
    }
    if (!s) {
      return type;
    }
  }
}

for (const f of readdirSync(protoDir).filter((f) => f.endsWith(".proto"))) {
  parseFile(readFileSync(join(protoDir, f), "utf8"));
}
for (const msg of messages.values()) {
  for (const r of msg.raw) {
    msg.fields.set(r.num, {
      name: r.name,
      num: r.num,
      type: resolve(r.type, r.scope),
      repeated: r.repeated,
    });
  }
}

const kindOf = (type) => {
  if (enums.has(type)) {
    return "varint";
  }
  if (["int32", "int64", "uint32", "uint64"].includes(type)) {
    return "varint";
  }
  if (["double", "float", "bool", "string", "bytes"].includes(type)) {
    return type;
  }
  if (messages.has(type)) {
    return "message";
  }
  throw new Error(`unsupported type ${type}`);
};

function readVarint(buf, pos) {
  let result = 0n;
  for (let shift = 0n; ; shift += 7n) {
    const b = buf[pos++];
    result |= BigInt(b & 0x7f) << shift;
    if (!(b & 0x80)) {
      return [result, pos];
    }
  }
}

// Decodes with every enum as its number, as the encoder writes it.
function decode(buf, type) {
  const msg = messages.get(type);
  const out = {};
  for (let pos = 0; pos < buf.length;) {
    let key;
    [key, pos] = readVarint(buf, pos);
    const f = msg.fields.get(Number(key >> 3n));
    const wire = Number(key & 7n);
    if (!f) {
      throw new Error(`unknown field ${key >> 3n} in ${type}`);
    }
    let value;
    if (wire === 0) {
      let v;
      [v, pos] = readVarint(buf, pos);
      value = f.type === "bool" ? v === 1n : Number(v);
    } else if (wire === 1) {
      value = buf.readDoubleLE(pos);
      pos += 8;
    } else if (wire === 5) {
      value = buf.readFloatLE(pos);
      pos += 4;
    } else {
      let len;
      [len, pos] = readVarint(buf, pos);
      const bytes = buf.subarray(pos, pos + Number(len));
      pos += Number(len);
      if (f.type === "string") {
        value = bytes.toString("utf8");
      } else if (f.type === "bytes") {
        value = bytes.toString("latin1");
      } else if (kindOf(f.type) === "message") {
        value = decode(bytes, f.type);
      } else {
        throw new Error(`packed ${f.type} in ${type} is not supported`);
      }
    }
    if (f.repeated) {
      (out[f.name] ??= []).push(value);
    } else {
      out[f.name] = value;
    }
  }
  return out;
}

const song = decode(readFileSync(songFile), ".rv.data.Presentation");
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
  const f = [...messages.get(type).fields.values()].find(
    (x) => x.name === name,
  );
  if (!f) {
    throw new Error(`no field ${name} in ${type}`);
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
    if (kindOf(f.type) === "message") {
      for (const item of f.repeated ? v : [v]) {
        walk(item, f.type);
      }
    }
  }
}
walk(song, ".rv.data.Presentation");
for (const name of ["selected_arrangement", "ccli"]) {
  use(".rv.data.Presentation", name);
}
for (const name of [
  "author",
  "song_title",
  "publisher",
  "copyright_year",
  "song_number",
]) {
  use(".rv.data.Presentation.CCLI", name);
}

const short = (type) => type.replace(/^\.rv\.data\./, "");
const schema = {};
for (const [type, fields] of [...used].sort(([a], [b]) => a.localeCompare(b))) {
  schema[short(type)] = Object.fromEntries(
    [...fields.values()]
      .sort((a, b) => a.num - b.num)
      .map((f) => {
        const kind = kindOf(f.type);
        const entry = [f.num, kind, kind === "message" ? short(f.type) : ""];
        return [f.name, f.repeated ? [...entry, true] : entry];
      }),
  );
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
process.stdout
  .write(`// Generated by scripts/propresenter-template.mjs from ProPresenter's protobuf definitions and a song saved by
// ProPresenter ${song.application_info.application_version.major_version}.${song.application_info.application_version.minor_version}. Don't edit by hand: run the script again.
import type { Message, Schema } from "./proto.ts";

export const schema: Schema = ${literal(schema)};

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
`);
