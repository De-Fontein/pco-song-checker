import { dutchHeaders, englishOf, keyOf, lyricsOf } from "./chart.ts";
import { defaults } from "./settings.ts";
import {
  dutchSections,
  fileLine,
  linesBeforeLabels,
  NOT_TRANSLATED,
  sectionKey,
  textOf,
  visible,
  type TextSection,
} from "./translation.ts";

// The Dutch as someone types or pastes it in the box: with any way of writing a label, and empty lines anywhere.

// Labels in Dutch lyrics that PCS lyrics don't use.
const otherLabels: Record<string, string> = {
  VERS: "VERSE",
  STROFE: "VERSE",
  PREREFREIN: "PRECHORUS",
};
export const repeatNote = /\s*[([]?\b(?:\d+\s*x|x\s*\d+)\b[)\]]?\s*$/i;

export type Label = { kind: string; number: string | null };
const withoutEnd = (text: string) => text.trim().replace(/[:.]$/, "").trim();
// "Refrein (2x)", "[Couplet 1]:", "VERSE 1" and "1." are labels.
export function labelOf(line: string): Label | null {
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

export const englishName = ({ kind, number }: Label) =>
  [englishOf(kind, defaults) ?? kind, number].filter(Boolean).join(" ");

// typed: the line as it is in the box; sung: without chords, like the lyrics. at: where it starts in the text.
type DutchLine = { typed: string; sung: string; at: number };
type DutchSection = { label: Label; at: number; lines: DutchLine[] };

const sungIn = (line: string) =>
  visible(lyricsOf([{ text: line, n: 0 }])[0]?.text ?? "");

function sectionsIn(text: string) {
  const above: DutchLine[] = [];
  const sections: DutchSection[] = [];
  let at = 0;
  for (const typed of text.split("\n")) {
    const label = labelOf(typed);
    const sung = sungIn(typed);
    if (label) {
      sections.push({ label, at, lines: [] });
    } else if (sung) {
      (sections.at(-1)?.lines ?? above).push({ typed, sung, at });
    }
    at += typed.length + 1;
  }
  return { above, sections };
}

// The text in the box, read once and set against the lyrics.
export type DutchText = {
  text: string;
  lyrics: TextSection[];
  // The lines above the first label.
  above: DutchLine[];
  sections: DutchSection[];
  // Each section of the lyrics with the Dutch under the same label, in any order.
  pairs: { section: TextSection; dutch: DutchSection | undefined }[];
  // The Dutch sections without one in the lyrics. twice: the lyrics have that label, but less often.
  left: { section: DutchSection; name: string; twice: boolean }[];
};

export function readDutch(lyrics: TextSection[], text: string): DutchText {
  const { above, sections } = sectionsIn(text);
  const keys = labelKeys(sections.map((s) => s.label));
  const wanted = labelKeys(lyrics.map((s) => labelOf(s.name)));
  const used = new Set<DutchSection>();
  const pairs = lyrics.map((section, i) => {
    const dutch = sections.find(
      (s, n) => keys[n] === wanted[i] && !used.has(s),
    );
    if (dutch) {
      used.add(dutch);
    }
    return { section, dutch };
  });
  const names = lyrics.map(sectionKey);
  const left = sections
    .filter((s) => !used.has(s))
    .map((section) => {
      const name = englishName(section.label);
      return { section, name, twice: names.includes(keyOf(name)) };
    });
  return { text, lyrics, above, sections, pairs, left };
}

const linesIn = (lyrics: TextSection[]) =>
  lyrics.flatMap((s) => s.blocks.flat()).length;

// Dutch without labels, or with a label the lyrics don't have, gets the labels and empty lines of the lyrics, by
// counting lines. null when its own labels are right, or when the number of lines differs: one missing line would
// shift everything after it. caret: the same place in the new text.
export function withLabelsByCount(
  { lyrics, above, sections, left }: DutchText,
  caret: number,
): { text: string; caret: number } | null {
  const unlabelled = above.length > 0 && !sections.length;
  const unknown = left.some((s) => !s.twice);
  const dutch = [...above, ...sections.flatMap((s) => s.lines)];
  if (!(unlabelled || unknown) || dutch.length !== linesIn(lyrics)) {
    return null;
  }
  const caretLine = dutch.findLast((l) => l.at <= caret) ?? dutch[0];
  const rest = [...dutch];
  let text = "";
  let newCaret = 0;
  for (const { name, blocks } of lyrics.filter((s) => s.blocks.length)) {
    text += `${text && "\n"}${name}\n`;
    blocks.forEach((block, i) => {
      text += i ? "\n" : "";
      for (const line of rest.splice(0, block.length)) {
        if (line === caretLine) {
          const column = Math.min(
            Math.max(caret - line.at, 0),
            line.typed.length,
          );
          newCaret = text.length + column;
        }
        text += `${line.typed}\n`;
      }
    });
  }
  return { text, caret: newCaret };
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
export function problemsOf(dutchText: DutchText): Problem[] {
  const { text, lyrics, above, sections, pairs, left } = dutchText;
  const difference = above.length - linesIn(lyrics);
  if (above.length && difference && !sections.length) {
    const kind = difference < 0 ? "shortInAll" : "tooManyInAll";
    return [{ kind, count: Math.abs(difference), at: text.length }];
  }
  const inSections = pairs.flatMap(({ section, dutch }): Problem[] => {
    const { name } = section;
    const wanted = section.blocks.flat().length;
    if (!dutch) {
      return wanted ? [{ kind: "missing", name, at: text.length }] : [];
    }
    const count = dutch.lines.length - wanted;
    const kind = count < 0 ? "short" : "tooMany";
    return count ? [{ kind, name, count: Math.abs(count), at: dutch.at }] : [];
  });
  return [
    ...above.slice(0, 1).map(({ at }): Problem => ({ kind: "above", at })),
    ...inSections,
    ...left.map(({ section, name, twice }): Problem => ({
      kind: twice ? "twice" : "notInLyrics",
      name,
      at: section.at,
    })),
  ];
}

// The Dutch lines in the blocks of the lyrics. Lines that are missing are marked as not translated, and lines too many
// get a block of their own, so nothing is lost and the checker still says it doesn't fit.
function blocksLike(
  lyrics: string[][],
  dutch: DutchSection | undefined,
): string[][] {
  const lines = dutch?.lines.map((l) => l.sung) ?? [];
  let used = 0;
  const blocks = lyrics.map((block) => {
    const from = lines.slice(used, (used += block.length));
    return block.map((_, i) => fileLine(from[i] ?? ""));
  });
  const extra = lines.slice(used).map(fileLine);
  return extra.length ? [...blocks, extra] : blocks;
}

// The file for the Dutch text in the box, with the labels, their order and the empty lines of the lyrics.
export const translationText = ({ above, pairs, left }: DutchText): string =>
  textOf([
    ...(above.length ? [{ name: "", blocks: [above.map((l) => l.sung)] }] : []),
    ...pairs.map(({ section, dutch }) => ({
      name: section.name,
      blocks: blocksLike(section.blocks, dutch),
    })),
    ...left.map(({ section, name }) => ({
      name,
      blocks: [section.lines.map((l) => fileLine(l.sung))],
    })),
  ]);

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
export const bilingualText = ({ pairs }: DutchText): string =>
  textOf(
    pairs.map(({ section, dutch }) => {
      const blocks = blocksLike(section.blocks, dutch);
      return {
        name: section.name,
        blocks: section.blocks.length
          ? section.blocks.flatMap((block, i) => [block, blocks[i]!])
          : [[NOT_TRANSLATED], [NOT_TRANSLATED]],
      };
    }),
  );
