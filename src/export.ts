import { headerOf } from "./rules/chart.ts";
import type { Arrangement } from "./rules/types.ts";
import { defaults } from "./rules/settings.ts";

// Song text as ProPresenter imports it. No browser APIs, so it is tested like the rules.

export type Platform = "win" | "mac" | "other";

// What the computer's system can't store in a file name. Every other character stays, because ProPresenter
// links a presentation to the PCO song by its exact name.
const unsafe: Record<Platform, RegExp> = {
  win: /[\\/:*?"<>|]/g,
  mac: /[/:]/g,
  other: /\//g,
};

export function fileNameFor(title: string, platform: Platform): string {
  const safe = title.trim().replace(unsafe[platform], "-");
  // Windows drops dots and spaces at the end of a name itself.
  const name = platform === "win" ? safe.replace(/[. ]+$/, "") : safe;
  return `${name}.txt`;
}

// ProPresenter makes a slide of every block. LF line endings import fine, as the export userscript showed.
// U+200E and U+3164 aren't whitespace, so the empty slides of an EN-NL file keep them.
export function proPresenterText(text: string): string {
  return text
    .replace(/\r\n?/g, "\n")
    .replace(/[ \t]+$/gm, "")
    .trim()
    .split(/\n{2,}/)
    .map(withBlankUnderHeader)
    .join("\n\n");
}

// ProPresenter's import (Paragraph Break, 1 per slide) skips the first blank line of a group, so the blank line
// under the header is the one it skips, and each block becomes its own slide. A header without lyrics gets an
// invisible line, so ProPresenter makes an empty slide.
function withBlankUnderHeader(block: string): string {
  const [first, ...lyrics] = block.split("\n");
  if (!headerOf(first!, defaults)) {
    return block;
  }
  return `${first}\n\n${lyrics.length ? lyrics.join("\n") : "\u200E"}`;
}

// An arrangement with its song's title, as loadSong and the plan export both give it.
export type ExportSong = Pick<Arrangement, "id" | "lyrics" | "bilingual"> & {
  title: string;
};
export type ExportFile = { name: string; text: string };
// The song titles behind each line of the note shown after the export.
export type Exported = {
  files: ExportFile[];
  noLyrics: string[];
  // An EN-NL file that couldn't be read or was empty, so only the lyrics were saved.
  noBilingual: string[];
  renamed: string[];
};

// The lyrics are named after the song, so ProPresenter links them to the PCO song. An English song's EN-NL
// file goes next to them unchanged, to paste into that presentation after ProPresenter has linked it.
export function exportSongs(songs: ExportSong[], platform: Platform): Exported {
  const result: Exported = {
    files: [],
    noLyrics: [],
    noBilingual: [],
    renamed: [],
  };
  for (const song of songs) {
    const lyrics = proPresenterText(song.lyrics);
    if (lyrics) {
      const name = fileNameFor(song.title, platform);
      if (name !== `${song.title}.txt`) {
        result.renamed.push(song.title);
      }
      result.files.push({ name, text: lyrics });
    } else {
      result.noLyrics.push(song.title);
    }
    const bilingual = song.bilingual?.text;
    if (bilingual?.trim()) {
      result.files.push({
        name: fileNameFor(`${song.title} (EN-NL)`, platform),
        text: bilingual,
      });
    } else if (song.bilingual) {
      result.noBilingual.push(song.title);
    }
  }
  return result;
}
