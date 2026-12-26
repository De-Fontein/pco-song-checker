import css from "./panel.css";
import type { Reply } from "./background.ts";
import { accountButtons } from "./account.ts";
import { ask } from "./ask.ts";
import { clearMarks, replaceText, selectMark, showMarks } from "./marks.ts";
import { asksForTranslation, pageFromUrl, translationUrl } from "./page.ts";
import { fixableFindings, type Fixable } from "./rules/changes.ts";
import { checkSong, statusOf, summarize } from "./rules/check.ts";
import { fixes, fixHeaders } from "./rules/fixes.ts";
import { defaults } from "./rules/settings.ts";
import type { RuleId } from "./rules/severity.ts";
import { taalOf } from "./rules/song.ts";
import type { Finding, Song, Status } from "./rules/types.ts";
import { watchPlanPage } from "./plan-page.ts";
import { signInFrom } from "./sign-in.ts";
import { leaveTranslation, openTranslation } from "./translation-box.ts";
import {
  loadSettings,
  onSettingsChange,
  type SavedSettings,
} from "./saved-settings.ts";
import {
  actionIcon,
  countsLabel,
  el,
  msg,
  sectionTitle,
  statusIcon,
  statusLabel,
  themedRoot,
  reloadText,
} from "./ui.ts";

// The button uses PCS's own button classes, so it lives in the page (slotted); the menu lives in the shadow root.
// After an update Firefox runs the new script in open tabs next to the old, dead copy, whose elements would stay.
// Only a translation that isn't saved does stay, so its text can still be copied.
for (const old of document.querySelectorAll(
  "pco-song-checker, pco-song-checker-marks, pco-song-checker-card, pco-song-checker-translation:not([data-changed])",
)) {
  old.remove();
}
const host = document.createElement("pco-song-checker");
const root = themedRoot(host, css);
const button = el("button", {
  type: "button",
  className:
    "tds-btn tds-btn--secondary-page-header tds-btn--dropdown tds-btn--suffix",
});
button.style.whiteSpace = "nowrap";
button.setAttribute("aria-haspopup", "true");
button.setAttribute("aria-expanded", "false");
host.append(button);
// Only in the editor of an English song. Named after what it opens, like PCS's own buttons there.
const translationButton = el("button", {
  type: "button",
  className: "tds-btn tds-btn--secondary-page-header",
  textContent: msg("translation"),
  onclick: () => {
    if (page?.arrangementId) {
      showTranslation(page.arrangementId);
    }
  },
});
translationButton.style.marginInlineEnd = "12px";
const menu = el("div", { className: "menu pcsc-popover", hidden: true });
root.append(el("slot"), menu);

// A sign-in answer is never stored here; render shows it as loading, since a load follows it at once.
let state: Reply | { kind: "loading" } = { kind: "loading" };
let page = pageFromUrl(location.href);
// The severities chosen on the settings page. No song is shown before they are in.
let chosen: SavedSettings = { settings: defaults, failed: false };
const settingsLoaded = loadSettings().then((saved) => {
  chosen = saved;
});
// The lyrics editor's text box, or null on any other page.
const editor = () =>
  page?.editor
    ? document.querySelector<HTMLTextAreaElement>(
        "textarea#arrangement_chord_chart",
      )
    : null;

// Arrangements whose translation someone else changed after this page loaded it.
const changedElsewhere = new Set<string>();

function knownTranslation(songId: string, arrangementId: string) {
  if (
    state.kind !== "loaded" ||
    state.song.id !== songId ||
    changedElsewhere.has(arrangementId)
  ) {
    return null;
  }
  const a = state.song.arrangements.find((x) => x.id === arrangementId);
  return a
    ? {
        kind: "translation" as const,
        source: {
          title: state.song.title,
          arrangementName: a.name,
          chordChart: a.chordChart,
          translation: a.translation,
        },
        canEdit: state.canEdit,
      }
    : null;
}

// The song as it is after a save: loading it all again takes dozens of calls.
const withTranslation = (song: Song, arrangementId: string, text: string) => ({
  ...song,
  arrangements: song.arrangements.map((a) =>
    a.id === arrangementId ? { ...a, translation: { text } } : a,
  ),
});

