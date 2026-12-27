import { autoFix } from "../rules/auto-fixes.ts";
import { linesOf } from "../rules/chart.ts";
import type { Song } from "../rules/types.ts";
import {
  button,
  C,
  card,
  days,
  esc,
  footnote,
  heading,
  lead,
  page,
  type Mail,
  type PlanCheck,
  type SongCheck,
} from "./render.ts";
import { t, tn } from "./text.ts";

// A dry run of the automatic fixes: it shows what they would change. Nothing here writes to PCO.

// was is a line that goes, now a line that comes in its place; the other one is null.
type DiffLine = { was: string; now: null } | { was: null; now: string };
type Diff = { part: "copyright" | "lyrics" | "sequence"; lines: DiffLine[] };
export type AutoFix = {
  // Short rule titles, as the extension shows them.
  rules: string[];
  diffs: Diff[];
  // When the arrangement was last edited: NaN when PCO doesn't say, null without an arrangement.
  editedAt: number | null;
};

// Making new slides after a fix takes a person, so close to the service nothing changes any more.
const MIN_DAYS = 3;
// Someone may still have the editor open, and its autosave would undo the fix.
const QUIET_MS = 24 * 60 * 60 * 1000;

// The lines that differ, by longest common subsequence: a fix can drop lines, so line numbers don't match up.
export function changedLines(before: string[], after: string[]): DiffLine[] {
  const common = Array.from({ length: before.length + 1 }, () =>
    Array.from({ length: after.length + 1 }, () => 0),
  );
  for (let i = before.length - 1; i >= 0; i--) {
    for (let j = after.length - 1; j >= 0; j--) {
      common[i]![j] =
        before[i] === after[j]
          ? common[i + 1]![j + 1]! + 1
          : Math.max(common[i + 1]![j]!, common[i]![j + 1]!);
    }
  }
  const changed: DiffLine[] = [];
  // Lines that come wait here, so each group of changes lists what goes first.
  let coming: DiffLine[] = [];
  let i = 0;
  let j = 0;
  while (i < before.length || j < after.length) {
    if (i < before.length && j < after.length && before[i] === after[j]) {
      changed.push(...coming);
      coming = [];
      i++;
      j++;
    } else if (
      j === after.length ||
      (i < before.length && common[i + 1]![j]! >= common[i]![j + 1]!)
    ) {
      changed.push({ was: before[i++]!, now: null });
    } else {
      coming.push({ was: null, now: after[j++]! });
    }
  }
  return [...changed, ...coming];
}

// What the automatic fixes would change in a planned song; null when nothing.
export function autoFixOf(
  song: Song,
  editedAt: number | null,
  title: (rule: string) => string,
): AutoFix | null {
  const { rules, after } = autoFix(song);
  if (!rules.length) {
    return null;
  }
  const lyrics = (s: Song) =>
    s.arrangements.flatMap((a) => linesOf(a.chordChart).map((l) => l.text));
  const sequence = (s: Song) => s.arrangements.flatMap((a) => a.sequence);
  const diffs: Diff[] = [
    {
      part: "copyright",
      lines: changedLines([song.copyright ?? ""], [after.copyright ?? ""]),
    },
    { part: "lyrics", lines: changedLines(lyrics(song), lyrics(after)) },
    { part: "sequence", lines: changedLines(sequence(song), sequence(after)) },
  ];
  return {
    rules: rules.map((rule) => title(rule)),
    diffs: diffs.filter((d) => d.lines.length),
    editedAt,
  };
}

// Why the song would be left alone for now, or "" when it would be fixed.
function waitReason(daysLeft: number, fix: AutoFix, now: number): string {
  if (daysLeft < MIN_DAYS) {
    return t("mailAutoWaitService", days(daysLeft));
  }
  const quiet = fix.editedAt === null || now - fix.editedAt >= QUIET_MS;
  return quiet ? "" : t("mailAutoWaitEdited");
}

const partName = (part: Diff["part"]) =>
  ({
    copyright: t("mailAutoCopyright"),
    lyrics: t("mailAutoLyrics"),
    sequence: t("mailAutoSequence"),
  })[part];

// Most of these fixes change characters nobody can see.
const visible = (line: string) =>
  line === ""
    ? t("mailAutoEmptyLine")
    : line
        .replaceAll("\t", "⇥")
        .replaceAll("\xa0", "⍽")
        .replace(/^ +| +$/g, (spaces) => "·".repeat(spaces.length));

const diffText = (l: DiffLine) =>
  l.was === null ? `+ ${visible(l.now)}` : `- ${visible(l.was)}`;

const diffHtml = (l: DiffLine) => {
  const [background, color] =
    l.was === null ? [C.readyTint, C.readyText] : [C.mustTint, C.mustText];
  return `<div style="background:${background};color:${color};font-family:monospace;font-size:13px;line-height:1.5;padding:1px 6px;white-space:pre-wrap">${esc(diffText(l))}</div>`;
};

type Planned = { song: SongCheck; fix: AutoFix; wait: string };

const songText = ({ song, fix, wait }: Planned) =>
  [
    `${song.title} · ${song.arrangement}`,
    ...(wait ? [wait] : []),
    fix.rules.join(", "),
    ...fix.diffs.flatMap((d) => [
      `${partName(d.part)}:`,
      ...d.lines.map(diffText),
    ]),
    song.url,
  ].join("\n");

const songCard = ({ song, fix, wait }: Planned) =>
  card(
    heading(song.title) +
      `<div style="font-size:13px;color:${C.muted}">${esc(song.arrangement)}</div>` +
      (wait
        ? `<div style="font-size:13px;font-weight:600;color:${C.shouldText};padding-top:8px">${esc(wait)}</div>`
        : "") +
      `<div style="font-size:14px;padding-top:8px">${esc(fix.rules.join(", "))}</div>` +
      fix.diffs
        .map(
          (d) =>
            `<div style="font-size:12px;font-weight:700;color:${C.muted};padding:10px 0 4px">${esc(partName(d.part))}</div>` +
            d.lines.map(diffHtml).join(""),
        )
        .join("") +
      `<div style="height:14px"></div>` +
      button(song.url, t("mailOpenSong")),
  );

// plans are sorted by date, so a song planned twice is judged by its first service.
export function autoFixEmail(
  plans: PlanCheck[],
  { mayEdit, now }: { mayEdit: boolean; now: number },
): Mail {
  const planned = new Map<string, Planned>();
  for (const plan of plans) {
    for (const song of plan.songs) {
      const fix = song.autoFix;
      if (fix && !planned.has(song.url)) {
        const wait = waitReason(plan.days, fix, now);
        planned.set(song.url, { song, fix, wait });
      }
    }
  }
  const songs = [...planned.values()];
  const ready = songs.filter((s) => !s.wait).length;
  const subject = ready
    ? tn("mailAutoSubject", ready)
    : t("mailAutoSubjectNone");
  const intro = t("mailAutoIntro");
  const account = t(mayEdit ? "mailAutoMayEdit" : "mailAutoMayNotEdit");
  return {
    subject,
    html: page(
      intro,
      card(heading(subject) + lead(intro), "20px") +
        songs.map(songCard).join("") +
        footnote(esc(account)),
    ),
    text: [intro, ...songs.map(songText), account].join("\n\n"),
  };
}
