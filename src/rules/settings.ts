import type { Severities } from "./severity.ts";

// What De Fontein may change (REQUIREMENTS.md, Settings); the rest of the rules is fixed and lives with each rule.
export const defaults = {
  arrangementNameBundels: [
    "Opwekking",
    "Opwekking Kids",
    "Opwekking Tieners",
    "Sela",
    "Elly & Rikkert",
    "Johannes de Heer",
  ],
  maxLinesDutch: 4,
  // ProPresenter shows the Dutch translation under other languages, so their blocks hold fewer lines.
  maxLinesOther: 2,
  maxLineLength: 44,
  headers: [
    "VERSE",
    "PRECHORUS",
    "CHORUS",
    "POST-CHORUS",
    "BRIDGE",
    "BREAKDOWN",
    "INTRO",
    "INSTRUMENTAL",
    "INTERLUDE",
    "TURNAROUND",
    "VAMP",
    "TAG",
    "OUTRO",
    "ENDING",
  ],
  // What someone chose on the settings page; each rule has its own default.
  severities: {} as Severities,
};

export type Settings = typeof defaults;
