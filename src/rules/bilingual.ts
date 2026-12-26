import { blank, isHeaded, linesOf, sectionsOf } from "./chart.ts";
import type { Settings } from "./settings.ts";
import { taalOf } from "./song.ts";
import {
  compare,
  dutchSections,
  lyricsSections,
  untranslatedLines,
} from "./translation.ts";
import {
  check,
  found,
  type Arrangement,
  type Check,
  type Song,
} from "./types.ts";

const unique = (names: string[]) => [...new Set(names)];

function contentFindings(
  text: string,
  chart: string,
  settings: Settings,
): Check[] {
  const lyrics = lyricsSections(chart);
  const { sameLabels, onlyInOne, notFitting, unfinished } = compare(
    lyrics,
    text,
  );
  // A line of only spaces or tabs looks empty to a person, but not to every program that opens the file.
  const withSpaces = sectionsOf(linesOf(text), settings)
    .filter(isHeaded)
    .filter((s) => s.lines.some((l) => l.text !== "" && blank(l.text)))
    .map((s) => s.header.text);
  return [
    // The same labels in another order, or text above them: nothing to name, the sentence says it.
    onlyInOne.length
      ? found("ruleBilingualHeaders", unique(onlyInOne))
      : check("ruleBilingualHeaders", sameLabels),
    found("ruleBilingualPairs", unique(notFitting)),
    found("ruleBilingualUnfinished", unique(unfinished)),
    found(
      "ruleBilingualUntranslated",
      untranslatedLines(lyrics, dutchSections(text)),
    ),
    found("ruleBilingualBlankLines", unique(withSpaces)),
  ];
}

export function bilingualRules(
  a: Arrangement,
  song: Song,
  settings: Settings,
): Check[] {
  if (taalOf(song) !== "en") {
    return [];
  }
  const file = check("ruleBilingualFile", a.translation !== null);
  if (!a.translation) {
    return [file];
  }
  const { text } = a.translation;
  return text === null
    ? [file, check("ruleBilingualUnread", false)]
    : [file, ...contentFindings(text, a.chordChart, settings)];
}
