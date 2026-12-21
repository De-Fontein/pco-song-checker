import { defaults, type Settings } from "./settings.ts";
import type { Finding, Song } from "./types.ts";

const exemptBundels = ["Eigen", "Publiek domein"];
const opwekkingBundels = ["Opwekking", "Opwekking Kids", "Opwekking Tieners"];
// How the Taal tag says the song is sung; Overig is more than one language. No or another tag counts as Dutch, unchecked.
const talen = new Map<string, "nl" | "en" | "mixed">([
  ["nederlands", "nl"],
  ["engels", "en"],
  ["overig", "mixed"],
]);

const filled = (text: string | null) => !!text?.trim();
// Tag names are typed by hand in PCS ("Publiek Domein"), so capitals don't count.
export const inList = (bundel: string | null, list: string[]) =>
  !!bundel && list.some((b) => b.toLowerCase() === bundel.toLowerCase());
export const taalOf = (song: Pick<Song, "taal">) =>
  talen.get(song.taal?.toLowerCase() ?? "") ?? null;

export function songRules(
  song: Song,
  settings: Settings = defaults,
): Finding[] {
  const findings: Finding[] = [];
  if (inList(song.bundel, exemptBundels)) {
    findings.push({
      rule: "ruleAuthorWithoutCcli",
      status: filled(song.author) ? "pass" : "error",
    });
  } else {
    findings.push({
      rule: "ruleCcliNumber",
      status: song.ccliNumber ? "pass" : "error",
    });
  }
  findings.push({
    rule: "ruleCopyrightAuthor",
    status: filled(song.copyright) && filled(song.author) ? "pass" : "error",
  });
  if (song.copyright) {
    const c = song.copyright;
    const noisy =
      c !== c.trim() ||
      /©|\bcopyright\b/i.test(c) ||
      /resterende deel is niet aangesloten|remaining portion is unaffiliated/i.test(
        c,
      );
    findings.push({
      rule: "ruleCopyrightClean",
      status: noisy ? "warning" : "pass",
    });
    findings.push({
      rule: "ruleCopyrightSplit",
      status: /\bwords:/i.test(c) && /\bmusic:/i.test(c) ? "warning" : "pass",
    });
  }
  // With several arrangements only one is the Bundel's own, so one of them having the name is enough.
  if (inList(song.bundel, settings.arrangementNameBundels)) {
    findings.push({
      rule: "ruleArrangementBundelName",
      status: song.arrangementNames.includes(song.bundel!) ? "pass" : "warning",
    });
  }
  if (inList(song.bundel, opwekkingBundels)) {
    findings.push({ rule: "ruleOpwekkingSource", status: "info" });
  }
  return findings;
}
