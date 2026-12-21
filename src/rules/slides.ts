import { fingerprintOf, groupsOf } from "../propresenter/slides.ts";
import type { Arrangement, Finding, Song } from "./types.ts";

// impossible: the lyrics have no slides to make (the header rules say why).
// unread: the attached files weren't loaded, so there is nothing to compare.
export type SlidesState =
  "impossible" | "unread" | "current" | "missing" | "outdated";

// An attached file whose fingerprint can't be read counts as out of date: it is no use to ProPresenter either.
export function slidesState(song: Song, a: Arrangement): SlidesState {
  if (!groupsOf(a)) {
    return "impossible";
  }
  if (a.slides === "unread") {
    return "unread";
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
    default:
      return { rule: "ruleSlides", status: "pass" };
  }
}
