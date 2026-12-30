import type { Check, Finding } from "./types.ts";

// none: the rule isn't checked.
export const severityOptions = ["error", "warning", "info", "none"] as const;
export type Severity = (typeof severityOptions)[number];

// The groups on the settings page, by the message with their name, each with its rules and their defaults.
// The rules themselves only say whether they pass.
export const groups = {
  settingsSong: {
    ruleTitleBundel: "warning",
    ruleTitleOpwekkingNumber: "warning",
    ruleTitleAuthor: "warning",
    ruleCcliNumber: "error",
    ruleAuthorWithoutCcli: "error",
    ruleCopyrightAuthor: "error",
    ruleCopyrightClean: "warning",
    ruleCopyrightSplit: "warning",
    ruleArrangementBundelName: "warning",
    ruleOpwekkingSource: "info",
  },
  settingsArrangement: {
    ruleArrangementName: "error",
    ruleArrangementLanguage: "warning",
    ruleKeys: "error",
    ruleOrigineelKey: "warning",
    ruleOrigineelKeyMatch: "warning",
    ruleBpmMeter: "error",
    ruleMedia: "warning",
    ruleLeadSheet: "error",
    ruleLeadSheetOnArrangement: "error",
    ruleOpwekkingLeadSheet: "warning",
    ruleControleChecked: "warning",
    ruleControleDone: "error",
  },
  settingsSequence: {
    ruleSequence: "error",
    ruleSequenceHeaders: "error",
    ruleSheetMusicSections: "info",
  },
  settingsLyrics: {
    ruleLyricsNotEmpty: "error",
    ruleHeadersPresent: "error",
    ruleHeaderLabels: "error",
    ruleHeaderRepeated: "error",
    ruleHeaderSingleNumber: "warning",
    ruleHeaderBlankLine: "warning",
    ruleDuplicateSections: "warning",
    ruleBlockLines: "error",
    ruleLineLength: "warning",
    ruleLineLengthFull: "error",
    ruleRepeatMarkers: "error",
    ruleDirections: "error",
    ruleTrailingSpaces: "warning",
    ruleEmptyLines: "warning",
    ruleSpecialCharacters: "warning",
    ruleLooseDash: "warning",
  },
  settingsCapitals: {
    ruleDivineNames: "error",
    ruleDeityPronouns: "info",
    ruleDivineTitles: "info",
    ruleMidSentenceCapital: "info",
  },
  settingsChords: {
    ruleChordBrackets: "warning",
    ruleChordSections: "warning",
    ruleCanonDash: "warning",
  },
  settingsBilingual: {
    ruleBilingualFile: "warning",
    ruleBilingualHeaders: "error",
    ruleBilingualPairs: "error",
    ruleBilingualUnfinished: "error",
    ruleBilingualUntranslated: "error",
    ruleBilingualBlankLines: "error",
  },
  settingsProPresenter: {
    ruleSlidesMissing: "warning",
    ruleSlidesOutdated: "warning",
  },
} as const satisfies Record<string, Record<string, Severity>>;

// Findings that only say what the checker did or couldn't do, so there is nothing to choose.
export const notices = [
  "ruleBilingualUnread",
  "ruleSlides",
  "ruleSlidesHandMade",
  "ruleSlidesUnread",
] as const;

// The notices about a file that couldn't be read, so its checks were skipped.
const unread: readonly string[] = ["ruleBilingualUnread", "ruleSlidesUnread"];
export const isUnread = (rule: RuleId) => unread.includes(rule);

type Groups = typeof groups;
export type Group = keyof Groups;
export type ChoosableRule = { [G in Group]: keyof Groups[G] }[Group];
type Notice = (typeof notices)[number];
export type RuleId = ChoosableRule | Notice;
// What a person chose, by rule; a rule that isn't in it keeps its default.
export type Severities = Partial<Record<ChoosableRule, Severity>>;

export const defaultSeverity: Readonly<Record<ChoosableRule, Severity>> = {
  ...groups.settingsSong,
  ...groups.settingsArrangement,
  ...groups.settingsSequence,
  ...groups.settingsLyrics,
  ...groups.settingsCapitals,
  ...groups.settingsChords,
  ...groups.settingsBilingual,
  ...groups.settingsProPresenter,
};
// Object.keys gives plain strings; these objects hold exactly these keys.
export const groupNames = Object.keys(groups) as Group[];
export const rulesIn = (group: Group) =>
  Object.keys(groups[group]) as ChoosableRule[];
export const choosableRules = groupNames.flatMap(rulesIn);

const isNotice = (rule: RuleId): rule is Notice =>
  (notices as readonly string[]).includes(rule);

// The only place where a rule that doesn't pass gets its severity.
export function withSeverities(
  checks: Check[],
  severities: Severities,
): Finding[] {
  return checks.flatMap(({ passed, ...check }) => {
    const { rule } = check;
    const severity = isNotice(rule)
      ? "info"
      : (severities[rule] ?? defaultSeverity[rule]);
    return severity === "none"
      ? []
      : [{ ...check, status: passed ? "pass" : severity }];
  });
}
