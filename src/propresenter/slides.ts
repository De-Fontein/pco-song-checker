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
import type { Arrangement, Song } from "../rules/types.ts";
import { encode, fieldIn, type Message, type Schema } from "./proto.ts";
import {
  cueOf,
  lowerBoxOf,
  lowerStyle,
  slideSchema,
  slideStyleHash,
  upperBoxOf,
  upperStyle,
  type BoxText,
} from "./slide-template.ts";
import {
  applicationInfo,
  chordChart,
  groupColours,
  schema,
  styleHash,
  timeline,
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
  "name" | "sequence" | "lyrics" | "bilingual"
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

// What an arrangement's slides are made from: the lyrics, one text box a slide, or an English song's EN-NL file,
// whose English block and the Dutch block after it share a slide. null when that file couldn't be read: no slides
// then, rather than English-only ones that would replace the bilingual slides.
function sourceOf(
  song: SlidesSong,
  arrangement: SlidesArrangement,
): { text: string; boxes: 1 | 2 } | null {
  const file = taalOf(song) === "en" ? arrangement.bilingual : null;
  if (!file) {
    return { text: arrangement.lyrics, boxes: 1 };
  }
  if (file.text === null) {
    return null;
  }
  return { text: file.text.replace(/^\uFEFF/, ""), boxes: 2 };
}

// The presentation's UUID is a fingerprint of everything the slides are made from, so the checker can tell from
// an attached file whether the song changed since. Of the sequence only the spelling of the group names counts:
// ProPresenter takes the order from PCO, so another order needs no new slides.
export function fingerprintOf(
  song: SlidesSong,
  arrangement: SlidesArrangement,
): string {
  const source = sourceOf(song, arrangement);
  const madeFrom = [
    generation,
    styleHash,
    slideStyleHash,
    song.title,
    song.author,
    song.copyright,
    song.ccliNumber,
    arrangement.name,
    groupsOf(song, arrangement)?.map((group) => group.name),
    arrangement.lyrics,
    ...(source?.boxes === 2 ? [source.text] : []),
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
export const slidesFilename = (title: string) =>
  `${title.trim().replace(/[\\/:*?"<>|]/g, "-")}.pro`;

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

// How a text box's lines are written: the RTF header up to the first line, what goes between two lines, and what
// ProPresenter notes for each line.
type BoxStyle = { head: string; separator: string; lineAttribute: Message };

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

const boxTextOf = (style: BoxStyle, lines: string[]): BoxText => ({
  rtf: `${style.head}${lines.map(rtfLine).join(style.separator)}}`,
  lineAttributes: rangesOf(lines).map((range) => ({
    range,
    ...style.lineAttribute,
  })),
});

// The lines of each text box on a slide: one box, or the English and the Dutch.
type Slide = [string[]] | [english: string[], dutch: string[]];
type Group = { name: string; slides: Slide[] };
type Section = { name: string; blocks: string[][] };

// ProPresenter shows nothing for an empty box, so an empty slide holds an invisible character.
const emptyBox = ["\u200E"];

// Consecutive blocks share a slide, one block a box. A section without lyrics gets one empty slide.
function slidesIn(blocks: string[][], boxes: 1 | 2): Slide[] {
  const filled = blocks.length
    ? blocks
    : Array.from({ length: boxes }, () => emptyBox);
  const slides: Slide[] = [];
  for (let i = 0; i < filled.length; i += boxes) {
    // groupsOf only passes a number of blocks that the boxes divide.
    slides.push(filled.slice(i, i + boxes) as Slide);
  }
  return slides;
}

// The slides of each section: a block is the lines between blank lines.
export function groupsOf(
  song: SlidesSong,
  arrangement: SlidesArrangement,
): Group[] | null {
  const source = sourceOf(song, arrangement);
  // The lyrics must give slides too, so the header rules on them always explain why there are none.
  if (!source || !sectionsIn(arrangement.lyrics, arrangement.sequence)) {
    return null;
  }
  const sections = sectionsIn(source.text, arrangement.sequence);
  // An English block without its Dutch one: ruleBilingualPairs reports it.
  if (!sections || sections.some((s) => s.blocks.length % source.boxes)) {
    return null;
  }
  return sections.map((s) => ({
    name: s.name,
    slides: slidesIn(s.blocks, source.boxes),
  }));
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

// Lyrics on their own go in the upper box, so they look like the English above its translation.
function slide(slideId: string, [lines, dutch]: Slide): Message {
  const upper = upperBoxOf(
    uuidOf(`${slideId}:upper`),
    dutch ? "Engels" : "Text",
    boxTextOf(upperStyle, lines),
  );
  const lower =
    dutch &&
    lowerBoxOf(
      uuidOf(`${slideId}:lower`),
      "Nederlands",
      boxTextOf(lowerStyle, dutch),
    );
  return cueOf(
    {
      cue: cueUuid(slideId),
      action: uuidOf(`${slideId}:action`),
      slide: uuidOf(`${slideId}:slide`),
    },
    lower ? [upper, lower] : [upper],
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
    const colour = groupColours[group.name];
    return {
      group: {
        uuid: { string: uuidOf(`${id}:group:${g}`) },
        name: group.name,
        ...(colour ? { color: colour } : {}),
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
    application_info: applicationInfo,
    uuid: { string: id },
    name: song.title,
    background: {},
    chord_chart: chordChart,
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
    timeline: timeline,
  };
  // Merged here, so the mailer, which only reads fingerprints, doesn't carry the slides' table.
  const slidesSchema: Schema = Object.fromEntries(
    Object.keys({ ...schema, ...slideSchema }).map((type) => [
      type,
      { ...schema[type], ...slideSchema[type] },
    ]),
  );
  return {
    filename: slidesFilename(song.title),
    bytes: encode(presentation, "Presentation", slidesSchema),
    id,
  };
}
