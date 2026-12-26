import { readDutch, withLabelsByCount } from "./rules/dutch-text.ts";
import { pastedDutch } from "./rules/pasted-dutch.ts";
import type { TextSection } from "./rules/translation.ts";
import { el } from "./ui.ts";

// The text field for the Dutch: pasted lyrics are cleaned up, and lyrics without labels get those of the English.
// lyrics: null while the Dutch can't be edited.
export function dutchField(options: {
  placeholder: string;
  lyrics: () => TextSection[] | null;
  onInput: () => void;
}): { field: HTMLTextAreaElement; goTo: (at: number) => void } {
  const { placeholder, lyrics, onInput } = options;
  const field = el("textarea", {
    id: "dutch",
    lang: "nl",
    spellcheck: false,
    readOnly: true,
    placeholder,
  });
  // Off after an undo, or the labels someone just undid would come straight back.
  let mayAddLabels = true;
  let caretBefore = 0;

  // Like typing, so Ctrl+Z undoes it.
  function insert(text: string) {
    if (!document.execCommand("insertText", false, text)) {
      field.setRangeText(text, field.selectionStart, field.selectionEnd, "end");
      onInput();
    }
  }
  function addLabels() {
    const english = lyrics();
    if (!mayAddLabels || !english || !field.isConnected) {
      return;
    }
    const caret = field.selectionStart;
    const labelled = withLabelsByCount(readDutch(english, field.value), caret);
    if (labelled) {
      caretBefore = caret;
      field.setSelectionRange(0, field.value.length);
      insert(labelled.text);
      field.setSelectionRange(labelled.caret, labelled.caret);
    }
  }

  field.addEventListener("input", (e) => {
    onInput();
    const { inputType, isComposing } = e as InputEvent;
    if (inputType === "historyUndo") {
      mayAddLabels = false;
      // Undoing the labels leaves all text selected, and the next key would replace it.
      if (field.selectionEnd - field.selectionStart === field.value.length) {
        field.setSelectionRange(caretBefore, caretBefore);
      }
    } else if (inputType !== "historyRedo" && !isComposing) {
      // Later: browsers refuse an edit from inside the event of another one.
      setTimeout(addLabels);
    }
  });
  // One line can be pasted inside another, so only more lines can have labels or a footer.
  field.addEventListener("paste", (e) => {
    const pasted = e.clipboardData?.getData("text/plain") ?? "";
    if (field.readOnly || !/[\r\n]/.test(pasted)) {
      return;
    }
    e.preventDefault();
    mayAddLabels = true;
    insert(pastedDutch(pasted));
  });

  function goTo(at: number) {
    field.focus();
    field.setSelectionRange(at, at);
    const line = field.value.slice(0, at).split("\n").length - 1;
    const lineHeight = parseFloat(getComputedStyle(field).lineHeight);
    field.scrollTop = (line - 2) * lineHeight;
  }
  return { field, goTo };
}
