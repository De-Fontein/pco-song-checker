import { defaults, type Settings } from "./settings.ts";
import {
  check,
  found,
  type Arrangement,
  type Check,
  type Song,
} from "./types.ts";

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

const wordsOf = (text: string) =>
  (text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []).filter(
    (word) => !["and", "en"].includes(word),
  );
// What a title adds in brackets or after a dash, like the artist in "O Holy Night (Keith & Kristyn Getty)".
const additionsIn = (title: string) =>
  [...title.matchAll(/[([]([^)\]]+)[)\]]|\s[-–—]\s+([^([]+)/g)].map((m) =>
    (m[1] ?? m[2])!.trim(),
  );

const holds = (words: string[], part: string[]) =>
  part.length > 0 && ` ${words.join(" ")} `.includes(` ${part.join(" ")} `);

// Who the title names: the author, or an arrangement's name, since PCO's author is who wrote the song and the artist
// is often only there. A full name counts anywhere; an arrangement's name only at the end, because an arrangement can
// be named after the song. In brackets or after a dash one word is enough, but not a first name: "(Grace)" can be a
// subtitle.
function authorsInTitle(song: Song, bundels: string[]): string[] {
  const authors = (song.author ?? "")
    .split(/,|&|\band\b|\ben\b/i)
    .map((name) => ({ name: name.trim(), words: wordsOf(name) }))
    .filter(({ words }) => words.length);
  const artists = song.arrangementNames
    .filter((name) => !inList(name, bundels))
    .map((name) => ({ name, words: wordsOf(name) }));
  const authorWords = new Set(authors.flatMap(({ words }) => words));
  const surnames = new Set(authors.map(({ words }) => words.at(-1)!));

  const additions = additionsIn(song.title).filter((addition) => {
    const words = wordsOf(addition);
    return (
      artists.some((artist) => artist.words.join() === words.join()) ||
      (words.every((w) => authorWords.has(w)) &&
        words.some((w) => surnames.has(w)))
    );
  });

  const title = wordsOf(song.title);
  const isFullName = ({ words }: { words: string[] }) => words.length > 1;
  const named = [
    ...authors.filter(isFullName).filter(({ words }) => holds(title, words)),
    ...artists
      .filter(isFullName)
      .filter(
        ({ words }) =>
          title.length > words.length &&
          title.slice(-words.length).join() === words.join(),
      ),
  ]
    .filter(({ words }) => !additions.some((a) => holds(wordsOf(a), words)))
    .map(({ name }) => name);
  return [...new Set([...additions, ...named])];
}

const escaped = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// "Opwekking 825" says where the song is from, not what it is called. Without a number a Bundel's name counts only in
// brackets or after a dash, since "opwekking" is also a word.
function bundelInTitle(song: Song, bundels: string[]): string[] {
  // The longest first, so "Opwekking Kids 12" isn't cut short.
  const names = [...bundels, "Opw", ...(song.bundel ? [song.bundel] : [])]
    .sort((a, b) => b.length - a.length)
    .map(escaped)
    .join("|");
  const numbered = song.title.match(
    new RegExp(`(?<!\\p{L})(${names})\\.?\\s*(nr\\.?|no\\.?|#)?\\s*\\d+`, "iu"),
  );
  return numbered
    ? [numbered[0]]
    : additionsIn(song.title).filter((addition) => inList(addition, bundels));
}

// The number alone: "(Opwekking 602)" puts the Bundel in the title.
const endsWithNumber = /\S\s*\(\d+\)\s*$/;

export function songRules(song: Song, settings: Settings = defaults): Check[] {
  const bundels = settings.arrangementNameBundels;
  const findings: Check[] = [
    found("ruleTitleBundel", bundelInTitle(song, bundels)),
    found("ruleTitleAuthor", authorsInTitle(song, bundels)),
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
    findings.push(
      check("ruleTitleOpwekkingNumber", endsWithNumber.test(song.title)),
      check("ruleOpwekkingSource", false),
    );
  }
  return findings;
}
