import type { Finding } from "./types.ts";

// none: the rule isn't checked.
export const severityOptions = ["error", "warning", "info", "none"] as const;
export type Severity = (typeof severityOptions)[number];
// What a person chose, by rule; a rule that isn't in it keeps its default.
export type Severities = Record<string, Severity>;

// The groups on the settings page, by the message with their name, each with its rules and their defaults.
// The defaults repeat what each rule gives by itself; a test keeps the two the same.
export const groups: Record<string, Severities> = {
  settingsSong: {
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
    ruleBilingualFile: "error",
    ruleBilingualName: "warning",
    ruleBilingualPairs: "error",
    ruleBilingualEnglish: "error",
    ruleBilingualHeaders: "error",
    ruleBilingualBlankLines: "error",
  },
  settingsProPresenter: {
    ruleSlidesMissing: "warning",
    ruleSlidesOutdated: "warning",
  },
};

// Findings that only say what the checker did or couldn't do, so there is nothing to choose.
export const notices = [
  "ruleBilingualUnread",
  "ruleSlides",
  "ruleSlidesHandMade",
  "ruleSlidesUnread",
];

export const defaultSeverity: Severities = Object.assign(
  {},
  ...Object.values(groups),
);

const isSeverity = (value: unknown): value is Severity =>
  (severityOptions as readonly unknown[]).includes(value);

// Storage can hold anything: a rule that a newer version dropped, or a value it no longer knows.
export function readSeverities(saved: unknown): {
  severities: Severities;
  ignored: string[];
} {
  const severities: Severities = {};
  const ignored: string[] = [];
  for (const [rule, value] of Object.entries(saved ?? {})) {
    if (Object.hasOwn(defaultSeverity, rule) && isSeverity(value)) {
      severities[rule] = value;
    } else {
      ignored.push(rule);
    }
  }
  return { severities, ignored };
}

export function withSeverities(
  findings: Finding[],
  severities: Severities,
): Finding[] {
  return findings.flatMap((f) => {
    const chosen = severities[f.rule];
    if (chosen === "none") {
      return [];
    }
    return [chosen && f.status !== "pass" ? { ...f, status: chosen } : f];
  });
}
