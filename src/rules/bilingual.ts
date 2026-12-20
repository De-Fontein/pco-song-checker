import {
  blank,
  blocksOf,
  isHeaded,
  keyOf,
  linesOf,
  lyricsOf,
  sectionsOf,
  type HeadedSection,
  type Line,
} from "./chart.ts";
import type { Settings } from "./settings.ts";
import { taalOf } from "./song.ts";
import type { Arrangement, Finding, Song } from "./types.ts";

// The text file with English and Dutch lyrics that is pasted into ProPresenter for bilingual slides.
export const bilingualName = "EN-NL.txt";

// Older uploads are named "<title> (ENG-NL).txt" or "NED-ENG". Capitals only, so the Dutch word "en" doesn't count.
export function bilingualFileOf(filenames: string[]): string | undefined {
  return (
    filenames.find((f) => f === bilingualName) ??
    filenames.find(
      (f) => /\.txt$/i.test(f) && /\bENG?\b/.test(f) && /\b(NL|NED)\b/.test(f),
    )
  );
}

const straightQuotes: Record<string, string> = {
  "\u2018": "'",
  "\u2019": "'",
  "\u201C": '"',
  "\u201D": '"',
};
const comparable = (text: string) =>
  text
    .replace(/[\u2018\u2019\u201C\u201D]/g, (q) => straightQuotes[q]!)
    .replace(/\s+/g, " ")
    .trim();
// ProPresenter drops an empty line, so an empty slide holds an invisible character such as U+200E or U+3164.
const emptySlide = (l: Line) => /^[\s\u200B-\u200F\u2060\u3164]*$/.test(l.text);
// A line of only spaces or tabs looks blank to a person, but ProPresenter keeps it, so two slides become one.
const spacesOnly = (l: Line) => l.text !== "" && blank(l.text);

const headedSections = (text: string, settings: Settings) =>
  sectionsOf(linesOf(text), settings).filter(isHeaded);
const nameOf = (s: HeadedSection) => s.header.text;
const idOf = (s: HeadedSection) => keyOf(s.header.text);
const unique = (names: string[]) => [...new Set(names)];

// In the file every English block is followed by its Dutch block.
function pairsMatch(s: HeadedSection): boolean {
  const blocks = blocksOf(s.lines);
  return (
    blocks.length % 2 === 0 &&
    blocks.every((b, i) => i % 2 === 1 || b.length === blocks[i + 1]!.length)
  );
}

const englishOfFile = (s: HeadedSection) =>
  blocksOf(s.lines)
    .filter((_, i) => i % 2 === 0)
    .flat()
    .filter((l) => !emptySlide(l))
    .map((l) => comparable(l.text));

const englishOfChart = (s: HeadedSection) =>
  lyricsOf(s.lines)
    .filter((l) => !blank(l.text))
    .map((l) => comparable(l.text));

function headerFinding(file: HeadedSection[], chart: HeadedSection[]): Finding {
  const fileIds = file.map(idOf);
  const chartIds = chart.map(idOf);
  if (fileIds.join("\n") === chartIds.join("\n")) {
    return { rule: "ruleBilingualHeaders", status: "pass" };
  }
  const missing = chart.filter((s) => !fileIds.includes(idOf(s)));
  const extra = file.filter((s) => !chartIds.includes(idOf(s)));
  const details = unique([...missing, ...extra].map(nameOf));
  // The same headers in another order: nothing to name, the sentence says it.
  return details.length
    ? { rule: "ruleBilingualHeaders", status: "error", details }
    : { rule: "ruleBilingualHeaders", status: "error" };
}

const sectionsFinding = (rule: string, failing: HeadedSection[]): Finding =>
  failing.length
    ? { rule, status: "error", details: unique(failing.map(nameOf)) }
    : { rule, status: "pass" };

function contentFindings(
  text: string,
  chartText: string,
  settings: Settings,
): Finding[] {
  const file = headedSections(text.replace(/^\uFEFF/, ""), settings);
  const chart = headedSections(chartText, settings);
  const chartById = new Map(chart.map((s) => [idOf(s), s]));
  const differs = (s: HeadedSection) => {
    const lyrics = chartById.get(idOf(s));
    return (
      lyrics !== undefined &&
      englishOfFile(s).join("\n") !== englishOfChart(lyrics).join("\n")
    );
  };
  return [
    sectionsFinding(
      "ruleBilingualPairs",
      file.filter((s) => !pairsMatch(s)),
    ),
    sectionsFinding("ruleBilingualEnglish", file.filter(differs)),
    headerFinding(file, chart),
    sectionsFinding(
      "ruleBilingualBlankLines",
      file.filter((s) => s.lines.some(spacesOnly)),
    ),
  ];
}

export function bilingualRules(
  a: Arrangement,
  song: Song,
  settings: Settings,
): Finding[] {
  if (taalOf(song) !== "en") {
    return [];
  }
  if (!a.bilingual) {
    return [{ rule: "ruleBilingualFile", status: "error" }];
  }
  const { filename, text } = a.bilingual;
  const name: Finding =
    filename === bilingualName
      ? { rule: "ruleBilingualName", status: "pass" }
      : { rule: "ruleBilingualName", status: "warning", details: [filename] };
  const found: Finding[] = [
    { rule: "ruleBilingualFile", status: "pass" },
    name,
  ];
  if (text === null) {
    return [...found, { rule: "ruleBilingualUnread", status: "info" }];
  }
  return [...found, ...contentFindings(text, a.chordChart, settings)];
}
