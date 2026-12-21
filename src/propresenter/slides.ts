import { blank, isHeaded, keyOf, linesOf, sectionsOf } from "../rules/chart.ts";
import { defaults } from "../rules/settings.ts";
import type { Arrangement, Song } from "../rules/types.ts";
import { decode, encode, type Message } from "./proto.ts";
import { schema, template } from "./template.ts";
import { utf8Bytes } from "./utf8.ts";

// A ProPresenter presentation (.pro) made from an arrangement, to attach to it in PCO. ProPresenter downloads it
// into the service with the plan, links it to the song and makes the arrangement from PCO's sequence.
// No browser APIs, so Apps Script can make the same files.

export type SlidesSong = Pick<
  Song,
  "title" | "author" | "copyright" | "ccliNumber"
>;
export type SlidesArrangement = Pick<
  Arrangement,
  "name" | "sequence" | "lyrics"
>;
export type Slides = { filename: string; bytes: Uint8Array; id: string };

// Raise it when the slides change for the same song, so every attached file counts as out of date.
const generation = 1;

// Four 32-bit FNV-1a hashes with different seeds: stable everywhere, without crypto APIs Apps Script lacks.
function hash128(text: string): string {
  const bytes = utf8Bytes(text);
  return [0x811c9dc5, 0x01000193, 0x9e3779b9, 0x85ebca6b]
    .map((seed) => {
      let h = seed >>> 0;
      for (const b of bytes) {
        h = Math.imul(h ^ b, 0x01000193) >>> 0;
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

// The presentation's UUID is a fingerprint of everything the slides are made from, so the checker can tell from
// an attached file whether the song changed since.
export const fingerprintOf = (
  song: SlidesSong,
  arrangement: SlidesArrangement,
): string =>
  uuidOf(
    JSON.stringify([
      generation,
      song.title,
      song.author,
      song.copyright,
      song.ccliNumber,
      arrangement.name,
      arrangement.sequence,
      arrangement.lyrics,
    ]),
  );

// The fingerprint of an attached .pro file; null when it isn't one.
export function fingerprintIn(bytes: Uint8Array): string | null {
  try {
    const uuid = decode(bytes, "Presentation", schema).uuid as
      Message | undefined;
    return typeof uuid?.string === "string" ? uuid.string : null;
  } catch {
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

const rtfOf = (lines: string[]) =>
  `${template.rtfHead}${lines.map(rtfLine).join("\\\n")}}`;

type Group = { name: string; slides: string[][] };

// The slides of each section: a block is the lines between blank lines. A section without lyrics gets one slide
// with an invisible character, so ProPresenter shows an empty slide for it.
export function groupsOf(arrangement: SlidesArrangement): Group[] | null {
  const sections = sectionsOf(linesOf(arrangement.lyrics), defaults);
  const before = sections.find((s) => !isHeaded(s));
  if (before?.lines.some((l) => !blank(l.text)) || !sections.some(isHeaded)) {
    return null;
  }
  // The group gets the sequence's spelling ("Pre-Chorus"), so ProPresenter matches PCO's sequence to it.
  const spelling = new Map(arrangement.sequence.map((s) => [keyOf(s), s]));
  return sections.filter(isHeaded).map((s) => {
    const slides: string[][] = [[]];
    for (const line of s.lines) {
      if (blank(line.text)) {
        if (slides.at(-1)!.length) {
          slides.push([]);
        }
      } else {
        slides.at(-1)!.push(line.text.trimEnd());
      }
    }
    const filled = slides.filter((lines) => lines.length);
    const fallback = s.header.text
      .toLowerCase()
      .replace(/(^|[\s-])\p{L}/gu, (m) => m.toUpperCase());
    return {
      name: spelling.get(keyOf(s.header.text)) ?? fallback,
      slides: filled.length ? filled : [["\u200E"]],
    };
  });
}

function slide(id: string, lines: string[]): Message {
  const cue = structuredClone(template.cue) as unknown as Message;
  const action = (cue.actions as Message[])[0]!;
  const base = ((action.slide as Message).presentation as Message)
    .base_slide as Message;
  const element = (base.elements as Message[])[0]!.element as Message;
  const text = element.text as Message;
  const attribute = (
    (text.attributes as Message).custom_attributes as Message[]
  )[0]!;
  cue.uuid = { string: uuidOf(`${id}:cue`) };
  action.uuid = { string: uuidOf(`${id}:action`) };
  base.uuid = { string: uuidOf(`${id}:slide`) };
  element.uuid = { string: uuidOf(`${id}:element`) };
  text.rtf_data = rtfOf(lines);
  attribute.range = { end: lines.join("\n").length };
  return cue;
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

// null when the lyrics have no headers, or lines before the first header: only a person knows their group.
export function slidesOf(
  song: SlidesSong,
  arrangement: SlidesArrangement,
): Slides | null {
  const groups = groupsOf(arrangement);
  if (!groups) {
    return null;
  }
  const id = fingerprintOf(song, arrangement);
  const cues: Message[] = [];
  const cueGroups = groups.map((group, g) => {
    const cueIds = group.slides.map((lines, s) => {
      const cue = slide(`${id}:${g}:${s}`, lines);
      cues.push(cue);
      return cue.uuid as Message;
    });
    const colours: Record<string, Message> = template.groupColours;
    const colour = colours[group.name];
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
  const order = arrangement.sequence.flatMap((s) => byKey.get(keyOf(s)) ?? []);
  const arrangementId = { string: uuidOf(`${id}:arrangement`) };
  const presentation: Message = {
    application_info: template.applicationInfo,
    uuid: { string: id },
    name: song.title,
    background: {},
    chord_chart: template.chordChart,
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
    timeline: template.timeline,
  };
  return {
    filename: slidesFilename(song.title),
    bytes: encode(presentation, "Presentation", schema),
    id,
  };
}
