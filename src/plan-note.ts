import css from "./plan-note.css";
import type { PlannedSong } from "./pco.ts";
import { el, sectionTitle, themedRoot, type TitleLook } from "./ui.ts";

// What the two buttons on the plan page share: the popover below them and the lists of songs in it.

export const paragraph = (text: string, className = "pcsc-message") =>
  el("p", { textContent: text, className });

// Opens the song's arrangement in a new tab, so the plan and the popover stay.
export function songLink({ songId, arrangementId, title }: PlannedSong) {
  const arrangement = arrangementId ? `/arrangements/${arrangementId}` : "";
  return el("a", {
    className: "pcsc-song-link",
    href: `/songs/${songId}${arrangement}`,
    target: "_blank",
    rel: "noopener",
    textContent: title,
  });
}

// Like the checker's menu: a section per group and one song per line, since titles hold commas themselves.
// after: more of the section below the list, such as the question about songs with errors.
export function songsGroup(
  title: string,
  songs: PlannedSong[],
  look: TitleLook = {},
  after: Node[] = [],
): Node[] {
  if (!songs.length) {
    return [];
  }
  const list = el(
    "ul",
    { className: "pcsc-list" },
    ...songs.map((song) => el("li", {}, songLink(song))),
  );
  return [
    el(
      "div",
      { className: "pcsc-section" },
      sectionTitle(title, songs.length, look),
      list,
      ...after,
    ),
  ];
}

// Closes the popover that is open, since two of them would overlap.
let hideOpen = () => {};

// Floats on <html>: inside PCS's card, which scrolls and clips its header, it would be cut off.
export function popoverBelow(button: HTMLButtonElement, label: string) {
  const floating = document.createElement("pco-song-checker-note");
  floating.dataset.pcoSongChecker = "note";
  floating.hidden = true;
  const note = el("div", { className: "note pcsc-popover" });
  note.setAttribute("aria-label", label);
  themedRoot(floating, css).append(note);
  document.documentElement.append(floating);

  const show = () => {
    hideOpen();
    hideOpen = hide;
    const below = button.getBoundingClientRect();
    floating.style.top = `${below.bottom + 6}px`;
    floating.style.right = `${document.documentElement.clientWidth - below.right}px`;
    floating.hidden = false;
    button.setAttribute("aria-expanded", "true");
  };
  const hide = () => {
    floating.hidden = true;
    button.setAttribute("aria-expanded", "false");
  };
  hide();
  document.addEventListener("click", (e) => {
    const path = e.composedPath();
    if (!path.includes(button) && !path.includes(floating)) {
      hide();
    }
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      hide();
    }
  });
  return { note, show, hide, isOpen: () => !floating.hidden };
}
