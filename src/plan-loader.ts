import { ask } from "./ask.ts";
import type { PlannedSong } from "./pco.ts";
import type { Song } from "./rules/types.ts";

// song has only the arrangement the plan uses.
export type CheckedSong =
  | { kind: "loaded"; planned: PlannedSong; song: Song }
  | { kind: "noArrangement"; planned: PlannedSong }
  | { kind: "failed"; planned: PlannedSong; error: string };

export type Progress = {
  // The song being loaded now, counted from 1.
  current: number;
  total: number;
  // The songs before it.
  songs: CheckedSong[];
};
export type PlanResult =
  | { kind: "checked"; songs: CheckedSong[] }
  | { kind: "signedOut" }
  | { kind: "failed"; error: string }
  // The signal ended it, because the user left the plan or a newer check began.
  | { kind: "stopped" };

async function load(
  planned: PlannedSong,
): Promise<CheckedSong | { kind: "signedOut" }> {
  const { songId, arrangementId } = planned;
  if (!arrangementId) {
    return { kind: "noArrangement", planned };
  }
  const reply = await ask({ type: "planSong", songId, arrangementId });
  switch (reply.kind) {
    case "planSong":
      return { kind: "loaded", planned, song: reply.song };
    case "failed":
      return { kind: "failed", planned, error: reply.error };
    case "signedOut":
      return reply;
  }
}

// Loads the plan's songs one at a time: PCO allows 100 calls per 20 seconds, and a song takes about 10.
export async function checkPlan(
  planId: string,
  onProgress: (progress: Progress) => void,
  signal: AbortSignal,
): Promise<PlanResult> {
  const plan = await ask({ type: "planSongs", planId });
  if (signal.aborted) {
    return { kind: "stopped" };
  }
  if (plan.kind !== "planSongs") {
    return plan;
  }
  const songs: CheckedSong[] = [];
  for (const planned of plan.songs) {
    onProgress({
      current: songs.length + 1,
      total: plan.songs.length,
      songs: [...songs],
    });
    const song = await load(planned);
    if (signal.aborted) {
      return { kind: "stopped" };
    }
    if (song.kind === "signedOut") {
      return song;
    }
    songs.push(song);
  }
  return { kind: "checked", songs };
}
