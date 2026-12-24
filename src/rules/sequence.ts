import {
  englishOf,
  isHeaded,
  keyOf,
  lineMark,
  linesOf,
  sectionsOf,
  sheetMusicSections,
} from "./chart.ts";
import type { Settings } from "./settings.ts";
import { found, type Arrangement, type Check } from "./types.ts";

export function sequenceRules(a: Arrangement, settings: Settings): Check[] {
  const lines = linesOf(a.chordChart);
  // Only allowed headers have a counterpart in the PCS sequence editor; Dutch ones are flagged by the header rules.
  const headers = sectionsOf(lines, settings)
    .filter(isHeaded)
    .filter((s) => englishOf(s.header.key, settings));
  const labels = new Set(headers.map((s) => s.header.key));
  // Only a person can read the sheet music, so a missing one of these is a hint, not an error.
  const missing = sheetMusicSections.filter((s) => !labels.has(s));
  const hint = missing.length ? [found("ruleSheetMusicSections", missing)] : [];
  if (a.sequence.length === 0) {
    return hint;
  }
  const inLyrics = new Set(headers.map((s) => keyOf(s.header.text)));
  const inSequence = new Set(a.sequence.map(keyOf));
  const unused = headers.filter((s) => !inSequence.has(keyOf(s.header.text)));
  const details = [
    ...new Set(a.sequence.filter((item) => !inLyrics.has(keyOf(item)))),
    ...unused.map((s) => s.header.text),
  ];
  // Only headers have a place in the lyrics; a sequence item without a header has nothing to mark.
  const marks = unused.map((s) => lineMark(s.at, lines[s.at]!.text));
  return [...hint, found("ruleSequenceHeaders", details, marks)];
}
