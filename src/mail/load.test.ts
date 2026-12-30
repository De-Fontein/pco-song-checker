import { test } from "node:test";
import assert from "node:assert/strict";
import type { Doc } from "../pco.ts";
import type { Summary } from "../rules/check.ts";
import { contentOf, fakeApi } from "../fake-pco.ts";
import { slidesOf } from "../propresenter/slides.ts";
import { amazingGrace } from "../rules/fixtures/amazing-grace.ts";
import {
  checkPlannedSong,
  findingTitles,
  loadPlans,
  planFindings,
} from "./load.ts";

const docs: Record<string, Doc> = {
  "/service_types?per_page=100": {
    data: [{ id: "10", type: "ServiceType", attributes: { name: "Zondag" } }],
  },
  "/service_types/10/plans?filter=future&order=sort_date&per_page=10": {
    data: [
      plan("1", "2026-12-20T09:30:00Z", ""),
      plan("2", "2026-12-24T19:00:00Z", "Christmas Eve"),
      plan("3", "2027-01-10T09:30:00Z", "Too far"),
    ],
  },
  "/service_types/10/plans/1/items?per_page=100": {
    data: [
      item("song", "5", "50", "500", ["Verse 1", "Chorus"]),
      item("header", null, null),
      item("song", "6", null),
    ],
  },
  "/service_types/10/plans/2/items?per_page=100": { data: [] },
  "/service_types/10/plans/1/team_members?filter=not_declined&per_page=100": {
    data: [
      member("Sanne de Vries", "Worship Leader", "100"),
      member("Bas", "Song Leader", "101"),
    ],
  },
  "/service_types/10/plans/2/team_members?filter=not_declined&per_page=100": {
    data: [],
  },
  "/people/100/emails?per_page=100": {
    data: [email("old@example.org", false), email("sanne@example.org", true)],
  },
};

function plan(id: string, sortDate: string, title: string) {
  return {
    id,
    type: "Plan",
    attributes: {
      title,
      sort_date: sortDate,
      planning_center_url: `https://services.planningcenteronline.com/plans/${id}`,
    },
  };
}
function item(
  type: string,
  song: string | null,
  arrangement: string | null,
  key: string | null = null,
  sequence: string[] | null = null,
) {
  return {
    id: `${type}-${song}`,
    type: "Item",
    attributes: { item_type: type, custom_arrangement_sequence: sequence },
    relationships: {
      song: { data: song ? { id: song } : null },
      arrangement: { data: arrangement ? { id: arrangement } : null },
      key: { data: key ? { id: key } : null },
    },
  };
}
function member(name: string, position: string, person: string) {
  return {
    id: person,
    type: "PlanPerson",
    attributes: { name, team_position_name: position, status: "C" },
    relationships: { person: { data: { id: person } } },
  };
}
function email(address: string, primary: boolean) {
  return { id: address, type: "Email", attributes: { address, primary } };
}

const get = async (path: string) => {
  const doc = docs[path];
  if (!doc) {
    throw new Error(`unexpected ${path}`);
  }
  return doc;
};

test("upcoming plans within two weeks, with songs and worship leaders", async () => {
  const plans = await loadPlans(get, {
    today: "2026-12-14",
    dayOf: (iso) => iso.slice(0, 10),
    leaderPosition: "Worship Leader",
  });
  assert.deepEqual(plans, [
    {
      id: "1",
      title: "Zondag",
      date: "2026-12-20",
      days: 6,
      url: "https://services.planningcenteronline.com/plans/1",
      leaders: [{ name: "Sanne de Vries", email: "sanne@example.org" }],
      positions: ["Worship Leader", "Song Leader"],
      songs: [
        {
          songId: "5",
          arrangementId: "50",
          hasKey: true,
          sequence: ["Verse 1", "Chorus"],
        },
        { songId: "6", arrangementId: null, hasKey: false, sequence: [] },
      ],
    },
    {
      id: "2",
      title: "Christmas Eve",
      date: "2026-12-24",
      days: 10,
      url: "https://services.planningcenteronline.com/plans/2",
      leaders: [],
      positions: [],
      songs: [],
    },
  ]);
});

test("must and should titles from a song's check", () => {
  const summary: Summary = {
    song: [{ rule: "ruleCcliNumber", status: "error" }],
    arrangements: [
      {
        id: "50",
        name: "CityAlight",
        findings: [
          { rule: "ruleSequence", status: "pass" },
          { rule: "ruleMedia", status: "warning" },
          { rule: "ruleSheetMusicSections", status: "info" },
        ],
      },
    ],
    errors: 1,
    warnings: 1,
  };
  assert.deepEqual(
    findingTitles(summary, (rule) => `${rule} title`),
    {
      must: ["ruleCcliNumber title"],
      should: ["ruleMedia title"],
    },
  );
});

