import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import type { PlanReply, ReplyTo, Request } from "./background.ts";
import type { RuleId } from "./rules/severity.ts";
import type { Doc } from "./pco.ts";
import { fakeApi, tag } from "./fake-pco.ts";
import { challengeFor } from "./pkce.ts";
import { slidesOf } from "./propresenter/slides.ts";
import { checkSong } from "./rules/check.ts";
import { amazingGrace } from "./rules/fixtures/amazing-grace.ts";
import type { Song } from "./rules/types.ts";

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
// How many calls the API got, writes and opening files included.
let apiCalls = 0;
// How many API calls PCO answers with 429 before it lets them through again.
let rateLimited = 0;
// The bytes behind each attachment id, served from the short-lived S3 link PCO's open call answers with.
const S3 = "https://s3.amazonaws.com/planning_center/";
let files: Record<string, string | Uint8Array> = {};
// The upload host: what it was sent is recorded in writes, and its answer is a list of Files, as PCO's is.
const UPLOAD = "https://upload.planningcenteronline.com/v2/files";
let uploads: Record<string, Uint8Array> = {};
// PCO refuses to attach the uploaded file.
let attachFails = false;
// What the settings page saved, whether reading it fails, and how often the page was opened.
let severities: Record<string, string> = {};
let settingsBroken = false;
let settingsOpened = 0;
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
type Entry = { id: string; type: string; attributes: Record<string, unknown> };
// Attaching a file adds it to the arrangement's attachments; deleting removes it. As in PCO, a file just attached
// can't be downloaded yet: PCO needs a few seconds before its open call answers.
let attached = 0;
// A file with the name of one that is there overwrites it and keeps its id (seen in PCO on 24 December 2026).
function attach(path: string, attributes: Record<string, unknown>): string {
  const list = docs[`${path}?per_page=100`]!.data as Entry[];
  const sameName = list.find(
    (a) => a.attributes.filename === attributes.filename,
  );
  if (sameName) {
    return sameName.id;
  }
  const id = `attached${++attached}`;
  list.push({
    id,
    type: "Attachment",
    attributes: {
      filename: attributes.filename,
      pco_type: "AttachmentS3",
      content_type: null,
      created_at: new Date(Date.now() + attached * 1000).toISOString(),
    },
  });
  return id;
}
function detach(path: string) {
  const slash = path.lastIndexOf("/");
  const id = path.slice(slash + 1);
  const listPath = `${path.slice(0, slash)}?per_page=100`;
  const list = docs[listPath]!.data as Entry[];
  docs[listPath] = { data: list.filter((a) => a.id !== id) };
}
let onMessage: (
  req: Request,
  sender: unknown,
  respond: (reply: any) => void,
) => boolean;
// What the sign-in window comes back with, given the address it was opened with.
let signInAnswer: (opened: URL) => Record<string, string>;
let signInUrl: URL;
let tokenRequest: URLSearchParams;

