import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import type { Reply, Request } from "./background.ts";
import type { Doc } from "./pco.ts";
import { fakeApi, tag } from "./fake-pco.ts";
import { amazingGrace } from "./rules/fixtures/amazing-grace.ts";

// A fake chrome.storage and PCO token endpoint that accepts each refresh token once, as OAuth 2.1 asks for public apps.
let store: Record<string, unknown> = {};
let refreshCalls = 0;
let omitRefreshToken = false;
let tokenAnswer: Record<string, unknown> = {};
let readDelay = 0;
let tokenStatus = 200;
const used = new Set<string>();
// The PCO API: GET answers by path below /services/v2, and every other call recorded as it was sent.
const API = "https://api.planningcenteronline.com/services/v2";
let docs: Record<string, Doc> = {};
let writes: { method: string; path: string; body: unknown }[] = [];
// How many API calls PCO answers with 429 before it lets them through again.
let rateLimited = 0;
// The text behind each attachment id, served from the short-lived S3 link PCO's open call answers with.
const S3 = "https://s3.amazonaws.com/planning_center/";
let files: Record<string, string> = {};
// What chrome.runtime.getPlatformInfo says the computer runs.
let os = "win";
// A PATCH changes what the next GET returns, as in PCO.
function savePatch(path: string, attributes: Record<string, unknown>) {
  const [, songs, songId, arrangements, arrangementId] = path.split("/");
  const resources =
    arrangements === "arrangements"
      ? (docs[`/${songs}/${songId}/arrangements?per_page=100`]!.data as {
          id: string;
          attributes: Record<string, unknown>;
        }[])
      : [
          docs[path]!.data as {
            id: string;
            attributes: Record<string, unknown>;
          },
        ];
  const target = resources.find((r) => r.id === (arrangementId ?? songId))!;
  Object.assign(target.attributes, attributes);
}
let onMessage: (
  req: Request,
  sender: unknown,
  respond: (reply: Reply) => void,
) => void;

Object.assign(globalThis, {
  chrome: {
    i18n: {
      detectLanguage: async () => ({ isReliable: false, languages: [] }),
    },
    runtime: {
      getPlatformInfo: async () => ({ os }),
      onMessage: {
        addListener: (listener: typeof onMessage) => {
          onMessage = listener;
        },
      },
    },
    storage: {
      local: {
        // Reads the value at call time and answers after readDelay, like a slow storage read.
        get: async (key: string) => {
          const value = key in store ? { [key]: store[key] } : {};
          await new Promise((r) => setTimeout(r, readDelay));
          return value;
        },
        set: async (items: Record<string, unknown>) => {
          Object.assign(store, items);
        },
        remove: async (key: string) => {
          delete store[key];
        },
      },
    },
  },
  fetch: async (
    url: string,
    init: { method?: string; body: URLSearchParams | string },
  ) => {
    if (url.startsWith(API)) {
      if (rateLimited > 0) {
        rateLimited--;
        return new Response("", {
          status: 429,
          headers: { "Retry-After": "0" },
        });
      }
      const path = url.slice(API.length);
      const method = init?.method ?? "GET";
      const opened = path.match(/^\/attachments\/(\w+)\/open$/);
      if (method === "POST" && opened) {
        return Response.json({
          data: { attributes: { attachment_url: S3 + opened[1] } },
        });
      }
      if (method !== "GET") {
        const body = JSON.parse(init.body as string);
        writes.push({ method, path, body });
        if (method === "PATCH") {
          savePatch(path, body.data.attributes);
        }
        return new Response(null, { status: method === "POST" ? 204 : 200 });
      }
      return docs[path]
        ? Response.json(docs[path])
        : new Response("", { status: 404 });
    }
    if (url.startsWith(S3)) {
      const text = files[url.slice(S3.length)];
      return text === undefined
        ? new Response("", { status: 403 })
        : new Response(text);
    }
    refreshCalls++;
    const old = (init.body as URLSearchParams).get("refresh_token")!;
    await new Promise((r) => setTimeout(r, 10));
    if (tokenStatus !== 200) {
      return new Response("", { status: tokenStatus });
    }
    if (used.has(old)) {
      return new Response('{"error":"invalid_grant"}', { status: 400 });
    }
    used.add(old);
    return Response.json({
      access_token: `access-${refreshCalls}`,
      expires_in: 7200,
      ...(omitRefreshToken ? {} : { refresh_token: `refresh-${refreshCalls}` }),
      ...tokenAnswer,
    });
  },
});
const { accessToken } = await import("./background.ts");

