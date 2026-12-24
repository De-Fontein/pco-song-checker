import { test } from "node:test";
import assert from "node:assert/strict";
import { changeFor, fixableFindings } from "./changes.ts";
import { checkSong, summarize } from "./check.ts";
import { amazingGrace } from "./fixtures/amazing-grace.ts";
import { defaults } from "./settings.ts";
import {
  defaultSeverity,
  notices,
  readSeverities,
  type Severities,
} from "./severity.ts";
import type { Arrangement, Attachment, Finding, Song } from "./types.ts";

const base = amazingGrace.arrangements[0]!;
const withSeverities = (severities: Severities) => ({
  ...defaults,
  severities,
});
const all = (song: Song, severities: Severities = {}): Finding[] => {
  const report = checkSong(song, withSeverities(severities));
  return [...report.song, ...report.arrangements.flatMap((a) => a.findings)];
};
const statusOf = (rule: string, song: Song, severities: Severities = {}) =>
  all(song, severities).find((f) => f.rule === rule)?.status;
const songWith = (
  song: Partial<Song>,
  arrangement: Partial<Arrangement> = {},
): Song => ({
  ...amazingGrace,
  ...song,
  arrangements: [{ ...base, ...arrangement }],
});

const pdf: Attachment = {
  filename: "lead.pdf",
  pcoType: "AttachmentS3",
  contentType: "application/pdf",
};
const long = "Dit is een regel die net iets te lang is, ja!";

// Together these songs fail every rule at least once.
const badSongs: Song[] = [
  amazingGrace,
  songWith(
    { bundel: "Eigen", author: null, taal: "Nederlands" },
    {
      name: "Default",
      bpm: null,
      keys: [],
      sequence: [],
      attachments: [pdf],
      controle: "Done",
      chordChart: "",
      language: {
        isReliable: true,
        languages: [{ language: "en", percentage: 99 }],
      },
    },
  ),
  songWith(
    { bundel: "Opwekking", ccliNumber: null, taal: "Nederlands" },
    {
      keys: [
        {
          name: "Origineel",
          startingKey: "D",
          startingMinor: false,
          attachments: [pdf],
        },
      ],
      slides: { fingerprint: "old" },
      chordChart: [
        "COUPLET",
        "",
        "heer, Rots  ",
        "",
        "",
        `${long}`,
        "",
        "Een (x2)",
        "Twee (To Chorus)",
        "“Drie”",
        long,
        "",
        "C G Am",
        "(1) - vier",
        "",
        "CHORUS 1",
        "Zelfde",
        "",
        "BRIDGE",
        "Zelfde",
        "",
        "TAG",
        "Een",
        "",
        "TAG",
        "Twee",
        "",
        "INTRO",
        "Tekst",
      ].join("\n"),
    },
  ),
  songWith({}, { chordChart: "Amazing grace" }),
  songWith({}, { bilingual: null }),
  songWith(
    {},
    {
      bilingual: {
        filename: "EN-NL.txt",
        text: "VERSE 1\nOther words\n \t\nEen\nTwee",
      },
    },
  ),
];

test("the settings list every rule, with the severity the rule itself gives", () => {
  const failing = badSongs
    .flatMap((song) => all(song))
    .filter((f) => f.status !== "pass" && !notices.includes(f.rule));
  const given = Object.fromEntries(failing.map((f) => [f.rule, f.status]));
  const byName = (rules: Record<string, string>) =>
    Object.fromEntries(
      Object.entries(rules).sort(([a], [b]) => (a < b ? -1 : 1)),
    );
  assert.deepEqual(byName(given), byName(defaultSeverity));
  for (const f of failing) {
    assert.equal(f.status, defaultSeverity[f.rule], `${f.rule} varies`);
  }
});

test("a chosen severity replaces the rule's own, and a passed rule stays passed", () => {
  for (const chosen of ["error", "warning", "info"] as const) {
    assert.equal(
      statusOf("ruleBlockLines", amazingGrace, { ruleBlockLines: chosen }),
      chosen,
    );
  }
  assert.equal(
    statusOf("ruleCcliNumber", amazingGrace, { ruleCcliNumber: "warning" }),
    "pass",
  );
  const [plain, softer] = [{}, { ruleBlockLines: "info" } as const].map((s) =>
    all(amazingGrace, s).find((f) => f.rule === "ruleBlockLines"),
  );
  assert.deepEqual(softer, { ...plain, status: "info" }, "marks stay");
});

test("a rule set to none is gone, also when it passes", () => {
  const none = { ruleBlockLines: "none", ruleCcliNumber: "none" } as const;
  assert.equal(statusOf("ruleBlockLines", amazingGrace, none), undefined);
  assert.equal(statusOf("ruleCcliNumber", amazingGrace, none), undefined);
  assert.equal(all(amazingGrace, none).length, all(amazingGrace).length - 2);
  const { errors } = summarize(checkSong(amazingGrace, withSeverities(none)));
  assert.equal(errors, 1, "only the lead sheet is left");
});

test("Controle Done counts what must be fixed under the chosen severities", () => {
  const done = songWith({}, { controle: "Done" });
  const softer = { ruleBlockLines: "warning", ruleLeadSheet: "none" } as const;
  assert.equal(statusOf("ruleControleDone", done), "error");
  assert.equal(statusOf("ruleControleDone", done, softer), "pass");
  assert.equal(
    statusOf("ruleControleDone", done, { ...softer, ruleMedia: "error" }),
    "pass",
    "a stricter rule that passes blocks nothing",
  );
  assert.equal(
    statusOf("ruleControleDone", done, {
      ...softer,
      ruleOrigineelKey: "error",
    }),
    "error",
  );
  assert.equal(
    statusOf("ruleControleDone", done, { ruleControleDone: "warning" }),
    "warning",
    "its own severity counts too",
  );
});

test("a rule keeps its fix at another severity and has none when it isn't checked", () => {
  const settings = (s: Severities) => withSeverities(s);
  const change = (s: Severities) =>
    changeFor(amazingGrace, "ruleCopyrightClean", null, settings(s));
  const fixable = (s: Severities) =>
    fixableFindings(amazingGrace, settings(s)).some(
      (f) => f.rule === "ruleCopyrightClean",
    );
  assert.ok(change({ ruleCopyrightClean: "info" }));
  assert.ok(fixable({ ruleCopyrightClean: "info" }));
  assert.equal(change({ ruleCopyrightClean: "none" }), null);
  assert.equal(fixable({ ruleCopyrightClean: "none" }), false);
});

test("saved severities: what isn't a known rule and severity is ignored and named", () => {
  assert.deepEqual(readSeverities(undefined), { severities: {}, ignored: [] });
  assert.deepEqual(
    readSeverities({
      ruleMedia: "error",
      ruleKeys: "none",
      ruleLeadSheet: "loud",
      ruleGone: "error",
      ruleSlidesUnread: "none",
      constructor: "none",
      ruleSequence: null,
    }),
    {
      severities: { ruleMedia: "error", ruleKeys: "none" },
      ignored: [
        "ruleLeadSheet",
        "ruleGone",
        "ruleSlidesUnread",
        "constructor",
        "ruleSequence",
      ],
    },
  );
  for (const junk of [null, "none", 3, ["error"]]) {
    assert.deepEqual(readSeverities(junk).severities, {}, String(junk));
  }
});
