import { accountButtons } from "./account.ts";
import { ask } from "./ask.ts";
import { checkPlan, type CheckedSong, type PlanResult } from "./plan-loader.ts";
import { paragraph, popoverBelow, songLink, songsGroup } from "./plan-note.ts";
import { overviewOf, type Overview } from "./plan-overview.ts";
import type { PlannedSong } from "./pco.ts";
import { statusOf } from "./rules/check.ts";
import { defaults } from "./rules/settings.ts";
import type { Status } from "./rules/types.ts";
import {
  loadSettings,
  onSettingsChange,
  type SavedSettings,
} from "./saved-settings.ts";
import { signInFrom } from "./sign-in.ts";
import {
  actionIcon,
  countsLabel,
  el,
  msg,
  sectionTitle,
  statusIcon,
  statusLabel,
  themedRoot,
} from "./ui.ts";

type State =
  | { kind: "starting" }
  | { kind: "checking"; current: number; total: number }
  | Exclude<PlanResult, { kind: "stopped" }>;

// Read now: after an extension update the old script can't reach chrome.i18n any more.
const reloadText = msg("reloadPage");

type Row = [status: Status, text: string];
const row = (status: Status, text: string) =>
  el("div", { className: "pcsc-finding" }, statusLabel(status), text);

function songSection(planned: PlannedSong, count: number, rows: Row[]) {
  const title = sectionTitle(songLink(planned), count, {
    error: rows.some(([status]) => status === "error"),
  });
  title.classList.add("pcsc-song-title");
  return el(
    "div",
    { className: "pcsc-section" },
    title,
    ...rows.map(([status, text]) => row(status, text)),
  );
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

const listOf = ({ listed, failed, noArrangement, good }: Overview): Node[] => [
  ...listed.map(({ planned, findings }) =>
    songSection(
      planned,
      findings.length,
      findings.map((f) => [f.status, msg(`${f.rule}Title`)]),
    ),
  ),
  // No count: this isn't a finding.
  ...failed.map(({ planned, error }) =>
    songSection(planned, 0, [["error", msg("checkError", [error])]]),
  ),
  ...songsGroup(msg("slidesNoArrangement"), noArrangement, { icon: "info" }),
  ...goodLine(good),
];

// Never "All good" while a song wasn't checked.
function verdictOf(overview: Overview): { status: Status; label: string } {
  const { errors, warnings, unchecked } = overview;
  const status = statusOf(overview);
  const counts = countsLabel(errors, warnings);
  if (!unchecked) {
    return { status, label: counts };
  }
  const notChecked = msg("planNotChecked", [String(unchecked)]);
  return status === "pass"
    ? { status: "info", label: notChecked }
    : { status, label: `${counts} · ${notChecked}` };
}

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
  const message = el("div");
  const list = el("div");
  const again = el("button", {
    type: "button",
    className: "pcsc-btn pcsc-btn-text",
    onclick: () => void check(),
  });
  popover.note.append(
    message,
    list,
    el(
      "div",
      { className: "pcsc-actions" },
      again,
      accountButtons({
        settingsOpened: popover.hide,
        signOut: () => void signOut(),
      }),
    ),
  );

  let planId: string | null = null;
  let state: State = { kind: "starting" };
  // What the list shows. A recheck replaces it only at the end, so the list doesn't flicker.
  let shown: CheckedSong[] = [];
  let chosen: SavedSettings = { settings: defaults, failed: false };
  const settingsLoaded = loadSettings().then((saved) => {
    chosen = saved;
  });
  // The check that counts; starting another or leaving the plan stops it.
  let running = new AbortController();

  function setButton(label: string, status?: Status) {
    button.replaceChildren(label);
    if (status) {
      const icon = statusIcon(status);
      icon.style.marginInlineEnd = "8px";
      button.prepend(icon);
    }
  }

  function drawButton() {
    switch (state.kind) {
      case "starting":
        return setButton(msg("checkLoading"));
      case "checking":
        return setButton(
          msg("planChecking", [String(state.current), String(state.total)]),
        );
      case "signedOut":
        return setButton(msg("checkSignIn"));
      case "failed":
        return setButton(msg("checkFailed"));
      case "checked": {
        if (!state.songs.length) {
          return setButton(msg("planNoSongs"));
        }
        const { label, status } = verdictOf(
          overviewOf(state.songs, chosen.settings),
        );
        return setButton(label, status);
      }
    }
  }

  function messages(): Node[] {
    if (state.kind === "failed") {
      return [paragraph(msg("planFailed", [state.error]))];
    }
    return [
      ...(chosen.failed
        ? [paragraph(msg("settingsNotLoaded"), "pcsc-hint")]
        : []),
      ...(state.kind === "checked" && !state.songs.length
        ? [paragraph(msg("slidesNoSongs"))]
        : []),
    ];
  }

  // Everything but the list, so a step in the check leaves the list alone.
  function draw() {
    if (!chrome.runtime?.id) {
      setButton(reloadText);
      popover.hide();
      return;
    }
    drawButton();
    if (state.kind === "signedOut") {
      popover.hide();
    }
    message.replaceChildren(...messages());
    const busy = state.kind === "starting" || state.kind === "checking";
    again.disabled = busy;
    again.replaceChildren(
      actionIcon("refresh"),
      msg(busy ? "checkLoading" : "checkAgain"),
    );
  }

  // The new list has new links, so someone on a link with the keyboard is put back on the same one.
  function drawList() {
    // The texts are gone after an extension update; draw() then says to reload.
    if (!chrome.runtime?.id) {
      return;
    }
    const root = list.getRootNode() as ShadowRoot;
    const focused = root.activeElement?.getAttribute("href");
    list.replaceChildren(...listOf(overviewOf(shown, chosen.settings)));
    if (focused) {
      list
        .querySelector<HTMLAnchorElement>(`a[href="${focused}"]`)
        ?.focus({ preventScroll: true });
    }
  }

  function show(songs: CheckedSong[]) {
    shown = songs;
    drawList();
  }

  function setState(next: State) {
    state = next;
    draw();
  }

  async function check() {
    running.abort();
    const id = planId;
    if (!id) {
      return;
    }
    running = new AbortController();
    const { signal } = running;
    const recheck = shown.length > 0;
    setState({ kind: "starting" });
    await settingsLoaded;
    const result = await checkPlan(
      id,
      ({ current, total, songs }) => {
        setState({ kind: "checking", current, total });
        if (!recheck && songs.length) {
          show(songs);
        }
      },
      signal,
    );
    if (result.kind === "stopped") {
      return;
    }
    show(result.kind === "checked" ? result.songs : []);
    setState(result);
  }

  async function signOut() {
    running.abort();
    popover.hide();
    const reply = await ask({ type: "signOut" });
    show([]);
    setState(reply.kind === "failed" ? reply : { kind: "signedOut" });
  }

  button.addEventListener("click", async () => {
    if (!chrome.runtime?.id) {
      draw();
    } else if (state.kind === "signedOut") {
      if (await signInFrom(button)) {
        void check();
      }
    } else if (popover.isOpen()) {
      popover.hide();
    } else {
      popover.show();
    }
  });
  onSettingsChange((saved) => {
    chosen = saved;
    if (planId) {
      draw();
      drawList();
    }
  });

  return {
    host,
    button,
    hide: popover.hide,
    // After a slides run, which may have changed songs or signed the user in.
    slidesDone(generated: boolean) {
      if (generated || state.kind === "signedOut") {
        void check();
      }
    },
    // Checks a plan when it is first shown; null once the user left the plan page.
    setPlan(id: string | null) {
      if (id === planId) {
        return;
      }
      planId = id;
      popover.hide();
      show([]);
      void check();
    },
  };
}
