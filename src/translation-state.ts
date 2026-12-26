import type {
  LoadTranslationReply,
  SaveTranslationReply,
} from "./background.ts";
import {
  problemsOf,
  boxText,
  readDutch,
  translationText,
  type Problem,
} from "./rules/dutch-text.ts";
import { lyricsSections } from "./rules/translation.ts";

export type Loaded = Extract<LoadTranslationReply, { kind: "translation" }>;
export type Refusal = Exclude<
  LoadTranslationReply | SaveTranslationReply,
  { kind: "translation" | "translationSaved" | "changed" }
>;

type Opened = {
  loaded: Loaded;
  // The file as it was loaded or last saved, null when there was none, and the text in the box then.
  file: string | null;
  boxText: string;
};
export type State =
  | { kind: "loading" }
  | { kind: "notLoaded"; reply: Refusal }
  // There is a translation, but nobody can say what is in it.
  | { kind: "unreadable" }
  // last: how the last save went, until someone types again.
  | (Opened & { kind: "ready"; last: "saved" | Refusal | null })
  | (Opened & { kind: "saving" })
  // Someone else changed the file, so saving would be refused every time.
  | (Opened & { kind: "outdated" });

export function openedWith(loaded: Loaded): State {
  const { translation } = loaded.source;
  if (translation?.text === null) {
    return { kind: "unreadable" };
  }
  const file = translation?.text ?? null;
  const text = file === null ? "" : boxText(file);
  return { kind: "ready", loaded, file, boxText: text, last: null };
}

export const afterTyping = (state: State): State =>
  state.kind === "ready" ? { ...state, last: null } : state;

export const hasChanges = (state: State, typed: string): boolean =>
  "boxText" in state && state.boxText !== typed;

export type Status =
  | {
      kind:
        | "loading"
        | "unreadable"
        | "outdated"
        | "noLabels"
        | "empty"
        | "none"
        | "fits"
        | "saved";
    }
  | { kind: "refused"; reply: Refusal }
  | { kind: "problems"; first: Problem; more: number };
export type View = {
  status: Status;
  canEdit: boolean;
  canSave: boolean;
  canDownload: boolean;
};

const sameText = (a: string, b: string) => {
  const plain = (text: string) => text.replace(/\r\n?/g, "\n").trimEnd();
  return plain(a) === plain(b);
};

// The lyrics in PCS's editor, which PCS saves by itself, or outside it those that were loaded.
export const lyricsFor = (loaded: Loaded, inEditor: string | null) =>
  lyricsSections(inEditor ?? loaded.source.chordChart);

// What the box shows. typed: its text; inEditor: the lyrics in PCS's editor, null outside it.
export function viewOf(
  state: State,
  typed: string,
  inEditor: string | null,
): View {
  const nothing = { canEdit: false, canSave: false, canDownload: false };
  if (state.kind === "notLoaded") {
    return { ...nothing, status: { kind: "refused", reply: state.reply } };
  }
  if (state.kind === "loading" || state.kind === "unreadable") {
    return { ...nothing, status: { kind: state.kind } };
  }
  const { canEdit } = state.loaded;
  if (state.kind === "outdated") {
    return { ...nothing, canEdit, status: { kind: "outdated" } };
  }
  const lyrics = lyricsFor(state.loaded, inEditor);
  if (!lyrics.length) {
    return { ...nothing, canEdit, status: { kind: "noLabels" } };
  }
  if (!typed.trim()) {
    const kind = canEdit ? "empty" : "none";
    return { ...nothing, canEdit, status: { kind } };
  }
  const dutch = readDutch(lyrics, typed);
  const isSaved =
    state.file !== null && sameText(translationText(dutch), state.file);
  const [first, ...others] = problemsOf(dutch);
  const last = state.kind === "ready" ? state.last : null;
  const fits = last === "saved" && isSaved ? "saved" : "fits";
  const status: Status =
    last !== null && last !== "saved"
      ? { kind: "refused", reply: last }
      : first
        ? { kind: "problems", first, more: others.length }
        : { kind: fits };
  return {
    status,
    canEdit,
    canSave: canEdit && state.kind === "ready" && !isSaved,
    canDownload: !first,
  };
}
