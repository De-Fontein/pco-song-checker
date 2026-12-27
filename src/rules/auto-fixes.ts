import { changeFor, type Change } from "./changes.ts";
import { defaults, type Settings } from "./settings.ts";
import type { RuleId } from "./severity.ts";
import type { Song } from "./types.ts";

// The fixes that need nobody to look at them. The others stay a click: a repeat marker or a direction holds
// information, a label is also in the sequence and the translation, and the rest is a person's decision.
const lyricsRules: RuleId[] = [
  // In this order: a replaced character can leave a space at the end, and a stripped line can be an empty one.
  "ruleSpecialCharacters",
  "ruleTrailingSpaces",
  "ruleEmptyLines",
  "ruleCanonDash",
  "ruleDivineNames",
];

// Only what the rules above change: the copyright and the lyrics.
function applied(song: Song, change: Change): Song {
  if (change.kind === "song") {
    return { ...song, ...change.attributes };
  }
  if (change.kind !== "arrangement") {
    throw new Error(`No automatic fix for ${change.kind}`);
  }
  const { arrangementId, attributes } = change;
  return {
    ...song,
    arrangements: song.arrangements.map((a) =>
      a.id === arrangementId
        ? { ...a, chordChart: attributes.chord_chart ?? a.chordChart }
        : a,
    ),
  };
}

// The song after every automatic fix, and the rules that changed it. Nothing is saved here.
export function autoFix(
  song: Song,
  settings: Settings = defaults,
): { rules: RuleId[]; after: Song } {
  const places: { rule: RuleId; arrangementId: string | null }[] = [
    { rule: "ruleCopyrightClean", arrangementId: null },
    ...song.arrangements.flatMap((a) =>
      lyricsRules.map((rule) => ({ rule, arrangementId: a.id })),
    ),
  ];
  const rules = new Set<RuleId>();
  let after = song;
  for (const { rule, arrangementId } of places) {
    const change = changeFor(after, rule, arrangementId, settings);
    if (change) {
      after = applied(after, change);
      rules.add(rule);
    }
  }
  return { rules: [...rules], after };
}
