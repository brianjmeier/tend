/**
 * docs/redesign/design/lib.py, verbatim: S2_LIGHT / S2_DARK, the three
 * faces, the radii and the type ramp the page-2 sheet prints. lib.py is
 * the source of truth — edit it first, then this file, then the gate
 * (tokens.test.ts) reads design-system.css against these strings.
 */

export const S2_LIGHT = {
  paper: "#f7f7f5",
  paper_deep: "#f0f0ee",
  surface: "#ffffff",
  card: "#ffffff",
  ink: "#1a1a1c",
  muted: "#6e6e75",
  faint: "#a3a3aa",
  line: "rgb(26 26 28 / 8%)",
  line_strong: "rgb(26 26 28 / 14%)",
  accent: "#5b63c9",
  accent_wash: "rgb(91 99 201 / 9%)",
  accent_text: "#4a52b8",
  green: "#3d8b52",
  amber: "#a06b0d",
  red: "#c2453a",
  red_wash: "rgb(194 69 58 / 8%)",
  hover: "rgb(26 26 28 / 4%)",
  selected: "rgb(26 26 28 / 6%)",
  shadow: "0 1px 2px rgb(26 26 28 / 5%)",
  pop: "0 12px 32px rgb(26 26 28 / 14%), 0 0 0 1px rgb(26 26 28 / 6%)",
} as const

export const S2_DARK: Readonly<Record<keyof typeof S2_LIGHT, string>> = {
  paper: "#151517",
  paper_deep: "#111113",
  surface: "#1c1c1f",
  card: "#202024",
  ink: "#ebebee",
  muted: "#8f8f98",
  faint: "#5c5c64",
  line: "rgb(255 255 255 / 7%)",
  line_strong: "rgb(255 255 255 / 12%)",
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

/** lib.py name → the custom property design-system.css declares. */
export const tokenNameOf: Readonly<Record<S2ColourName, string>> = {
  paper: "--color-paper",
  paper_deep: "--color-paper-deep",
  surface: "--color-surface",
  card: "--color-card",
  ink: "--color-ink",
  muted: "--color-muted",
  faint: "--color-faint",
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

/** lib.py SANS / MONO / HAND. */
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

/** Page 2 "Type": role → [px, weight]. */
export const S2_TYPE = {
  "pane-title": [14.5, 600],
  prose: [13.5, 400],
  "row-title": [13, 500],
  ui: [12.5, 500],
  meta: [11.5, 400],
  eyebrow: [11, 600],
  fact: [11, 400],
  hand: [15, 400],
} as const
