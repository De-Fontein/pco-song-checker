import { headerOf, keyOf, linesOf, type Header } from "./chart.ts";
import { checkSong, type Report } from "./check.ts";
import { fixes, fixHeaders, type Fix } from "./fixes.ts";
import { defaults, type Settings } from "./settings.ts";
import type { RuleId } from "./severity.ts";
import { slidesState } from "./slides.ts";
import type { Arrangement, Finding, Song } from "./types.ts";

// What one fix writes through the PCO API. The background turns it into the request, so only these fields can change.
export type Change =
  | { kind: "song"; attributes: { copyright: string } }
  | {
      kind: "arrangement";
      arrangementId: string;
      attributes: { name?: string; chord_chart?: string; sequence?: string[] };
    }
  // Controle back to "To Do".
  | { kind: "controle"; arrangementId: string }
  // The ProPresenter file made from the arrangement replaces the attached ones.
  | { kind: "slides"; arrangementId: string };

// A finding with an API fix, as the panel needs it to show a button.
export type Fixable = { rule: RuleId; arrangementId: string | null };

// arrangement is the one the finding belongs to, or null for a finding on the song.
type FixContext = {
  song: Song;
  arrangement: Arrangement | null;
  finding: Finding;
  settings: Settings;
};
type ApiFix = (context: FixContext) => Change | null;

// CCLI writes "… Songs and Resterende deel is niet aangesloten", so the "and" before the note goes too.
const unaffiliated =
  /(?:[\s,.]+and\b)?[\s,.]*(?:resterende deel is niet aangesloten|remaining portion is unaffiliated)/gi;

// PCS puts its own "©" in front of the copyright, so every "©" or "Copyright" in the text is one too many.
export function cleanCopyright(text: string): string {
  const withoutUnaffiliated = text.replace(unaffiliated, "");
  const withoutMarks = withoutUnaffiliated.replace(/©|\bcopyright\b/gi, "");
  return withoutMarks.replace(/\s+/g, " ").trim();
}

export const headersIn = (chart: string, settings: Settings) =>
  linesOf(chart)
    .map((l) => headerOf(l.text, settings))
    .filter((h) => h !== null);

// A header that only got another number takes its sequence items along. A header that became several
// (VERSE → VERSE 1, VERSE 2) is ambiguous, and a translated label isn't in the sequence, so those stay.
// Null when no item changes.
export function renameSequence(
  sequence: string[],
  oldChart: string,
  newChart: string,
  settings: Settings,
): string[] | null {
  const before = headersIn(oldChart, settings);
  const after = headersIn(newChart, settings);
  if (before.length !== after.length) {
    return null;
  }
  const renames = new Map<string, Map<string, Header>>();
  before.forEach((old, i) => {
    const next = after[i]!;
    if (old.key !== next.key) {
      return;
    }
    const oldKey = keyOf(old.text);
    const targets = renames.get(oldKey) ?? new Map<string, Header>();
    targets.set(keyOf(next.text), next);
    renames.set(oldKey, targets);
  });
  const renamed = sequence.map((item) => {
    const targets = renames.get(keyOf(item));
    if (targets?.size !== 1) {
      return item;
    }
    const [newKey, header] = [...targets][0]!;
    if (newKey === keyOf(item)) {
      return item;
    }
    const label = item.replace(/\s*\d+$/, "");
    return header.number ? `${label} ${header.number}` : label;
  });
  return renamed.some((item, i) => item !== sequence[i]) ? renamed : null;
}

// The sequence after "Fix headers" on this chart, for a fix typed in the editor while the sequence lives in PCO.
// The editor runs the same fixHeaders with the same defaults, so both sides agree on the new headers.
export function sequenceAfterHeaderFix(
  sequence: string[],
  chart: string,
  settings: Settings,
): string[] | null {
  const fixed = fixHeaders(
    chart,
    { rule: "ruleHeaderLabels", status: "error" },
    settings,
  );
  return renameSequence(sequence, chart, fixed, settings);
}

