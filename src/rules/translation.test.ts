import { test } from "node:test";
import assert from "node:assert/strict";
import {
  bilingualText,
  lyricsSections,
  pairsOf,
  pastedLines,
  rowsOf,
  translationText,
} from "./translation.ts";

const chart = [
  "INTRO",
  "[G] [C]",
  "",
  "VERSE 1",
  "[G]Amazing grace how [C]sweet the sound",
  "That saved a wretch like me",
  "",
  "I once was lost",
  "",
  "CHORUS",
  "Hallelujah",
].join("\r\n");
const lyrics = lyricsSections(chart);
const dutch =
  "INTRO\n\nVERSE 1\nGenade, wat een geluid\ndat mij redde\n\nIk was verdwaald\n\nCHORUS\nHalleluja\n";

test("the lyrics to translate have no chords, and a section with only chords is empty", () => {
  assert.deepEqual(lyrics, [
    { name: "INTRO", blocks: [] },
    {
      name: "VERSE 1",
      blocks: [
        ["Amazing grace how sweet the sound", "That saved a wretch like me"],
        ["I once was lost"],
      ],
    },
    { name: "CHORUS", blocks: [["Hallelujah"]] },
  ]);
});

test("a translation that matches comes back from the screen as the same file", () => {
  const rows = rowsOf(lyrics, dutch);
  assert.deepEqual(rows[1]!.dutch, [
    ["Genade, wat een geluid", "dat mij redde"],
    ["Ik was verdwaald"],
  ]);
  assert.ok(rows.every((r) => !r.leftover.length && !r.gone));
  assert.equal(translationText(rows), dutch);
  assert.ok(pairsOf(lyrics, dutch));
});

test("lines that aren't translated yet keep their place in the file", () => {
  const rows = rowsOf(lyrics, null);
  rows[1]!.dutch[0]![1] = "dat mij redde";
  const text = translationText(rows);
  assert.equal(pairsOf(lyrics, text), null, "no slides from it yet");
  assert.deepEqual(rowsOf(lyrics, text), rows);
});

test("a Dutch line that reads as a label stays a line", () => {
  const rows = rowsOf(lyrics, dutch);
  rows[2]!.dutch[0]![0] = "Brug";
  const text = translationText(rows);
  assert.deepEqual(rowsOf(lyrics, text), rows);
  assert.deepEqual(pairsOf(lyrics, text)?.[2]?.[1].blocks, [["Brug"]]);
});

test("a section split into other blocks keeps its Dutch in order", () => {
  const split = lyricsSections("VERSE\nOne\n\nTwo\n\nThree");
  const [row] = rowsOf(split, "VERSE\nEen\nTwee\n\nDrie\nVier");
  assert.deepEqual(row!.dutch, [["Een"], ["Twee"], ["Drie"]]);
  assert.deepEqual(row!.leftover, ["Vier"]);
});

test("with as many blocks as before, a shorter block doesn't shift the next one", () => {
  const shorter = lyricsSections("VERSE\nOne\n\nThree\nFour");
  const [row] = rowsOf(shorter, "VERSE\nEen\nTwee\n\nDrie\nVier");
  assert.deepEqual(row!.dutch, [["Een"], ["Drie", "Vier"]]);
  assert.deepEqual(row!.leftover, ["Twee"]);
});

test("the Dutch of a section that left the lyrics is shown but not saved", () => {
  const rows = rowsOf(lyrics, dutch + "\nBRIDGE\nWeg\n");
  assert.deepEqual(rows[3], {
    name: "BRIDGE",
    lyrics: [],
    dutch: [],
    leftover: ["Weg"],
    gone: true,
  });
  assert.equal(translationText(rows), dutch);
  assert.doesNotMatch(bilingualText(rows), /BRIDGE/);
});

test("a section whose lyrics were removed keeps its label in the file", () => {
  const emptied = lyricsSections("VERSE\n\nCHORUS\nHallelujah");
  const rows = rowsOf(emptied, "VERSE\nEen\n\nCHORUS\nHalleluja\n");
  assert.deepEqual(rows[0]!.leftover, ["Een"]);
  assert.equal(translationText(rows), "VERSE\n\nCHORUS\nHalleluja\n");
});

test("invisible characters under a label without lyrics are ignored", () => {
  assert.ok(pairsOf(lyrics, dutch.replace("INTRO\n", "INTRO\n\u200E \n")));
});

test("the bilingual file has each Dutch block under its English one", () => {
  assert.equal(
    bilingualText(rowsOf(lyrics, dutch)),
    [
      "INTRO\n\u200E\n\n\u200E",
      "VERSE 1\nAmazing grace how sweet the sound\nThat saved a wretch like me",
      "Genade, wat een geluid\ndat mij redde",
      "I once was lost",
      "Ik was verdwaald",
      "CHORUS\nHallelujah",
      "Halleluja\n",
    ].join("\n\n"),
  );
});

test("pasted text gives its lines, without labels and empty lines", () => {
  assert.deepEqual(pastedLines("VERSE 1\r\n Een \r\n\r\nTwee\r\n"), [
    "Een",
    "Twee",
  ]);
});
