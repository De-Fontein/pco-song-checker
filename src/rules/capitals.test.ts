import { test } from "node:test";
import assert from "node:assert/strict";
import { capitalRules as checks } from "./capitals.ts";
import { withSeverities } from "./severity.ts";
import { defaults } from "./settings.ts";
import { amazingGrace } from "./fixtures/amazing-grace.ts";
import type { Finding, Song } from "./types.ts";

// With the default severities, as the checker shows them.
const capitalRules = (...args: Parameters<typeof checks>) =>
  withSeverities(checks(...args), {});

const base = amazingGrace.arrangements[0]!;
const check = (chordChart: string, taal: string | null = "Nederlands") =>
  capitalRules(
    { ...base, chordChart },
    { ...amazingGrace, taal } as Song,
    defaults,
  );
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

test("Amazing Grace", () => {
  const findings = capitalRules(base, amazingGrace, defaults);
  assert.deepEqual(find(findings, "ruleDivineNames"), {
    rule: "ruleDivineNames",
    status: "pass",
  });
  assert.deepEqual(find(findings, "ruleDeityPronouns"), {
    rule: "ruleDeityPronouns",
    status: "info",
    details: ["Lord", "His", "He"],
  });
  assert.deepEqual(find(findings, "ruleDivineTitles"), {
    rule: "ruleDivineTitles",
    status: "pass",
  });
  const midSentence = find(findings, "ruleMidSentenceCapital")!;
  assert.equal(midSentence.status, "info");
  assert.equal(midSentence.details!.length, 11);
  assert.ok(
    !midSentence.details!.includes("I once was lost but now am found"),
    '"I" is always a capital',
  );
});

test("God, Heer, Jezus, Christus and Heilige Geest are written exactly like that", () => {
  assert.deepEqual(
    find(
      check(
        "VERSE\nde heer is goed\nJezus, god van mij\nkom heilige Geest\nHEER, U bent trouw",
      ),
      "ruleDivineNames",
    ),
    {
      rule: "ruleDivineNames",
      status: "error",
      details: ["heer", "god", "heilige Geest", "HEER"],
    },
  );
  assert.equal(
    find(
      check("VERSE\nDe Heer is heerlijk\nGodheid en goddelijk"),
      "ruleDivineNames",
    )!.status,
    "pass",
  );
});

test("pronouns that may refer to God depend on the language", () => {
  assert.deepEqual(
    find(
      check("VERSE\nU bent goed\nik zing voor u\nZijn liefde"),
      "ruleDeityPronouns",
    ),
    { rule: "ruleDeityPronouns", status: "info", details: ["U", "u", "Zijn"] },
  );
  assert.equal(
    find(check("VERSE\nYou are good", "Nederlands"), "ruleDeityPronouns")!
      .status,
    "pass",
  );
  assert.deepEqual(
    find(
      check("VERSE\nYou are good\nU bent goed", "Overig"),
      "ruleDeityPronouns",
    )!.details,
    ["You", "U"],
  );
});

test("other names for God", () => {
  assert.deepEqual(
    find(
      check("VERSE\nMijn rots en mijn Vader\nhet Lam van God"),
      "ruleDivineTitles",
    ),
    {
      rule: "ruleDivineTitles",
      status: "info",
      details: ["rots", "Vader", "Lam"],
    },
  );
  assert.equal(
    find(check("VERSE\nRotsvast en vaderland"), "ruleDivineTitles")!.status,
    "pass",
  );
});

test("a capital at the start of a line in the middle of a sentence", () => {
  assert.deepEqual(
    find(
      check(
        "VERSE\nik zing\nVan uw trouw.\nDan zing ik\n\nVERSE 2\nNieuw blok",
      ),
      "ruleMidSentenceCapital",
    ),
    {
      rule: "ruleMidSentenceCapital",
      status: "info",
      details: ["Van uw trouw."],
    },
  );
  assert.equal(
    find(check("VERSE\nik zing\nHeer, U bent goed"), "ruleMidSentenceCapital")!
      .status,
    "pass",
  );
});

test("chords and chord lines are not read as capitals", () => {
  assert.equal(
    find(
      check(
        "VERSE 1\nwe zingen\n[|] [Fsus]   (4/4)[|] [Bb]   [|]\nvoor [G]altijd",
      ),
      "ruleMidSentenceCapital",
    )?.status,
    "pass",
  );
});

test("marks point at the words in the chord chart, chords included", () => {
  assert.deepEqual(
    marked(
      "VERSE\nde [G]heer is goed\nkom [C]heilige Geest",
      "ruleDivineNames",
    ),
    ["heer", "heilige Geest"],
  );
  assert.deepEqual(
    marked(
      "VERSE\n[G]Heer, [C]U bent goed\nik zing voor [D]u",
      "ruleDeityPronouns",
    ),
    ["U", "u"],
  );
  assert.deepEqual(marked("VERSE\nmijn [G]Rots", "ruleDivineTitles"), ["Rots"]);
  assert.deepEqual(
    marked("VERSE\nkom heilige [G]Geest", "ruleDivineNames"),
    ["heilige [G]Geest"],
    "a chord between the words of a name",
  );
  assert.equal(
    find(check("VERSE\nkom Heilige [G]Geest"), "ruleDivineNames")!.status,
    "pass",
    "the chord is not part of the spelling",
  );
  assert.deepEqual(
    marked("VERSE\nik zing\n  [G]Van uw trouw.", "ruleMidSentenceCapital"),
    ["Van"],
  );
});