function send(req: Request): Promise<Reply> {
  return new Promise((respond) => onMessage(req, {}, respond));
}

beforeEach(() => {
  store = {
    tokens: {
      access: "old",
      refresh: "refresh-0",
      expiresAt: Date.now() - 1000,
    },
  };
  refreshCalls = 0;
  omitRefreshToken = false;
  tokenAnswer = {};
  readDelay = 0;
  tokenStatus = 200;
  used.clear();
  docs = fakeApi();
  writes = [];
  rateLimited = 0;
  files = {};
  os = "win";
});

const songPath = `/songs/${amazingGrace.id}`;
const arrangementId = amazingGrace.arrangements[0]!.id;
const arrangementPath = `${songPath}/arrangements/${arrangementId}`;
const songDoc = () =>
  docs[songPath]!.data as { attributes: Record<string, unknown> };
const permission = (songPermissions: string) => {
  docs["/me"] = {
    data: {
      id: "1",
      type: "Person",
      attributes: { song_permissions: songPermissions },
    },
  };
};
const fix = (
  rule: string,
  arrangement: string | null = null,
  songId = amazingGrace.id,
) => send({ type: "fix", songId, arrangementId: arrangement, rule });

test("Editors and Administrators may edit", async () => {
  for (const level of ["Editor", "Administrator"]) {
    permission(level);
    const reply = await send({ type: "loadSong", songId: amazingGrace.id });
    assert.equal(reply.kind === "loaded" && reply.canEdit, true, level);
  }
});

test("Viewers and Scheduled Viewers may not edit", async () => {
  for (const level of ["Viewer", "Scheduled Viewer"]) {
    permission(level);
    const reply = await send({ type: "loadSong", songId: amazingGrace.id });
    assert.equal(reply.kind === "loaded" && reply.canEdit, false, level);
  }
});

test("a failing permission lookup means no editing", async () => {
  const reply = await send({ type: "loadSong", songId: amazingGrace.id });
  assert.equal(reply.kind, "loaded");
  assert.equal(reply.kind === "loaded" && reply.canEdit, false);
});

test("the copyright fix saves the cleaned copyright on the song", async () => {
  songDoc().attributes.copyright = " © 2010 Thankyou Music";
  const reply = await fix("ruleCopyrightClean");
  assert.deepEqual(writes, [
    {
      method: "PATCH",
      path: songPath,
      body: {
        data: {
          type: "Song",
          id: amazingGrace.id,
          attributes: { copyright: "2010 Thankyou Music" },
        },
      },
    },
  ]);
  assert.equal(reply.kind === "loaded" && reply.song.id, amazingGrace.id);
});

test("a finding fixed elsewhere meanwhile writes nothing", async () => {
  songDoc().attributes.copyright = "2010 Thankyou Music";
  const reply = await fix("ruleCopyrightClean");
  assert.deepEqual(writes, []);
  assert.equal(reply.kind, "loaded");
});

test("Controle goes to To Do with the arrangement's other tags kept", async () => {
  docs[`${arrangementPath}/tags?per_page=100`] = {
    data: [tag("Engels", "2"), tag("Done", "4")],
  };
  docs["/tag_groups/4/tags?per_page=100"] = {
    data: [tag("To Do", "4"), tag("Done", "4")],
  };
  const arrangements = docs[`${songPath}/arrangements?per_page=100`]!.data as {
    attributes: Record<string, unknown>;
  }[];
  arrangements[0]!.attributes.bpm = null; // an open error, so Done is wrong
  await fix("ruleControleDone", arrangementId);
  assert.deepEqual(writes, [
    {
      method: "POST",
      path: `${arrangementPath}/assign_tags`,
      body: {
        data: {
          type: "TagAssignment",
          attributes: {},
          relationships: {
            tags: {
              data: [
                { type: "Tag", id: "Engels" },
                { type: "Tag", id: "To Do" },
              ],
            },
          },
        },
      },
    },
  ]);
});

test("an arrangement of another song is refused", async () => {
  const reply = await fix("ruleTrailingSpaces", "999");
  assert.equal(reply.kind, "failed");
  assert.deepEqual(writes, []);
});

test("a rule without an API fix is refused", async () => {
  const reply = await fix("ruleCcliNumber");
  assert.equal(reply.kind, "failed");
  assert.deepEqual(writes, []);
});

test("a song id that isn't a number is refused", async () => {
  const reply = await fix("ruleCopyrightClean", null, "../people/1");
  assert.equal(reply.kind, "failed");
  assert.deepEqual(writes, []);
});

