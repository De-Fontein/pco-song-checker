import {
  changesAt,
  copyRepeats,
  countsOf,
  editLines,
  pastedLines,
  undoChange,
  unusedParts,
  usePart,
  type Change,
  type Part,
  type Sheet,
  type SheetSection,
} from "./rules/translation.ts";
import { el, msg } from "./ui.ts";

// Every text the sheet and the paste view need while someone works. Read at once, like reloadText: after an extension
// update msg throws, and what was typed must stay usable.
export const sheetTexts = () => ({
  english: msg("translationEnglish"),
  dutch: msg("translationDutch"),
  hint: msg("translationHint"),
  pasteLabel: msg("translationPasteLabel"),
  pastePlaceholder: msg("translationPastePlaceholder"),
  pasteHelp: msg("translationPasteHelp"),
  type: msg("translationType"),
  noLyrics: msg("translationNoLyrics"),
  choosePart: msg("translationChoosePart"),
  part: msg("translationPart"),
  aboveLabels: msg("translationAboveLabels"),
  split: msg("translationSplit"),
  joined: msg("translationJoined"),
  copied: msg("translationCopiedLine"),
  undo: msg("translationUndo"),
  noEnglish: msg("translationNoEnglish"),
  tooMany: msg("translationTooMany"),
  noDutch: msg("translationNoDutch"),
  notUsed: msg("translationNotUsed"),
  notUsedHelp: msg("translationNotUsedHelp"),
});
export type SheetTexts = ReturnType<typeof sheetTexts>;

const line = (text: string, className = "") =>
  el("div", { className: `line ${className}`.trim(), textContent: text });

const plainButton = (text: string, onclick: () => void) =>
  el("button", {
    type: "button",
    className: "pcsc-btn pcsc-btn-text",
    textContent: text,
    onclick,
  });

// Nothing yet: the lyrics beside one field for all the Dutch.
export function pasteView(options: {
  lyrics: SheetSection[];
  raw: string;
  texts: SheetTexts;
  onInput: (raw: string) => void;
  onMatch: () => void;
  onType: () => void;
}): HTMLElement {
  const { lyrics, raw, texts, onInput, onMatch, onType } = options;
  const input = el("textarea", {
    id: "raw",
    value: raw,
    lang: "nl",
    spellcheck: false,
    placeholder: texts.pastePlaceholder,
  });
  let replacesAll = false;
  input.addEventListener("paste", () => {
    replacesAll =
      !input.value.trim() ||
      (input.selectionStart === 0 && input.selectionEnd === input.value.length);
  });
  input.addEventListener("input", () => {
    onInput(input.value);
    // A whole song at once needs no button. Text pasted next to other text can be one of several pieces.
    if (replacesAll && input.value.trim()) {
      onMatch();
    }
    replacesAll = false;
  });
  return el(
    "div",
    { className: "paste" },
    el(
      "div",
      { className: "lyrics", lang: "en" },
      ...lyrics.flatMap((s) => [
        el("h3", { textContent: s.name }),
        ...s.lyrics.map((block) =>
          el("div", { className: "block" }, ...block.map((l) => line(l))),
        ),
      ]),
    ),
    el(
      "div",
      { className: "pasted" },
      el("label", { htmlFor: input.id, textContent: texts.pasteLabel }),
      input,
      el("p", {}, `${texts.pasteHelp} `, plainButton(texts.type, onType)),
    ),
  );
}

