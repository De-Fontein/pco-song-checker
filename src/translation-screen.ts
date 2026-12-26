import css from "./translation.css";
import type {
  LoadTranslationReply,
  SaveTranslationReply,
} from "./background.ts";
import { ask } from "./ask.ts";
import { bilingualFilename } from "./propresenter/slides.ts";
import {
  bilingualText,
  lyricsSections,
  pastedLines,
  repeatsOf,
  rowsOf,
  songName,
  translationName,
  translationText,
  type Field,
  type Row,
} from "./rules/translation.ts";
import {
  el,
  msg,
  reloadText,
  sectionTitle,
  statusLabel,
  themedRoot,
} from "./ui.ts";

export const translationTag = "pco-song-checker-translation";

export type OpenTranslation = {
  songId: string;
  arrangementId: string;
  // The lyrics in PCS's editor, or null outside it: they must be saved before they are translated.
  typedLyrics: () => string | null;
  // What the page already loaded, so the screen opens at once; null when it has nothing yet.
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

export function openTranslation(options: OpenTranslation): void {
  if (document.querySelector(translationTag)) {
    return;
  }
  const host = document.createElement(translationTag);
  const root = themedRoot(host, css);
  const song = el("span", { className: "song" });
  const title = el("h2", { textContent: msg("translationTitle") });
  title.id = "title";
  const body = el("div", { className: "body" });
  const footer = el("footer");
  const dialog = el("dialog", {}, el("header", {}, title, song), body, footer);
  dialog.setAttribute("aria-labelledby", title.id);
  root.append(dialog);

  // PCS sees typing here as typing on its page, outside any field, and would take it for its own shortcuts.
  for (const type of ["keydown", "keyup", "keypress"]) {
    host.addEventListener(type, (e) => e.stopPropagation());
  }
  let hasChanges = () => false;
  const warnBeforeLeaving = (e: BeforeUnloadEvent) => {
    if (hasChanges()) {
      e.preventDefault();
    }
  };
  window.addEventListener("beforeunload", warnBeforeLeaving);
  const close = () => {
    window.removeEventListener("beforeunload", warnBeforeLeaving);
    dialog.close();
    host.remove();
  };
  let askToClose = close;
  // Escape is handled here, since the browser closes a dialog on the second Escape whatever its cancel event says.
  dialog.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      e.preventDefault();
      askToClose();
    }
  });
  dialog.addEventListener("cancel", (e) => {
    e.preventDefault();
    askToClose();
  });

  const showNote = (text: string, ...actions: HTMLButtonElement[]) => {
    body.replaceChildren(el("p", { textContent: text }));
    footer.replaceChildren(
      el("span", { className: "status" }),
      button(msg("translationClose"), "secondary", close),
      ...actions,
    );
    footer.querySelector("button")?.focus();
  };

  const isSaved = ({ source }: Loaded) => {
    const typed = options.typedLyrics();
    return typed === null || sameText(typed, source.chordChart);
  };

  async function load() {
    const { songId, arrangementId } = options;
    showNote(msg("checkLoading"));
    const reply = await ask({ type: "loadTranslation", songId, arrangementId });
    if (!host.isConnected) {
      return;
    }
    if (reply.kind !== "translation") {
      return showNote(noteFor(reply));
    }
    show(reply);
  }

  function show(loaded: Loaded) {
    const { source, canEdit } = loaded;
    song.textContent = songName(source.title, source.arrangementName);
    if (!isSaved(loaded)) {
      return showNote(
        msg("translationLyricsNotSaved"),
        button(msg("checkAgain"), "primary", () => void load()),
      );
    }
    if (source.translation?.text === null) {
      return showNote(msg("translationUnread", [translationName]));
    }
    if (!lyricsSections(source.chordChart).length) {
      return showNote(msg("translationNoLabels"));
    }
    if (!canEdit && !source.translation) {
      return showNote(msg("translationNone"));
    }
    edit(loaded, source.translation?.text ?? null);
  }

  function edit({ source, canEdit }: Loaded, before: string | null) {
    const rows = rowsOf(lyricsSections(source.chordChart), before);
    const atOpening = translationText(rows);
    hasChanges = () => canEdit && translationText(rows) !== atOpening;

    // Read now, like reloadText: after an extension update msg throws, and the text must still be saved from here.
    const texts = {
      save: msg("translationSave"),
      saving: msg("translationSaving"),
      copied: msg("translationCopied"),
      discardQuestion: msg("translationDiscardQuestion"),
      discard: msg("translationDiscard"),
      keep: msg("translationKeep"),
    };
    const status = el("span", { className: "status" });
    status.setAttribute("role", "status");
    const save = button(texts.save, "primary", () => void saveNow());
    const downloadButton = button(msg("translationDownload"), "text", () =>
      download(bilingualFilename(source.title), bilingualText(rows)),
    );
    const cancel = button(
      msg(canEdit ? "translationCancel" : "translationClose"),
      "secondary",
      () => askToClose(),
    );
    const usual = [status, downloadButton, cancel, ...(canEdit ? [save] : [])];

    const copy = button(msg("translationCopy"), "secondary", () => {
      navigator.clipboard.writeText(translationText(rows)).then(
        () => (copy.textContent = texts.copied),
        (e) => setStatus(String(e), "error"),
      );
    });

    const setStatus = (text: string, look = "") => {
      status.className = `status ${look}`;
      status.textContent = text;
    };
    const showProgress = () => {
      if (!chrome.runtime?.id) {
        return notSaved(reloadText);
      }
      const lines = rows.flatMap((row) => row.dutch.flat());
      const done = lines.filter((line) => line.trim()).length;
      const complete = done === lines.length;
      setStatus(
        msg("translationCount", [String(done), String(lines.length)]),
        complete ? "done" : "",
      );
      // Leftover lines aren't in the file being written, so dropping them is a change too.
      save.disabled = !done || translationText(rows) === before;
      downloadButton.hidden = !complete || rows.some((r) => r.leftover.length);
    };

    askToClose = () => {
      if (!hasChanges()) {
        return close();
      }
      const keep = button(texts.keep, "primary", () => {
        footer.replaceChildren(...usual);
        body.querySelector("input")?.focus();
      });
      footer.replaceChildren(
        el("span", {
          className: "status",
          textContent: texts.discardQuestion,
        }),
        button(texts.discard, "secondary", close),
        keep,
      );
      keep.focus();
    };

    const setBusy = (busy: boolean) => {
      for (const field of body.querySelectorAll("input")) {
        field.readOnly = busy;
      }
      cancel.disabled = busy;
      save.disabled = busy;
      save.classList.toggle("busy", busy);
      save.textContent = busy ? texts.saving : texts.save;
    };

    // Whatever went wrong, the text can be taken along before closing.
    const notSaved = (reason: string) => {
      if (!usual.includes(copy)) {
        usual.splice(usual.indexOf(cancel) + 1, 0, copy);
        footer.replaceChildren(...usual);
      }
      setStatus(reason, "error");
    };

    async function saveNow() {
      if (!chrome.runtime?.id) {
        return notSaved(reloadText);
      }
      const { songId, arrangementId } = options;
      const text = translationText(rows);
      const leave = askToClose;
      askToClose = () => {};
      setBusy(true);
      const reply = await ask({
        type: "saveTranslation",
        songId,
        arrangementId,
        text,
        before,
      });
      askToClose = leave;
      if (reply.kind === "translationSaved") {
        close();
        return options.onSaved(text);
      }
      setBusy(false);
      notSaved(noteFor(reply));
      if (reply.kind === "changed") {
        options.onChanged();
        // Saving again would be refused again.
        usual.splice(usual.indexOf(save), 1);
        save.remove();
      }
    }

    const fields: LineField[] = [];
    body.replaceChildren(
      ...rows.map((row) =>
        sectionOf(row, (english, block, at) =>
          canEdit
            ? fieldRow({ english, block, at, fields, showProgress, setStatus })
            : textRow(english, block[at]!),
        ),
      ),
    );
    footer.replaceChildren(...usual);
    showProgress();
    const inputs = fields.map((f) => f.input);
    (inputs.find((input) => !input.value) ?? inputs[0] ?? cancel).focus();
  }

  document.documentElement.append(host);
  dialog.showModal();
  // A change someone else made since the page loaded is noticed when saving.
  const { known } = options;
  if (known && isSaved(known) && known.source.translation?.text !== null) {
    show(known);
  } else {
    void load();
  }
}

