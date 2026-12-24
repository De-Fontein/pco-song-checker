import { beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { defaults } from "./rules/settings.ts";
import {
  loadSettings,
  onSettingsChange,
  saveSeverities,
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
        get: async (key: string) => {
          if (broken) {
            throw new Error("storage.sync is off");
          }
          return key in store ? { [key]: store[key] } : {};
        },
        set: async (items: Record<string, unknown>) => {
          Object.assign(store, items);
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

test("nothing saved gives the defaults", async () => {
  assert.deepEqual(await loadSettings(), { settings: defaults, failed: false });
});

test("saved severities come back, without what this version doesn't know", async () => {
  await saveSeverities({ ruleMedia: "error" });
  store.severities = { ...(store.severities as object), ruleGone: "none" };
  const { settings, failed } = await loadSettings();
  assert.deepEqual(settings, {
    ...defaults,
    severities: { ruleMedia: "error" },
  });
  assert.equal(failed, false);
});

test("settings that can't be read are the defaults, and say so", async () => {
  broken = true;
  assert.deepEqual(await loadSettings(), { settings: defaults, failed: true });
});

test("a change of the severities is passed on, other storage changes aren't", async () => {
  const seen: SavedSettings[] = [];
  onSettingsChange((saved) => seen.push(saved));
  await saveSeverities({ ruleKeys: "none" });
  const settled = () => new Promise((r) => setTimeout(r));
  changed({ tokens: {} }, "local");
  changed({ severities: {} }, "local");
  changed({ other: {} }, "sync");
  await settled();
  assert.equal(seen.length, 0);
  changed({ severities: {} }, "sync");
  await settled();
  assert.deepEqual(
    seen.map((s) => s.settings.severities),
    [{ ruleKeys: "none" }],
  );
});
