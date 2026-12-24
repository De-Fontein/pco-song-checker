import { test } from "node:test";
import assert from "node:assert/strict";
import { bilingualFileOf, bilingualRules as checks } from "./bilingual.ts";
import { withSeverities } from "./severity.ts";
import { amazingGrace } from "./fixtures/amazing-grace.ts";
import { defaults } from "./settings.ts";
import type { Arrangement, Finding, Song } from "./types.ts";

// With the default severities, as the checker shows them.
const bilingualRules = (...args: Parameters<typeof checks>) =>
  withSeverities(checks(...args), {});

const chart = [
  "INTRO",
  "",
  "VERSE 1",
  "Amazing grace how sweet the sound",
  "That saved a wretch like me",
  "I once was lost but now am found",
  "Was blind but now I see",
  "",
  "VERSE 2",
  "'Twas grace that taught my heart to fear",
  "And grace my fears relieved",
  "",
  "OUTRO",
  "",
].join("\r\n");

// The format of the EN-NL files in PCS: CRLF, an English block then its Dutch block, invisible characters for empty slides.
const fileLines = [
  "INTRO",
  "\u200E ",
  "",
  "\u200E ",
  "",
  "VERSE 1",
  "Amazing grace how sweet the sound",
  "That saved a wretch like me",
  "",
  "Genade, zo oneindig groot,",
  "dat ik, verloren mens,",
  "",
  "I once was lost but now am found",
  "Was blind but now I see",
  "",
  "nu vrij ben van de dood,",
  "en weer Gods liefde ken.",
  "",
  "VERSE 2",
  "\u2019Twas grace that taught my heart to fear\t",
  "And grace my fears relieved",
  "",
  "Genade leerde mij ontzag",
  "en nam mijn angst weer weg",
  "",
  "OUTRO",
  "\u3164",
  "",
  "\u3164",
];
const file = (lines: string[] = fileLines) => lines.join("\r\n");
const replaced = (from: string, to: string[]) =>
  fileLines.flatMap((l) => (l === from ? to : [l]));

const base: Arrangement = {
  ...amazingGrace.arrangements[0]!,
  chordChart: chart,
  bilingual: { filename: "EN-NL.txt", text: file() },
};
const findings = (
  a: Partial<Arrangement> = {},
  song: Partial<Song> = {},
): Finding[] =>
  bilingualRules({ ...base, ...a }, { ...amazingGrace, ...song }, defaults);
const finding = (rule: string, a: Partial<Arrangement> = {}) =>
  findings(a).find((f) => f.rule === rule);
const withText = (text: string) => ({
  bilingual: { filename: "EN-NL.txt", text },
});

test("only English songs need the file", () => {
  assert.deepEqual(findings({ bilingual: null }, { taal: "Nederlands" }), []);
  assert.deepEqual(findings({ bilingual: null }, { taal: "Overig" }), []);
});

test("an English arrangement without the file is an error, and nothing else is checked", () => {
  assert.deepEqual(findings({ bilingual: null }), [
    { rule: "ruleBilingualFile", status: "error" },
  ]);
});

test("a file in the right format passes every rule", () => {
  const failed = findings().filter((f) => f.status !== "pass");
  assert.deepEqual(failed, []);
  assert.deepEqual(
    findings().map((f) => f.rule),
    [
      "ruleBilingualFile",
      "ruleBilingualName",
      "ruleBilingualPairs",
      "ruleBilingualEnglish",
      "ruleBilingualHeaders",
      "ruleBilingualBlankLines",
    ],
  );
});

test("another name is a warning naming the file, and its content is still checked", () => {
  const old = "Amazing Grace (ENG-NL).txt";
  const all = findings({ bilingual: { filename: old, text: file() } });
  assert.deepEqual(
    all.find((f) => f.rule === "ruleBilingualName"),
    { rule: "ruleBilingualName", status: "warning", details: [old] },
  );
  assert.equal(
    all.find((f) => f.rule === "ruleBilingualPairs")?.status,
    "pass",
  );
});

