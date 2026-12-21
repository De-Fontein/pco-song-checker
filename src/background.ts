import {
  exportSongs,
  type Exported,
  type ExportSong,
  type Platform,
} from "./export.ts";
import {
  groupIdOf,
  loadSong,
  planForExport,
  tagsWithControle,
  type Detect,
  type Doc,
  type Read,
} from "./pco.ts";
import {
  apiFixes,
  changeFor,
  fixableFindings,
  sequenceAfterHeaderFix,
  type Change,
  type Fixable,
} from "./rules/changes.ts";
import { defaults } from "./rules/settings.ts";
import type { Song } from "./rules/types.ts";
import { challengeFor, randomString } from "./pkce.ts";

// A public OAuth app: PCO requires PKCE and issues no secret for it, so the client ID is not a secret.
const CLIENT_ID =
  "c44b95ba3de3897cae89d06ac859f8ea12d2c1f3b090bb81cac8f2884907e1b4";
const PCO = "https://api.planningcenteronline.com";

type Tokens = { access: string; refresh: string; expiresAt: number };
export type Request =
  | { type: "signIn" }
  | { type: "signOut" }
  | { type: "loadSong"; songId: string }
  // Only which finding to fix: the background works out what to write, so a page can't make it write anything else.
  | { type: "fix"; songId: string; arrangementId: string | null; rule: string }
  // After "Fix headers" in the editor: the chart before the fix, so the background can rename the sequence the same way.
  | {
      type: "renameSequence";
      songId: string;
      arrangementId: string;
      oldChart: string;
    }
  | { type: "exportPlan"; planId: string }
  | { type: "exportArrangement"; songId: string; arrangementId: string };
export type Reply =
  // fixable: the findings with a Fix button (none without edit rights); saved: this request wrote a fix.
  | {
      kind: "loaded";
      song: Song;
      canEdit: boolean;
      fixable: Fixable[];
      saved: boolean;
    }
  | { kind: "signedOut" }
  | { kind: "signedIn" }
  // The files for the page to save, and the songs the note after the export names.
  | ({ kind: "exported" } & Exported)
  | { kind: "failed"; error: string };

class SignedOut extends Error {}
// PCO turned the grant down; other failures may pass, so the tokens stay.
class Refused extends Error {}

async function requestTokens(params: Record<string, string>): Promise<Tokens> {
  const r = await fetch(`${PCO}/oauth/token`, {
    method: "POST",
    body: new URLSearchParams({ client_id: CLIENT_ID, ...params }),
  });
  if (r.status === 400 || r.status === 401) {
    throw new Refused(
      `token request (${params.grant_type}) refused: HTTP ${r.status}`,
    );
  }
  if (!r.ok) {
    throw new Error(
      `token request (${params.grant_type}) failed: HTTP ${r.status}`,
    );
  }
  const j = await r.json();
  // A refresh answer may leave out the refresh token; then the old one stays valid.
  const refresh = j.refresh_token ?? params.refresh_token;
  if (
    typeof j.access_token !== "string" ||
    typeof refresh !== "string" ||
    !Number.isFinite(j.expires_in)
  ) {
    throw new Refused(
      `token request (${params.grant_type}) gave an incomplete answer`,
    );
  }
  const tokens = {
    access: j.access_token,
    refresh,
    expiresAt: Date.now() + j.expires_in * 1000,
  };
  await chrome.storage.local.set({ tokens });
  return tokens;
}

async function signIn(): Promise<void> {
  const verifier = randomString(),
    state = randomString(16),
    redirect = chrome.identity.getRedirectURL();
  const url =
    `${PCO}/oauth/authorize?` +
    new URLSearchParams({
      client_id: CLIENT_ID,
      redirect_uri: redirect,
      response_type: "code",
      scope: "services",
      code_challenge: await challengeFor(verifier),
      code_challenge_method: "S256",
      state,
    });
  const back = new URL(
    (await chrome.identity.launchWebAuthFlow({ url, interactive: true }))!,
  );
  if (back.searchParams.get("state") !== state) {
    throw new Error("sign-in answer has the wrong state");
  }
  const code = back.searchParams.get("code");
  if (!code) {
    throw new Error(
      `sign-in refused: ${back.searchParams.get("error") ?? "no code"}`,
    );
  }
  await requestTokens({
    grant_type: "authorization_code",
    code,
    code_verifier: verifier,
    redirect_uri: redirect,
  });
  console.info("signed in");
}

async function signOut(reason: string, cause?: unknown): Promise<never> {
  console.warn(reason, cause ?? "");
  await chrome.storage.local.remove("tokens");
  throw new SignedOut();
}

async function readOrRefresh(): Promise<string> {
  const { tokens } = (await chrome.storage.local.get("tokens")) as {
    tokens?: Tokens;
  };
  if (!tokens) {
    throw new SignedOut();
  }
  if (Date.now() < tokens.expiresAt - 60_000) {
    return tokens.access;
  }
  try {
    const fresh = await requestTokens({
      grant_type: "refresh_token",
      refresh_token: tokens.refresh,
    });
    console.info("access token refreshed");
    return fresh.access;
  } catch (e) {
    if (!(e instanceof Refused)) {
      throw e;
    }
    return signOut("refresh failed, so the user must sign in again:", e);
  }
}

