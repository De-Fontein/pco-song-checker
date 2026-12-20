import type { ExportSong } from "./export.ts";
import { bilingualFileOf } from "./rules/bilingual.ts";
import { sungText } from "./rules/chart.ts";
import { defaults } from "./rules/settings.ts";
import type {
  Arrangement,
  Attachment,
  Key,
  Language,
  Song,
} from "./rules/types.ts";

type Resource<A = Record<string, unknown>> = {
  id: string;
  type: string;
  attributes: A;
  relationships?: Record<string, { data: { id: string } | null }>;
};
export type Doc = { data: Resource | Resource[]; included?: Resource[] };

// PCO's documented attributes, so a misspelt field fails to compile. Trusted as given, not checked at runtime.
type SongAttributes = {
  title: string;
  ccli_number: number | null;
  author: string | null;
  copyright: string | null;
};
type ArrangementAttributes = {
  name: string;
  bpm: number | null;
  meter: string | null;
  sequence: string[];
  chord_chart: string | null;
  chord_chart_key: string | null;
};
type KeyAttributes = {
  name: string | null;
  starting_key: string;
  starting_minor: boolean;
};
type AttachmentAttributes = {
  filename: string;
  pco_type: string;
  content_type: string | null;
};
type NameAttributes = { name: string };
// Fetches a path below /services/v2 and returns the JSON:API document.
export type Get = (path: string) => Promise<Doc>;
// Guesses the language of the sung lyrics; null when it can't.
export type Detect = (text: string) => Promise<Language | null>;
// The text of an attachment; null when it can't be read.
export type Read = (attachmentId: string) => Promise<string | null>;

const list = <A>(doc: Doc) =>
  (Array.isArray(doc.data) ? doc.data : [doc.data]) as Resource<A>[];

type GroupNames = Map<string, string>;

// The tag picked in each tag group, by group name ("Bundel", "Taal", "Controle").
// The tags endpoints ignore include=tag_group, so the names come from /tag_groups.
function tagsByGroup(doc: Doc, groups: GroupNames): Map<string, string> {
  return new Map(
    list<NameAttributes>(doc).map((t) => [
      groups.get(t.relationships?.tag_group?.data?.id ?? "") ?? "",
      t.attributes.name,
    ]),
  );
}

const attachment = (a: Resource<AttachmentAttributes>): Attachment => ({
  filename: a.attributes.filename,
  pcoType: a.attributes.pco_type,
  contentType: a.attributes.content_type,
});

async function loadBilingual(
  read: Read,
  files: Resource<AttachmentAttributes>[],
): Promise<Arrangement["bilingual"]> {
  const filename = bilingualFileOf(files.map((f) => f.attributes.filename));
  const file =
    filename && files.find((f) => f.attributes.filename === filename);
  return file ? { filename, text: await read(file.id) } : null;
}

async function loadArrangement(
  get: Get,
  detect: Detect,
  read: Read,
  songPath: string,
  groups: GroupNames,
  a: Resource<ArrangementAttributes>,
): Promise<Arrangement> {
  const path = `${songPath}/arrangements/${a.id}`;
  const chordChart = a.attributes.chord_chart ?? "";
  const [tags, keys, attachments, language] = await Promise.all([
    get(`${path}/tags?per_page=100`),
    get(`${path}/keys?per_page=100`),
    get(`${path}/attachments?per_page=100`),
    detect(sungText(chordChart, defaults)),
  ]);
  const loadedKeys: Key[] = await Promise.all(
    list<KeyAttributes>(keys).map(async (k) => ({
      name: k.attributes.name,
      startingKey: k.attributes.starting_key,
      startingMinor: k.attributes.starting_minor,
      attachments: list<AttachmentAttributes>(
        await get(`${path}/keys/${k.id}/attachments?per_page=100`),
      ).map(attachment),
    })),
  );
  const files = list<AttachmentAttributes>(attachments);
  const at = a.attributes;
  return {
    id: a.id,
    name: at.name,
    bpm: at.bpm,
    meter: at.meter,
    sequence: at.sequence,
    chordChart,
    chordChartKey: at.chord_chart_key,
    controle: tagsByGroup(tags, groups).get("Controle") ?? null,
    keys: loadedKeys,
    attachments: files.map(attachment),
    language,
    bilingual: await loadBilingual(read, files),
  };
}

// The id of the tag group with this name, or null when there is none.
export function groupIdOf(tagGroups: Doc, name: string): string | null {
  return (
    list<NameAttributes>(tagGroups).find((g) => g.attributes.name === name)
      ?.id ?? null
  );
}

