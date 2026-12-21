import { test } from "node:test";
import assert from "node:assert/strict";
import { fingerprintOf } from "../propresenter/slides.ts";
import { checkSong } from "./check.ts";
import { amazingGrace } from "./fixtures/amazing-grace.ts";
import { slidesRule, slidesState } from "./slides.ts";
import type { Arrangement } from "./types.ts";

const base = amazingGrace.arrangements[0]!;
const rule = (over: Partial<Arrangement>) =>
  slidesRule({ ...base, ...over }, amazingGrace);
const current = { fingerprint: fingerprintOf(amazingGrace, base) };

test("slides that are not attached are missing", () => {
  assert.deepEqual(rule({ slides: null }), {
    rule: "ruleSlidesMissing",
    status: "warning",
  });
});

test("slides made from other lyrics are out of date", () => {
  assert.deepEqual(
    rule({ slides: current, lyrics: `${base.lyrics}\nOne more line` }),
    { rule: "ruleSlidesOutdated", status: "warning" },
  );
});

test("slides made by hand, or that couldn't be downloaded, are only noted", () => {
  assert.deepEqual(rule({ slides: "handMade" }), {
    rule: "ruleSlidesHandMade",
    status: "info",
  });
  assert.deepEqual(rule({ slides: "unread" }), {
    rule: "ruleSlidesUnread",
    status: "info",
  });
});

test("slides made from the song as it is now pass", () => {
  assert.deepEqual(rule({ slides: current }), {
    rule: "ruleSlides",
    status: "pass",
  });
});

test("slides that can't be made pass, because the header rules say why", () => {
  for (const lyrics of ["No headers here", "A line first\n\nVERSE\nSung"]) {
    const finding = rule({ lyrics, slides: null });
    assert.equal(finding.status, "pass", lyrics);
    assert.equal(
      slidesState(amazingGrace, { ...base, lyrics, slides: null }),
      "impossible",
    );
  }
});

test("the check includes the slides rule for each arrangement", () => {
  const report = checkSong(amazingGrace);
  const findings = report.arrangements[0]!.findings;
  assert.ok(findings.some((f) => f.rule === "ruleSlidesMissing"));
});
