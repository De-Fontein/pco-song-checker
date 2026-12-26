import {
  blank,
  blocksOf,
  isHeaded,
  keyOf,
  linesOf,
  sectionsOf,
} from "../rules/chart.ts";
import { defaults } from "../rules/settings.ts";
import { taalOf } from "../rules/song.ts";
import { pairsOf } from "../rules/translation.ts";
import type { Arrangement, Song } from "../rules/types.ts";
import { encode, fieldIn, type Message } from "./proto.ts";
import {
  cueOf,
  lowerBox,
  schema,
  styleHash,
  timeline,
  upperBox,
  type Box,
} from "./template.ts";

// A ProPresenter presentation (.pro) made from an arrangement, to attach to it in PCO. ProPresenter downloads it
// into the service with the plan, links it to the song and makes the arrangement from PCO's sequence.
// The mailer uses only fingerprintOf and fingerprintIn: making the file needs TextEncoder, which Apps Script lacks.

export type SlidesSong = Pick<
  Song,
  "title" | "author" | "copyright" | "ccliNumber" | "taal"
>;
export type SlidesArrangement = Pick<
  Arrangement,
  "name" | "sequence" | "lyrics" | "translation"
>;
export type Slides = { filename: string; bytes: Uint8Array; id: string };

// Raise it when this file changes how slides are made, so every attached file counts as out of date. A new
// template counts by itself, through its hash.
const generation = 1;

// Every presentation the extension makes has a UUID that starts with this, so it can tell its own files from
// ones a person attached, and never replaces or deletes those.
const OURS = "5C5C0DE5";

// Four 32-bit FNV-1a hashes with different seeds: stable everywhere, without crypto APIs Apps Script lacks.
// It hashes the string's UTF-16 units, which every JavaScript engine gives alike, so it needs no UTF-8.
function hash128(text: string): string {
  return [0x811c9dc5, 0x01000193, 0x9e3779b9, 0x85ebca6b]
    .map((seed) => {
      let h = seed >>> 0;
      for (let i = 0; i < text.length; i++) {
        h = Math.imul(h ^ text.charCodeAt(i), 0x01000193) >>> 0;
      }
      return h.toString(16).padStart(8, "0");
    })
    .join("")
    .toUpperCase();
}

const uuidOf = (text: string) => {
  const x = hash128(text);
  return `${x.slice(0, 8)}-${x.slice(8, 12)}-${x.slice(12, 16)}-${x.slice(16, 20)}-${x.slice(20)}`;
};

// Only an English song's slides show the translation.
const translationOf = (song: SlidesSong, arrangement: SlidesArrangement) =>
  taalOf(song) === "en" ? arrangement.translation : null;

// The presentation's UUID is a fingerprint of everything the slides are made from, so the checker can tell from
// an attached file whether the song changed since. Of the sequence only the spelling of the group names counts:
// ProPresenter takes the order from PCO, so another order needs no new slides.
export function fingerprintOf(
  song: SlidesSong,
  arrangement: SlidesArrangement,
): string {
  const translation = translationOf(song, arrangement);
  const madeFrom = [
    generation,
    styleHash,
    song.title,
    song.author,
    song.copyright,
    song.ccliNumber,
    arrangement.name,
    groupsOf(song, arrangement)?.map((group) => group.name),
    arrangement.lyrics,
    ...(translation ? [translation.text] : []),
  ];
  return OURS + uuidOf(JSON.stringify(madeFrom)).slice(OURS.length);
}

export const madeByUs = (fingerprint: string | null) =>
  fingerprint?.startsWith(OURS) ?? false;

// The fingerprint of an attached .pro file; null when it isn't one. The UUID is ASCII, so each byte is a character.
export function fingerprintIn(bytes: Uint8Array): string | null {
  try {
    const uuid = fieldIn(bytes, schema.Presentation!.uuid![0]);
    const text = uuid && fieldIn(uuid, schema.UUID!.string![0]);
    return text ? String.fromCharCode(...text) : null;
  } catch (e) {
    console.warn(`not a ProPresenter file: ${String(e)}`);
    return null;
  }
}