// Translations saved since the running check started, whose answer can still have the old ones.
const savedWhileChecking = new Map<string, string>();

function showTranslation(arrangementId: string) {
  const songId = page?.songId;
  if (!songId) {
    return;
  }
  toggle(false);
  openTranslation({
    songId,
    arrangementId,
    lyricsField: editor,
    known: knownTranslation(songId, arrangementId),
    onChanged: () => changedElsewhere.add(arrangementId),
    onSaved: (text) => {
      changedElsewhere.delete(arrangementId);
      savedWhileChecking.set(arrangementId, text);
      if (state.kind === "loaded" && state.song.id === songId) {
        state = {
          ...state,
          song: withTranslation(state.song, arrangementId, text),
        };
        render();
      }
    },
  });
}

// What the Dutch box solves. The editor opens it here; other pages open the editor in a new tab.
const translationRules = new Set<RuleId>([
  "ruleBilingualFile",
  "ruleBilingualHeaders",
  "ruleBilingualPairs",
  "ruleBilingualUnfinished",
  "ruleBilingualUntranslated",
  "ruleBilingualBlankLines",
]);
function translationLink(f: Finding, arrangementId: string | null) {
  const songId = page?.songId;
  if (
    !songId ||
    !arrangementId ||
    !translationRules.has(f.rule) ||
    state.kind !== "loaded" ||
    !state.canEdit
  ) {
    return [];
  }
  if (editor()) {
    const open = el("button", {
      type: "button",
      className: "pcsc-btn pcsc-btn-soft",
      textContent: msg("translation"),
      onclick: (e) => {
        e.preventDefault(); // not the summary's own click, which opens the row
        showTranslation(arrangementId);
      },
    });
    return [open];
  }
  const link = el(
    "a",
    {
      className: "pcsc-btn pcsc-btn-soft",
      href: translationUrl(songId, arrangementId),
      target: "_blank",
      rel: "noopener",
    },
    msg("translation"),
    actionIcon("externalLink"),
  );
  return [link];
}

function setButton(status: Status | null, label: string) {
  // PCS's own caret from the Actions button, so both buttons match.
  const caret =
    document
      .querySelector(
        ".tds-page-header__actions > :not(pco-song-checker) svg.suffix",
      )
      ?.cloneNode(true) ?? el("span", { textContent: " ▾" });
  button.replaceChildren(label, caret);
  if (status) {
    // The label already says the status, so the icon is hidden from screen readers.
    const icon = statusIcon(status);
    icon.style.marginInlineEnd = "8px";
    button.prepend(icon);
  }
}

// PCS keeps showing the values it loaded, so after an API fix the panel says a refresh shows the change.
// Cleared when the page changes, since that loads PCS's fresh values.
let savedFix = false;
// The API fixes clicked and not answered yet. The menu is rebuilt when an earlier fix answers, so a button
// clicked meanwhile keeps showing "Fixing…" from here rather than from the old button element.
const fixing = new Set<string>();
// Fixes PCO refused, with the reason, so the rebuilt button still says so.
const notFixed = new Map<string, string>();
const fixKey = (rule: string, arrangementId: string | null) =>
  `${rule}|${arrangementId ?? ""}`;
// A sequence rename after a header fix in the editor that PCO refused; the sequence then needs a person.
let sequenceError: string | null = null;

// Which mark of each rule a click in the menu selected last, so the next click moves on to the next one.
const picked = new Map<string, number>();

// New lyrics can need another translation too, which only a person can tell.
function explanationOf(f: Finding, arrangementId: string | null): string {
  const translated =
    state.kind === "loaded" &&
    taalOf(state.song) === "en" &&
    state.song.arrangements.some(
      (a) => a.id === arrangementId && a.translation,
    );
  return f.rule === "ruleSlidesOutdated" && translated
    ? `${msg(f.rule)} ${msg("translationStillFits")}`
    : msg(f.rule);
}

