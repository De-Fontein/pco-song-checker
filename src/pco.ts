import { fingerprintIn, madeByUs } from "./propresenter/slides.ts";
import { sungText } from "./rules/chart.ts";
import { defaults } from "./rules/settings.ts";
import { translationName } from "./rules/translation.ts";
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
export type Doc = {
  data: Resource | Resource[];
  // next.offset is where the next page starts; it is absent on the last page.
  meta?: { next?: { offset: number } };
};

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
  lyrics: string | null;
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
  created_at: string;
};
type NameAttributes = { name: string };
// Fetches a path below /services/v2 and returns the JSON:API document.
export type Get = (path: string) => Promise<Doc>;
// Guesses the language of the sung lyrics; null when it can't.
export type Detect = (text: string) => Promise<Language | null>;
// A downloaded attachment: the translation is read as text, a .pro file as bytes. Each platform decodes the text
// with its own tools, since Apps Script has no TextDecoder.
export type Content = { text(): string; bytes(): Uint8Array };
// The content of an attachment; null when it can't be read.
export type Read = (attachmentId: string) => Promise<Content | null>;

const list = <A>(doc: Doc) =>
  (Array.isArray(doc.data) ? doc.data : [doc.data]) as Resource<A>[];

// PCO answers a list in pages of at most 100 (per_page), so every list is read page by page until meta.next is gone.
export async function getAll(get: Get, path: string): Promise<Doc> {
  const first = await get(path);
  if (!first.meta?.next) {
    return first;
  }
  // A copy: get may cache the first page, which must stay as PCO sent it.
  const data = [...list<Record<string, unknown>>(first)];
  const separator = path.includes("?") ? "&" : "?";
  let page = first;
  while (page.meta?.next) {
    const offset = page.meta.next.offset;
    page = await get(`${path}${separator}offset=${offset}`);
    data.push(...list<Record<string, unknown>>(page));
    if (page.meta?.next && page.meta.next.offset <= offset) {
      throw new Error(`PCO paging on ${path} doesn't advance past ${offset}`);
    }
  }
  return { data };
}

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

// Files the extension just attached: PCO only lets a file be downloaded a few seconds later, and the song is loaded
// again right away. Not kept for longer, since PCO gives a new file with the same name the same id.
const JUST_ATTACHED_MS = 60_000;
// By attachment id: the text of a translation, or the fingerprint of slides.
const recentFiles = new Map<string, { value: string; until: number }>();
export const rememberFile = (attachmentId: string, value: string) =>
  recentFiles.set(attachmentId, {
    value,
    until: Date.now() + JUST_ATTACHED_MS,
  });

function recentValue(id: string) {
  const known = recentFiles.get(id);
  return known && Date.now() < known.until ? known.value : undefined;
}

async function loadTranslation(
  read: Read,
  files: Resource<AttachmentAttributes>[],
): Promise<Arrangement["translation"]> {
  const file = files.find((f) => f.attributes.filename === translationName);
  if (!file) {
    return null;
  }
  const recent = recentValue(file.id);
  if (recent !== undefined) {
    return { text: recent };
  }
  const content = await read(file.id);
  // Apps Script can keep a byte order mark that browsers drop, and then the two would see different files.
  return { text: content && content.text().replace(/^\uFEFF/, "") };
}

const isSlidesFile = (f: Resource<AttachmentAttributes>) =>
  /\.pro$/i.test(f.attributes.filename);

// The fingerprint in an attached .pro file; undefined when it couldn't be downloaded.
async function fingerprintOfFile(
  read: Read,
  id: string,
): Promise<string | null | undefined> {
  const recent = recentValue(id);
  if (recent !== undefined) {
    return recent;
  }
  const content = await read(id);
  return content ? fingerprintIn(content.bytes()) : undefined;
}

// unknown: it couldn't be downloaded, so it may be a person's.
export type SlidesFile = {
  id: string;
  filename: string;
  madeBy: "extension" | "person" | "unknown";
};

// The .pro files in an arrangement's attachments document, and who made them.
export const slidesFilesIn = (
  read: Read,
  attachments: Doc,
): Promise<SlidesFile[]> =>
  Promise.all(
    list<AttachmentAttributes>(attachments)
      .filter(isSlidesFile)
      .map(async (f) => {
        const { filename } = f.attributes;
        const fingerprint = await fingerprintOfFile(read, f.id);
        if (fingerprint === undefined) {
          return { id: f.id, filename, madeBy: "unknown" };
        }
        const madeBy = madeByUs(fingerprint) ? "extension" : "person";
        return { id: f.id, filename, madeBy };
      }),
  );

