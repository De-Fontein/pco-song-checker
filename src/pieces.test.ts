import { test } from "node:test";
import assert from "node:assert/strict";
import { changedRange, pieces } from "./pieces.ts";
import type { Finding } from "./rules/types.ts";

const text = "VERSE\nHeer, U bent goed en trouw\n\n\nAmen";
const long: Finding = {
  rule: "ruleLineLength",
  status: "error",
  marks: [{ line: 1, start: 0, end: 26 }],
};
const pronoun: Finding = {
  rule: "ruleDeityPronouns",
  status: "info",
  marks: [{ line: 1, start: 6, end: 7 }],
};
const empty: Finding = {
  rule: "ruleEmptyLines",
  status: "warning",
  marks: [{ line: 3, start: 0, end: 0 }],
};
const stale: Finding = {
  rule: "ruleDivineNames",
  status: "warning",
  marks: [
    { line: 1, start: 0, end: 27 }, // one past the end of its line
    { line: 4, start: 0, end: 9 },
    { line: 9, start: 0, end: 1 },
  ],
};
const show = (t: string, fs: Finding[]) =>
  pieces(t, fs).map((p) => [
    t.slice(p.start, p.end),
    p.findings.map((f) => f.rule).join("+"),
  ]);

test("overlapping marks split the text, worst finding first", () => {
  assert.deepEqual(show(text, [pronoun, long]), [
    ["VERSE\n", ""],
    ["Heer, ", "ruleLineLength"],
    ["U", "ruleLineLength+ruleDeityPronouns"],
    [" bent goed en trouw", "ruleLineLength"],
    ["\n\n\nAmen", ""],
  ]);
});

test("an empty line gets an empty piece, marks past the text are dropped", () => {
  assert.deepEqual(show(text, [empty, stale]), [
    ["VERSE\nHeer, U bent goed en trouw\n\n", ""],
    ["", "ruleEmptyLines"],
    ["\nAmen", ""],
  ]);
});

test("changedRange replaces only what changed, and applying it gives the new text", () => {
  const cases: [string, string, [number, number, string]][] = [
    ["aa", "a", [1, 2, ""]], // repeated letters: the last one goes
    ["Heer goed", "Heer zo goed", [5, 5, "zo "]],
    ["VERSE\nLa  \nLi", "VERSE\nLa\nLi", [8, 10, ""]],
    ["Heer", "heer", [0, 1, "h"]],
    ["same", "same", [4, 4, ""]],
    ["", "new", [0, 0, "new"]],
  ];
  for (const [old, next, [start, end, inserted]] of cases) {
    const r = changedRange(old, next);
    assert.deepEqual(
      [r.start, r.end, r.inserted],
      [start, end, inserted],
      `${JSON.stringify(old)} -> ${JSON.stringify(next)}`,
    );
    assert.equal(old.slice(0, r.start) + r.inserted + old.slice(r.end), next);
  }
});
