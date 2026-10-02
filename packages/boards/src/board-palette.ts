/**
 * The board's own colours (BD-40), per appearance. design-system.css
 * declares them as `--color-board-<name>`, the canvas paints from those,
 * and the agent's image draws the light ones, so the drawing a model reads
 * wears the colours the person sees. Every pair stays apart in both
 * appearances, and the selection and the agent's presence each wear a
 * colour no shape can.
 */

import type { BoardColor } from "./board-geometry"

export type BoardAppearance = "light" | "dark"

export const BOARD_PALETTE: Readonly<Record<BoardAppearance, Readonly<Record<BoardColor, string>>>> = {
  light: {
    ink: "#1a1a1c",
    accent: "#5b63c9",
    green: "#387f4b",
    amber: "#a06b0d",
    brick: "#a2543f",
    muted: "#6a6a72",
  },
  dark: {
    ink: "#f2f2f4",
    accent: "#a3a9f2",
    green: "#7fca8f",
    amber: "#e0bb66",
    brick: "#d99a7c",
    muted: "#909099",
  },
}

/** The selection's halo, handles and marquee. */
export const BOARD_SELECTION: Readonly<Record<BoardAppearance, string>> = {
  light: "#0a87b8",
  dark: "#3fc4e6",
}

/** The agent's selection: its dashed ring, told from the person's and from every board colour. */
export const BOARD_PRESENCE: Readonly<Record<BoardAppearance, string>> = {
  light: "#b0388e",
  dark: "#e57fc8",
}
