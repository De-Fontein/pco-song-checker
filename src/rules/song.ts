import { defaults, type Settings } from "./settings.ts";
import { check, found, type Check, type Song } from "./types.ts";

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

const wordsOf = (text: string) =>
  (text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []).filter(
    (word) => !["and", "en"].includes(word),
  );
// What a title adds in brackets or after a dash, like the artist in "O Holy Night (Keith & Kristyn Getty)".
const additionsIn = (title: string) =>
  [...title.matchAll(/[([]([^)\]]+)[)\]]|\s[-–—]\s+([^([]+)/g)].map((m) =>
    (m[1] ?? m[2])!.trim(),
  );

// The additions that name the author, or that are the name of an arrangement: PCO's author is who wrote the song, so
// the artist is often only there. A surname alone counts, a first name alone doesn't: "(Grace)" can be a subtitle.
function authorsInTitle(song: Song, settings: Settings): string[] {
  const authors = (song.author ?? "")
    .split(/,|&|\band\b|\ben\b/i)
    .map(wordsOf)
    .filter((words) => words.length);
  const authorWords = new Set(authors.flat());
  const surnames = new Set(authors.map((words) => words.at(-1)!));
  const artists = song.arrangementNames
    .filter((name) => !inList(name, settings.arrangementNameBundels))
    .map((name) => wordsOf(name).join(" "));
  return additionsIn(song.title).filter((addition) => {
    const words = wordsOf(addition);
    return (
      (words.length > 0 && artists.includes(words.join(" "))) ||
      (words.every((w) => authorWords.has(w)) &&
        words.some((w) => surnames.has(w)))
    );
  });
}

export function songRules(song: Song, settings: Settings = defaults): Check[] {
  const findings: Check[] = [
    found("ruleTitleAuthor", authorsInTitle(song, settings)),
  ];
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