Object.assign(globalThis, {
  chrome: {
    identity: {
      getRedirectURL: () => "https://extension.example/",
      launchWebAuthFlow: async ({ url }: { url: string }) => {
        signInUrl = new URL(url);
        const answer = new URLSearchParams(signInAnswer(signInUrl));
        return `https://extension.example/?${answer}`;
      },
    },
    i18n: {
      getMessage: (name: string, subs: string[] = []) =>
        [name, ...subs].join(" "),
      detectLanguage: async () => ({ isReliable: false, languages: [] }),
    },
    runtime: {
      openOptionsPage: async () => {
        settingsOpened++;
      },
      onMessage: {
        addListener: (listener: typeof onMessage) => {
          onMessage = listener;
        },
      },
    },
    storage: {
      sync: {
        get: async () => {
          if (settingsBroken) {
            throw new Error("storage.sync is off");
          }
          return Object.fromEntries(
            Object.entries(severities).map(([k, v]) => [`severity.${k}`, v]),
          );
        },
      },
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
    init: {
      method?: string;
      headers?: Record<string, string>;
      body?: URLSearchParams | FormData | string;
    },
  ) => {
    if (url === UPLOAD) {
      const file = (init.body as FormData).get("file") as File;
      const id = `upload-${Object.keys(uploads).length + 1}`;
      uploads[id] = new Uint8Array(await file.arrayBuffer());
      writes.push({
        method: "POST",
        path: UPLOAD,
        body: {
          filename: file.name,
          size: file.size,
          authorization: init.headers?.Authorization,
        },
      });
      const stored = { id, type: "File", attributes: { name: file.name } };
      return Response.json({ data: [stored] });
    }
    if (url.startsWith(API)) {
      apiCalls++;
      if (rateLimited > 0) {
        rateLimited--;
        return new Response("", {
          status: 429,
          headers: { "Retry-After": "0" },
        });
      }
      const path = url.slice(API.length);
      const method = init?.method ?? "GET";
      const opened = path.match(/^\/attachments\/([\w-]+)\/open$/);
      if (method === "POST" && opened) {
        return Response.json({
          data: { attributes: { attachment_url: S3 + opened[1] } },
        });
      }
      if (method !== "GET") {
        const body = init.body ? JSON.parse(init.body as string) : null;
        writes.push({ method, path, body });
        if (method === "PATCH") {
          savePatch(path, body.data.attributes);
        }
        if (path.endsWith("/attachments")) {
          if (attachFails) {
            return new Response("", { status: 500 });
          }
          const id = attach(path, body.data.attributes);
          return Response.json(
            { data: { id, type: "Attachment" } },
            { status: 201 },
          );
        }
        if (method === "DELETE") {
          detach(path);
        }
        return new Response(null, { status: method === "POST" ? 204 : 200 });
      }
      return docs[path]
        ? Response.json(docs[path])
        : new Response("", { status: 404 });
    }
    if (url.startsWith(S3)) {
      const content = files[url.slice(S3.length)];
      return content === undefined
        ? new Response("", { status: 403 })
        : new Response(
            typeof content === "string" ? content : new Uint8Array(content),
          );
    }
    refreshCalls++;
    tokenRequest = init.body as URLSearchParams;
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

function send<R extends Request>(req: R): Promise<ReplyTo<R>> {
  return new Promise((respond) => {
    const answersLater = onMessage(req, {}, respond);
    assert.equal(answersLater, true, "or the browser drops the reply");
  });
}

beforeEach(() => {
  severities = {};
  settingsBroken = false;
  settingsOpened = 0;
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
  apiCalls = 0;
  // Amazing Grace's translation: its arrangement's third attachment, which fake-pco gives id 2.
  files = { "2": amazingGrace.arrangements[0]!.translation!.text! };
  uploads = {};
  attachFails = false;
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
  rule: RuleId,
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

// A failed lookup only hides the fix buttons, but a refused token must not be taken for one.
test("a token PCO refuses on the permission lookup signs the user out", async () => {
  await withFetch(
    (url) =>
      url === `${API}/me`
        ? Promise.resolve(new Response("", { status: 401 }))
        : null,
    async () => {
      const reply = await send({ type: "loadSong", songId: amazingGrace.id });
      assert.equal(reply.kind, "signedOut");
      assert.equal(store.tokens, undefined);
    },
  );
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
  assert.equal(reply.kind === "loaded" && reply.saved, true);
});

test("a finding fixed elsewhere meanwhile writes nothing", async () => {
  songDoc().attributes.copyright = "2010 Thankyou Music";
  const reply = await fix("ruleCopyrightClean");
  assert.deepEqual(writes, []);
  assert.equal(reply.kind === "loaded" && reply.saved, false);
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

test("a fix on a song with several arrangements changes only the one asked for", async () => {
  const [first] = amazingGrace.arrangements;
  const chordChart = "VERSE\nHeer  ";
  docs = fakeApi({
    ...amazingGrace,
    arrangements: [
      { ...first!, chordChart },
      { ...first!, id: "222", chordChart },
    ],
  });
  await fix("ruleTrailingSpaces", "222");
  assert.deepEqual(
    writes.map((w) => `${w.method} ${w.path}`),
    [`PATCH ${songPath}/arrangements/222`],
  );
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

test("signing in trades the code, with the verifier behind the challenge, for tokens", async () => {
  store = {};
  signInAnswer = (opened) => ({
    code: "the-code",
    state: opened.searchParams.get("state")!,
  });
  assert.deepEqual(await send({ type: "signIn" }), { kind: "signedIn" });
  assert.equal(tokenRequest.get("grant_type"), "authorization_code");
  assert.equal(tokenRequest.get("code"), "the-code");
  assert.equal(
    await challengeFor(tokenRequest.get("code_verifier")!),
    signInUrl.searchParams.get("code_challenge"),
  );
  assert.equal(await accessToken(), "access-1");
});

test("a sign-in answer with another state is refused, so nobody can slip in their own code", async () => {
  store = {};
  signInAnswer = () => ({ code: "the-code", state: "someone-else" });
  const reply = await send({ type: "signIn" });
  assert.equal(reply.kind, "failed");
  assert.equal(refreshCalls, 0, "the code is never used");
  assert.equal(store.tokens, undefined);
});

test("a sign-in the user declines says why", async () => {
  store = {};
  signInAnswer = (opened) => ({
    error: "access_denied",
    state: opened.searchParams.get("state")!,
  });
  assert.deepEqual(await send({ type: "signIn" }), {
    kind: "failed",
    error: "sign-in refused: access_denied",
  });
  assert.equal(store.tokens, undefined);
});

test("without tokens every request is answered as signed out", async () => {
  store = {};
  assert.deepEqual(
    [
      await send({ type: "loadSong", songId: amazingGrace.id }),
      await fix("ruleCopyrightClean"),
      await send({ type: "planSlides", planId: "7" }),
    ],
    Array(3).fill({ kind: "signedOut" }),
  );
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

test("a rule set to none isn't fixed", async () => {
  permission("Editor");
  severities = { ruleCopyrightClean: "none" };
  await send({
    type: "fix",
    songId: amazingGrace.id,
    arrangementId: null,
    rule: "ruleCopyrightClean",
  });
  assert.deepEqual(writes, []);
});

test("a song says whether the user can edit it, so the panel offers fixes only then", async () => {
  for (const [level, canEdit] of [
    ["Editor", true],
    ["Viewer", false],
  ] as const) {
    permission(level);
    const reply = await send({ type: "loadSong", songId: amazingGrace.id });
    assert.equal(reply.kind === "loaded" && reply.canEdit, canEdit, level);
  }
});

// Amazing Grace's translation is its arrangement's third attachment, so fake-pco gives it id 2.
test("a song comes with the text of its translation", async () => {
  files["2"] = "VERSE 1\r\nGenade, wat een mooi geluid";
  const reply = await send({ type: "loadSong", songId: amazingGrace.id });
  assert.equal(reply.kind, "loaded");
  assert.deepEqual(
    reply.kind === "loaded" && reply.song.arrangements[0]!.translation,
    {
      text: "VERSE 1\r\nGenade, wat een mooi geluid",
    },
  );
  assert.deepEqual(writes, [], "opening a file is no write");
});

test("a translation that can't be read leaves its text out, and the song still loads", async () => {
  delete files["2"];
  const reply = await send({ type: "loadSong", songId: amazingGrace.id });
  assert.equal(reply.kind, "loaded");
  assert.deepEqual(
    reply.kind === "loaded" && reply.song.arrangements[0]!.translation,
    {
      text: null,
    },
  );
});

const oldTranslation = amazingGrace.arrangements[0]!.translation!.text;
const saveTranslation = (before: string | null, text = "VERSE 1\nNieuw\n") =>
  send({
    type: "saveTranslation",
    songId: amazingGrace.id,
    arrangementId,
    text,
    before,
  });
const loadTranslation = (songId = amazingGrace.id) =>
  send({ type: "loadTranslation", songId, arrangementId });
const removeTranslation = () => {
  const path = `${arrangementPath}/attachments?per_page=100`;
  const list = docs[path]!.data as Entry[];
  docs[path] = { data: list.filter((a) => a.id !== "2") };
};

test("the Dutch box loads only the lyrics and the translation", async () => {
  permission("Editor");
  assert.deepEqual(await loadTranslation(), {
    kind: "translation",
    source: {
      title: "Amazing Grace",
      arrangementName: "Alan Jackson",
      chordChart: amazingGrace.arrangements[0]!.chordChart,
      translation: { text: oldTranslation },
    },
    canEdit: true,
  });
  // The song, the arrangement, its attachments, the permission and opening the file.
  assert.equal(apiCalls, 5);
  assert.equal((await loadTranslation("../people/1")).kind, "failed");
});

test("a first translation is attached as NL.txt, and reads back at once", async () => {
  permission("Editor");
  removeTranslation();
  assert.deepEqual(await saveTranslation(null), { kind: "translationSaved" });
  // The permission, the attachments and attaching: loading the song takes dozens, which hits PCO's rate limit.
  assert.equal(apiCalls, 3);
  const reply = await loadTranslation();
  assert.deepEqual(
    reply.kind === "translation" && reply.source.translation,
    { text: "VERSE 1\nNieuw\n" },
    "also while PCO can't serve the new file yet",
  );
  const posted = writes.find((w) => w.path.endsWith("/attachments"))!;
  assert.deepEqual(posted.body, {
    data: {
      type: "Attachment",
      attributes: {
        file_upload_identifier: "upload-1",
        filename: "NL.txt",
      },
    },
  });
  assert.equal(
    new TextDecoder().decode(uploads["upload-1"]),
    "VERSE 1\nNieuw\n",
  );
});

test("a translation someone else changed or added meanwhile isn't overwritten", async () => {
  permission("Editor");
  for (const before of ["VERSE 1\nOud\n", null]) {
    assert.deepEqual(await saveTranslation(before), {
      kind: "changed",
      text: oldTranslation,
    });
  }
  removeTranslation();
  assert.deepEqual(await saveTranslation(oldTranslation), {
    kind: "changed",
    text: null,
  });
  assert.deepEqual(writes, []);
});

test("a translation that can't be read isn't overwritten", async () => {
  permission("Editor");
  delete files["2"];
  const reply = await saveTranslation(oldTranslation);
  assert.deepEqual(reply, {
    kind: "failed",
    error: "translationUnread NL.txt",
  });
  assert.deepEqual(writes, []);
});

test("people who can't edit songs can't save a translation", async () => {
  permission("Viewer");
  assert.deepEqual(await saveTranslation(oldTranslation), {
    kind: "notEditor",
  });
  assert.deepEqual(writes, []);
});

test("a translation for an id that isn't a number is refused", async () => {
  const reply = await send({
    type: "saveTranslation",
    songId: "../people/1",
    arrangementId,
    text: "",
    before: null,
  });
  assert.equal(reply.kind, "failed");
});

// Slides: the checker's panel and the buttons both write them through the same path.
const attachmentsPath = `${arrangementPath}/attachments?per_page=100`;
const slidesFile = (
  id: string,
  createdAt: string,
  filename = "Amazing Grace.pro",
) => ({
  id,
  type: "Attachment",
  attributes: {
    filename,
    pco_type: "AttachmentS3",
    content_type: null,
    created_at: createdAt,
  },
});
const attachedFiles = () =>
  (docs[attachmentsPath]!.data as { id: string }[]).map((a) => a.id);
const uploadedNames = () =>
  writes
    .filter((w) => w.path === UPLOAD)
    .map((w) => (w.body as { filename: string }).filename);

// Slides the extension made before the song was renamed: its own file, out of date.
const staleSlides = () =>
  slidesOf(
    { ...amazingGrace, title: "Amazing Grace (old)" },
    amazingGrace.arrangements[0]!,
  )!.bytes;

test("new slides with the name of the old ones overwrite them and are not deleted", async () => {
  permission("Editor");
  (docs[attachmentsPath]!.data as unknown[]).push(
    slidesFile("same-name", "2026-12-01T10:00:00Z"),
  );
  files["same-name"] = staleSlides();
  const reply = await fix("ruleSlidesOutdated", arrangementId);
  assert.ok(!writes.some((w) => w.method === "DELETE"));
  assert.ok(attachedFiles().includes("same-name"));
  assert.deepEqual(
    reply.kind === "loaded" && reply.song.arrangements[0]!.slides,
    { fingerprint: slidesOf(amazingGrace, amazingGrace.arrangements[0]!)!.id },
  );
});

test("slides that would overwrite a hand-made file with the same name are refused", async () => {
  (docs[attachmentsPath]!.data as unknown[]).push(
    slidesFile("theirs", "2026-11-01T10:00:00Z"),
    slidesFile("renamed", "2026-12-01T10:00:00Z", "Amazing Grace (old).pro"),
  );
  files["theirs"] = new TextEncoder().encode("a presentation made by hand");
  files["renamed"] = staleSlides();
  const reply = await fix("ruleSlidesOutdated", arrangementId);
  assert.deepEqual(reply, {
    kind: "failed",
    error: "slidesNameTaken Amazing Grace.pro",
  });
  assert.deepEqual(writes, []);
  permission("Editor");
  plan(amazingGrace);
  assert.deepEqual(titlesIn(await planSlides(true)).handMade, [
    "Amazing Grace",
  ]);
  assert.deepEqual(writes, []);
});

test("an unreadable file with the same name is not replaced, nor called hand-made", async () => {
  (docs[attachmentsPath]!.data as unknown[]).push(
    slidesFile("unreadable", "2026-11-01T10:00:00Z"),
    slidesFile("renamed", "2026-12-01T10:00:00Z", "Amazing Grace (old).pro"),
  );
  files["renamed"] = staleSlides();
  assert.deepEqual(await fix("ruleSlidesOutdated", arrangementId), {
    kind: "failed",
    error: "slidesNameUnread Amazing Grace.pro",
  });
  assert.deepEqual(writes, []);
});

test("a file someone put in the place of ours, under the same id, counts as theirs", async () => {
  (docs[attachmentsPath]!.data as unknown[]).push(
    slidesFile("reused", "2026-12-01T10:00:00Z"),
  );
  const slidesNow = async () => {
    const reply = await send({ type: "loadSong", songId: amazingGrace.id });
    return reply.kind === "loaded" && reply.song.arrangements[0]!.slides;
  };
  files["reused"] = staleSlides();
  assert.notEqual(await slidesNow(), "handMade");
  files["reused"] = new TextEncoder().encode("a presentation made by hand");
  assert.equal(await slidesNow(), "handMade");
});

test("a slides fix of a renamed song attaches the new file, then deletes its old one and keeps a hand-made one", async () => {
  permission("Editor");
  (docs[attachmentsPath]!.data as unknown[]).push(
    slidesFile("mine", "2026-11-01T10:00:00Z", "By hand.pro"),
    slidesFile("old", "2026-12-01T10:00:00Z", "Amazing Grace (old).pro"),
  );
  files["mine"] = new TextEncoder().encode("a presentation made by hand");
  files["old"] = staleSlides();
  const reply = await fix("ruleSlidesOutdated", arrangementId);
  const slides = slidesOf(amazingGrace, amazingGrace.arrangements[0]!)!;
  assert.deepEqual(writes, [
    {
      method: "POST",
      path: UPLOAD,
      body: {
        filename: "Amazing Grace.pro",
        size: slides.bytes.length,
        authorization: "Bearer access-1",
      },
    },
    {
      method: "POST",
      path: `${arrangementPath}/attachments`,
      body: {
        data: {
          type: "Attachment",
          attributes: {
            file_upload_identifier: "upload-1",
            filename: "Amazing Grace.pro",
          },
        },
      },
    },
    {
      method: "DELETE",
      path: `${arrangementPath}/attachments/old`,
      body: null,
    },
  ]);
  assert.deepEqual(uploads["upload-1"], slides.bytes);
  assert.ok(!attachedFiles().includes("old"));
  assert.ok(attachedFiles().includes("mine"), "a hand-made file stays");
  assert.deepEqual(
    reply.kind === "loaded" && reply.song.arrangements[0]!.slides,
    { fingerprint: slides.id },
    "the song as saved has current slides",
  );
  assert.ok(
    !checkSong((reply as { song: Song }).song).arrangements[0]!.findings.some(
      (f) => f.rule.startsWith("ruleSlidesM"),
    ),
  );
});

test("missing slides are uploaded and attached, with nothing to delete", async () => {
  await fix("ruleSlidesMissing", arrangementId);
  assert.deepEqual(
    writes.map((w) => `${w.method} ${w.path}`),
    [`POST ${UPLOAD}`, `POST ${arrangementPath}/attachments`],
  );
});

test("the old slides stay when attaching the new file fails", async () => {
  (docs[attachmentsPath]!.data as unknown[]).push(
    slidesFile("old-kept", "2026-12-01T10:00:00Z"),
  );
  files["old-kept"] = staleSlides();
  attachFails = true;
  const reply = await fix("ruleSlidesOutdated", arrangementId);
  assert.equal(reply.kind, "failed");
  assert.ok(!writes.some((w) => w.method === "DELETE"));
  assert.ok(attachedFiles().includes("old-kept"));
});

test("an old file that is already gone doesn't fail the fix", async () => {
  (docs[attachmentsPath]!.data as unknown[]).push(
    slidesFile("old-gone", "2026-12-01T10:00:00Z", "Amazing Grace (old).pro"),
  );
  files["old-gone"] = staleSlides();
  await withFetch(
    (url) =>
      url.endsWith("/attachments/old-gone")
        ? Promise.resolve(new Response("", { status: 404 }))
        : null,
    async () => {
      const reply = await fix("ruleSlidesOutdated", arrangementId);
      assert.equal(reply.kind, "loaded");
    },
  );
});

test("an upload without a file id fails before anything is attached", async () => {
  await withFetch(
    (url) =>
      url === UPLOAD ? Promise.resolve(Response.json({ data: [] })) : null,
    async () => {
      const reply = await fix("ruleSlidesMissing", arrangementId);
      assert.equal(reply.kind, "failed");
      assert.deepEqual(writes, []);
    },
  );
});

test("a rate limit answer on the upload waits and tries again", async () => {
  let refused = 2;
  const limited = () =>
    new Response("", { status: 429, headers: { "Retry-After": "0" } });
  await withFetch(
    (url) =>
      url === UPLOAD && refused-- > 0 ? Promise.resolve(limited()) : null,
    async () => {
      const reply = await fix("ruleSlidesMissing", arrangementId);
      assert.equal(reply.kind, "loaded");
      assert.deepEqual(uploadedNames(), ["Amazing Grace.pro"]);
    },
  );
});

// Songs for plans. Second Song is Dutch with its lead sheet, so the checker finds no errors in it;
// Amazing Grace has two (lead sheet, lines per block).
const pdf = {
  filename: "lead.pdf",
  pcoType: "AttachmentS3",
  contentType: "application/pdf",
};
const sung = amazingGrace.arrangements[0]!;
const cleanSong = (id: string, title: string, lyrics = sung.lyrics): Song => ({
  ...amazingGrace,
  id,
  title,
  taal: "Nederlands",
  arrangements: [
    {
      ...sung,
      id: `${id}0`,
      lyrics,
      keys: [
        {
          name: "Origineel",
          startingKey: "G",
          startingMinor: false,
          attachments: [pdf],
        },
      ],
    },
  ],
});
const second = cleanSong("2", "Second Song");
const noHeaders = cleanSong("3", "Plain Song", "Just some words");
const current = cleanSong("4", "Fourth Song");

function plan(...songs: Song[]) {
  for (const song of songs) {
    if (song.id !== amazingGrace.id) {
      Object.assign(docs, fakeApi(song));
    }
  }
  docs["/plans/7/items?per_page=100"] = {
    data: [
      { id: "header", type: "Item", attributes: { title: "START" } },
      ...songs.map((song, i) => ({
        id: `item${i}`,
        type: "Item",
        attributes: { title: song.title },
        relationships: {
          song: { data: { id: song.id } },
          arrangement: { data: { id: song.arrangements[0]!.id } },
        },
      })),
    ],
  };
}
const slidesIn = (song: Song) => slidesOf(song, song.arrangements[0]!)!;
const attachCurrent = (song: Song) => {
  const path = `/songs/${song.id}/arrangements/${song.arrangements[0]!.id}/attachments?per_page=100`;
  (docs[path]!.data as unknown[]).push({
    ...slidesFile(`current-${song.id}`, "2026-12-01T10:00:00Z"),
    attributes: {
      ...slidesFile(`current-${song.id}`, "").attributes,
      filename: `${song.title}.pro`,
      created_at: "2026-12-01T10:00:00Z",
    },
  });
  files[`current-${song.id}`] = slidesIn(song).bytes;
};
// The note's lists by title only; the songs' ids are checked where they matter.
const titlesIn = (reply: PlanReply) =>
  Object.fromEntries(
    Object.entries(reply).map(([key, value]) => [
      key,
      Array.isArray(value)
        ? value.map((song: { title: string }) => song.title)
        : value,
    ]),
  );
const planSlides = (withErrors?: true) =>
  send({ type: "planSlides", planId: "7", ...(withErrors && { withErrors }) });

test("the fixtures: Second Song has no errors, Amazing Grace has", () => {
  const errors = (song: Song) =>
    checkSong(song).arrangements[0]!.findings.filter(
      (f) => f.status === "error",
    ).length;
  assert.equal(errors(second), 0);
  assert.ok(errors(amazingGrace) > 0);
});

test("songs with errors wait, the others are generated in plan order", async () => {
  permission("Editor");
  plan(amazingGrace, second, noHeaders, current);
  attachCurrent(current);
  const reply = await planSlides();
  assert.deepEqual(titlesIn(reply), {
    kind: "slidesGenerated",
    settingsFailed: false,
    generated: ["Second Song"],
    upToDate: ["Fourth Song"],
    skipped: ["Amazing Grace"],
    noSlides: ["Plain Song"],
    handMade: [],
    noArrangement: [],
    failed: [],
  });
  assert.deepEqual(
    reply.kind === "slidesGenerated" && reply.skipped,
    [
      {
        songId: amazingGrace.id,
        arrangementId: amazingGrace.arrangements[0]!.id,
        title: "Amazing Grace",
      },
    ],
    "each song keeps its ids, so the note can link to it",
  );
  assert.deepEqual(uploadedNames(), ["Second Song.pro"]);
});

test("generating all makes the slides of songs with errors too", async () => {
  permission("Editor");
  plan(amazingGrace, second, amazingGrace);
  const reply = await planSlides(true);
  assert.deepEqual(titlesIn(reply), {
    kind: "slidesGenerated",
    settingsFailed: false,
    generated: ["Amazing Grace", "Second Song"],
    upToDate: [],
    skipped: [],
    noSlides: [],
    handMade: [],
    noArrangement: [],
    failed: [],
  });
  assert.deepEqual(
    uploadedNames(),
    ["Amazing Grace.pro", "Second Song.pro"],
    "a song planned twice is generated once",
  );
});

test("slides wait for what is an error under the user's own severities", async () => {
  permission("Editor");
  plan(amazingGrace);
  severities = { ruleBlockLines: "warning", ruleLeadSheet: "none" };
  const reply = await planSlides();
  assert.deepEqual(titlesIn(reply).generated, ["Amazing Grace"]);
  plan(second);
  severities = { ruleControleChecked: "error" };
  assert.deepEqual(titlesIn(await planSlides()).skipped, ["Second Song"]);
});

test("missing or outdated slides that must be fixed don't hold back making them", async () => {
  permission("Editor");
  severities = { ruleSlidesMissing: "error", ruleSlidesOutdated: "error" };
  const done = {
    ...second,
    arrangements: [{ ...second.arrangements[0]!, controle: "Done" }],
  };
  plan(done);
  assert.deepEqual(titlesIn(await planSlides()).generated, ["Second Song"]);
});

test("settings that can't be read count as the defaults", async () => {
  permission("Editor");
  plan(amazingGrace);
  severities = { ruleBlockLines: "warning", ruleLeadSheet: "none" };
  settingsBroken = true;
  const reply = titlesIn(await planSlides());
  assert.deepEqual(reply.skipped, ["Amazing Grace"]);
  assert.equal(reply.settingsFailed, true, "the note says so");
});

test("the panel's Settings button opens the settings page, also when signed out", async () => {
  store = {};
  assert.deepEqual(await send({ type: "openSettings" }), {
    kind: "settingsOpened",
  });
  assert.equal(settingsOpened, 1);
});

test("slides that are up to date are not written again", async () => {
  permission("Editor");
  plan(current);
  attachCurrent(current);
  const reply = await planSlides();
  assert.deepEqual(titlesIn(reply), {
    kind: "slidesGenerated",
    settingsFailed: false,
    generated: [],
    upToDate: ["Fourth Song"],
    skipped: [],
    noSlides: [],
    handMade: [],
    noArrangement: [],
    failed: [],
  });
  assert.deepEqual(writes, []);
});

test("people who can't edit songs get nothing generated", async () => {
  plan(second);
  for (const level of ["Viewer", "Scheduled Viewer", "Editor"]) {
    permission(level);
    const reply = await planSlides(true);
    assert.equal(
      reply.kind,
      level === "Editor" ? "slidesGenerated" : "notEditor",
      level,
    );
    if (level !== "Editor") {
      assert.deepEqual(writes, [], level);
    }
  }
});

test("a plan id that isn't a number is refused", async () => {
  permission("Editor");
  const reply = await send({ type: "planSlides", planId: "7/../../me" });
  assert.equal(reply.kind, "failed");
  assert.deepEqual(writes, []);
});

// Runs the next fetches through `intercept`, which answers a request or passes null to let it through.
async function withFetch(
  intercept: (url: string) => Promise<Response> | null,
  run: () => Promise<void>,
) {
  const original = globalThis.fetch;
  globalThis.fetch = ((url: string, init: never) =>
    intercept(url) ?? original(url, init)) as typeof fetch;
  try {
    await run();
  } finally {
    globalThis.fetch = original;
  }
}

test("a song that fails doesn't lose the report of the others", async () => {
  permission("Editor");
  const third = cleanSong("5", "Third Song");
  plan(second, third, current);
  attachCurrent(current);
  let uploadsSeen = 0;
  await withFetch(
    (url) =>
      url === UPLOAD && ++uploadsSeen === 2
        ? Promise.resolve(new Response("", { status: 500 }))
        : null,
    async () => {
      assert.deepEqual(titlesIn(await planSlides(true)), {
        kind: "slidesGenerated",
        settingsFailed: false,
        generated: ["Second Song"],
        upToDate: ["Fourth Song"],
        skipped: [],
        noSlides: [],
        handMade: [],
        noArrangement: [],
        failed: ["Third Song"],
      });
    },
  );
});

test("a song that can't be loaded is named by its plan title", async () => {
  permission("Editor");
  plan(second, noHeaders);
  delete docs[`/songs/${noHeaders.id}/arrangements?per_page=100`];
  const reply = await planSlides(true);
  assert.equal(
    reply.kind === "slidesGenerated" && reply.failed[0]?.title,
    "Plain Song",
  );
  assert.equal(
    reply.kind === "slidesGenerated" && reply.generated[0]?.title,
    "Second Song",
  );
});

test("hand-made slides are left alone, and a song without arrangement is named", async () => {
  permission("Editor");
  plan(second);
  const items = docs["/plans/7/items?per_page=100"]!.data as unknown[];
  items.push({
    id: "loose",
    type: "Item",
    attributes: { title: "Loose Song" },
    relationships: { song: { data: { id: "9" } } },
  });
  const path = `/songs/${second.id}/arrangements/${second.arrangements[0]!.id}/attachments?per_page=100`;
  (docs[path]!.data as unknown[]).push(
    slidesFile("by-hand", "2026-12-01T10:00:00Z"),
  );
  files["by-hand"] = new TextEncoder().encode("a presentation made by hand");
  const reply = await planSlides(true);
  assert.deepEqual(titlesIn(reply), {
    kind: "slidesGenerated",
    settingsFailed: false,
    generated: [],
    upToDate: [],
    skipped: [],
    noSlides: [],
    handMade: ["Second Song"],
    noArrangement: ["Loose Song"],
    failed: [],
  });
  assert.deepEqual(writes, []);
});

test("slides that couldn't be downloaded may be hand-made, so they are not replaced", async () => {
  permission("Editor");
  plan(second);
  attachCurrent(second);
  delete files[`current-${second.id}`];
  const reply = await planSlides(true);
  assert.deepEqual(
    reply.kind === "slidesGenerated" && reply.failed.map((s) => s.title),
    ["Second Song"],
  );
  assert.deepEqual(writes, []);
});

test("signing out during a plan is reported as signed out", async () => {
  permission("Editor");
  plan(second, current);
  await withFetch(
    (url) =>
      url === `${API}/songs/${current.id}`
        ? Promise.resolve(new Response("", { status: 401 }))
        : null,
    async () => {
      assert.equal((await planSlides(true)).kind, "signedOut");
    },
  );
});

const planSongs = (planId = "7") => send({ type: "planSongs", planId });
const planSong = (
  song: Song,
  arrangementId: string = song.arrangements[0]!.id,
) => send({ type: "planSong", songId: song.id, arrangementId });

test("the plan's songs come in plan order, also for people who can't edit songs", async () => {
  permission("Viewer");
  plan(second, amazingGrace);
  const reply = await planSongs();
  assert.deepEqual(reply, {
    kind: "planSongs",
    songs: [second, amazingGrace].map((song) => ({
      songId: song.id,
      arrangementId: song.arrangements[0]!.id,
      title: song.title,
    })),
  });
});

test("a planned song comes with only the arrangement the plan uses", async () => {
  const other = { ...sung, id: "77", name: "Other" };
  const song = { ...second, arrangements: [...second.arrangements, other] };
  plan(song);
  const reply = await planSong(song, "77");
  assert.ok(reply.kind === "planSong");
  assert.deepEqual(
    reply.song.arrangements.map((a) => a.id),
    ["77"],
  );
  assert.deepEqual(reply.song.arrangementNames, [sung.name, "Other"]);
});

test("a planned arrangement that is gone from its song fails the check of that song", async () => {
  plan(second);
  assert.equal((await planSong(second, "999")).kind, "failed");
});

test("plan check ids that aren't numbers are refused", async () => {
  plan(second);
  const bad = "7/../../me";
  assert.equal((await planSongs(bad)).kind, "failed");
  assert.equal((await planSong(second, bad)).kind, "failed");
  assert.equal((await planSong({ ...second, id: bad })).kind, "failed");
});

test("signed out, a plan check says so", async () => {
  store = {};
  assert.equal((await planSongs()).kind, "signedOut");
  assert.equal((await planSong(second)).kind, "signedOut");
});

// Last in this file: the saved text is remembered under the attachment's id for a minute.
test("saving again overwrites the file it was opened with", async () => {
  permission("Editor");
  const reply = await saveTranslation(oldTranslation);
  assert.equal(reply.kind, "translationSaved");
  assert.ok(!writes.some((w) => w.method === "DELETE"));
});
