import { blank, isHeaded, linesOf, sectionsOf } from "./chart.ts";
import type { Settings } from "./settings.ts";
import type { RuleId } from "./severity.ts";
import { taalOf } from "./song.ts";
import {
  dutchSections,
  fits,
  hasTextBeforeLabels,
  isFinished,
  lyricsSections,
  sectionKey,
  untranslatedLines,
  type TextSection,
} from "./translation.ts";
import {
  check,
  found,
  type Arrangement,
  type Check,
  type Song,
} from "./types.ts";

const unique = (names: string[]) => [...new Set(names)];
const sectionsFinding = (rule: RuleId, failing: TextSection[]) =>
  found(rule, unique(failing.map((s) => s.name)));

function headerFinding(
  text: string,
  dutch: TextSection[],
  lyrics: TextSection[],
): Check {
  const dutchKeys = dutch.map(sectionKey);
  const lyricsKeys = lyrics.map(sectionKey);
  const missing = lyrics.filter((s) => !dutchKeys.includes(sectionKey(s)));
  const extra = dutch.filter((s) => !lyricsKeys.includes(sectionKey(s)));
  const differing = [...missing, ...extra];
  if (differing.length) {
    return sectionsFinding("ruleBilingualHeaders", differing);
  }
  // The same labels in another order, or text above them: nothing to name, the sentence says it.
  const same = dutchKeys.join("\n") === lyricsKeys.join("\n");
  return check("ruleBilingualHeaders", same && !hasTextBeforeLabels(text));
}

function contentFindings(
  text: string,
  chart: string,
  settings: Settings,
): Check[] {
  const dutch = dutchSections(text);
  const lyrics = lyricsSections(chart);
  const lyricsByKey = new Map(lyrics.map((s) => [sectionKey(s), s]));
  const failing = (
    passes: (lyrics: TextSection, dutch: TextSection) => boolean,
  ) =>
    dutch.filter((d) => {
      const s = lyricsByKey.get(sectionKey(d));
      return s !== undefined && !passes(s, d);
    });
  // A line of only spaces or tabs looks empty to a person, but not to every program that opens the file.
  const withSpaces = sectionsOf(linesOf(text), settings)
    .filter(isHeaded)
    .filter((s) => s.lines.some((l) => l.text !== "" && blank(l.text)))
    .map((s) => s.header.text);
  return [
    headerFinding(text, dutch, lyrics),
    sectionsFinding("ruleBilingualPairs", failing(fits)),
    sectionsFinding("ruleBilingualUnfinished", failing(isFinished)),
    found("ruleBilingualUntranslated", untranslatedLines(lyrics, dutch)),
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
