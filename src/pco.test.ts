import { test } from "node:test";
import assert from "node:assert/strict";
import {
  arrangementForExport,
  groupIdOf,
  loadSong,
  planForExport,
  tagsWithControle,
} from "./pco.ts";
import type { Doc } from "./pco.ts";
import { amazingGrace } from "./rules/fixtures/amazing-grace.ts";
import { fakeApi, groups, tag } from "./fake-pco.ts";

// The fixture keeps no text for its EN-NL file.
const unread = async (): Promise<string | null> => null;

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
  const load = (answer: string | null) =>
    loadSong(
      async (path) => docs[path]!,
      async () => null,
      async (id) => {
        read.push(id);
        return answer;
      },
      amazingGrace.id,
    );
  const song = await load("VERSE 1\r\nAmazing grace");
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

// A plan with a header, two songs, one of them twice, and an EN-NL file on the English one.
const planDocs = (): Record<string, Doc> => ({
  "/plans/7/items?per_page=100&include=song,arrangement": {
    data: [
      { id: "i1", type: "Item", attributes: { title: "START" } },
      {
        id: "i2",
        type: "Item",
        attributes: { title: "Ancient Of Days" },
        relationships: {
          song: { data: { id: "s1" } },
          arrangement: { data: { id: "a1" } },
        },
      },
      {
        id: "i3",
        type: "Item",
        attributes: { title: "Stille Nacht (anders)" },
        relationships: {
          song: { data: { id: "s2" } },
          arrangement: { data: { id: "a2" } },
        },
      },
      {
        id: "i4",
        type: "Item",
        attributes: { title: "Ancient Of Days" },
        relationships: {
          song: { data: { id: "s1" } },
          arrangement: { data: { id: "a1" } },
        },
      },
    ],
    included: [
      { id: "s1", type: "Song", attributes: { title: "Ancient Of Days" } },
      { id: "s2", type: "Song", attributes: { title: "Stille Nacht" } },
      { id: "a1", type: "Arrangement", attributes: { lyrics: "VERSE\nEN" } },
      { id: "a2", type: "Arrangement", attributes: { lyrics: "VERSE\nNL" } },
    ],
  },
  "/songs/s1/arrangements/a1/attachments?per_page=100": {
    data: [
      {
        id: "f1",
        type: "Attachment",
        attributes: { filename: "EN-NL.txt", pco_type: "AttachmentS3" },
      },
    ],
  },
  "/songs/s2/arrangements/a2/attachments?per_page=100": { data: [] },
});

test("a plan gives its songs in order, with the song title and the EN-NL text", async () => {
  const docs = planDocs(),
    asked: string[] = [];
  const get = async (path: string) => {
    asked.push(path);
    assert.ok(docs[path], `unexpected call: ${path}`);
    return docs[path]!;
  };
  const read = async (id: string) => (id === "f1" ? "VERSE\nEN\n\nNL" : null);
  const songs = await planForExport(get, read, "7");
  assert.deepEqual(songs, [
    {
      arrangementId: "a1",
      title: "Ancient Of Days",
      lyrics: "VERSE\nEN",
      bilingual: { text: "VERSE\nEN\n\nNL" },
    },
    {
      arrangementId: "a2",
      title: "Stille Nacht",
      lyrics: "VERSE\nNL",
      bilingual: null,
    },
  ]);
  assert.equal(asked.length, 3, "a song in the plan twice is fetched once");
});

test("one arrangement gives its song title, lyrics and EN-NL text", async () => {
  const docs: Record<string, Doc> = {
    "/songs/s1": {
      data: { id: "s1", type: "Song", attributes: { title: "Yet Not I" } },
    },
    "/songs/s1/arrangements/a1": {
      data: { id: "a1", type: "Arrangement", attributes: { lyrics: "VERSE" } },
    },
    "/songs/s1/arrangements/a1/attachments?per_page=100": {
      data: [
        {
          id: "f1",
          type: "Attachment",
          attributes: { filename: "Yet Not I (ENG-NL).txt" },
        },
      ],
    },
  };
  const song = await arrangementForExport(
    async (path) => docs[path]!,
    async () => null,
    "s1",
    "a1",
  );
  assert.deepEqual(song, {
    arrangementId: "a1",
    title: "Yet Not I",
    lyrics: "VERSE",
    bilingual: { text: null },
  });
});