// One lookup at a time, read included: a song load makes parallel calls, and PCO accepts each refresh token only once.
let current: Promise<string> | null = null;

export function accessToken(): Promise<string> {
  return (current ??= readOrRefresh().finally(() => {
    current = null;
  }));
}

// A refresh still running would store its new tokens after they were removed.
async function forgetTokens(): Promise<void> {
  await current?.catch(() => {});
  await chrome.storage.local.remove("tokens");
  console.info("signed out by the user");
}

// PCO allows 100 calls per 20 seconds, and a fix loads the song twice, so quick clicks can hit the limit.
// PCO says how long to wait; a retry is safe for writes too, since they set values rather than add them.
async function fetchPatiently(
  method: string,
  path: string,
  body?: unknown,
): Promise<Response> {
  for (let attempt = 1; ; attempt++) {
    const r = await fetch(`${PCO}/services/v2${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${await accessToken()}`,
        ...(body === undefined ? {} : { "Content-Type": "application/json" }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    if (r.status !== 429 || attempt > 5) {
      return r;
    }
    const wait = Number(r.headers.get("Retry-After") ?? "20");
    console.info(`PCO rate limit, waiting ${wait}s (${method} ${path})`);
    await new Promise((done) => setTimeout(done, wait * 1000));
  }
}

async function call(
  method: string,
  path: string,
  body?: unknown,
): Promise<Response> {
  const r = await fetchPatiently(method, path, body);
  if (r.status === 401) {
    return signOut("API refused the access token; signing out");
  }
  if (!r.ok) {
    throw new Error(
      `PCO API ${method} ${path.split("?")[0]}: HTTP ${r.status}`,
    );
  }
  return r;
}

const get = async (path: string): Promise<Doc> =>
  (await call("GET", path)).json();

const editors = ["Editor", "Administrator"];

// Asked on every load, so a changed permission counts at once; a failed lookup only hides the fix buttons.
async function canEdit(): Promise<boolean> {
  try {
    const me = (await get("/me")).data as {
      attributes: { song_permissions?: string };
    };
    return editors.includes(me.attributes.song_permissions ?? "");
  } catch (e) {
    if (e instanceof SignedOut) {
      throw e;
    }
    console.warn("song permission lookup failed; no fix buttons:", e);
    return false;
  }
}

async function write(song: Song, change: Change): Promise<void> {
  const songPath = `/songs/${song.id}`;
  if (change.kind === "song") {
    await call("PATCH", songPath, {
      data: { type: "Song", id: song.id, attributes: change.attributes },
    });
    return;
  }
  const path = `${songPath}/arrangements/${change.arrangementId}`;
  if (change.kind === "arrangement") {
    await call("PATCH", path, {
      data: {
        type: "Arrangement",
        id: change.arrangementId,
        attributes: change.attributes,
      },
    });
    return;
  }
  const [arrangementTags, tagGroups] = await Promise.all([
    get(`${path}/tags?per_page=100`),
    get("/tag_groups?per_page=100"),
  ]);
  const controle = groupIdOf(tagGroups, "Controle");
  if (!controle) {
    throw new Error("No Controle tag group");
  }
  const controleTags = await get(`/tag_groups/${controle}/tags?per_page=100`);
  const ids = tagsWithControle(
    arrangementTags,
    controle,
    controleTags,
    "To Do",
  );
  await call("POST", `${path}/assign_tags`, {
    data: {
      type: "TagAssignment",
      attributes: {},
      relationships: {
        tags: { data: ids.map((id) => ({ type: "Tag", id })) },
      },
    },
  });
}

// Detected from the saved lyrics: the language rarely changes while someone edits.
const detect: Detect = (text) =>
  text
    ? chrome.i18n.detectLanguage(text).catch(() => null)
    : Promise.resolve(null);

// PCO answers with a short-lived S3 link to the file. S3 allows every origin, so no extra host permission is needed.
// A file that can't be read only skips the checks on its text, so the rest of the song still shows.
const read: Read = async (attachmentId) => {
  try {
    const open = (await (
      await call(
        "POST",
        `/attachments/${encodeURIComponent(attachmentId)}/open`,
      )
    ).json()) as { data: { attributes: { attachment_url: string } } };
    const file = await fetch(open.data.attributes.attachment_url);
    if (!file.ok) {
      throw new Error(`HTTP ${file.status}`);
    }
    return await file.text();
  } catch (e) {
    if (e instanceof SignedOut) {
      throw e;
    }
    console.warn(`attachment ${attachmentId} couldn't be read:`, e);
    return null;
  }
};

async function loaded(song: Song, saved = false): Promise<Reply> {
  const editable = await canEdit();
  return {
    kind: "loaded",
    song,
    canEdit: editable,
    fixable: editable ? fixableFindings(song) : [],
    saved,
  };
}

// Reloads the song as PCO has it now, not as the panel last saw it, so a fix never undoes a newer edit;
// then writes what compute finds, if anything, and replies with the song as saved.
async function applyFix(
  songId: string,
  arrangementId: string | null,
  label: string,
  compute: (song: Song) => Change | null,
): Promise<Reply> {
  if (!/^\d+$/.test(songId)) {
    throw new Error(`${label} refused: song ${songId}`);
  }
  const song = await loadSong(get, detect, read, songId);
  if (
    arrangementId !== null &&
    !song.arrangements.some((a) => a.id === arrangementId)
  ) {
    throw new Error(`${label} refused: arrangement not in song ${song.id}`);
  }
  const change = compute(song);
  if (!change) {
    console.info(`${label} on song ${song.id}: nothing left to fix`);
    return loaded(song);
  }
  await write(song, change);
  console.info(`${label} on song ${song.id}: fixed (${change.kind})`);
  return loaded(await loadSong(get, detect, read, song.id), true);
}

function fix(req: Extract<Request, { type: "fix" }>): Promise<Reply> {
  if (!Object.hasOwn(apiFixes, req.rule)) {
    throw new Error(`fix refused: ${req.rule} has no API fix`);
  }
  return applyFix(req.songId, req.arrangementId, req.rule, (song) =>
    changeFor(song, req.rule, req.arrangementId),
  );
}

// The editor saves only the chord chart, never the sequence, so this rename isn't overwritten by PCS's autosave.
function renameSequence(
  req: Extract<Request, { type: "renameSequence" }>,
): Promise<Reply> {
  return applyFix(req.songId, req.arrangementId, "sequence rename", (song) => {
    const arrangement = song.arrangements.find(
      (a) => a.id === req.arrangementId,
    )!;
    const sequence = sequenceAfterHeaderFix(
      arrangement.sequence,
      req.oldChart,
      defaults,
    );
    return sequence
      ? {
          kind: "arrangement",
          arrangementId: arrangement.id,
          attributes: { sequence },
        }
      : null;
  });
}

// The file names follow the computer that saves them, which at De Fontein is the ProPresenter computer.
async function platform(): Promise<Platform> {
  const { os } = await chrome.runtime.getPlatformInfo();
  return os === "win" || os === "mac" ? os : "other";
}

async function exported(label: string, songs: ExportSong[]): Promise<Reply> {
  const result = exportSongs(songs, await platform());
  console.info(
    `${label}: ${result.files.length} files, ${result.noLyrics.length} without lyrics, ` +
      `${result.noBilingual.length} without EN-NL, ${result.renamed.length} renamed`,
  );
  return { kind: "exported", ...result };
}

async function exportPlan(planId: string): Promise<Reply> {
  if (!/^\d+$/.test(planId)) {
    throw new Error(`export refused: plan ${planId}`);
  }
  return exported(`plan ${planId}`, await planForExport(get, read, planId));
}

// The same load as the checker's, limited to this arrangement.
async function exportArrangement(
  songId: string,
  arrangementId: string,
): Promise<Reply> {
  if (!/^\d+$/.test(songId)) {
    throw new Error(`export refused: song ${songId}`);
  }
  const song = await loadSong(get, detect, read, songId, arrangementId);
  const arrangement = song.arrangements[0];
  if (!arrangement) {
    throw new Error(`export refused: arrangement not in song ${songId}`);
  }
  return exported(`arrangement ${arrangementId}`, [
    { ...arrangement, title: song.title },
  ]);
}

// One write at a time: two quick clicks would both read the same chart, and the second save would undo the first fix.
let writing: Promise<unknown> = Promise.resolve();
function oneAtATime<T>(work: () => Promise<T>): Promise<T> {
  const next = writing.then(work, work);
  writing = next.catch(() => {});
  return next;
}

async function handle(req: Request): Promise<Reply> {
  if (req.type === "signIn") {
    return signIn().then(() => ({ kind: "signedIn" }));
  }
  if (req.type === "signOut") {
    return forgetTokens().then(() => ({ kind: "signedOut" }));
  }
  try {
    if (req.type === "fix") {
      return await oneAtATime(() => fix(req));
    }
    if (req.type === "renameSequence") {
      return await oneAtATime(() => renameSequence(req));
    }
    if (req.type === "exportPlan") {
      return await exportPlan(req.planId);
    }
    if (req.type === "exportArrangement") {
      return await exportArrangement(req.songId, req.arrangementId);
    }
    return loaded(await loadSong(get, detect, read, req.songId));
  } catch (e) {
    if (e instanceof SignedOut) {
      return { kind: "signedOut" };
    }
    throw e;
  }
}

chrome.runtime.onMessage.addListener((req: Request, _sender, respond) => {
  handle(req).then(respond, (e) => {
    console.error(`${req.type} failed:`, e);
    respond({
      kind: "failed",
      error: String(e instanceof Error ? e.message : e),
    } satisfies Reply);
  });
  return true;
});
