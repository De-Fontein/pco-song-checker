import { test } from "node:test";
import assert from "node:assert/strict";
import { pageFromUrl, planIdFromUrl } from "./page.ts";

const pcs = "https://services.planningcenteronline.com";

test("song page", () => {
  assert.deepEqual(pageFromUrl(`${pcs}/songs/29205569`), {
    songId: "29205569",
    arrangementId: undefined,
    editor: false,
  });
});

test("arrangement page", () => {
  assert.deepEqual(
    pageFromUrl(`${pcs}/songs/29205569/arrangements/34117455?tab=keys`),
    { songId: "29205569", arrangementId: "34117455", editor: false },
  );
});

test("lyrics & chords editor", () => {
  assert.deepEqual(
    pageFromUrl(`${pcs}/songs/29205569/arrangements/34117455/chord_chart/edit`),
    { songId: "29205569", arrangementId: "34117455", editor: true },
  );
});

test("other pages", () => {
  for (const path of [
    "/songs",
    "/songs/29205569/arrangements/34117455/keys",
    "/plans/1",
  ]) {
    assert.equal(pageFromUrl(pcs + path), null, path);
  }
});

test("plan page", () => {
  assert.equal(planIdFromUrl(`${pcs}/plans/91597549`), "91597549");
  assert.equal(planIdFromUrl(`${pcs}/plans/91597549?tab=order`), "91597549");
});

test("pages that aren't a plan", () => {
  for (const path of ["/plans", "/plans/1/print", "/songs/29205569"]) {
    assert.equal(planIdFromUrl(pcs + path), null, path);
  }
});
