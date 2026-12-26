import { blank } from "./chart.ts";
import { englishName, labelOf, repeatNote } from "./dutch-text.ts";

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

const withEnglishLabel = (line: string) => {
  const label = labelOf(line);
  return label ? englishName(label) : line;
};

// Pasted Dutch lyrics as the box takes them: only lyrics, with the labels as PCS writes them, so "Refrein (2x)" becomes
// CHORUS.
export const pastedDutch = (text: string): string =>
  withoutSongSelect(text.split(/\r\n?|\n/))
    .map((line) => withEnglishLabel(line.replace(repeatNote, "")))
    .join("\n");
