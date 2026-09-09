/**
 * docs/redesign/design/tokens.ts, verbatim: S2_LIGHT / S2_DARK, the three
 * faces, the radii and the type ramp the page-2 sheet prints. The design reference is
 * the source of truth — edit it first, then this file, then the gate
 * (tokens.test.ts) reads design-system.css against these strings.
 *
 * 2026-09-05 (design audit, TDA-30/31/32/38/39): dark gains structure —
 * the card lifts off the paper (#25252a), the edges read (line 10%, strong
 * 16%) and secondary text brightens (muted #a3a3ab, faint #9a9aa2 — faint
 * reads ≥ 6:1 on the surface, TDA-32's floor, and stays the quieter of the
 * two). Light merges muted and faint: the two greys were three levels apart
 * and read as one, and faint cannot go lighter without losing AA on
 * paper-deep; both names stay as the same value, so a copied component
 * wearing either keeps its rule. `turn`
 * is the human turn's ground — paper-deep in light, a visibly lifted grey
 * in dark, where paper-deep is darker than the paper and the turn vanished.
 */

export const S2_LIGHT = {
  paper: "#f7f7f5",
  paper_deep: "#f0f0ee",
  surface: "#ffffff",
  card: "#ffffff",
  ink: "#1a1a1c",
  muted: "#6a6a72",
  faint: "#6a6a72",
  turn: "#f0f0ee",
  line: "rgb(26 26 28 / 8%)",
  line_strong: "rgb(26 26 28 / 14%)",
  accent: "#5b63c9",
  accent_wash: "rgb(91 99 201 / 9%)",
  accent_text: "#4a52b8",
  green: "#387f4b",
  amber: "#a06b0d",
  red: "#b94237",
  red_wash: "rgb(185 66 55 / 8%)",
  hover: "rgb(26 26 28 / 4%)",
  selected: "rgb(26 26 28 / 6%)",
  shadow: "0 1px 2px rgb(26 26 28 / 5%)",
  pop: "0 12px 32px rgb(26 26 28 / 14%), 0 0 0 1px rgb(26 26 28 / 6%)",
} as const

export const S2_DARK: Readonly<Record<keyof typeof S2_LIGHT, string>> = {
  paper: "#151517",
  paper_deep: "#111113",
  surface: "#1c1c1f",
  card: "#25252a",
  ink: "#ebebee",
  muted: "#a3a3ab",
  faint: "#9a9aa2",
  turn: "#2b2b31",
  line: "rgb(255 255 255 / 10%)",
  line_strong: "rgb(255 255 255 / 16%)",
  accent: "#d9b477",
  accent_wash: "rgb(217 180 119 / 14%)",
  accent_text: "#e3c58a",
  green: "#7fca8f",
  amber: "#e0bb66",
  red: "#f08a7e",
  red_wash: "rgb(240 138 126 / 12%)",
  hover: "rgb(255 255 255 / 5%)",
  selected: "rgb(255 255 255 / 8%)",
  shadow: "none",
  pop: "0 12px 32px rgb(0 0 0 / 50%), 0 0 0 1px rgb(255 255 255 / 8%)",
}

export type S2ColourName = keyof typeof S2_LIGHT

/** design reference name → the custom property design-system.css declares. */
export const tokenNameOf: Readonly<Record<S2ColourName, string>> = {
  paper: "--color-paper",
  paper_deep: "--color-paper-deep",
  surface: "--color-surface",
  card: "--color-card",
  ink: "--color-ink",
  muted: "--color-muted",
  faint: "--color-faint",
  turn: "--color-turn",
  line: "--color-line",
  line_strong: "--color-line-strong",
  accent: "--color-accent",
  accent_wash: "--color-accent-wash",
  accent_text: "--color-accent-text",
  green: "--color-green",
  amber: "--color-amber",
  red: "--color-red",
  red_wash: "--color-red-wash",
  hover: "--color-hover",
  selected: "--color-selected",
  shadow: "--shadow-card",
  pop: "--shadow-pop",
}