// A lyrics fix saved through the API; "Fix headers" also takes the sequence along.
const chartChange =
  (fix: Fix): ApiFix =>
  ({ arrangement, finding, settings }) => {
    if (!arrangement) {
      return null;
    }
    const chart = fix(arrangement.chordChart, finding, settings);
    if (chart === arrangement.chordChart) {
      return null;
    }
    const sequence =
      fix === fixHeaders
        ? renameSequence(
            arrangement.sequence,
            arrangement.chordChart,
            chart,
            settings,
          )
        : null;
    return {
      kind: "arrangement",
      arrangementId: arrangement.id,
      attributes: sequence
        ? { chord_chart: chart, sequence }
        : { chord_chart: chart },
    };
  };

const slidesChange: ApiFix = ({ song, arrangement }) => {
  if (!arrangement) {
    return null;
  }
  const state = slidesState(song, arrangement);
  return state === "missing" || state === "outdated"
    ? { kind: "slides", arrangementId: arrangement.id }
    : null;
};

// Every rule with an API fix, and how it is fixed. The panel only offers a fix for these.
export const apiFixes: Partial<Record<RuleId, ApiFix>> = {
  ...Object.fromEntries(
    Object.entries(fixes).map(([rule, fix]) => [rule, chartChange(fix)]),
  ),
  ruleCopyrightClean: ({ song }) => {
    const copyright = cleanCopyright(song.copyright ?? "");
    // An empty copyright would only trade this warning for a must-fix.
    return copyright ? { kind: "song", attributes: { copyright } } : null;
  },
  // With several arrangements only a person knows which one is the Bundel's own.
  ruleArrangementBundelName: ({ song }) => {
    const only =
      song.arrangementNames.length === 1 && song.arrangements.length === 1
        ? song.arrangements[0]!
        : null;
    return only && song.bundel
      ? {
          kind: "arrangement",
          arrangementId: only.id,
          attributes: { name: song.bundel },
        }
      : null;
  },
  ruleControleDone: ({ arrangement }) =>
    arrangement ? { kind: "controle", arrangementId: arrangement.id } : null,
  ruleSlidesMissing: slidesChange,
  ruleSlidesOutdated: slidesChange,
};

const findingsOf = (report: Report, arrangementId: string | null) =>
  arrangementId === null
    ? report.song
    : (report.arrangements.find((a) => a.id === arrangementId)?.findings ?? []);

const changeOf = (
  song: Song,
  arrangementId: string | null,
  finding: Finding,
  settings: Settings,
) => {
  const apiFix = apiFixes[finding.rule];
  const arrangement =
    song.arrangements.find((a) => a.id === arrangementId) ?? null;
  return finding.status === "pass" || !apiFix
    ? null
    : apiFix({ song, arrangement, finding, settings });
};

// Checks this song, which the caller has just loaded, again; null when the finding passes or no safe change exists.
// arrangementId is the arrangement the finding belongs to, or null for a finding on the song.
export function changeFor(
  song: Song,
  rule: RuleId,
  arrangementId: string | null,
  settings: Settings = defaults,
): Change | null {
  if (
    arrangementId !== null &&
    !song.arrangements.some((a) => a.id === arrangementId)
  ) {
    return null;
  }
  const report = checkSong(song, settings);
  const finding = findingsOf(report, arrangementId).find(
    (f) => f.rule === rule,
  );
  return finding ? changeOf(song, arrangementId, finding, settings) : null;
}

// The findings of one check that have a change to write; the panel shows a Fix button for exactly these.
export function fixableFindings(
  song: Song,
  settings: Settings = defaults,
): Fixable[] {
  const report = checkSong(song, settings);
  const ids = [null, ...song.arrangements.map((a) => a.id)];
  return ids.flatMap((arrangementId) =>
    findingsOf(report, arrangementId)
      .filter((f) => changeOf(song, arrangementId, f, settings))
      .map((f) => ({ rule: f.rule, arrangementId })),
  );
}
