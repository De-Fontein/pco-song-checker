// UTF-8 by hand, because Apps Script has no TextEncoder or TextDecoder and the mailer shares this code.

export function utf8Bytes(text: string): number[] {
  const out: number[] = [];
  for (const char of text) {
    const code = char.codePointAt(0)!;
    // A lone surrogate becomes U+FFFD, as TextEncoder does.
    const point = code >= 0xd800 && code <= 0xdfff ? 0xfffd : code;
    if (point < 0x80) {
      out.push(point);
    } else if (point < 0x800) {
      out.push(0xc0 | (point >> 6), 0x80 | (point & 0x3f));
    } else if (point < 0x10000) {
      out.push(
        0xe0 | (point >> 12),
        0x80 | ((point >> 6) & 0x3f),
        0x80 | (point & 0x3f),
      );
    } else {
      out.push(
        0xf0 | (point >> 18),
        0x80 | ((point >> 12) & 0x3f),
        0x80 | ((point >> 6) & 0x3f),
        0x80 | (point & 0x3f),
      );
    }
  }
  return out;
}

// How many bytes a sequence starting with this byte has; 0 when it can't start one.
function sequenceLength(first: number): number {
  if (first < 0x80) {
    return 1;
  }
  if (first >> 5 === 0b110) {
    return 2;
  }
  if (first >> 4 === 0b1110) {
    return 3;
  }
  if (first >> 3 === 0b11110) {
    return 4;
  }
  return 0;
}

const continuation = (byte: number | undefined) =>
  byte !== undefined && (byte & 0xc0) === 0x80;

// Like TextDecoder: a byte order mark at the start goes, a broken sequence becomes U+FFFD.
export function utf8Text(bytes: Uint8Array): string {
  let at = bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf ? 3 : 0;
  let out = "";
  while (at < bytes.length) {
    const first = bytes[at]!;
    const length = sequenceLength(first);
    const rest = bytes.subarray(at + 1, at + length);
    if (
      length === 0 ||
      rest.length !== length - 1 ||
      !rest.every((b) => continuation(b))
    ) {
      out += "\uFFFD";
      at += 1;
      continue;
    }
    let point = length === 1 ? first : first & (0xff >> (length + 1));
    for (const b of rest) {
      point = (point << 6) | (b & 0x3f);
    }
    out += point > 0x10ffff ? "\uFFFD" : String.fromCodePoint(point);
    at += length;
  }
  return out;
}
