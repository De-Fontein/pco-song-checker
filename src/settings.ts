import css from "./settings.css";
import { defaults } from "./rules/settings.ts";
import {
  choosableRules,
  defaultSeverity,
  groupNames,
  rulesIn,
  severityOptions,
  type ChoosableRule,
  type Group,
  type Severity,
} from "./rules/severity.ts";
import {
  loadSettings,
  onSettingsChange,
  resetSeverities,
  saveSeverity,
  type SavedSettings,
} from "./saved-settings.ts";
import {
  actionIcon,
  el,
  msg,
  severityName,
  statusIcon,
  themedRoot,
} from "./ui.ts";
import { onTheme } from "./theme.ts";

// What the browser has stored. A choice shows up here once it is saved, so the page never shows one that isn't.
let saved: SavedSettings = { settings: defaults, failed: false };
let group = groupNames[0]!;

const host = document.querySelector<HTMLElement>("#settings")!;
const root = themedRoot(host, css);
// The window behind the page shows when you scroll past its end, and has the scrollbar.
onTheme((theme) => {
  const { style } = document.documentElement;
  style.background = getComputedStyle(host).backgroundColor;
  style.colorScheme = theme;
});
const nav = el("nav", { ariaLabel: msg("settingsTitle") });
const total = el("div", { className: "total" });
const heading = el("h2");
const outcome = el("span", { role: "status" });
const rules = el("div");
const keep: HTMLButtonElement = el("button", {
  type: "button",
  className: "pcsc-btn pcsc-btn-primary",
  textContent: msg("settingsResetAllNo"),
  autofocus: true,
  onclick: () => question.close(),
});
const question: HTMLDialogElement = el(
  "dialog",
  {},
  el("h2", { textContent: msg("settingsResetAllTitle") }),
  el("p", { textContent: msg("settingsResetAllText") }),
  el(
    "div",
    { className: "choices" },
    el("button", {
      type: "button",
      className: "pcsc-btn pcsc-btn-secondary",
      textContent: msg("settingsResetAllYes"),
      onclick: () => {
        question.close();
        void store(resetSeverities());
      },
    }),
    keep,
  ),
);

const changedIn = (some: ChoosableRule[]) =>
  some.filter((rule) => rule in saved.settings.severities).length;

function changedText(count: number) {
  if (count === 0) {
    return msg("settingsNoneChanged");
  }
  return count === 1
    ? msg("settingsOneChanged")
    : msg("settingsManyChanged", [String(count)]);
}

function groupButton(name: Group) {
  const count = changedIn(rulesIn(name));
  const button = el(
    "button",
    {
      type: "button",
      id: name,
      onclick: () => {
        group = name;
        outcome.textContent = "";
        render();
      },
    },
    msg(name),
  );
  if (count) {
    const badge = el("span", {
      className: "pcsc-count",
      textContent: String(count),
      title: changedText(count),
    });
    button.append(badge);
  }
  if (name === group) {
    button.setAttribute("aria-current", "true");
  }
  return button;
}

function ruleRow(rule: ChoosableRule) {
  const standard = defaultSeverity[rule];
  const severity = saved.settings.severities[rule] ?? standard;
  const title = msg(`${rule}Title`);
  const select = el(
    "select",
    {
      id: rule,
      onchange: (e) => {
        const { value } = e.target as HTMLSelectElement;
        void store(saveSeverity(rule, value as Severity));
      },
    },
    ...severityOptions.map((option) =>
      el("option", {
        value: option,
        selected: option === severity,
        textContent:
          option === standard && option !== severity
            ? msg("settingsDefaultOption", [severityName(option)])
            : severityName(option),
      }),
    ),
  );
  const pick = el(
    "div",
    { className: "pick" },
    el("div", { className: "select" }, select, actionIcon("chevronDown")),
  );
  if (severity !== standard) {
    pick.append(
      el(
        "div",
        { className: "changed" },
        msg("settingsDefault", [severityName(standard)]),
        el("button", {
          type: "button",
          className: "pcsc-btn pcsc-btn-text",
          textContent: msg("settingsReset"),
          ariaLabel: msg("settingsResetRule", [title]),
          onclick: () => {
            // The button goes, so its focus moves to the choice it changed.
            select.focus();
            void store(saveSeverity(rule, standard));
          },
        }),
      ),
    );
  }
  return el(
    "div",
    { className: "rule" },
    severity === "none"
      ? el("span", { className: "unchecked" })
      : statusIcon(severity),
    el(
      "div",
      {},
      el("label", { htmlFor: rule, textContent: title }),
      el("p", { textContent: msg(rule) }),
    ),
    pick,
  );
}

function render() {
  if (saved.failed) {
    // Nothing to choose: nobody can see what they would change.
    for (const part of [nav, total, heading]) {
      part.replaceChildren();
    }
    rules.replaceChildren(
      el("p", { className: "error", textContent: msg("settingsNotLoaded") }),
    );
    return;
  }
  const focused = root.activeElement?.id;
  const count = changedIn(choosableRules);
  nav.replaceChildren(...groupNames.map(groupButton));
  total.replaceChildren(changedText(count));
  if (count) {
    total.append(
      el("button", {
        type: "button",
        className: "pcsc-btn pcsc-btn-text",
        textContent: msg("settingsResetAll"),
        onclick: () => question.showModal(),
      }),
    );
  }
  heading.textContent = msg(group);
  rules.replaceChildren(...rulesIn(group).map(ruleRow));
  if (focused) {
    root.getElementById(focused)?.focus({ preventScroll: true });
  }
}

function say(text: string, className: "saved" | "error") {
  outcome.textContent = text;
  outcome.className = className;
}

function show(now: SavedSettings) {
  saved = now;
  render();
}

async function store(saving: Promise<void>) {
  try {
    await saving;
    say(msg("settingsSaved"), "saved");
  } catch (e) {
    console.error("settings not saved:", e);
    say(
      msg("settingsNotSaved", [String(e instanceof Error ? e.message : e)]),
      "error",
    );
    // Back to what is stored. After a save that worked, onSettingsChange does this.
    show(await loadSettings());
  }
}

document.documentElement.lang = chrome.i18n.getUILanguage().startsWith("nl")
  ? "nl"
  : "en";
document.title = msg("settingsTitle");
const page = el(
  "div",
  { className: "page" },
  el(
    "header",
    {},
    el(
      "div",
      { className: "name" },
      el("img", { src: "icons/icon-48.png", width: 32, height: 32, alt: "" }),
      el("h1", { textContent: msg("settingsTitle") }),
    ),
    el("p", { textContent: msg("settingsIntro") }),
  ),
  el("div", { className: "side" }, nav, total),
  el("main", {}, el("div", { className: "head" }, heading, outcome), rules),
);
// Drawn once the choices are in, so nothing moves while the page opens.
void loadSettings().then((now) => {
  show(now);
  root.append(page, question);
});
// Another settings tab, or another device through the browser's sync.
onSettingsChange(show);
