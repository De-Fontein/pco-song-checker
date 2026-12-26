import css from "./translation.css";
import { ask } from "./ask.ts";
import { dutchField } from "./dutch-field.ts";
import { bilingualFilename } from "./propresenter/slides.ts";
import {
  bilingualText,
  readDutch,
  translationText,
} from "./rules/dutch-text.ts";
import { keepBeside } from "./translation-place.ts";
import {
  afterTyping,
  hasChanges,
  lyricsFor,
  openedWith,
  viewOf,
  type Loaded,
  type State,
} from "./translation-state.ts";
import { statusText, type StatusText } from "./translation-status.ts";
import { el, msg, reloadText, statusIcon, themedRoot } from "./ui.ts";

const translationTag = "pco-song-checker-translation";

export type OpenTranslation = {
  songId: string;
  arrangementId: string;
  // PCS's lyrics field, or null outside the editor.
  lyricsField: () => HTMLTextAreaElement | null;
  // What the page already loaded, so the box opens at once; null when it has nothing yet.
  known: Loaded | null;
  // What the file holds now, after a save or because someone else changed it; null when it is gone.
  onTranslation: (text: string | null) => void;
};

type ButtonLook = "primary" | "secondary" | "text";

const button = (label: string, look: ButtonLook, onclick: () => void) =>
  el("button", {
    type: "button",
    className: `pcsc-btn pcsc-btn-${look}`,
    textContent: label,
    onclick,
  });

function download(filename: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: "text/plain" }));
  el("a", { href: url, download: filename }).click();
  // Not at once: Firefox starts the download after the click has been handled.
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

// ask: closes the box, or asks first when that loses text.
let open:
  { host: HTMLElement; hasChanges: () => boolean; ask: () => void } | undefined;

// Before the page goes elsewhere. False when the box has text that isn't saved: then it asks what to do with it.
export function leaveTranslation(): boolean {
  if (!open?.host.isConnected) {
    return true;
  }
  const mayLeave = !open.hasChanges();
  open.ask();
  return mayLeave;
}

// After an extension update msg throws, so then only texts that were read before.
const isCutOff = () => !chrome.runtime?.id;

export function openTranslation(options: OpenTranslation): void {
  const existing = document.querySelector(translationTag);
  if (existing) {
    existing.shadowRoot?.querySelector("textarea")?.focus();
    return;
  }
  const { songId, arrangementId, lyricsField, known, onTranslation } = options;
  let state: State = { kind: "loading" };
  const host = document.createElement(translationTag);
  const root = themedRoot(host, css);
  const { field, goTo } = dutchField({
    placeholder: msg("translationPlaceholder"),
    lyrics: () =>
      "loaded" in state && state.loaded.canEdit ? lyrics(state.loaded) : null,
    onInput: () => become(afterTyping(state)),
  });
  const parts = boxParts(field, {
    onClose: () => askToClose(),
    onSave: () => void saveNow(),
    onDownload: () => downloadNow(),
    onDiscard: () => remove(),
    onKeep: () => {
      parts.showQuestion(false);
      field.focus();
    },
    onStatus: goTo,
  });
  root.append(...parts.elements);

  const typedLyrics = () => lyricsField()?.value ?? null;
  const lyrics = (loaded: Loaded) => lyricsFor(loaded, typedLyrics());
  const isChanged = () => hasChanges(state, field.value);

  // The only place where the state changes, so the box always shows the state it is in.
  function become(next: State) {
    state = next;
    const view = viewOf(state, field.value, typedLyrics());
    host.toggleAttribute("data-changed", isChanged());
    field.readOnly = !view.canEdit;
    parts.show({
      status: isCutOff()
        ? { text: reloadText, isError: true }
        : statusText(view.status),
      isSaving: state.kind === "saving",
      canEdit: view.canEdit,
      canSave: view.canSave && !isCutOff(),
      canDownload: view.canDownload && !isCutOff(),
    });
  }

  function show(loaded: Loaded) {
    const opened = openedWith(loaded);
    if ("boxText" in opened) {
      field.value = opened.boxText;
    }
    become(opened);
    field.setSelectionRange(0, 0);
    field.focus();
  }

  async function load() {
    const reply = await ask({ type: "loadTranslation", songId, arrangementId });
    if (!host.isConnected) {
      return;
    }
    if (reply.kind === "translation") {
      show(reply);
    } else {
      become({ kind: "notLoaded", reply });
    }
  }

  async function saveNow() {
    if (state.kind !== "ready" || isCutOff()) {
      return become(state);
    }
    const opened = state;
    const typed = field.value;
    const text = translationText(readDutch(lyrics(opened.loaded), typed));
    become({ ...opened, kind: "saving" });
    const reply = await ask({
      type: "saveTranslation",
      songId,
      arrangementId,
      text,
      before: opened.file,
    });
    if (reply.kind === "translationSaved") {
      become({ ...opened, file: text, boxText: typed, last: "saved" });
      onTranslation(text);
    } else if (reply.kind === "changed") {
      become({ ...opened, kind: "outdated" });
      onTranslation(reply.text);
    } else {
      // The text stays in the box, to save again or to copy.
      become({ ...opened, last: reply });
    }
  }

  function downloadNow() {
    if ("loaded" in state) {
      const { loaded } = state;
      const text = bilingualText(readDutch(lyrics(loaded), field.value));
      download(bilingualFilename(loaded.source.title), text);
    }
  }

  function askToClose() {
    if (isChanged()) {
      parts.showQuestion(true);
    } else {
      remove();
    }
  }

  // PCS sees typing here as typing on its page, outside any field, and would take it for its own shortcuts.
  for (const type of ["keydown", "keyup", "keypress"]) {
    host.addEventListener(type, (e) => e.stopPropagation());
  }
  root.addEventListener("keydown", (e) => {
    if ((e as KeyboardEvent).key === "Escape") {
      askToClose();
    }
  });
  const onPageInput = (e: Event) => {
    if (e.target === lyricsField()) {
      become(afterTyping(state));
    }
  };
  const warnBeforeLeaving = (e: BeforeUnloadEvent) => {
    if (isChanged()) {
      e.preventDefault();
    }
  };
  document.addEventListener("input", onPageInput);
  window.addEventListener("beforeunload", warnBeforeLeaving);
  document.documentElement.append(host);
  const stopPlacing = keepBeside(host, field, lyricsField);
  const remove = () => {
    stopPlacing();
    window.removeEventListener("beforeunload", warnBeforeLeaving);
    document.removeEventListener("input", onPageInput);
    host.remove();
  };
  open = { host, hasChanges: isChanged, ask: askToClose };

  become(state);
  // A change someone else made since the page loaded is noticed when saving.
  if (known && known.source.translation?.text !== null) {
    show(known);
  } else {
    void load();
  }
}

