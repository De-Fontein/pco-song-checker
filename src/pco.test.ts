import { test } from "node:test";
import assert from "node:assert/strict";
import {
  getAll,
  groupIdOf,
  loadSong,
  plannedSongs,
  tagsWithControle,
} from "./pco.ts";
import type { Content, Doc } from "./pco.ts";
import { encode } from "./propresenter/proto.ts";
import { slidesOf } from "./propresenter/slides.ts";
import { schema } from "./propresenter/template.ts";
import { amazingGrace } from "./rules/fixtures/amazing-grace.ts";
import { contentOf, fakeApi, groups, tag } from "./fake-pco.ts";

// The only file these songs have to read is the translation.
const enNl = async (): Promise<Content | null> =>
  contentOf(
    new TextEncoder().encode(amazingGrace.arrangements[0]!.translation!.text!),
  );

test("loads a song with its tags, arrangements, keys and attachments", async () => {
  const docs = fakeApi(),
    asked: string[] = [],
    detected: string[] = [];
  const get = async (path: string) => {
    asked.push(path);
    assert.ok(docs[path], `unexpected call: ${path}`);
    return docs[path]!;
  };
  const song = await loadSong(
    get,
    async (text) => {
      detected.push(text);
      return null;
    },
    enNl,
    amazingGrace.id,
  );
  assert.deepEqual(song, amazingGrace);
  assert.ok(
    detected[0]!.startsWith("Amazing grace how sweet the sound\n"),
    "the language comes from the sung text, without headers",
  );
  assert.equal(
    asked.length,
    Object.keys(docs).length - 1,
    "every document is fetched once, except the arrangement on its own",
  );
});

test("a song without tags has no Bundel, Taal or Controle", async () => {
  const docs = fakeApi();
  for (const path of Object.keys(docs)) {
    if (path.includes("/tags?")) {
      docs[path] = { data: [] };
    }
  }
  const song = await loadSong(
    async (path) => docs[path]!,
    async () => null,
    enNl,
    amazingGrace.id,
  );
  assert.equal(song.bundel, null);
  assert.equal(song.taal, null);
  assert.ok(song.arrangements.every((a) => a.controle === null));
});

test("loads only the asked arrangement, or none for null", async () => {
  const docs = fakeApi(),
    asked: string[] = [];
  const list = `/songs/${amazingGrace.id}/arrangements?per_page=100`;
  const listed = [docs[list]!.data].flat();
  const other = {
    ...listed[0]!,
    id: "other",
    attributes: { ...listed[0]!.attributes, name: "Piano" },
  };
  docs[list] = { data: [...listed, other] };
  const get = async (path: string) => {
    asked.push(path);
    assert.ok(docs[path], `unexpected call: ${path}`);
    return docs[path]!;
  };
  const planned = amazingGrace.arrangements[0]!.id;
  const only = await loadSong(
    get,
    async () => null,
    enNl,
    amazingGrace.id,
    planned,
  );
  assert.deepEqual(only, {
    ...amazingGrace,
    arrangementNames: ["Alan Jackson", "Piano"],
  });
  const none = await loadSong(
    get,
    async () => null,
    enNl,
    amazingGrace.id,
    null,
  );
  assert.deepEqual(none.arrangements, []);
  assert.deepEqual(
    none.arrangementNames,
    ["Alan Jackson", "Piano"],
    "the names of all arrangements, also those not loaded",
  );
  assert.ok(!asked.some((p) => p.includes("/arrangements/other")));
});

test("the translation of an arrangement is read by its attachment id", async () => {
  const docs = fakeApi();
  const files = `/songs/${amazingGrace.id}/arrangements/${amazingGrace.arrangements[0]!.id}/attachments?per_page=100`;
  const txt = (id: string, filename: string) => ({
    id,
    type: "Attachment",
    attributes: {
      filename,
      pco_type: "AttachmentS3",
      content_type: "text/plain",
    },
  });
  docs[files] = {
    data: [txt("7", "EN-NL.txt"), txt("8", "NL.txt")],
  };
  const read: string[] = [];
  const load = (answer: Uint8Array | null) =>
    loadSong(
      async (path) => docs[path]!,
      async () => null,
      async (id) => {
        read.push(id);
        return answer && contentOf(answer);
      },
      amazingGrace.id,
    );
  const song = await load(new TextEncoder().encode("VERSE 1\r\nAmazing grace"));
  assert.deepEqual(song.arrangements[0]!.translation, {
    text: "VERSE 1\r\nAmazing grace",
  });
  assert.deepEqual(read, ["8"], "only the file named NL.txt is read");
  const marked = await loadSong(
    async (path) => docs[path]!,
    async () => null,
    async () => ({
      text: () => "\uFEFFVERSE 1\nGenade",
      bytes: () => new Uint8Array(),
    }),
    amazingGrace.id,
  );
  assert.deepEqual(
    marked.arrangements[0]!.translation,
    { text: "VERSE 1\nGenade" },
    "the mailer's reader can keep the byte order mark",
  );
  const failed = await load(null);
  assert.deepEqual(failed.arrangements[0]!.translation, {
    text: null,
  });
});

