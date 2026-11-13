import { lockedBoard, type GardenBoard } from "./garden-board"
import type { SourceBinding, SourceCatalogue, Template } from "./garden-template"

export const own = (name: string): SourceBinding => ({ name, params: {} })

export const CORE_SOURCES: SourceCatalogue = {
  "garden.tendy": { shape: "tendy", params: [] },
  "garden.tendies": { shape: "tendies", params: [] },
  "garden.asks": { shape: "asks", params: [] },
  "garden.running": { shape: "running", params: [] },
  "garden.drawing": { shape: "drawing", params: ["drawing"] },
  "garden.conversation": { shape: "conversation", params: [] },
  "garden.canvas": { shape: "canvas", params: [] },
}

export const STARTER_BOARD_NAMES = ["home", "garden", "blank"] as const

export type StarterBoardName = (typeof STARTER_BOARD_NAMES)[number]

export const STARTER_BOARDS: Readonly<Record<StarterBoardName, Template>> = {
  home: {
    id: "home",
    regions: [
      { id: "gardens", title: "Gardens", area: { column: 1, row: 1, columns: 2, rows: 2 }, component: "gardens", source: own("garden.tendies") },
      { id: "running", title: "Always running", area: { column: 3, row: 1, columns: 10, rows: 1 }, component: "always-running", source: own("garden.running") },
      { id: "asks", title: "Needs you", area: { column: 3, row: 2, columns: 5, rows: 1 }, component: "needs-you", source: own("garden.asks") },
      { id: "tendies", title: "Tendies", area: { column: 8, row: 2, columns: 5, rows: 1 }, component: "tendies", source: own("garden.tendies") },
    ],
  },
  garden: {
    id: "garden",
    regions: [
      { id: "canvas", title: null, area: { column: 1, row: 1, columns: 8, rows: 2 }, component: "canvas", source: own("garden.canvas") },
      { id: "asks", title: "Needs you", area: { column: 9, row: 1, columns: 4, rows: 1 }, component: "needs-you", source: own("garden.asks") },
      { id: "conversation", title: null, area: { column: 9, row: 2, columns: 4, rows: 1 }, component: "conversation", source: own("garden.conversation") },
    ],
  },
  blank: { id: "blank", regions: [] },
}

export const starterBoard = (name: StarterBoardName): GardenBoard => lockedBoard(structuredClone(STARTER_BOARDS[name]))

export const isStarterBoardName = (name: unknown): name is StarterBoardName =>
  (STARTER_BOARD_NAMES as readonly unknown[]).includes(name)
