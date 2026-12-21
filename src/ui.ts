import type { Status } from "./rules/types.ts";
import { onTheme } from "./theme.ts";
import { themeCss, type Token } from "./tokens.ts";
import uiCss from "./ui.css";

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

// icon: the section's status, shown before its text; error: a red count badge.
export type TitleLook = { icon?: Status; error?: boolean };

// A section title with a count badge. No badge for a count of 0.
export function sectionTitle(
  text: string,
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

function svgEl(tag: string, attrs: Record<string, string>): SVGElement {
  const e = document.createElementNS("http://www.w3.org/2000/svg", tag);
  for (const [name, value] of Object.entries(attrs)) {
    e.setAttribute(name, value);
  }
  return e;
}

function icon16(style: string): SVGElement {
  return svgEl("svg", {
    viewBox: "0 0 16 16",
    width: "16",
    height: "16",
    style: `flex: none; vertical-align: -0.2em; ${style}`,
  });
}

const round =
  "stroke-width: 1.75; stroke-linecap: round; stroke-linejoin: round";
const octagon =
  "M5.1 1h5.8a1 1 0 0 1 .7.3l3.1 3.1a1 1 0 0 1 .3.7v5.8a1 1 0 0 1-.3.7l-3.1 3.1a1 1 0 0 1-.7.3H5.1a1 1 0 0 1-.7-.3l-3.1-3.1a1 1 0 0 1-.3-.7V5.1a1 1 0 0 1 .3-.7l3.1-3.1a1 1 0 0 1 .7-.3z";
const triangle =
  "M7.13 1.9a1 1 0 0 1 1.74 0l6.3 11.1a1 1 0 0 1-.87 1.5H1.7a1 1 0 0 1-.87-1.5z";

// Shape and glyph per status, so it reads without colour vision.
function partsOf(status: Status): SVGElement[] {
  const fill = (token: Token) => `fill: var(--pcsc-${token})`;
  const outline = (token: Token) =>
    `stroke: var(--pcsc-${token}); stroke-width: 1`;
  const stroke = (token: Token) =>
    `fill: none; stroke: var(--pcsc-${token}); ${round}`;
  const dot = (cx: string, cy: string, r: string, token: Token = "glyph") =>
    svgEl("circle", { cx, cy, r, style: fill(token) });
  const circle = (token: Token) =>
    svgEl("circle", { cx: "8", cy: "8", r: "7", style: fill(token) });
  switch (status) {
    case "error":
      return [
        svgEl("path", { d: octagon, style: fill("status-error") }),
        svgEl("path", { d: "M8 4.5v4.25", style: stroke("glyph") }),
        dot("8", "11.4", "1.05"),
      ];
    case "warning":
      // White on amber fails contrast, so this glyph is dark in both themes.
      return [
        svgEl("path", {
          d: triangle,
          style: `${fill("status-warning")}; ${outline("status-warning-edge")}`,
        }),
        svgEl("path", { d: "M8 5.75v3.75", style: stroke("glyph-on-warning") }),
        dot("8", "11.85", ".95", "glyph-on-warning"),
      ];
    case "info":
      return [
        circle("status-info"),
        dot("8", "4.75", "1.05"),
        svgEl("path", { d: "M8 7.25v4.25", style: stroke("glyph") }),
      ];
    case "pass":
      return [
        circle("status-passed"),
        svgEl("path", {
          d: "M4.75 8.25 7 10.5l4.25-4.75",
          style: stroke("glyph"),
        }),
      ];
  }
}

// Inline styles reading the --pcsc-* variables, because the icon also sits in PCO's own checker button, outside
// our shadow roots' CSS; that button inherits the variables from our host element.
// A label makes it an image for screen readers; without one it repeats the text next to it.
export function statusIcon(status: Status, label = ""): SVGElement {
  const svg = icon16("");
  svg.append(...partsOf(status));
  if (label) {
    svg.setAttribute("role", "img");
    svg.setAttribute("aria-label", label);
  } else {
    svg.setAttribute("aria-hidden", "true");
  }
  return svg;
}

// 1.5px round strokes in the text colour of their button. Always beside a label, so hidden from screen readers.
export function actionIcon(name: "refresh" | "externalLink"): SVGElement {
  const svg = icon16(
    "fill: none; stroke: currentColor; stroke-width: 1.5; stroke-linecap: round; stroke-linejoin: round",
  );
  svg.setAttribute("aria-hidden", "true");
  const path = (d: string, style = "") => svgEl("path", { d, style });
  svg.append(
    ...(name === "refresh"
      ? [
          path("M13.25 8A5.25 5.25 0 1 1 11.37 3.98"),
          path(
            "M12.9 5.27 11.89 1.81 9.31 4.87z",
            "fill: currentColor; stroke-width: 1",
          ),
        ]
      : [
          path("M12.5 9v3.5a1 1 0 0 1-1 1h-8a1 1 0 0 1-1-1v-8a1 1 0 0 1 1-1H7"),
          path("M10 2.5h3.5V6"),
          path("M13.5 2.5 8 8"),
        ]),
  );
  return svg;
}
