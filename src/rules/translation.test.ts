import { test } from "node:test";
import assert from "node:assert/strict";
import { compare, lyricsSections, pairsOf } from "./translation.ts";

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

test("labels in another order, an extra one or text above them don't pair", () => {
  const [intro, verse, chorus] = dutch.split(/\n\n(?=VERSE|CHORUS)/);
  for (const text of [
    [intro, chorus!.trim(), verse].join("\n\n"),
    `${dutch}\nBRIDGE\nWeg\n`,
    `Titel\n${dutch}`,
  ]) {
    assert.equal(pairsOf(lyrics, text), null, text);
  }
});

test("a repeated label pairs in order, and only the one that differs is named", () => {
  const twice = lyricsSections("CHORUS\nOne\n\nCHORUS\nTwo\nThree");
  const file = "CHORUS\nEen\n\nCHORUS\nTwee\nDrie\n";
  assert.deepEqual(compare(twice, file).notFitting, []);
  assert.ok(pairsOf(twice, file));
  assert.deepEqual(compare(twice, "CHORUS\nEen\n").onlyInOne, ["CHORUS"]);
});
