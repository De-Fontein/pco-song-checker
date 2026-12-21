import css from "./slides-button.css";
import fixCss from "./fix-button.css";
import type { PlanReply, PlanRequest } from "./background.ts";
import { ask, signInError } from "./ask.ts";
import type { PlannedSong } from "./pco.ts";
import { planIdFromUrl } from "./page.ts";

type Answer = PlanReply | { kind: "signInFailed"; error: string };

const msg = (name: string, subs?: string[]) =>
  chrome.i18n.getMessage(name, subs);
// Read now: after an extension update the old script can't reach chrome.i18n any more.
const reloadText = msg("reloadPage");

const paragraph = (text: string, className = "") =>
  Object.assign(document.createElement("p"), { textContent: text, className });

// Like the checker's menu: a heading per group and one song per line, since titles hold commas themselves.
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

function songsGroup(name: string, songs: PlannedSong[], hint?: string): Node[] {
  if (!songs.length) {
    return [];
  }
  const heading = Object.assign(document.createElement("h3"), {
    textContent: msg(name),
  });
  const list = document.createElement("ul");
  list.append(
    ...songs.map((song) => {
      const item = document.createElement("li");
      item.append(songLink(song));
      return item;
    }),
  );
  return hint ? [heading, list, paragraph(msg(hint), "hint")] : [heading, list];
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
    ...songsGroup("slidesGenerated", generated, "slidesRefreshHint"),
    ...songsGroup("slidesSongsFailed", failed),
    ...(skipped.length ? questionAbout(skipped, asked) : []),
    ...songsGroup("slidesNoSlides", noSlides),
    ...songsGroup("slidesNoArrangement", noArrangement),
    ...songsGroup("slidesHandMade", handMade),
    ...songsGroup("slidesUpToDate", upToDate),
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
    className: "choice",
  });
  choices.append(
    choice("slidesAll", "fix", asked.generate),
    choice("slidesSkip", "fix", asked.skip),
  );
  return [
    ...songsGroup("slidesErrorsHeading", songs),
    paragraph(msg("slidesErrorsQuestion")),
    choices,
  ];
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
    className: "note",
  });
  floating.attachShadow({ mode: "open" }).append(
    Object.assign(document.createElement("style"), {
      textContent: fixCss + css,
    }),
    note,
  );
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
