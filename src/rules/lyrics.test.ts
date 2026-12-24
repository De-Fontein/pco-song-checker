import { test } from "node:test";
import assert from "node:assert/strict";
import { linesOf, lyricsOf, sungText } from "./chart.ts";
import { lyricsRules as checks } from "./lyrics.ts";
import { withSeverities } from "./severity.ts";
import { defaults } from "./settings.ts";
import { amazingGrace } from "./fixtures/amazing-grace.ts";
import type { Finding, Song } from "./types.ts";

// With the default severities, as the checker shows them.
const lyricsRules = (...args: Parameters<typeof checks>) =>
  withSeverities(checks(...args), {});

const base = amazingGrace.arrangements[0]!;
const dutch: Partial<Song> = { taal: "Nederlands" };
const check = (chordChart: string, song: Partial<Song> = dutch) =>
  lyricsRules({ ...base, chordChart }, { ...amazingGrace, ...song }, defaults);
const strip = ({ marks: _marks, ...f }: Finding) => f;
const find = (findings: Finding[], rule: string) => {
  const f = findings.find((f) => f.rule === rule);
  return f && strip(f);
};
// The text each mark covers, as the editor shows it.
const marked = (chordChart: string, rule: string, ...rest: any[]) =>
  (
    check(chordChart, ...rest).find((f: Finding) => f.rule === rule)?.marks ??
    []
  ).map((m) => chordChart.split(/\r?\n/)[m.line]!.slice(m.start, m.end));
const status = (chordChart: string, rule: string, song?: Partial<Song>) =>
  find(check(chordChart, song), rule)?.status;

test("empty lyrics only report that", () => {
  assert.deepEqual(check(" \r\n "), [
    { rule: "ruleLyricsNotEmpty", status: "error" },
  ]);
});

test("a song without headers is an error", () => {
  assert.equal(
    status("Heer, U bent goed\nU bent trouw", "ruleHeadersPresent"),
    "error",
  );
});

test("headers are English PCS labels in capitals", () => {
  assert.equal(
    status("VERSE 1\nLa\n\nPOST-CHORUS\nLa", "ruleHeaderLabels"),
    "pass",
  );
  const finding = find(
    check("Couplet 1\nLa\n\nRefrein\nLa\n\nVerse 2\nLa\n\nPRE-CHORUS\nLa"),
    "ruleHeaderLabels",
  );
  assert.deepEqual(finding, {
    rule: "ruleHeaderLabels",
    status: "error",
    details: ["Couplet 1", "Refrein", "Verse 2", "PRE-CHORUS"],
  });
});

test("repeated headers need numbers, a single one has none", () => {
  assert.deepEqual(
    find(check("VERSE\nLa\n\nVERSE\nLi"), "ruleHeaderRepeated"),
    { rule: "ruleHeaderRepeated", status: "error", details: ["VERSE"] },
  );
  assert.equal(
    status("VERSE 1\nLa\n\nVERSE 2\nLi", "ruleHeaderRepeated"),
    "pass",
  );
  assert.deepEqual(
    find(check("VERSE 1\nLa\n\nVERSE 1\nLi"), "ruleHeaderRepeated"),
    { rule: "ruleHeaderRepeated", status: "error", details: ["VERSE"] },
    "the same number twice",
  );
  assert.equal(
    status("VERSE\nLa\n\nVERSE 2\nLi", "ruleHeaderRepeated"),
    "error",
    "one of them without a number",
  );
  assert.deepEqual(
    find(check("VERSE 1\nLa\n\nCHORUS\nLi"), "ruleHeaderSingleNumber"),
    { rule: "ruleHeaderSingleNumber", status: "warning", details: ["VERSE 1"] },
  );
});

test("identical lyrics under different headers are pointed out", () => {
  const chart =
    "VERSE 1\nLa la\n\nCHORUS\nHeer, U bent goed\n\nVERSE 2\nLi li\n\nTAG\nHeer, U bent goed";
  assert.deepEqual(find(check(chart), "ruleDuplicateSections"), {
    rule: "ruleDuplicateSections",
    status: "warning",
    details: ["CHORUS = TAG"],
  });
  assert.equal(
    status("CHORUS\nHeer\n\nCHORUS\nHeer", "ruleDuplicateSections"),
    "pass",
    "the same header twice is ruleHeaderRepeated's business",
  );
});

