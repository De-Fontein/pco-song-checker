import {
  blocksOf,
  headerOf,
  isHeaded,
  keyOf,
  linesOf,
  lyricsOf,
  sectionsOf,
} from "./chart.ts";
import { defaults } from "./settings.ts";

// The Dutch translation of an arrangement, as its text file holds it: the labels of the lyrics, and under each the
// same blocks with the same number of lines.
export const translationName = "NL.txt";

export type TextSection = { name: string; blocks: string[][] };

// Stands for a line that isn't translated yet, so its block keeps its number of lines. An empty line would end the
// block. The files from before the Dutch box used the same character for empty slides.
export const NOT_TRANSLATED = "\u200E";
const invisible = /[\u200B-\u200F\u2060\u3164\uFEFF]/g;
export const visible = (line: string) => line.replace(invisible, "").trim();

const headed = (text: string, lines = linesOf(text)): TextSection[] =>
  sectionsOf(lines, defaults)
    .filter(isHeaded)
    .map((s) => ({
      name: s.header.text,
      blocks: blocksOf(s.lines).map((block) => block.map((l) => l.text.trim())),
    }));

// The lyrics to translate, as the slides show them: without chords.
export const lyricsSections = (chart: string): TextSection[] =>
  headed(chart, lyricsOf(linesOf(chart)));

// The sections of the translation file, where a line that isn't translated yet is "". A block of only such lines
// can also be an empty slide, which fits tells apart.
export const dutchSections = (text: string): TextSection[] =>
  headed(text).map((s) => ({
    name: s.name,
    blocks: s.blocks.map((block) => block.map(visible)),
  }));

// Text above the first label belongs to no section.
export function linesBeforeLabels(text: string): string[] {
  const first = sectionsOf(linesOf(text), defaults)[0];
  return first && !isHeaded(first)
    ? first.lines.map((l) => visible(l.text)).filter(Boolean)
    : [];
}

export const sectionKey = (s: TextSection) => keyOf(s.name);

const isEmpty = (blocks: string[][]) => blocks.flat().every((line) => !line);

// Whether every Dutch block has a block of as many lines in the lyrics. A section without lyrics needs nothing.
const fits = (lyrics: TextSection, dutch: TextSection): boolean =>
  lyrics.blocks.length
    ? lyrics.blocks.map((b) => b.length).join() ===
      dutch.blocks.map((b) => b.length).join()
    : isEmpty(dutch.blocks);

const isFinished = (lyrics: TextSection, dutch: TextSection): boolean =>
  !lyrics.blocks.length || dutch.blocks.flat().every(Boolean);

type Pair = [lyrics: TextSection, dutch: TextSection];
export type Comparison = {
  // The sections with the same label; the second CHORUS goes with the second one.
  pairs: Pair[];
  // The same labels in the same order, and nothing above the first.
  sameLabels: boolean;
  // The names of the sections only one of the two has.
  onlyInOne: string[];
  notFitting: string[];
  unfinished: string[];
};

// How the translation file compares with the lyrics: the rules say what differs, and slides need no difference at all.
export function compare(lyrics: TextSection[], text: string): Comparison {
  const dutch = dutchSections(text);
  const lyricsKeys = countedKeys(lyrics);
  const dutchKeys = countedKeys(dutch);
  const pairs = lyrics.flatMap((s, i): Pair[] => {
    const d = dutch[dutchKeys.indexOf(lyricsKeys[i]!)];
    return d ? [[s, d]] : [];
  });
  const missing = lyrics.filter((_, i) => !dutchKeys.includes(lyricsKeys[i]!));
  const extra = dutch.filter((_, i) => !lyricsKeys.includes(dutchKeys[i]!));
  const namesOf = (failing: Pair[]) => failing.map(([, d]) => d.name);
  return {
    pairs,
    sameLabels:
      lyricsKeys.join("\n") === dutchKeys.join("\n") &&
      !linesBeforeLabels(text).length,
    onlyInOne: [...missing, ...extra].map((s) => s.name),
    notFitting: namesOf(pairs.filter(([s, d]) => !fits(s, d))),
    unfinished: namesOf(pairs.filter(([s, d]) => !isFinished(s, d))),
  };
}

function countedKeys(sections: TextSection[]): string[] {
  const seen = new Map<string, number>();
  return sections.map((s) => {
    const key = sectionKey(s);
    const nth = (seen.get(key) ?? 0) + 1;
    seen.set(key, nth);
    return `${key}#${nth}`;
  });
}

// The sections in pairs, or null when the translation doesn't match the lyrics or isn't finished.
export function pairsOf(lyrics: TextSection[], text: string): Pair[] | null {
  const { pairs, sameLabels, notFitting, unfinished } = compare(lyrics, text);
  return sameLabels && !notFitting.length && !unfinished.length ? pairs : null;
}

// A line that reads as a label, like "Brug", would start a section, so an invisible character goes before it.
export const fileLine = (line: string) => {
  const text = line.replace(/\s+/g, " ").trim();
  return !text || headerOf(text, defaults) ? NOT_TRANSLATED + text : text;
};

export const textOf = (sections: TextSection[]) =>
  sections
    .map(({ name, blocks }) =>
      [name, blocks.map((b) => b.join("\n")).join("\n\n")]
        .filter(Boolean)
        .join("\n"),
    )
    .join("\n\n") + "\n";

const letters = (line: string) =>
  line
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();

// A name or "Hallelujah" is the same in both languages; more than this share means it wasn't translated.
const MOST_SAME = 0.25;

// The Dutch lines that are also in the lyrics, each once, when they are too many.
export function untranslatedLines(
  lyrics: TextSection[],
  dutch: TextSection[],
): string[] {
  const lines = (sections: TextSection[]) =>
    sections.flatMap((s) => s.blocks.flat()).filter((line) => letters(line));
  const english = new Set(lines(lyrics).map(letters));
  const different = new Map(lines(dutch).map((line) => [letters(line), line]));
  const same = [...different].filter(([key]) => english.has(key));
  return same.length > different.size * MOST_SAME
    ? same.map(([, line]) => line)
    : [];
}
