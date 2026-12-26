import { test } from "node:test";
import assert from "node:assert/strict";
import { bilingualRules as checks } from "./bilingual.ts";
import { amazingGrace } from "./fixtures/amazing-grace.ts";
import { defaults } from "./settings.ts";
import { withSeverities } from "./severity.ts";
import { lyricsSections, pairsOf } from "./translation.ts";
import type { Arrangement, Finding, Song } from "./types.ts";

const chart = [
  "INTRO",
  "",
  "VERSE 1",
  "Amazing grace how sweet the sound",
  "That saved a wretch like me",
  "",
  "I once was lost but now am found",
  "Was blind but now I see",
  "",
  "VERSE 2",
  "'Twas grace that taught my heart to fear",
  "And grace my fears relieved",
].join("\r\n");
const lines = [
  "INTRO",
  "",
  "VERSE 1",
  "Genade, wat een mooi geluid",
  "dat mij het leven gaf",
  "",
  "Ik was verdwaald, nu thuisgebracht",
  "was blind, maar zie weer licht",
  "",
  "VERSE 2",
  "Genade gaf mij diep ontzag",
  "en nam mijn angsten weg",
];
const file = lines.join("\r\n");

const findings = (
  text: string | null | undefined,
  song: Partial<Song> = {},
): Finding[] => {
  const a: Arrangement = {
    ...amazingGrace.arrangements[0]!,
    chordChart: chart,
    translation: text === undefined ? null : { text },
  };
  return withSeverities(
    checks(a, { ...amazingGrace, ...song }, defaults),
    defaults.severities,
  );
};
const failed = (text: string) =>
  findings(text).filter((f) => f.status !== "pass");

test("only English songs need a translation", () => {
  assert.deepEqual(findings(undefined, { taal: "Nederlands" }), []);
  assert.deepEqual(findings(undefined, { taal: "Overig" }), []);
});

test("a song without a translation gets a warning, since not every song has one", () => {
  assert.deepEqual(findings(undefined), [
    { rule: "ruleBilingualFile", status: "warning" },
  ]);
});

test("a translation that matches passes every rule", () => {
  assert.deepEqual(
    findings(file).map((f) => [f.rule, f.status]),
    [
      ["ruleBilingualFile", "pass"],
      ["ruleBilingualHeaders", "pass"],
      ["ruleBilingualPairs", "pass"],
      ["ruleBilingualUnfinished", "pass"],
      ["ruleBilingualUntranslated", "pass"],
      ["ruleBilingualBlankLines", "pass"],
    ],
  );
});

test("a file that couldn't be read says so and skips the content rules", () => {
  assert.deepEqual(findings(null), [
    { rule: "ruleBilingualFile", status: "pass" },
    { rule: "ruleBilingualUnread", status: "info" },
  ]);
});

test("another number of lines or blocks is an error naming the section", () => {
  const error = {
    rule: "ruleBilingualPairs",
    status: "error",
    details: ["VERSE 1"],
  };
  const lineShort = file.replace("dat mij het leven gaf\r\n", "");
  const oneBlock = file.replace("gaf\r\n\r\n", "gaf\r\n");
  const lyricsUnderIntro = file.replace("INTRO", "INTRO\r\nGenade");
  assert.deepEqual(failed(lineShort), [error]);
  assert.deepEqual(failed(oneBlock), [error]);
  assert.deepEqual(failed(lyricsUnderIntro), [
    { ...error, details: ["INTRO"] },
  ]);
});

test("a line that isn't translated yet is an error naming the section", () => {
  assert.deepEqual(failed(file.replace("en nam mijn angsten weg", "\u200E")), [
    {
      rule: "ruleBilingualUnfinished",
      status: "error",
      details: ["VERSE 2"],
    },
  ]);
});

test("other labels, another order or text above them are an error", () => {
  const rule = "ruleBilingualHeaders";
  assert.deepEqual(failed(file.replace("INTRO\r\n\r\n", "")), [
    { rule, status: "error", details: ["INTRO"] },
  ]);
  const swapped = [
    ...lines.slice(2, 9),
    ...lines.slice(0, 2),
    ...lines.slice(9),
  ];
  assert.deepEqual(failed(swapped.join("\n")), [{ rule, status: "error" }]);
  assert.deepEqual(failed("Genade\r\n" + file), [{ rule, status: "error" }]);
});

test("a line of only tabs or spaces is an error, but still separates blocks", () => {
  assert.deepEqual(failed(file.replace("gaf\r\n\r\n", "gaf\r\n\t \r\n")), [
    {
      rule: "ruleBilingualBlankLines",
      status: "error",
      details: ["VERSE 1"],
    },
  ]);
});

test("up to a quarter of the different lines may be the same as the lyrics", () => {
  // Six lines: one is 17%, two are 33%.
  const one = file.replace(
    "dat mij het leven gaf",
    "that saved a wretch, like me!",
  );
  assert.deepEqual(failed(one), []);
  const two = one.replace(
    "was blind, maar zie weer licht",
    "Was blind but now I see",
  );
  assert.deepEqual(failed(two), [
    {
      rule: "ruleBilingualUntranslated",
      status: "error",
      details: ["that saved a wretch, like me!", "Was blind but now I see"],
    },
  ]);
});

test("exactly a quarter passes, and a repeated line counts once", () => {
  const songOf = (chordChart: string, text: string) =>
    checks(
      {
        ...amazingGrace.arrangements[0]!,
        chordChart,
        translation: { text },
      },
      amazingGrace,
      defaults,
    ).find((c) => c.rule === "ruleBilingualUntranslated")!.passed;
  const english = "CHORUS\nHallelujah\nHallelujah\n\nOne\nTwo\n\nThree";
  const dutch = "CHORUS\nHallelujah\nHallelujah\n\nEen\nTwee\n\nDrie";
  assert.equal(songOf(english, dutch), true);
  assert.equal(songOf(english, dutch.replace("Drie", "Twee")), false);
});

test("the rules find nothing exactly when slides can be made", () => {
  const lyrics = lyricsSections(chart);
  const rules = [
    "ruleBilingualHeaders",
    "ruleBilingualPairs",
    "ruleBilingualUnfinished",
  ];
  // Every file with one or two lines left out, emptied or doubled.
  const edits = lines.flatMap((line, i) =>
    [[], [""], ["\u200E"], [line, line]].map((to) => ({ i, to })),
  );
  const edited = (text: string[], { i, to }: (typeof edits)[number]) =>
    text.toSpliced(i, 1, ...to);
  let made = 0;
  for (const first of edits) {
    for (const second of edits) {
      const text = edited(edited(lines, first), second).join("\n");
      const wrong = failed(text).some((f) => rules.includes(f.rule));
      const slides = pairsOf(lyrics, text) !== null;
      assert.equal(slides, !wrong, JSON.stringify(text));
      made += Number(slides);
    }
  }
  assert.ok(made > 0 && made < edits.length ** 2);
});
