import { test } from "node:test";
import assert from "node:assert/strict";
import { leaderEmail, overviewEmail, type PlanCheck } from "./render.ts";

const plan = (over: Partial<PlanCheck> = {}): PlanCheck => ({
  id: "1",
  title: "Sunday service",
  date: "2026-12-20",
  days: 14,
  url: "https://services.planningcenteronline.com/plans/1",
  leaders: [{ name: "Sanne de Vries", email: "sanne@example.org" }],
  positions: ["Worship Leader"],
  songs: [
    {
      title: "Ancient Of Days",
      arrangement: "CityAlight",
      url: "https://services.planningcenteronline.com/songs/2",
      must: ["No sequence"],
      should: ["No YouTube link or mp3"],
      inPlan: [],
      slidesToFix: true,
      autoFix: null,
    },
    {
      title: "Goede Vader",
      arrangement: "Opwekking",
      url: "https://services.planningcenteronline.com/songs/3",
      must: [],
      should: [],
      inPlan: [],
      slidesToFix: false,
      autoFix: null,
    },
  ],
  slidesToFix: 1,
  state: {},
  ...over,
});

test("first email: subject names the date and the number of songs", () => {
  const mail = leaderEmail(plan(), "first");
  assert.equal(mail.subject, "Sun 20 Dec: 1 song needs work");
  assert.match(mail.html, /Hi Sanne,/);
  assert.match(mail.html, /1 song needs work before it goes on the screen/);
  assert.match(mail.html, /1 of 2 songs ready/);
  assert.match(mail.text, /Ancient Of Days\n- Must: No sequence\n- Should:/);
});

test("clean songs are left out of the leader email", () => {
  assert.doesNotMatch(leaderEmail(plan(), "first").html, /Goede Vader/);
});

test("reminder thanks for songs fixed since the first email", () => {
  const mail = leaderEmail(
    plan({
      days: 2,
      state: { openAtFirst: ["Ancient Of Days", "Goede Vader"] },
    }),
    "reminder",
  );
  assert.equal(mail.subject, "Sunday: Ancient Of Days still needs work");
  assert.match(mail.html, /Goede Vader is fixed\. Thanks!/);
});

test("no-songs email", () => {
  const mail = leaderEmail(plan({ days: 7, songs: [] }), "noSongs");
  assert.equal(mail.subject, "Sun 20 Dec: no songs planned yet");
});

test("text from PCO is escaped", () => {
  const evil = plan();
  evil.songs[0]!.title = "<img src=x onerror=alert(1)>";
  assert.doesNotMatch(leaderEmail(evil, "first").html, /<img src=x/);
});

test("overview counts songs to fix and lists services without a leader", () => {
  const mail = overviewEmail([
    plan(),
    plan({ id: "2", date: "2026-12-24", days: 4, leaders: [], songs: [] }),
  ]);
  assert.equal(mail.subject, "1 song to fix in the next 2 weeks");
  assert.match(mail.html, /No worship leader/);
  assert.match(mail.html, /No songs/);
  assert.match(mail.html, /1 ready:<\/span> Goede Vader/);
});

test("overview with nothing to fix", () => {
  const clean = plan({ slidesToFix: 0 });
  clean.songs[0]!.must = [];
  clean.songs[0]!.should = [];
  assert.equal(
    overviewEmail([clean]).subject,
    "All songs ready for the next 2 weeks",
  );
});

