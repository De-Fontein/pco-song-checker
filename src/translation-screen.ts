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
  rowsOf,
  translationName,
  translationText,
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
    song.textContent = `${source.title} (${source.arrangementName})`;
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

    const status = el("span", { className: "status" });
    status.setAttribute("role", "status");
    const save = button(
      msg("translationSave"),
      "primary",
      () => void saveNow(),
    );
    const downloadButton = button(msg("translationDownload"), "text", () =>
      download(bilingualFilename(source.title), bilingualText(rows)),
    );
    const cancel = button(
      msg(canEdit ? "translationCancel" : "translationClose"),
      "secondary",
      () => askToClose(),
    );
    const usual = [status, downloadButton, cancel, ...(canEdit ? [save] : [])];

    const setStatus = (text: string, look = "") => {
      status.className = `status ${look}`;
      status.textContent = text;
    };
    const showProgress = () => {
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
      const keep = button(msg("translationKeep"), "primary", () => {
        footer.replaceChildren(...usual);
        body.querySelector("input")?.focus();
      });
      footer.replaceChildren(
        el("span", {
          className: "status",
          textContent: msg("translationDiscardQuestion"),
        }),
        button(msg("translationDiscard"), "secondary", close),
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
      save.textContent = msg(busy ? "translationSaving" : "translationSave");
    };

    async function saveNow() {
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
      setStatus(noteFor(reply), "error");
      if (reply.kind === "changed") {
        options.onChanged();
        const copy = button(msg("translationCopy"), "secondary", () => {
          navigator.clipboard.writeText(translationText(rows)).then(
            () => (copy.textContent = msg("translationCopied")),
            (e) => setStatus(String(e), "error"),
          );
        });
        // Saving again would be refused again, so copying takes its place.
        save.replaceWith(copy);
        usual.splice(usual.indexOf(save), 1, copy);
      }
    }

    body.replaceChildren(
      ...rows.map((row) => sectionOf(row, canEdit, showProgress, setStatus)),
    );
    footer.replaceChildren(...usual);
    showProgress();
    const fields = [...body.querySelectorAll("input")];
    (fields.find((f) => !f.value) ?? fields[0] ?? cancel).focus();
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

// A line of the lyrics with the field for its Dutch, or the Dutch itself for people who can't edit songs.
function rowOf(
  english: string,
  block: string[],
  at: number,
  canEdit: boolean,
  onChange: () => void,
  onExtra: (count: number) => void,
) {
  const label = el("span", { textContent: english, lang: "en" });
  label.id = `line-${labels++}`;
  if (!canEdit) {
    const dutch = el("span", { textContent: block[at]!, lang: "nl" });
    return el("div", { className: "row" }, label, dutch);
  }
  const field = el("input", {
    type: "text",
    value: block[at]!,
    lang: "nl",
    spellcheck: true,
    autocomplete: "off",
  });
  field.setAttribute("aria-labelledby", label.id);
  field.addEventListener("input", () => {
    block[at] = field.value;
    onChange();
  });
  const fieldsFromHere = () => {
    const all = [
      ...field.closest(".body")!.querySelectorAll<HTMLInputElement>("input"),
    ];
    return all.slice(all.indexOf(field));
  };
  field.addEventListener("keydown", (e) => {
    // Not the Enter that picks a suggestion of an input method.
    if (e.key === "Enter" && !e.isComposing) {
      e.preventDefault();
      fieldsFromHere()[1]?.focus();
    }
  });
  // Several lines fill the fields below too, so a whole verse can be pasted at once.
  field.addEventListener("paste", (e) => {
    const lines = pastedLines(e.clipboardData?.getData("text") ?? "");
    if (lines.length < 2 || field.readOnly) {
      return;
    }
    e.preventDefault();
    const fields = fieldsFromHere().slice(0, lines.length);
    fields.forEach((f, i) => {
      f.value = lines[i]!;
      f.dispatchEvent(new Event("input"));
    });
    fields.at(-1)!.focus();
    if (lines.length > fields.length) {
      onExtra(lines.length - fields.length);
    }
  });
  return el("div", { className: "row" }, label, field);
}

function sectionOf(
  row: Row,
  canEdit: boolean,
  onChange: () => void,
  setStatus: (text: string, look?: string) => void,
) {
  const onExtra = (count: number) =>
    setStatus(msg("translationPasteExtra", [String(count)]), "error");
  const blocks = row.lyrics.map((lines, i) =>
    el(
      "div",
      { className: "block" },
      ...lines.map((line, k) =>
        rowOf(line, row.dutch[i]!, k, canEdit, onChange, onExtra),
      ),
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
