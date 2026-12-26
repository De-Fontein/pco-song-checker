import { defaults, type Settings } from "./settings.ts";
import { check, type Arrangement, type Check, type Song } from "./types.ts";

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

// Only an English song's slides show the translation.
export const translationOf = (
  song: Pick<Song, "taal">,
  arrangement: Pick<Arrangement, "translation">,
) => (taalOf(song) === "en" ? arrangement.translation : null);

export function songRules(song: Song, settings: Settings = defaults): Check[] {
  const findings: Check[] = [];
  if (inList(song.bundel, exemptBundels)) {
    findings.push(check("ruleAuthorWithoutCcli", filled(song.author)));
  } else {
    findings.push(check("ruleCcliNumber", !!song.ccliNumber));
  }
  findings.push(
    check("ruleCopyrightAuthor", filled(song.copyright) && filled(song.author)),
  );
  if (song.copyright) {
    const c = song.copyright;
    const noisy =
      c !== c.trim() ||
      /©|\bcopyright\b/i.test(c) ||
      /resterende deel is niet aangesloten|remaining portion is unaffiliated/i.test(
        c,
      );
    findings.push(check("ruleCopyrightClean", !noisy));
    findings.push(
      check(
        "ruleCopyrightSplit",
        !(/\bwords:/i.test(c) && /\bmusic:/i.test(c)),
      ),
    );
  }
  // With several arrangements only one is the Bundel's own, so one of them having the name is enough.
  if (inList(song.bundel, settings.arrangementNameBundels)) {
    findings.push(
      check(
        "ruleArrangementBundelName",
        song.arrangementNames.includes(song.bundel!),
      ),
    );
  }
  if (inList(song.bundel, opwekkingBundels)) {
    findings.push(check("ruleOpwekkingSource", false));
  }
  return findings;
}