// ProPresenter names the presentation after the file. Only what Windows or a Mac can't store in a file name changes.
const safeName = (title: string) => title.trim().replace(/[\\/:*?"<>|]/g, "-");
export const slidesFilename = (title: string) => `${safeName(title)}.pro`;
export const bilingualFilename = (title: string) =>
  `${safeName(title)} (EN-NL).txt`;

// Cocoa RTF, as ProPresenter writes it: backslash and braces escaped, every non-ASCII character as \uN.
// RTF counts in UTF-16 units, as signed 16-bit numbers.
function rtfLine(line: string): string {
  let out = "";
  for (let i = 0; i < line.length; i++) {
    const c = line[i]!;
    const unit = line.charCodeAt(i);
    if (c === "\\" || c === "{" || c === "}") {
      out += `\\${c}`;
    } else if (c === "\t") {
      out += "\\tab ";
    } else if (unit < 0x80) {
      out += c;
    } else {
      out += `\\uc0\\u${unit > 0x7fff ? unit - 0x10000 : unit} `;
    }
  }
  return out;
}

// Where each line starts and ends, the line break counted in neither. Like ProPresenter, a start of 0 is left out.
function rangesOf(lines: string[]): Message[] {
  let start = 0;
  return lines.map((line) => {
    const end = start + line.length;
    const range: Message = start ? { start, end } : { end };
    start = end + 1;
    return range;
  });
}

const elementOf = (box: Box, uuid: string, name: string, lines: string[]) =>
  box.elementOf(uuid, name, {
    rtf: `${box.head}${lines.map(rtfLine).join(box.separator)}}`,
    lineAttributes: rangesOf(lines).map((range) => ({
      range,
      ...box.lineAttribute,
    })),
  });

// The lines of each text box on a slide: one box, or the English and the Dutch.
type Slide = [string[]] | [english: string[], dutch: string[]];
type Group = { name: string; slides: Slide[] };
type Section = { name: string; blocks: string[][] };

// ProPresenter shows nothing for an empty box, so an empty slide holds an invisible character.
const emptyBox = ["\u200E"];

// The slides of each section: a block is the lines between blank lines, and a section without lyrics gets one empty
// slide. The Dutch block shares the slide of its English one. null when a translation can't be read, doesn't match
// the lyrics or isn't finished: no slides then, rather than English-only ones that would replace good bilingual ones.
export function groupsOf(
  song: SlidesSong,
  arrangement: SlidesArrangement,
): Group[] | null {
  const sections = sectionsIn(arrangement.lyrics, arrangement.sequence);
  if (!sections) {
    return null;
  }
  const translation = translationOf(song, arrangement);
  if (!translation) {
    return sections.map(({ name, blocks }) => ({
      name,
      slides: blocks.length ? blocks.map((b): Slide => [b]) : [[emptyBox]],
    }));
  }
  const pairs =
    translation.text === null ? null : pairsOf(sections, translation.text);
  return (
    pairs?.map(([{ name, blocks }, dutch]) => ({
      name,
      slides: blocks.length
        ? blocks.map((b, i): Slide => [b, dutch.blocks[i]!])
        : [[emptyBox, emptyBox]],
    })) ?? null
  );
}

function sectionsIn(lyrics: string, sequence: string[]): Section[] | null {
  const sections = sectionsOf(linesOf(lyrics), defaults);
  const before = sections.find((s) => !isHeaded(s));
  const headed = sections.filter(isHeaded);
  const keys = new Set(headed.map((s) => keyOf(s.header.text)));
  // A header twice would give two groups one name, and ProPresenter's sequence would only find the last one.
  // ruleHeaderRepeated reports it.
  const repeated = keys.size !== headed.length;
  if (before?.lines.some((l) => !blank(l.text)) || !headed.length || repeated) {
    return null;
  }
  // The group gets the sequence's spelling ("Pre-Chorus"), so ProPresenter matches PCO's sequence to it.
  const spelling = new Map(sequence.map((s) => [keyOf(s), s]));
  return headed.map((s) => {
    const fallback = s.header.text
      .toLowerCase()
      .replace(/(^|[\s-])\p{L}/gu, (m) => m.toUpperCase());
    return {
      name: spelling.get(keyOf(s.header.text)) ?? fallback,
      blocks: blocksOf(s.lines).map((block) =>
        block.map((line) => line.text.trimEnd()),
      ),
    };
  });
}

const cueUuid = (slideId: string) => uuidOf(`${slideId}:cue`);

// The text boxes of a slide with one text and with two. Lyrics on their own look like the English above its Dutch.
const layouts = {
  1: [{ box: upperBox, name: "Text" }],
  2: [
    { box: upperBox, name: "Engels" },
    { box: lowerBox, name: "Nederlands" },
  ],
};

function slide(slideId: string, texts: Slide): Message {
  return cueOf(
    {
      cue: cueUuid(slideId),
      action: uuidOf(`${slideId}:action`),
      slide: uuidOf(`${slideId}:slide`),
    },
    layouts[texts.length].map(({ box, name }, i) =>
      elementOf(box, uuidOf(`${slideId}:${name}`), name, texts[i]!),
    ),
  );
}

const copyrightYear = (copyright: string | null) =>
  Number(copyright?.match(/\b(1[89]|20)\d{2}\b/)?.[0]) || undefined;

function ccliOf(song: SlidesSong): Message {
  const year = copyrightYear(song.copyright);
  return {
    song_title: song.title,
    ...(song.author ? { author: song.author } : {}),
    ...(song.copyright ? { publisher: song.copyright } : {}),
    ...(year ? { copyright_year: year } : {}),
    ...(song.ccliNumber ? { song_number: song.ccliNumber } : {}),
  };
}

// null when the lyrics have no headers, a header twice, or lines before the first header: only a person can sort
// those out.
export function slidesOf(
  song: SlidesSong,
  arrangement: SlidesArrangement,
): Slides | null {
  const groups = groupsOf(song, arrangement);
  if (!groups) {
    return null;
  }
  const id = fingerprintOf(song, arrangement);
  const cues: Message[] = [];
  const cueGroups = groups.map((group, g) => {
    const cueIds = group.slides.map((boxes, s) => {
      const slideId = `${id}:${g}:${s}`;
      cues.push(slide(slideId, boxes));
      return { string: cueUuid(slideId) };
    });
    return {
      // Without a colour: ProPresenter gives the group the one set up there for its name.
      group: {
        uuid: { string: uuidOf(`${id}:group:${g}`) },
        name: group.name,
        hotKey: {},
      },
      cue_identifiers: cueIds,
    };
  });
  const byKey = new Map(
    cueGroups.map((g) => [keyOf(g.group.name), g.group.uuid]),
  );
  // A sequence item without a header has no slides to play; the sequence rules report it.
  const order = arrangement.sequence.flatMap((s) => byKey.get(keyOf(s)) ?? []);
  const arrangementId = { string: uuidOf(`${id}:arrangement`) };
  const presentation: Message = {
    uuid: { string: id },
    name: song.title,
    background: {},
    ...(order.length
      ? {
          selected_arrangement: arrangementId,
          arrangements: [
            {
              uuid: arrangementId,
              name: arrangement.name,
              group_identifiers: order,
            },
          ],
        }
      : {}),
    cue_groups: cueGroups,
    cues,
    ccli: ccliOf(song),
    timeline,
  };
  return {
    filename: slidesFilename(song.title),
    bytes: encode(presentation, "Presentation", schema),
    id,
  };
}
