import {
  blank,
  blocksOf,
  dutchHeaders,
  englishOf,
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

// Labels in Dutch lyrics that PCS lyrics don't use.
const otherLabels: Record<string, string> = {
  VERS: "VERSE",
  STROFE: "VERSE",
  PREREFREIN: "PRECHORUS",
};
const repeatNote = /\s*[([]?\b(?:\d+\s*x|x\s*\d+)\b[)\]]?\s*$/i;

type Label = { kind: string; number: string | null };
const withoutEnd = (text: string) => text.trim().replace(/[:.]$/, "").trim();
// "Refrein (2x)", "[Couplet 1]:", "VERSE 1" and "1." are labels.
function labelOf(line: string): Label | null {
  const plain = withoutEnd(line.replace(/[[\]()]/g, " "));
  const text = withoutEnd(plain.replace(repeatNote, ""));
  if (/^\d{1,2}$/.test(text)) {
    return { kind: "VERSE", number: text };
  }
  const m = text.match(/^([A-Za-z-]+)(?: ?(\d+))?$/);
  const key = m && keyOf(m[1]!);
  const english =
    key && (otherLabels[key] ?? dutchHeaders[key] ?? englishOf(key, defaults));
  return english ? { kind: keyOf(english), number: m[2] ?? null } : null;
}

// Labels as they compare: "Couplet" and "VERSE 1" are both the first verse.
function labelKeys(labels: (Label | null)[]): (string | null)[] {
  const seen = new Map<string, number>();
  return labels.map((label) => {
    if (!label) {
      return null;
    }
    const nth = (seen.get(label.kind) ?? 0) + 1;
    seen.set(label.kind, nth);
    return `${label.kind} ${label.number ?? nth}`;
  });
}

// One section of the Dutch box. at: where it starts in the text. label: null for text above the first label.
type BoxSection = { label: Label | null; at: number; lines: string[] };

// Without chords, like the lyrics; "" for a line of only chords.
const sungIn = (line: string) =>
  visible(lyricsOf([{ text: line, n: 0 }])[0]?.text ?? "");

function boxSections(text: string): BoxSection[] {
  const sections: BoxSection[] = [];
  let at = 0;
  for (const line of text.split("\n")) {
    const label = labelOf(line);
    const sung = sungIn(line);
    if (label) {
      sections.push({ label, at, lines: [] });
    } else if (sung) {
      if (!sections.length) {
        sections.push({ label: null, at, lines: [] });
      }
      sections.at(-1)!.lines.push(sung);
    }
    at += line.length + 1;
  }
  return sections;
}

const englishName = ({ kind, number }: Label) =>
  [englishOf(kind, defaults) ?? kind, number].filter(Boolean).join(" ");

// Dutch lyrics with their labels as the lyrics write them: "Refrein (2x)" becomes CHORUS.
export const withEnglishLabels = (text: string): string =>
  text
    .split(/\r\n?|\n/)
    .map((line) => {
      const label = labelOf(line);
      return label ? englishName(label) : line;
    })
    .join("\n");

const songSelectLine = /^(?:CCLI\b.*\d|©)|\bccli\.com\b/i;

// Without what SongSelect puts below the lyrics: the authors, the CCLI numbers and the copyright.
function withoutSongSelect(lines: string[]): string[] {
  const start = lines.findIndex((l) => songSelectLine.test(l.trim()));
  if (start < 0) {
    return lines;
  }
  // The authors are one line, right above. Without an empty line before it, it can be a line of lyrics.
  const authors =
    start > 1 && !blank(lines[start - 1]!) && blank(lines[start - 2]!);
  const from = authors ? start - 1 : start;
  const length = lines.slice(from).findIndex(blank);
  const after = length < 0 ? [] : lines.slice(from + length);
  return [
    ...lines.slice(0, from),
    ...after.filter((l) => !songSelectLine.test(l.trim())),
  ];
}

// Pasted Dutch lyrics as the box takes them: only lyrics, with the labels as PCS writes them.
export const pastedDutch = (text: string): string =>
  withEnglishLabels(
    withoutSongSelect(text.split(/\r\n?|\n/))
      .map((line) => line.replace(repeatNote, ""))
      .join("\n"),
  );

// Each section of the lyrics with the Dutch under the same label, in any order, and the Dutch that is left.
function matched(lyrics: TextSection[], text: string) {
  const dutch = boxSections(text);
  const above = dutch.find((s) => !s.label);
  const labelled = dutch.filter((s) => s.label);
  const keys = labelKeys(labelled.map((s) => s.label));
  const wanted = labelKeys(lyrics.map((s) => labelOf(s.name)));
  const used = new Set<BoxSection>();
  const pairs = lyrics.map((section, i) => {
    const found = labelled.find(
      (s, n) => keys[n] === wanted[i] && !used.has(s),
    );
    if (found) {
      used.add(found);
    }
    return { section, dutch: found };
  });
  const left = labelled.filter((s) => !used.has(s));
  return { above, pairs, left };
}

const linesIn = (lyrics: TextSection[]) =>
  lyrics.flatMap((s) => s.blocks.flat()).length;

// Dutch without labels, or with a label the lyrics don't have, gets the labels and empty lines of the lyrics, by
// counting lines. null when its own labels are right, or when the number of lines differs: one missing line would
// shift everything after it. caret: the same place in the new text.
export function withLabelsByCount(
  lyrics: TextSection[],
  text: string,
  caret: number,
): { text: string; caret: number } | null {
  const { above, left } = matched(lyrics, text);
  const names = lyrics.map(sectionKey);
  const unknown = left.some(
    (s) => !names.includes(keyOf(englishName(s.label!))),
  );
  const unlabelled = boxSections(text).every((s) => !s.label);
  if (!unknown && !(above && unlabelled)) {
    return null;
  }
  const dutch: string[] = [];
  let at = 0;
  let caretLine = 0;
  let column = 0;
  for (const line of text.split("\n")) {
    if (!labelOf(line) && sungIn(line)) {
      if (at <= caret) {
        caretLine = dutch.length;
        column = Math.min(caret - at, line.length);
      }
      dutch.push(line);
    }
    at += line.length + 1;
  }
  if (dutch.length !== linesIn(lyrics)) {
    return null;
  }
  let used = 0;
  let newText = "";
  let newCaret = 0;
  for (const { name, blocks } of lyrics.filter((s) => s.blocks.length)) {
    newText += `${newText && "\n"}${name}\n`;
    blocks.forEach((block, i) => {
      newText += i ? "\n" : "";
      for (const line of dutch.slice(used, used + block.length)) {
        if (used === caretLine) {
          newCaret = newText.length + column;
        }
        newText += `${line}\n`;
        used++;
      }
    });
  }
  return { text: newText, caret: newCaret };
}

// at: where in the Dutch text to go to solve it.
export type Problem = { at: number } & (
  | { kind: "above" }
  | { kind: "missing" | "notInLyrics" | "twice"; name: string }
  | { kind: "short" | "tooMany"; name: string; count: number }
  // Without labels nobody can say in which section.
  | { kind: "shortInAll" | "tooManyInAll"; count: number }
);

// Why the Dutch doesn't fit the lyrics. Empty lines don't count: saving takes them from the lyrics.
export function problemsOf(lyrics: TextSection[], text: string): Problem[] {
  const { above, pairs, left } = matched(lyrics, text);
  const count = (above?.lines.length ?? 0) - linesIn(lyrics);
  if (above && count && boxSections(text).length === 1) {
    const kind = count < 0 ? "shortInAll" : "tooManyInAll";
    return [{ kind, count: Math.abs(count), at: text.length }];
  }
  const problems: Problem[] = above ? [{ kind: "above", at: above.at }] : [];
  for (const { section, dutch } of pairs) {
    const { name } = section;
    const wanted = section.blocks.flat().length;
    const count = (dutch?.lines.length ?? 0) - wanted;
    if (!dutch && wanted) {
      problems.push({ kind: "missing", name, at: text.length });
    } else if (dutch && count) {
      const kind = count < 0 ? "short" : "tooMany";
      problems.push({ kind, name, count: Math.abs(count), at: dutch.at });
    }
  }
  const names = lyrics.map((s) => sectionKey(s));
  for (const { label, at } of left) {
    const name = englishName(label!);
    const kind = names.includes(keyOf(name)) ? "twice" : "notInLyrics";
    problems.push({ kind, name, at });
  }
  return problems;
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

// The Dutch lines in the blocks of the lyrics. Lines that are missing are marked as not translated, and lines too many
// get a block of their own, so nothing is lost and the checker still says it doesn't fit.
function blocksLike(lyrics: string[][], dutch: string[]): string[][] {
  let used = 0;
  const blocks = lyrics.map((block) => {
    const from = dutch.slice(used, (used += block.length));
    return block.map((_, i) => fileLine(from[i] ?? ""));
  });
  const extra = dutch.slice(used).map(fileLine);
  return extra.length ? [...blocks, extra] : blocks;
}

// The file for the Dutch text in the box, with the labels, their order and the empty lines of the lyrics.
export function translationText(lyrics: TextSection[], text: string): string {
  const { above, pairs, left } = matched(lyrics, text);
  return textOf([
    ...(above ? [{ name: "", blocks: [above.lines] }] : []),
    ...pairs.map(({ section, dutch }) => ({
      name: section.name,
      blocks: blocksLike(section.blocks, dutch?.lines ?? []),
    })),
    ...left.map(({ label, lines }) => ({
      name: englishName(label!),
      blocks: [lines.map(fileLine)],
    })),
  ]);
}

// The file as the box shows it: without the marks of lines that aren't translated, and without the labels that have no
// Dutch, which saving adds again.
export function boxText(file: string): string {
  // A line that reads as a label keeps its invisible character, or it would start a section here.
  const shown = (line: string) =>
    labelOf(line) ? NOT_TRANSLATED + line : line;
  const above = linesBeforeLabels(file);
  const sections = dutchSections(file)
    .map(({ name, blocks }) => ({
      name,
      blocks: blocks
        .map((block) => block.filter(Boolean).map(shown))
        .filter((block) => block.length),
    }))
    .filter((s) => s.blocks.length);
  return textOf([
    ...(above.length ? [{ name: "", blocks: [above.map(shown)] }] : []),
    ...sections,
  ]);
}

// The lyrics with each Dutch block under its English one, to import in ProPresenter when the slides can't be used.
// ProPresenter drops an empty slide unless it holds an invisible character.
export const bilingualText = (lyrics: TextSection[], text: string): string =>
  textOf(
    matched(lyrics, text).pairs.map(({ section, dutch }) => {
      const blocks = blocksLike(section.blocks, dutch?.lines ?? []);
      return {
        name: section.name,
        blocks: section.blocks.length
          ? section.blocks.flatMap((block, i) => [block, blocks[i]!])
          : [[NOT_TRANSLATED], [NOT_TRANSLATED]],
      };
    }),
  );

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