// People who can't edit songs don't get PCS's editor, so they view the translation from the panel.
function viewTranslation(song: Song, arrangementId: string | null) {
  const translated = song.arrangements.some(
    (a) => a.id === arrangementId && a.translation,
  );
  if (!arrangementId || !translated || taalOf(song) !== "en") {
    return [];
  }
  const view = el("button", {
    type: "button",
    className: "pcsc-btn pcsc-btn-text view-translation",
    textContent: msg("translation"),
    onclick: () => showTranslation(arrangementId),
  });
  return [view];
}

// arrangementId: the arrangement the finding belongs to, or null for a finding on the song.
function findingRow(
  f: Finding,
  arrangementId: string | null,
  fixable: Fixable[],
) {
  const count =
    f.details && f.details.length > 1 ? ` (${f.details.length})` : "";
  const more = el(
    "div",
    { className: "more" },
    explanationOf(f, arrangementId),
  );
  if (f.details?.length) {
    more.append(
      el("ul", {}, ...f.details.map((d) => el("li", { textContent: d }))),
    );
  }
  const summary = el(
    "summary",
    { className: "pcsc-finding" },
    statusLabel(f.status),
    el("span", { className: "title" }, msg(`${f.rule}Title`) + count),
  );
  const typing = fixOf(f);
  const api = typing ? undefined : apiFixOf(f, arrangementId, fixable);
  if (typing || api) {
    const key = fixKey(f.rule, arrangementId);
    const inProgress = fixing.has(key);
    const refused = notFixed.get(key);
    const label = inProgress ? "fixing" : refused ? "fixNotDone" : "fix";
    const fixButton: HTMLButtonElement = el("button", {
      type: "button",
      className: "pcsc-btn pcsc-btn-soft",
      textContent: msg(label),
      title: refused ? msg("fixFailed", [refused]) : "",
      disabled: inProgress,
      onclick: (e) => {
        e.preventDefault(); // not the summary's own click: that opens the row and selects a mark
        e.stopPropagation();
        if (typing) {
          typing();
        } else {
          void api!(fixButton);
        }
      },
    });
    summary.append(fixButton);
  }
  summary.append(...translationLink(f, arrangementId));
  const marks = editor() ? (f.marks ?? []) : [];
  if (marks.length) {
    summary.addEventListener("click", () => {
      const next = ((picked.get(f.rule) ?? -1) + 1) % marks.length;
      picked.set(f.rule, next);
      selectMark(marks[next]!);
    });
  }
  return el("details", {}, summary, more);
}

// In the editor the lyrics and the original key are checked as they are on screen, before PCS has saved them.
function asOnScreen(song: Song): Song {
  const text = editor();
  const key = document.querySelector<HTMLSelectElement>(
    'select[name="arrangement[chord_chart_key]"]',
  );
  if (!text) {
    return song;
  }
  return {
    ...song,
    arrangements: song.arrangements.map((a) =>
      a.id === page?.arrangementId
        ? {
            ...a,
            chordChart: text.value,
            chordChartKey: key?.value ?? a.chordChartKey,
          }
        : a,
    ),
  };
}

// Fixes only in the editor, where they work like typing. They run on the text as it is at the click, since the
// user may have typed after the last check.
function fixOf(f: Finding) {
  const fix = fixes[f.rule];
  if (!fix || f.status === "pass" || !editor() || state.kind !== "loaded") {
    return undefined;
  }
  const song = state.song;
  return () => {
    const text = editor();
    const fresh = summarize(
      checkSong(asOnScreen(song), chosen.settings),
      page?.arrangementId,
    ).arrangements[0]?.findings.find((x) => x.rule === f.rule);
    if (text && fresh && fresh.status !== "pass") {
      const oldChart = text.value;
      replaceText(fix(oldChart, fresh, chosen.settings));
      renameSequenceAfter(f.rule, oldChart);
    }
    render();
  };
}

// The sequence lives outside the editor, so a header fix renames it through the API. Not awaited: typing and
// PCS's own save never wait for it.
function renameSequenceAfter(rule: RuleId, oldChart: string) {
  const songId = page?.songId;
  const arrangementId = page?.arrangementId;
  if (
    fixes[rule] !== fixHeaders ||
    !songId ||
    !arrangementId ||
    state.kind !== "loaded" ||
    !state.canEdit
  ) {
    return;
  }
  void ask({ type: "renameSequence", songId, arrangementId, oldChart }).then(
    (res) => {
      if (songId !== page?.songId) {
        return;
      }
      if (res.kind === "failed") {
        sequenceError = msg("sequenceRenameFailed", [res.error]);
      } else if (res.kind === "loaded") {
        state = res;
      }
      render();
    },
  );
}

