import { test } from "node:test";
import assert from "node:assert/strict";
import {
  allText,
  bilingualText,
  changesAt,
  copyRepeats,
  countsOf,
  editLines,
  fit,
  lyricsSections,
  matchedSheet,
  pairsOf,
  partsOf,
  pastedLines,
  sheetOf,
  songName,
  translationText,
  undoChange,
  unusedParts,
  usePart,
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
  const { sections, parts } = sheetOf(lyrics, dutch);
  assert.deepEqual(sections[1]!.lines, [
    "Genade, wat een geluid",
    "dat mij redde",
    "Ik was verdwaald",
  ]);
  assert.deepEqual(unusedParts({ sections, parts }), []);
  assert.ok(sections.every((s) => !s.changes.length));
  assert.equal(translationText(sections), dutch);
  assert.ok(pairsOf(lyrics, dutch));
});

test("lines that aren't translated yet keep their place in the file", () => {
  const { sections } = sheetOf(lyrics, null);
  sections[1]!.lines = ["", "dat mij redde"];
  const text = translationText(sections);
  assert.equal(pairsOf(lyrics, text), null, "no slides from it yet");
  const again = sheetOf(lyrics, text).sections;
  assert.deepEqual(again[1]!.lines, ["", "dat mij redde", ""]);
  assert.equal(translationText(again), text);
});

test("a Dutch line that reads as a label stays a line", () => {
  const { sections } = sheetOf(lyrics, dutch);
  sections[2]!.lines = ["Brug"];
  const text = translationText(sections);
  assert.deepEqual(sheetOf(lyrics, text).sections[2]!.lines, ["Brug"]);
  assert.deepEqual(pairsOf(lyrics, text)?.[2]?.[1].blocks, [["Brug"]]);
});

test("a section split into other blocks keeps its Dutch in order, with the rest after the last line", () => {
  const split = lyricsSections("VERSE\nOne\n\nTwo\n\nThree");
  const [section] = sheetOf(split, "VERSE\nEen\nTwee\n\nDrie\nVier").sections;
  assert.deepEqual(section!.lines, ["Een", "Twee", "Drie", "Vier"]);
  assert.deepEqual(countsOf(section!), { missing: 0, extra: 1 });
  assert.equal(translationText([section!]), "VERSE\nEen\n\nTwee\n\nDrie\n");
  assert.match(allText({ sections: [section!], parts: [] }), /Vier/);
});

test("with as many blocks as before, a shorter block doesn't shift the next one", () => {
  const shorter = lyricsSections("VERSE\nOne\n\nThree\nFour");
  const [section] = sheetOf(shorter, "VERSE\nEen\nTwee\n\nDrie\nVier").sections;
  assert.deepEqual(section!.lines, ["Een", "Drie", "Vier", "Twee"]);
});

test("the Dutch of a section that left the lyrics is shown as not used", () => {
  const sheet = sheetOf(lyrics, dutch + "\nBRIDGE\nWeg\n");
  assert.deepEqual(unusedParts(sheet), [{ label: "BRIDGE", lines: ["Weg"] }]);
  assert.equal(translationText(sheet.sections), dutch);
});

test("a section whose lyrics were removed keeps its label in the file", () => {
  const emptied = lyricsSections("VERSE\n\nCHORUS\nHallelujah");
  const sheet = sheetOf(emptied, "VERSE\nEen\n\nCHORUS\nHalleluja\n");
  assert.deepEqual(unusedParts(sheet), [{ label: "VERSE", lines: ["Een"] }]);
  assert.equal(translationText(sheet.sections), "VERSE\n\nCHORUS\nHalleluja\n");
});

test("invisible characters under a label without lyrics are ignored", () => {
  assert.ok(pairsOf(lyrics, dutch.replace("INTRO\n", "INTRO\n\u200E \n")));
});

