import type { PlannedSong } from "./pco.ts";
import type { CheckedSong } from "./plan-loader.ts";
import { checkSong, summarize } from "./rules/check.ts";
import type { Settings } from "./rules/settings.ts";
import { isUnread } from "./rules/severity.ts";
import type { Finding } from "./rules/types.ts";

export type ListedSong = {
  planned: PlannedSong;
  // Must fix first, then should fix, then the files that couldn't be read.
  findings: Finding[];
};
export type Overview = {
  listed: ListedSong[];
  good: number;
  noArrangement: PlannedSong[];
  failed: { planned: PlannedSong; error: string }[];
  errors: number;
  warnings: number;
  // Songs that weren't checked, or not completely.
  unchecked: number;
};

const count = (findings: Finding[], status: Finding["status"]) =>
  findings.filter((f) => f.status === status).length;

const worthListing = (findings: Finding[]) => [
  ...findings.filter((f) => f.status === "error"),
  ...findings.filter((f) => f.status === "warning"),
  ...findings.filter((f) => f.status === "info" && isUnread(f.rule)),
];

export function overviewOf(
  checked: CheckedSong[],
  settings: Settings,
): Overview {
  const overview: Overview = {
    listed: [],
    good: 0,
    noArrangement: [],
    failed: [],
    errors: 0,
    warnings: 0,
    unchecked: 0,
  };
  // A plan can use several arrangements of a song: what is wrong with the song itself then counts once.
  const seen = new Set<string>();
  for (const result of checked) {
    const { planned } = result;
    if (result.kind === "noArrangement") {
      overview.noArrangement.push(planned);
      overview.unchecked++;
      continue;
    }
    if (result.kind === "failed") {
      overview.failed.push({ planned, error: result.error });
      overview.unchecked++;
      continue;
    }
    const { song } = result;
    const report = summarize(checkSong(song, settings));
    const ofSong = worthListing(report.song);
    const ofArrangement = report.arrangements.flatMap((a) => a.findings);
    const findings = seen.has(song.id)
      ? worthListing(ofArrangement)
      : worthListing([...report.song, ...ofArrangement]);
    seen.add(song.id);
    overview.errors += count(findings, "error");
    overview.warnings += count(findings, "warning");
    overview.unchecked += findings.some((f) => isUnread(f.rule)) ? 1 : 0;
    if (findings.length) {
      const timesPlanned = checked.filter(
        (c) => c.planned.songId === song.id,
      ).length;
      const title =
        timesPlanned > 1
          ? `${song.title} (${report.arrangements[0]!.name})`
          : song.title;
      overview.listed.push({ planned: { ...planned, title }, findings });
    } else if (!ofSong.length) {
      overview.good++;
    }
  }
  return overview;
}
