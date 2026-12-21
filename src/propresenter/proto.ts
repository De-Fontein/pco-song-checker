// The protobuf wire format, only as far as ProPresenter's .pro files need it. Apps Script has no TextEncoder or
// TextDecoder, so the mailer only uses fieldIn: it never makes slides.

export type Kind =
  "varint" | "bool" | "double" | "float" | "string" | "bytes" | "message";
// Field number, kind, message type (empty for other kinds), repeated.
export type Field = readonly [number, Kind, string, boolean?];
export type Schema = Record<string, Record<string, Field>>;
// A message as plain data: bytes are a string of byte values (RTF is ASCII), enums are numbers.
export type Message = { [field: string]: Value };
export type Value = number | boolean | string | Message | Value[];

// The value under a path of field names and list positions in a decoded message; undefined when the path leads nowhere.
export function valueAt(
  message: Message,
  ...path: (string | number)[]
): Value | undefined {
  let value: Value | undefined = message;
  for (const step of path) {
    if (Array.isArray(value) && typeof step === "number") {
      value = value[step];
    } else if (
      typeof value === "object" &&
      !Array.isArray(value) &&
      typeof step === "string"
    ) {
      value = value[step];
    } else {
      return undefined;
    }
  }
  return value;
}

const wireOf: Record<Kind, number> = {
  varint: 0,
  bool: 0,
  double: 1,
  float: 5,
  string: 2,
  bytes: 2,
  message: 2,
};

function varint(n: number, out: number[]): void {
  let v = BigInt.asUintN(64, BigInt(n));
  do {
    const byte = Number(v & 0x7fn);
    v >>= 7n;
    out.push(v ? byte | 0x80 : byte);
  } while (v);
}

function fixed(bytes: number, write: (view: DataView) => void, out: number[]) {
  const view = new DataView(new ArrayBuffer(bytes));
  write(view);
  out.push(...new Uint8Array(view.buffer));
}

function field(f: Field, value: Value, schema: Schema, out: number[]): void {
  const [num, kind, type] = f;
  varint(num * 8 + wireOf[kind], out);
  switch (kind) {
    case "varint":
      return varint(value as number, out);
    case "bool":
      return varint(value ? 1 : 0, out);
    case "double":
      return fixed(8, (v) => v.setFloat64(0, value as number, true), out);
    case "float":
      return fixed(4, (v) => v.setFloat32(0, value as number, true), out);
  }
  const body =
    kind === "string"
      ? [...new TextEncoder().encode(value as string)]
      : kind === "bytes"
        ? Array.from({ length: (value as string).length }, (_, i) =>
            (value as string).charCodeAt(i),
          )
        : encodeFields(value as Message, type, schema);
  varint(body.length, out);
  out.push(...body);
}

function encodeFields(message: Message, type: string, schema: Schema) {
  const fields = schema[type];
  if (!fields) {
    throw new Error(`No schema for ${type}`);
  }
  const named = Object.entries(message).map(([name, value]) => {
    const f = fields[name];
    if (!f) {
      throw new Error(`No field ${name} in ${type}`);
    }
    return { f, value };
  });
  const out: number[] = [];
  // In field number order, as ProPresenter writes them.
  for (const { f, value } of named.sort((a, b) => a.f[0] - b.f[0])) {
    for (const item of f[3] ? (value as Value[]) : [value]) {
      field(f, item, schema, out);
    }
  }
  return out;
}

export const encode = (message: Message, type: string, schema: Schema) =>
  new Uint8Array(encodeFields(message, type, schema));

// Plain numbers, not BigInt: the mailer reads .pro files too, and Apps Script can't parse BigInt literals. Keys and
// lengths stay far below 2^53; a larger value comes out rounded, as Number() rounded it before.
function readVarint(bytes: Uint8Array, at: number): [number, number] {
  let result = 0;
  for (let scale = 1; ; scale *= 128) {
    const byte = bytes[at++];
    if (byte === undefined) {
      throw new Error("Unexpected end of file");
    }
    result += (byte & 0x7f) * scale;
    if (!(byte & 0x80)) {
      return [result, at];
    }
  }
}

// The body of the first length-delimited field with this number; null when there is none. It skips the other
// fields unread, so one value can come out of a file without decoding its text.
export function fieldIn(bytes: Uint8Array, num: number): Uint8Array | null {
  let at = 0;
  while (at < bytes.length) {
    let key: number;
    [key, at] = readVarint(bytes, at);
    const wire = key & 7;
    if (wire === 0) {
      [, at] = readVarint(bytes, at);
    } else if (wire === 1 || wire === 5) {
      at += wire === 1 ? 8 : 4;
    } else if (wire === 2) {
      let length: number;
      [length, at] = readVarint(bytes, at);
      const end = at + length;
      if (key >>> 3 === num) {
        return bytes.subarray(at, end);
      }
      at = end;
    } else {
      throw new Error(`Unsupported wire type ${wire}`);
    }
  }
  return null;
}

// Fields missing from the schema are skipped, so a file from another ProPresenter version still reads.
export function decode(
  bytes: Uint8Array,
  type: string,
  schema: Schema,
): Message {
  const fields = Object.entries(schema[type] ?? {});
  const out: Message = {};
  let at = 0;
  while (at < bytes.length) {
    let key: number;
    [key, at] = readVarint(bytes, at);
    const num = key >>> 3;
    const wire = key & 7;
    const known = fields.find(([, f]) => f[0] === num);
    let value: Value;
    if (wire === 0) {
      let v: number;
      [v, at] = readVarint(bytes, at);
      value = known?.[1][1] === "bool" ? v === 1 : v;
    } else if (wire === 1 || wire === 5) {
      const size = wire === 1 ? 8 : 4;
      const view = new DataView(bytes.buffer, bytes.byteOffset + at, size);
      value = size === 8 ? view.getFloat64(0, true) : view.getFloat32(0, true);
      at += size;
    } else if (wire === 2) {
      let length: number;
      [length, at] = readVarint(bytes, at);
      const body = bytes.subarray(at, at + length);
      at += length;
      const kind = known?.[1][1];
      value =
        kind === "message"
          ? decode(body, known![1][2], schema)
          : kind === "string"
            ? new TextDecoder().decode(body)
            : String.fromCharCode(...body);
    } else {
      throw new Error(`Unsupported wire type ${wire}`);
    }
    if (!known) {
      continue;
    }
    const [name, f] = known;
    out[name] = f[3] ? [...((out[name] as Value[]) ?? []), value] : value;
  }
  return out;
}
