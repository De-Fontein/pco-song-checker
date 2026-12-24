import { beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { defaults } from "./rules/settings.ts";
import {
  loadSettings,
  onSettingsChange,
  resetSeverities,
  saveSeverity,
  type SavedSettings,
} from "./saved-settings.ts";

type Changed = (changes: Record<string, unknown>, area: string) => void;
let store: Record<string, unknown>;
let broken: boolean;
let changed: Changed;

Object.assign(globalThis, {
  chrome: {
    storage: {
      sync: {
        get: async (keys: string[]) => {
          if (broken) {
            throw new Error("storage.sync is off");
          }
          return Object.fromEntries(
            keys.filter((k) => k in store).map((k) => [k, store[k]]),
          );
        },
        set: async (items: Record<string, unknown>) => {
          Object.assign(store, items);
        },
        remove: async (keys: string | string[]) => {
          for (const key of [keys].flat()) {
            delete store[key];
          }
        },
      },
      onChanged: {
        addListener: (listener: Changed) => {
          changed = listener;
        },
      },
    },
  },
});

beforeEach(() => {
  store = {};
  broken = false;
});
const severities = async () => (await loadSettings()).settings.severities;

test("nothing saved gives the defaults", async () => {
  assert.deepEqual(await loadSettings(), { settings: defaults, failed: false });
});

test("a saved severity comes back, next to the other settings", async () => {
  await saveSeverity("ruleMedia", "error");
  assert.deepEqual(await loadSettings(), {
    settings: { ...defaults, severities: { ruleMedia: "error" } },
    failed: false,
  });
});

test("choosing the default again stores nothing, so a later default still counts", async () => {
  await saveSeverity("ruleMedia", "error");
  await saveSeverity("ruleMedia", "warning");
  assert.deepEqual(store, {});
});

test("a choice never touches another one, also when they are saved at once or can't be read", async () => {
  await Promise.all([
    saveSeverity("ruleKeys", "none"),
    saveSeverity("ruleMedia", "error"),
  ]);
  broken = true;
  assert.equal((await loadSettings()).failed, true);
  await saveSeverity("ruleSequence", "info");
  broken = false;
  assert.deepEqual(await severities(), {
    ruleKeys: "none",
    ruleMedia: "error",
    ruleSequence: "info",
  });
});

test("what this version doesn't know is ignored, and stays for the version that does", async () => {
  store = {
    "severity.ruleFromNewerVersion": "error",
    "severity.ruleSlidesUnread": "none",
    "severity.ruleLeadSheet": "loud",
    "severity.ruleSequence": null,
  };
  const before = { ...store };
  await saveSeverity("ruleMedia", "error");
  assert.deepEqual(await severities(), { ruleMedia: "error" });
  assert.deepEqual(store, { ...before, "severity.ruleMedia": "error" });
});

test("a reset takes every choice away", async () => {
  await saveSeverity("ruleMedia", "error");
  await saveSeverity("ruleKeys", "none");
  await resetSeverities();
  assert.deepEqual(store, {});
});

test("settings that can't be read are the defaults, and say so", async () => {
  broken = true;
  assert.deepEqual(await loadSettings(), { settings: defaults, failed: true });
});

test("a change of the severities is passed on, other storage changes aren't", async () => {
  const seen: SavedSettings[] = [];
  onSettingsChange((saved) => seen.push(saved));
  await saveSeverity("ruleKeys", "none");
  const settled = () => new Promise((r) => setTimeout(r));
  changed({ tokens: {} }, "local");
  changed({ "severity.ruleKeys": {} }, "local");
  changed({ other: {} }, "sync");
  await settled();
  assert.equal(seen.length, 0);
  changed({ "severity.ruleKeys": {} }, "sync");
  await settled();
  assert.deepEqual(
    seen.map((s) => s.settings.severities),
    [{ ruleKeys: "none" }],
  );
});
