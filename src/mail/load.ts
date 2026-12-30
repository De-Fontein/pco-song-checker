import { loadSong, type Doc, type Get, type Read } from "../pco.ts";
import { checkSong, summarize, type Summary } from "../rules/check.ts";
import { keyOf } from "../rules/chart.ts";
import type { Finding } from "../rules/types.ts";
import { autoFixOf } from "./auto-fix.ts";
import type { SongCheck } from "./render.ts";
import { daysUntil } from "./schedule.ts";
import { t } from "./text.ts";

type Resource<A> = {
  id: string;
  attributes: A;
  relationships?: Record<string, { data: { id: string } | null }>;
};
const list = <A>(doc: Doc) =>
  (Array.isArray(doc.data) ? doc.data : [doc.data]) as Resource<A>[];
const rel = (r: Resource<unknown>, name: string) =>
  r.relationships?.[name]?.data?.id ?? null;

export type SongRef = { songId: string; arrangementId: string | null };

export type PlannedItem = SongRef & {
  hasKey: boolean;
  // The plan's own sequence; empty when it follows the arrangement.
  sequence: string[];
};

// What to fix in the plan itself: PCS lets a leader leave out the key, or change the sequence for one service.
export function planFindings(
  { hasKey, sequence }: PlannedItem,
  arrangementSequence: string[],
): string[] {
  const spelled = (labels: string[]) => labels.map(keyOf).join("\n");
  const differs =
    sequence.length > 0 && spelled(sequence) !== spelled(arrangementSequence);
  return [
    ...(hasKey ? [] : [t("mailNoKey")]),
    ...(differs ? [t("mailOtherSequence")] : []),
  ];
}

export type UpcomingPlan = {
  id: string;
  title: string;
  date: string;
  days: number;
  url: string;
  leaders: { name: string; email: string }[];
  // Every position on the plan, so a log can show why no worship leader matched.
  positions: string[];
  songs: PlannedItem[];
};

export type Options = {
  today: string; // yyyy-MM-dd
  dayOf: (iso: string) => string; // a PCO time to yyyy-MM-dd in the church's time zone
  leaderPosition: string;
};

const WINDOW_DAYS = 14;
// A service type rarely has more than a few plans in two weeks.
const PLANS_PER_TYPE = 10;

async function primaryEmail(get: Get, personId: string): Promise<string> {
  const emails = list<{ address: string; primary: boolean }>(
    await get(`/people/${personId}/emails?per_page=100`),
  );
  const chosen = emails.find((e) => e.attributes.primary) ?? emails[0];
  return chosen?.attributes.address ?? "";
}

// Every plan of every service type in the next two weeks, with its songs and worship leaders.
export async function loadPlans(
  get: Get,
  { today, dayOf, leaderPosition }: Options,
): Promise<UpcomingPlan[]> {
  const types = list<{ name: string }>(
    await get("/service_types?per_page=100"),
  );
  const perType = await Promise.all(
    types.map(async (type) => {
      const base = `/service_types/${type.id}/plans`;
      const plans = list<{
        title: string | null;
        sort_date: string;
        planning_center_url: string;
      }>(
        await get(
          `${base}?filter=future&order=sort_date&per_page=${PLANS_PER_TYPE}`,
        ),
      );
      const soon = plans
        .map((p) => ({ p, date: dayOf(p.attributes.sort_date) }))
        .map((x) => ({ ...x, days: daysUntil(today, x.date) }))
        .filter((x) => x.days >= 0 && x.days <= WINDOW_DAYS);
      return Promise.all(
        soon.map(async ({ p, date, days }) => {
          const [items, members] = await Promise.all([
            get(`${base}/${p.id}/items?per_page=100`),
            get(
              `${base}/${p.id}/team_members?filter=not_declined&per_page=100`,
            ),
          ]);
          const people = list<{ name: string; team_position_name: string }>(
            members,
          );
          const leaders = people.filter(
            (m) => m.attributes.team_position_name === leaderPosition,
          );
          return {
            id: p.id,
            title: p.attributes.title || type.attributes.name,
            date,
            days,
            url: p.attributes.planning_center_url,
            leaders: (
              await Promise.all(
                leaders.map(async (m) => ({
                  name: m.attributes.name,
                  email: await primaryEmail(get, rel(m, "person") ?? ""),
                })),
              )
            ).filter((l) => l.email),
            positions: [
              ...new Set(people.map((m) => m.attributes.team_position_name)),
            ],
            songs: list<{
              item_type: string;
              custom_arrangement_sequence: string[] | null;
            }>(items)
              .filter(
                (i) => i.attributes.item_type === "song" && rel(i, "song"),
              )
              .map((i) => ({
                songId: rel(i, "song")!,
                arrangementId: rel(i, "arrangement"),
                hasKey: rel(i, "key") !== null,
                sequence: i.attributes.custom_arrangement_sequence ?? [],
              })),
          };
        }),
      );
    }),
  );
  return perType.flat().sort((a, b) => a.date.localeCompare(b.date));
}

// Must = error, should = warning; "info" findings are hints for the editor, not for an email.
// One button generates the slides of a whole plan, so a per-song list would only add noise:
// the Monday overview counts these songs instead (see SongCheck.slidesToFix).
const SLIDES_RULES = new Set(["ruleSlidesMissing", "ruleSlidesOutdated"]);
const isSlidesFinding = (f: Finding) => SLIDES_RULES.has(f.rule);

export function findingTitles(
  summary: Summary,
  title: (rule: string) => string,
): { must: string[]; should: string[] } {
  const all = [
    ...summary.song,
    ...summary.arrangements.flatMap((a) => a.findings),
  ].filter((f) => !isSlidesFinding(f));
  return {
    must: all.filter((f) => f.status === "error").map((f) => title(f.rule)),
    should: all.filter((f) => f.status === "warning").map((f) => title(f.rule)),
  };
}

export const hasSlidesWarning = (summary: Summary) =>
  summary.arrangements.some((a) => a.findings.some(isSlidesFinding));

// A song's check without the plan's part, with the sequence to compare the plan's with.
export type SharedCheck = Omit<SongCheck, "inPlan"> & { sequence: string[] };

const SONG_URL = "https://services.planningcenteronline.com/songs";

// Checks one planned song the way the extension does on its arrangement page.
// No language detection outside the browser, so ruleArrangementLanguage stays silent here.
export async function checkPlannedSong(
  get: Get,
  read: Read,
  ref: SongRef,
  title: (rule: string) => string,
): Promise<SharedCheck> {
  const song = await loadSong(
    get,
    async () => null,
    read,
    ref.songId,
    ref.arrangementId,
  );
  const report = checkSong(song);
  const arrangement = song.arrangements.find((a) => a.id === ref.arrangementId);
  // Without an arrangement in the plan, only the song's own rules apply.
  const summary = arrangement
    ? summarize(report, arrangement.id)
    : { ...summarize(report), arrangements: [] };
  const url = arrangement
    ? `${SONG_URL}/${song.id}/arrangements/${arrangement.id}`
    : `${SONG_URL}/${song.id}`;
  return {
    title: song.title,
    arrangement: arrangement?.name ?? t("mailNoArrangement"),
    url,
    ...findingTitles(summary, title),
    sequence: arrangement?.sequence ?? [],
    slidesToFix: hasSlidesWarning(summary),
    autoFix: autoFixOf(song, title),
  };
}
