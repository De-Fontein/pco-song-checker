import type { PlannedSong } from "./pco.ts";
import { checkSong, summarize } from "./rules/check.ts";
import type { Settings } from "./rules/settings.ts";
import type { Finding, Song } from "./rules/types.ts";

// song: with only the arrangement the plan uses; null when it couldn't be checked.
export type CheckedSong = { planned: PlannedSong; song: Song | null };

export type SongToFix = {
  planned: PlannedSong;
  errors: number;
  // Must fix first, then should fix.
  findings: Finding[];
};
export type Overview = {
  toFix: SongToFix[];
  good: number;
  noArrangement: PlannedSong[];
  failed: PlannedSong[];
  errors: number;
  warnings: number;
};

export function overviewOf(
  checked: CheckedSong[],
  settings: Settings,
): Overview {
  const overview: Overview = {
    toFix: [],
    good: 0,
    noArrangement: [],
    failed: [],
    errors: 0,
    warnings: 0,
  };
  for (const { planned, song } of checked) {
    if (!song) {
      const reason = planned.arrangementId ? "failed" : "noArrangement";
      overview[reason].push(planned);
      continue;
    }
    const report = summarize(checkSong(song, settings));
    const all = [
      ...report.song,
      ...report.arrangements.flatMap((a) => a.findings),
    ];
    const findings = [
      ...all.filter((f) => f.status === "error"),
      ...all.filter((f) => f.status === "warning"),
    ];
    if (!findings.length) {
      overview.good++;
      continue;
    }
    overview.errors += report.errors;
    overview.warnings += report.warnings;
    overview.toFix.push({
      planned: { ...planned, title: song.title },
      errors: report.errors,
      findings,
    });
  }
  return overview;
}