// Fixes through the PCO API, for what the editor can't reach or outside the editor. In the editor the lyrics
// fixes stay typing fixes, so Ctrl+Z still undoes them.
function apiFixOf(
  f: Finding,
  arrangementId: string | null,
  fixable: Fixable[],
) {
  const songId = page?.songId;
  const hasFix = fixable.some(
    (x) => x.rule === f.rule && x.arrangementId === arrangementId,
  );
  if (!songId || !hasFix || (editor() && fixes[f.rule])) {
    return undefined;
  }
  // The click only changes its own button: rebuilding the menu now would fold up the rows the user opened.
  return async (button: HTMLButtonElement) => {
    const key = fixKey(f.rule, arrangementId);
    fixing.add(key);
    notFixed.delete(key);
    button.disabled = true;
    button.textContent = msg("fixing");
    button.title = "";
    const res = await ask({ type: "fix", songId, arrangementId, rule: f.rule });
    fixing.delete(key);
    if (songId !== page?.songId) {
      return;
    }
    if (res.kind === "failed") {
      // Visible on the button itself; the reason is in its tooltip, so a retry is one click away.
      notFixed.set(key, res.error);
    } else {
      savedFix = res.kind === "loaded" && res.saved;
      state = res;
    }
    render();
  };
}

function placeTranslationButton() {
  const shown =
    !!page?.editor && state.kind === "loaded" && taalOf(state.song) === "en";
  if (shown) {
    button.before(translationButton);
  } else {
    translationButton.remove();
  }
}

function render() {
  placeTranslationButton();
  if (!chrome.runtime?.id) {
    return showOnly(reloadText);
  }
  switch (state.kind) {
    case "loading":
    case "signedIn":
      return showOnly(msg("checkLoading"));
    case "signedOut":
      return showOnly(msg("checkSignIn"));
    case "failed":
      clearMarks();
      setButton(null, msg("checkFailed"));
      return menu.replaceChildren(
        el("p", {
          className: "note error",
          textContent: msg("checkError", [state.error]),
        }),
        footer(),
      );
    case "loaded":
      return showReport(state.song, state.canEdit);
  }
}

// Only a label on the button: no marks or findings of the previous song while this one loads.
function showOnly(label: string) {
  clearMarks();
  menu.replaceChildren();
  setButton(null, label);
}

function footer(ccliNumber: number | null = null) {
  const f = el(
    "div",
    { className: "pcsc-actions" },
    el(
      "button",
      {
        type: "button",
        className: "pcsc-btn pcsc-btn-text again",
        onclick: () => load(),
      },
      actionIcon("refresh"),
      msg("checkAgain"),
    ),
  );
  if (ccliNumber) {
    f.append(
      el(
        "a",
        {
          className: "pcsc-btn pcsc-btn-text",
          href: `https://songselect.ccli.com/songs/${ccliNumber}`,
          target: "_blank",
          rel: "noopener",
        },
        msg("checkSongSelect"),
        actionIcon("externalLink"),
      ),
    );
  }
  f.append(
    accountButtons({
      settingsOpened: () => toggle(false),
      signOut: () => void signOut(),
    }),
  );
  return f;
}

const notPassed = (findings: Finding[]) =>
  findings.filter((f) => f.status !== "pass");

function passedLine(findings: Finding[]) {
  const passed = findings.filter((f) => f.status === "pass").length;
  if (!passed) {
    return [];
  }
  return [
    el(
      "div",
      { className: "pcsc-passed" },
      statusIcon("pass"),
      msg("checkPassed", [String(passed)]),
    ),
  ];
}

// The next sign-in picks up whichever PCO account the browser is signed in to, so this is how to switch accounts.
async function signOut() {
  toggle(false);
  state = await ask({ type: "signOut" });
  render();
}

