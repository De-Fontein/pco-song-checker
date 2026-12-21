import backdropCss from "./backdrop.css";
import cardCss from "./card.css";
import { changedRange, lineStarts, offsets, pieces } from "./pieces.ts";
import type { Finding, Mark } from "./rules/types.ts";
import { onTheme } from "./theme.ts";
import { statusIcon, themedRoot } from "./ui.ts";

// The lyrics editor is a plain textarea, which can't colour its text. So a copy of the text sits behind it,
// transparent except for the marks, and the textarea's own background is made transparent.

// Copied from the textarea, so the text behind it wraps at exactly the same places.
const copied = [
  "font",
  "lineHeight",
  "padding",
  "borderWidth",
  "boxSizing",
  "whiteSpace",
  "overflowWrap",
  "wordBreak",
  "letterSpacing",
  "wordSpacing",
  "tabSize",
  "textIndent",
  "textTransform",
] as const;

export type Describe = (f: Finding) => {
  title: string;
  text: string;
  fix: (() => void) | undefined;
};

const backdrop = document.createElement("pco-song-checker-marks");
const tints = Object.assign(document.createElement("div"), {
  className: "tints",
});
const lines = Object.assign(document.createElement("div"), {
  className: "lines",
});
themedRoot(backdrop, backdropCss).append(tints, lines);
const card = document.createElement("pco-song-checker-card");
const cardBox = Object.assign(document.createElement("div"), {
  className: "pcsc-card",
});
themedRoot(card, cardCss).append(cardBox);
card.hidden = true;

let textarea: HTMLTextAreaElement | null = null;
// Off while the user types: the marks point at the text as it was until the next check.
let marksVisible = false;
const showBackdrop = (on: boolean) => {
  marksVisible = on;
  backdrop.style.visibility = on ? "" : "hidden";
};
let placed: {
  el: HTMLElement;
  start: number;
  end: number;
  findings: Finding[];
}[] = [];
let describe: Describe = (f) => ({ title: f.rule, text: "", fix: undefined });
const resized = new ResizeObserver(() => layout());
// PCS sets the editor's font after the page shows, which changes the text's width but not the textarea's size.
const restyled = new MutationObserver(() => layout());

function layout() {
  if (!textarea) {
    return;
  }
  const cs = getComputedStyle(textarea);
  for (const p of copied) {
    backdrop.style[p] = cs[p];
  }
  // Computed sizes keep fractions (535.5px) that offsetWidth rounds away, and a rounded width can wrap a line elsewhere.
  Object.assign(backdrop.style, {
    left: `${textarea.offsetLeft}px`,
    top: `${textarea.offsetTop}px`,
    width: cs.width,
    height: cs.height,
  });
  backdrop.scrollTop = textarea.scrollTop;
}

// Textareas that already have our listeners; "Check again" binds the same one again.
const wired = new WeakSet<HTMLTextAreaElement>();

function bind(t: HTMLTextAreaElement) {
  if (textarea === t) {
    return;
  }
  resized.disconnect();
  restyled.disconnect();
  textarea = t;
  resized.observe(t);
  restyled.observe(t, {
    attributes: true,
    attributeFilter: ["style", "class"],
  });
  const parent = t.parentElement!;
  if (getComputedStyle(parent).position === "static") {
    parent.style.position = "relative";
  }
  copyBackground(t);
  t.style.position = "relative";
  t.style.zIndex = "1";
  t.before(backdrop);
  if (wired.has(t)) {
    return;
  }
  wired.add(t);
  t.addEventListener("scroll", () => {
    backdrop.scrollTop = t.scrollTop;
  });
  t.addEventListener("mousemove", (e) => hover(e.clientX, e.clientY));
  // A hover check still waiting for its frame would find the mark again and keep the card.
  t.addEventListener("mouseleave", () => {
    cancelAnimationFrame(frame);
    hideSoon();
  });
  // Marks point at the text as it was; they come back when the check runs after typing.
  t.addEventListener("input", () => {
    showBackdrop(false);
    hide();
  });
}

// The editor's own background goes behind the text, never a fixed white, so the lyrics stay readable in dark mode.
// Not in layout(): it changes the textarea's style, which layout() is called on.
function copyBackground(t: HTMLTextAreaElement) {
  t.style.background = "";
  backdrop.style.background = getComputedStyle(t).backgroundColor;
  t.style.background = "transparent";
}
onTheme(() => {
  if (textarea) {
    copyBackground(textarea);
  }
});