test("the Controle tag is swapped for To Do, the other tags stay", () => {
  const arrangementTags = { data: [tag("Engels", "2"), tag("Done", "4")] };
  const controleTags = { data: [tag("Done", "4"), tag("To Do", "4")] };
  assert.deepEqual(
    tagsWithControle(arrangementTags, "4", controleTags, "To Do"),
    ["Engels", "To Do"],
  );
});

test("without a To Do tag in Controle nothing is swapped", () => {
  const arrangementTags = { data: [tag("Done", "4")] };
  const controleTags = { data: [tag("Done", "4")] };
  assert.throws(
    () => tagsWithControle(arrangementTags, "4", controleTags, "To Do"),
    /No "To Do" tag in Controle/,
  );
});

test("a tag group is found by name", () => {
  assert.equal(groupIdOf({ data: groups }, "Controle"), "4");
  assert.equal(groupIdOf({ data: groups }, "Missing"), null);
});

const slidesFile = (id: string, filename: string, createdAt: string) => ({
  id,
  type: "Attachment",
  attributes: {
    filename,
    pco_type: "AttachmentS3",
    content_type: null,
    created_at: createdAt,
  },
});

test("an arrangement's slides are the fingerprint of its newest .pro file", async () => {
  const docs = fakeApi();
  const arrangement = amazingGrace.arrangements[0]!;
  const files = `/songs/${amazingGrace.id}/arrangements/${arrangement.id}/attachments?per_page=100`;
  docs[files] = {
    data: [
      slidesFile("old", "Amazing Grace.pro", "2026-12-01T10:00:00Z"),
      slidesFile("new", "Amazing Grace.PRO", "2026-12-05T10:00:00Z"),
      slidesFile("txt", "notes.txt", "2026-12-09T10:00:00Z"),
    ],
  };
  const current = slidesOf(amazingGrace, arrangement)!;
  const stale = slidesOf({ ...amazingGrace, title: "Other" }, arrangement)!;
  const read: string[] = [];
  const bytesOf = new Map([
    ["old", stale.bytes],
    ["new", current.bytes],
  ]);
  const song = await loadSong(
    async (path) => docs[path]!,
    async () => null,
    async (id) => {
      read.push(id);
      const bytes = bytesOf.get(id);
      return bytes ? contentOf(bytes) : null;
    },
    amazingGrace.id,
  );
  assert.deepEqual(song.arrangements[0]!.slides, { fingerprint: current.id });
  assert.deepEqual(read, ["new"], "only the newest .pro is read");
});

test("a .pro file the extension didn't make is hand-made; one that can't be downloaded is unread", async () => {
  const docs = fakeApi();
  const files = `/songs/${amazingGrace.id}/arrangements/${amazingGrace.arrangements[0]!.id}/attachments?per_page=100`;
  // Each file gets its own id, as in PCO: the fingerprint of an id is downloaded once.
  const load = (id: string, bytes: Uint8Array | null) => {
    docs[files] = {
      data: [slidesFile(id, "Amazing Grace.pro", "2026-12-05T10:00:00Z")],
    };
    return loadSong(
      async (path) => docs[path]!,
      async () => null,
      async () => bytes && contentOf(bytes),
      amazingGrace.id,
    );
  };
  const exported = encode(
    { uuid: { string: "0A1B2C3D-0000-4000-8000-000000000000" } },
    "Presentation",
    schema,
  );
  const fromProPresenter = await load("exported", exported);
  assert.equal(fromProPresenter.arrangements[0]!.slides, "handMade");
  const notPro = await load("text", new TextEncoder().encode("VERSE 1\nhello"));
  assert.equal(notPro.arrangements[0]!.slides, "handMade");
  const unreadable = await load("unreadable", null);
  assert.equal(unreadable.arrangements[0]!.slides, "unread");
});

