import css from "./translation.css";
import type {
  LoadTranslationReply,
  SaveTranslationReply,
} from "./background.ts";
import { ask } from "./ask.ts";
import { bilingualFilename } from "./propresenter/slides.ts";
import {
  bilingualText,
  boxText,
  lyricsSections,
  pastedDutch,
  problemsOf,
  translationName,
  translationText,
  withLabelsByCount,
  type Problem,
} from "./rules/translation.ts";
import { el, msg, reloadText, statusIcon, themedRoot } from "./ui.ts";

export const translationTag = "pco-song-checker-translation";

export type OpenTranslation = {
  songId: string;
  arrangementId: string;
  // PCS's lyrics field, or null outside the editor.
  lyricsField: () => HTMLTextAreaElement | null;
  // What the page already loaded, so the box opens at once; null when it has nothing yet.
  known: Loaded | null;
  onSaved: (text: string) => void;
  // The file is no longer what known says, so the next time it has to be loaded.
  onChanged: () => void;
};

type Loaded = Extract<LoadTranslationReply, { kind: "translation" }>;
type ButtonLook = "primary" | "secondary" | "text";

const button = (label: string, look: ButtonLook, onclick: () => void) =>
  el("button", {
    type: "button",
    className: `pcsc-btn pcsc-btn-${look}`,
    textContent: label,
    onclick,
  });

const sameText = (a: string, b: string) => {
  const plain = (text: string) => text.replace(/\r\n?/g, "\n").trimEnd();
  return plain(a) === plain(b);
};

function download(filename: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: "text/plain" }));
  el("a", { href: url, download: filename }).click();
  // Not at once: Firefox starts the download after the click has been handled.
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

const EDGE = 16;
const NARROWEST = 320;
const LOWEST = 320;
// Between PCS's two columns.
const COLUMN_GAP = 24;