/** design reference SANS / MONO / HAND. */
export const S2_FONTS = {
  "--font-sans":
    "'Geist', -apple-system, 'SF Pro Text', 'Segoe UI', system-ui, sans-serif",
  "--font-mono": "ui-monospace, 'SF Mono', Menlo, Consolas, monospace",
  "--font-hand": "'Caveat', 'Bradley Hand', 'Chalkboard SE', cursive",
} as const

/** Page 2 "Radii", px. */
export const S2_RADII = {
  chip: 4,
  row: 5,
  press: 6,
  tab: 7,
  card: 8,
  menu: 8,
  pane: 10,
  palette: 12,
} as const

/** Page 2 "Type": role → [px, weight]. `touch` is the phone's row voice
 *  and the document's inherited default (15px), named so no screen carries
 *  a bare number for it. */
export const S2_TYPE = {
  "pane-title": [14.5, 600],
  prose: [13.5, 400],
  "row-title": [13, 500],
  ui: [12.5, 500],
  meta: [11.5, 400],
  eyebrow: [11, 600],
  fact: [11, 400],
  hand: [15, 400],
  touch: [15, 400],
} as const

/**
 * The legacy names the 2026-09-05 audit retired (TDA-32/38), by semantic
 * role — a copied component (`.tend-ui/`) still wearing one of these ports
 * onto the role on the right. The stylesheet no longer declares them.
 */
export const RETIRED_TOKENS: Readonly<Record<string, string>> = {
  "--text-stamp": "--text-fact",
  "--text-note": "--text-meta",
  "--text-card": "--text-row-title",
  "--text-label": "--text-ui",
  "--text-region": "--text-pane-title",
  "--text-compact": "--text-pane-title",
  "--text-body": "--text-touch",
  "--text-hand-body": "--text-hand",
  "--text-window-title": "--text-pane-title",
  "--text-headline": "--text-pane-title",
  "--text-panel-title": "--text-pane-title",
  "--color-surface-strong": "--color-surface",
  "--color-accent-hover": "--color-accent-text",
  "--color-accent-line": "--color-accent",
  "--color-accent-soft": "--color-accent-wash",
  "--color-danger": "--color-red",
  "--color-danger-line": "--color-red",
  "--color-shadow": "--shadow-pop",
  "--color-button-shadow": "--shadow-card",
  "--color-app-bar-bg": "--color-paper",
  "--color-region-bg": "--color-surface",
  "--color-card-bg": "--color-card",
  "--color-error-bg": "--color-red-wash",
  "--color-error-text": "--color-red",
  "--color-positive-text": "--color-green",
  "--color-warning-text": "--color-amber",
  "--color-critical-text": "--color-red",
  "--color-presentation-text": "--color-muted",
  "--color-positive-dot": "--color-green",
  "--color-warning-dot": "--color-amber",
  "--color-terminal-state-bg": "--color-surface",
  "--color-dialog-overlay": "--color-scrim",
  "--color-hairline": "--color-line-strong",
  "--color-drop-outline": "--color-accent",
  "--color-drop-bg": "--color-accent-wash",
  "--color-drop-eligible-outline": "--color-accent",
  "--color-grain-dot": "--color-paper",
  "--color-chip-bg": "--color-hover",
  "--color-region-border": "--color-line",
  "--color-card-border": "--color-line",
  "--color-board-paper": "--color-surface",
  "--color-board-grid": "--color-line-strong",
  "--radius-region": "--radius-pane",
  "--radius-panel": "--radius-pane",
  "--radius-window": "--radius-pane",
  "--radius-drawer": "--radius-pane",
  "--radius-dialog": "--radius-palette",
  "--radius-control": "--radius-tab",
  "--radius-field": "--radius-press",
  "--radius-bar": "--radius-chip",
  "--shadow-control": "--shadow-card",
  "--shadow-raise": "--shadow-pop",
  "--shadow-popover": "--shadow-pop",
  "--shadow-menu": "--shadow-pop",
  "--shadow-float": "--shadow-pop",
  "--shadow-window": "--shadow-pop",
  "--shadow-dialog": "--shadow-pop",
  "--shadow-lift": "--shadow-pop",
  "--animate-clock-minute": "--animate-leaf-gust",
  "--animate-clock-hour": "--animate-leaf-gust",
  "--animate-leaf-sway": "--animate-leaf-gust",
}
