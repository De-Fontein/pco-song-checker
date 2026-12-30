import type { Email, State } from "./schedule.ts";
import type { AutoFix } from "./auto-fix.ts";
import {
  button,
  C,
  card,
  esc,
  footnote,
  heading,
  lead,
  page,
  type Mail,
} from "./layout.ts";
import { t, tn } from "./text.ts";

export type SongCheck = {
  title: string;
  arrangement: string;
  url: string;
  // Short rule titles, as the extension shows them.
  must: string[];
  should: string[];
  // Also "should", but fixed in the plan instead of the song.
  inPlan: string[];
  // The slides are missing or out of date: not in the lists above, only counted per plan.
  slidesToFix: boolean;
  // What the automatic fixes would change; only the dry-run email shows it.
  autoFix: AutoFix | null;
};

export type PlanCheck = {
  id: string;
  title: string;
  date: string; // yyyy-MM-dd in the church's time zone
  days: number; // from today to date
  url: string;
  leaders: { name: string; email: string }[];
  positions: string[];
  songs: SongCheck[];
  // Songs with a slides warning; the Monday overview names the number, the leader emails never mention slides.
  slidesToFix: number;
  state: State;
};

const DAY = 24 * 60 * 60 * 1000;
const names = (name: string) => t(name).split(",");

const utc = (date: string) => new Date(`${date}T00:00:00Z`);
const weekday = (date: string) =>
  names("mailWeekdaysShort")[utc(date).getUTCDay()] ?? "";
const weekdayLong = (date: string) =>
  names("mailWeekdaysLong")[utc(date).getUTCDay()] ?? "";
const month = (date: string) =>
  names("mailMonthsShort")[utc(date).getUTCMonth()] ?? "";
const shortDate = (date: string) =>
  t("mailDate", weekday(date), utc(date).getUTCDate(), month(date));
const minusDays = (date: string, days: number) =>
  new Date(utc(date).getTime() - days * DAY).toISOString().slice(0, 10);
const days = (n: number) => tn("mailDays", n);

const firstName = (name: string) => name.split(" ")[0] ?? name;
const shouldOf = (s: SongCheck) => [...s.should, ...s.inPlan];
const hasSongFindings = (s: SongCheck) => s.must.length + s.should.length > 0;
export const isOpen = (s: SongCheck) =>
  hasSongFindings(s) || s.inPlan.length > 0;

const dateTile = (date: string, tone: "dark" | "red" | "light") => {
  const d = utc(date);
  const bg = {
    dark: C.tile,
    red: C.must,
    light: C.quiet,
  }[tone];
  const fg = tone === "light" ? C.ink : C.onSolid;
  return (
    `<td width="52" style="width:52px;background:${bg};color:${fg};border-radius:12px;text-align:center;padding:8px 0;line-height:1.1">` +
    `<div style="font-size:10px;font-weight:700;letter-spacing:1px">${esc(weekday(date).toUpperCase())}</div>` +
    `<div style="font-size:22px;font-weight:800">${d.getUTCDate()}</div>` +
    `<div style="font-size:10px;font-weight:700;letter-spacing:1px">${esc(month(date).toUpperCase())}</div></td>`
  );
};

const header = (date: string, tone: "dark" | "red" | "light", body: string) =>
  `<table role="presentation" cellpadding="0" cellspacing="0" width="100%"><tr>${dateTile(date, tone)}<td style="padding-left:14px">${body}</td></tr></table>`;

const bar = (songs: SongCheck[]) =>
  `<table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="margin-top:16px"><tr>` +
  songs
    .map((s) => {
      const color = s.must.length
        ? C.must
        : shouldOf(s).length
          ? C.should
          : C.ready;
      return `<td style="padding-right:4px"><div style="height:8px;border-radius:4px;background:${color}"></div></td>`;
    })
    .join("") +
  `</tr></table>`;