// In the place of PCS's PDF preview, a column as wide as the lyrics field beside it, without touching PCS's own page.
// Where that leaves too little room, or there is no field, at the right of the window.
function placeBeside(host: HTMLElement, field: HTMLTextAreaElement | null) {
  const r = field?.getBoundingClientRect();
  const beside = r ? r.right + COLUMN_GAP : Infinity;
  const fits = beside + NARROWEST + EDGE <= innerWidth;
  const left = fits ? beside : Math.max(EDGE, innerWidth - 2 * NARROWEST);
  const width = Math.min(
    fits ? Math.max(r!.width, NARROWEST) : Infinity,
    innerWidth - left - EDGE,
  );
  const lowestTop = Math.max(innerHeight - LOWEST, EDGE);
  const top = Math.min(Math.max(r?.top ?? 72, EDGE), lowestTop);
  Object.assign(host.style, {
    left: `${left}px`,
    top: `${top}px`,
    width: `${width}px`,
  });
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

export function openTranslation(options: OpenTranslation): void {
  const existing = document.querySelector(translationTag);
  if (existing) {
    existing.shadowRoot?.querySelector("textarea")?.focus();
    return;
  }
  const { songId, arrangementId, lyricsField } = options;
  // Read now, like reloadText: after an extension update msg throws, and what was typed must stay usable.
  const texts = {
    save: msg("translationSave"),
    saving: msg("translationSaving"),
    saved: msg("translationSaved"),
    question: msg("translationDiscardQuestion"),
  };
  const host = document.createElement(translationTag);
  const root = themedRoot(host, css);
  const label = el("label", {
    htmlFor: "dutch",
    textContent: msg("translationDutch"),
  });
  const box = el("textarea", {
    id: "dutch",
    lang: "nl",
    spellcheck: false,
    readOnly: true,
    placeholder: msg("translationPlaceholder"),
  });
  const status = el("div", { className: "status" });
  status.setAttribute("role", "status");
  const close = button(msg("translationClose"), "text", () => askToClose());
  const save = button(texts.save, "primary", () => void saveNow());
  const downloadButton = button(msg("translationDownload"), "text", () =>
    download(
      bilingualFilename(loaded!.source.title),
      bilingualText(lyrics(), box.value),
    ),
  );
  const discard = button(msg("translationDiscard"), "secondary", () =>
    remove(),
  );
  const keep = button(msg("translationKeep"), "primary", () => {
    showUsual();
    box.focus();
  });
  const footer = el("footer");
  root.append(el("header", {}, label, close), box, footer);

  let loaded: Loaded | null = null;
  // The file as it was loaded or last saved, and the text in the box then.
  let before: string | null = null;
  let boxBefore = "";
  let saving = false;
  // Someone else changed the file, so saving would be refused every time.
  let outdated = false;

  // What is in PCS's editor now: PCS saves that by itself.
  const lyrics = () =>
    lyricsSections(lyricsField()?.value ?? loaded!.source.chordChart);
  const hasChanges = () => box.value !== boxBefore;

  const showUsual = () => {
    const buttons = loaded?.canEdit ? [downloadButton, save] : [downloadButton];
    footer.replaceChildren(status, ...buttons);
  };
  const say = (text: string, look = "", icon?: "pass" | "warning") => {
    status.className = `status ${look}`.trim();
    status.replaceChildren(...(icon ? [statusIcon(icon)] : []), text);
  };

  function goTo(at: number) {
    box.focus();
    box.setSelectionRange(at, at);
    const line = box.value.slice(0, at).split("\n").length - 1;
    const lineHeight = parseFloat(getComputedStyle(box).lineHeight);
    box.scrollTop = (line - 2) * lineHeight;
  }

  function check() {
    host.toggleAttribute("data-changed", hasChanges());
    downloadButton.hidden = true;
    save.disabled = true;
    if (!chrome.runtime?.id) {
      return say(reloadText, "error");
    }
    if (!loaded || saving || outdated) {
      return;
    }
    const english = lyrics();
    if (!english.length) {
      return say(msg("translationNoLabels"));
    }
    if (!box.value.trim()) {
      return say(msg(loaded.canEdit ? "translationEmpty" : "translationNone"));
    }
    const file = translationText(english, box.value);
    save.disabled = before !== null && sameText(file, before);
    const problems = problemsOf(english, box.value);
    downloadButton.hidden = problems.length > 0;
    const [first] = problems;
    if (!first) {
      return say(msg("translationFits"), "", "pass");
    }
    const more = problems.length - 1;
    const text = problemText(first);
    const problem = button(
      more ? msg("translationMore", [text, String(more)]) : text,
      "text",
      () => goTo(first.at),
    );
    say("", "", "warning");
    status.append(problem);
  }

  async function saveNow() {
    if (!chrome.runtime?.id) {
      return say(reloadText, "error");
    }
    const text = translationText(lyrics(), box.value);
    const typed = box.value;
    saving = true;
    save.disabled = true;
    save.textContent = texts.saving;
    const reply = await ask({
      type: "saveTranslation",
      songId,
      arrangementId,
      text,
      before,
    });
    saving = false;
    save.textContent = texts.save;
    if (reply.kind === "translationSaved") {
      before = text;
      boxBefore = typed;
      check();
      if (!hasChanges() && status.querySelector("button") === null) {
        say(texts.saved, "", "pass");
      }
      return options.onSaved(text);
    }
    if (reply.kind === "changed") {
      outdated = true;
      options.onChanged();
    }
    check();
    // The text stays in the box, to save again or to copy.
    say(noteFor(reply), "error");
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
  // Off after an undo, or the labels someone just undid would come straight back.
  let mayAddLabels = true;
  let caretBefore = 0;
  function addLabels() {
    if (!mayAddLabels || !loaded?.canEdit || !host.isConnected) {
      return;
    }
    const labelled = withLabelsByCount(lyrics(), box.value, box.selectionStart);
    if (labelled) {
      caretBefore = box.selectionStart;
      box.setSelectionRange(0, box.value.length);
      insert(labelled.text);
      box.setSelectionRange(labelled.caret, labelled.caret);
    }
  }
  // Like typing, so Ctrl+Z undoes it.
  function insert(text: string) {
    if (!document.execCommand("insertText", false, text)) {
      box.setRangeText(text, box.selectionStart, box.selectionEnd, "end");
      check();
    }
  }
  box.addEventListener("input", (e) => {
    check();
    const { inputType, isComposing } = e as InputEvent;
    if (inputType === "historyUndo") {
      mayAddLabels = false;
      // Undoing the labels leaves all text selected, and the next key would replace it.
      if (box.selectionEnd - box.selectionStart === box.value.length) {
        box.setSelectionRange(caretBefore, caretBefore);
      }
    } else if (inputType !== "historyRedo" && !isComposing) {
      // Later: browsers refuse an edit from inside the event of another one.
      setTimeout(addLabels);
    }
  });
  // One line can be pasted inside another, so only more lines can have labels or a footer.
  box.addEventListener("paste", (e) => {
    const pasted = e.clipboardData?.getData("text/plain") ?? "";
    if (box.readOnly || !/[\r\n]/.test(pasted)) {
      return;
    }
    e.preventDefault();
    mayAddLabels = true;
    insert(pastedDutch(pasted));
  });

  const place = () => {
    const field = lyricsField();
    placeBeside(host, field);
    if (field) {
      // The same text beside the same text. PCS sets its font after the page shows.
      const { fontFamily, fontSize, lineHeight } = getComputedStyle(field);
      Object.assign(box.style, { fontFamily, fontSize, lineHeight });
    }
  };
  const onPageInput = (e: Event) => {
    if (e.target === lyricsField()) {
      check();
    }
  };
  const warnBeforeLeaving = (e: BeforeUnloadEvent) => {
    if (hasChanges()) {
      e.preventDefault();
    }
  };
  const resized = new ResizeObserver(place);
  const remove = () => {
    resized.disconnect();
    window.removeEventListener("resize", place);
    window.removeEventListener("scroll", place, true);
    window.removeEventListener("beforeunload", warnBeforeLeaving);
    document.removeEventListener("input", onPageInput);
    host.remove();
  };
  function askToClose() {
    if (!hasChanges()) {
      return remove();
    }
    footer.replaceChildren(
      el("span", { className: "status", textContent: texts.question }),
      discard,
      keep,
    );
    keep.focus();
  }

  function show(reply: Loaded) {
    loaded = reply;
    const { translation } = reply.source;
    if (translation?.text === null) {
      return say(msg("translationUnread", [translationName]), "error");
    }
    before = translation?.text ?? null;
    box.value = before === null ? "" : boxText(before);
    boxBefore = box.value;
    box.readOnly = !reply.canEdit;
    showUsual();
    check();
    box.setSelectionRange(0, 0);
    box.focus();
  }

  async function load() {
    say(msg("checkLoading"));
    const reply = await ask({ type: "loadTranslation", songId, arrangementId });
    if (!host.isConnected) {
      return;
    }
    if (reply.kind === "translation") {
      show(reply);
    } else {
      say(noteFor(reply), "error");
    }
  }

  open = { host, hasChanges, ask: askToClose };
  footer.append(status);
  document.documentElement.append(host);
  place();
  const field = lyricsField();
  if (field) {
    resized.observe(field);
  }
  window.addEventListener("resize", place);
  window.addEventListener("scroll", place, true);
  window.addEventListener("beforeunload", warnBeforeLeaving);
  document.addEventListener("input", onPageInput);
  // A change someone else made since the page loaded is noticed when saving.
  const { known } = options;
  if (known && known.source.translation?.text !== null) {
    show(known);
  } else {
    void load();
  }
}

function problemText(p: Problem): string {
  switch (p.kind) {
    case "above":
      return msg("translationAbove");
    case "missing":
      return msg("translationMissing", [p.name]);
    case "notInLyrics":
      return msg("translationNotInLyrics", [p.name]);
    case "twice":
      return msg("translationTwice", [p.name]);
    case "shortInAll":
      return p.count === 1
        ? msg("translationShortInAllOne")
        : msg("translationShortInAllMany", [String(p.count)]);
    case "tooManyInAll":
      return p.count === 1
        ? msg("translationTooManyInAllOne")
        : msg("translationTooManyInAllMany", [String(p.count)]);
    case "short":
      return p.count === 1
        ? msg("translationShortOne", [p.name])
        : msg("translationShortMany", [p.name, String(p.count)]);
    case "tooMany":
      return p.count === 1
        ? msg("translationTooManyOne", [p.name])
        : msg("translationTooManyMany", [p.name, String(p.count)]);
  }
}

const noteFor = (
  reply: Exclude<
    LoadTranslationReply | SaveTranslationReply,
    { kind: "translation" | "translationSaved" }
  >,
): string => {
  if (!chrome.runtime?.id) {
    return reloadText;
  }
  switch (reply.kind) {
    case "changed":
      return msg("translationChanged", [translationName]);
    case "notEditor":
      return msg("translationNotEditor");
    case "failed":
      return msg("translationFailed", [reply.error]);
    case "signedOut":
      return msg("translationSignIn");
  }
};
