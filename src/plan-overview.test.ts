import { test } from "node:test";
import assert from "node:assert/strict";
import { overviewOf, type CheckedSong } from "./plan-overview.ts";
import { amazingGrace } from "./rules/fixtures/amazing-grace.ts";
import { defaults } from "./rules/settings.ts";
import type { Severities } from "./rules/severity.ts";
import type { Song } from "./rules/types.ts";

const planned = (title: string, arrangementId: string | null = "1") => ({
  songId: "9",
  arrangementId,
  title,
});
const checked = (song: Song, title = song.title): CheckedSong => ({
  planned: { songId: song.id, arrangementId: song.arrangements[0]!.id, title },
  song,
});
// Amazing Grace fails two rules that must be fixed (block lines, lead sheet), which each test sets itself.
// The other rules it fails are off.
const only = (severities: Severities) => ({
  ...defaults,
  severities: {
    ruleCopyrightClean: "none",
    ruleCopyrightSplit: "none",
    ruleOrigineelKey: "none",
    ruleControleChecked: "none",
    ruleBilingualName: "none",
    ruleSlidesMissing: "none",
    ...severities,
  } as Severities,
});
const nothingToFix = only({ ruleBlockLines: "none", ruleLeadSheet: "none" });

test("a song's must fixes come before its should fixes, and both are counted", () => {
  // In the report the lead sheet comes first.
  const settings = only({ ruleBlockLines: "error", ruleLeadSheet: "warning" });
  const overview = overviewOf([checked(amazingGrace)], settings);
  assert.deepEqual(
    overview.toFix.map((s) => s.findings.map((f) => [f.rule, f.status])),
    [
      [
        ["ruleBlockLines", "error"],
        ["ruleLeadSheet", "warning"],
      ],
    ],
  );
  const swapped = overviewOf(
    [checked(amazingGrace)],
    only({ ruleBlockLines: "warning", ruleLeadSheet: "error" }),
  );
  assert.deepEqual(
    swapped.toFix[0]!.findings.map((f) => f.rule),
    ["ruleLeadSheet", "ruleBlockLines"],
  );
  assert.deepEqual([overview.errors, overview.warnings], [1, 1]);
});

test("the counts add up over the songs, which stay in plan order", () => {
  const settings = only({ ruleBlockLines: "error", ruleLeadSheet: "warning" });
  const other = { ...amazingGrace, id: "8", title: "A Later Song" };
  const overview = overviewOf(
    [checked(amazingGrace), checked(other)],
    settings,
  );
  assert.deepEqual([overview.errors, overview.warnings], [2, 2]);
  assert.deepEqual(
    overview.toFix.map((s) => s.planned.title),
    ["Amazing Grace", "A Later Song"],
  );
});

test("informative findings don't make a song one to fix", () => {
  const settings = only({ ruleBlockLines: "info", ruleLeadSheet: "none" });
  const overview = overviewOf([checked(amazingGrace)], settings);
  assert.deepEqual(overview.toFix, []);
  assert.equal(overview.good, 1);
});

test("a song-wide finding counts too", () => {
  const song = { ...amazingGrace, copyright: null };
  const overview = overviewOf([checked(song)], nothingToFix);
  assert.deepEqual(
    overview.toFix.map((s) => s.findings.map((f) => f.rule)),
    [["ruleCopyrightAuthor"]],
  );
});

test("a song is named by its own title, not the plan item's", () => {
  const song = { ...amazingGrace, copyright: null };
  const overview = overviewOf([checked(song, "Old title")], nothingToFix);
  assert.equal(overview.toFix[0]!.planned.title, "Amazing Grace");
});

test("songs that couldn't be checked are named and never count as good", () => {
  const loose = planned("Loose Song", null);
  const broken = planned("Broken Song");
  const overview = overviewOf(
    [
      { planned: loose, song: null },
      { planned: broken, song: null },
      checked(amazingGrace),
    ],
    nothingToFix,
  );
  assert.deepEqual(overview, {
    toFix: [],
    good: 1,
    noArrangement: [loose],
    failed: [broken],
    errors: 0,
    warnings: 0,
  });
});
