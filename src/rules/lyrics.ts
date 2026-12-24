import {
  blank,
  blocksOf,
  chords,
  isHeaded,
  lineMark,
  linesOf,
  lyricsOf,
  marksOf,
  sectionsOf,
  type HeadedSection,
  type Line,
  type Section,
} from "./chart.ts";
import type { Settings } from "./settings.ts";
import { taalOf } from "./song.ts";
import {
  check,
  flag,
  found,
  type Arrangement,
  type Check,
  type Song,
} from "./types.ts";

// Counts code points, so "é" counts once; an emoji may count twice, but lyrics have none.
// oxlint-disable-next-line typescript/no-misused-spread
const length = (line: string) => [...line.trimEnd()].length;

// "hal - le - lu": words with a loose dash between them. Both sides need a letter, so the canon mark "(1) -" is left
// to ruleCanonDash. A chord takes no room: "ever[C]-[G]living" is one word. A dash right
// after a chord belongs to the chords.
const chord = chords.source;
const inWord = String.raw`(?:${chord}|[^\s\[])*`;
const word = String.raw`${inWord}\p{L}${inWord}`;
const gap = String.raw`(?:${chord}|\s)*`;
const looseDash = new RegExp(
  String.raw`(?<!\S)${word}(?:\s${gap}(?<!\]\s*)-${gap}\s${word})+`,
  "gu",
);

export function lyricsRules(
  a: Arrangement,
  song: Song,
  settings: Settings,
): Check[] {
  if (blank(a.chordChart)) {
    return [check("ruleLyricsNotEmpty", false)];
  }
  const lines = linesOf(a.chordChart);
  const sections = sectionsOf(lines, settings);
  const headed = sections.filter(isHeaded);
  const headerMarks = (picked: Section[]) =>
    picked.map((s) => lineMark(s.at, lines[s.at]!.text));
  const groups = [...Map.groupBy(headed, (s) => s.header.key).values()];

  const seen = new Map<string, HeadedSection>();
  const duplicates: [HeadedSection, HeadedSection][] = [];
  for (const s of headed) {
    const text = s.lines
      .filter((l) => !blank(l.text))
      .map((l) => l.text.trim())
      .join("\n");
    if (!text) {
      continue;
    }
    const first = seen.get(text);
    if (first === undefined) {
      seen.set(text, s);
    } else if (first.header.text !== s.header.text) {
      duplicates.push([first, s]);
    }
  }

  const taal = taalOf(song);
  const max =
    taal === "en" || taal === "mixed"
      ? settings.maxLinesOther
      : settings.maxLinesDutch;
  const blocks = sections.flatMap((s) =>
    blocksOf(lyricsOf(s.lines)).map((block) => ({ header: s.header, block })),
  );
  const tooMany = blocks.filter((b) => b.block.length > max);
  const longLinesIn = (some: typeof blocks) =>
    some
      .flatMap((b) => b.block)
      .filter((l) => length(l.text) > settings.maxLineLength);
  const longLines = longLinesIn(blocks.filter((b) => b.block.length < max));
  const longInFull = longLinesIn(blocks.filter((b) => b.block.length >= max));

  const badLabels = headed.filter(
    (s) => !settings.headers.includes(s.header.label),
  );
  const repeated = groups.filter(
    (g) =>
      g.length > 1 &&
      (g.some((s) => !s.header.number) ||
        new Set(g.map((s) => s.header.number)).size < g.length),
  );
  const singleNumber = groups
    .filter((g) => g.length === 1 && g[0]!.header.number)
    .map((g) => g[0]!);
  // A blank line between a header and its lyrics only makes the lyrics longer. With nothing sung below, it is an intentional empty slide.
  const gapped = headed.filter(
    (s) =>
      s.lines[0] &&
      blank(s.lines[0].text) &&
      lyricsOf(s.lines).some((l) => !blank(l.text)),
  );
  const gaps = gapped.flatMap((s) =>
    s.lines.slice(
      0,
      s.lines.findIndex((l) => !blank(l.text)),
    ),
  );
  const raw = (l: Line) => lineMark(l.n, lines[l.n]!.text);

  return [
    check("ruleLyricsNotEmpty", true),
    check("ruleHeadersPresent", headed.length > 0),
    found(
      "ruleHeaderLabels",
      badLabels.map((s) => s.header.text),
      headerMarks(badLabels),
    ),
    found(
      "ruleHeaderRepeated",
      repeated.map((g) => g[0]!.header.label),
      headerMarks(repeated.flat()),
    ),
    found(
      "ruleHeaderSingleNumber",
      singleNumber.map((s) => s.header.text),
      headerMarks(singleNumber),
    ),
    found(
      "ruleHeaderBlankLine",
      gapped.map((s) => s.header.text),
      gaps.map((l) => ({ line: l.n, start: 0, end: l.text.length })),
    ),
    found(
      "ruleDuplicateSections",
      duplicates.map(([x, y]) => `${x.header.text} = ${y.header.text}`),
      headerMarks(duplicates.flat()),
    ),
    found(
      "ruleBlockLines",
      tooMany.map(
        (b) => (b.header ? `${b.header.text}: ` : "") + b.block[0]!.text.trim(),
      ),
      tooMany.flatMap((b) => b.block.map(raw)),
    ),
    found(
      "ruleLineLength",
      longLines.map((l) => l.text.trimEnd()),
      longLines.map(raw),
    ),
    // A long line in a full block wraps in ProPresenter and pushes the last line off the slide.
    found(
      "ruleLineLengthFull",
      longInFull.map((l) => l.text.trimEnd()),
      longInFull.map(raw),
    ),
    flag("ruleTrailingSpaces", marksOf(lines, /[ \t\xa0]+$/g)),
    flag(
      "ruleEmptyLines",
      lines
        .filter((l, i) => i > 0 && blank(l.text) && blank(lines[i - 1]!.text))
        .map((l) => ({ line: l.n, start: 0, end: l.text.length })),
    ),
    flag(
      "ruleSpecialCharacters",
      marksOf(lines, /[‘’“”\t\xa0]|\p{Extended_Pictographic}/gu),
    ),
    found(
      "ruleLooseDash",
      lines.flatMap((l) =>
        (l.text.match(looseDash) ?? []).map((m) =>
          m.replace(chords, "").replace(/\s+/g, " "),
        ),
      ),
      marksOf(lines, looseDash),
    ),
  ];
}
