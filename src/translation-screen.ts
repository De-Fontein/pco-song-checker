import css from "./translation.css";
import type {
  LoadTranslationReply,
  SaveTranslationReply,
} from "./background.ts";
import { ask } from "./ask.ts";
import { bilingualFilename } from "./propresenter/slides.ts";
import {
  allText,
  bilingualText,
  lyricsSections,
  matchedSheet,
  sheetOf,
  songName,
  translationName,
  translationText,
} from "./rules/translation.ts";
import {
  pasteView,
  progressOf,
  sheetTexts,
  sheetView,
} from "./translation-sheet.ts";
import { el, msg, reloadText, statusIcon, themedRoot } from "./ui.ts";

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
  const headerAction = el("span", { className: "action" });
  const header = el("header", {}, title, song, headerAction);
  const columnNames = el("div", { className: "column-names", hidden: true });
  const body = el("div", { className: "body" });
  const footer = el("footer");
  const dialog = el("dialog", {}, header, columnNames, body, footer);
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
    dialog.classList.toggle("read-only", !canEdit);
    const lyrics = lyricsSections(source.chordChart);
    let sheet = sheetOf(lyrics, before);
    // The pasted text, and whether its field is on the screen instead of the sheet.
    let raw = "";
    let pasting = false;
    const content = () => JSON.stringify(sheet.sections.map((s) => s.lines));
    const atOpening = content();
    hasChanges = () =>
      canEdit && (content() !== atOpening || (pasting && raw.trim() !== ""));

    // Read now, like reloadText: after an extension update msg throws, and the text must still be saved from here.
    const texts = {
      ...sheetTexts(),
      save: msg("translationSave"),
      saving: msg("translationSaving"),
      copiedText: msg("translationCopied"),
      discardQuestion: msg("translationDiscardQuestion"),
      discard: msg("translationDiscard"),
      keep: msg("translationKeep"),
    };
    const status = el("span", { className: "status" });
    status.setAttribute("role", "status");
    // Stays the same button: one replaced between the press and the release of the mouse gets no click.
    const notUsed = button("", "text", () =>
      body.querySelector(".unused")?.scrollIntoView({ block: "nearest" }),
    );
    const progress = el("div", { className: "progress" }, status, notUsed);
    const save = button(texts.save, "primary", () => void saveNow());
    const downloadButton = button(msg("translationDownload"), "text", () =>
      download(bilingualFilename(source.title), bilingualText(sheet.sections)),
    );
    const cancel = button(
      msg(canEdit ? "translationCancel" : "translationClose"),
      "secondary",
      () => askToClose(),
    );
    const match = button(msg("translationMatch"), "primary", () => matchNow());
    const back = button(msg("translationBack"), "secondary", () => {
      raw = "";
      showSheet();
    });
    const pasteOther = button(msg("translationPasteOther"), "text", () => {
      raw = "";
      showPaste();
    });
    columnNames.replaceChildren(
      el("b", { textContent: texts.english }),
      el(
        "span",
        {},
        el("b", { textContent: texts.dutch }),
        ...(canEdit ? [` ${texts.hint}`] : []),
      ),
    );
    const usual = [
      progress,
      downloadButton,
      cancel,
      ...(canEdit ? [save] : []),
    ];
    const showFooter = () =>
      footer.replaceChildren(
        ...(pasting ? [progress, hasSheet() ? back : cancel, match] : usual),
      );
    const hasSheet = () =>
      before !== null || sheet.sections.some((s) => s.lines.length);

    const copy = button(msg("translationCopy"), "secondary", () => {
      navigator.clipboard.writeText(allText(sheet)).then(
        () => (copy.textContent = texts.copiedText),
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
      const { total, missing, extra, changed, unused } = progressOf(sheet);
      const complete = !missing && !extra;
      const count = (name: string, n: number) =>
        n ? [msg(name, [String(n)])] : [];
      const text =
        missing === total && !extra
          ? msg("translationToDo", [String(total)])
          : complete
            ? msg(changed ? "translationCheckChanges" : "translationComplete")
            : [
                ...count("translationMissing", missing),
                ...count("translationExtra", extra),
              ].join(" · ");
      setStatus("");
      status.append(
        el(
          "span",
          { className: "now" },
          ...(complete ? [statusIcon("pass")] : []),
          ...(extra ? [statusIcon("warning")] : []),
          el("span", { textContent: text }),
        ),
      );
      notUsed.hidden = !unused;
      notUsed.textContent = msg("translationNotUsedCount", [String(unused)]);
      // Lines without a place aren't in the file being written, so dropping them is a change too.
      save.disabled =
        missing === total || translationText(sheet.sections) === before;
      downloadButton.hidden = !complete;
    };

    function showSheet() {
      pasting = false;
      columnNames.hidden = false;
      headerAction.replaceChildren(...(canEdit ? [pasteOther] : []));
      body.replaceChildren(
        sheetView({ sheet, canEdit, texts, onChange: showProgress }),
      );
      body.scrollTop = 0;
      showFooter();
      showProgress();
      focusField();
    }
    function showPaste() {
      pasting = true;
      columnNames.hidden = true;
      headerAction.replaceChildren();
      setStatus("");
      notUsed.hidden = true;
      match.disabled = !raw.trim();
      body.replaceChildren(
        pasteView({
          lyrics: sheet.sections,
          raw,
          texts,
          onInput: (text) => {
            raw = text;
            match.disabled = !raw.trim();
          },
          onMatch: matchNow,
          onType: () => {
            raw = "";
            showSheet();
          },
        }),
      );
      showFooter();
      focusField();
    }
    function matchNow() {
      sheet = matchedSheet(lyrics, raw);
      showSheet();
    }
    const focusField = () => {
      const field = body.querySelector("textarea");
      (canEdit && field ? field : cancel).focus();
      field?.setSelectionRange(0, 0);
    };

    askToClose = () => {
      if (!hasChanges()) {
        return close();
      }
      const keep = button(texts.keep, "primary", () => {
        showFooter();
        body.querySelector("textarea")?.focus();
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
      // Also the pickers and the Undo buttons.
      body.inert = busy;
      headerAction.inert = busy;
      cancel.disabled = busy;
      save.disabled = busy;
      save.classList.toggle("busy", busy);
      save.textContent = busy ? texts.saving : texts.save;
    };

    // Whatever went wrong, the text can be taken along before closing.
    const notSaved = (reason: string) => {
      if (!usual.includes(copy)) {
        usual.splice(usual.indexOf(cancel) + 1, 0, copy);
        showFooter();
      }
      setStatus(reason, "error");
    };

    async function saveNow() {
      if (!chrome.runtime?.id) {
        return notSaved(reloadText);
      }
      const { songId, arrangementId } = options;
      const text = translationText(sheet.sections);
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

    if (canEdit && before === null) {
      showPaste();
    } else {
      showSheet();
    }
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
