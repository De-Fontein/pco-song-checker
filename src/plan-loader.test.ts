import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import type { Request } from "./background.ts";
import { checkPlan, type Progress } from "./plan-loader.ts";
import { amazingGrace } from "./rules/fixtures/amazing-grace.ts";

const planned = (songId: string, arrangementId: string | null = "1") => ({
  songId,
  arrangementId,
  title: `Song ${songId}`,
});
// What the background answers, by request type and song.
let answers: Record<string, unknown>;
let asked: string[];
let onAsk: (key: string) => void;
const keyOf = (req: Request) =>
  req.type === "planSong" ? `planSong ${req.songId}` : req.type;

Object.assign(globalThis, {
  chrome: {
    runtime: {
      sendMessage: async (req: Request) => {
        const key = keyOf(req);
        asked.push(key);
        onAsk(key);
        return answers[key];
      },
    },
  },
});

const loaded = { kind: "planSong", song: amazingGrace };
const planOf = (...songs: ReturnType<typeof planned>[]) => ({
  kind: "planSongs",
  songs,
});
const run = (
  signal = new AbortController().signal,
  onProgress: (progress: Progress) => void = () => {},
) => checkPlan("7", onProgress, signal);

beforeEach(() => {
  asked = [];
  onAsk = () => {};
  answers = {
    planSongs: planOf(planned("1"), planned("2")),
    "planSong 1": loaded,
    "planSong 2": loaded,
  };
});

test("each song is loaded in plan order, with the progress before each", async () => {
  const progress: [number, number, number][] = [];
  const result = await run(undefined, ({ current, total, songs }) =>
    progress.push([current, total, songs.length]),
  );
  assert.deepEqual(asked, ["planSongs", "planSong 1", "planSong 2"]);
  assert.deepEqual(progress, [
    [1, 2, 0],
    [2, 2, 1],
  ]);
  assert.deepEqual(result, {
    kind: "checked",
    songs: ["1", "2"].map((id) => ({
      kind: "loaded",
      planned: planned(id),
      song: amazingGrace,
    })),
  });
});

test("songs already reported don't change afterwards", async () => {
  const reported: unknown[][] = [];
  await run(undefined, ({ songs }) => reported.push(songs));
  assert.deepEqual(
    reported.map((songs) => songs.length),
    [0, 1],
  );
});

test("a song that fails keeps its reason and doesn't stop the others", async () => {
  answers["planSong 1"] = { kind: "failed", error: "HTTP 404" };
  const result = await run();
  assert.ok(result.kind === "checked");
  assert.deepEqual(result.songs[0], {
    kind: "failed",
    planned: planned("1"),
    error: "HTTP 404",
  });
  assert.equal(result.songs[1]?.kind, "loaded");
});

test("a song without an arrangement isn't asked for", async () => {
  const loose = planned("1", null);
  answers.planSongs = planOf(loose, planned("2"));
  const result = await run();
  assert.deepEqual(asked, ["planSongs", "planSong 2"]);
  assert.ok(result.kind === "checked");
  assert.deepEqual(result.songs[0], { kind: "noArrangement", planned: loose });
});

test("a plan that can't be loaded says why", async () => {
  answers.planSongs = { kind: "failed", error: "HTTP 500" };
  assert.deepEqual(await run(), { kind: "failed", error: "HTTP 500" });
});

test("signed out before or halfway the check, no more songs are asked for", async () => {
  answers["planSong 1"] = { kind: "signedOut" };
  assert.deepEqual(await run(), { kind: "signedOut" });
  assert.deepEqual(asked, ["planSongs", "planSong 1"]);
  answers.planSongs = { kind: "signedOut" };
  assert.deepEqual(await run(), { kind: "signedOut" });
});

test("a stopped check reports nothing more and asks for no more songs", async () => {
  for (const stopAt of ["planSongs", "planSong 1"]) {
    asked = [];
    const controller = new AbortController();
    let reportedAfterStop = 0;
    onAsk = (key) => {
      if (key === stopAt) {
        controller.abort();
      }
    };
    const result = await run(controller.signal, () => {
      reportedAfterStop += controller.signal.aborted ? 1 : 0;
    });
    assert.deepEqual(result, { kind: "stopped" }, stopAt);
    assert.equal(asked.at(-1), stopAt);
    assert.equal(reportedAfterStop, 0, stopAt);
  }
});

test("a check stopped during its last song doesn't count as done", async () => {
  const controller = new AbortController();
  onAsk = (key) => {
    if (key === "planSong 2") {
      controller.abort();
    }
  };
  assert.deepEqual(await run(controller.signal), { kind: "stopped" });
});

test("a plan without songs is checked at once", async () => {
  answers.planSongs = planOf();
  assert.deepEqual(await run(), { kind: "checked", songs: [] });
});