test("blocks have at most 4 lines in Dutch and 2 in other languages", () => {
  const four = "VERSE\nEen\nTwee\nDrie\nVier";
  assert.equal(status(four, "ruleBlockLines"), "pass");
  assert.equal(status(four, "ruleBlockLines", { taal: null }), "pass");
  assert.deepEqual(find(check(four + "\nVijf"), "ruleBlockLines"), {
    rule: "ruleBlockLines",
    status: "error",
    details: ["VERSE: Een"],
  });
  assert.equal(
    status("VERSE\nOne\nTwo", "ruleBlockLines", { taal: "Engels" }),
    "pass",
  );
  assert.equal(
    status("VERSE\nOne\nTwo\nThree", "ruleBlockLines", { taal: "Overig" }),
    "error",
  );
});

test("a header followed by a blank line is an intentional empty slide", () => {
  const findings = check("INTRO\n\nVERSE\nEen\nTwee");
  assert.ok(
    findings.every((f) => f.status === "pass"),
    JSON.stringify(findings),
  );
});

test("a blank line between a header and its lyrics is a warning", () => {
  assert.deepEqual(find(check("VERSE 1\n\nEen\nTwee"), "ruleHeaderBlankLine"), {
    rule: "ruleHeaderBlankLine",
    status: "warning",
    details: ["VERSE 1"],
  });
  assert.deepEqual(marked("VERSE 1\n\n\nEen", "ruleHeaderBlankLine"), ["", ""]);
  assert.equal(
    status("VERSE\n\n[C] [G]\nEen", "ruleHeaderBlankLine"),
    "warning",
    "a chord-only line is no lyrics",
  );
  for (const chart of [
    "INTRO\n\nVERSE\nEen",
    "VERSE\nEen\n\nOUTRO\n",
    "INTRO\n\n[C] [G] [C]\n\nVERSE\nEen",
    "VERSE\nEen\n\nTwee",
  ]) {
    assert.equal(status(chart, "ruleHeaderBlankLine"), "pass", chart);
  }
});

test("lines over 44 characters: a warning, an error of its own in a full block", () => {
  const long = "Dit is een regel die net iets te lang is, ja!"; // 45 characters
  const both = (chart: string) => [
    status(chart, "ruleLineLength"),
    status(chart, "ruleLineLengthFull"),
  ];
  assert.deepEqual(both("VERSE\nKort\n" + long), ["warning", "pass"]);
  const full = "VERSE\nEen\nTwee\nDrie\n" + long;
  assert.deepEqual(both(full), ["pass", "error"]);
  assert.deepEqual(find(check(full), "ruleLineLengthFull"), {
    rule: "ruleLineLengthFull",
    status: "error",
    details: [long],
  });
  const mixed = `VERSE\n${long}\n\nEen\nTwee\nDrie\n${long.toUpperCase()}`;
  assert.deepEqual(marked(mixed, "ruleLineLength"), [long]);
  assert.deepEqual(marked(mixed, "ruleLineLengthFull"), [long.toUpperCase()]);
  assert.deepEqual(both("VERSE\n" + long.slice(0, 44)), ["pass", "pass"]);
});

test("trailing spaces, several empty lines, special characters", () => {
  assert.equal(status("VERSE\nEen \nTwee", "ruleTrailingSpaces"), "warning");
  assert.equal(
    status("VERSE\r\nEen \r\nTwee", "ruleTrailingSpaces"),
    "warning",
    "a space before CRLF",
  );
  assert.equal(status("VERSE\nEen\n\n\nTwee", "ruleEmptyLines"), "warning");
  for (const text of [
    "Zij zei “ja”",
    "Het is God’s tijd",
    "Een\tTwee",
    "Een\xa0Twee",
    "Halleluja 🙌",
  ]) {
    assert.equal(
      status("VERSE\n" + text, "ruleSpecialCharacters"),
      "warning",
      text,
    );
  }
  assert.equal(
    status("VERSE\nHet is God's tijd", "ruleSpecialCharacters"),
    "pass",
  );
});

test("a dash with spaces around it is a warning, a hyphen inside a word is fine", () => {
  assert.deepEqual(
    find(check("VERSE\nHal - le - lu - ja\nEen"), "ruleLooseDash"),
    {
      rule: "ruleLooseDash",
      status: "warning",
      details: ["Hal - le - lu - ja"],
    },
  );
  assert.deepEqual(
    marked("VERSE\nZing [C]hal - [G]le voor Hem", "ruleLooseDash"),
    ["[C]hal - [G]le"],
    "between chords",
  );
  assert.deepEqual(
    marked("VERSE\nHal - l[G]e - [C] lu", "ruleLooseDash"),
    ["Hal - l[G]e - [C] lu"],
    "a chord inside a word doesn't end it",
  );
  assert.deepEqual(
    find(check("VERSE\nHal - l[G]e - [C] lu"), "ruleLooseDash")?.details,
    ["Hal - le - lu"],
  );
  for (const line of [
    "De ever-living God",
    "Heer -U bent goed",
    "Heer- U bent goed",
    "(1) - Heer, U bent goed",
    "[C] - [G]",
    "[C] - Heer",
    "[C maj7] - Heer",
    "ever[C]-[G]living",
    "Heer -[G]U bent goed",
    "Heer[C]- U bent goed",
  ]) {
    assert.equal(status("VERSE\n" + line, "ruleLooseDash"), "pass", line);
  }
});

