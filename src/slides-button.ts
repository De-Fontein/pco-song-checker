import css from "./slides-button.css";
import uiCss from "./ui.css";
import type { PlanReply, PlanRequest } from "./background.ts";
import { ask, signInError } from "./ask.ts";
import type { PlannedSong } from "./pco.ts";
import { planIdFromUrl } from "./page.ts";
import type { Status } from "./rules/types.ts";
import { statusIcon } from "./status.ts";
import { followTheme } from "./theme.ts";
import { themeCss } from "./tokens.ts";

type Answer = PlanReply | { kind: "signInFailed"; error: string };

const msg = (name: string, subs?: string[]) =>
  chrome.i18n.getMessage(name, subs);
// Read now: after an extension update the old script can't reach chrome.i18n any more.
const reloadText = msg("reloadPage");

const paragraph = (text: string, className = "pcsc-message") =>
  Object.assign(document.createElement("p"), { textContent: text, className });

// Opens the song's arrangement in a new tab, so the plan and this note stay.
function songLink({ songId, arrangementId, title }: PlannedSong) {
  const arrangement = arrangementId ? `/arrangements/${arrangementId}` : "";
  return Object.assign(document.createElement("a"), {
    href: `/songs/${songId}${arrangement}`,
    target: "_blank",
    rel: "noopener",
    textContent: title,
  });
}

type Group = {
  name: string;
  songs: PlannedSong[];
  // The heading says the outcome; the icon shows it by shape. No icon: nothing to look at.
  status?: Status;
  hint?: string;
  errorCount?: boolean;
  // More of the section after the list, such as the question about songs with errors.
  after?: Node[];
};

// Like the checker's menu: a section per group and one song per line, since titles hold commas themselves.
function songsGroup({
  name,
  songs,
  status,
  hint,
  errorCount,
  after = [],
}: Group): Node[] {
  if (!songs.length) {
    return [];
  }
  const heading = document.createElement("h3");
  heading.className = "pcsc-section-title";
  heading.append(
    ...(status ? [statusIcon(status)] : []),
    msg(name),
    Object.assign(document.createElement("span"), {
      className: errorCount ? "pcsc-count pcsc-count-error" : "pcsc-count",
      textContent: String(songs.length),
    }),
  );
  const list = document.createElement("ul");
  list.className = "pcsc-list";
  list.append(
    ...songs.map((song) => {
      const item = document.createElement("li");
      item.append(songLink(song));
      return item;
    }),
  );
  const section = document.createElement("div");
  section.className = "pcsc-section";
  section.append(
    heading,
    list,
    ...(hint ? [paragraph(msg(hint), "pcsc-hint")] : []),
    ...after,
  );
  return [section];
}

function resultOf(
  reply: Extract<PlanReply, { kind: "slidesGenerated" }>,
  asked: Asked,
) {
  const {
    generated,
    upToDate,
    skipped,
    noSlides,
    handMade,
    noArrangement,
    failed,
  } = reply;
  const others = [
    generated,
    skipped,
    noSlides,
    handMade,
    noArrangement,
    failed,
  ];
  if (others.every((titles) => !titles.length)) {
    return [
      paragraph(msg(upToDate.length ? "slidesAllUpToDate" : "slidesNoSongs")),
    ];
  }
  return [
    ...songsGroup({
      name: "slidesGenerated",
      songs: generated,
      status: "pass",
      hint: "slidesRefreshHint",
    }),
    ...songsGroup({
      name: "slidesSongsFailed",
      songs: failed,
      status: "error",
    }),
    ...questionAbout(skipped, asked),
    ...songsGroup({ name: "slidesNoSlides", songs: noSlides, status: "info" }),
    ...songsGroup({
      name: "slidesNoArrangement",
      songs: noArrangement,
      status: "info",
    }),
    ...songsGroup({ name: "slidesHandMade", songs: handMade }),
    ...songsGroup({ name: "slidesUpToDate", songs: upToDate }),
  ];
}

// What the note does when the user answers the question about songs with errors.
type Asked = { generate: () => void; skip: () => void };

// The other songs are done by now; songs with errors only get slides after a yes.
function questionAbout(songs: PlannedSong[], asked: Asked) {
  const choice = (name: string, className: string, onclick: () => void) =>
    Object.assign(document.createElement("button"), {
      type: "button",
      textContent: msg(name),
      className,
      onclick,
    });
  const choices = Object.assign(document.createElement("div"), {
    className: "pcsc-actions",
  });
  // Skipping is the safe choice, so it is the main button.
  choices.append(
    choice("slidesSkip", "pcsc-btn pcsc-btn-primary", asked.skip),
    choice("slidesAll", "pcsc-btn pcsc-btn-secondary", asked.generate),
  );
  return songsGroup({
    name: "slidesErrorsHeading",
    songs,
    errorCount: true,
    after: [paragraph(msg("slidesErrorsQuestion"), "pcsc-text"), choices],
  });
}

