import { test } from "node:test";
import assert from "node:assert/strict";
import { utf8Bytes, utf8Text } from "./utf8.ts";

const samples = [
  "Komt",
  "één geëerd naïef reünie",
  "Ça va — “quotes”",
  "🙏 emoji",
  "\u200E",
];

test("text becomes the same bytes as TextEncoder gives", () => {
  for (const text of samples) {
    assert.deepEqual(utf8Bytes(text), [...new TextEncoder().encode(text)]);
  }
});

test("bytes become the same text as TextDecoder gives", () => {
  for (const text of samples) {
    assert.equal(utf8Text(new TextEncoder().encode(text)), text);
  }
});

test("a byte order mark at the start goes", () => {
  assert.equal(utf8Text(new Uint8Array([0xef, 0xbb, 0xbf, 0x41])), "A");
});

test("a broken sequence becomes U+FFFD, like TextDecoder", () => {
  const broken = new Uint8Array([0x41, 0xc3, 0x42, 0xff]);
  assert.equal(utf8Text(broken), new TextDecoder().decode(broken));
});

test("a lone surrogate is written as U+FFFD, like TextEncoder", () => {
  assert.deepEqual(utf8Bytes("\uD800"), [
    ...new TextEncoder().encode("\uD800"),
  ]);
});
