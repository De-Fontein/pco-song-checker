import { test } from "node:test";
import assert from "node:assert/strict";
import {
  bilingualText,
  boxText,
  lyricsSections,
  pairsOf,
  problemsOf,
  translationText,
  withEnglishLabels,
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

test("a translation that fits comes back from the box as the same file", () => {
  assert.equal(translationText(lyrics, boxText(dutch)), dutch);
  assert.deepEqual(problemsOf(lyrics, boxText(dutch)), []);
  assert.ok(pairsOf(lyrics, dutch));
});

test("the empty lines come from the lyrics, whatever was pasted", () => {
  const pasted =
    "VERSE 1\n\nGenade, wat een geluid\n\ndat mij redde\nIk was  verdwaald\nCHORUS\nHalleluja";
  assert.deepEqual(problemsOf(lyrics, pasted), []);
  assert.equal(translationText(lyrics, pasted), dutch);
});

test("chords don't count and aren't saved", () => {
  const pasted = boxText(dutch).replace("Ik was", "[G]\n[C]Ik [D]was");
  assert.deepEqual(problemsOf(lyrics, pasted), []);
  assert.equal(translationText(lyrics, pasted), dutch);
});

test("a section says how many lines it is short or has too many, and where it starts", () => {
  const text = "VERSE 1\nEen\nCHORUS\nHalleluja\nAmen";
  assert.deepEqual(problemsOf(lyrics, text), [
    { kind: "short", name: "VERSE 1", count: 2, at: 0 },
    { kind: "tooMany", name: "CHORUS", count: 1, at: 12 },
  ]);
});

test("a missing section is a problem only when it has lyrics", () => {
  assert.deepEqual(problemsOf(lyrics, "CHORUS\nHalleluja"), [
    { kind: "missing", name: "VERSE 1", at: 16 },
  ]);
});

test("Dutch under a section without lyrics is too many", () => {
  const text = `INTRO\nOeh\n${boxText(dutch).slice("INTRO\n".length)}`;
  assert.deepEqual(problemsOf(lyrics, text), [
    { kind: "tooMany", name: "INTRO", count: 1, at: 0 },
  ]);
  assert.equal(pairsOf(lyrics, translationText(lyrics, text)), null);
});

test("text above the first label, an unknown label and a repeated one are problems", () => {
  const text = `Titel\n${boxText(dutch)}BRIDGE\nWeg\nCHORUS\nHalleluja`;
  const at = "Titel\n".length + boxText(dutch).length;
  assert.deepEqual(problemsOf(lyrics, text), [
    { kind: "above", at: 0 },
    { kind: "notInLyrics", name: "BRIDGE", at },
    { kind: "twice", name: "CHORUS", at: at + "BRIDGE\nWeg\n".length },
  ]);
});

test("Dutch that doesn't fit is saved whole, comes back, and makes no slides", () => {
  for (const text of [
    "VERSE 1\nEen\nCHORUS\nHalleluja",
    `${boxText(dutch)}Amen\nAmen`,
    `Titel\n${boxText(dutch)}`,
    `${boxText(dutch)}BRIDGE\nWeg`,
    `${boxText(dutch)}CHORUS\nHalleluja`,
  ]) {
    const file = translationText(lyrics, text);
    const sung = (t: string) =>
      t.split("\n").filter((l) => l && !/^(INTRO|VERSE 1)$/.test(l));
    assert.deepEqual(sung(boxText(file)), sung(text));
    assert.equal(pairsOf(lyrics, file), null, text);
    assert.equal(translationText(lyrics, boxText(file)), file);
  }
});

test("sections in another order are saved in the order of the lyrics", () => {
  const text =
    "CHORUS\nHalleluja\nVERSE 1\nGenade, wat een geluid\ndat mij redde\nIk was verdwaald";
  assert.equal(translationText(lyrics, text), dutch);
});

test("a label that comes back in the lyrics takes the Dutch in order", () => {
  const twice = lyricsSections("CHORUS\nOne\n\nCHORUS\nTwo\nThree");
  const text = "CHORUS\nEen\n\nCHORUS\nTwee\nDrie\n";
  assert.deepEqual(problemsOf(twice, text), []);
  assert.equal(translationText(twice, text), text);
});

test("labels are recognised in the ways Dutch lyrics write them", () => {
  const labels = {
    "Couplet 1": "VERSE 1",
    "[Couplet 2]:": "VERSE 2",
    "Vers 3": "VERSE 3",
    "4.": "VERSE 4",
    Refrein: "CHORUS",
    "Refrein (2x)": "CHORUS",
    "(Refrein 2x):": "CHORUS",
    Brug: "BRIDGE",
    Slot: "OUTRO",
    "Chorus 2": "CHORUS 2",
  };
  for (const [written, label] of Object.entries(labels)) {
    assert.equal(withEnglishLabels(written), label);
  }
  assert.equal(
    withEnglishLabels("Refrein\r\nDe brug is ver\r\n\r\nU bent 1"),
    "CHORUS\nDe brug is ver\n\nU bent 1",
  );
});

test("a label without a number is counted", () => {
  const verses = lyricsSections("VERSE 1\nOne\n\nVERSE 2\nTwo");
  assert.equal(
    translationText(verses, "Couplet\nEen\nCouplet\nTwee"),
    "VERSE 1\nEen\n\nVERSE 2\nTwee\n",
  );
});

test("a sung line in the file that reads as a label stays a line", () => {
  const file = dutch.replace("Halleluja", "\u200EBrug");
  assert.deepEqual(problemsOf(lyrics, boxText(file)), []);
  assert.equal(translationText(lyrics, boxText(file)), file);
});

test("the bilingual file has each Dutch block under its English one", () => {
  assert.equal(
    bilingualText(lyrics, boxText(dutch)),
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