// Signs in first when needed, like the checker's own button.
async function answerTo(req: PlanRequest): Promise<Answer> {
  const reply = await ask(req);
  if (reply.kind !== "signedOut") {
    return reply;
  }
  const error = await signInError();
  return error !== null ? { kind: "signInFailed", error } : ask(req);
}

// One run from a button: it shows it is busy, and the note says what was made and what needs a person.
async function generateFrom(
  button: HTMLButtonElement,
  note: HTMLElement,
  req: PlanRequest,
): Promise<void> {
  if (!chrome.runtime?.id) {
    note.replaceChildren(paragraph(reloadText));
    return;
  }
  const label = button.textContent;
  button.disabled = true;
  button.textContent = msg("slidesBusy");
  note.replaceChildren();
  try {
    const answer = await answerTo(req);
    note.replaceChildren(
      ...noteOf(answer, {
        generate: () =>
          void generateFrom(button, note, { ...req, withErrors: true }),
        skip: () => note.replaceChildren(),
      }),
    );
  } finally {
    button.disabled = false;
    button.textContent = label;
  }
}

function noteOf(answer: Answer, asked: Asked): Node[] {
  switch (answer.kind) {
    case "slidesGenerated":
      return resultOf(answer, asked);
    case "notEditor":
      return [paragraph(msg("slidesNotEditor"))];
    // Still signed out after the sign-in window, for example because it was closed.
    case "signedOut":
      return [paragraph(msg("slidesSignIn"))];
    case "signInFailed":
      return [paragraph(msg("signInFailed", [answer.error]))];
    case "failed":
      return [paragraph(msg("slidesFailed", [answer.error]))];
  }
}

// The plan page is React inside Turbo: the order header with "Add" renders late and again later, so a
// MutationObserver puts the button back next to it.
// The note floats on <html>: inside PCS's card, which scrolls and clips its header, it would be cut off.
export function watchPlanPage(): void {
  // After an update Firefox runs the new script next to the old, dead copy, whose elements would stay.
  for (const old of document.querySelectorAll("[data-pco-song-checker]")) {
    old.remove();
  }
  const button = Object.assign(document.createElement("button"), {
    type: "button",
    textContent: msg("slidesButton"),
  });
  button.dataset.pcoSongChecker = "slides";
  const floating = document.createElement("pco-song-checker-note");
  floating.dataset.pcoSongChecker = "note";
  floating.hidden = true;
  const note = Object.assign(document.createElement("div"), {
    className: "note pcsc-popover",
  });
  // Screen readers announce what was made, the question about songs with errors included.
  note.setAttribute("role", "status");
  note.setAttribute("aria-label", msg("slidesButton"));
  floating.attachShadow({ mode: "open" }).append(
    Object.assign(document.createElement("style"), {
      textContent: themeCss + uiCss + css,
    }),
    note,
  );
  followTheme(floating);
  document.documentElement.append(floating);

  button.addEventListener("click", async () => {
    const planId = planIdFromUrl(location.href);
    if (!planId) {
      return;
    }
    floating.hidden = true;
    await generateFrom(button, note, { type: "planSlides", planId });
    const below = button.getBoundingClientRect();
    floating.style.top = `${below.bottom + 6}px`;
    floating.style.right = `${document.documentElement.clientWidth - below.right}px`;
    floating.hidden = false;
  });
  document.addEventListener("click", (e) => {
    const path = e.composedPath();
    if (!path.includes(button) && !path.includes(floating)) {
      floating.hidden = true;
    }
  });

  const place = () => {
    const add = planIdFromUrl(location.href)
      ? document.querySelector('button[data-testid="order-add-plan-element"]')
      : null;
    if (!add?.parentElement) {
      button.remove();
      floating.hidden = true;
      return;
    }
    if (button.parentElement !== add.parentElement) {
      // PCS's own button style, read from "Add" each time, since its class names change with PCS releases.
      button.className = add.className;
      add.parentElement.prepend(button);
    }
  };
  // Only a plan page is watched; Turbo's navigation to and from one fires turbo:load.
  const observer = new MutationObserver(place);
  const watch = () => {
    place();
    if (planIdFromUrl(location.href)) {
      observer.observe(document.documentElement, {
        childList: true,
        subtree: true,
      });
    } else {
      observer.disconnect();
    }
  };
  watch();
  document.addEventListener("turbo:load", watch);
}
