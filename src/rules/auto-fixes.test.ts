import { test } from "node:test";
import assert from "node:assert/strict";
import { autoFix } from "./auto-fixes.ts";
import { amazingGrace } from "./fixtures/amazing-grace.ts";
import type { Arrangement, Song } from "./types.ts";

const clean: Song = { ...amazingGrace, copyright: "Public Domain" };
const withArrangement = (over: Partial<Arrangement>): Song => ({
  ...clean,
  arrangements: [{ ...clean.arrangements[0]!, ...over }],
});
const fixedArrangement = (over: Partial<Arrangement>) => {
  const { rules, after } = autoFix(withArrangement(over));
  const { chordChart, sequence } = after.arrangements[0]!;
  return { rules, chordChart, sequence };
};

test("a clean song stays as it is", () => {
  assert.deepEqual(autoFix(clean), { rules: [], after: clean });
});

test("the copyright text is cleaned", () => {
  const { rules, after } = autoFix({ ...clean, copyright: "© 2010 Thankyou" });
  assert.deepEqual(rules, ["ruleCopyrightClean"]);
  assert.equal(after.copyright, "2010 Thankyou");
});

test("each fix builds on the one before, so nothing is left for a second run", () => {
  const { chordChart } = fixedArrangement({
    chordChart: "VERSE\nIt’s grace \xa0\n\xa0\n\n\nHe is heer",
    sequence: ["Verse"],
  });
  assert.equal(chordChart.split("\n")[1], "It's grace");
  assert.doesNotMatch(chordChart, /\n\n\n/);
  const again = fixedArrangement({ chordChart, sequence: ["Verse"] });
  assert.deepEqual(again.rules, []);
});

test("a repeat marker and a direction stay: only a person knows what they mean", () => {
  const chordChart = "VERSE\nAmazing grace (x2)\nHow sweet (To Chorus)";
  assert.equal(
    fixedArrangement({ chordChart, sequence: ["Verse"] }).chordChart,
    chordChart,
  );
});

test("Controle, the arrangement name and the slides stay", () => {
  const song = {
    ...withArrangement({ controle: "Done", sequence: [] }),
    bundel: "Sela",
    ccliNumber: null,
  };
  assert.deepEqual(autoFix(song).rules, []);
});

test("a label that gets another number takes its sequence item along", () => {
  const fixed = fixedArrangement({
    chordChart: "VERSE 1\nAmazing grace",
    sequence: ["Verse 1", "Verse 1"],
  });
  assert.equal(fixed.chordChart, "VERSE\nAmazing grace");
  assert.deepEqual(fixed.sequence, ["Verse", "Verse"]);
});

test("labels are fixed freely when there is no sequence yet", () => {
  const fixed = fixedArrangement({
    chordChart: "VERSE\nAmazing grace\n\nVERSE\nHow sweet",
    sequence: [],
  });
  assert.equal(
    fixed.chordChart,
    "VERSE 1\nAmazing grace\n\nVERSE 2\nHow sweet",
  );
});

test("a label stays when its sequence item would lose its section", () => {
  const split = {
    chordChart: "VERSE\nAmazing grace\n\nVERSE\nHow sweet",
    sequence: ["Verse"],
  };
  const translated = {
    chordChart: "REFREIN\nAmazing grace",
    sequence: ["Refrein"],
  };
  const renumbered = {
    chordChart: "VERSE 1\nOne\n\nVERSE 1\nTwo\n\nVERSE 2\nThree",
    sequence: ["Verse 1", "Verse 2"],
  };
  for (const over of [split, translated, renumbered]) {
    assert.deepEqual(fixedArrangement(over), { rules: [], ...over });
  }
});
