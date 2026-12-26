import { test } from "node:test";
import assert from "node:assert/strict";
import { fingerprintOf } from "../propresenter/slides.ts";
import { amazingGrace } from "./fixtures/amazing-grace.ts";
import { withSeverities } from "./severity.ts";
import { slidesRule, slidesState } from "./slides.ts";
import type { Arrangement } from "./types.ts";

const base = amazingGrace.arrangements[0]!;
const rule = (over: Partial<Arrangement>) =>
  withSeverities([slidesRule({ ...base, ...over }, amazingGrace)], {})[0]!;
const current = { fingerprint: fingerprintOf(amazingGrace, base) };

test("slides that are not attached are missing", () => {
  assert.deepEqual(rule({ slides: null }), {
    rule: "ruleSlidesMissing",
    status: "warning",
  });
});

test("slides made from other lyrics are out of date", () => {
  assert.deepEqual(
    rule({ slides: current, lyrics: base.lyrics.replace("sweet", "great") }),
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
