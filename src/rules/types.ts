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
  keys: Key[];
  attachments: Attachment[];
  // The browser's guess for the sung text (i18n.detectLanguage); null when it had nothing to go on.
  language: Language | null;
  // The EN-NL text file, null when there is none; its text is null when reading it failed.
  bilingual: { filename: string; text: string | null } | null;
  // The newest attached ProPresenter file (.pro), null when there is none; its fingerprint is null when it
  // couldn't be read as one. "unread" when the caller didn't ask for slides (the mailer), so no rule judges them.
  slides: { fingerprint: string | null } | null | "unread";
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

// rule is a message name in _locales; details are values from the song, not text to translate.
export type Finding = {
  rule: string;
  status: Status;
  details?: string[];
  marks?: Mark[];
};

export const found = (
  rule: string,
  status: "warning" | "error" | "info",
  details: string[],
  marks: Mark[],
): Finding =>
  details.length ? { rule, status, details, marks } : { rule, status: "pass" };
export const flag = (rule: string, marks: Mark[]): Finding =>
  marks.length ? { rule, status: "warning", marks } : { rule, status: "pass" };