test("the ProPresenter slides stay out of the must and should lists", () => {
  const summary: Summary = {
    song: [],
    arrangements: [
      {
        id: "50",
        name: "CityAlight",
        findings: [
          { rule: "ruleSlidesMissing", status: "warning" },
          { rule: "ruleSlidesOutdated", status: "warning" },
          { rule: "ruleMedia", status: "warning" },
        ],
      },
    ],
    errors: 0,
    warnings: 3,
  };
  assert.deepEqual(
    findingTitles(summary, (rule) => rule),
    {
      must: [],
      should: ["ruleMedia"],
    },
  );
});

test("the mailer reads the .pro file and counts a song with outdated slides", async () => {
  const api = fakeApi();
  const attachments = `/songs/${amazingGrace.id}/arrangements/${amazingGrace.arrangements[0]!.id}/attachments?per_page=100`;
  (api[attachments]!.data as unknown[]).push({
    id: "pro",
    type: "Attachment",
    attributes: {
      filename: "Amazing Grace.pro",
      pco_type: "AttachmentS3",
      content_type: null,
      created_at: "2026-12-05T10:00:00Z",
    },
  });
  const read: string[] = [];
  const check = await checkPlannedSong(
    async (path) => api[path]!,
    async (id) => {
      read.push(id);
      const arrangement = amazingGrace.arrangements[0]!;
      if (id !== "pro") {
        return contentOf(
          new TextEncoder().encode(arrangement.translation!.text!),
        );
      }
      // Slides the extension made before the song was renamed.
      const renamed = { ...amazingGrace, title: "Amazing Grace (old)" };
      return contentOf(slidesOf(renamed, arrangement)!.bytes);
    },
    {
      songId: amazingGrace.id,
      arrangementId: amazingGrace.arrangements[0]!.id,
    },
    (rule) => rule,
  );
  assert.ok(read.includes("pro"), "the .pro file is downloaded");
  assert.equal(check.slidesToFix, true);
  assert.ok(
    ![...check.must, ...check.should].some((r) => r.startsWith("ruleSlides")),
  );
});

test("the window runs from today up to and including two weeks ahead", async () => {
  const dates = ["2026-12-14", "2026-12-28", "2026-12-29"];
  const plans = await loadPlans(
    async (path) => {
      if (path.startsWith("/service_types?")) {
        return docs[path]!;
      }
      return path.includes("/plans?")
        ? { data: dates.map((d) => plan(d, `${d}T09:30:00Z`, "")) }
        : { data: [] };
    },
    {
      today: "2026-12-14",
      dayOf: (iso) => iso.slice(0, 10),
      leaderPosition: "Worship Leader",
    },
  );
  assert.deepEqual(
    plans.map((p) => [p.date, p.days]),
    [
      ["2026-12-14", 0],
      ["2026-12-28", 14],
    ],
  );
});

test("a planned song's automatic fixes come with the time it was last edited", async () => {
  const api = fakeApi({ ...amazingGrace, copyright: "© 2010 Thankyou" });
  const arrangement = amazingGrace.arrangements[0]!;
  const check = (arrangementId: string | null) =>
    checkPlannedSong(
      async (p) => api[p]!,
      async () => null,
      { songId: amazingGrace.id, arrangementId },
      (rule) => rule,
    );
  const planned = await check(arrangement.id);
  assert.deepEqual(planned.autoFix?.rules, ["ruleCopyrightClean"]);
  assert.equal(planned.autoFix?.editedAt, arrangement.updatedAt);
  assert.equal((await check(null)).autoFix?.editedAt, null);
});

test("a plan without a chosen key or with its own sequence has findings", () => {
  const own = ["Verse 1", "Pre-Chorus", "Chorus"];
  const findings = (hasKey: boolean, sequence: string[]) =>
    planFindings({ songId: "5", arrangementId: "50", hasKey, sequence }, own);
  const noKey = "No key chosen in the plan";
  const other = "Sequence in the plan differs from the arrangement";
  assert.deepEqual(findings(true, []), []);
  assert.deepEqual(findings(false, []), [noKey]);
  assert.deepEqual(findings(true, own), [], "its own, but the same");
  assert.deepEqual(findings(true, ["VERSE 1", "Prechorus", "Chorus"]), []);
  assert.deepEqual(findings(true, ["Verse 1", "Chorus"]), [other]);
  assert.deepEqual(findings(true, [...own, "Chorus"]), [other], "a repeat");
  assert.deepEqual(findings(false, own.toReversed()), [noKey, other]);
});