test("parallel calls with an expired token share one refresh", async () => {
  const tokens = await Promise.all([
    accessToken(),
    accessToken(),
    accessToken(),
  ]);
  assert.deepEqual(tokens, ["access-1", "access-1", "access-1"]);
  assert.equal(refreshCalls, 1);
  assert.equal((store.tokens as { refresh: string }).refresh, "refresh-1");
});

test("a refresh answer without a refresh token keeps the old one", async () => {
  omitRefreshToken = true;
  await accessToken();
  assert.equal((store.tokens as { refresh: string }).refresh, "refresh-0");
});

test("a call whose storage read ends after a refresh still gets the fresh token", async () => {
  const first = accessToken();
  await new Promise((r) => setTimeout(r, 1));
  readDelay = 30; // this read sees the expired tokens, but answers after the refresh is done
  const tokens = await Promise.all([first, accessToken()]);
  assert.deepEqual(tokens, ["access-1", "access-1"]);
  assert.equal(refreshCalls, 1);
});

test("a token answer without expires_in signs the user out", async () => {
  tokenAnswer = { expires_in: undefined };
  await assert.rejects(accessToken());
  assert.equal(store.tokens, undefined);
});

test("a refresh token PCO refuses signs the user out", async () => {
  used.add("refresh-0");
  await assert.rejects(accessToken());
  assert.equal(store.tokens, undefined);
});

test("signing out during a refresh leaves no tokens behind", async () => {
  const refreshing = accessToken();
  const reply = await send({ type: "signOut" });
  await refreshing;
  assert.deepEqual(reply, { kind: "signedOut" });
  assert.equal(store.tokens, undefined);
});

test("a token endpoint that is down keeps the user signed in", async () => {
  tokenStatus = 503;
  await assert.rejects(accessToken(), /HTTP 503/);
  assert.equal((store.tokens as { refresh: string }).refresh, "refresh-0");
});

const listedArrangement = () =>
  (
    docs[`${songPath}/arrangements?per_page=100`]!.data as {
      attributes: Record<string, unknown>;
    }[]
  )[0]!;
const renameSequence = (oldChart: string, songId = amazingGrace.id) =>
  send({ type: "renameSequence", songId, arrangementId, oldChart });

test("a header fixed in the editor renames its sequence item", async () => {
  listedArrangement().attributes.sequence = ["Verse 1"];
  const reply = await renameSequence("VERSE 1\nEen");
  assert.deepEqual(writes, [
    {
      method: "PATCH",
      path: arrangementPath,
      body: {
        data: {
          type: "Arrangement",
          id: arrangementId,
          attributes: { sequence: ["Verse"] },
        },
      },
    },
  ]);
  assert.equal(reply.kind, "loaded");
});

test("a sequence the header fix doesn't change writes nothing", async () => {
  listedArrangement().attributes.sequence = ["Verse"];
  await renameSequence("VERSE\nEen");
  assert.deepEqual(writes, []);
});

test("a sequence rename for an arrangement of another song is refused", async () => {
  const reply = await send({
    type: "renameSequence",
    songId: amazingGrace.id,
    arrangementId: "999",
    oldChart: "VERSE 1\nEen",
  });
  assert.equal(reply.kind, "failed");
  assert.deepEqual(writes, []);
});

test("two fixes clicked at once both stay", async () => {
  listedArrangement().attributes.chord_chart = "VERSE\nHeer  \nU bent ‘goed’";
  await Promise.all([
    fix("ruleTrailingSpaces", arrangementId),
    fix("ruleSpecialCharacters", arrangementId),
  ]);
  assert.equal(
    listedArrangement().attributes.chord_chart,
    "VERSE\nHeer\nU bent 'goed'",
  );
});

test("a rate limit answer waits and tries again", async () => {
  songDoc().attributes.copyright = " © 2010 Thankyou Music";
  rateLimited = 3;
  const reply = await fix("ruleCopyrightClean");
  assert.equal(reply.kind, "loaded");
  assert.equal(writes.length, 1);
});

test("an Editor's song comes with its fixable findings", async () => {
  permission("Editor");
  songDoc().attributes.copyright = "© 2010 Thankyou Music";
  const reply = await send({ type: "loadSong", songId: amazingGrace.id });
  assert.ok(
    reply.kind === "loaded" &&
      reply.fixable.some(
        (f) => f.rule === "ruleCopyrightClean" && f.arrangementId === null,
      ),
  );
});

