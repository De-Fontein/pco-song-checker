import {
  getAll,
  groupIdOf,
  loadSong,
  loadTranslationSource,
  plannedSongs,
  type PlannedSong,
  rememberFile,
  slidesFilesIn,
  tagsWithControle,
  translationIn,
  type Detect,
  type Doc,
  type Read,
  type TranslationSource,
} from "./pco.ts";
import {
  apiFixes,
  changeFor,
  sequenceAfterHeaderFix,
  type Change,
} from "./rules/changes.ts";
import { slidesOf } from "./propresenter/slides.ts";
import { checkSong, summarize } from "./rules/check.ts";
import { defaults, type Settings } from "./rules/settings.ts";
import type { RuleId, Severities } from "./rules/severity.ts";
import { translationName } from "./rules/translation.ts";
import { slidesState } from "./rules/slides.ts";
import type { Arrangement, Song } from "./rules/types.ts";
import { challengeFor, randomString } from "./pkce.ts";
import { loadSettings } from "./saved-settings.ts";

// A public OAuth app: PCO requires PKCE and issues no secret for it, so the client ID is not a secret.
const CLIENT_ID =
  "c44b95ba3de3897cae89d06ac859f8ea12d2c1f3b090bb81cac8f2884907e1b4";
const PCO = "https://api.planningcenteronline.com";
// Files are uploaded here first; the attachment then points at the upload by its id.
const PCO_UPLOAD = "https://upload.planningcenteronline.com/v2/files";

type Tokens = { access: string; refresh: string; expiresAt: number };
export type Request =
  | { type: "signIn" }
  | { type: "signOut" }
  | { type: "loadSong"; songId: string }
  // Only which finding to fix: the background works out what to write, so a page can't make it write anything else.
  | { type: "fix"; songId: string; arrangementId: string | null; rule: RuleId }
  // After "Fix headers" in the editor: the chart before the fix, so the background can rename the sequence the same way.
  | {
      type: "renameSequence";
      songId: string;
      arrangementId: string;
      oldChart: string;
    }
  | LoadTranslationRequest
  | SaveTranslationRequest
  | PlanRequest
  | PlanSongsRequest
  | PlanSongRequest
  | SettingsRequest;
type LoadTranslationRequest = {
  type: "loadTranslation";
  songId: string;
  arrangementId: string;
};
export type LoadTranslationReply =
  | { kind: "translation"; source: TranslationSource; canEdit: boolean }
  | { kind: "signedOut" }
  | { kind: "failed"; error: string };
// before: the file's text when the Dutch box opened, null when there was none, so a change someone else
// made meanwhile is noticed.
export type SaveTranslationRequest = {
  type: "saveTranslation";
  songId: string;
  arrangementId: string;
  text: string;
  before: string | null;
};
// changed: the file isn't what it was before, so nothing was saved. text: what it holds now, null when it is gone.
export type SaveTranslationReply =
  | { kind: "translationSaved" }
  | { kind: "changed"; text: string | null }
  | { kind: "notEditor" }
  | { kind: "signedOut" }
  | { kind: "failed"; error: string };
// Only the background can open the settings page.
export type SettingsRequest = { type: "openSettings" };
export type SettingsReply =
  { kind: "settingsOpened" } | { kind: "failed"; error: string };
// withErrors: the user said yes to slides for songs with errors too.
export type PlanRequest = {
  type: "planSlides";
  planId: string;
  withErrors?: boolean;
};
// The overview on the plan page asks for the songs first and then for each song, so it can show how far it is.
type PlanSongsRequest = { type: "planSongs"; planId: string };
type PlanSongRequest = {
  type: "planSong";
  songId: string;
  arrangementId: string;
};
type PlanSongsReply =
  | { kind: "planSongs"; songs: PlannedSong[] }
  | { kind: "signedOut" }
  | { kind: "failed"; error: string };