test("the bilingual file has each Dutch block under its English one", () => {
  assert.equal(
    bilingualText(sheetOf(lyrics, dutch).sections),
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

test("labels in another order, or an extra one, don't pair", () => {
  const two = lyricsSections("VERSE\nOne\n\nCHORUS\nTwo");
  assert.ok(pairsOf(two, "VERSE\nEen\n\nCHORUS\nTwee"));
  assert.equal(pairsOf(two, "CHORUS\nTwee\n\nVERSE\nEen"), null);
  assert.equal(pairsOf(two, "VERSE\nEen\n\nCHORUS\nTwee\n\nTAG\nDrie"), null);
});

test("each section gets the Dutch under its own label, in any order", () => {
  const two = lyricsSections("VERSE\nOne\n\nCHORUS\nTwo");
  const { sections } = sheetOf(two, "CHORUS\nTwee\n\nVERSE\nEen");
  assert.deepEqual(
    sections.map((s) => s.lines),
    [["Een"], ["Twee"]],
  );
});

test("a removed section or a longer block without any Dutch leaves nothing over", () => {
  const one = lyricsSections("VERSE\nOne");
  const sheet = sheetOf(one, "VERSE\nEen\n\u200E\n\nTAG\n\u200E\n");
  assert.deepEqual(unusedParts(sheet), []);
  assert.deepEqual(sheet.sections[0]!.lines, ["Een"]);
});

test("extra spaces are neither read nor saved", () => {
  const { sections } = sheetOf(
    lyrics,
    dutch.replace("Halleluja", " \u200E Halleluja "),
  );
  assert.deepEqual(sections[2]!.lines, ["Halleluja"]);
  sections[2]!.lines = ["  Halle   luja "];
  assert.match(translationText(sections), /\nHalle luja\n$/);
});

test("text without a label is shown as not used, so saving never drops it unseen", () => {
  const sheet = sheetOf(lyrics, "Een\n\nTwee\n\n" + dutch);
  assert.deepEqual(unusedParts(sheet), [
    { label: null, lines: ["Een", "Twee"] },
  ]);
  assert.equal(translationText(sheet.sections), dutch);
});

// Lyrics that were pasted.

const song = lyricsSections(
  [
    "VERSE 1\nYou wake the world with morning light\nAnd bring the night to end",
    "You know my name, you hold my days\nMy maker and my friend",
    "CHORUS\nEvery morning new\nYour mercy carries me",
    "Every promise true\nYour love has set me free",
    "VERSE 2\nWhen I am tired you give me rest\nWhen I am lost you lead",
    "You walk with me through every storm\nAnd you are all I need",
  ].join("\n\n"),
);
const verse1 =
  "U wekt de wereld met uw licht\nU maakt een eind aan de nacht\nU kent mijn naam, U draagt mijn dag\nMijn Schepper en mijn Vriend";
const chorus =
  "Elke morgen nieuw draagt uw genade mij\nUw beloften zijn waar\nUw liefde maakt mij vrij";
const verse2 =
  "Als ik vermoeid ben, geeft U rust\nBen ik verdwaald,\ndan leidt U mij\nU loopt met mij door elke storm\nU bent al wat ik nodig heb";
const fitted = [
  verse1.split("\n"),
  [
    "Elke morgen nieuw",
    "draagt uw genade mij",
    "Uw beloften zijn waar",
    "Uw liefde maakt mij vrij",
  ],
  [
    "Als ik vermoeid ben, geeft U rust",
    "Ben ik verdwaald, dan leidt U mij",
    "U loopt met mij door elke storm",
    "U bent al wat ik nodig heb",
  ],
];
const labelled = `Elke morgen nieuw\n\nCouplet 1:\n${verse1}\n\n[Refrein] (2x)\n${chorus}\n\nCouplet 2\n${verse2}\n\nRefrein\n\nCouplet 3\nNog een\n`;

test("pasted lyrics go to the section with the same label, split and joined to fit", () => {
  const sheet = matchedSheet(song, labelled);
  assert.deepEqual(
    sheet.sections.map((s) => s.lines),
    fitted,
  );
  assert.deepEqual(
    sheet.sections.map((s) => s.changes.map((c) => [c.kind, c.at])),
    [[], [["split", 0]], [["joined", 1]]],
  );
  assert.deepEqual(unusedParts(sheet), [
    { label: null, lines: ["Elke morgen nieuw"] },
    { label: "Couplet 3", lines: ["Nog een"] },
  ]);
});

test("pasted lyrics without labels are used in order, a repeated chorus once", () => {
  const text = [verse1, chorus, verse2, chorus].join("\n\n");
  const sheet = matchedSheet(song, text);
  assert.deepEqual(
    sheet.sections.map((s) => s.lines),
    fitted,
  );
  assert.deepEqual(unusedParts(sheet), []);
});

test("pasted lyrics with an empty line per slide still fill the sections when the lines add up", () => {
  const perSlide = fitted
    .flat()
    .map((l, i) => (i % 2 ? l + "\n" : l))
    .join("\n");
  assert.deepEqual(
    matchedSheet(song, perSlide).sections.map((s) => s.lines),
    fitted,
  );
});

test("labels are recognised in the ways Dutch lyrics write them", () => {
  const text =
    "1.\nEen\n\nVers 2\nTwee\n\nPre-refrein\nBijna\n\nREFREIN:\n[G]Zing (x2)\n\n(Brug)\nOver";
  const lyricsWithAll = lyricsSections(
    "VERSE 1\nA\n\nVERSE 2\nB\n\nPRECHORUS\nC\n\nCHORUS 1\nD\n\nBRIDGE\nE",
  );
  assert.deepEqual(
    matchedSheet(lyricsWithAll, text).sections.map((s) => s.lines),
    [["Een"], ["Twee"], ["Bijna"], ["Zing"], ["Over"]],
  );
});

test("labels without a number are counted", () => {
  const two = lyricsSections("VERSE 1\nA\n\nVERSE 2\nB");
  assert.deepEqual(
    matchedSheet(two, "Couplet\nEen\n\nCouplet\nTwee").sections.map(
      (s) => s.lines,
    ),
    [["Een"], ["Twee"]],
  );
});

test("a label can have its repeat inside the brackets or before the colon", () => {
  for (const label of ["[Refrein 2x]", "(Refrein 2x)", "Refrein (2x):"]) {
    assert.deepEqual(
      partsOf(`Couplet 1\nEen\n\n${label}\nTwee`).map((p) => p.lines),
      [["Een"], ["Twee"]],
      label,
    );
  }
});

test("sections with the same Dutch under other labels are both used", () => {
  const two = lyricsSections("CHORUS\nPraise\n\nBRIDGE\nSing it");
  assert.deepEqual(
    matchedSheet(two, "Refrein\nHalleluja\n\nBrug\nHalleluja").sections.map(
      (s) => s.lines,
    ),
    [["Halleluja"], ["Halleluja"]],
  );
});

test("a slide that comes back doesn't shift the others when the lines add up", () => {
  const slides = ["Een\nTwee", "Drie\nVier", "Vijf\nZes", "Drie\nVier"];
  const two = lyricsSections("VERSE\na\nb\n\nc\nd\n\nCHORUS\ne\nf\n\ng\nh");
  assert.deepEqual(
    matchedSheet(two, slides.join("\n\n")).sections.map((s) => s.lines),
    [
      ["Een", "Twee", "Drie", "Vier"],
      ["Vijf", "Zes", "Drie", "Vier"],
    ],
  );
});

test("the text to take along has the parts no section uses", () => {
  assert.match(
    allText(matchedSheet(song, labelled)),
    /\nCouplet 3\nNog een\n$/,
  );
});

test("text with nothing but labels and empty lines has no parts", () => {
  assert.deepEqual(partsOf("Couplet 1\n\n(2x)\n \n"), []);
});

test("as many lines as the lyrics are never changed, whatever their length", () => {
  const lines = ["Een heel erg lange regel", "a"];
  assert.deepEqual(fit(["a", "A very long line indeed"], lines), {
    lines,
    changes: [],
  });
});

test("a line that is missing leaves a gap where the lengths say so", () => {
  assert.deepEqual(
    fit(
      ["Holy", "A long line about the morning light", "Glory be"],
      ["Heilig", "Halleluja"],
    ),
    { lines: ["Heilig", "", "Halleluja"], changes: [] },
  );
});

test("far too many lines are left as they are", () => {
  const lines = ["a", "b", "c", "d"];
  assert.deepEqual(fit(["One"], lines), { lines, changes: [] });
});

test("no word is lost or changed by splitting and joining", () => {
  const words = "een twee drie vier vijf zes zeven acht negen tien".split(" ");
  const english = ["One two three", "Four", "Five six seven eight", "Nine ten"];
  for (let size = 1; size <= words.length; size++) {
    const lines: string[] = [];
    for (let i = 0; i < words.length; i += size) {
      lines.push(words.slice(i, i + size).join(" "));
    }
    assert.equal(
      fit(english, lines).lines.filter(Boolean).join(" "),
      words.join(" "),
    );
  }
});

test("a change can be undone, also after lines above it moved", () => {
  const { sections } = matchedSheet(song, labelled);
  const verse = sections[2]!;
  editLines(verse, ["Nieuw", ...verse.lines]);
  const [[at, change]] = [...changesAt(verse)] as [[number, never]];
  assert.equal(at, 2);
  undoChange(verse, change);
  assert.deepEqual(verse.lines, ["Nieuw", ...verse2.split("\n")]);
  assert.equal(changesAt(verse).size, 0);
});

test("a line someone edited is no longer a change of the screen", () => {
  const { sections } = matchedSheet(song, labelled);
  const lines = [...sections[1]!.lines];
  lines[1] = "Draagt uw genade mij";
  editLines(sections[1]!, lines);
  assert.equal(changesAt(sections[1]!).size, 0);
});

test("another part can be chosen for a section", () => {
  const sheet = matchedSheet(song, labelled);
  const refrein = sheet.parts.find((p) => p.lines.length === 3)!;
  usePart(sheet.sections[0]!, refrein);
  assert.deepEqual(sheet.sections[0]!.lines.length, 4);
  usePart(sheet.sections[0]!, null);
  assert.deepEqual(sheet.sections[0]!.lines, []);
});

// Lines of the lyrics that come back.

const repeating = lyricsSections(
  "VERSE\nO night divine\nThe stars\n\nCHORUS\nFall down\nO night divine,\n\nTAG\nO night divine",
);

test("pasted Dutch is copied to the same line elsewhere, where there is none", () => {
  const { sections } = matchedSheet(
    repeating,
    "Couplet\nO heil'ge nacht\nDe sterren\n\nRefrein\nVal neer\nDie nacht",
  );
  assert.deepEqual(sections[1]!.lines, ["Val neer", "Die nacht"]);
  assert.deepEqual(sections[2]!.lines, ["O heil'ge nacht"]);
  assert.equal(changesAt(sections[2]!).get(0)?.kind, "copied");
});

test("copies follow the line that was changed, and what someone typed stays", () => {
  const { sections } = sheetOf(repeating, null);
  const [verse, chorusSection, tag] = sections;
  verse!.lines = ["Oud"];
  chorusSection!.lines = ["", "Anders"];
  assert.deepEqual(copyRepeats(sections, verse!, [0]), [tag]);
  verse!.lines = ["Nieuw"];
  copyRepeats(sections, verse!, [0]);
  assert.deepEqual(tag!.lines, ["Nieuw"]);
  assert.equal(tag!.changes.length, 1);
  assert.deepEqual(chorusSection!.lines, ["", "Anders"]);
  verse!.lines = [""];
  copyRepeats(sections, verse!, [0]);
  assert.deepEqual(tag!.lines, [""], "also when it is emptied");
});

test("an edited copy leaves the line it came from alone", () => {
  const { sections } = matchedSheet(
    lyricsSections("VERSE\nHallelujah\nHallelujah\nAmen"),
    "Couplet\nHalleluja",
  );
  const [section] = sections;
  assert.deepEqual(section!.lines, ["Halleluja", "Halleluja", ""]);
  editLines(section!, ["Halleluja", "Prijs de Heer", ""]);
  assert.equal(changesAt(section!).size, 0);
});

test("a copy is never the source of other copies", () => {
  const { sections } = sheetOf(repeating, null);
  const [verse, chorusSection, tag] = sections;
  chorusSection!.lines = ["Val neer", "Oud"];
  copyRepeats(sections);
  assert.deepEqual([verse!.lines[0], tag!.lines[0]], ["Oud", "Oud"]);
  usePart(chorusSection!, { label: "Refrein 2", lines: ["Val", "Nieuw"] });
  copyRepeats(sections, chorusSection!, [0, 1]);
  assert.deepEqual([verse!.lines[0], tag!.lines[0]], ["Nieuw", "Nieuw"]);
  usePart(chorusSection!, null);
  copyRepeats(sections, chorusSection!, [0, 1]);
  copyRepeats(sections);
  assert.deepEqual(chorusSection!.lines, [], "the old Dutch doesn't return");
});

test("a line without words has no repeats", () => {
  const { sections } = sheetOf(lyricsSections("VERSE\n...\n\nTAG\n…"), null);
  sections[0]!.lines = ["Ja"];
  assert.deepEqual(copyRepeats(sections, sections[0]!, [0]), []);
});

test("the arrangement is named only when the title doesn't name it", () => {
  assert.equal(
    songName("O Holy Night (Keith & Kristyn Getty)", "Keith & Kristyn Getty"),
    "O Holy Night (Keith & Kristyn Getty)",
  );
  assert.equal(
    songName("Amazing Grace", "Alan Jackson"),
    "Amazing Grace (Alan Jackson)",
  );
});
