import { ask, signInError } from "./ask.ts";
import type { PlannedSong } from "./pco.ts";
import {
  overviewOf,
  type CheckedSong,
  type Overview,
  type SongToFix,
} from "./plan-overview.ts";
import { paragraph, popoverBelow, songLink, songsGroup } from "./plan-note.ts";
import { defaults } from "./rules/settings.ts";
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
  severityName,
  statusIcon,
  themedRoot,
} from "./ui.ts";

type State =
  | { kind: "checking"; done: number; total: number | null }
  | { kind: "checked" }
  | { kind: "signedOut" }
  | { kind: "failed"; error: string };

// Read now: after an extension update the old script can't reach chrome.i18n any more.
const reloadText = msg("reloadPage");

function songSection({ planned, errors, findings }: SongToFix) {
  const title = sectionTitle(songLink(planned), findings.length, {
    error: errors > 0,
  });
  title.classList.add("pcsc-song-title");
  const rows = findings.map((f) =>
    el(
      "div",
      { className: "pcsc-finding" },
      statusIcon(f.status, severityName(f.status as "error" | "warning")),
      msg(`${f.rule}Title`),
    ),
  );
  return el("div", { className: "pcsc-section" }, title, ...rows);
}

function goodLine(good: number): Node[] {
  if (!good) {
    return [];
  }
  const text =
    good === 1 ? msg("planOneGood") : msg("planManyGood", [String(good)]);
  return [
    el(
      "div",
      { className: "pcsc-section pcsc-good" },
      statusIcon("pass"),
      text,
    ),
  ];
}

const listOf = (overview: Overview): Node[] => [
  ...overview.toFix.map(songSection),
  ...songsGroup(msg("planSongsFailed"), overview.failed, { icon: "error" }),
  ...songsGroup(msg("slidesNoArrangement"), overview.noArrangement, {
    icon: "info",
  }),
  ...goodLine(overview.good),
];

