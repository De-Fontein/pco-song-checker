import type { PlanReply, PlanRequest } from "./background.ts";
import { ask } from "./ask.ts";
import type { PlannedSong } from "./pco.ts";
import { planIdFromUrl } from "./page.ts";
import { paragraph, popoverBelow, songsGroup } from "./plan-note.ts";
import { signInError } from "./sign-in.ts";
import { el, msg } from "./ui.ts";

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

// onDone: after each run, with whether it made slides.
export function slidesButton(onDone: (generated: boolean) => void) {
  const button = el("button", {
    type: "button",
    textContent: msg("slidesButton"),
  });
  button.dataset.pcoSongChecker = "slides";
  const popover = popoverBelow(button, msg("slidesButton"));
  const { note } = popover;
  // Screen readers announce what was made, the question about songs with errors included.
  note.setAttribute("role", "status");

  // One run: the button shows it is busy, and the note says what was made and what needs a person.
  async function generate(req: PlanRequest): Promise<void> {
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
          generate: () => void generate({ ...req, withErrors: true }),
          skip: () => note.replaceChildren(),
        }),
      );
      onDone(answer.kind === "slidesGenerated" && answer.generated.length > 0);
    } finally {
      button.disabled = false;
      button.textContent = label;
    }
  }

  button.addEventListener("click", async () => {
    const planId = planIdFromUrl(location.href);
    if (!planId) {
      return;
    }
    popover.hide();
    await generate({ type: "planSlides", planId });
    popover.show();
  });
  return { button, hide: popover.hide };
}
