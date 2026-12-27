import type { RuleId } from "./severity.ts";

export type Attachment = {
  filename: string;
  pcoType: string;
  contentType: string | null;
};

export type Key = {
  name: string | null;
  startingKey: string;
  startingMinor: boolean;
  attachments: Attachment[];
};

export type Language = {
  isReliable: boolean;
  languages: { language: string; percentage: number }[];
};

export type Arrangement = {
  id: string;
  name: string;
  bpm: number | null;
  meter: string | null;
  sequence: string[];
  chordChart: string;
  chordChartKey: string | null;
  // The chord chart without chords, as PCO makes it; what ProPresenter imports.
  lyrics: string;
  controle: string | null;
  // When PCO last saved it, as an ISO time.
  updatedAt: string;
  keys: Key[];
  attachments: Attachment[];
  // The browser's guess for the sung text (i18n.detectLanguage); null when it had nothing to go on.
  language: Language | null;
  // The Dutch translation (NL.txt), null when there is none; its text is null when reading it failed.
  translation: { text: string | null } | null;
  // The newest attached ProPresenter file (.pro): null when there is none, "unread" when downloading it failed,
  // "handMade" when the extension didn't make it, else the fingerprint it was made with.
  slides: { fingerprint: string } | "unread" | "handMade" | null;
};

export type Song = {
  id: string;
  title: string;
  ccliNumber: number | null;
  author: string | null;
  copyright: string | null;
  bundel: string | null;
  taal: string | null;
  // Every arrangement of the song, also when only some are loaded in arrangements.
  arrangementNames: string[];
  arrangements: Arrangement[];
};

export type Status = "pass" | "warning" | "error" | "info";

// A place in the chord chart: line index, and start and end within that line (string indices, as the editor counts).
export type Mark = { line: number; start: number; end: number };

// What a rule says: only whether it passes. How serious a failure is comes from severity.ts.
// rule is a message name in _locales; details are values from the song, not text to translate.
export type Check = {
  rule: RuleId;
  passed: boolean;
  details?: string[];
  marks?: Mark[];
};
export type Finding = Omit<Check, "passed"> & { status: Status };

export const check = (rule: RuleId, passed: boolean): Check => ({
  rule,
  passed,
});
// Passes when there is nothing to name or to mark.
export const found = (
  rule: RuleId,
  details: string[],
  marks?: Mark[],
): Check =>
  details.length
    ? { rule, passed: false, details, ...(marks && { marks }) }
    : check(rule, true);
export const flag = (rule: RuleId, marks: Mark[]): Check =>
  marks.length ? { rule, passed: false, marks } : check(rule, true);