const noteFor = (
  reply: Exclude<
    LoadTranslationReply | SaveTranslationReply,
    { kind: "translation" | "translationSaved" }
  >,
): string => {
  switch (reply.kind) {
    case "changed":
      return msg("translationChanged", [translationName]);
    case "notEditor":
      return msg("translationNotEditor");
    case "failed":
      return chrome.runtime?.id
        ? msg("translationFailed", [reply.error])
        : reloadText;
    case "signedOut":
      return msg("translationSignIn");
  }
};

function leftoverOf(lines: string[]) {
  return el(
    "div",
    { className: "leftover" },
    el(
      "p",
      {},
      statusLabel("warning"),
      el("span", { textContent: msg("translationLeftover") }),
    ),
    el(
      "ul",
      {},
      ...lines.map((line) => el("li", { textContent: line, lang: "nl" })),
    ),
  );
}

let labels = 0;
function labelOf(english: string) {
  const label = el("span", { textContent: english, lang: "en" });
  label.id = `line-${labels++}`;
  return label;
}

// For people who can't edit songs.
const textRow = (english: string, dutch: string) =>
  el(
    "div",
    { className: "row" },
    labelOf(english),
    el("span", { textContent: dutch, lang: "nl" }),
  );

interface LineField extends Field<LineField> {
  input: HTMLInputElement;
  set: (dutch: string, copyOf: LineField | null) => void;
}

