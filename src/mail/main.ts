// Apps Script entry: build.mjs bundles this into dist/mail/Code.js.
import type { Content, Doc } from "../pco.ts";
import { autoFixEmail } from "./auto-fix.ts";
import type { Mail } from "./layout.ts";
import {
  checkPlannedSong,
  loadPlans,
  planFindings,
  type SharedCheck,
  type SongRef,
} from "./load.ts";
import { header, spacingMs } from "./pace.ts";
import {
  isOpen,
  leaderEmail,
  overviewEmail,
  type PlanCheck,
} from "./render.ts";
import { next, type State } from "./schedule.ts";
import { t } from "./text.ts";

const PCO = "https://api.planningcenteronline.com/services/v2";
const STATE_PREFIX = "plan:";
const MONDAY = "1";

const props = () => PropertiesService.getScriptProperties();

function setting(key: string, fallback?: string): string {
  const value = props().getProperty(key)?.trim() || fallback;
  if (!value) {
    throw new Error(`Script property ${key} is not set`);
  }
  return value;
}

const title = (rule: string) => t(`${rule}Title`);

let auth = "";
// One run reads each path once: /tag_groups for every song, a song planned twice.
const cache = new Map<string, Doc>();

function get(path: string): Promise<Doc> {
  if (!cache.has(path)) {
    cache.set(path, fetchPco(path));
  }
  return Promise.resolve(cache.get(path)!);
}

// Calls keep the spacing PCO's rate limit headers ask for (pace.ts); on 429 PCO says how long to wait.
let spacing = 0;
let lastCall = 0;

function fetchPco(path: string): Doc {
  return JSON.parse(callPco("get", path)) as Doc;
}

function callPco(method: "get" | "post", path: string): string {
  auth ||= Utilities.base64Encode(
    `${setting("PCO_CLIENT_ID")}:${setting("PCO_CLIENT_SECRET")}`,
  );
  for (let attempt = 1; ; attempt++) {
    const early = lastCall + spacing - Date.now();
    if (early > 0) {
      Utilities.sleep(early);
    }
    lastCall = Date.now();
    const r = UrlFetchApp.fetch(`${PCO}${path}`, {
      method,
      headers: { Authorization: `Basic ${auth}` },
      muteHttpExceptions: true,
    });
    const headers = r.getHeaders();
    spacing = spacingMs(headers) || spacing;
    const code = r.getResponseCode();
    // Rare with spacing: for example another app using the same PCO account.
    if (code === 429 && attempt <= 5) {
      const wait = Number(header(headers, "Retry-After") ?? "20");
      console.log(`PCO rate limit, waiting ${wait}s (${path})`);
      Utilities.sleep(wait * 1000);
      continue;
    }
    if (code !== 200) {
      throw new Error(
        `PCO ${code} on ${path}: ${r.getContentText().slice(0, 300)}`,
      );
    }
    return r.getContentText();
  }
}

// PCO answers with a short-lived S3 link, signed on its own, so it gets no Authorization header.
// A file that can't be read only skips the checks on its text.
function read(attachmentId: string): Promise<Content | null> {
  try {
    const open = JSON.parse(
      callPco("post", `/attachments/${attachmentId}/open`),
    ) as { data: { attributes: { attachment_url: string } } };
    const file = UrlFetchApp.fetch(open.data.attributes.attachment_url, {
      headers: {},
      muteHttpExceptions: true,
    });
    if (file.getResponseCode() !== 200) {
      throw new Error(`HTTP ${file.getResponseCode()}`);
    }
    return Promise.resolve({
      text: () => file.getContentText("UTF-8"),
      // Apps Script gives signed bytes; Uint8Array.from wraps them to 0-255.
      bytes: () => Uint8Array.from(file.getContent()),
    });
  } catch (e) {
    console.log(`attachment ${attachmentId} couldn't be read: ${String(e)}`);
    return Promise.resolve(null);
  }
}

const readState = (planId: string): State =>
  JSON.parse(props().getProperty(STATE_PREFIX + planId) ?? "{}") as State;

