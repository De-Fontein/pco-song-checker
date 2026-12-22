import {
  blank,
  dutchHeaders,
  englishOf,
  isHeaded,
  keyOf,
  lineMark,
  linesOf,
  marksOf,
  sectionsOf,
  sheetMusicSections,
  type Line,
} from "./chart.ts";
import type { Settings } from "./settings.ts";
import {
  flag,
  found,
  type Arrangement,
  type Finding,
  type Mark,
} from "./types.ts";

// "(To Chorus)", "(Naar Outro)", "(Repeat)". A section name must follow "to" or "naar", so sung words in
// parentheses are never touched.
const direction =
  /\(\s*(?:(?:(?:go |back )?to|(?:terug )?naar|repeat|herhaal) ([a-z-]+)|repeat|herhaal|herhaling)(?: \d+)?\s*\)/gi;
function directionsIn(lines: Line[], settings: Settings): Mark[] {
  const isSection = (label: string) =>
    !!englishOf(keyOf(label), settings) || keyOf(label) in dutchHeaders;
  return lines.flatMap((l) =>
    [...l.text.matchAll(direction)]
      .filter(([, label]) => label === undefined || isSection(label))
      .map((m) => ({ line: l.n, start: m.index, end: m.index + m[0].length })),
  );
}

const chord = /^[A-G][#b]?(?:maj|min|m|dim|aug|sus|add)?\d*(?:\/[A-G][#b]?)?$/;
// Bar marks "[|]" and time signatures "(4/4)" sit between the chords, as SongSelect writes them.
const tokens = (line: string) =>
  line
    .replace(/\[\|\]|\(\d+\/\d+\)/g, " ")
    .trim()
    .split(/\s+/);
const isChordLine = (line: string) =>
  tokens(line)[0] !== "" &&
  tokens(line).every((t) => chord.test(t.replace(/^\[(.*)\]$/, "$1")));
const isBracketed = (line: string) =>
  tokens(line).every((t) => /^\[.*\]$/.test(t));

const repeatMarker =
  /\(\s*[x×]\s*\d+\s*\)|\(\s*\d+\s*[x×]\s*\)|(?<!\p{L})\d+\s*[x×](?!\p{L})|(?<!\p{L})[x×]\s*\d+(?!\p{L})/giu;

export function chordRules(a: Arrangement, settings: Settings): Finding[] {
  const all = linesOf(a.chordChart);
  const lines = all.map((l) => l.text);
  const directionMarks = directionsIn(all, settings);
  // ProPresenter would show these on the slide, so every song is checked for them.
  const everySong = [
    found(
      "ruleRepeatMarkers",
      "error",
      [...new Set(lines.flatMap((l) => l.match(repeatMarker) ?? []))],
      marksOf(all, repeatMarker),
    ),
    found(
      "ruleDirections",
      "error",
      [
        ...new Set(
          directionMarks.map((m) => lines[m.line]!.slice(m.start, m.end)),
        ),
      ],
      directionMarks,
    ),
  ];
  if (!lines.some(isChordLine) && !/\[[A-G][^\]]*\]/.test(a.chordChart)) {
    return everySong;
  }

  const sections = sectionsOf(all, settings);
  const badSections = sections.filter(isHeaded).filter((s) => {
    if (!sheetMusicSections.includes(s.header.key)) {
      return false;
    }
    const filled = s.lines.map((l) => l.text).filter((l) => !blank(l));
    return !filled.some(isChordLine) || !filled.every(isChordLine);
  });

  const unbracketed = all.filter(
    (l) => isChordLine(l.text) && !isBracketed(l.text),
  );
  const canon = marksOf(all, /\(\d+\)\s*-/g);
  return [
    found(
      "ruleChordBrackets",
      "warning",
      unbracketed.map((l) => l.text.trim()),
      unbracketed.map((l) => lineMark(l.n, l.text)),
    ),
    found(
      "ruleChordSections",
      "warning",
      badSections.map((s) => s.header.text),
      badSections.map((s) => lineMark(s.at, lines[s.at]!)),
    ),
    ...everySong,
    flag("ruleCanonDash", canon),
  ];
}