const label = (kind: "must" | "should") =>
  kind === "must"
    ? `<span style="font-size:11px;font-weight:700;background:${C.must};color:${C.onSolid};padding:3px 7px;border-radius:6px">${esc(t("mailMustLabel"))}</span>`
    : `<span style="font-size:11px;font-weight:700;background:${C.shouldTint};color:${C.shouldText};padding:3px 7px;border-radius:6px">${esc(t("mailShouldLabel"))}</span>`;

const songCard = (s: SongCheck, planUrl: string, primary = false) => {
  const findings = [
    ...s.must.map((t) => [label("must"), t] as const),
    ...shouldOf(s).map((t) => [label("should"), t] as const),
  ]
    .map(
      ([l, t]) =>
        `<tr><td style="padding:5px 10px 5px 0;white-space:nowrap;vertical-align:top">${l}</td><td style="padding:5px 0;font-size:14px">${esc(t)}</td></tr>`,
    )
    .join("");
  const inSong = hasSongFindings(s);
  const buttons = [
    ...(inSong
      ? [button(s.url, t(primary ? "mailFixNow" : "mailOpenSong"), primary)]
      : []),
    // One main button: the song's, when both have something to fix.
    ...(s.inPlan.length
      ? [button(planUrl, t("mailOpenPlan"), primary && !inSong)]
      : []),
  ];
  return card(
    `<div style="font-size:17px;font-weight:700">${esc(s.title)}</div>` +
      `<div style="font-size:13px;color:${C.muted}">${esc(s.arrangement)}</div>` +
      `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:10px 0 14px">${findings}</table>` +
      buttons.join(`<div style="height:8px"></div>`),
  );
};

const songText = (s: SongCheck, planUrl: string) =>
  [
    s.title,
    ...s.must.map((rule) => t("mailTextMust", rule)),
    ...shouldOf(s).map((rule) => t("mailTextShould", rule)),
    ...(hasSongFindings(s) ? [s.url] : []),
    ...(s.inPlan.length ? [planUrl] : []),
  ].join("\n");

export function leaderEmail(plan: PlanCheck, email: Email): Mail {
  const open = plan.songs.filter(isOpen);
  const ready = plan.songs.length - open.length;
  const hi = t("mailHi", firstName(plan.leaders[0]?.name ?? ""));
  const date = shortDate(plan.date);

  if (email === "noSongs") {
    const body = t("mailNoSongsBody", plan.title, date);
    return {
      subject: t("mailNoSongsSubject", date),
      html: page(
        t("mailNoSongsPreheader", plan.title, days(plan.days)),
        card(
          header(plan.date, "light", heading(hi) + lead(body)) +
            `<div style="height:18px"></div>` +
            button(plan.url, t("mailOpenPlan"), true),
          "20px",
        ) + footnote(esc(t("mailAsk"))),
      ),
      text: [hi, body, plan.url, t("mailAsk")].join("\n\n"),
    };
  }

  const reminder = email === "reminder";
  const titles = open.map((s) => s.title);
  const subject = reminder
    ? tn(
        "mailReminderSubject",
        open.length,
        weekdayLong(plan.date),
        titles[0] ?? "",
      )
    : tn("mailFirstSubject", open.length, date);
  const intro = reminder
    ? heading(
        t("mailReminderHeading", weekdayLong(plan.date), days(plan.days)),
      ) + lead(tn("mailReminderIntro", open.length))
    : heading(hi) + lead(tn("mailFirstIntro", open.length));
  const fixed = (plan.state.openAtFirst ?? []).filter(
    (title) => !titles.includes(title),
  );
  const thanks = reminder
    ? fixed
        .map(
          (title) =>
            `<tr><td style="padding:0 0 16px"><div style="background:${C.readyTint};border-radius:12px;padding:12px 16px;font-size:14px;color:${C.readyText}">&#10003; ${esc(t("mailFixed", title))}</div></td></tr>`,
        )
        .join("")
    : "";
  const later = reminder
    ? esc(t("mailLastEmail"))
    : `${esc(t("mailLegend"))}<br>${esc(t("mailReminderNote", shortDate(minusDays(plan.date, 2))))} ${esc(t("mailAsk"))}`;

  return {
    subject,
    html: page(
      t("mailPreheader", titles.join(` ${t("mailAnd")} `), days(plan.days)),
      card(
        header(plan.date, reminder ? "red" : "dark", intro) +
          bar(plan.songs) +
          `<div style="font-size:13px;color:${C.muted};padding-top:8px">${esc(tn("mailReadyOf", plan.songs.length, ready))}</div>`,
        "20px",
      ) +
        open.map((s) => songCard(s, plan.url, reminder)).join("") +
        thanks +
        footnote(later),
    ),
    text: [
      hi,
      tn("mailTextIntro", open.length, plan.title, date),
      ...open.map((s) => songText(s, plan.url)),
      ...(reminder ? fixed.map((title) => t("mailFixed", title)) : []),
      t("mailAsk"),
    ].join("\n\n"),
  };
}

