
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

export const BOARD_ACCENT_WASH: Readonly<Record<BoardAppearance, string>> = {
  light: "rgb(91 99 201 / 9%)",
  dark: "rgb(163 169 242 / 14%)",
}

export const BOARD_PAPER: Readonly<Record<BoardAppearance, string>> = {
  light: "#ffffff",
  dark: "#202022",
}

export const BOARD_WASH_OPACITY = 0.12

export const BOARD_SELECTION = "#0a87b8"
