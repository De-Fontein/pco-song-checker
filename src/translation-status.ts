import type { Problem } from "./rules/dutch-text.ts";
import { translationName } from "./rules/translation.ts";
import type { Refusal, Status } from "./translation-state.ts";
import { msg } from "./ui.ts";

// at: where a click goes, for what doesn't fit.
export type StatusText = {
  text: string;
  icon?: "pass" | "warning";
  isError?: boolean;
  at?: number;
};

export function statusText(status: Status): StatusText {
  switch (status.kind) {
    case "loading":
      return { text: msg("checkLoading") };
    case "unreadable":
      return {
        text: msg("translationUnread", [translationName]),
        isError: true,
      };
    case "outdated":
      return {
        text: msg("translationChanged", [translationName]),
        isError: true,
      };
    case "noLabels":
      return { text: msg("translationNoLabels") };
    case "empty":
      return { text: msg("translationEmpty") };
    case "none":
      return { text: msg("translationNone") };
    case "fits":
      return { text: msg("translationFits"), icon: "pass" };
    case "saved":
      return { text: msg("translationSaved"), icon: "pass" };
    case "refused":
      return { text: refusalText(status.reply), isError: true };
    case "problems": {
      const { first, more } = status;
      const text = problemText(first);
      return {
        text: more ? msg("translationMore", [text, String(more)]) : text,
        icon: "warning",
        at: first.at,
      };
    }
  }
}

function refusalText(reply: Refusal): string {
  switch (reply.kind) {
    case "notEditor":
      return msg("translationNotEditor");
    case "failed":
      return msg("translationFailed", [reply.error]);
    case "signedOut":
      return msg("translationSignIn");
  }
}

function problemText(p: Problem): string {
  switch (p.kind) {
    case "above":
      return msg("translationAbove");
    case "missing":
      return msg("translationMissing", [p.name]);
    case "notInLyrics":
      return msg("translationNotInLyrics", [p.name]);
    case "twice":
      return msg("translationTwice", [p.name]);
    case "shortInAll":
      return p.count === 1
        ? msg("translationShortInAllOne")
        : msg("translationShortInAllMany", [String(p.count)]);
    case "tooManyInAll":
      return p.count === 1
        ? msg("translationTooManyInAllOne")
        : msg("translationTooManyInAllMany", [String(p.count)]);
    case "short":
      return p.count === 1
        ? msg("translationShortOne", [p.name])
        : msg("translationShortMany", [p.name, String(p.count)]);
    case "tooMany":
      return p.count === 1
        ? msg("translationTooManyOne", [p.name])
        : msg("translationTooManyMany", [p.name, String(p.count)]);
  }
}
