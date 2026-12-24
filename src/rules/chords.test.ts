import { test } from "node:test";
import assert from "node:assert/strict";
import { chordRules as checks } from "./chords.ts";
import { withSeverities } from "./severity.ts";
import { defaults } from "./settings.ts";
import { amazingGrace } from "./fixtures/amazing-grace.ts";
import type { Finding } from "./types.ts";

// With the default severities, as the checker shows them.
const chordRules = (...args: Parameters<typeof checks>) =>
  withSeverities(checks(...args), {});

const base = amazingGrace.arrangements[0]!;
const check = (chordChart: string) =>
  chordRules({ ...base, chordChart }, defaults);
const strip = ({ marks: _marks, ...f }: Finding) => f;
const find = (findings: Finding[], rule: string) => {
  const f = findings.find((f) => f.rule === rule);
  return f && strip(f);
};
// The text each mark covers, as the editor shows it.
const marked = (chordChart: string, rule: string) =>
  (check(chordChart).find((f: Finding) => f.rule === rule)?.marks ?? []).map(
    (m) => chordChart.split(/\r?\n/)[m.line]!.slice(m.start, m.end),
  );
const status = (chordChart: string, rule: string) =>
  find(check(chordChart), rule)?.status;

test("songs without chords only get the repeat marker and direction rules", () => {
  assert.deepEqual(
    chordRules(base, defaults).map((f) => f.rule),
    ["ruleRepeatMarkers", "ruleDirections"],
  );
  assert.deepEqual(
    check("VERSE\nA mighty fortress (x2)\n(To Chorus)").map(strip),
    [
      { rule: "ruleRepeatMarkers", status: "error", details: ["(x2)"] },
      { rule: "ruleDirections", status: "error", details: ["(To Chorus)"] },
    ],
  );
});

test("a line with only chords gets brackets", () => {
  assert.deepEqual(
    find(check("VERSE\nC G/B Am F#m\nHeer U bent goed"), "ruleChordBrackets"),
    { rule: "ruleChordBrackets", status: "warning", details: ["C G/B Am F#m"] },
  );
  assert.equal(
    status("VERSE\n[C] [G] [Am]\nHeer U bent goed", "ruleChordBrackets"),
    "pass",
  );
});

test("an indented chord line is found, sharps and flats in the bass too", () => {
  assert.deepEqual(
    find(check("VERSE\n  D/F# Eb/Bb\nHeer U bent goed"), "ruleChordBrackets"),
    { rule: "ruleChordBrackets", status: "warning", details: ["D/F# Eb/Bb"] },
  );
});

test("one chord like [Am] in the lyrics is enough to check the chords", () => {
  assert.equal(
    status("INTRO\n\nVERSE\n[Am]Heer U bent goed", "ruleChordSections"),
    "warning",
  );
});

test("chords before the first header don't stop the check", () => {
  assert.equal(
    status("[C] [G]\n\nINTRO\n[C]\n\nVERSE\n[C]Heer", "ruleChordSections"),
    "pass",
  );
});

test("an intro, instrumental or outro has chords, and may have lyrics too", () => {
  assert.equal(
    status("INTRO\n[C] [G]\n\nVERSE\n[C]Heer U bent goed", "ruleChordSections"),
    "pass",
  );
  assert.deepEqual(
    find(check("INTRO\n\nVERSE\n[C]Heer\n\nOUTRO\nAmen"), "ruleChordSections"),
    {
      rule: "ruleChordSections",
      status: "warning",
      details: ["INTRO", "OUTRO"],
    },
  );
  for (const outro of ["[C] [G]\nAmen", "[C]Amen", "C G\nAmen"]) {
    assert.equal(
      status(`VERSE\n[C]Heer\n\nOUTRO\n${outro}`, "ruleChordSections"),
      "pass",
      outro,
    );
  }
});

test("repeat markers, directions and canon dashes", () => {
  for (const marker of [
    "(x2)",
    "( x 12 )",
    "(3x)",
    "( 12 × )",
    "2x",
    "12 x",
    "x2",
    "× 12",
  ]) {
    assert.deepEqual(
      find(check(`VERSE\n[C]Heer ${marker} goed`), "ruleRepeatMarkers"),
      { rule: "ruleRepeatMarkers", status: "error", details: [marker] },
    );
  }
  for (const line of ["[C]Heer U bent goed", "[C]Max 2 of 3 xylofoons"]) {
    assert.equal(status("VERSE\n" + line, "ruleRepeatMarkers"), "pass", line);
  }
  assert.deepEqual(
    find(
      check("VERSE\n[C]Heer (To Chorus)\n[G]Amen (to verse 2)"),
      "ruleDirections",
    ),
    {
      rule: "ruleDirections",
      status: "error",
      details: ["(To Chorus)", "(to verse 2)"],
    },
  );
  assert.equal(status("VERSE\n[C]Heer (zacht)", "ruleDirections"), "pass");
  assert.equal(status("VERSE\n(1) - [C]Heer", "ruleCanonDash"), "warning");
  assert.equal(status("VERSE\n(1) . [C]Heer", "ruleCanonDash"), "pass");
});

test("directions to any section, in English and Dutch", () => {
  for (const direction of [
    "(Naar Outro)",
    "(naar refrein 2)",
    "(Terug naar Couplet 1)",
    "(Herhaal Refrein)",
    "(Herhaling)",
    "(To Pre-Chorus)",
    "(To Prechorus)",
    "(Back to Interlude)",
    "(Go to Ending)",
    "(Repeat)",
    "(Repeat 2)",
    "( Repeat Chorus )",
  ]) {
    assert.deepEqual(
      find(check(`VERSE\nHeer U bent goed. ${direction}`), "ruleDirections"),
      { rule: "ruleDirections", status: "error", details: [direction] },
    );
  }
  for (const sung of [
    "(naar huis)",
    "(to You)",
    "(naar Jezus 2)",
    "Naar Outro",
    "(ik ga naar Outro)",
  ]) {
    assert.equal(status(`VERSE\nHeer ${sung}`, "ruleDirections"), "pass", sung);
  }
});

test("bar marks and time signatures belong to a chord line", () => {
  const chart =
    "INTRO\n[|] [Bb]    [Gm]    [|] [Eb]    [Cm7]    (2/4)[|]\n[|] [Fsus]   (12/8)[|] [Bb]   [|]\n\nVERSE 1\nIn de [Bb]kerstnacht";
  assert.equal(status(chart, "ruleChordSections"), "pass");
  assert.equal(status(chart, "ruleChordBrackets"), "pass");
});

test("marks point at the chord lines, headers and markers", () => {
  assert.deepEqual(marked("VERSE\nC G/B Am\n[C]Heer", "ruleChordBrackets"), [
    "C G/B Am",
  ]);
  assert.deepEqual(marked("INTRO\n\nVERSE\n[C]Heer", "ruleChordSections"), [
    "INTRO",
  ]);
  assert.deepEqual(
    marked("VERSE\n[C]Heer (x2)\n(To Chorus)", "ruleRepeatMarkers"),
    ["(x2)"],
  );
  assert.deepEqual(
    marked("VERSE\n[C]Heer (x2)\n(To Chorus)", "ruleDirections"),
    ["(To Chorus)"],
  );
  assert.deepEqual(marked("VERSE\n(1) - [C]Heer", "ruleCanonDash"), ["(1) -"]);
});