const count = (n: number, bg: string, fg: string) =>
  n
    ? `<span style="display:inline-block;min-width:24px;text-align:center;background:${bg};color:${fg};font-size:12px;font-weight:700;padding:3px 0;border-radius:999px;margin-left:5px">${n}</span>`
    : "";

// The line under each service: what the automation did or will do for it.
function nextEmail(plan: PlanCheck): string {
  const leader = plan.leaders[0];
  if (!leader) {
    return t("mailNoLeader");
  }
  const who = firstName(leader.name);
  const s = plan.state;
  if (s.reminder) {
    return t("mailGotReminder", who, shortDate(s.reminder));
  }
  const emailed = s.first ?? s.noSongs;
  if (emailed) {
    return t("mailWasEmailed", who, shortDate(emailed));
  }
  if (!plan.songs.length && plan.days > 7) {
    return t("mailEmailIfEmpty", who, shortDate(minusDays(plan.date, 7)));
  }
  return "";
}

const slidesLine = (plan: PlanCheck) =>
  plan.slidesToFix
    ? t("mailSlides", tn("mailSongs", plan.slidesToFix), t("slidesButton"))
    : "";

// The song's own findings are on its page, so they are only counted; the plan doesn't show what is wrong in it.
const inPlanLine = (s: SongCheck) =>
  s.inPlan.length
    ? `<div style="font-size:13px;color:${C.shouldText}">${esc(s.inPlan.join(" · "))}</div>`
    : "";

function serviceCard(plan: PlanCheck): string {
  const open = plan.songs.filter(isOpen);
  const clean = plan.songs.filter((s) => !isOpen(s));
  const status = !plan.songs.length
    ? `<span style="font-size:12px;font-weight:700;color:${C.body};background:${C.quiet};padding:4px 9px;border-radius:999px;white-space:nowrap">${esc(t("mailNoSongs"))}</span>`
    : open.length
      ? `<span style="font-size:12px;font-weight:700;color:${C.mustText};background:${C.mustTint};padding:4px 9px;border-radius:999px;white-space:nowrap">${esc(t("mailToFix", open.length))}</span>`
      : `<span style="font-size:12px;font-weight:700;color:${C.readyText};background:${C.readyTint};padding:4px 9px;border-radius:999px;white-space:nowrap">${esc(t("mailReady"))}</span>`;
  const leader = plan.leaders.map((l) => esc(firstName(l.name))).join(", ");
  const rows = open
    .map(
      (s) =>
        `<tr><td style="border-top:1px solid ${C.line};padding:12px 18px"><a href="${esc(hasSongFindings(s) ? s.url : plan.url)}" style="text-decoration:none;color:${C.ink};display:block">` +
        `<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td><div style="font-size:15px;font-weight:600">${esc(s.title)}</div><div style="font-size:13px;color:${C.muted}">${esc(s.arrangement)}</div>${inPlanLine(s)}</td>` +
        `<td align="right" style="white-space:nowrap">${count(s.must.length, C.must, C.onSolid)}${count(shouldOf(s).length, C.shouldTint, C.shouldText)}</td></tr></table></a></td></tr>`,
    )
    .join("");
  const ready = clean.length
    ? `<tr><td style="border-top:1px solid ${C.line};padding:12px 18px;font-size:13px;line-height:1.45;color:${C.muted}"><span style="color:${C.readyText};font-weight:600">&#10003; ${esc(t("mailReadyList", clean.length))}</span> ${clean.map((s) => esc(s.title)).join(", ")}</td></tr>`
    : "";
  const slides = slidesLine(plan);
  const slidesRow = slides
    ? `<tr><td style="border-top:1px solid ${C.line};padding:12px 18px;font-size:13px;line-height:1.45;color:${C.muted}">${esc(slides)}</td></tr>`
    : "";
  const note = nextEmail(plan);
  return card(
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0">` +
      `<tr><td style="padding:16px 18px 14px">${header(
        plan.date,
        plan.songs.length ? "dark" : "light",
        `<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td><div style="font-size:16px;font-weight:700"><a href="${esc(plan.url)}" style="color:${C.ink};text-decoration:none">${esc(plan.title)}</a></div><div style="font-size:13px;color:${C.muted}">${leader ? `${leader} · ` : ""}${esc(t("mailInDays", days(plan.days)))}</div></td><td align="right">${status}</td></tr></table>`,
      )}</td></tr>` +
      rows +
      ready +
      slidesRow +
      (note
        ? `<tr><td style="padding:10px 18px;background:${C.ground};font-size:12px;color:${C.muted};border-radius:0 0 16px 16px">${esc(note)}</td></tr>`
        : "") +
      `</table>`,
    "0",
  );
}