// The lyrics with the Dutch beside them. Each section is one text field, so splitting, joining and undoing work as in
// any text; every line has the same height in all columns, which keeps the Dutch next to its line of lyrics.
export function sheetView(options: {
  sheet: Sheet;
  canEdit: boolean;
  texts: SheetTexts;
  onChange: () => void;
}): HTMLElement {
  const { sheet, canEdit, texts, onChange } = options;
  const names = new Map(
    sheet.parts.map((p, i) => [p, partName(p, i, sheet.parts, texts)]),
  );
  const unused = el("div");
  const showUnused = () =>
    unused.replaceChildren(...unusedView(unusedParts(sheet), names, texts));

  const views = new Map<SheetSection, SectionView>();
  const refresh = (sections: Iterable<SheetSection>) => {
    for (const s of sections) {
      views.get(s)?.refresh();
    }
  };
  for (const section of sheet.sections) {
    if (!canEdit || !section.lyrics.length) {
      views.set(section, { element: readView(section, texts), refresh() {} });
      continue;
    }
    views.set(
      section,
      sectionView({
        section,
        names,
        texts,
        onInput: onChange,
        onEdited: (at) => {
          refresh(copyRepeats(sheet.sections, section, at));
          onChange();
        },
        onPart: () => {
          const all = section.lyrics.flat().map((_, i) => i);
          refresh(copyRepeats(sheet.sections, section, all));
          refresh(copyRepeats(sheet.sections));
          showUnused();
          onChange();
        },
      }),
    );
  }
  showUnused();
  const root = el(
    "div",
    { className: "sheet" },
    ...[...views.values()].map((v) => v.element),
    unused,
  );
  root.addEventListener("keydown", (e) => moveBetweenFields(root, e));
  return root;
}

function partName(
  part: Part,
  at: number,
  parts: Part[],
  texts: SheetTexts,
): string {
  if (part.label) {
    return part.label;
  }
  return parts.some((p) => p.label)
    ? texts.aboveLabels
    : `${texts.part} ${at + 1}`;
}

function unusedView(
  parts: Part[],
  names: Map<Part, string>,
  texts: SheetTexts,
): HTMLElement[] {
  if (!parts.length) {
    return [];
  }
  return [
    el(
      "section",
      { className: "unused" },
      el("h3", { textContent: texts.notUsed }),
      el("p", { textContent: texts.notUsedHelp }),
      el(
        "dl",
        {},
        ...parts.flatMap((p) => [
          el("dt", { textContent: names.get(p)! }),
          el("dd", { lang: "nl" }, ...p.lines.map((l) => line(l))),
        ]),
      ),
    ),
  ];
}

const lineAt = (field: HTMLTextAreaElement) =>
  field.value.slice(0, field.selectionStart).split("\n").length - 1;

// The arrows go on in the next section, as if it were one text.
function moveBetweenFields(root: HTMLElement, e: KeyboardEvent) {
  const field = e.target;
  if (
    !(field instanceof HTMLTextAreaElement) ||
    e.shiftKey ||
    e.altKey ||
    e.ctrlKey ||
    e.metaKey ||
    e.isComposing ||
    field.selectionStart !== field.selectionEnd
  ) {
    return;
  }
  const fields = [...root.querySelectorAll("textarea")];
  const at = fields.indexOf(field);
  const last = field.value.split("\n").length - 1;
  const down = e.key === "ArrowDown" && lineAt(field) === last;
  const up = e.key === "ArrowUp" && lineAt(field) === 0;
  const next = down ? fields[at + 1] : up ? fields[at - 1] : undefined;
  if (next) {
    e.preventDefault();
    const caret = down ? 0 : next.value.lastIndexOf("\n") + 1;
    next.focus();
    next.setSelectionRange(caret, caret);
  }
}

type SectionView = { element: HTMLElement; refresh: () => void };

// For people who can't edit songs, and for a section without lyrics. Here long lines wrap.
function readView({ name, lyrics, lines }: SheetSection, texts: SheetTexts) {
  const row = (english: HTMLElement, dutch = "") =>
    el(
      "div",
      { className: "read" },
      english,
      el("span", { textContent: dutch, lang: "nl" }),
    );
  let at = 0;
  const blocks = lyrics.map((block) =>
    el(
      "div",
      { className: "block" },
      ...block.map((l) =>
        row(el("span", { textContent: l, lang: "en" }), lines[at++]),
      ),
    ),
  );
  const extra = lines.slice(at).filter((l) => l.trim());
  if (extra.length) {
    const noEnglish = () =>
      el("span", { className: "warning", textContent: texts.noEnglish });
    blocks.push(
      el(
        "div",
        { className: "block" },
        ...extra.map((l) => row(noEnglish(), l)),
      ),
    );
  }
  return el(
    "section",
    {},
    el("h3", { textContent: name }),
    ...(blocks.length ? blocks : [el("p", { textContent: texts.noLyrics })]),
  );
}

