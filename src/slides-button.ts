import type { PlanReply, PlanRequest } from "./background.ts";
import { ask, signInError } from "./ask.ts";
import type { PlannedSong } from "./pco.ts";
import { planIdFromUrl } from "./page.ts";
import { planCheck } from "./plan-check.ts";
import { paragraph, popoverBelow, songsGroup } from "./plan-note.ts";
import { msg } from "./ui.ts";

type Answer = PlanReply | { kind: "signInFailed"; error: string };

// Read now: after an extension update the old script can't reach chrome.i18n any more.
const reloadText = msg("reloadPage");

function resultOf(
  reply: Extract<PlanReply, { kind: "slidesGenerated" }>,
  asked: Asked,
) {
  const {
    settingsFailed,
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
    // The severities decide which songs were skipped.
    ...(settingsFailed ? [paragraph(msg("settingsNotLoaded"))] : []),
    ...songsGroup(msg("slidesGenerated"), generated, { icon: "pass" }, [
      paragraph(msg("slidesRefreshHint"), "pcsc-hint"),
    ]),
    ...songsGroup(msg("slidesSongsFailed"), failed, { icon: "error" }),
    ...songsGroup(msg("slidesNoSlides"), noSlides, { icon: "info" }),
    ...songsGroup(msg("slidesNoArrangement"), noArrangement, { icon: "info" }),
    // No icon: nothing to look at.
    ...songsGroup(msg("slidesHandMade"), handMade),
    ...songsGroup(msg("slidesUpToDate"), upToDate),
    // Last, so its buttons close the note: the one thing left to decide.
    ...questionAbout(skipped, asked),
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
  return songsGroup(msg("slidesErrorsHeading"), songs, { error: true }, [
    paragraph(msg("slidesErrorsQuestion"), "pcsc-text"),
    choices,
  ]);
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
  onGenerated: () => void,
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
          void generateFrom(
            button,
            note,
            { ...req, withErrors: true },
            onGenerated,
          ),
        skip: () => note.replaceChildren(),
      }),
    );
    if (answer.kind === "slidesGenerated" && answer.generated.length) {
      onGenerated();
    }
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
  const popover = popoverBelow(button, msg("slidesButton"));
  // Screen readers announce what was made, the question about songs with errors included.
  popover.note.setAttribute("role", "status");
  const check = planCheck();

  button.addEventListener("click", async () => {
    const planId = planIdFromUrl(location.href);
    if (!planId) {
      return;
    }
    popover.hide();
    // New slides settle the overview's findings about them.
    await generateFrom(
      button,
      popover.note,
      { type: "planSlides", planId },
      check.again,
    );
    popover.show();
  });

  const place = () => {
    const planId = planIdFromUrl(location.href);
    const add = planId
      ? document.querySelector('button[data-testid="order-add-plan-element"]')
      : null;
    if (!planId) {
      check.show(null);
    }
    if (!add?.parentElement) {
      check.host.remove();
      button.remove();
      check.hide();
      popover.hide();
      return;
    }
    const header = add.parentElement;
    if (
      button.parentElement !== header ||
      check.host.parentElement !== header
    ) {
      // PCS's own button style, read from "Add" each time, since its class names change with PCS releases.
      button.className = add.className;
      check.button.className = add.className;
      header.prepend(check.host, button);
    }
    check.show(planId);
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
