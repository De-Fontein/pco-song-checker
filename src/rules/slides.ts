import { fingerprintOf, groupsOf } from "../propresenter/slides.ts";
import type { Arrangement, Finding, Song } from "./types.ts";

// impossible: the lyrics have no slides to make (the header rules say why). handMade: a person attached their own
// .pro, which the extension leaves alone. unread: downloading the attached file failed, so it isn't judged.
export type SlidesState =
  "impossible" | "current" | "missing" | "outdated" | "handMade" | "unread";

export function slidesState(song: Song, a: Arrangement): SlidesState {
  if (a.slides === "handMade" || a.slides === "unread") {
    return a.slides;
  }
  if (!groupsOf(song, a)) {
    return "impossible";
  }
  if (!a.slides) {
    return "missing";
  }
  return a.slides.fingerprint === fingerprintOf(song, a)
    ? "current"
    : "outdated";
}

// One rule name per state, so the panel shows the sentence that fits and the fix applies to both warnings.
export function slidesRule(a: Arrangement, song: Song): Finding {
  switch (slidesState(song, a)) {
    case "missing":
      return { rule: "ruleSlidesMissing", status: "warning" };
    case "outdated":
      return { rule: "ruleSlidesOutdated", status: "warning" };
    case "handMade":
      return { rule: "ruleSlidesHandMade", status: "info" };
    case "unread":
      return { rule: "ruleSlidesUnread", status: "info" };
    default:
      return { rule: "ruleSlides", status: "pass" };
  }
}