test("mixed line endings: CRLF lines with LF LF between blocks", () => {
  const chart = "VERSE 1\r\nEen\r\nTwee\n\nVERSE 2\r\nDrie\r\nVier\r\n\r\nVijf";
  const byRule = Object.fromEntries(
    check(chart).map((f) => [f.rule, f.status]),
  );
  assert.equal(byRule.ruleEmptyLines, "pass");
  assert.equal(byRule.ruleTrailingSpaces, "pass");
  assert.equal(byRule.ruleHeaderRepeated, "pass");
  assert.equal(byRule.ruleBlockLines, "pass");
  assert.equal(
    status(chart.replace("\n\nVERSE 2", "\n\n\r\nVERSE 2"), "ruleEmptyLines"),
    "warning",
  );
});

test("lyricsOf removes chords and leaves out lines of only chords", () => {
  const chart = [
    "[|] [Bb]    [Gm]    (2/4)[|]",
    "(1.)   [Gm]I am a [F]child",
    "[Gm]  You split the [F]sea",
    "(1.)",
    "",
    "no chords here",
  ].join("\n");
  assert.deepEqual(lyricsOf(linesOf(chart)), [
    { n: 1, text: "(1.) I am a child" },
    { n: 2, text: "You split the sea" },
    { n: 3, text: "(1.)" },
    { n: 4, text: "" },
    { n: 5, text: "no chords here" },
  ]);
});

test("block size and line length are measured without chords", () => {
  const chart =
    "VERSE 1\n[|] [Gm]    [F]     [|] [Bb]    [Eb]    [|] [Gm]    [F]     [|]\nI'm no [Eb]longer a [F]slave to [Bb]fear to[Gm]day\ntwo\nthree\nfour";
  assert.equal(status(chart, "ruleBlockLines"), "pass");
  assert.equal(status(chart, "ruleLineLength"), "pass");
});

test("marks point at the lines and words in the chord chart", () => {
  assert.deepEqual(marked("Couplet 1\nLa\n\nVERSE 2\nLa", "ruleHeaderLabels"), [
    "Couplet 1",
  ]);
  assert.deepEqual(marked("VERSE\nLa\n\nVERSE\nLi", "ruleHeaderRepeated"), [
    "VERSE",
    "VERSE",
  ]);
  assert.deepEqual(
    marked("VERSE 1\nLa\n\nCHORUS\nLi", "ruleHeaderSingleNumber"),
    ["VERSE 1"],
  );
  assert.deepEqual(
    marked("CHORUS\nHeer\n\nTAG\nHeer", "ruleDuplicateSections"),
    ["CHORUS", "TAG"],
  );
  assert.deepEqual(
    marked("VERSE\nEen\nTwee\n[C] [G]\nDrie\nVier\nVijf", "ruleBlockLines"),
    ["Een", "Twee", "Drie", "Vier", "Vijf"],
    "a chord line is not on the slide",
  );
  const long = "Dit is een [G]regel die net iets te lang is, ja wel!";
  assert.deepEqual(marked("VERSE\nKort\n" + long + "  ", "ruleLineLength"), [
    long,
  ]);
  assert.deepEqual(marked("VERSE\nEen \t\nTwee", "ruleTrailingSpaces"), [
    " \t",
  ]);
  assert.deepEqual(marked("VERSE\nEen\n\n\nTwee", "ruleEmptyLines"), [""]);
  assert.deepEqual(marked("VERSE\nZij zei “ja” 🙌", "ruleSpecialCharacters"), [
    "“",
    "”",
    "🙌",
  ]);
});

test("sung text drops chords and headers, which are English in every song", () => {
  assert.equal(
    sungText(
      "VERSE 1\n[G]Komt laten wij [D]aanbidden\n\nCHORUS\nO Koning",
      defaults,
    ),
    "Komt laten wij aanbidden\nO Koning",
  );
});
