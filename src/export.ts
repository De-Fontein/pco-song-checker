import { headerOf } from "./rules/chart.ts";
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
    .map((block) =>
      !block.includes("\n") && headerOf(block, defaults)
        ? `${block}\n\u200E`
        : block,
    )
    .join("\n\n");
}

// bilingual: the arrangement's EN-NL file, with null text when it couldn't be read; null when there is none.
export type ExportSong = {
  arrangementId: string;
  title: string;
  lyrics: string | null;
  bilingual: { text: string | null } | null;
};
export type ExportFile = { name: string; text: string };
// The song titles behind each line of the note shown after the export.
export type Exported = {
  files: ExportFile[];
  noLyrics: string[];
  englishOnly: string[];
  renamed: string[];
};

export function exportSongs(songs: ExportSong[], platform: Platform): Exported {
  const result: Exported = {
    files: [],
    noLyrics: [],
    englishOnly: [],
    renamed: [],
  };
  const done = new Set<string>();
  for (const song of songs) {
    if (done.has(song.arrangementId)) {
      continue;
    }
    done.add(song.arrangementId);
    const bilingual = proPresenterText(song.bilingual?.text ?? "");
    const text = bilingual || proPresenterText(song.lyrics ?? "");
    if (!text) {
      result.noLyrics.push(song.title);
      continue;
    }
    if (song.bilingual && !bilingual) {
      result.englishOnly.push(song.title);
    }
    const name = fileNameFor(song.title, platform);
    if (name !== `${song.title}.txt`) {
      result.renamed.push(song.title);
    }
    result.files.push({ name, text });
  }
  return result;
}