test("a Viewer's song comes with nothing fixable", async () => {
  permission("Viewer");
  songDoc().attributes.copyright = "© 2010 Thankyou Music";
  const reply = await send({ type: "loadSong", songId: amazingGrace.id });
  assert.deepEqual(reply.kind === "loaded" && reply.fixable, []);
});

test("a fix that wrote says it saved", async () => {
  songDoc().attributes.copyright = "© 2010 Thankyou Music";
  const reply = await fix("ruleCopyrightClean");
  assert.equal(reply.kind === "loaded" && reply.saved, true);
});

test("a fix with nothing left to do says it didn't save", async () => {
  songDoc().attributes.copyright = "2010 Thankyou Music";
  const reply = await fix("ruleCopyrightClean");
  assert.equal(reply.kind === "loaded" && reply.saved, false);
});

// Amazing Grace's EN-NL file is its arrangement's third attachment, so fake-pco gives it id 2.
test("a song comes with the text of its EN-NL file", async () => {
  files["2"] = "VERSE 1\r\nAmazing grace how sweet the sound";
  const reply = await send({ type: "loadSong", songId: amazingGrace.id });
  assert.equal(reply.kind, "loaded");
  assert.deepEqual(
    reply.kind === "loaded" && reply.song.arrangements[0]!.bilingual,
    {
      filename: "Amazing Grace EN-NL.txt",
      text: "VERSE 1\r\nAmazing grace how sweet the sound",
    },
  );
  assert.deepEqual(writes, [], "opening a file is no write");
});

test("an EN-NL file that can't be read leaves its text out, and the song still loads", async () => {
  const reply = await send({ type: "loadSong", songId: amazingGrace.id });
  assert.equal(reply.kind, "loaded");
  assert.deepEqual(
    reply.kind === "loaded" && reply.song.arrangements[0]!.bilingual,
    {
      filename: "Amazing Grace EN-NL.txt",
      text: null,
    },
  );
});

const planItems = "/plans/7/items?per_page=100&include=song,arrangement";
const planWith = (title: string) => {
  docs[planItems] = {
    data: [
      {
        id: "i1",
        type: "Item",
        attributes: { title },
        relationships: {
          song: { data: { id: "5" } },
          arrangement: { data: { id: "6" } },
        },
      },
    ],
    included: [
      { id: "5", type: "Song", attributes: { title } },
      { id: "6", type: "Arrangement", attributes: { lyrics: "VERSE\nline" } },
    ],
  };
  docs["/songs/5/arrangements/6/attachments?per_page=100"] = { data: [] };
};

test("a plan export names the files for the computer's system", async () => {
  planWith("Wie is Hij?");
  const onWindows = await send({ type: "exportPlan", planId: "7" });
  assert.equal(onWindows.kind, "exported");
  assert.deepEqual(onWindows.kind === "exported" && onWindows.files, [
    { name: "Wie is Hij-.txt", text: "VERSE\n\nline" },
  ]);
  os = "mac";
  const onMac = await send({ type: "exportPlan", planId: "7" });
  assert.deepEqual(onMac.kind === "exported" && onMac.files, [
    { name: "Wie is Hij?.txt", text: "VERSE\n\nline" },
  ]);
});

test("an arrangement export saves its lyrics and its EN-NL file", async () => {
  docs[`${arrangementPath}/attachments?per_page=100`] = {
    data: [
      { id: "77", type: "Attachment", attributes: { filename: "EN-NL.txt" } },
    ],
  };
  files["77"] = "VERSE\r\nEnglish\r\n\r\nNederlands\r\n";
  const reply = await send({
    type: "exportArrangement",
    songId: amazingGrace.id,
    arrangementId,
  });
  assert.deepEqual(reply.kind === "exported" && reply.files, [
    {
      name: `${amazingGrace.title}.txt`,
      text: "VERSE 1\n\nAmazing grace how sweet the sound",
    },
    {
      name: `${amazingGrace.title} (EN-NL).txt`,
      text: "VERSE\r\nEnglish\r\n\r\nNederlands\r\n",
    },
  ]);
});

test("an arrangement export of an arrangement of another song is refused", async () => {
  const reply = await send({
    type: "exportArrangement",
    songId: amazingGrace.id,
    arrangementId: "999",
  });
  assert.equal(reply.kind, "failed");
});

test("an export for an id that isn't a number is refused", async () => {
  const reply = await send({ type: "exportPlan", planId: "7/../../me" });
  assert.equal(reply.kind, "failed");
});
