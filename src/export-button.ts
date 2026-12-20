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
  switch (reply.kind) {
    case "exported":
      return [
        msg("exportSaved", [String(reply.files.length)]),
        ...songsLine("exportNoLyrics", reply.noLyrics),
        ...songsLine("exportEnglishOnly", reply.englishOnly),
        ...songsLine("exportRenamed", reply.renamed),
      ];
    // Still signed out after the sign-in window, for example because it was closed.
    case "signedOut":
      return [msg("exportSignIn")];
    case "failed":
      return [msg("exportFailed", [reply.error])];
    default:
      return [msg("exportFailed", [`unexpected answer: ${reply.kind}`])];
  }
}

// Signs in first when needed, like the checker's own button, then saves the files.
async function runExport(ask: Ask, req: ExportRequest): Promise<string[]> {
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

// One export from a button: it shows it is busy, and the note says what was saved and what needs a person.
async function exportFrom(
  ask: Ask,
  button: HTMLButtonElement,
  note: HTMLElement,
  req: ExportRequest,
): Promise<void> {
  const label = button.textContent;
  button.disabled = true;
  button.textContent = msg("exporting");
  note.replaceChildren();
  const lines = await runExport(ask, req);
  note.replaceChildren(
    ...lines.map((line) =>
      Object.assign(document.createElement("p"), { textContent: line }),
    ),
  );
  button.disabled = false;
  button.textContent = label;
}

// The checker menu's row on an arrangement page. The next check rebuilds the menu without the note.
export function arrangementExport(
  ask: Ask,
  songId: string,
  arrangementId: string,
): HTMLElement {
  const note = document.createElement("div");
  const button = Object.assign(document.createElement("button"), {
    type: "button",
    textContent: msg("exportArrangement"),
  });
  button.addEventListener(
    "click",
    () =>
      void exportFrom(ask, button, note, {
        type: "exportArrangement",
        songId,
        arrangementId,
      }),
  );
  const row = Object.assign(document.createElement("div"), {
    className: "export",
  });
  row.append(button, note);
  return row;
}

// The plan page is React inside Turbo: the order header with "Add" renders late and again later, so a
// MutationObserver puts the button back next to it, where the export userscript had it.
// The note floats on <html>: inside PCS's card, which scrolls and clips its header, it would be cut off.
export function watchPlanPage(ask: Ask): void {
  // After an update Firefox runs the new script next to the old, dead copy, whose elements would stay.
  for (const old of document.querySelectorAll("[data-pco-song-checker]")) {
    old.remove();
  }
  const button = Object.assign(document.createElement("button"), {
    type: "button",
    textContent: msg("exportButton"),
  });
  button.dataset.pcoSongChecker = "export";
  const floating = document.createElement("pco-song-checker-note");
  floating.dataset.pcoSongChecker = "note";
  floating.hidden = true;
  const note = Object.assign(document.createElement("div"), {
    className: "note",
  });
  floating
    .attachShadow({ mode: "open" })
    .append(
      Object.assign(document.createElement("style"), { textContent: css }),
      note,
    );
  document.documentElement.append(floating);

  button.addEventListener("click", async () => {
    const planId = planIdFromUrl(location.href);
    if (!planId) {
      return;
    }
    floating.hidden = true;
    await exportFrom(ask, button, note, { type: "exportPlan", planId });
    const below = button.getBoundingClientRect();
    floating.style.top = `${below.bottom + 6}px`;
    floating.style.right = `${document.documentElement.clientWidth - below.right}px`;
    floating.hidden = false;
  });
  document.addEventListener("click", (e) => {
    const path = e.composedPath();
    if (!path.includes(button) && !path.includes(floating)) {
      floating.hidden = true;
    }
  });

  const place = () => {
    const add = planIdFromUrl(location.href)
      ? document.querySelector('button[data-testid="order-add-plan-element"]')
      : null;
    if (!add?.parentElement) {
      button.remove();
      floating.hidden = true;
      return;
    }
    if (button.parentElement !== add.parentElement) {
      // PCS's own button style, read from "Add" each time, since its class names change with PCS releases.
      button.className = add.className;
      add.parentElement.prepend(button);
    }
  };
  place();
  new MutationObserver(place).observe(document.documentElement, {
    childList: true,
    subtree: true,
  });
}
