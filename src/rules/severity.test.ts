import { test } from "node:test";
import assert from "node:assert/strict";
import { changeFor, fixableFindings } from "./changes.ts";
import { checkSong, summarize } from "./check.ts";
import { amazingGrace } from "./fixtures/amazing-grace.ts";
import { defaults } from "./settings.ts";
import {
  withSeverities as applySeverities,
  type RuleId,
  type Severities,
} from "./severity.ts";
import type { Arrangement, Finding, Song } from "./types.ts";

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

test("a rule that fails gets its default, and a notice is always informative", () => {
  const failed = (rule: RuleId) => ({ rule, passed: false });
  assert.deepEqual(
    applySeverities(
      [failed("ruleMedia"), failed("ruleKeys"), failed("ruleSlidesUnread")],
      {},
    ),
    [
      { rule: "ruleMedia", status: "warning" },
      { rule: "ruleKeys", status: "error" },
      { rule: "ruleSlidesUnread", status: "info" },
    ],
  );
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
