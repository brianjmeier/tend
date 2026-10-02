/**
 * The board's own colours (BD-40), per appearance. design-system.css
 * declares them as `--color-board-<name>`, the canvas paints from those,
 * a Mermaid diagram falls back to them, and the agent's image draws the
 * light ones, so the drawing a model reads wears the colours the person
 * sees.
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

/** A tint of the board accent, for a diagram's notes and tertiary fills. */
export const BOARD_ACCENT_WASH: Readonly<Record<BoardAppearance, string>> = {
  light: "rgb(91 99 201 / 9%)",
  dark: "rgb(163 169 242 / 14%)",
}

/** How strongly a washed box wears its colour behind its words, in both
 *  appearances; the canvas spells it as its `/12` fill classes. */
export const BOARD_WASH_OPACITY = 0.12

/** The selection's colour in the agent's image: the light one. */
export const BOARD_SELECTION = "#0a87b8"
