import { test } from "node:test";
import assert from "node:assert/strict";
import { amazingGrace } from "../rules/fixtures/amazing-grace.ts";
import type { Song } from "../rules/types.ts";
import {
  autoFixEmail,
  autoFixOf,
  changedLines,
  waitFor,
  type AutoFix,
} from "./auto-fix.ts";
import type { PlanCheck, SongCheck } from "./render.ts";

const now = Date.parse("2026-12-14T07:00:00Z");
const longAgo = "2026-12-01T07:00:00Z";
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
  inPlan: [],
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
const email = (plans: PlanCheck[]) => autoFixEmail(plans, now);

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
    autoFixOf(clean, (rule) => rule),
    null,
  );
});

test("copyright and lyrics are shown apart", () => {
  const changed: Song = {
    ...amazingGrace,
    copyright: "© 2010 Thankyou",
    arrangements: [
      {
        ...amazingGrace.arrangements[0]!,
        chordChart: "VERSE\r\nIt’s grace",
      },
    ],
  };
  const found = autoFixOf(changed, (rule) => rule)!;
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
        { was: "It’s grace", now: null },
        { was: null, now: "It's grace" },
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

test("a song edited in the last 24 hours waits", () => {
  const wait = (editedAt: string | null) =>
    waitFor(6, { ...fix, editedAt }, now);
  assert.equal(wait("2026-12-13T07:00:01Z"), "edited");
  assert.equal(wait("2026-12-13T07:00:00Z"), null);
  assert.equal(wait(null), null, "without an arrangement there is no editor");
  const mail = email([
    plan(6, [song({ autoFix: { ...fix, editedAt: "2026-12-14T06:00:00Z" } })]),
  ]);
  assert.match(mail.text, /last 24 hours/);
});

test("a song in two plans is listed once, for the first service", () => {
  const mail = email([plan(2, [song()]), plan(9, [song()])]);
  assert.equal(mail.text.match(/Amazing Grace/g)?.length, 1);
  assert.match(mail.text, /the service is in 2 days/);
});
