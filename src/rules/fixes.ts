import { divineNames } from "./capitals.ts";
import {
  blank,
  chords,
  dutchHeaders,
  englishOf,
  isHeaded,
  linesOf,
  sectionsOf,
} from "./chart.ts";
import type { Settings } from "./settings.ts";
import type { RuleId } from "./severity.ts";
import type { Finding, Mark } from "./types.ts";

// The chord chart after a fix. Mark-based fixes use the marks of a finding made from this same text.
export type Fix = (
  chart: string,
  finding: Finding,
  settings: Settings,
) => string;

// Changes the text of one mark and returns the whole line, or null to drop the line.
type Edit = (line: string, start: number, end: number) => string | null;

const replace =
  (to: (text: string) => string) =>
  (line: string, start: number, end: number) =>
    line.slice(0, start) + to(line.slice(start, end)) + line.slice(end);
// Removes the mark with the space before it, and with what an emoji leaves behind (variation selector, joiner, skin tone).
const cut = (line: string, start: number, end: number) => {
  const before = line.slice(0, start).trimEnd();
  const after = line
    .slice(end)
    // Each leftover is its own character to strip, so a class of single code points is what's meant here.
    // oxlint-disable-next-line no-misleading-character-class
    .replace(/^[\u{FE0F}\u{200D}\u{1F3FB}-\u{1F3FF}]+/u, "");
  return before ? before + after : after.trimStart();
};

function editMarks(chart: string, marks: Mark[], edit: Edit): string {
  const lines = linesOf(chart).map((l) => l.text);
  const edited = lines.map((line, n) => {
    const text = marks
      .filter((m) => m.line === n)
      .sort((a, b) => b.start - a.start)
      .reduce<string | null>(
        (t, m) => (t === null ? t : edit(t, m.start, m.end)),
        line,
      );
    // A line emptied by a fix goes, or it would become a blank line, or an empty slide under a header.
    return text !== null && blank(text) && !blank(line) ? null : text;
  });
  // A dropped line between two blank lines would leave two in a row, so the second goes too.
  const out: string[] = [];
  let skipBlank = false;
  for (const line of edited) {
    if (line === null) {
      skipBlank = !out.length || blank(out.at(-1)!);
    } else if (skipBlank && blank(line)) {
      skipBlank = false;
    } else {
      skipBlank = false;
      out.push(line);
    }
  }
  return out.join("\n");
}

const byMarks =
  (edit: Edit): Fix =>
  (chart, finding) =>
    editMarks(chart, finding.marks ?? [], edit);

const plain: Record<string, string> = {
  "‘": "'",
  "’": "'",
  "“": '"',
  "”": '"',
  "\t": " ",
  "\xa0": " ",
};
const chordToken = new RegExp(`${chords.source}|\\p{L}+`, "gu");

// Only fixes that are safe without a person: the rest stay findings.
export const fixes: Partial<Record<RuleId, Fix>> = {
  ruleTrailingSpaces: byMarks(replace(() => "")),
  ruleEmptyLines: byMarks(() => null),
  ruleHeaderBlankLine: byMarks(() => null),
  ruleSpecialCharacters: byMarks((line, start, end) =>
    plain[line.slice(start, end)]
      ? replace((c) => plain[c]!)(line, start, end)
      : cut(line, start, end),
  ),
  ruleRepeatMarkers: byMarks(cut),
  ruleDirections: byMarks(cut),
  // Words are set one by one, so a chord inside "Heilige [G]Geest" stays.
  ruleDivineNames: byMarks(
    replace((text) => {
      const said = text
        .replace(chords, " ")
        .trim()
        .replace(/\s+/g, " ")
        .toLowerCase();
      const words =
        divineNames.find((n) => n.toLowerCase() === said)?.split(" ") ?? [];
      let k = 0;
      return text.replace(chordToken, (w) =>
        w.startsWith("[") ? w : (words[k++] ?? w),
      );
    }),
  ),
  ruleChordBrackets: byMarks(
    replace((text) =>
      text.replace(/\S+/g, (t) =>
        /^\[.*\]$|^\(\d+\/\d+\)$/.test(t) ? t : `[${t}]`,
      ),
    ),
  ),
  ruleCanonDash: byMarks(replace((text) => text.replace(/\)\s*-$/, ") ."))),
  ruleHeaderLabels: fixHeaders,
  ruleHeaderRepeated: fixHeaders,
  ruleHeaderSingleNumber: fixHeaders,
};

// In this order: translate Dutch, uppercase, number repeated headers, drop the number of a header used once.
// Numbers already set stay when every header of that label has one. Only header lines change, so empty slides stay.
export function fixHeaders(
  chart: string,
  _finding: Finding,
  settings: Settings,
): string {
  const lines = linesOf(chart).map((l) => l.text);
  const english = (key: string) =>
    englishOf(key, settings) ?? dutchHeaders[key] ?? key;
  const groups = Map.groupBy(
    sectionsOf(linesOf(chart), settings).filter(isHeaded),
    (s) => english(s.header.key),
  );
  for (const [label, group] of groups) {
    const numbers = group.map((s) => s.header.number);
    const numbered =
      numbers.every(Boolean) && new Set(numbers).size === numbers.length;
    group.forEach((s, i) => {
      lines[s.at] =
        group.length === 1
          ? label
          : `${label} ${numbered ? numbers[i] : i + 1}`;
    });
  }
  return lines.join("\n");
}