function sectionView(options: {
  section: SheetSection;
  names: Map<Part, string>;
  texts: SheetTexts;
  onInput: () => void;
  // The lines of the lyrics whose Dutch someone changed, once they leave the field.
  onEdited: (at: number[]) => void;
  onPart: () => void;
}): SectionView {
  const { section, names, texts, onInput, onEdited, onPart } = options;
  const heading = el("h3", { textContent: section.name });
  const lyrics = section.lyrics.flat();

  const english = el("div", { className: "english", lang: "en" });
  const tints = el("div", { className: "tints" });
  const notes = el("div", { className: "notes" });
  const field = el("textarea", {
    lang: "nl",
    spellcheck: false,
    wrap: "off",
  });
  field.setAttribute("aria-label", `${texts.dutch}: ${section.name}`);

  const noteOf = (change: Change | undefined, warning: string) => {
    if (change) {
      const undo = plainButton(texts.undo, () => {
        undoChange(section, change);
        refresh();
        onEdited([]);
        const caret = section.lines
          .slice(0, change.at)
          .reduce((sum, l) => sum + l.length + 1, 0);
        field.focus();
        field.setSelectionRange(caret, caret);
      });
      undo.setAttribute(
        "aria-label",
        `${texts.undo}: ${change.after.join(" ")}`,
      );
      return el(
        "div",
        { className: "line" },
        el("span", { textContent: texts[change.kind] }),
        undo,
      );
    }
    return line(warning, "warning");
  };
  const warningAt = (at: number) => {
    const dutch = section.lines[at]?.trim();
    if (at >= lyrics.length) {
      return dutch ? texts.tooMany : "";
    }
    return dutch || !hasDutch() ? "" : texts.noDutch;
  };
  // Only a note that changed is replaced: leaving a field paints too, and a button replaced between the press and
  // the release of the mouse gets no click.
  let shown: (Change | string)[] = [];
  const showNotes = (wanted: (Change | string)[]) => {
    const old = [...notes.children];
    wanted.forEach((note, i) => {
      if (i < old.length && shown[i] === note) {
        return;
      }
      const change = typeof note === "string" ? undefined : note;
      const row = noteOf(change, typeof note === "string" ? note : "");
      if (old[i]) {
        old[i].replaceWith(row);
      } else {
        notes.append(row);
      }
    });
    old.slice(wanted.length).forEach((row) => row.remove());
    shown = wanted;
  };
  const hasDutch = () => section.lines.some((l) => l.trim());

  const paint = () => {
    const changes = changesAt(section);
    const changed = new Set(
      [...changes].flatMap(([at, c]) => c.after.map((_, k) => at + k)),
    );
    const rows = Array.from(
      { length: Math.max(lyrics.length, section.lines.length) },
      (_, i) => i,
    );
    const warns = (i: number) =>
      i >= lyrics.length || (hasDutch() && !section.lines[i]?.trim());
    english.replaceChildren(
      ...rows.map((i) => {
        const text = lyrics[i];
        const row = line(text ?? texts.noEnglish, text ? "" : "warning");
        row.title = text ?? "";
        return row;
      }),
    );
    tints.replaceChildren(
      ...rows.map((i) =>
        line("", warns(i) ? "warning" : changed.has(i) ? "changed" : ""),
      ),
    );
    showNotes(rows.map((i) => changes.get(i) ?? warningAt(i)));
    showCaret();
  };
  // The line of lyrics that belongs to the Dutch line someone is in.
  const showCaret = () => {
    const here = field.matches(":focus") ? lineAt(field) : -1;
    [...english.children].forEach((row, i) =>
      row.classList.toggle("here", i === here && i < lyrics.length),
    );
  };

  const picker = partPicker(section, names, texts);
  const refresh = () => {
    const text = section.lines.join("\n");
    // Setting it, even to the same text, drops the browser's undo history.
    if (field.value !== text) {
      field.value = text;
    }
    paint();
  };
  picker?.addEventListener("change", () => {
    refresh();
    onPart();
  });

  // What was here when someone came in, to know what they changed.
  let before = { lines: section.lines, copies: new Set<number>() };
  field.addEventListener("focus", () => {
    const copies = [...changesAt(section)].filter(
      ([, c]) => c.kind === "copied",
    );
    before = {
      lines: [...section.lines],
      copies: new Set(copies.map(([at]) => at)),
    };
    showCaret();
  });
  field.addEventListener("blur", showCaret);
  for (const type of ["keyup", "click", "select"]) {
    field.addEventListener(type, showCaret);
  }
  field.addEventListener("input", () => {
    editLines(section, field.value ? field.value.split("\n") : []);
    paint();
    onInput();
  });
  // Labels and empty lines would each take the place of a line.
  field.addEventListener("paste", (e) => {
    const text = e.clipboardData?.getData("text") ?? "";
    const lines = pastedLines(text);
    // Text copied with its line break is still one line.
    if (lines.length && /[\r\n]/.test(text)) {
      e.preventDefault();
      // Deprecated, but the only way to insert text that the browser's undo knows.
      document.execCommand("insertText", false, lines.join("\n"));
    }
  });
  // Fires when someone leaves a field they changed, so half a word is never copied.
  field.addEventListener("change", () => {
    const edited = lyrics
      .map((_, i) => i)
      .filter(
        (i) =>
          (section.lines[i] ?? "") !== (before.lines[i] ?? "") &&
          !before.copies.has(i),
      );
    onEdited(edited);
  });
  refresh();

  let used = 0;
  // Between two blocks a new slide starts.
  const slideStarts = section.lyrics.slice(0, -1).map((block) => {
    const start = el("div", { className: "slide-start" });
    start.style.setProperty("--line", String((used += block.length)));
    return start;
  });
  return {
    element: el(
      "section",
      {},
      el("div", { className: "heading" }, heading, ...(picker ? [picker] : [])),
      el(
        "div",
        { className: "columns" },
        english,
        el("div", { className: "dutch" }, tints, field),
        notes,
        ...slideStarts,
      ),
    ),
    refresh,
  };
}