function showReport(saved: Song, canEdit: boolean) {
  // An API fix starts from what PCO has, not from what is typed in the editor.
  const fixable = canEdit ? fixableFindings(saved, chosen.settings) : [];
  const { song, arrangements, errors, warnings } = summarize(
    checkSong(asOnScreen(saved), chosen.settings),
    page?.arrangementId,
  );
  const inLyrics = (f: Finding) => !!f.marks?.length;
  const text = editor();
  const marked = text
    ? arrangements.flatMap((a) => a.findings.filter(inLyrics))
    : [];
  if (text) {
    showMarks(text, marked, (f) => ({
      title: msg(`${f.rule}Title`),
      text: msg(f.rule),
      fix: fixOf(f),
    }));
  } else {
    clearMarks();
  }
  const shown = [
    ...(text
      ? [
          {
            title: msg("checkInLyrics"),
            id: page?.arrangementId ?? null,
            findings: marked,
          },
        ]
      : []),
    { title: msg("checkSong"), id: null, findings: song },
    ...arrangements.map((a) => ({
      title: a.name,
      id: a.id,
      findings: text ? a.findings.filter((f) => !inLyrics(f)) : a.findings,
    })),
  ];
  setButton(statusOf({ errors, warnings }), countsLabel(errors, warnings));
  // The editor shows none of what an API fix changes, so the note only belongs on the song and arrangement pages.
  const note = [
    ...(chosen.failed
      ? [
          el("p", {
            className: "note error",
            textContent: msg("settingsNotLoaded"),
          }),
        ]
      : []),
    ...(savedFix && !text
      ? [
          el("p", {
            className: "note saved",
            textContent: msg("fixSavedRefresh"),
          }),
        ]
      : []),
    ...(sequenceError
      ? [el("p", { className: "note error", textContent: sequenceError })]
      : []),
  ];
  menu.replaceChildren(
    ...note,
    ...shown.map((g) =>
      el(
        "div",
        { className: "pcsc-section" },
        sectionTitle(g.title, notPassed(g.findings).length, {
          error: g.findings.some((f) => f.status === "error"),
        }),
        ...notPassed(g.findings).map((f) => findingRow(f, g.id, fixable)),
        ...passedLine(g.findings),
        ...(canEdit || text ? [] : viewTranslation(saved, g.id)),
      ),
    ),
    footer(saved.ccliNumber),
  );
}

// The song being checked now, so opening the menu during a check doesn't start a second one.
let checking: string | null = null;

async function load() {
  const songId = page?.songId;
  if (!songId || checking === songId) {
    return;
  }
  checking = songId;
  // A recheck of the song on screen keeps its report until the new one is in, so the list doesn't flicker.
  const recheck = state.kind === "loaded" && state.song.id === songId;
  const again = menu.querySelector<HTMLButtonElement>("button.again");
  const showChecking = (busy: boolean) => {
    if (again) {
      again.disabled = busy;
      again.replaceChildren(
        actionIcon("refresh"),
        msg(busy ? "checkLoading" : "checkAgain"),
      );
    }
  };
  if (recheck) {
    showChecking(true);
  } else {
    state = { kind: "loading" };
    render();
  }
  savedWhileChecking.clear();
  const res = await ask({ type: "loadSong", songId });
  if (res.kind === "loaded") {
    for (const [arrangementId, text] of savedWhileChecking) {
      res.song = withTranslation(res.song, arrangementId, text);
    }
  }
  await settingsLoaded;
  if (checking === songId) {
    checking = null;
  }
  if (songId !== page?.songId) {
    return;
  } // the user moved on to another song meanwhile
  // Rebuilding an unchanged report would only fold up the finding the user just opened.
  if (recheck && JSON.stringify(res) === JSON.stringify(state)) {
    showChecking(false);
    return;
  }
  state = res;
  render();
}

// Once per link: the address loses its hash, so a refresh doesn't open the box again.
function openFromLink() {
  if (!page?.arrangementId || !asksForTranslation(location.href)) {
    return;
  }
  history.replaceState(history.state, "", location.pathname + location.search);
  lastUrl = location.href;
  showTranslation(page.arrangementId);
}

