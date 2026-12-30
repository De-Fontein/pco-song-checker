import { test } from "node:test";
import assert from "node:assert/strict";
import { checkSong } from "./check.ts";
import { fixes } from "./fixes.ts";
import { defaults } from "./settings.ts";
import type { RuleId } from "./severity.ts";
import { amazingGrace } from "./fixtures/amazing-grace.ts";

const song = (chordChart: string, taal = "Nederlands") => ({
  ...amazingGrace,
  taal,
  arrangements: [{ ...amazingGrace.arrangements[0]!, chordChart }],
});
const findingOf = (chordChart: string, rule: RuleId) =>
  checkSong(song(chordChart)).arrangements[0]!.findings.find(
    (f) => f.rule === rule,
  )!;
// Runs the fix the way the button does, and checks that the rule passes afterwards.
function fix(chordChart: string, rule: RuleId) {
  const fixed = fixes[rule]!(chordChart, findingOf(chordChart, rule), defaults);
  assert.equal(
    findingOf(fixed, rule).status,
    "pass",
    `${rule} still fails on:\n${fixed}`,
  );
  return fixed;
}

test("the blank line between a header and its lyrics goes, an empty section stays", () => {
  assert.equal(
    fix(
      "VERSE 1\n\nEen\nTwee\n\nINTRO\n\nVERSE 2\n\n\nDrie",
      "ruleHeaderBlankLine",
    ),
    "VERSE 1\nEen\nTwee\n\nINTRO\n\nVERSE 2\nDrie",
  );
});

test("trailing spaces are removed", () => {
  assert.equal(
    fix("VERSE \nHeer U bent goed  \nen trouw\t", "ruleTrailingSpaces"),
    "VERSE\nHeer U bent goed\nen trouw",
  );
});

test("several empty lines become one, and a header with one blank line stays an empty slide", () => {
  assert.equal(
    fix(
      "INTRO\n\nVERSE\nHeer U bent goed\n\n\n\nCHORUS\nHalleluja",
      "ruleEmptyLines",
    ),
    "INTRO\n\nVERSE\nHeer U bent goed\n\nCHORUS\nHalleluja",
  );
});

test("curly quotes, tabs and non-breaking spaces become plain, emoji go", () => {
  assert.equal(
    fix(
      "VERSE\n‘Heer’ “zegt”\tU\xa0bent 🙌 goed\nliefde ❤️\n👨‍👩‍👧 samen",
      "ruleSpecialCharacters",
    ),
    "VERSE\n'Heer' \"zegt\" U bent goed\nliefde\nsamen",
  );
});

test("repeat markers go; a line with only a marker goes without leaving two blank lines", () => {
  assert.equal(
    fix(
      "VERSE\nHeer (x2) U bent goed 2x\nen trouw\n\n(x2)\n\nCHORUS\nHalleluja",
      "ruleRepeatMarkers",
    ),
    "VERSE\nHeer U bent goed\nen trouw\n\nCHORUS\nHalleluja",
  );
});

test("directions go", () => {
  assert.equal(
    fix(
      "VERSE\nHeer U bent goed\n(To Chorus)\n\nCHORUS\nHalleluja. (Naar Outro)",
      "ruleDirections",
    ),
    "VERSE\nHeer U bent goed\n\nCHORUS\nHalleluja.",
  );
});

test("names of God get their capitals, also with a chord inside", () => {
  assert.equal(
    fix("VERSE\nde HEER is goed, jezus\nheilige [G]geest", "ruleDivineNames"),
    "VERSE\nde Heer is goed, Jezus\nHeilige [G]Geest",
  );
  assert.equal(
    fix("VERSE\nde HEERE is goed\nde [G]heere", "ruleDivineNames"),
    "VERSE\nde Heere is goed\nde [G]Heere",
  );
});

test("a line with only chords gets brackets", () => {
  assert.equal(
    fix(
      "VERSE\nC G/B [Am] (4/4) [|] F#m\nHeer U bent [C]goed",
      "ruleChordBrackets",
    ),
    "VERSE\n[C] [G/B] [Am] (4/4) [|] [F#m]\nHeer U bent [C]goed",
  );
});

test("a canon dash becomes a dot", () => {
  assert.equal(
    fix(
      "VERSE\n[C]Heer U bent goed\n(1) - Halleluja\n(2)- Amen",
      "ruleCanonDash",
    ),
    "VERSE\n[C]Heer U bent goed\n(1) . Halleluja\n(2) . Amen",
  );
});

test("fix headers translates, uppercases and numbers, and keeps empty slides", () => {
  const chart =
    "Couplet\nHeer U bent goed\n\nrefrein 1\nHalleluja\n\ncouplet\nen trouw\n\nPre-Chorus\nZing\n\nTussenspel\n\nSlot\nAmen";
  const fixed =
    "VERSE 1\nHeer U bent goed\n\nCHORUS\nHalleluja\n\nVERSE 2\nen trouw\n\nPRECHORUS\nZing\n\nINSTRUMENTAL\n\nOUTRO\nAmen";
  for (const rule of [
    "ruleHeaderLabels",
    "ruleHeaderRepeated",
    "ruleHeaderSingleNumber",
  ] as const) {
    assert.equal(fix(chart, rule), fixed);
  }
});

test("numbers already set in a repeated header stay when none is missing", () => {
  assert.equal(
    fixes.ruleHeaderLabels!(
      "verse 2\nHeer\n\nverse 1\nGoed",
      findingOf("verse 2\nHeer\n\nverse 1\nGoed", "ruleHeaderLabels"),
      defaults,
    ),
    "VERSE 2\nHeer\n\nVERSE 1\nGoed",
  );
});

test("a number used twice is renumbered", () => {
  assert.equal(
    fix("VERSE 1\nHeer\n\nVERSE 1\nGoed", "ruleHeaderRepeated"),
    "VERSE 1\nHeer\n\nVERSE 2\nGoed",
  );
});

test("a repeated header with only some numbers is renumbered", () => {
  assert.equal(
    fix("VERSE\nHeer\n\nVERSE 2\nGoed", "ruleHeaderRepeated"),
    "VERSE 1\nHeer\n\nVERSE 2\nGoed",
  );
});