export function overviewEmail(plans: PlanCheck[]): Mail {
  const songs = plans.flatMap((p) => p.songs);
  const open = songs.filter(isOpen);
  const must = songs.reduce((n, s) => n + s.must.length, 0);
  const should = songs.reduce((n, s) => n + shouldOf(s).length, 0);
  const slidesToFix = plans.reduce((n, p) => n + p.slidesToFix, 0);
  // "All songs ready" would hide the slides line below it.
  const subject = open.length
    ? tn("mailOverviewSubject", open.length)
    : slidesToFix
      ? t("mailOverviewSubjectSlides", tn("mailSongs", slidesToFix))
      : t("mailOverviewSubjectNone");
  const preheader = plans
    .map((p) => {
      const n = p.songs.filter(isOpen).length;
      const status = !p.songs.length
        ? t("mailPreNoSongs")
        : n
          ? tn("mailSongs", n)
          : p.slidesToFix
            ? t("mailPreSlides")
            : t("mailPreReady");
      return `${shortDate(p.date)}: ${status}`;
    })
    .join(" · ");
  const summary = card(
    `<div style="font-size:40px;font-weight:800;line-height:1">${open.length}</div>` +
      `<div style="font-size:16px;padding:6px 0 14px">${esc(tn("mailSummary", open.length))}</div>` +
      `<span style="display:inline-block;background:${C.must};color:${C.onSolid};padding:5px 11px;border-radius:999px;font-size:13px;font-weight:600;margin-right:6px">${esc(t("checkMust", must))}</span>` +
      `<span style="display:inline-block;background:${C.shouldTint};color:${C.shouldText};padding:5px 11px;border-radius:999px;font-size:13px;font-weight:600">${esc(t("checkShould", should))}</span>`,
    "20px",
  );
  const text = plans
    .map((p) =>
      [
        `${shortDate(p.date)} · ${p.title} · ${p.leaders.map((l) => l.name).join(", ") || t("mailNoLeader")}`,
        ...(p.songs.length
          ? p.songs.flatMap((s) => [
              `  ${t("mailTextSong", s.title, s.must.length, shouldOf(s).length)}`,
              ...s.inPlan.map((finding) => `    ${finding}`),
            ])
          : [`  ${t("mailTextNoSongs")}`]),
        ...(slidesLine(p) ? [`  ${slidesLine(p)}`] : []),
      ].join("\n"),
    )
    .join("\n\n");
  return {
    subject,
    html: page(
      preheader,
      summary +
        (plans.length
          ? plans.map(serviceCard).join("")
          : card(esc(t("mailNoServices")))) +
        footnote(esc(t("mailOverviewFooter"))),
    ),
    text,
  };
}