test("overview names the songs with missing or outdated slides, once per plan", () => {
  const mail = overviewEmail([
    plan({ slidesToFix: 2 }),
    plan({ id: "2", slidesToFix: 1 }),
    plan({ id: "3", slidesToFix: 0 }),
  ]);
  const quote = (n: string) =>
    `ProPresenter slides are missing or out of date for ${n}. Click "Generate ProPresenter Slides" on the plan.`;
  assert.ok(mail.text.includes(quote("2 songs")));
  assert.ok(mail.text.includes(quote("1 song")));
  assert.equal(mail.text.match(/ProPresenter slides/g)?.length, 2);
  assert.ok(mail.html.includes(quote("2 songs").replace(/"/g, "&quot;")));
});

test("an overview with only slides to make doesn't say all songs are ready", () => {
  const p = plan({ slidesToFix: 2 });
  for (const s of p.songs) {
    s.must = [];
    s.should = [];
  }
  const mail = overviewEmail([p]);
  assert.equal(
    mail.subject,
    "Songs ready, ProPresenter slides needed for 2 songs",
  );
  assert.ok(mail.html.includes("slides needed"), "the preheader says so too");
});

test("leader emails never mention slides", () => {
  for (const email of ["first", "reminder"] as const) {
    const mail = leaderEmail(plan({ slidesToFix: 2 }), email);
    assert.doesNotMatch(mail.html + mail.text, /slides/i);
  }
});

test("the overview says what was or will be mailed for each service", () => {
  const noteOf = (over: Partial<PlanCheck>) =>
    overviewEmail([plan(over)]).html.match(/Sanne (got|was|gets)[^<]*/)?.[0];
  const first = "2026-12-06";
  assert.equal(
    noteOf({ days: 2, state: { first, reminder: "2026-12-18" } }),
    "Sanne got a reminder on Fri 18 Dec",
  );
  assert.equal(noteOf({ state: { first } }), "Sanne was emailed on Sun 6 Dec");
  assert.equal(
    noteOf({ days: 7, songs: [], state: { noSongs: "2026-12-13" } }),
    "Sanne was emailed on Sun 13 Dec",
  );
  assert.equal(
    noteOf({ days: 10, songs: [] }),
    "Sanne gets an email on Sun 13 Dec if it's still empty",
  );
  assert.equal(noteOf({ days: 7, songs: [] }), undefined);
  assert.equal(noteOf({ days: 10 }), undefined);
});

test("a finding in the plan opens the plan, and counts as should fix", () => {
  const p = plan();
  p.songs[1]!.inPlan = ["No key chosen in the plan"];
  const planLink = `href="${p.url}"`;
  const linksIn = (html: string) => html.split(planLink).length - 1;

  const mail = leaderEmail(p, "first");
  assert.equal(mail.subject, "Sun 20 Dec: 2 songs need work");
  assert.match(mail.html, /Goede Vader[^]*No key chosen in the plan/);
  assert.equal(linksIn(mail.html), 1);
  assert.doesNotMatch(mail.html, /songs\/3/, "nothing to fix in the song");
  assert.ok(
    mail.text.includes(
      `Goede Vader\n- Should: No key chosen in the plan\n${p.url}`,
    ),
  );

  const overview = overviewEmail([p]);
  assert.equal(overview.subject, "2 songs to fix in the next 2 weeks");
  assert.match(overview.text, /Goede Vader: 0 must, 1 should/);
  assert.equal(linksIn(overview.html), 2, "the plan's title and the song");
});

test("a song with findings of its own and in the plan links to both", () => {
  const p = plan();
  p.songs[0]!.inPlan = ["No key chosen in the plan"];
  const { html, text } = leaderEmail(p, "first");
  for (const url of [p.songs[0]!.url, p.url]) {
    assert.ok(html.includes(`href="${url}"`), url);
    assert.ok(text.includes(url), url);
  }
});

test("the overview names what to fix in the plan, under its song", () => {
  const p = plan();
  p.songs[1]!.inPlan = ["No key chosen in the plan", "<b>"];
  const { html, text } = overviewEmail([p]);
  assert.match(html, /Goede Vader[^]*No key chosen in the plan · &lt;b&gt;/);
  assert.match(text, /Goede Vader: 0 must, 2 should\n {4}No key chosen/);
  assert.doesNotMatch(html, /No sequence/, "the song's own are only counted");
});