test("a file that couldn't be read says so and skips the content rules", () => {
  assert.deepEqual(
    findings({ bilingual: { filename: "EN-NL.txt", text: null } }),
    [
      { rule: "ruleBilingualFile", status: "pass" },
      { rule: "ruleBilingualName", status: "pass" },
      { rule: "ruleBilingualUnread", status: "info" },
    ],
  );
});

test("a Dutch block with a line too few is an error naming the section", () => {
  const text = file(fileLines.filter((l) => l !== "dat ik, verloren mens,"));
  assert.deepEqual(finding("ruleBilingualPairs", withText(text)), {
    rule: "ruleBilingualPairs",
    status: "error",
    details: ["VERSE 1"],
  });
});

test("an English block without its Dutch block is an error", () => {
  const dutch = ["Genade leerde mij ontzag", "en nam mijn angst weer weg"];
  const text = file(fileLines.filter((l) => !dutch.includes(l)));
  assert.deepEqual(finding("ruleBilingualPairs", withText(text))?.details, [
    "VERSE 2",
  ]);
});

test("English lines that differ from the lyrics are an error naming the section", () => {
  const changed = file(
    replaced("Was blind but now I see", ["Was blind but now I sing"]),
  );
  assert.deepEqual(finding("ruleBilingualEnglish", withText(changed)), {
    rule: "ruleBilingualEnglish",
    status: "error",
    details: ["VERSE 1"],
  });
});

test("a lyrics line split in two in the file counts as different", () => {
  const split = file(
    replaced("And grace my fears relieved", ["And grace", "my fears relieved"]),
  );
  assert.deepEqual(finding("ruleBilingualEnglish", withText(split))?.details, [
    "VERSE 2",
  ]);
});

test("headers missing from the file or in another order are an error", () => {
  const noOutro = file(fileLines.slice(0, fileLines.indexOf("OUTRO") - 1));
  assert.deepEqual(finding("ruleBilingualHeaders", withText(noOutro)), {
    rule: "ruleBilingualHeaders",
    status: "error",
    details: ["OUTRO"],
  });
  const verse1 = fileLines.slice(5, 18);
  const verse2 = fileLines.slice(18, 25);
  const swapped = [
    ...fileLines.slice(0, 5),
    ...verse2,
    ...verse1,
    ...fileLines.slice(25),
  ];
  assert.equal(
    finding("ruleBilingualHeaders", withText(file(swapped)))?.status,
    "error",
  );
});

test("a line of only tabs or spaces where a blank line belongs is an error", () => {
  const lines = [...fileLines];
  lines[8] = "\t\t";
  assert.deepEqual(finding("ruleBilingualBlankLines", withText(file(lines))), {
    rule: "ruleBilingualBlankLines",
    status: "error",
    details: ["VERSE 1"],
  });
  assert.equal(
    finding("ruleBilingualPairs", withText(file(lines)))?.status,
    "pass",
    "the blocks are still read as a person sees them",
  );
});

test("a byte order mark and LF line endings change nothing", () => {
  const text = "\uFEFF" + fileLines.join("\n");
  assert.deepEqual(
    findings(withText(text)).filter((f) => f.status !== "pass"),
    [],
  );
});

test("the file is EN-NL.txt, or else an older name with both languages in it", () => {
  assert.equal(
    bilingualFileOf(["Song (EN-NL).txt", "EN-NL.txt", "lead.pdf"]),
    "EN-NL.txt",
  );
  assert.equal(
    bilingualFileOf([
      "Rejoice (Nederlandse vertaling).txt",
      "Rejoice ENG-NL.txt",
    ]),
    "Rejoice ENG-NL.txt",
  );
  assert.equal(
    bilingualFileOf(["Above all NED-ENG.txt"]),
    "Above all NED-ENG.txt",
  );
  assert.equal(bilingualFileOf(["Vader en zoon.txt", "EN-NL.pdf"]), undefined);
  assert.equal(bilingualFileOf([]), undefined);
});
