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
  assert.deepEqual(rule({ slides: { fingerprint: "OTHER" } }), {
    rule: "ruleSlidesOutdated",
    status: "warning",
  });
  assert.equal(
    rule({ slides: current, lyrics: `${base.lyrics}\nOne more line` }).rule,
    "ruleSlidesOutdated",
  );
});

test("a file that can't be read as slides is out of date", () => {
  assert.equal(
    rule({ slides: { fingerprint: null } }).rule,
    "ruleSlidesOutdated",
  );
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

test("the song's own details count too", () => {
  const retitled = { ...amazingGrace, title: "Amazing Grace (new)" };
  assert.equal(
    slidesRule({ ...base, slides: current }, retitled).rule,
    "ruleSlidesOutdated",
  );
});

test("the check includes the slides rule for each arrangement", () => {
  const report = checkSong(amazingGrace);
  const findings = report.arrangements[0]!.findings;
  assert.ok(findings.some((f) => f.rule === "ruleSlidesMissing"));
});

test("slides that weren't loaded get no finding", () => {
  assert.equal(
    slidesState(amazingGrace, { ...base, slides: "unread" }),
    "unread",
  );
  assert.deepEqual(rule({ slides: "unread" }), {
    rule: "ruleSlides",
    status: "pass",
  });
});