// Which part of the Dutch text a section has. What someone did with a part comes back when they choose it again.
function partPicker(
  section: SheetSection,
  names: Map<Part, string>,
  texts: SheetTexts,
): HTMLSelectElement | null {
  if (!names.size) {
    return null;
  }
  const parts = [...names.keys()];
  const kept = new Map<Part | null, Pick<SheetSection, "lines" | "changes">>();
  const picker = el(
    "select",
    {},
    el("option", { value: "-1", textContent: texts.choosePart }),
    ...parts.map((p, i) =>
      el("option", { value: String(i), textContent: names.get(p)! }),
    ),
  );
  picker.setAttribute("aria-label", `${texts.choosePart}: ${section.name}`);
  picker.value = String(section.part ? parts.indexOf(section.part) : -1);
  picker.addEventListener("change", () => {
    const { lines, changes } = section;
    kept.set(section.part, { lines, changes });
    const part = parts[Number(picker.value)] ?? null;
    usePart(section, part);
    Object.assign(section, kept.get(part));
  });
  return picker;
}

// How the whole sheet is doing.
export function progressOf(sheet: Sheet) {
  const counts = sheet.sections.map(countsOf);
  const sum = (key: "missing" | "extra") =>
    counts.reduce((total, c) => total + c[key], 0);
  return {
    total: sheet.sections.flatMap((s) => s.lyrics.flat()).length,
    missing: sum("missing"),
    extra: sum("extra"),
    changed: sheet.sections.some((s) => changesAt(s).size > 0),
    unused: unusedParts(sheet).length,
  };
}