test("an arrangement without a .pro file has no slides", async () => {
  const song = await loadSong(
    async (path) => fakeApi()[path]!,
    async () => null,
    enNl,
    amazingGrace.id,
  );
  assert.equal(song.arrangements[0]!.slides, null);
});

test("a plan gives its songs in order, a song planned twice once, one without arrangement too", async () => {
  const item = (id: string, songId?: string, arrangementId?: string) => ({
    id,
    type: "Item",
    attributes: { title: id },
    relationships: {
      ...(songId && { song: { data: { id: songId } } }),
      ...(arrangementId && { arrangement: { data: { id: arrangementId } } }),
    },
  });
  const docs: Record<string, Doc> = {
    "/plans/7/items?per_page=100": {
      data: [
        item("header"),
        item("one", "s1", "a1"),
        item("two", "s2", "a2"),
        item("again", "s1", "a1"),
        item("other arrangement", "s1", "a3"),
        item("no arrangement", "s4"),
      ],
    },
  };
  const asked: string[] = [];
  const songs = await plannedSongs(async (path) => {
    asked.push(path);
    return docs[path]!;
  }, "7");
  assert.deepEqual(songs, [
    { songId: "s1", arrangementId: "a1", title: "one" },
    { songId: "s2", arrangementId: "a2", title: "two" },
    { songId: "s1", arrangementId: "a3", title: "other arrangement" },
    { songId: "s4", arrangementId: null, title: "no arrangement" },
  ]);
  assert.equal(asked.length, 1);
});

test("a plan with more items than one page gives the songs of every page", async () => {
  const item = (id: string, songId: string, arrangementId: string) => ({
    id,
    type: "Item",
    attributes: { title: id },
    relationships: {
      song: { data: { id: songId } },
      arrangement: { data: { id: arrangementId } },
    },
  });
  const docs: Record<string, Doc> = {
    "/plans/7/items?per_page=100": {
      data: [item("one", "s1", "a1")],
      meta: { next: { offset: 100 } },
    },
    "/plans/7/items?per_page=100&offset=100": {
      data: [item("two", "s2", "a2")],
      meta: { next: { offset: 200 } },
    },
    "/plans/7/items?per_page=100&offset=200": {
      data: [item("three", "s3", "a3")],
    },
  };
  const asked: string[] = [];
  const songs = await plannedSongs(async (path) => {
    asked.push(path);
    return docs[path]!;
  }, "7");
  assert.deepEqual(songs, [
    { songId: "s1", arrangementId: "a1", title: "one" },
    { songId: "s2", arrangementId: "a2", title: "two" },
    { songId: "s3", arrangementId: "a3", title: "three" },
  ]);
  assert.equal(asked.length, 3);
});

test("paging leaves the first page as it came, so a get that caches it reads the same list again", async () => {
  const resource = (id: string) => ({ id, type: "Tag", attributes: {} });
  const pages: Record<string, Doc> = {
    "/tags?per_page=100": {
      data: [resource("1")],
      meta: { next: { offset: 100 } },
    },
    "/tags?per_page=100&offset=100": { data: [resource("2")] },
  };
  const cached = async (path: string) => pages[path]!;
  const first = await getAll(cached, "/tags?per_page=100");
  const again = await getAll(cached, "/tags?per_page=100");
  assert.deepEqual(again.data, first.data);
  assert.equal((again.data as unknown[]).length, 2);
});

test("paging adds the offset to a path without a query", async () => {
  const resource = (id: string) => ({
    id,
    type: "Tag",
    attributes: {},
  });
  const docs: Record<string, Doc> = {
    "/tags": {
      data: [resource("1")],
      meta: { next: { offset: 25 } },
    },
    "/tags?offset=25": { data: [resource("2")] },
  };
  const all = await getAll(async (path) => docs[path]!, "/tags");
  assert.deepEqual(all.data, [resource("1"), resource("2")]);
});

test("paging that doesn't move on stops with an error", async () => {
  const stuck: Doc = { data: [], meta: { next: { offset: 100 } } };
  await assert.rejects(
    getAll(async () => stuck, "/tags?per_page=100"),
    /doesn't advance/,
  );
});