// The song has only the arrangement asked for.
type PlanSongReply =
  | { kind: "planSong"; song: Song }
  | { kind: "signedOut" }
  | { kind: "failed"; error: string };
export type Reply =
  // saved: this request wrote a fix.
  | {
      kind: "loaded";
      song: Song;
      canEdit: boolean;
      saved: boolean;
    }
  | { kind: "signedOut" }
  | { kind: "signedIn" }
  | { kind: "failed"; error: string };
export type PlanReply =
  | { kind: "signedOut" }
  | { kind: "notEditor" }
  // The songs, for the note after generating, which links each to its arrangement; failed songs didn't stop
  // the others. skipped: songs with errors that need slides, for the note to ask about.
  | {
      kind: "slidesGenerated";
      // The defaults decided which songs were skipped.
      settingsFailed: boolean;
      generated: PlannedSong[];
      upToDate: PlannedSong[];
      skipped: PlannedSong[];
      noSlides: PlannedSong[];
      handMade: PlannedSong[];
      noArrangement: PlannedSong[];
      failed: PlannedSong[];
    }
  | { kind: "failed"; error: string };

// What each request is answered with, so a caller handles only the kinds it can get.
type Replies = {
  signIn: Reply;
  signOut: Reply;
  loadSong: Reply;
  fix: Reply;
  renameSequence: Reply;
  loadTranslation: LoadTranslationReply;
  saveTranslation: SaveTranslationReply;
  planSlides: PlanReply;
  planSongs: PlanSongsReply;
  planSong: PlanSongReply;
  openSettings: SettingsReply;
};
export type ReplyTo<R extends Request> = Replies[R["type"]];

class SignedOut extends Error {}
// PCO turned the grant down; other failures may pass, so the tokens stay.
class Refused extends Error {}

// The slides would overwrite a file a person made.
class HandMade extends Error {}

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
// PCO says how long to wait; a retry is safe for writes too, since they set values rather than add them,
// and a request answered with 429 was not carried out.
async function patiently(
  label: string,
  send: (token: string) => Promise<Response>,
): Promise<Response> {
  for (let attempt = 1; ; attempt++) {
    const r = await send(await accessToken());
    if (r.status !== 429 || attempt > 5) {
      return r;
    }
    const wait = Number(r.headers.get("Retry-After") ?? "20");
    console.info(`PCO rate limit, waiting ${wait}s (${label})`);
    await new Promise((done) => setTimeout(done, wait * 1000));
  }
}

async function checked(r: Response, label: string): Promise<Response> {
  if (r.status === 401) {
    return signOut("API refused the access token; signing out");
  }
  if (!r.ok) {
    throw new Error(`PCO API ${label}: HTTP ${r.status}`);
  }
  return r;
}

async function call(
  method: string,
  path: string,
  body?: unknown,
): Promise<Response> {
  const r = await patiently(`${method} ${path}`, (token) =>
    fetch(`${PCO}/services/v2${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${token}`,
        ...(body === undefined ? {} : { "Content-Type": "application/json" }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    }),
  );
  return checked(r, `${method} ${path.split("?")[0]}`);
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
  if (change.kind === "slides") {
    await replaceSlides(song, change.arrangementId);
    return;
  }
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
    getAll(get, `${path}/tags?per_page=100`),
    getAll(get, "/tag_groups?per_page=100"),
  ]);
  const controle = groupIdOf(tagGroups, "Controle");
  if (!controle) {
    throw new Error("No Controle tag group");
  }
  const controleTags = await getAll(
    get,
    `/tag_groups/${controle}/tags?per_page=100`,
  );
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

