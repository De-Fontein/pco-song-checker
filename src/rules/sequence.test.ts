import { test } from "node:test";
import assert from "node:assert/strict";
import { isHeaded, linesOf, sectionsOf } from "./chart.ts";
import { sequenceRules as checks } from "./sequence.ts";
import { withSeverities } from "./severity.ts";
import { defaults } from "./settings.ts";
import { amazingGrace } from "./fixtures/amazing-grace.ts";

// With the default severities, as the checker shows them.
const sequenceRules = (...args: Parameters<typeof checks>) =>
  withSeverities(checks(...args), {});

const base = amazingGrace.arrangements[0]!;

test("headers are lines with an allowed or Dutch label and an optional number", () => {
  const headers = (chart: string) =>
    sectionsOf(linesOf(chart), defaults)
      .filter(isHeaded)
      .map((s) => s.header);
  assert.deepEqual(
    headers(base.chordChart).map((h) => h.text),
    ["INTRO", "VERSE 1", "VERSE 2", "INSTRUMENTAL", "VERSE 3", "VERSE 4"],
  );
  assert.deepEqual(
    headers("Chorus\nPre-Chorus 2\nVERSE ONE\nVerse 1 and more\nRefrein"),
    [
      { text: "Chorus", label: "Chorus", number: null, key: "CHORUS" },
      {
        text: "Pre-Chorus 2",
        label: "Pre-Chorus",
        number: "2",
        key: "PRECHORUS",
      },
      { text: "Refrein", label: "Refrein", number: null, key: "REFREIN" },
    ],
  );
});

test("sequence and headers match, ignoring case and hyphens", () => {
  assert.equal(
    sequenceRules(base, defaults).find((f) => f.rule === "ruleSequenceHeaders")
      ?.status,
    "pass",
  );
  const chart = "PRECHORUS\nLa\n\nCHORUS\nLa";
  assert.equal(
    sequenceRules(
      { ...base, chordChart: chart, sequence: ["Pre-Chorus", "Chorus"] },
      defaults,
    ).find((f) => f.rule === "ruleSequenceHeaders")?.status,
    "pass",
  );
});

test("missing and unused headers are named", () => {
  const finding = sequenceRules(
    { ...base, sequence: ["Intro", "Verse 1", "Chorus"] },
    defaults,
  ).find((f) => f.rule === "ruleSequenceHeaders");
  const { marks, ...rest } = finding!;
  assert.deepEqual(rest, {
    rule: "ruleSequenceHeaders",
    status: "error",
    details: ["Chorus", "VERSE 2", "INSTRUMENTAL", "VERSE 3", "VERSE 4"],
  });
  const lines = base.chordChart.split(/\r?\n/);
  assert.deepEqual(
    marks!.map((m) => lines[m.line]!.slice(m.start, m.end)),
    ["VERSE 2", "INSTRUMENTAL", "VERSE 3", "VERSE 4"],
    "only headers can be marked",
  );
});

test("hint to check the sheet music for an intro, instrumental or outro the lyrics lack", () => {
  const hint = (chordChart: string) =>
    sequenceRules({ ...base, chordChart }, defaults).find(
      (f) => f.rule === "ruleSheetMusicSections",
    );
  assert.deepEqual(hint(base.chordChart), {
    rule: "ruleSheetMusicSections",
    status: "info",
    details: ["OUTRO"],
  });
  assert.equal(
    hint("INTRO\n\nVERSE\nLa\n\nINSTRUMENTAL 1\n\nOutro\n"),
    undefined,
  );
});

test("without a sequence the headers are not called unused: ruleSequence reports it", () => {
  assert.deepEqual(
    sequenceRules({ ...base, sequence: [] }, defaults).map((f) => f.rule),
    ["ruleSheetMusicSections"],
  );
});
