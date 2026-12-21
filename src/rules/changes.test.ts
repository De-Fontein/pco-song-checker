import { test } from "node:test";
import assert from "node:assert/strict";
import {
  apiFixes,
  changeFor,
  cleanCopyright,
  fixableFindings,
  renameSequence,
  sequenceAfterHeaderFix,
} from "./changes.ts";
import { defaults } from "./settings.ts";
import { amazingGrace } from "./fixtures/amazing-grace.ts";
import type { Arrangement } from "./types.ts";

const arrangement = amazingGrace.arrangements[0]!;
const withArrangement = (over: Partial<Arrangement>) => ({
  ...amazingGrace,
  arrangements: [{ ...arrangement, ...over }],
});

test("copyright noise goes", () => {
  assert.equal(
    cleanCopyright(" © 2010 Thankyou Music "),
    "2010 Thankyou Music",
  );
  assert.equal(
    cleanCopyright("Copyright 2014 Hillsong Music"),
    "2014 Hillsong Music",
  );
  assert.equal(
    cleanCopyright("2016 Bethel Music, Resterende deel is niet aangesloten"),
    "2016 Bethel Music",
  );
  assert.equal(
    cleanCopyright("2016 Bethel Music. Remaining portion is unaffiliated"),
    "2016 Bethel Music",
  );
});

test("a copyright that is only noise gets no change", () => {
  assert.equal(
    changeFor({ ...amazingGrace, copyright: "©" }, "ruleCopyrightClean", null),
    null,
  );
});

test("a clean copyright gets no change", () => {
  assert.equal(
    changeFor(
      { ...amazingGrace, copyright: "Public Domain" },
      "ruleCopyrightClean",
      null,
    ),
    null,
  );
});

test("the copyright change saves the cleaned text on the song", () => {
  assert.deepEqual(
    changeFor(
      { ...amazingGrace, copyright: " © 2010 Thankyou Music" },
      "ruleCopyrightClean",
      null,
    ),
    { kind: "song", attributes: { copyright: "2010 Thankyou Music" } },
  );
});

test("one arrangement gets the Bundel name", () => {
  assert.deepEqual(
    changeFor(
      { ...amazingGrace, bundel: "Sela" },
      "ruleArrangementBundelName",
      null,
    ),
    {
      kind: "arrangement",
      arrangementId: arrangement.id,
      attributes: { name: "Sela" },
    },
  );
});

test("with several arrangements the Bundel name gets no change", () => {
  const song = {
    ...amazingGrace,
    bundel: "Sela",
    arrangementNames: ["Alan Jackson", "Piano"],
  };
  assert.equal(changeFor(song, "ruleArrangementBundelName", null), null);
});

test("Controle Done with open errors goes back to To Do", () => {
  const song = withArrangement({ controle: "Done", bpm: null });
  assert.deepEqual(changeFor(song, "ruleControleDone", arrangement.id), {
    kind: "controle",
    arrangementId: arrangement.id,
  });
});

test("a lyrics fix becomes the fixed chord chart", () => {
  const song = withArrangement({ chordChart: "VERSE\nHeer U bent goed  " });
  assert.deepEqual(changeFor(song, "ruleTrailingSpaces", arrangement.id), {
    kind: "arrangement",
    arrangementId: arrangement.id,
    attributes: { chord_chart: "VERSE\nHeer U bent goed" },
  });
});

test("a header fix renames the sequence item with it", () => {
  const song = withArrangement({
    chordChart: "VERSE 1\nEen",
    sequence: ["Verse 1"],
  });
  assert.deepEqual(changeFor(song, "ruleHeaderSingleNumber", arrangement.id), {
    kind: "arrangement",
    arrangementId: arrangement.id,
    attributes: { chord_chart: "VERSE\nEen", sequence: ["Verse"] },
  });
});

test("a split header leaves its sequence items alone", () => {
  assert.equal(
    renameSequence(
      ["Verse", "Verse"],
      "VERSE\nEen\n\nVERSE\nTwee",
      "VERSE 1\nEen\n\nVERSE 2\nTwee",
      defaults,
    ),
    null,
  );
});

test("an arrangement of another song gets no change", () => {
  assert.equal(changeFor(amazingGrace, "ruleTrailingSpaces", "999"), null);
});

test("the sequence follows the header fix of a chart typed in the editor", () => {
  assert.deepEqual(
    sequenceAfterHeaderFix(
      ["Verse 1", "Chorus"],
      "VERSE 1\nEen\n\nCHORUS\nTwee",
      defaults,
    ),
    ["Verse", "Chorus"],
  );
});

test('the unaffiliated note goes with the "and" CCLI puts before it', () => {
  assert.equal(
    cleanCopyright(
      "2026 Integrated Songs and Resterende deel is niet aangesloten",
    ),
    "2026 Integrated Songs",
  );
  assert.equal(
    cleanCopyright(
      "2026 Integrated Songs and Remaining portion is unaffiliated",
    ),
    "2026 Integrated Songs",
  );
});

test("a lyrics fix that changes nothing gives no change", () => {
  const chart = "VERSE\nEen";
  assert.equal(
    apiFixes.ruleTrailingSpaces!({
      song: amazingGrace,
      arrangement: { ...arrangement, chordChart: chart },
      finding: { rule: "ruleTrailingSpaces", status: "warning", marks: [] },
      settings: defaults,
    }),
    null,
  );
});

test("the fixable findings are those with a change, by arrangement", () => {
  const song = {
    ...amazingGrace,
    copyright: "© 2010 Thankyou Music",
    arrangements: [{ ...arrangement, chordChart: "VERSE\nHeer  " }],
  };
  const fixable = fixableFindings(song);
  assert.deepEqual(
    fixable.filter((f) =>
      ["ruleCopyrightClean", "ruleTrailingSpaces"].includes(f.rule),
    ),
    [
      { rule: "ruleCopyrightClean", arrangementId: null },
      { rule: "ruleTrailingSpaces", arrangementId: arrangement.id },
    ],
  );
});

test("a Bundel name with several arrangements isn't fixable", () => {
  const song = {
    ...amazingGrace,
    bundel: "Sela",
    arrangementNames: ["Alan Jackson", "Piano"],
  };
  assert.ok(
    !fixableFindings(song).some((f) => f.rule === "ruleArrangementBundelName"),
  );
});

test("missing and out-of-date slides are fixed by making them again", () => {
  const missing = withArrangement({ slides: null });
  const outdated = withArrangement({ slides: { fingerprint: "OTHER" } });
  const change = { kind: "slides", arrangementId: arrangement.id };
  assert.deepEqual(
    changeFor(missing, "ruleSlidesMissing", arrangement.id),
    change,
  );
  assert.deepEqual(
    changeFor(outdated, "ruleSlidesOutdated", arrangement.id),
    change,
  );
  assert.ok(
    fixableFindings(missing).some((f) => f.rule === "ruleSlidesMissing"),
  );
});

test("slides that can't be made get no change", () => {
  const song = withArrangement({ lyrics: "No headers here", slides: null });
  const context = {
    song,
    arrangement: song.arrangements[0]!,
    finding: { rule: "ruleSlidesMissing", status: "warning" as const },
    settings: defaults,
  };
  assert.equal(apiFixes.ruleSlidesMissing!(context), null);
  assert.equal(apiFixes.ruleSlidesOutdated!(context), null);
});