// The upload host answers the browser's CORS preflight for extension origins and allows the Authorization header,
// so, like the API host's S3 links, it needs no host permission.
async function upload(filename: string, content: Uint8Array): Promise<string> {
  const form = new FormData();
  // The copy makes the bytes a plain ArrayBuffer view, which is what Blob accepts.
  const bytes = new Uint8Array(content);
  form.append("file", new Blob([bytes]), filename);
  const r = await patiently("upload", (token) =>
    fetch(PCO_UPLOAD, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}` },
      body: form,
    }),
  );
  // PCO answers with a list of Files, one per uploaded file.
  const answer = (await (await checked(r, "POST upload")).json()) as {
    data: { id: string }[];
  };
  const file = answer.data[0];
  if (!file?.id) {
    throw new Error("PCO upload gave no file id");
  }
  return file.id;
}

const attachmentsOf = (songId: string, arrangementId: string) =>
  `/songs/${songId}/arrangements/${arrangementId}/attachments`;

// Uploads a file and attaches it; the answer is the attachment's id.
async function attach(
  attachments: string,
  filename: string,
  content: Uint8Array,
): Promise<string> {
  const fileId = await upload(filename, content);
  const answer = await call("POST", attachments, {
    data: {
      type: "Attachment",
      attributes: { file_upload_identifier: fileId, filename },
    },
  });
  const attached = (await answer.json()) as { data: { id: string } };
  return attached.data.id;
}

// The old files go only after the new one is attached, so the arrangement is never without slides.
// PCO overwrites an attachment with the same name and keeps its id: that one is the new file, not an old one.
async function replaceSlides(song: Song, arrangementId: string): Promise<void> {
  const arrangement = song.arrangements.find((a) => a.id === arrangementId);
  if (!arrangement) {
    throw new Error(
      `slides refused: arrangement ${arrangementId} not in song ${song.id}`,
    );
  }
  const slides = slidesOf(song, arrangement);
  if (!slides) {
    throw new Error(`arrangement ${arrangementId} has no slides to make`);
  }
  const attachments = attachmentsOf(song.id, arrangementId);
  const files = await slidesFilesIn(
    read,
    await getAll(get, `${attachments}?per_page=100`),
  );
  const sameName = files.filter((f) => f.filename === slides.filename);
  if (sameName.some((f) => f.madeBy === "person")) {
    throw new HandMade(
      chrome.i18n.getMessage("slidesNameTaken", [slides.filename]),
    );
  }
  if (sameName.some((f) => f.madeBy === "unknown")) {
    throw new Error(
      chrome.i18n.getMessage("slidesNameUnread", [slides.filename]),
    );
  }
  const newId = await attach(attachments, slides.filename, slides.bytes);
  rememberFile(newId, slides.id);
  const old = files
    .filter((f) => f.madeBy === "extension" && f.id !== newId)
    .map((f) => f.id);
  let removed = 0;
  for (const id of old) {
    try {
      await call("DELETE", `${attachments}/${id}`);
      removed++;
    } catch (e) {
      if (e instanceof SignedOut) {
        throw e;
      }
      // The new file is attached and is the newest, so an old one left behind (or already gone) does no harm.
      console.warn(
        `slides for arrangement ${arrangementId}: old file ${id} not removed:`,
        e,
      );
    }
  }
  console.info(
    `slides for arrangement ${arrangementId}: attached as ${newId}, ${removed} of ${old.length} old removed`,
  );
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
    const buffer = await file.arrayBuffer();
    return {
      text: () => new TextDecoder().decode(buffer),
      bytes: () => new Uint8Array(buffer),
    };
  } catch (e) {
    if (e instanceof SignedOut) {
      throw e;
    }
    console.warn(`attachment ${attachmentId} couldn't be read:`, e);
    return null;
  }
};