// Only the newest .pro counts: an older one may still be there after a failed clean-up.
async function loadSlides(
  read: Read,
  files: Resource<AttachmentAttributes>[],
): Promise<Arrangement["slides"]> {
  const created = (f: Resource<AttachmentAttributes>) =>
    Date.parse(f.attributes.created_at);
  const newest = files
    .filter(isSlidesFile)
    .sort((a, b) => created(b) - created(a))[0];
  if (!newest) {
    return null;
  }
  const fingerprint = await fingerprintOfFile(read, newest.id);
  if (fingerprint === undefined) {
    return "unread";
  }
  return fingerprint && madeByUs(fingerprint) ? { fingerprint } : "handMade";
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
    getAll(get, `${path}/tags?per_page=100`),
    getAll(get, `${path}/keys?per_page=100`),
    getAll(get, `${path}/attachments?per_page=100`),
    detect(sungText(chordChart, defaults)),
  ]);
  const loadedKeys: Key[] = await Promise.all(
    list<KeyAttributes>(keys).map(async (k) => ({
      name: k.attributes.name,
      startingKey: k.attributes.starting_key,
      startingMinor: k.attributes.starting_minor,
      attachments: list<AttachmentAttributes>(
        await getAll(get, `${path}/keys/${k.id}/attachments?per_page=100`),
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
    lyrics: at.lyrics ?? "",
    controle: tagsByGroup(tags, groups).get("Controle") ?? null,
    keys: loadedKeys,
    attachments: files.map(attachment),
    language,
    translation: await loadTranslation(read, files),
    slides: await loadSlides(read, files),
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

const editors = ["Editor", "Administrator"];
// me is PCO's /me document: the person whose sign-in or token makes the calls.
export const mayEditSongs = (me: Doc): boolean =>
  editors.includes(
    list<{ song_permissions?: string }>(me)[0]!.attributes.song_permissions ??
      "",
  );

// One song with its tags, arrangements, keys and attachments; about 4 + 4 per arrangement API calls, plus a read
// of each translation and of the newest .pro file.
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
    getAll(get, `${path}/tags?per_page=100`),
    getAll(get, `${path}/arrangements?per_page=100`),
    getAll(get, "/tag_groups?per_page=100"),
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

// What the Dutch box needs: few calls, where a whole song takes dozens and soon hits PCO's rate limit.
export type TranslationSource = {
  title: string;
  arrangementName: string;
  chordChart: string;
  translation: Arrangement["translation"];
};
export const translationIn = async (
  get: Get,
  read: Read,
  arrangementPath: string,
): Promise<Arrangement["translation"]> =>
  loadTranslation(
    read,
    list<AttachmentAttributes>(
      await getAll(get, `${arrangementPath}/attachments?per_page=100`),
    ),
  );
export async function loadTranslationSource(
  get: Get,
  read: Read,
  songId: string,
  arrangementId: string,
): Promise<TranslationSource> {
  const path = `/songs/${songId}/arrangements/${arrangementId}`;
  const [song, arrangement, translation] = await Promise.all([
    get(`/songs/${songId}`),
    get(path),
    translationIn(get, read, path),
  ]);
  const at = list<ArrangementAttributes>(arrangement)[0]!.attributes;
  return {
    title: list<SongAttributes>(song)[0]!.attributes.title,
    arrangementName: at.name,
    chordChart: at.chord_chart ?? "",
    translation,
  };
}

// arrangementId is null when the plan has no arrangement chosen for the song; title is the plan item's.
export type PlannedSong = {
  songId: string;
  arrangementId: string | null;
  title: string;
};

const relatedId = (item: Resource, name: string) =>
  item.relationships?.[name]?.data?.id;

// The songs of a service plan in plan order, each arrangement once: 1 API call. PCO redirects /plans/<id> to the
// plan under its service type, on the same host.
export async function plannedSongs(
  get: Get,
  planId: string,
): Promise<PlannedSong[]> {
  const doc = await getAll(
    get,
    `/plans/${encodeURIComponent(planId)}/items?per_page=100`,
  );
  const planned = list<{ title: string }>(doc).flatMap((item) => {
    const songId = relatedId(item, "song");
    const arrangementId = relatedId(item, "arrangement") ?? null;
    return songId
      ? [{ songId, arrangementId, title: item.attributes.title }]
      : [];
  });
  // A song planned twice keeps its first item: its place and its title.
  const once = new Map<string, PlannedSong>();
  for (const p of planned) {
    const key = `${p.songId}/${p.arrangementId}`;
    if (!once.has(key)) {
      once.set(key, p);
    }
  }
  return [...once.values()];
}
