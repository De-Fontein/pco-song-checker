import { test } from "node:test";
import assert from "node:assert/strict";
import {
  getAll,
  groupIdOf,
  loadSong,
  plannedSongs,
  tagsWithControle,
} from "./pco.ts";
import type { Doc } from "./pco.ts";
import { slidesOf } from "./propresenter/slides.ts";
import { amazingGrace } from "./rules/fixtures/amazing-grace.ts";
import { fakeApi, groups, tag } from "./fake-pco.ts";

// The fixture keeps no text for its EN-NL file.
const unread = async (): Promise<Uint8Array | null> => null;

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
    unread,
    amazingGrace.id,
  );
  assert.deepEqual(song, amazingGrace);
  assert.ok(
    detected[0]!.startsWith("Amazing grace how sweet the sound\n"),
    "the language comes from the sung text, without headers",
  );
  assert.equal(
    asked.length,
    Object.keys(docs).length,
    "every document is fetched once",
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
    unread,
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
    unread,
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
    unread,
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

test("the EN-NL file of an arrangement is read by its attachment id", async () => {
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
    data: [txt("7", "Amazing Grace (ENG-NL).txt"), txt("8", "EN-NL.txt")],
  };
  const read: string[] = [];
  const load = (answer: Uint8Array | null) =>
    loadSong(
      async (path) => docs[path]!,
      async () => null,
      async (id) => {
        read.push(id);
        return answer;
      },
      amazingGrace.id,
    );
  const song = await load(new TextEncoder().encode("VERSE 1\r\nAmazing grace"));
  assert.deepEqual(song.arrangements[0]!.bilingual, {
    filename: "EN-NL.txt",
    text: "VERSE 1\r\nAmazing grace",
  });
  assert.deepEqual(read, ["8"], "only the file named EN-NL.txt is read");
  const failed = await load(null);
  assert.deepEqual(failed.arrangements[0]!.bilingual, {
    filename: "EN-NL.txt",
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
      return bytesOf.get(id) ?? null;
    },
    amazingGrace.id,
  );
  assert.deepEqual(song.arrangements[0]!.slides, { fingerprint: current.id });
  assert.deepEqual(read, ["new"], "only the newest .pro is read");
});

test("a .pro file that can't be read or isn't one has no fingerprint", async () => {
  const docs = fakeApi();
  const files = `/songs/${amazingGrace.id}/arrangements/${amazingGrace.arrangements[0]!.id}/attachments?per_page=100`;
  docs[files] = {
    data: [slidesFile("1", "Amazing Grace.pro", "2026-12-05T10:00:00Z")],
  };
  const load = (bytes: Uint8Array | null) =>
    loadSong(
      async (path) => docs[path]!,
      async () => null,
      async () => bytes,
      amazingGrace.id,
    );
  const notPro = await load(new TextEncoder().encode("VERSE 1\nhello"));
  assert.deepEqual(notPro.arrangements[0]!.slides, { fingerprint: null });
  const unreadable = await load(null);
  assert.deepEqual(unreadable.arrangements[0]!.slides, { fingerprint: null });
});

test("an arrangement without a .pro file has no slides", async () => {
  const song = await loadSong(
    async (path) => fakeApi()[path]!,
    async () => null,
    unread,
    amazingGrace.id,
  );
  assert.equal(song.arrangements[0]!.slides, null);
});

test("a plan gives its songs in order, a song planned twice once", async () => {
  const item = (id: string, songId?: string, arrangementId?: string) => ({
    id,
    type: "Item",
    attributes: { title: id },
    relationships:
      songId && arrangementId
        ? {
            song: { data: { id: songId } },
            arrangement: { data: { id: arrangementId } },
          }
        : {},
  });
  const docs: Record<string, Doc> = {
    "/plans/7/items?per_page=100": {
      data: [
        item("header"),
        item("one", "s1", "a1"),
        item("two", "s2", "a2"),
        item("again", "s1", "a1"),
        item("other arrangement", "s1", "a3"),
      ],
    },
  };
  const asked: string[] = [];
  const songs = await plannedSongs(async (path) => {
    asked.push(path);
    return docs[path]!;
  }, "7");
  assert.deepEqual(songs, [
    { songId: "s1", arrangementId: "a1" },
    { songId: "s2", arrangementId: "a2" },
    { songId: "s1", arrangementId: "a3" },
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
    { songId: "s1", arrangementId: "a1" },
    { songId: "s2", arrangementId: "a2" },
    { songId: "s3", arrangementId: "a3" },
  ]);
  assert.equal(asked.length, 3);
});

test("paging adds the offset to a path without a query, and keeps what is included", async () => {
  const resource = (id: string) => ({
    id,
    type: "Tag",
    attributes: {},
  });
  const docs: Record<string, Doc> = {
    "/tags": {
      data: [resource("1")],
      included: [resource("i1")],
      meta: { next: { offset: 25 } },
    },
    "/tags?offset=25": { data: [resource("2")], included: [resource("i2")] },
  };
  const all = await getAll(async (path) => docs[path]!, "/tags");
  assert.deepEqual(all.data, [resource("1"), resource("2")]);
  assert.deepEqual(all.included, [resource("i1"), resource("i2")]);
});

test("paging that doesn't move on stops with an error", async () => {
  const stuck: Doc = { data: [], meta: { next: { offset: 100 } } };
  await assert.rejects(
    getAll(async () => stuck, "/tags?per_page=100"),
    /doesn't advance/,
  );
});

test("a song loaded without slides leaves its .pro files unread", async () => {
  const docs = fakeApi();
  const files = `/songs/${amazingGrace.id}/arrangements/${amazingGrace.arrangements[0]!.id}/attachments?per_page=100`;
  docs[files] = {
    data: [slidesFile("1", "Amazing Grace.pro", "2026-12-05T10:00:00Z")],
  };
  const read: string[] = [];
  const song = await loadSong(
    async (path) => docs[path]!,
    async () => null,
    async (id) => {
      read.push(id);
      return null;
    },
    amazingGrace.id,
    undefined,
    { slides: false },
  );
  assert.equal(song.arrangements[0]!.slides, "unread");
  assert.deepEqual(read, []);
});
