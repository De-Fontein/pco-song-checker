import { test } from "node:test";
import assert from "node:assert/strict";
import {
  afterTyping,
  hasChanges,
  openedWith,
  viewOf,
  type Loaded,
  type State,
} from "./translation-state.ts";

const chart = "VERSE 1\r\nOne\r\nTwo\r\n\r\nCHORUS\r\nThree";
const file = "VERSE 1\nEen\nTwee\n\nCHORUS\nDrie\n";
const loaded = (
  translation: Loaded["source"]["translation"],
  canEdit = true,
): Loaded => ({
  kind: "translation",
  source: {
    title: "Song",
    arrangementName: "Arrangement",
    chordChart: chart,
    translation,
  },
  canEdit,
});
const ready = (last: "saved" | null = null, canEdit = true) => {
  const state = openedWith(loaded({ text: file }, canEdit));
  assert.ok(state.kind === "ready");
  return { ...state, last };
};
const all = { canEdit: true, canSave: true, canDownload: true };
const none = { canEdit: false, canSave: false, canDownload: false };

test("a file that can't be read says so, also after typing in the lyrics", () => {
  const state = openedWith(loaded({ text: null }));
  const view = { ...none, status: { kind: "unreadable" } };
  assert.deepEqual(viewOf(state, "", chart), view);
  assert.deepEqual(viewOf(afterTyping(state), "", `${chart}\nFour`), view);
  assert.equal(hasChanges(state, ""), false);
});

test("a saved translation opens without changes and has nothing to save", () => {
  const state = ready();
  assert.equal(state.boxText, file);
  assert.equal(hasChanges(state, file), false);
  assert.equal(hasChanges(state, `${file}x`), true);
  const view = { ...all, canSave: false, status: { kind: "fits" } };
  assert.deepEqual(viewOf(state, file, null), view);
  const windows = { ...state, file: file.replace(/\n/g, "\r\n") };
  assert.deepEqual(viewOf(windows, file, null), view);
});

test("without a translation there is nothing to save until someone types", () => {
  const state = openedWith(loaded(null));
  const empty = { canSave: false, canDownload: false };
  assert.deepEqual(viewOf(state, " \n", null), {
    ...empty,
    canEdit: true,
    status: { kind: "empty" },
  });
  assert.deepEqual(viewOf(state, file, null), {
    ...all,
    status: { kind: "fits" },
  });
  const viewer = openedWith(loaded(null, false));
  assert.deepEqual(viewOf(viewer, "", null).status, { kind: "none" });
});

test("what doesn't fit can be saved, but not downloaded", () => {
  assert.deepEqual(viewOf(ready(), "VERSE 1\nEen", null), {
    canEdit: true,
    canSave: true,
    canDownload: false,
    status: {
      kind: "problems",
      first: { kind: "short", name: "VERSE 1", count: 1, at: 0 },
      more: 1,
    },
  });
});

test("the lyrics in the editor count, not the ones that were loaded", () => {
  const otherSlides = chart.replace("One\r\n", "One\r\n\r\n");
  const view = viewOf(ready(), file, otherSlides);
  assert.deepEqual(view, { ...all, status: { kind: "fits" } });
  assert.deepEqual(viewOf(ready(), file, "Nothing").status, {
    kind: "noLabels",
  });
});

test("the result of a save shows until someone types", () => {
  const saved: State = ready("saved");
  assert.deepEqual(viewOf(saved, file, null).status, { kind: "saved" });
  assert.deepEqual(viewOf(afterTyping(saved), file, null).status, {
    kind: "fits",
  });
  const typedMeanwhile = file.replace("Drie", "Drie!");
  assert.deepEqual(viewOf(saved, typedMeanwhile, null).status, {
    kind: "fits",
  });
  const reply = { kind: "failed", error: "HTTP 500" } as const;
  const refused: State = { ...ready(), last: reply };
  const view = viewOf(refused, typedMeanwhile, null);
  assert.deepEqual(view, { ...all, status: { kind: "refused", reply } });
});

test("nothing can be saved twice at once, or over someone else's change", () => {
  const typed = file.replace("Drie", "Drie!");
  const saving: State = { ...ready(), kind: "saving" };
  assert.equal(viewOf(saving, typed, null).canSave, false);
  assert.equal(viewOf(saving, typed, null).canEdit, true);
  const outdated: State = { ...ready(), kind: "outdated" };
  assert.deepEqual(viewOf(afterTyping(outdated), typed, null), {
    canEdit: true,
    canSave: false,
    canDownload: false,
    status: { kind: "outdated" },
  });
});

test("people who can't edit songs can only read and download", () => {
  assert.deepEqual(viewOf(ready(null, false), file, null), {
    canEdit: false,
    canSave: false,
    canDownload: true,
    status: { kind: "fits" },
  });
});

test("a translation that can't be loaded says why", () => {
  const reply = { kind: "signedOut" } as const;
  assert.deepEqual(viewOf({ kind: "notLoaded", reply }, "", null), {
    ...none,
    status: { kind: "refused", reply },
  });
});
