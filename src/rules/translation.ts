import {
  blank,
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
// block. The files from before the translation screen used the same character for empty slides.
const NOT_TRANSLATED = "\u200E";
const invisible = /[\u200B-\u200F\u2060\u3164\uFEFF]/g;
const visible = (line: string) => line.replace(invisible, "").trim();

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

const withoutMark = (text: string) => text.replace(/^\uFEFF/, "");

// The sections of the translation file, where a line that isn't translated yet is "". A block of only such lines
// can also be an empty slide, which fits tells apart.
export const dutchSections = (text: string): TextSection[] =>
  headed(withoutMark(text)).map((s) => ({
    name: s.name,
    blocks: s.blocks.map((block) => block.map(visible)),
  }));

// Text above the first label belongs to no section.
function linesBeforeLabels(text: string): string[] {
  const first = sectionsOf(linesOf(withoutMark(text)), defaults)[0];
  return first && !isHeaded(first)
    ? first.lines.map((l) => visible(l.text)).filter(Boolean)
    : [];
}
export const hasTextBeforeLabels = (text: string): boolean =>
  linesBeforeLabels(text).length > 0;

export const sectionKey = (s: TextSection) => keyOf(s.name);

const isEmpty = (blocks: string[][]) => blocks.flat().every((line) => !line);

// Whether every Dutch block has a block of as many lines in the lyrics. A section without lyrics needs nothing.
export const fits = (lyrics: TextSection, dutch: TextSection): boolean =>
  lyrics.blocks.length
    ? lyrics.blocks.map((b) => b.length).join() ===
      dutch.blocks.map((b) => b.length).join()
    : isEmpty(dutch.blocks);

export const isFinished = (lyrics: TextSection, dutch: TextSection): boolean =>
  !lyrics.blocks.length || dutch.blocks.flat().every(Boolean);

// The sections in pairs, or null when the translation doesn't match the lyrics or isn't finished.
export function pairsOf(
  lyrics: TextSection[],
  text: string,
): [TextSection, TextSection][] | null {
  const dutch = dutchSections(text);
  const pairs = lyrics.map((s, i): [TextSection, TextSection | undefined] => [
    s,
    dutch[i],
  ]);
  const match =
    dutch.length === lyrics.length &&
    !hasTextBeforeLabels(text) &&
    pairs.every(
      ([s, d]) =>
        d && sectionKey(s) === sectionKey(d) && fits(s, d) && isFinished(s, d),
    );
  return match ? (pairs as [TextSection, TextSection][]) : null;
}

// One section on the translation screen: the lyrics, the Dutch for each of their lines, and what no longer fits.
export type Row = {
  name: string;
  lyrics: string[][];
  dutch: string[][];
  leftover: string[];
  // The section is no longer in the lyrics, or is text without a label (name ""): it is only here to show its leftover lines, and isn't saved.
  gone: boolean;
};

// Gives each line of the lyrics its Dutch. When a section changed since it was translated, its Dutch goes back in
// order, per block while there are as many blocks, and the lines without a place are left over.
export function rowsOf(lyrics: TextSection[], text: string | null): Row[] {
  const unused = text === null ? [] : dutchSections(text);
  const rows = lyrics.map((s): Row => {
    const at = unused.findIndex((d) => sectionKey(d) === sectionKey(s));
    const blocks = at < 0 ? [] : unused.splice(at, 1)[0]!.blocks;
    return {
      name: s.name,
      lyrics: s.blocks,
      ...placed(s.blocks, blocks),
      gone: false,
    };
  });
  const unlabelled = text === null ? [] : linesBeforeLabels(text);
  const gone = [
    { name: "", leftover: unlabelled },
    ...unused.map((s) => ({
      name: s.name,
      leftover: s.blocks.flat().filter(Boolean),
    })),
  ]
    .filter((s) => s.leftover.length)
    .map((s): Row => ({ ...s, lyrics: [], dutch: [], gone: true }));
  return [...rows, ...gone];
}

function placed(
  lyrics: string[][],
  dutch: string[][],
): Pick<Row, "dutch" | "leftover"> {
  const sameBlocks = lyrics.length === dutch.length;
  const all = dutch.flat();
  let used = 0;
  const filled = lyrics.map((block, i) => {
    const from = sameBlocks ? dutch[i]! : all.slice(used);
    used += block.length;
    return block.map((_, k) => from[k] ?? "");
  });
  const leftover = sameBlocks
    ? dutch.flatMap((block, i) => block.slice(lyrics[i]!.length))
    : all.slice(used);
  return { dutch: filled, leftover: leftover.filter(Boolean) };
}

// A line that reads as a label, like "Brug", would start a section, so an invisible character goes before it.
const fileLine = (line: string) => {
  const text = line.replace(/\s+/g, " ").trim();
  return !text || headerOf(text, defaults) ? NOT_TRANSLATED + text : text;
};

const textOf = (sections: { name: string; blocks: string[][] }[]) =>
  sections
    .map(({ name, blocks }) =>
      [name, blocks.map((b) => b.join("\n")).join("\n\n")]
        .filter(Boolean)
        .join("\n"),
    )
    .join("\n\n") + "\n";

// The file as the screen saves it.
export const translationText = (rows: Row[]): string =>
  textOf(
    rows
      .filter((r) => !r.gone)
      .map((r) => ({
        name: r.name,
        blocks: r.dutch.map((block) => block.map(fileLine)),
      })),
  );

// The lyrics with each Dutch block under its English one, to import in ProPresenter when the slides can't be used.
// ProPresenter drops an empty slide unless it holds an invisible character.
export const bilingualText = (rows: Row[]): string =>
  textOf(
    rows
      .filter((r) => !r.gone)
      .map((r) => ({
        name: r.name,
        blocks: r.lyrics.length
          ? r.lyrics.flatMap((block, i) => [block, r.dutch[i]!.map(fileLine)])
          : [[NOT_TRANSLATED], [NOT_TRANSLATED]],
      })),
  );

// The lyrics of pasted text: without empty lines and labels, since every field is one line of lyrics.
export const pastedLines = (text: string): string[] =>
  linesOf(text)
    .map((l) => l.text.trim())
    .filter((line) => !blank(line) && !headerOf(line, defaults));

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

// A field on the translation screen. copyOf: the field its Dutch was copied from, until someone changes it.
export type Field<F> = { english: string; dutch: string; copyOf: F | null };

// The fields that get the same Dutch as this one: the same line of lyrics, still empty or copied from this one.
// A repeated line can have other Dutch in the official translation, so what someone typed always stays.
export function repeatsOf<F extends Field<F>>(fields: F[], from: F): F[] {
  const line = letters(from.english);
  return fields.filter(
    (f) =>
      f !== from &&
      line !== "" &&
      letters(f.english) === line &&
      (f.copyOf === from || (!f.dutch.trim() && !!from.dutch.trim())),
  );
}

// Many arrangements are named after the artist, whom some titles name too.
export const songName = (title: string, arrangement: string): string =>
  title.toLowerCase().includes(arrangement.trim().toLowerCase())
    ? title
    : `${title} (${arrangement})`;
