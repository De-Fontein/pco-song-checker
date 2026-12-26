import {
  asksForTranslation,
  pageFromUrl,
  translationUrl,
  type Page,
} from "./page.ts";
import { rulesIn, type RuleId } from "./rules/severity.ts";
import { taalOf, translationOf } from "./rules/song.ts";
import type { Finding, Song } from "./rules/types.ts";
import { openTranslation } from "./translation-box.ts";
import { actionIcon, el, msg } from "./ui.ts";

// What the checker on the page lends to the translations.
type Checker = {
  page: () => Page | null;
  // The song on the screen, null while there is none.
  shown: () => { song: Song; canEdit: boolean } | null;
  lyricsField: () => HTMLTextAreaElement | null;
  closeMenu: () => void;
  showSong: (song: Song) => void;
};

// Everything about translations in the checker: the buttons and links to the Dutch box, and the song after a save.
export function translations(checker: Checker) {
  // Translations that became known since the running check started, whose answer can still have the old ones.
  const newest = new Map<string, string | null>();

  // The song as it is now: loading it all again takes dozens of calls.
  const withNewest = (song: Song): Song => ({
    ...song,
    arrangements: song.arrangements.map((a) => {
      const text = newest.get(a.id);
      return text === undefined
        ? a
        : { ...a, translation: text === null ? null : { text } };
    }),
  });

  function known(songId: string, arrangementId: string) {
    const shown = checker.shown();
    const a =
      shown?.song.id === songId &&
      shown.song.arrangements.find((x) => x.id === arrangementId);
    return shown && a
      ? {
          kind: "translation" as const,
          source: {
            title: shown.song.title,
            arrangementName: a.name,
            chordChart: a.chordChart,
            translation: a.translation,
          },
          canEdit: shown.canEdit,
        }
      : null;
  }

  function open(arrangementId: string) {
    const songId = checker.page()?.songId;
    if (!songId) {
      return;
    }
    checker.closeMenu();
    openTranslation({
      songId,
      arrangementId,
      lyricsField: checker.lyricsField,
      known: known(songId, arrangementId),
      onTranslation: (text) => {
        newest.set(arrangementId, text);
        const song = checker.shown()?.song;
        if (song?.id === songId) {
          checker.showSong(withNewest(song));
        }
      },
    });
  }

  // Only in the editor of an English song. Named after what it opens, like PCS's own buttons there.
  const editorButton = el("button", {
    type: "button",
    className: "tds-btn tds-btn--secondary-page-header",
    textContent: msg("translation"),
    onclick: () => {
      const arrangementId = checker.page()?.arrangementId;
      if (arrangementId) {
        open(arrangementId);
      }
    },
  });
  editorButton.style.marginInlineEnd = "12px";
  function placeButton(checkerButton: HTMLElement) {
    const song = checker.shown()?.song;
    if (checker.page()?.editor && song && taalOf(song) === "en") {
      checkerButton.before(editorButton);
    } else {
      editorButton.remove();
    }
  }

  // The Dutch box solves these. The editor opens it here; other pages open the editor in a new tab.
  const solved = new Set<RuleId>(rulesIn("settingsBilingual"));
  function linkFor(f: Finding, arrangementId: string | null): HTMLElement[] {
    const songId = checker.page()?.songId;
    const canEdit = checker.shown()?.canEdit;
    if (!songId || !arrangementId || !solved.has(f.rule) || !canEdit) {
      return [];
    }
    if (checker.lyricsField()) {
      const button = el("button", {
        type: "button",
        className: "pcsc-btn pcsc-btn-soft",
        textContent: msg("translation"),
        onclick: (e) => {
          e.preventDefault(); // not the summary's own click, which opens the row
          open(arrangementId);
        },
      });
      return [button];
    }
    const link = el(
      "a",
      {
        className: "pcsc-btn pcsc-btn-soft",
        href: translationUrl(songId, arrangementId),
        target: "_blank",
        rel: "noopener",
      },
      msg("translation"),
      actionIcon("externalLink"),
    );
    return [link];
  }

  const isTranslated = (song: Song, arrangementId: string | null) =>
    song.arrangements.some(
      (a) => a.id === arrangementId && translationOf(song, a) !== null,
    );

  // New lyrics can need another translation too, which only a person can tell.
  function explanationOf(f: Finding, arrangementId: string | null): string {
    const song = checker.shown()?.song;
    return f.rule === "ruleSlidesOutdated" &&
      song &&
      isTranslated(song, arrangementId)
      ? `${msg(f.rule)} ${msg("translationStillFits")}`
      : msg(f.rule);
  }

  // People who can't edit songs don't get PCS's editor, so they view the translation from the panel.
  function viewButton(song: Song, arrangementId: string | null): HTMLElement[] {
    if (!arrangementId || !isTranslated(song, arrangementId)) {
      return [];
    }
    const view = el("button", {
      type: "button",
      className: "pcsc-btn pcsc-btn-text view-translation",
      textContent: msg("translation"),
      onclick: () => open(arrangementId),
    });
    return [view];
  }

  // Once per link: the address loses its hash, so a refresh doesn't open the box again. True when it did.
  function openFromLink(): boolean {
    const arrangementId = pageFromUrl(location.href)?.arrangementId;
    if (!arrangementId || !asksForTranslation(location.href)) {
      return false;
    }
    const address = location.pathname + location.search;
    history.replaceState(history.state, "", address);
    open(arrangementId);
    return true;
  }

  return {
    explanationOf,
    linkFor,
    openFromLink,
    placeButton,
    // A check starts: what it answers is newer than all that is known now.
    songLoading: () => newest.clear(),
    viewButton,
    withNewest,
  };
}