// A line of the lyrics with the field for its Dutch.
function fieldRow(line: {
  english: string;
  // The Dutch block the line is in, and where: what is typed goes in there.
  block: string[];
  at: number;
  // Every field of the screen, in order; this one is added.
  fields: LineField[];
  showProgress: () => void;
  setStatus: (text: string, look?: string) => void;
}) {
  const { english, block, at, fields, showProgress, setStatus } = line;
  const label = labelOf(english);
  const input = el("input", {
    type: "text",
    value: block[at]!,
    lang: "nl",
    spellcheck: true,
    autocomplete: "off",
  });
  input.setAttribute("aria-labelledby", label.id);
  const hint = el("span", {
    className: "copied",
    textContent: msg("translationCopiedLine"),
    hidden: true,
  });
  hint.id = `${label.id}-copied`;
  const field: LineField = {
    english,
    dutch: block[at]!,
    copyOf: null,
    input,
    set: (dutch, copyOf) => {
      if (input.value !== dutch) {
        input.value = dutch;
      }
      field.dutch = dutch;
      block[at] = dutch;
      // Emptied along with the line it was copied from, it is an ordinary empty field again.
      field.copyOf = dutch.trim() ? copyOf : null;
      hint.hidden = !field.copyOf;
      if (field.copyOf) {
        input.setAttribute("aria-describedby", hint.id);
      } else {
        input.removeAttribute("aria-describedby");
      }
    },
  };
  fields.push(field);
  const copyToRepeats = (from: LineField) => {
    for (const repeat of repeatsOf(fields, from)) {
      repeat.set(from.dutch, from);
    }
  };
  const fieldsFromHere = () => fields.slice(fields.indexOf(field));

  input.addEventListener("input", () => {
    field.set(input.value, null);
    showProgress();
  });
  // Fires when someone leaves a field they changed, so half a word is never copied.
  input.addEventListener("change", () => {
    copyToRepeats(field);
    showProgress();
  });
  input.addEventListener("keydown", (e) => {
    // Not the Enter that picks a suggestion of an input method.
    if (e.key === "Enter" && !e.isComposing) {
      e.preventDefault();
      fieldsFromHere()[1]?.input.focus();
    }
  });
  // Several lines fill the fields below too, so a whole verse can be pasted at once.
  input.addEventListener("paste", (e) => {
    const lines = pastedLines(e.clipboardData?.getData("text") ?? "");
    if (lines.length < 2 || input.readOnly) {
      return;
    }
    e.preventDefault();
    const filled = fieldsFromHere().slice(0, lines.length);
    filled.forEach((f, i) => f.set(lines[i]!, null));
    filled.forEach(copyToRepeats);
    filled.at(-1)!.input.focus();
    showProgress();
    const extra = lines.length - filled.length;
    if (extra > 0 && chrome.runtime?.id) {
      setStatus(msg("translationPasteExtra", [String(extra)]), "error");
    }
  });
  return el(
    "div",
    { className: "row" },
    label,
    el("div", { className: "field" }, input, hint),
  );
}

function sectionOf(
  row: Row,
  rowFor: (english: string, block: string[], at: number) => HTMLElement,
) {
  const blocks = row.lyrics.map((lines, i) =>
    el(
      "div",
      { className: "block" },
      ...lines.map((line, k) => rowFor(line, row.dutch[i]!, k)),
    ),
  );
  const nothing = el("p", {
    className: "quiet",
    textContent: msg("translationNothing"),
  });
  return el(
    "section",
    {},
    ...(row.name ? [sectionTitle(row.name, 0)] : []),
    ...(blocks.length || row.gone ? blocks : [nothing]),
    ...(row.leftover.length ? [leftoverOf(row.leftover)] : []),
  );
}
