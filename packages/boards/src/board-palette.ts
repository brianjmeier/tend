
import type { BoardColor } from "./board-geometry"

export type BoardAppearance = "light" | "dark"

export const BOARD_PALETTE: Readonly<Record<BoardAppearance, Readonly<Record<BoardColor, string>>>> = {
  light: {
    ink: "#292430",
    accent: "#7a5c92",
    green: "#3d7653",
    amber: "#8f641e",
    brick: "#a64743",
    muted: "#6e6676",
  },
  dark: {
    ink: "#f0ebf2",
    accent: "#c6a9de",
    green: "#9fcaa5",
    amber: "#d9bf86",
    brick: "#eaa9a5",
    muted: "#a39aab",
  },
}

export const BOARD_ACCENT_WASH: Readonly<Record<BoardAppearance, string>> = {
  light: "rgb(122 92 146 / 9%)",
  dark: "rgb(198 169 222 / 14%)",
}

export const BOARD_PAPER: Readonly<Record<BoardAppearance, string>> = {
  light: "#fffefd",
  dark: "#26222b",
}

export const BOARD_WASH_OPACITY = 0.12

export const BOARD_SELECTION = "#0a87b8"
