import { defaults, type Settings } from "./rules/settings.ts";
import {
  choosableRules,
  defaultSeverity,
  severityOptions,
  type ChoosableRule,
  type Severities,
  type Severity,
} from "./rules/severity.ts";

// Synced by the browser between someone's own devices, when they have that on. A key per rule, so saving one
// choice can't undo another: not one made at the same time, and not one only a newer version knows.
const prefix = "severity.";
const keyOf = (rule: ChoosableRule) => prefix + rule;

// failed: the settings couldn't be read, so these are the defaults and whoever uses them says so.
export type SavedSettings = { settings: Settings; failed: boolean };

const isSeverity = (value: unknown): value is Severity =>
  (severityOptions as readonly unknown[]).includes(value);

export async function loadSettings(): Promise<SavedSettings> {
  try {
    const saved = await chrome.storage.sync.get(choosableRules.map(keyOf));
    const severities: Severities = {};
    for (const rule of choosableRules) {
      const value = saved[keyOf(rule)];
      if (isSeverity(value)) {
        severities[rule] = value;
      } else if (value !== undefined) {
        console.warn(`setting ignored: ${rule} has an unknown severity`);
      }
    }
    return { settings: { ...defaults, severities }, failed: false };
  } catch (e) {
    console.error("settings not loaded, using the defaults:", e);
    return { settings: defaults, failed: true };
  }
}

// The default itself isn't stored, so a default that changes later still reaches everyone who didn't choose.
export const saveSeverity = (
  rule: ChoosableRule,
  severity: Severity,
): Promise<void> =>
  severity === defaultSeverity[rule]
    ? chrome.storage.sync.remove(keyOf(rule))
    : chrome.storage.sync.set({ [keyOf(rule)]: severity });

export const resetSeverities = (): Promise<void> =>
  chrome.storage.sync.remove(choosableRules.map(keyOf));

// Also fires in the tab that saved.
export function onSettingsChange(listener: (saved: SavedSettings) => void) {
  chrome.storage.onChanged.addListener((changes, area) => {
    const ours = Object.keys(changes).some((key) => key.startsWith(prefix));
    if (area === "sync" && ours) {
      void loadSettings().then(listener);
    }
  });
}