export function showMarks(
  t: HTMLTextAreaElement,
  findings: Finding[],
  describeWith: Describe,
) {
  describe = describeWith;
  bind(t);
  const text = t.value;
  placed = [];
  const nodes = pieces(text, findings).map(({ start, end, findings }) => {
    if (!findings.length) {
      return document.createTextNode(text.slice(start, end));
    }
    const el = document.createElement("span");
    el.className = findings[0]!.status + (start === end ? " gap" : ""); // worst first
    el.textContent = text.slice(start, end);
    placed.push({ el, start, end, findings });
    return el;
  });
  tints.replaceChildren(...nodes);
  lines.replaceChildren(...nodes.map((n) => n.cloneNode(true)));
  showBackdrop(true);
  if (!card.isConnected) {
    document.documentElement.append(card);
  }
  layout();
}

export function clearMarks() {
  backdrop.remove();
  hide();
  resized.disconnect();
  restyled.disconnect();
  textarea = null;
  placed = [];
  showBackdrop(false);
}

// The card takes clicks for its fix buttons, so it stays a moment after the mouse leaves the mark, to be reached.
let frame = 0;
let hiding = 0;
let shown: (typeof placed)[number] | undefined;
function hide() {
  clearTimeout(hiding);
  card.hidden = true;
  shown = undefined;
}
function hideSoon() {
  clearTimeout(hiding);
  hiding = setTimeout(hide, 300);
}
card.addEventListener("mouseenter", () => clearTimeout(hiding));
card.addEventListener("mouseleave", hideSoon);
// Scrolling the editor or the page moves the mark away from the pointer without a mouse event, and leaves the
// card at the old place.
addEventListener("scroll", hide, { capture: true, passive: true });

function hover(x: number, y: number) {
  cancelAnimationFrame(frame);
  frame = requestAnimationFrame(() => {
    const rects = !marksVisible
      ? []
      : placed.map((p) => ({
          p,
          r: [...p.el.getClientRects()].find(
            (r) => x >= r.left && x <= r.right && y >= r.top && y <= r.bottom,
          ),
        }));
    const hit = rects.find((h) => h.r);
    if (!hit) {
      return hideSoon();
    }
    clearTimeout(hiding);
    if (hit.p === shown) {
      return;
    } // it stays put, so the mouse can move onto it
    shown = hit.p;
    cardBox.replaceChildren(
      ...hit.p.findings.flatMap((f) => {
        const { title, text, fix } = describe(f);
        const heading = document.createElement("div");
        heading.className = "pcsc-card-title";
        heading.append(statusIcon(f.status), title);
        const button =
          fix &&
          Object.assign(document.createElement("button"), {
            type: "button",
            className: "pcsc-btn pcsc-btn-soft",
            textContent: chrome.i18n.getMessage("fix"),
            onclick: () => {
              hide();
              fix();
            },
          });
        // Keeps the focus in the editor; a blur would make PCS save the text before the fix.
        button?.addEventListener("mousedown", (e) => e.preventDefault());
        return [
          heading,
          Object.assign(document.createElement("p"), { textContent: text }),
          ...(button ? [button] : []),
        ];
      }),
    );
    card.hidden = false;
    // Right under the marked line, so the mouse reaches the card without crossing other marks.
    const r = hit.r!;
    const below = r.bottom + 2 + card.offsetHeight < innerHeight;
    Object.assign(card.style, {
      left: `${Math.min(x, innerWidth - card.offsetWidth - 8)}px`,
      top: `${below ? r.bottom + 2 : r.top - 2 - card.offsetHeight}px`,
    });
  });
}

// Replaces only the part that changed, as one edit: execCommand keeps the browser's undo history, so Ctrl+Z
// undoes the fix, and it fires a real input event, so PCS saves as after typing. Setting value would do neither.
export function replaceText(next: string) {
  const t = textarea;
  if (!t || t.value === next) {
    return;
  }
  const { start, end, inserted } = changedRange(t.value, next);
  const top = t.scrollTop;
  t.focus({ preventScroll: true });
  t.setSelectionRange(start, end);
  if (
    !document.execCommand(inserted ? "insertText" : "delete", false, inserted)
  ) {
    console.warn(
      "[pco-song-checker] execCommand failed; fix applied without undo",
    );
    t.value = next;
    t.dispatchEvent(new Event("input", { bubbles: true }));
  }
  t.scrollTop = top;
}

// Puts the cursor at the mark and scrolls it into view. Only the cursor: a selected range would be replaced
// by the next key pressed, such as Space to scroll, and PCS would save that.
export function selectMark(m: Mark) {
  if (!textarea) {
    return;
  }
  const at = offsets(textarea.value, lineStarts(textarea.value), m);
  if (!at) {
    return;
  }
  textarea.focus({ preventScroll: true });
  textarea.setSelectionRange(at[0], at[0]);
  placed
    .find((p) => p.start <= at[0] && (p.end > at[0] || p.start === p.end))
    ?.el.scrollIntoView({ block: "center" });
}
