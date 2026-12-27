import type { Content, Doc } from "./pco.ts";
import { amazingGrace } from "./rules/fixtures/amazing-grace.ts";
import type { Song } from "./rules/types.ts";

// Test data only: imported by the tests, never by the extension.
export const groups = [
  { id: "1", type: "TagGroup", attributes: { name: "Bundel" } },
  { id: "2", type: "TagGroup", attributes: { name: "Taal" } },
  { id: "3", type: "TagGroup", attributes: { name: "Thema" } },
  { id: "4", type: "TagGroup", attributes: { name: "Controle" } },
];
export const tag = (name: string, group: string) => ({
  id: name,
  type: "Tag",
  attributes: { name },
  relationships: { tag_group: { data: { id: group } } },
});
const file = (
  a: { filename: string; pcoType: string; contentType: string | null },
  i: number,
) => ({
  id: String(i),
  type: "Attachment",
  attributes: {
    filename: a.filename,
    pco_type: a.pcoType,
    content_type: a.contentType,
    created_at: "2026-12-01T10:00:00Z",
  },
});

// A downloaded attachment, as Read gives it.
export const contentOf = (bytes: Uint8Array): Content => ({
  text: () => new TextDecoder().decode(bytes),
  bytes: () => bytes,
});

const arrangement = (a: Song["arrangements"][number]) => ({
  id: a.id,
  type: "Arrangement",
  attributes: {
    name: a.name,
    bpm: a.bpm,
    meter: a.meter,
    sequence: a.sequence,
    chord_chart: a.chordChart,
    chord_chart_key: a.chordChartKey,
    lyrics: a.lyrics,
    updated_at: a.updatedAt,
  },
});

// The API documents PCO returns for a song (Amazing Grace unless given one), rebuilt from the fixture in PCO's snake_case.
// Like the real API, the tags endpoints give no tag groups in "included"; their names come from /tag_groups.
export function fakeApi(s: Song = amazingGrace): Record<string, Doc> {
  const base = `/songs/${s.id}`;
  const docs: Record<string, Doc> = {
    "/tag_groups?per_page=100": { data: groups },
    [base]: {
      data: {
        id: s.id,
        type: "Song",
        attributes: {
          title: s.title,
          ccli_number: s.ccliNumber,
          author: s.author,
          copyright: s.copyright,
          themes: "Grace",
        },
      },
    },
    [`${base}/tags?per_page=100`]: {
      data: [tag(s.bundel!, "1"), tag("Genade", "3"), tag(s.taal!, "2")],
    },
    [`${base}/arrangements?per_page=100`]: {
      data: s.arrangements.map(arrangement),
    },
  };
  for (const a of s.arrangements) {
    const p = `${base}/arrangements/${a.id}`;
    docs[p] = { data: arrangement(a) };
    docs[`${p}/tags?per_page=100`] = {
      data: a.controle ? [tag(a.controle, "4")] : [],
    };
    docs[`${p}/keys?per_page=100`] = {
      data: a.keys.map((k, i) => ({
        id: String(i),
        type: "Key",
        attributes: {
          name: k.name,
          starting_key: k.startingKey,
          starting_minor: k.startingMinor,
        },
      })),
    };
    docs[`${p}/attachments?per_page=100`] = { data: a.attachments.map(file) };
    a.keys.forEach((k, i) => {
      docs[`${p}/keys/${i}/attachments?per_page=100`] = {
        data: k.attachments.map(file),
      };
    });
  }
  return docs;
}