type Actions = {
  onClose: () => void;
  onSave: () => void;
  onDownload: () => void;
  onDiscard: () => void;
  onKeep: () => void;
  onStatus: (at: number) => void;
};
type Shown = {
  status: StatusText;
  isSaving: boolean;
  canEdit: boolean;
  canSave: boolean;
  canDownload: boolean;
};

// The elements around the text field. Buttons stay the same elements, so they keep the focus and never miss a click.
function boxParts(field: HTMLTextAreaElement, actions: Actions) {
  const saveText = msg("translationSave");
  const savingText = msg("translationSaving");
  const label = el("label", {
    htmlFor: field.id,
    textContent: msg("translationDutch"),
  });
  const status = el("div", { className: "status" });
  status.setAttribute("role", "status");
  const close = button(msg("translationClose"), "text", actions.onClose);
  const save = button(saveText, "primary", actions.onSave);
  const downloadButton = button(
    msg("translationDownload"),
    "text",
    actions.onDownload,
  );
  const keep = button(msg("translationKeep"), "primary", actions.onKeep);
  const usual = el("footer", {}, status, downloadButton, save);
  const question = el(
    "footer",
    { hidden: true },
    el("span", {
      className: "status",
      textContent: msg("translationDiscardQuestion"),
    }),
    button(msg("translationDiscard"), "secondary", actions.onDiscard),
    keep,
  );

  function show(shown: Shown) {
    const { text, icon, isError, at } = shown.status;
    status.classList.toggle("error", isError === true);
    status.replaceChildren(
      ...(icon ? [statusIcon(icon)] : []),
      at === undefined
        ? text
        : button(text, "text", () => actions.onStatus(at)),
    );
    save.hidden = !shown.canEdit;
    save.disabled = !shown.canSave;
    save.textContent = shown.isSaving ? savingText : saveText;
    downloadButton.hidden = !shown.canDownload;
  }
  function showQuestion(on: boolean) {
    usual.hidden = on;
    question.hidden = !on;
    if (on) {
      keep.focus();
    }
  }
  return {
    elements: [el("header", {}, label, close), field, usual, question],
    show,
    showQuestion,
  };
}
