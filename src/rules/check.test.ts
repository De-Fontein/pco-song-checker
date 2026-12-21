import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { checkSong, summarize } from "./check.ts";
import { amazingGrace } from "./fixtures/amazing-grace.ts";
import type { Finding, Song } from "./types.ts";

const byRule = (findings: Finding[]) =>
  Object.fromEntries(findings.map((f) => [f.rule, f.status]));

test("Amazing Grace as it is in PCS", () => {
  const report = checkSong(amazingGrace);
  assert.deepEqual(byRule(report.song), {
    ruleCcliNumber: "pass",
    ruleCopyrightAuthor: "pass",
    ruleCopyrightClean: "warning",
    ruleCopyrightSplit: "warning",
  });
  assert.deepEqual(byRule(report.arrangements[0]!.findings), {
    ruleArrangementName: "pass",
    ruleKeys: "pass",
    ruleOrigineelKey: "warning",
    ruleBpmMeter: "pass",
    ruleMedia: "pass",
    ruleLeadSheet: "error",
    ruleSequence: "pass",
    // The fixture's Controle is "To Do".
    ruleControleChecked: "warning",
    ruleSheetMusicSections: "info",
    ruleSequenceHeaders: "pass",
    ruleLyricsNotEmpty: "pass",
    ruleHeadersPresent: "pass",
    ruleHeaderLabels: "pass",
    ruleHeaderRepeated: "pass",
    ruleHeaderSingleNumber: "pass",
    ruleHeaderBlankLine: "pass",
    ruleDuplicateSections: "pass",
    ruleBlockLines: "error",
    ruleLineLength: "pass",
    ruleTrailingSpaces: "pass",
    ruleEmptyLines: "pass",
    ruleSpecialCharacters: "pass",
    ruleDivineNames: "pass",
    ruleDeityPronouns: "info",
    ruleDivineTitles: "pass",
    ruleMidSentenceCapital: "info",
    ruleRepeatMarkers: "pass",
    ruleDirections: "pass",
    // The fixture's file is named "Amazing Grace EN-NL.txt".
    ruleBilingualFile: "pass",
    ruleBilingualName: "warning",
    ruleBilingualPairs: "pass",
    ruleBilingualEnglish: "pass",
    ruleBilingualHeaders: "pass",
    ruleBilingualBlankLines: "pass",
    ruleSlidesMissing: "warning",
    ruleControleDone: "pass",
  });
});

test("Controle is not Done while errors are open", () => {
  const arrangement = { ...amazingGrace.arrangements[0]!, controle: "Done" };
  const done = (song: Song) =>
    checkSong(song).arrangements[0]!.findings.find(
      (f) => f.rule === "ruleControleDone",
    )!.status;
  assert.equal(done({ ...amazingGrace, arrangements: [arrangement] }), "error");
  const fixed = {
    ...arrangement,
    keys: [
      {
        name: "Origineel",
        startingKey: "G",
        startingMinor: false,
        attachments: amazingGrace.arrangements[0]!.keys[0]!.attachments,
      },
    ],
  };
  // As a Dutch song its 4-line blocks are fine, so no errors are left.
  assert.equal(
    done({ ...amazingGrace, taal: "Nederlands", arrangements: [fixed] }),
    "pass",
  );
  assert.equal(
    done({
      ...amazingGrace,
      taal: "Nederlands",
      ccliNumber: null,
      arrangements: [fixed],
    }),
    "error",
  );
});

test("every rule has a message", () => {
  const messages = JSON.parse(
    readFileSync(
      new URL("../../_locales/en/messages.json", import.meta.url),
      "utf8",
    ),
  );
  const songs: Song[] = [
    amazingGrace,
    { ...amazingGrace, bundel: "Opwekking" },
    { ...amazingGrace, bundel: "Eigen", ccliNumber: null },
  ];
  const rules = new Set(
    songs.flatMap((s) => {
      const r = checkSong(s);
      return [...r.song, ...r.arrangements.flatMap((a) => a.findings)].map(
        (f) => f.rule,
      );
    }),
  );
  rules.add("ruleArrangementBundelName");
  for (const rule of [
    "ruleChordBrackets",
    "ruleChordSections",
    "ruleCanonDash",
  ]) {
    rules.add(rule);
  }
  for (const rule of rules) {
    assert.ok(messages[rule]?.message, rule);
  }
});

test("summary counts the song plus the arrangement on screen", () => {
  const report = checkSong(amazingGrace);
  const all = summarize(report);
  assert.deepEqual(
    [all.errors, all.warnings, all.arrangements.length],
    [2, 6, 1],
  );
  const one = summarize(report, amazingGrace.arrangements[0]!.id);
  assert.deepEqual(
    [one.errors, one.warnings, one.arrangements.length],
    [2, 6, 1],
  );
  const other = summarize(report, "archived-or-unknown");
  assert.deepEqual(
    [other.errors, other.warnings, other.arrangements.length],
    [0, 2, 0],
  );
});
