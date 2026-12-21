import css from "./slides-button.css";
import fixCss from "./fix-button.css";
import type { PlanReply, PlanRequest } from "./background.ts";
import { ask, signInError } from "./ask.ts";
import { planIdFromUrl } from "./page.ts";

type Answer = PlanReply | { kind: "signInFailed"; error: string };

const msg = (name: string, subs?: string[]) =>
  chrome.i18n.getMessage(name, subs);

const paragraph = (text: string, className = "") =>
  Object.assign(document.createElement("p"), { textContent: text, className });

// Like the checker's menu: a heading per group and one song per line, since titles hold commas themselves.
function songsGroup(name: string, songs: string[], hint?: string): Node[] {
  if (!songs.length) {
    return [];
  }
  const heading = Object.assign(document.createElement("h3"), {
    textContent: msg(name),
  });
  const list = document.createElement("ul");
  list.append(
    ...songs.map((title) =>
      Object.assign(document.createElement("li"), { textContent: title }),
    ),
  );
  return hint ? [heading, list, paragraph(msg(hint), "hint")] : [heading, list];
}

function resultOf(reply: Extract<PlanReply, { kind: "slidesGenerated" }>) {
  const { generated, upToDate, skipped, noSlides, failed } = reply;
  if (
    !generated.length &&
    !skipped.length &&
    !noSlides.length &&
    !failed.length
  ) {
    return [paragraph(msg("slidesAllUpToDate"))];
  }
  return [
    ...songsGroup("slidesGenerated", generated, "slidesRefreshHint"),
    ...songsGroup("slidesSongsFailed", failed),
    ...songsGroup("slidesSkipped", skipped),
    ...songsGroup("slidesNoSlides", noSlides),
    ...songsGroup("slidesUpToDate", upToDate),
  ];
}

// The question about songs with errors, inside the note. Cancel sends nothing.
function questionAbout(
  titles: string[],
  answer: (withErrors: "all" | "skip") => void,
  cancel: () => void,
) {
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
    choice("slidesAll", "fix", () => answer("all")),
    choice("slidesSkip", "fix", () => answer("skip")),
    choice("slidesCancel", "cancel", cancel),
  );
  return [
    ...songsGroup("slidesErrorsHeading", titles),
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
  return error ? { kind: "signInFailed", error } : ask(req);
}

// One run from a button: it shows it is busy, and the note says what was made and what needs a person.
async function generateFrom(
  button: HTMLButtonElement,
  note: HTMLElement,
  req: PlanRequest,
): Promise<void> {
  const label = button.textContent;
  button.disabled = true;
  button.textContent = msg("slidesBusy");
  note.replaceChildren();
  const answer = await answerTo(req);
  note.replaceChildren(
    ...noteOf(answer, {
      again: (withErrors) =>
        void generateFrom(button, note, { ...req, withErrors }),
      cancel: () => note.replaceChildren(),
    }),
  );
  button.disabled = false;
  button.textContent = label;
}

function noteOf(
  answer: Answer,
  asked: {
    again: (withErrors: "all" | "skip") => void;
    cancel: () => void;
  },
): Node[] {
  switch (answer.kind) {
    case "slidesGenerated":
      return resultOf(answer);
    case "songErrors":
      return questionAbout(answer.titles, asked.again, asked.cancel);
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
  place();
  new MutationObserver(place).observe(document.documentElement, {
    childList: true,
    subtree: true,
  });
}
