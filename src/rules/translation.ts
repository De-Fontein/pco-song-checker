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

// A piece of the Dutch text, as it was pasted or saved. label: null for text without one.
export type Part = { label: string | null; lines: string[] };

// What the screen did to a line by itself: someone has to check it, and can undo it. at: where it was then.
export type Change = {
  kind: "split" | "joined" | "copied";
  at: number;
  before: string[];
  after: string[];
};

// One section on the translation screen. Its lines are one text, so line n is the Dutch of line n of the lyrics,
// whatever block that is in. Lines past the last one of the lyrics have no place and aren't saved.
export type SheetSection = {
  name: string;
  lyrics: string[][];
  lines: string[];
  changes: Change[];
  // The part its lines came from.
  part: Part | null;
};
export type Sheet = { sections: SheetSection[]; parts: Part[] };

// The parts no section uses, so nothing disappears unseen.
export const unusedParts = ({ sections, parts }: Sheet): Part[] =>
  parts.filter((p) => !sections.some((s) => s.part === p));

// How many lines of the lyrics have no Dutch, and how many Dutch lines have no place.
export function countsOf({ lyrics, lines }: SheetSection) {
  const english = lyrics.flat();
  return {
    missing: english.filter((_, i) => !lines[i]?.trim()).length,
    extra: lines.slice(english.length).filter((l) => l.trim()).length,
  };
}

const emptySection = ({ name, blocks }: TextSection): SheetSection => ({
  name,
  lyrics: blocks,
  lines: [],
  changes: [],
  part: null,
});

// The screen for a saved translation. When a section changed since it was translated, its Dutch goes back in order,
// per block while there are as many blocks. Nothing is split, joined or copied: it was right when it was saved.
export function sheetOf(lyrics: TextSection[], text: string | null): Sheet {
  const saved = text === null ? [] : dutchSections(text);
  const above = text === null ? [] : linesBeforeLabels(text);
  const parts: Part[] = above.length ? [{ label: null, lines: above }] : [];
  const partOf = new Map<TextSection, Part>();
  for (const s of saved) {
    const lines = s.blocks.flat().filter(Boolean);
    if (lines.length) {
      const part = { label: s.name, lines };
      partOf.set(s, part);
      parts.push(part);
    }
  }
  const sections = lyrics.map((s) => {
    const section = emptySection(s);
    const at = saved.findIndex((d) => sectionKey(d) === sectionKey(s));
    const dutch = at < 0 ? null : saved.splice(at, 1)[0]!;
    if (dutch && s.blocks.length) {
      section.lines = placed(s.blocks, dutch.blocks);
      section.part = partOf.get(dutch) ?? null;
    }
    return section;
  });
  return { sections, parts };
}

