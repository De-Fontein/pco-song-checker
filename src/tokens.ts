// [light, dark]: a snapshot of Planning Center's own --t-* tokens (21 December 2026), so the extension looks
// like part of it. No live dependency on PCO's variables, which may change. Deviations from PCO say why.
export type Theme = "light" | "dark";

const themed = {
  surface: ["#ffffff", "#1f1f1f"],
  "surface-hover": ["#f2f2f2", "#2b2b2b"],
  ink: ["#3d3d3d", "#cccccc"],
  "ink-strong": ["#1f1f1f", "#f0f0f0"],
  // Not on surface-hover: 4.1:1 there in dark.
  "ink-muted": ["#6b6b6b", "#8a8a8a"],
  border: ["#e0e0e0", "#363636"],
  // Secondary button outline. Dark is lighter than PCO's, for 3:1 against surface.
  "border-strong": ["#949494", "#6b6b6b"],
  hairline: ["#f2f2f2", "#292929"],
  accent: ["#007acc", "#006bb3"],
  "accent-hover": ["#006bb3", "#007acc"],
  "on-accent": ["#ffffff", "#ffffff"],
  // Not on surface-hover: 4.0:1 there in light.
  "accent-text": ["#007acc", "#3e9cda"],
  "accent-tint": ["#e1f3fe", "#1a2932"],
  "accent-on-tint": ["#006bb3", "#3e9cda"],
  // Dark is PCO's link blue, not its #006bb3 ring, which is 2.9:1 on surface.
  focus: ["#007acc", "#3e9cda"],
  "status-error": ["#c04330", "#d86f5f"],
  // Light is lighter than PCO's #e6a714, so its "!" reads at 9.7:1; the edge gives the shape its contrast.
  "status-warning": ["#f5bf42", "#e6a714"],
  // The warning triangle's outline and the warning underline: PCO's amber is 2.1:1 on white, under 3:1.
  "status-warning-edge": ["#946800", "#e6a714"],
  // Grey, not PCO's blue: blue means "click me" here.
  "status-info": ["#6b6b6b", "#8a8a8a"],
  "status-passed": ["#4b8424", "#5ba42d"],
  glyph: ["#ffffff", "#1a1a1a"],
  "glyph-on-warning": ["#1f1f1f", "#1f1f1f"],
  "text-error": ["#b8402e", "#d86f5f"],
  "text-warning": ["#946800", "#edb32c"],
  "text-passed": ["#3e701f", "#5ba42d"],
  "tint-error": ["#f8e6e3", "#312321"],
  "tint-warning": ["#fdf5e2", "#332e24"],
  "tint-info": ["#ededed", "#2e2e2e"],
  "tint-passed": ["#e2f4d7", "#202d21"],
  // Ours: PCO has no popover shadow token.
  "shadow-popover": [
    "0 4px 16px rgba(0, 0, 0, 0.12)",
    "0 8px 24px rgba(0, 0, 0, 0.5)",
  ],
  // Ours too: what lies behind an open dialog.
  backdrop: ["rgba(0, 0, 0, 0.4)", "rgba(0, 0, 0, 0.6)"],
} as const satisfies Record<string, readonly [string, string]>;

const fixed = {
  "font-sans": "ui-sans-serif, system-ui, sans-serif",
  "font-mono":
    "ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace",
  "space-2xs": "2px",
  "space-xs": "4px",
  "space-sm": "8px",
  "space-md": "12px",
  "space-lg": "16px",
  "space-xl": "24px",
  "radius-sm": "2px",
  "radius-md": "4px",
  "radius-lg": "8px",
  "radius-full": "999px",
  "size-popover": "340px",
  "size-card": "300px",
  "size-icon": "16px",
  "size-button": "32px",
  "size-button-sm": "28px",
  "size-target": "24px",
};

type Token = keyof typeof themed;

const valuesOf = (theme: Theme) =>
  Object.fromEntries(
    Object.entries(themed).map(([name, [l, d]]) => [
      name,
      theme === "light" ? l : d,
    ]),
  ) as Record<Token, string>;

// For inline styles, where CSS variables don't reach: the emails, which Gmail and Outlook strip of stylesheets.
const light = valuesOf("light");

// The emails' own values where Planning Center's don't survive dark mode. Proton Mail for iOS ignores an email's dark
// colours and converts the light ones: pure greys all become one near-black, and other fills go down to 30% lightness.
// So greys have some blue in them, and red, amber and green have hues that stay clear when dark.
export const email = {
  ...light,
  hairline: "#dde3ed",
  "border-strong": "#8593ad",
  "tint-info": "#e6ebf3",
  tile: "#2b3f63",
  "status-error": "#bd2841",
  "status-warning": "#f0a13c",
  "status-passed": "#2e8b57",
  "text-error": "#a82339",
  "text-warning": "#8f5200",
  "text-passed": "#23704a",
  "tint-error": "#f8e3e7",
  "tint-warning": "#fdeedb",
  "tint-passed": "#dff3e7",
};

export const tokenNames = [...Object.keys(themed), ...Object.keys(fixed)];

const vars = (values: Record<string, string>) =>
  Object.entries(values)
    .map(([name, value]) => `--pcsc-${name}: ${value};`)
    .join(" ");

// Prefixed, because PCO's own variables reach into shadow roots too. The host carries data-pcsc-theme (theme.ts);
// light-DOM children of a host, such as the checker button in PCO's header, inherit the variables as well.
export const themeCss =
  `:host { ${vars(fixed)} ${vars(light)} color-scheme: light; }\n` +
  `:host([data-pcsc-theme="dark"]) { ${vars(valuesOf("dark"))} color-scheme: dark; }\n`;
