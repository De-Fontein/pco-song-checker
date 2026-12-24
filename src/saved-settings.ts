import { defaults, type Settings } from "./rules/settings.ts";
import { readSeverities, type Severities } from "./rules/severity.ts";

// Synced by the browser between someone's own devices, when they have that on.
const key = "severities";

// failed: the settings couldn't be read, so these are the defaults and the panel says so.
export type SavedSettings = { settings: Settings; failed: boolean };

export async function loadSettings(): Promise<SavedSettings> {
  try {
    const saved = await chrome.storage.sync.get(key);
    const { severities, ignored } = readSeverities(saved[key]);
    if (ignored.length) {
      console.warn(`settings ignored: ${ignored.join(", ")}`);
    }
    return { settings: { ...defaults, severities }, failed: false };
  } catch (e) {
    console.error("settings not loaded, using the defaults:", e);
    return { settings: defaults, failed: true };
  }
}

export const saveSeverities = (severities: Severities): Promise<void> =>
  chrome.storage.sync.set({ [key]: severities });

// Also fires in the tab that saved.
export function onSettingsChange(listener: (saved: SavedSettings) => void) {
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === "sync" && key in changes) {
      void loadSettings().then(listener);
    }
  });
}