// The arrangement's tag ids with its Controle tag swapped for the tag named `to`.
// Assigning tags replaces them all, so every tag of another group must be in the list.
export function tagsWithControle(
  arrangementTags: Doc,
  controle: string,
  controleTags: Doc,
  to: string,
): string[] {
  const target = list<NameAttributes>(controleTags).find(
    (t) => t.attributes.name === to,
  );
  if (!target) {
    throw new Error(`No "${to}" tag in Controle`);
  }
  const others = list(arrangementTags)
    .filter((t) => t.relationships?.tag_group?.data?.id !== controle)
    .map((t) => t.id);
  return [...others, target.id];
}

// One song with its tags, arrangements, keys and attachments; about 4 + 4 per arrangement API calls, plus a read
// of each EN-NL file.
// arrangementId limits the arrangements to that one (null: none), to save calls.
export async function loadSong(
  get: Get,
  detect: Detect,
  read: Read,
  songId: string,
  arrangementId?: string | null,
): Promise<Song> {
  const path = `/songs/${encodeURIComponent(songId)}`;
  const [song, tags, arrangements, tagGroups] = await Promise.all([
    get(path),
    get(`${path}/tags?per_page=100`),
    get(`${path}/arrangements?per_page=100`),
    get("/tag_groups?per_page=100"),
  ]);
  const s = list<SongAttributes>(song)[0]!.attributes;
  const groupNames: GroupNames = new Map(
    list<NameAttributes>(tagGroups).map((g) => [g.id, g.attributes.name]),
  );
  const groups = tagsByGroup(tags, groupNames);
  const allArrangements = list<ArrangementAttributes>(arrangements);
  return {
    id: songId,
    title: s.title,
    ccliNumber: s.ccli_number,
    author: s.author,
    copyright: s.copyright,
    bundel: groups.get("Bundel") ?? null,
    taal: groups.get("Taal") ?? null,
    arrangementNames: allArrangements.map((a) => a.attributes.name),
    arrangements: await Promise.all(
      allArrangements
        .filter((a) => arrangementId === undefined || a.id === arrangementId)
        .map((a) => loadArrangement(get, detect, read, path, groupNames, a)),
    ),
  };
}

// The arrangement's EN-NL file for the export, with its text, or null when it has none.
async function exportBilingual(
  get: Get,
  read: Read,
  songId: string,
  arrangementId: string,
): Promise<ExportSong["bilingual"]> {
  const attachments = await get(
    `/songs/${songId}/arrangements/${arrangementId}/attachments?per_page=100`,
  );
  const bilingual = await loadBilingual(
    read,
    list<AttachmentAttributes>(attachments),
  );
  return bilingual && { text: bilingual.text };
}

// The songs of a service plan, in plan order, each arrangement once: 1 API call plus 1 per arrangement and a
// read of each EN-NL file. PCO redirects /plans/<id> to the plan under its service type, on the same host.
export async function planForExport(
  get: Get,
  read: Read,
  planId: string,
): Promise<ExportSong[]> {
  const doc = await get(
    `/plans/${encodeURIComponent(planId)}/items?per_page=100&include=song,arrangement`,
  );
  const included = new Map(
    (doc.included ?? []).map((r) => [`${r.type}/${r.id}`, r]),
  );
  const songs = new Map<
    string,
    { songId: string; title: string; lyrics: string | null }
  >();
  for (const item of list(doc)) {
    const songId = item.relationships?.song?.data?.id;
    const arrangementId = item.relationships?.arrangement?.data?.id;
    const song = included.get(`Song/${songId}`) as
      Resource<{ title: string }> | undefined;
    const arrangement = included.get(`Arrangement/${arrangementId}`) as
      Resource<{ lyrics: string | null }> | undefined;
    if (
      songId &&
      arrangementId &&
      song &&
      arrangement &&
      !songs.has(arrangementId)
    ) {
      songs.set(arrangementId, {
        songId,
        title: song.attributes.title,
        lyrics: arrangement.attributes.lyrics,
      });
    }
  }
  return Promise.all(
    [...songs].map(async ([arrangementId, s]) => ({
      arrangementId,
      title: s.title,
      lyrics: s.lyrics,
      bilingual: await exportBilingual(get, read, s.songId, arrangementId),
    })),
  );
}

// One arrangement for the export: 3 API calls and a read of its EN-NL file.
export async function arrangementForExport(
  get: Get,
  read: Read,
  songId: string,
  arrangementId: string,
): Promise<ExportSong> {
  const path = `/songs/${encodeURIComponent(songId)}`;
  const [song, arrangement, bilingual] = await Promise.all([
    get(path),
    get(`${path}/arrangements/${encodeURIComponent(arrangementId)}`),
    exportBilingual(get, read, songId, arrangementId),
  ]);
  return {
    arrangementId,
    title: list<{ title: string }>(song)[0]!.attributes.title,
    lyrics: list<{ lyrics: string | null }>(arrangement)[0]!.attributes.lyrics,
    bilingual,
  };
}
