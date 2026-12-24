import type { Severity } from "./rules/severity.ts";
import type { Status } from "./rules/types.ts";
import { onTheme } from "./theme.ts";
import chevronDownSvg from "./icons/chevron-down.svg";
import errorSvg from "./icons/error.svg";
import externalLinkSvg from "./icons/external-link.svg";
import infoSvg from "./icons/info.svg";
import passSvg from "./icons/pass.svg";
import refreshSvg from "./icons/refresh.svg";
import warningSvg from "./icons/warning.svg";
import { themeCss } from "./tokens.ts";
import uiCss from "./ui.css";

export const msg = (name: string, subs?: string[]) =>
  chrome.i18n.getMessage(name, subs);

// Read now: an extension update cuts open tabs off, and then every chrome.* call throws. chrome.runtime.id is
// gone too, which is how to tell.
export const reloadText = msg("reloadPage");

const severityText: Record<Severity, string> = {
  error: "statusError",
  warning: "statusWarning",
  info: "statusInfo",
  none: "severityNone",
};
export const severityName = (severity: Severity) => msg(severityText[severity]);

// Every floating layer of the extension: the tokens, the shared components and the host's own rules, in a
// shadow root that follows PCO's light or dark theme. Light-DOM children of the host inherit the tokens too.
export function themedRoot(host: HTMLElement, css: string): ShadowRoot {
  const root = host.attachShadow({ mode: "open" });
  root.append(
    Object.assign(document.createElement("style"), {
      textContent: themeCss + uiCss + css,
    }),
  );
  onTheme((theme) => {
    host.dataset.pcscTheme = theme;
  });
  return root;
}

export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props: Partial<HTMLElementTagNameMap[K]> = {},
  ...children: (Node | string)[]
): HTMLElementTagNameMap[K] {
  const e = Object.assign(document.createElement(tag), props);
  e.append(...children);
  return e;
}

// What a check button says: how much must and should be fixed, or that all is good.
export function countsLabel(errors: number, warnings: number): string {
  const counts = [
    errors && msg("checkMust", [String(errors)]),
    warnings && msg("checkShould", [String(warnings)]),
  ]
    .filter(Boolean)
    .join(" · ");
  return counts ? msg("checkToFix", [counts]) : msg("checkAllGood");
}

// icon: the section's status, shown before its text; error: a red count badge.
export type TitleLook = { icon?: Status; error?: boolean };

// A section title with a count badge. No badge for a count of 0.
export function sectionTitle(
  text: string | Node,
  count: number,
  { icon, error = false }: TitleLook = {},
): HTMLHeadingElement {
  const h3 = document.createElement("h3");
  h3.className = "pcsc-section-title";
  h3.append(...(icon ? [statusIcon(icon)] : []), text);
  if (count) {
    h3.append(
      Object.assign(document.createElement("span"), {
        className: error ? "pcsc-count pcsc-count-error" : "pcsc-count",
        textContent: String(count),
      }),
    );
  }
  return h3;
}

// Inline styles reading the --pcsc-* variables, because the icon also sits in PCO's own checker button, outside
// our shadow roots' CSS; that button inherits the variables from our host element.
function icon(svg: string): SVGSVGElement {
  const parsed = new DOMParser().parseFromString(svg, "image/svg+xml");
  return document.importNode(parsed.querySelector("svg")!, true);
}

// Shape and glyph per status, so it reads without colour vision.
const statusSvg: Record<Status, string> = {
  error: errorSvg,
  warning: warningSvg,
  info: infoSvg,
  pass: passSvg,
};

// A label makes it an image for screen readers; without one it repeats the text next to it.
export function statusIcon(status: Status, label = ""): SVGSVGElement {
  const svg = icon(statusSvg[status]);
  if (label) {
    svg.removeAttribute("aria-hidden");
    svg.setAttribute("role", "img");
    svg.setAttribute("aria-label", label);
  }
  return svg;
}

// A pass icon sits next to text that says it all; the others tell screen readers what they mean.
export const statusLabel = (status: Status) =>
  statusIcon(status, status === "pass" ? "" : severityName(status));

// In the text colour of their button. Always beside a label, so hidden from screen readers.
const actionSvg = {
  refresh: refreshSvg,
  externalLink: externalLinkSvg,
  chevronDown: chevronDownSvg,
};
export function actionIcon(name: keyof typeof actionSvg): SVGSVGElement {
  return icon(actionSvg[name]);
}
