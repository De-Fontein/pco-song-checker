import { email as colors } from "../tokens.ts";
import { t } from "./text.ts";

// The look every email shares.

export type Mail = { subject: string; html: string; text: string };

// Everything from PCO goes through this: titles and names are typed by church volunteers.
export const esc = (s: string) =>
  s
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");

// Inline styles and tables only: Gmail and Outlook drop most of the rest, CSS variables included. Colours are
// the email set in tokens.ts, named here for their role. Not the extension's ui-sans-serif font: email
// clients only know named fonts.
export const C = {
  // A grey ground, because Planning Center's white canvas would hide the white cards.
  ground: colors["surface-hover"],
  card: colors.surface,
  tile: colors.tile,
  ink: colors["ink-strong"],
  body: colors.ink,
  muted: colors["ink-muted"],
  line: colors.hairline,
  quiet: colors["tint-info"],
  accent: colors.accent,
  link: colors["accent-text"],
  outline: colors["border-strong"],
  // White text on every solid fill: the accent, the must red and the dark date tile.
  onSolid: colors["on-accent"],
  must: colors["status-error"],
  mustText: colors["text-error"],
  mustTint: colors["tint-error"],
  should: colors["status-warning"],
  shouldText: colors["text-warning"],
  shouldTint: colors["tint-warning"],
  ready: colors["status-passed"],
  readyText: colors["text-passed"],
  readyTint: colors["tint-passed"],
};
const FONT = "-apple-system,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";

export const card = (inner: string, padding = "18px") =>
  `<tr><td style="padding:0 0 16px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${C.card};border:1px solid ${C.line};border-radius:16px"><tr><td style="padding:${padding}">${inner}</td></tr></table></td></tr>`;

export const page = (preheader: string, rows: string) =>
  `<!doctype html><html lang="${esc(t("mailLanguage"))}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><meta name="color-scheme" content="light"></head>` +
  `<body style="margin:0;background:${C.ground};font-family:${FONT};color:${C.ink}">` +
  `<span style="display:none;max-height:0;overflow:hidden">${esc(preheader)}</span>` +
  `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${C.ground}"><tr><td align="center" style="padding:24px 12px 32px">` +
  `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:480px">` +
  `<tr><td style="padding:0 4px 16px;font-size:15px;font-weight:700">${esc(t("mailBrand"))}</td></tr>` +
  rows +
  `</table></td></tr></table></body></html>`;

export const button = (href: string, text: string, primary = false) =>
  `<a href="${esc(href)}" style="display:block;text-align:center;padding:12px;border-radius:10px;font-size:15px;font-weight:600;text-decoration:none;` +
  (primary
    ? `background:${C.accent};color:${C.onSolid}`
    : `border:1.5px solid ${C.outline};color:${C.link}`) +
  `">${esc(text)} &rsaquo;</a>`;

export const footnote = (text: string) =>
  `<tr><td style="padding:4px 6px 0;font-size:12px;line-height:1.5;color:${C.muted}">${text}</td></tr>`;

export const heading = (text: string) =>
  `<div style="font-size:17px;font-weight:700">${esc(text)}</div>`;
export const lead = (text: string) =>
  `<div style="font-size:14px;line-height:1.4">${esc(text)}</div>`;
