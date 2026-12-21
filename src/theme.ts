import type { Theme } from "./tokens.ts";

// PCO's Appearance setting (Light, Dark or System), with no toggle of our own. PCO resolves it in an inline
// <head> script on every page and its top bar keeps it live, System's OS changes included.
const osDark = matchMedia("(prefers-color-scheme: dark)");

function current(): Theme {
  const mode = document.documentElement.dataset.resolvedColorMode;
  if (mode === "light" || mode === "dark") {
    return mode;
  }
  return osDark.matches ? "dark" : "light";
}

const listeners: ((theme: Theme) => void)[] = [];
let last = current();

function changed() {
  const theme = current();
  if (theme === last) {
    return;
  }
  last = theme;
  for (const listener of listeners) {
    listener(theme);
  }
}

new MutationObserver(changed).observe(document.documentElement, {
  attributes: true,
  attributeFilter: ["data-resolved-color-mode"],
});
osDark.addEventListener("change", changed);

export function onTheme(listener: (theme: Theme) => void): void {
  listeners.push(listener);
  listener(last);
}

// The host's shadow root picks its colours from this attribute (tokens.ts themeCss).
export function followTheme(host: HTMLElement): void {
  onTheme((theme) => {
    host.dataset.pcscTheme = theme;
  });
}
