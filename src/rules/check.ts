import { arrangementRules } from "./arrangement.ts";
import { bilingualRules } from "./bilingual.ts";
import { capitalRules } from "./capitals.ts";
import { chordRules } from "./chords.ts";
import { lyricsRules } from "./lyrics.ts";
import { sequenceRules } from "./sequence.ts";
import { defaults, type Settings } from "./settings.ts";
import { withSeverities } from "./severity.ts";
import { slidesRule } from "./slides.ts";
import { songRules } from "./song.ts";
import {
  check,
  type Check,
  type Finding,
  type Song,
  type Status,
} from "./types.ts";

export type Report = {
  song: Finding[];
  arrangements: { id: string; name: string; findings: Finding[] }[];
};

const hasError = (findings: Finding[]) =>
  findings.some((f) => f.status === "error");

export function checkSong(song: Song, settings: Settings = defaults): Report {
  const chosen = (checks: Check[]) =>
    withSeverities(checks, settings.severities);
  const songFindings = chosen(songRules(song, settings));
  return {
    song: songFindings,
    arrangements: song.arrangements.map((a) => {
      const findings = chosen([
        ...arrangementRules(a, song),
        ...sequenceRules(a, settings),
        ...lyricsRules(a, song, settings),
        ...capitalRules(a, song, settings),
        ...chordRules(a, settings),
        ...bilingualRules(a, song, settings),
        slidesRule(a, song),
      ]);
      const open = hasError(songFindings) || hasError(findings);
      // Judged last: only what is still an error after the chosen severities keeps Controle from "Done".
      const controleDone = !(a.controle === "Done" && open);
      findings.push(...chosen([check("ruleControleDone", controleDone)]));
      return { id: a.id, name: a.name, findings };
    }),
  };
}

export type Summary = Report & { errors: number; warnings: number };

// How serious the worst finding is.
export const statusOf = (
  counts: Pick<Summary, "errors" | "warnings">,
): Exclude<Status, "info"> =>
  counts.errors ? "error" : counts.warnings ? "warning" : "pass";

// What the button shows: the song plus the arrangement on screen, or all arrangements on the song page.
export function summarize(report: Report, arrangementId?: string): Summary {
  const arrangements = report.arrangements.filter(
    (a) => !arrangementId || a.id === arrangementId,
  );
  const all = [...report.song, ...arrangements.flatMap((a) => a.findings)];
  const count = (status: Status) =>
    all.filter((f) => f.status === status).length;
  return {
    song: report.song,
    arrangements,
    errors: count("error"),
    warnings: count("warning"),
  };
}
