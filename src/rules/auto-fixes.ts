import { bilingualRules } from "./bilingual.ts";
import { changeFor, headersIn, type Change } from "./changes.ts";
import { keyOf, linesOf } from "./chart.ts";
import { defaults, type Settings } from "./settings.ts";
import type { RuleId } from "./severity.ts";
import type { Arrangement, Song } from "./types.ts";

// The fixes that need nobody to look at them. The others stay a click: a repeat marker or a direction holds
// information, and the arrangement name, Controle and the slides are a person's decision.
const lyricsRules: RuleId[] = [
  // In this order: a replaced character can leave a space at the end, and a stripped line can be an empty one.
  "ruleSpecialCharacters",
  "ruleTrailingSpaces",
  "ruleEmptyLines",
  "ruleCanonDash",
  "ruleDivineNames",
  "ruleHeaderLabels",
  "ruleHeaderRepeated",
  "ruleHeaderSingleNumber",
];

// Whether every sequence item still points at the section it pointed at before.
function keepsSequence(
  before: Arrangement,
  after: Arrangement,
  settings: Settings,
): boolean {
  const oldHeaders = headersIn(before.chordChart, settings);
  const newHeaders = headersIn(after.chordChart, settings);
  if (oldHeaders.length !== newHeaders.length) {
    return false;
  }
  return before.sequence.every((item, i) => {
    const targets = new Set(
      newHeaders
        .filter((_, n) => keyOf(oldHeaders[n]!.text) === keyOf(item))
        .map((h) => keyOf(h.text)),
    );
    const wasLoose = targets.size === 0;
    return (
      wasLoose || (targets.size === 1 && targets.has(keyOf(after.sequence[i]!)))
    );
  });
}

const labelsOf = (a: Arrangement, settings: Settings) =>
  headersIn(a.chordChart, settings)
    .map((h) => h.text)
    .join("\n");

// Whether the translation (NL.txt) fits the lyrics as well as before. An unread one may have the old labels.
function keepsTranslation(
  song: Song,
  before: Arrangement,
  after: Arrangement,
  settings: Settings,
): boolean {
  const failing = (a: Arrangement) =>
    bilingualRules(a, song, settings)
      .filter((c) => !c.passed)
      .map((c) => c.rule);
  const alreadyFailing = failing(before);
  if (alreadyFailing.includes("ruleBilingualUnread")) {
    return labelsOf(before, settings) === labelsOf(after, settings);
  }
  return failing(after).every((rule) => alreadyFailing.includes(rule));
}

const sameLyrics = (a: string, b: string) =>
  linesOf(a)
    .map((l) => l.text)
    .join("\n") ===
  linesOf(b)
    .map((l) => l.text)
    .join("\n");

// The arrangement with the change in it, or null when the change isn't one to make without a person.
function changedArrangement(
  song: Song,
  arrangement: Arrangement,
  change: Change | null,
  settings: Settings,
): Arrangement | null {
  if (change?.kind !== "arrangement") {
    return null;
  }
  const { chord_chart, sequence } = change.attributes;
  const after = {
    ...arrangement,
    chordChart: chord_chart ?? arrangement.chordChart,
    sequence: sequence ?? arrangement.sequence,
  };
  const changed = !sameLyrics(arrangement.chordChart, after.chordChart);
  return changed &&
    keepsSequence(arrangement, after, settings) &&
    keepsTranslation(song, arrangement, after, settings)
    ? after
    : null;
}

// The song after every automatic fix, and the rules that changed it. Nothing is saved here.
export function autoFix(
  song: Song,
  settings: Settings = defaults,
): { rules: RuleId[]; after: Song } {
  const rules = new Set<RuleId>();
  let after = song;
  const copyright = changeFor(song, "ruleCopyrightClean", null, settings);
  if (copyright?.kind === "song") {
    after = { ...after, ...copyright.attributes };
    rules.add("ruleCopyrightClean");
  }
  for (const { id } of song.arrangements) {
    for (const rule of lyricsRules) {
      const current = after.arrangements.find((a) => a.id === id)!;
      const change = changeFor(after, rule, id, settings);
      const next = changedArrangement(after, current, change, settings);
      if (next) {
        const arrangements = after.arrangements.map((a) =>
          a.id === id ? next : a,
        );
        after = { ...after, arrangements };
        rules.add(rule);
      }
    }
  }
  return { rules: [...rules], after };
}