function placed(lyrics: string[][], dutch: string[][]): string[] {
  const sameBlocks = lyrics.length === dutch.length;
  const all = dutch.flat();
  let used = 0;
  const filled = lyrics.flatMap((block, i) => {
    const from = sameBlocks ? dutch[i]! : all.slice(used);
    used += block.length;
    return block.map((_, k) => from[k] ?? "");
  });
  const leftover = sameBlocks
    ? dutch.flatMap((block, i) => block.slice(lyrics[i]!.length))
    : all.slice(used);
  return [...filled, ...leftover.filter(Boolean)];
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

// The parts of pasted lyrics: per label, or per piece between empty lines when there are none. Chords and notes like
// (2x) are left out.
function piecesOf(text: string): Part[] {
  const lines = linesOf(withoutMark(text));
  const hasLabels = lines.some((l) => labelOf(l.text));
  const parts: Part[] = [{ label: null, lines: [] }];
  for (const line of lines) {
    if (labelOf(line.text)) {
      parts.push({ label: line.text.trim(), lines: [] });
    } else if (blank(line.text)) {
      if (!hasLabels) {
        parts.push({ label: null, lines: [] });
      }
    } else {
      const sung = visible(lyricsOf([line])[0]?.text ?? "").replace(
        repeatNote,
        "",
      );
      parts.at(-1)!.lines.push(...(sung ? [sung] : []));
    }
  }
  return parts.filter((p) => p.lines.length);
}

// Without a part that comes back, since the lyrics have each section once. A chorus and a bridge can have the same
// text, so the label counts too.
function withoutRepeats(parts: Part[]): Part[] {
  const keys = parts.map((p) =>
    JSON.stringify([labelOf(p.label ?? ""), p.lines]),
  );
  return parts.filter((_, i) => keys.indexOf(keys[i]!) === i);
}

export const partsOf = (text: string): Part[] => withoutRepeats(piecesOf(text));

// The screen for pasted lyrics: each part at the section with its label, or in order when there are no labels.
export function matchedSheet(lyrics: TextSection[], text: string): Sheet {
  const sections = lyrics.map(emptySection);
  const sung = sections.filter((s) => s.lyrics.length);
  let parts = partsOf(text);
  if (parts.some((p) => p.label)) {
    const keys = labelKeys(parts.map((p) => labelOf(p.label ?? "")));
    const wanted = labelKeys(sung.map((s) => labelOf(s.name)));
    sung.forEach((s, i) => {
      const at = keys.indexOf(wanted[i]!);
      usePart(s, wanted[i] ? (parts[at] ?? null) : null);
    });
  } else {
    if (parts.length !== sung.length) {
      parts = perSection(piecesOf(text), sung) ?? parts;
    }
    sung.forEach((s, i) => usePart(s, parts[i] ?? null));
  }
  copyRepeats(sections);
  return { sections, parts };
}

// Some lyrics have an empty line after every slide. When the lines add up, they are divided like the lyrics.
function perSection(parts: Part[], sections: SheetSection[]): Part[] | null {
  const lines = parts.flatMap((p) => p.lines);
  const sizes = sections.map((s) => s.lyrics.flat().length);
  const total = sizes.reduce((a, b) => a + b, 0);
  if (lines.length !== total) {
    return null;
  }
  return sizes.map((size) => ({ label: null, lines: lines.splice(0, size) }));
}

// Gives a section the lines of another part.
export function usePart(section: SheetSection, part: Part | null): void {
  section.part = part;
  Object.assign(
    section,
    part ? fit(section.lyrics.flat(), part.lines) : { lines: [], changes: [] },
  );
}

// What makes one way of fitting worse than another, next to how far the lengths are apart.
const CHANGE_COST = 0.3;
const GAP_COST = 1.2;
// How long Dutch is next to its English. Outside this, lines are missing or extra, which says nothing of the others.
const SHORTEST = 0.8;
const LONGEST = 1.4;

// The space where a line splits best: in proportion to the two lines of lyrics, and rather after a comma.
function splitOf(line: string, first: number, second: number) {
  const spaces = [...line.matchAll(/ /g)].map(({ index }) => {
    const off = Math.abs(index / line.length - first / (first + second));
    const comma = /[,;:.]/.test(line[index - 1] ?? "") ? 0.25 : 0;
    return { index, cost: off * 3 - comma };
  });
  return spaces.sort((a, b) => a.cost - b.cost)[0];
}

// Splits and joins Dutch lines until there are as many as in the lyrics, choosing where by comparing lengths: a
// translation is about as long as its original. As many lines as the lyrics already have are never touched.
export function fit(
  english: string[],
  dutch: string[],
): { lines: string[]; changes: Change[] } {
  const asIs = { lines: [...dutch], changes: [] };
  const [rows, columns] = [english.length, dutch.length];
  if (!rows || !columns || columns === rows || columns > rows * 3) {
    return asIs;
  }
  const lengths = dutch.join("").length / english.join("").length;
  const ratio = Math.min(Math.max(lengths, SHORTEST), LONGEST);
  const apart = (e: number, d: number) => Math.abs(Math.log(d / (e * ratio)));

  type Step = {
    cost: number;
    from: Step | null;
    lines: string[];
    before?: string[];
  };
  // best[i][j]: the cheapest way to give the first i lines of lyrics the first j Dutch lines.
  const best = Array.from({ length: rows + 1 }, () =>
    Array<Step | undefined>(columns + 1).fill(undefined),
  );
  const offer = (i: number, j: number, step: Step) => {
    if (step.cost < (best[i]![j]?.cost ?? Infinity)) {
      best[i]![j] = step;
    }
  };
  best[0]![0] = { cost: 0, from: null, lines: [] };
  for (let i = 0; i < rows; i++) {
    for (let j = 0; j <= columns; j++) {
      const from = best[i]![j];
      if (!from) {
        continue;
      }
      const length = english[i]!.length;
      const line = dutch[j];
      // Where a line fits equally well in two places, it goes in the first, so the gap comes later.
      const gap = GAP_COST + (rows - i) / 1000;
      offer(i + 1, j, { cost: from.cost + gap, from, lines: [""] });
      if (line === undefined) {
        continue;
      }
      offer(i + 1, j + 1, {
        cost: from.cost + apart(length, line.length),
        from,
        lines: [line],
      });
      for (const count of [2, 3]) {
        const before = dutch.slice(j, j + count);
        if (before.length === count) {
          const joined = before.join(" ");
          // A line that starts with a small letter often belongs to the one before.
          const goesOn = /^\p{Ll}/u.test(before[1]!) ? 0.15 : 0;
          offer(i + 1, j + count, {
            cost:
              from.cost +
              apart(length, joined.length) +
              CHANGE_COST * (count - 1) -
              goesOn,
            from,
            lines: [joined],
            before,
          });
        }
      }
      const next = english[i + 1]?.length;
      const split = next && splitOf(line, length, next);
      if (split) {
        offer(i + 2, j + 1, {
          cost:
            from.cost +
            apart(length + next, line.length) +
            CHANGE_COST +
            Math.max(0, split.cost),
          from,
          lines: [line.slice(0, split.index), line.slice(split.index + 1)],
          before: [line],
        });
      }
    }
  }
  const steps: Step[] = [];
  for (let s = best[rows]![columns]; s?.from; s = s.from) {
    steps.unshift(s);
  }
  if (!steps.length) {
    return asIs;
  }
  const lines: string[] = [];
  const changes: Change[] = [];
  for (const { lines: after, before } of steps) {
    if (before) {
      const kind = after.length > 1 ? "split" : "joined";
      changes.push({ kind, at: lines.length, before, after });
    }
    lines.push(...after);
  }
  return { lines, changes };
}

// The changes by the line they are at.
export const changesAt = ({
  lines,
  changes,
}: SheetSection): Map<number, Change> =>
  new Map(
    changes
      .filter((c) => c.after.every((l, k) => lines[c.at + k] === l))
      .map((c) => [c.at, c]),
  );

// Gives a section the lines as someone edited them. The changes above and below the edit move along; one that was
// edited itself isn't the screen's any more.
export function editLines(section: SheetSection, lines: string[]): void {
  const old = section.lines;
  const most = Math.min(old.length, lines.length);
  let above = 0;
  while (above < most && old[above] === lines[above]) {
    above++;
  }
  let below = 0;
  while (below < most - above && old.at(-1 - below) === lines.at(-1 - below)) {
    below++;
  }
  const moved = lines.length - old.length;
  section.changes = section.changes.flatMap((c) => {
    if (c.at + c.after.length <= above) {
      return [c];
    }
    return c.at >= old.length - below ? [{ ...c, at: c.at + moved }] : [];
  });
  section.lines = lines;
}

export function undoChange(section: SheetSection, change: Change): void {
  if (changesAt(section).get(change.at) !== change) {
    return;
  }
  const { at, before, after } = change;
  section.changes = section.changes.filter((c) => c !== change);
  editLines(section, section.lines.toSpliced(at, after.length, ...before));
}

// Copies the Dutch of these lines to the same lines of lyrics elsewhere that have none or have an earlier copy, or
// without them, of every line to those that have none. The official translation can differ in a repeated line, so
// what someone typed always stays. Returns the sections it changed.
export function copyRepeats(
  sections: SheetSection[],
  from?: SheetSection,
  at: number[] = [],
): SheetSection[] {
  const dutchOf = new Map<string, string>();
  for (const s of from ? [from] : sections) {
    const changes = changesAt(s);
    s.lyrics.flat().forEach((line, i) => {
      const key = letters(line);
      const dutch = s.lines[i]?.trim() ?? "";
      const chosen = from ? at.includes(i) : dutch;
      const isCopy = changes.get(i)?.kind === "copied";
      if (key && chosen && !isCopy && !dutchOf.has(key)) {
        dutchOf.set(key, dutch);
      }
    });
  }
  return sections.filter((s) => {
    const changes = changesAt(s);
    let changed = false;
    s.lyrics.flat().forEach((line, i) => {
      const dutch = dutchOf.get(letters(line));
      const now = s.lines[i]?.trim() ?? "";
      const copy = changes.get(i);
      const follows = from !== undefined && copy?.kind === "copied";
      if (dutch === undefined || dutch === now || (now && !follows)) {
        return;
      }
      const lines = [...s.lines];
      while (lines.length <= i) {
        lines.push("");
      }
      lines[i] = dutch;
      s.lines = lines;
      s.changes = s.changes.filter((c) => c !== copy);
      if (dutch) {
        s.changes.push({ kind: "copied", at: i, before: [""], after: [dutch] });
      }
      changed = true;
    });
    return changed;
  });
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

// The Dutch lines in the blocks of the lyrics.
function blocksLike({ lyrics, lines }: SheetSection): string[][] {
  let used = 0;
  return lyrics.map((block) => {
    const from = lines.slice(used, (used += block.length));
    return block.map((_, i) => fileLine(from[i] ?? ""));
  });
}

// The file as the screen saves it.
export const translationText = (sections: SheetSection[]): string =>
  textOf(sections.map((s) => ({ name: s.name, blocks: blocksLike(s) })));

// Everything on the screen, to take along when it can't be saved: also what has no place.
export const allText = (sheet: Sheet): string =>
  textOf([
    ...sheet.sections.map((s) => {
      const extra = s.lines
        .slice(s.lyrics.flat().length)
        .filter((l) => l.trim());
      return {
        name: s.name,
        blocks: [...blocksLike(s), ...(extra.length ? [extra] : [])],
      };
    }),
    ...unusedParts(sheet).map((p) => ({
      name: p.label ?? "",
      blocks: [p.lines],
    })),
  ]);

// The lyrics with each Dutch block under its English one, to import in ProPresenter when the slides can't be used.
// ProPresenter drops an empty slide unless it holds an invisible character.
export const bilingualText = (sections: SheetSection[]): string =>
  textOf(
    sections.map((s) => {
      const dutch = blocksLike(s);
      return {
        name: s.name,
        blocks: s.lyrics.length
          ? s.lyrics.flatMap((block, i) => [block, dutch[i]!])
          : [[NOT_TRANSLATED], [NOT_TRANSLATED]],
      };
    }),
  );

// The lyrics of pasted text: without empty lines and labels, since every line is one line of lyrics.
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

// Many arrangements are named after the artist, whom some titles name too.
export const songName = (title: string, arrangement: string): string =>
  title.toLowerCase().includes(arrangement.trim().toLowerCase())
    ? title
    : `${title} (${arrangement})`;
