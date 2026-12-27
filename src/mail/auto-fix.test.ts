import { test } from "node:test";
import assert from "node:assert/strict";
import { amazingGrace } from "../rules/fixtures/amazing-grace.ts";
import type { Arrangement, Song } from "../rules/types.ts";
import {
  autoFixEmail,
  autoFixOf,
  changedLines,
  type AutoFix,
} from "./auto-fix.ts";
import type { PlanCheck, SongCheck } from "./render.ts";

const now = Date.parse("2026-12-14T07:00:00Z");
const longAgo = Date.parse("2026-12-01T07:00:00Z");
const fix: AutoFix = {
  rules: ["Trailing spaces"],
  diffs: [
    { part: "lyrics", lines: [{ was: " Amazing <grace>  ", now: null }] },
  ],
  editedAt: longAgo,
};
const song = (over: Partial<SongCheck> = {}): SongCheck => ({
  title: "Amazing Grace",
  arrangement: "Alan Jackson",
  url: "https://services.planningcenteronline.com/songs/1",
  must: [],
  should: [],
  slidesToFix: false,
  autoFix: fix,
  ...over,
});
const plan = (days: number, songs: SongCheck[]): PlanCheck => ({
  id: String(days),
  title: "Sunday service",
  date: "2026-12-20",
  days,
  url: "https://services.planningcenteronline.com/plans/1",
  leaders: [],
  positions: [],
  songs,
  slidesToFix: 0,
  state: {},
});
const email = (plans: PlanCheck[], mayEdit = true) =>
  autoFixEmail(plans, { mayEdit, now });

test("only the changed lines are listed, those that go first", () => {
  assert.deepEqual(
    changedLines(["a", "b ", "", "", "c"], ["a", "b", "", "c"]),
    [
      { was: "b ", now: null },
      { was: "", now: null },
      { was: null, now: "b" },
    ],
  );
  assert.deepEqual(changedLines(["a"], ["a"]), []);
});

test("a song without automatic fixes has none to show", () => {
  const clean: Song = { ...amazingGrace, copyright: "Public Domain" };
  assert.equal(
    autoFixOf(clean, longAgo, (rule) => rule),
    null,
  );
});

test("copyright, lyrics and sequence are shown apart", () => {
  const arrangement: Arrangement = {
    ...amazingGrace.arrangements[0]!,
    chordChart: "VERSE 1\r\nAmazing grace",
    sequence: ["Verse 1"],
  };
  const changed: Song = {
    ...amazingGrace,
    copyright: "© 2010 Thankyou",
    arrangements: [arrangement],
  };
  const found = autoFixOf(changed, longAgo, (rule) => rule)!;
  assert.deepEqual(found.diffs, [
    {
      part: "copyright",
      lines: [
        { was: "© 2010 Thankyou", now: null },
        { was: null, now: "2010 Thankyou" },
      ],
    },
    {
      part: "lyrics",
      lines: [
        { was: "VERSE 1", now: null },
        { was: null, now: "VERSE" },
      ],
    },
    {
      part: "sequence",
      lines: [
        { was: "Verse 1", now: null },
        { was: null, now: "Verse" },
      ],
    },
  ]);
});

test("the email says it changed nothing, and shows invisible characters", () => {
  const mail = email([plan(6, [song()])]);
  assert.equal(mail.subject, "Dry run: 1 song would be fixed automatically");
  assert.match(mail.text, /nothing in Planning Center was changed/);
  assert.match(mail.text, /- ·Amazing <grace>··/);
  assert.match(mail.html, /·Amazing &lt;grace&gt;··/);
});

test("a song of a service in less than 3 days waits", () => {
  assert.match(email([plan(2, [song()])]).text, /the service is in 2 days/);
  assert.equal(
    email([plan(2, [song()])]).subject,
    "Dry run: nothing to fix automatically",
  );
  assert.doesNotMatch(email([plan(3, [song()])]).text, /the service is in/);
});

test("a song edited in the last 24 hours, or at an unknown time, waits", () => {
  const hour = 60 * 60 * 1000;
  const editedAt = (time: number) =>
    email([plan(6, [song({ autoFix: { ...fix, editedAt: time } })])]).text;
  assert.match(editedAt(now - 23 * hour), /last 24 hours/);
  assert.match(editedAt(NaN), /last 24 hours/);
  assert.doesNotMatch(editedAt(now - 24 * hour), /last 24 hours/);
});

test("a song in two plans is listed once, for the first service", () => {
  const mail = email([plan(2, [song()]), plan(9, [song()])]);
  assert.equal(mail.text.match(/Amazing Grace/g)?.length, 1);
  assert.match(mail.text, /the service is in 2 days/);
});

test("the email says whether the account may edit songs", () => {
  assert.match(email([], true).text, /account may edit songs/);
  assert.match(email([], false).text, /account may not edit songs/);
});