function toggle(open = menu.hidden) {
  menu.hidden = !open;
  button.setAttribute("aria-expanded", String(open));
}

button.addEventListener("click", async () => {
  if (state.kind !== "signedOut") {
    const opening = menu.hidden;
    toggle();
    // PCS saves edits like BPM or a key without telling the page, so opening the menu checks again.
    if (opening) {
      void load();
    }
    return;
  }
  if (await signInFrom(button)) {
    void load();
  }
});
document.addEventListener("click", (e) => {
  if (!e.composedPath().includes(host)) {
    toggle(false);
  }
});
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") {
    toggle(false);
  }
});

// Next to PCS's Actions button; viewers get no Actions, so then at the right of the title bar.
// In the editor, left of "Create PDFs", found through the Back link to the arrangement. Without a header, floating.
function headerSpots() {
  return {
    actions: document.querySelector(".tds-page-header__actions"),
    titleBar: document.querySelector(".tds-page-header__title-bar"),
    editorBar: page?.editor
      ? document.querySelector(
          `a[href="/songs/${page.songId}/arrangements/${page.arrangementId}"]`,
        )?.nextElementSibling
      : null,
  };
}
const hasHeader = () => Object.values(headerSpots()).some(Boolean);

function place() {
  const { actions, titleBar, editorBar } = headerSpots();
  host.classList.toggle("floating", !actions && !titleBar && !editorBar);
  host.classList.toggle("pcsc-editor", !!editorBar);
  if (editorBar) {
    editorBar.prepend(host);
  } else if (actions) {
    actions.prepend(host);
    // PCS's Actions wrapper is 100% wide, so with wrapping on it would drop below our button.
    (actions as HTMLElement).style.flexWrap = "nowrap";
  } else if (titleBar) {
    titleBar.append(host);
  } else {
    document.documentElement.append(host);
  }
}

let lastUrl = "";

function update() {
  if (location.href === lastUrl && host.isConnected) {
    return;
  } // turbo:load also fires for the first page
  // The browser's Back button can't be stopped; then a box with unsaved text stays and asks.
  leaveTranslation();
  lastUrl = location.href;
  const songId = page?.songId;
  const leftEditor = page?.editor;
  page = pageFromUrl(location.href);
  picked.clear();
  savedFix = false;
  sequenceError = null;
  fixing.clear();
  notFixed.clear();
  if (!page) {
    state = { kind: "loading" };
    clearMarks();
    return host.remove();
  }
  // Turbo swaps the body, so place it again on every page.
  place();
  toggle(false);
  // Before the check of the whole song, which takes many more calls.
  openFromLink();
  // Song and arrangement pages of one song share the loaded data; each load costs 4 + 4 per arrangement API calls.
  // After the editor the lyrics have changed, so then it loads again.
  if (page.songId === songId && state.kind === "loaded" && !leftEditor) {
    render();
  } else {
    void load();
  }
}

// Checks again shortly after typing stops; reading the text never changes it, so saving is untouched.
let typing = 0;
document.addEventListener("input", (e) => {
  if (e.target !== editor()) {
    return;
  }
  clearTimeout(typing);
  typing = setTimeout(render, 500);
});
document.addEventListener("change", (e) => {
  if (
    editor() &&
    (e.target as Element).matches('select[name="arrangement[chord_chart_key]"]')
  ) {
    render();
  }
});

update();
onSettingsChange((saved) => {
  chosen = saved;
  if (page) {
    render();
  }
});
document.addEventListener("turbo:load", update);
document.addEventListener("turbo:before-visit", (e) => {
  if (!leaveTranslation()) {
    e.preventDefault();
  }
});
watchPlanPage();
// PCS drops the button without a turbo:load: a turbo-stream swaps the header after Song Information is saved,
// and React may re-render the lyrics editor's header. A header that comes back after a gap
// gets the button back from the floating fallback.
new MutationObserver(() => {
  if (!pageFromUrl(location.href)) {
    return;
  }
  const strayFloating = host.classList.contains("floating") && hasHeader();
  if (!host.isConnected || strayFloating) {
    place();
  }
}).observe(document.documentElement, { childList: true, subtree: true });
