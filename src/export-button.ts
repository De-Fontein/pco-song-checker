import css from "./export-button.css";
import type { Reply, Request } from "./background.ts";
import type { ExportFile } from "./export.ts";
import { planIdFromUrl } from "./page.ts";

type Ask = (req: Request) => Promise<Reply>;
type ExportRequest = Extract<
  Request,
  { type: "exportPlan" | "exportArrangement" }
>;

const msg = (name: string, subs?: string[]) =>
  chrome.i18n.getMessage(name, subs);

// A link click needs no downloads permission, which Chrome would make every user accept before the extension runs again.
// Browsers drop downloads fired in quick succession, so they go 300 ms apart.
async function save(files: ExportFile[]): Promise<void> {
  for (const file of files) {
    const url = URL.createObjectURL(
      new Blob([file.text], { type: "text/plain;charset=utf-8" }),
    );
    const link = Object.assign(document.createElement("a"), {
      href: url,
      download: file.name,
    });
    link.style.display = "none";
    // Not up to the document, where a click outside closes the checker's menu and its note.
    link.addEventListener("click", (e) => e.stopPropagation());
    document.body.append(link);
    link.click();
    link.remove();
    // Revoking at once would cancel a download that hasn't started reading.
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
    await new Promise((done) => setTimeout(done, 300));
  }
}

const songsLine = (name: string, songs: string[]) =>
  songs.length ? [msg(name, [songs.join(", ")])] : [];

function noteOf(reply: Reply): string[] {
  if (reply.kind === "failed") {
    return [msg("exportFailed", [reply.error])];
  }
  if (reply.kind !== "exported") {
    return [msg("exportSignIn")];
  }
  return [
    msg("exportSaved", [String(reply.files.length)]),
    ...songsLine("exportNoLyrics", reply.noLyrics),
    ...songsLine("exportEnglishOnly", reply.englishOnly),
    ...songsLine("exportRenamed", reply.renamed),
  ];
}

// Signs in first when needed, like the checker's own button, then saves the files.
// Returns the lines of the note to show, so the user sees what was saved and what needs a person.
export async function runExport(
  ask: Ask,
  req: ExportRequest,
): Promise<string[]> {
  let reply = await ask(req);
  if (reply.kind === "signedOut") {
    const signedIn = await ask({ type: "signIn" });
    if (signedIn.kind === "failed") {
      return [msg("signInFailed", [signedIn.error])];
    }
    reply = await ask(req);
  }
  if (reply.kind === "exported") {
    await save(reply.files);
  }
  return noteOf(reply);
}

// The plan page is React inside Turbo: the order header with "Add" renders late and again later, so a
// MutationObserver puts the button back next to it, where the export userscript had it.
export function watchPlanPage(ask: Ask): void {
  // After an update Firefox runs the new script next to the old, dead copy, whose button would stay.
  for (const old of document.querySelectorAll("pco-song-checker-export")) {
    old.remove();
  }
  const host = document.createElement("pco-song-checker-export");
  const root = host.attachShadow({ mode: "open" });
  const button = Object.assign(document.createElement("button"), {
    type: "button",
    textContent: msg("exportButton"),
  });
  host.append(button);
  const note = Object.assign(document.createElement("div"), {
    className: "note",
    hidden: true,
  });
  root.append(
    Object.assign(document.createElement("style"), { textContent: css }),
    document.createElement("slot"),
    note,
  );

  // PCS's card makes itself the box a fixed element is placed in, so the note is placed at 0,0 first
  // and then moved by how far that lands from the button.
  const showBelowButton = () => {
    note.style.top = "0";
    note.style.right = "0";
    note.hidden = false;
    const origin = note.getBoundingClientRect();
    const below = host.getBoundingClientRect();
    note.style.top = `${below.bottom + 6 - origin.top}px`;
    note.style.right = `${origin.right - below.right}px`;
  };

  button.addEventListener("click", async () => {
    const planId = planIdFromUrl(location.href);
    if (!planId) {
      return;
    }
    button.disabled = true;
    button.textContent = msg("exporting");
    note.hidden = true;
    const lines = await runExport(ask, { type: "exportPlan", planId });
    note.replaceChildren(
      ...lines.map((line) =>
        Object.assign(document.createElement("p"), { textContent: line }),
      ),
    );
    showBelowButton();
    button.disabled = false;
    button.textContent = msg("exportButton");
  });
  document.addEventListener("click", (e) => {
    if (!e.composedPath().includes(host)) {
      note.hidden = true;
    }
  });

  const place = () => {
    const add = planIdFromUrl(location.href)
      ? document.querySelector('button[data-testid="order-add-plan-element"]')
      : null;
    if (!add?.parentElement) {
      host.remove();
      return;
    }
    if (host.parentElement !== add.parentElement) {
      // PCS's own button style, read from "Add" each time, since its class names change with PCS releases.
      button.className = add.className;
      add.parentElement.prepend(host);
    }
  };
  place();
  new MutationObserver(place).observe(document.documentElement, {
    childList: true,
    subtree: true,
  });
}