async function checkAll(): Promise<PlanCheck[]> {
  const zone = Session.getScriptTimeZone();
  const today = Utilities.formatDate(new Date(), zone, "yyyy-MM-dd");
  const plans = await loadPlans(get, {
    today,
    dayOf: (iso) => Utilities.formatDate(new Date(iso), zone, "yyyy-MM-dd"),
    leaderPosition: setting("LEADER_POSITION", "Worship Leader"),
  });
  // The same song often sits in two plans; check it once.
  const checked = new Map<string, Promise<SharedCheck>>();
  const check = (ref: SongRef) => {
    const key = `${ref.songId}/${ref.arrangementId}`;
    if (!checked.has(key)) {
      checked.set(key, checkPlannedSong(get, read, ref, title));
    }
    return checked.get(key)!;
  };
  const result: PlanCheck[] = [];
  for (const p of plans) {
    const songs = await Promise.all(
      p.songs.map(async (item) => {
        const { sequence, ...song } = await check(item);
        // What PCO returned, so a wrong or missing warning can be explained from the log.
        const planned = item.sequence.join(", ") || "none";
        const own = sequence.join(", ") || "none";
        console.log(
          `Plan ${p.id} ${p.date}, ${song.title}: key ${item.hasKey ? "chosen" : "none"}; sequence in plan: ${planned}; in arrangement: ${own}`,
        );
        return { ...song, inPlan: planFindings(item, sequence) };
      }),
    );
    // A song planned twice is generated once, so it counts once; the url names song and arrangement.
    const slidesToFix = new Set(
      songs.filter((s) => s.slidesToFix).map((s) => s.url),
    ).size;
    result.push({ ...p, songs, slidesToFix, state: readState(p.id) });
  }
  console.log(
    `Checked ${result.length} plans, ${checked.size} songs in ${cache.size} PCO calls, ${spacing} ms apart`,
  );
  return result;
}

function send(to: string, mail: Mail) {
  MailApp.sendEmail({
    to,
    subject: mail.subject,
    body: mail.text,
    htmlBody: mail.html,
    name: t("mailSender"),
    replyTo: setting("REPLY_TO"),
  });
}

// dryRun sends every email to REPLY_TO instead and saves no state.
async function runOnce(dryRun: boolean) {
  const zone = Session.getScriptTimeZone();
  const today = Utilities.formatDate(new Date(), zone, "yyyy-MM-dd");
  const plans = await checkAll();
  for (const plan of plans) {
    const open = plan.songs.filter(isOpen);
    const { email, state } = next(plan.state, {
      days: plan.days,
      songs: plan.songs.length,
      open: open.length,
      leaders: plan.leaders.length,
      today,
    });
    const to = plan.leaders.map((l) => l.email).join(",");
    console.log(
      `Plan ${plan.id} ${plan.date}: ${plan.songs.length} songs, ${open.length} open, email ${email ?? "none"}${to ? "" : ` (no worship leader with an email address; positions: ${plan.positions.join(", ") || "none"})`}`,
    );
    if (email) {
      send(dryRun ? setting("REPLY_TO") : to, leaderEmail(plan, email));
    }
    const saved: State =
      email === "first"
        ? { ...state, openAtFirst: open.map((s) => s.title) }
        : state;
    plan.state = saved;
    if (!dryRun) {
      props().setProperty(STATE_PREFIX + plan.id, JSON.stringify(saved));
    }
  }
  if (!dryRun) {
    forgetOldPlans(plans.map((p) => p.id));
  }
  const isMonday = Utilities.formatDate(new Date(), zone, "u") === MONDAY;
  if (isMonday || dryRun) {
    send(
      dryRun ? setting("REPLY_TO") : setting("OVERVIEW_TO"),
      overviewEmail(plans),
    );
    send(setting("REPLY_TO"), autoFixEmail(plans, Date.now()));
  }
}

function forgetOldPlans(current: string[]) {
  for (const key of props().getKeys()) {
    if (
      key.startsWith(STATE_PREFIX) &&
      !current.includes(key.slice(STATE_PREFIX.length))
    ) {
      props().deleteProperty(key);
    }
  }
}

// A failed run tells REPLY_TO instead of failing silently.
async function guarded(dryRun: boolean) {
  try {
    await runOnce(dryRun);
  } catch (e) {
    const error = e instanceof Error ? (e.stack ?? e.message) : String(e);
    console.error(error);
    MailApp.sendEmail({
      to: setting("REPLY_TO"),
      subject: t("mailFailedSubject"),
      body: error,
      htmlBody: `<pre>${error.replace(/</g, "&lt;")}</pre>`,
      name: t("mailSender"),
      replyTo: setting("REPLY_TO"),
    });
  }
}

// Apps Script lists and triggers top-level function declarations; build.mjs keeps these as such.
export function run() {
  return guarded(false);
}

// Every email to REPLY_TO, nothing saved.
export function preview() {
  return guarded(true);
}

// Run once as the account that sends the emails: Apps Script runs a trigger as its creator.
export function setUp() {
  for (const t of ScriptApp.getProjectTriggers()) {
    ScriptApp.deleteTrigger(t);
  }
  ScriptApp.newTrigger("run").timeBased().atHour(8).everyDays(1).create();
  console.log("Daily trigger at 08:00 created");
}