async function loaded(song: Song, saved = false): Promise<Reply> {
  return { kind: "loaded", song, canEdit: await canEdit(), saved };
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

async function fix(req: Extract<Request, { type: "fix" }>): Promise<Reply> {
  if (!Object.hasOwn(apiFixes, req.rule)) {
    throw new Error(`fix refused: ${req.rule} has no API fix`);
  }
  const { settings } = await loadSettings();
  return applyFix(req.songId, req.arrangementId, req.rule, (song) =>
    changeFor(song, req.rule, req.arrangementId, settings),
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

// Slides made from a song with errors would show what the checker calls wrong, so those wait for the user's yes.
// The slides themselves don't count, however serious someone made those rules: generating is their fix.
const slidesAside: Severities = {
  ruleSlidesMissing: "none",
  ruleSlidesOutdated: "none",
};
function hasErrors(song: Song, arrangement: Arrangement, settings: Settings) {
  const report = checkSong(song, {
    ...settings,
    severities: { ...settings.severities, ...slidesAside },
  });
  return summarize(report, arrangement.id).errors > 0;
}

type PlannedSlides = { song: Song; arrangement: Arrangement };

async function loadPlanned(
  songId: string,
  arrangementId: string,
): Promise<PlannedSlides> {
  const song = await loadSong(get, detect, read, songId, arrangementId);
  const arrangement = song.arrangements[0];
  if (!arrangement) {
    throw new Error(`planned arrangement not in song ${songId}`);
  }
  return { song, arrangement };
}

type Outcome = "generated" | "upToDate" | "skipped" | "noSlides" | "handMade";

async function generateOne(
  { song, arrangement }: PlannedSlides,
  withErrors: boolean,
  settings: Settings,
): Promise<Outcome> {
  const state = slidesState(song, arrangement);
  if (state === "impossible") {
    return "noSlides";
  }
  if (state === "current" || state === "handMade") {
    return state === "current" ? "upToDate" : "handMade";
  }
  if (state === "unread") {
    throw new Error("the attached slides couldn't be downloaded");
  }
  if (!withErrors && hasErrors(song, arrangement, settings)) {
    return "skipped";
  }
  await write(song, { kind: "slides", arrangementId: arrangement.id });
  return "generated";
}

async function generateSlides(
  label: string,
  songs: PlannedSong[],
  withErrors: boolean,
): Promise<PlanReply> {
  if (!(await canEdit())) {
    console.info(`${label}: slides refused, the user can't edit songs`);
    return { kind: "notEditor" };
  }
  const songsBy: Record<Outcome | "noArrangement" | "failed", PlannedSong[]> = {
    generated: [],
    upToDate: [],
    skipped: [],
    noSlides: [],
    handMade: [],
    noArrangement: [],
    failed: [],
  };
  const { settings, failed: settingsFailed } = await loadSettings();
  for (const planned of songs) {
    const { songId, arrangementId } = planned;
    let title = planned.title;
    if (!arrangementId) {
      songsBy.noArrangement.push(planned);
      continue;
    }
    try {
      // Each song is loaded inside its own turn, so a fix queued from the panel is never overwritten.
      const outcome = await oneAtATime(async () => {
        const item = await loadPlanned(songId, arrangementId);
        title = item.song.title;
        return generateOne(item, withErrors, settings);
      });
      songsBy[outcome].push({ ...planned, title });
    } catch (e) {
      if (e instanceof SignedOut) {
        throw e;
      }
      console.warn(`${label}: slides for ${title} failed:`, e);
      const reason = e instanceof HandMade ? "handMade" : "failed";
      songsBy[reason].push({ ...planned, title });
    }
  }
  console.info(
    `${label}: ${songsBy.generated.length} generated, ${songsBy.upToDate.length} up to date, ` +
      `${songsBy.skipped.length} skipped, ${songsBy.noSlides.length} without slides, ` +
      `${songsBy.handMade.length} made by hand, ${songsBy.noArrangement.length} without arrangement, ` +
      `${songsBy.failed.length} failed`,
  );
  return { kind: "slidesGenerated", settingsFailed, ...songsBy };
}

const isId = (id: string) => /^\d+$/.test(id);

function planSlides(req: PlanRequest) {
  if (!isId(req.planId)) {
    throw new Error(`slides refused: plan ${req.planId}`);
  }
  return plannedSongs(get, req.planId).then((planned) =>
    generateSlides(`plan ${req.planId}`, planned, req.withErrors ?? false),
  );
}

async function songsToCheck(req: PlanSongsRequest): Promise<PlanSongsReply> {
  if (!isId(req.planId)) {
    throw new Error(`plan check refused: plan ${req.planId}`);
  }
  const songs = await plannedSongs(get, req.planId);
  console.info(`plan ${req.planId}: checking ${songs.length} songs`);
  return { kind: "planSongs", songs };
}

async function songToCheck(req: PlanSongRequest): Promise<PlanSongReply> {
  const { songId, arrangementId } = req;
  if (!isId(songId) || !isId(arrangementId)) {
    throw new Error(`plan check refused: song ${songId}/${arrangementId}`);
  }
  const { song } = await loadPlanned(songId, arrangementId);
  return { kind: "planSong", song };
}

async function openTranslation(
  req: LoadTranslationRequest,
): Promise<LoadTranslationReply> {
  const { songId, arrangementId } = req;
  if (!isId(songId) || !isId(arrangementId)) {
    throw new Error(`translation refused: song ${songId}/${arrangementId}`);
  }
  const [source, mayEdit] = await Promise.all([
    loadTranslationSource(get, read, songId, arrangementId),
    canEdit(),
  ]);
  return { kind: "translation", source, canEdit: mayEdit };
}

// PCO overwrites an attachment with the same name, so what the file holds is checked right before.
async function saveTranslation(
  req: SaveTranslationRequest,
): Promise<SaveTranslationReply> {
  const { songId, arrangementId, text, before } = req;
  if (!isId(songId) || !isId(arrangementId)) {
    throw new Error(`translation refused: song ${songId}/${arrangementId}`);
  }
  const label = `translation of arrangement ${arrangementId}`;
  const [mayEdit, now] = await Promise.all([
    canEdit(),
    translationIn(get, read, `/songs/${songId}/arrangements/${arrangementId}`),
  ]);
  if (!mayEdit) {
    console.info(`${label}: refused, the user can't edit songs`);
    return { kind: "notEditor" };
  }
  if (now?.text === null) {
    throw new Error(
      chrome.i18n.getMessage("translationUnread", [translationName]),
    );
  }
  const current = now?.text ?? null;
  if (current !== before) {
    console.info(`${label}: not saved, the file changed meanwhile`);
    return { kind: "changed", text: current };
  }
  const id = await attach(
    attachmentsOf(songId, arrangementId),
    translationName,
    new TextEncoder().encode(text),
  );
  rememberFile(id, text);
  console.info(`${label}: saved as attachment ${id}`);
  return { kind: "translationSaved" };
}

// One write at a time: two quick clicks would both read the same chart, and the second save would undo the first fix.
let writing: Promise<unknown> = Promise.resolve();
function oneAtATime<T>(work: () => Promise<T>): Promise<T> {
  const next = writing.then(work, work);
  writing = next.catch(() => {});
  return next;
}

async function handle(req: Request): Promise<ReplyTo<Request>> {
  if (req.type === "openSettings") {
    await chrome.runtime.openOptionsPage();
    return { kind: "settingsOpened" };
  }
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
    if (req.type === "loadTranslation") {
      return await openTranslation(req);
    }
    if (req.type === "saveTranslation") {
      return await oneAtATime(() => saveTranslation(req));
    }
    if (req.type === "planSlides") {
      return await planSlides(req);
    }
    if (req.type === "planSongs") {
      return await songsToCheck(req);
    }
    if (req.type === "planSong") {
      return await songToCheck(req);
    }
    // Awaited, so a sign-out during its permission lookup reaches the catch below.
    return await loaded(await loadSong(get, detect, read, req.songId));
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
    } satisfies Reply & PlanReply);
  });
  return true;
});