// The button with the plan's counts, and the overview per song below it.
export function planCheck() {
  // PCS's own button style lives in the page, so the button is slotted; the host gives its icon our colours.
  const host = document.createElement("pco-song-checker-plan");
  host.dataset.pcoSongChecker = "check";
  themedRoot(host, "").append(el("slot"));
  const button = el("button", { type: "button" });
  button.style.whiteSpace = "nowrap";
  host.append(button);
  const popover = popoverBelow(button, msg("planCheck"));
  popover.note.setAttribute("role", "group");

  let planId: string | null = null;
  let state: State = { kind: "checking", done: 0, total: null };
  // What the list shows. A recheck replaces it only at the end, so the list doesn't flicker.
  let shown: CheckedSong[] = [];
  let chosen: SavedSettings = { settings: defaults, failed: false };
  const settingsLoaded = loadSettings().then((saved) => {
    chosen = saved;
  });
  // Each check has its own number; an answer for an older one is dropped.
  let latest = 0;

  function setButton(label: string, icon?: SVGSVGElement) {
    if (icon) {
      icon.style.marginInlineEnd = "8px";
    }
    button.replaceChildren(...(icon ? [icon] : []), label);
  }

  function showCounts(overview: Overview) {
    const { errors, warnings } = overview;
    const unchecked = overview.failed.length + overview.noArrangement.length;
    if (!shown.length) {
      setButton(msg("planNoSongs"));
      return;
    }
    if (!unchecked) {
      const status = errors ? "error" : warnings ? "warning" : "pass";
      setButton(countsLabel(errors, warnings), statusIcon(status));
      return;
    }
    // Never "All good" while a song wasn't checked.
    const notChecked = msg("planNotChecked", [String(unchecked)]);
    const hasFindings = errors + warnings > 0;
    const label = hasFindings
      ? `${countsLabel(errors, warnings)} · ${notChecked}`
      : notChecked;
    const status = errors ? "error" : warnings ? "warning" : "info";
    setButton(label, statusIcon(status));
  }

  function footer() {
    const checking = state.kind === "checking";
    const again = el(
      "button",
      {
        type: "button",
        className: "pcsc-btn pcsc-btn-text",
        disabled: checking,
        onclick: () => void check(),
      },
      actionIcon("refresh"),
      msg(checking ? "checkLoading" : "checkAgain"),
    );
    return el("div", { className: "pcsc-actions" }, again);
  }

  function render() {
    if (!chrome.runtime?.id) {
      setButton(reloadText);
      popover.hide();
      return;
    }
    const overview = overviewOf(shown, chosen.settings);
    const notes: Node[] = chosen.failed
      ? [paragraph(msg("settingsNotLoaded"), "pcsc-hint")]
      : [];
    switch (state.kind) {
      case "signedOut":
        setButton(msg("checkSignIn"));
        popover.hide();
        return;
      case "failed":
        setButton(msg("checkFailed"));
        popover.note.replaceChildren(
          paragraph(msg("planFailed", [state.error])),
          footer(),
        );
        return;
      case "checking":
        setButton(
          state.total === null
            ? msg("checkLoading")
            : msg("planChecking", [String(state.done), String(state.total)]),
        );
        break;
      case "checked":
        showCounts(overview);
        if (!shown.length) {
          notes.push(paragraph(msg("slidesNoSongs")));
        }
    }
    popover.note.replaceChildren(...notes, ...listOf(overview), footer());
  }

  // Null when the user turns out to be signed out.
  async function checkOne(planned: PlannedSong): Promise<CheckedSong | null> {
    const { songId, arrangementId } = planned;
    if (!arrangementId) {
      return { planned, song: null };
    }
    const reply = await ask({ type: "planSong", songId, arrangementId });
    if (reply.kind === "signedOut") {
      return null;
    }
    return { planned, song: reply.kind === "planSong" ? reply.song : null };
  }

  async function check() {
    const id = planId;
    if (!id) {
      return;
    }
    const run = ++latest;
    const outdated = () => run !== latest;
    const setState = (next: State) => {
      state = next;
      render();
    };
    setState({ kind: "checking", done: 0, total: null });
    await settingsLoaded;
    const reply = await ask({ type: "planSongs", planId: id });
    if (outdated()) {
      return;
    }
    if (reply.kind !== "planSongs") {
      setState(
        reply.kind === "failed"
          ? { kind: "failed", error: reply.error }
          : { kind: "signedOut" },
      );
      return;
    }
    const total = reply.songs.length;
    const recheck = shown.length > 0;
    const checked: CheckedSong[] = [];
    // One song at a time: PCO allows 100 calls per 20 seconds, and a song takes about 10.
    for (const planned of reply.songs) {
      setState({ kind: "checking", done: checked.length + 1, total });
      const result = await checkOne(planned);
      if (outdated()) {
        return;
      }
      if (!result) {
        setState({ kind: "signedOut" });
        return;
      }
      checked.push(result);
      if (!recheck) {
        shown = [...checked];
      }
    }
    shown = checked;
    setState({ kind: "checked" });
  }

  async function signIn() {
    button.disabled = true;
    const error = await signInError();
    button.disabled = false;
    // A closed sign-in window is an error too; stay signed out and keep the reason in the tooltip.
    button.title = error !== null ? msg("signInFailed", [error]) : "";
    if (error === null) {
      void check();
    }
  }

  button.addEventListener("click", () => {
    if (!chrome.runtime?.id) {
      render();
    } else if (state.kind === "signedOut") {
      void signIn();
    } else if (popover.isOpen()) {
      popover.hide();
    } else {
      popover.show();
    }
  });
  onSettingsChange((saved) => {
    chosen = saved;
    if (planId) {
      render();
    }
  });

  return {
    host,
    button,
    hide: popover.hide,
    // After something on the page changed the songs.
    again: () => void check(),
    // Checks a plan when it is first shown; null when the user left the plan page.
    show(id: string | null) {
      if (id === planId) {
        return;
      }
      planId = id;
      latest++;
      shown = [];
      popover.hide();
      void check();
    },
  };
}
