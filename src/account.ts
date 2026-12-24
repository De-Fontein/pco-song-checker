import { ask } from "./ask.ts";
import { el, msg, reloadText } from "./ui.ts";

// Settings and Sign out, at the end of the footer of both check menus.
export function accountButtons(actions: {
  settingsOpened: () => void;
  signOut: () => void;
}): HTMLSpanElement {
  const settings = el("button", {
    type: "button",
    className: "pcsc-btn pcsc-btn-text",
    textContent: msg("settings"),
    onclick: async () => {
      if (!chrome.runtime?.id) {
        settings.textContent = reloadText;
        return;
      }
      const res = await ask({ type: "openSettings" });
      const failed = res.kind === "failed";
      settings.textContent = msg(failed ? "settingsNotOpened" : "settings");
      settings.title = failed ? res.error : "";
      if (!failed) {
        actions.settingsOpened();
      }
    },
  });
  // Together, so in Dutch both go to the next line when the row is full.
  return el(
    "span",
    { className: "pcsc-account" },
    settings,
    el("button", {
      type: "button",
      className: "pcsc-btn pcsc-btn-quiet",
      textContent: msg("signOut"),
      onclick: actions.signOut,
    }),
  );
}
