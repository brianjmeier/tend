import { declaredIn } from "./decode"
import { lockedBoard, type GardenBoard } from "./garden-board"
import type { Region, SourceBinding, SourceCatalogue } from "./garden-template"

export const own = (name: string): SourceBinding => ({ name, params: {} })

export const CORE_SOURCES: SourceCatalogue = {
  "garden.tendy": { shape: "tendy", params: [] },
  "garden.tendies": { shape: "tendies", params: [] },
  "garden.asks": { shape: "asks", params: [] },
  "garden.running": { shape: "running", params: [] },
  "garden.drawing": { shape: "drawing", params: ["drawing"] },
  "garden.conversation": { shape: "conversation", params: [] },
  "garden.canvas": { shape: "canvas", params: [] },
  "garden.holds": { shape: "holds", params: [] },
}

export const coreSourceOf = (name: string): SourceCatalogue[string] | null => declaredIn(CORE_SOURCES, name)

const drawing = (name: string): SourceBinding => ({ name: "garden.drawing", params: { drawing: name } })

export type BoardComponentName = "home" | "garden" | "blank" | "agent" | "code-tendy" | "lead"

const HOME_REGIONS: readonly Region[] = [
  { id: "gardens", title: "Gardens", area: { column: 1, row: 1, columns: 3, rows: 1 }, component: "gardens", source: own("garden.tendies") },
  { id: "asks", title: "Needs you", area: { column: 4, row: 1, columns: 9, rows: 1 }, component: "needs-you", source: own("garden.asks") },
  { id: "settings", title: null, area: { column: 1, row: 6, columns: 12, rows: 1 }, component: "drawn", source: drawing("settings.card") },
]

export const BOARD_COMPONENTS: Readonly<Record<BoardComponentName, readonly Region[]>> = {
  home: HOME_REGIONS,
  garden: [
    { id: "canvas", title: null, area: { column: 1, row: 1, columns: 8, rows: 2 }, component: "canvas", source: own("garden.canvas") },
    { id: "asks", title: "Needs you", area: { column: 9, row: 1, columns: 4, rows: 1 }, component: "needs-you", source: own("garden.asks") },
    { id: "conversation", title: null, area: { column: 9, row: 2, columns: 4, rows: 1 }, component: "conversation", source: own("garden.conversation") },
  ],
  blank: [],
  agent: [
    { id: "header", title: null, area: { column: 1, row: 1, columns: 12, rows: 1 }, component: "tendy-header", source: own("garden.tendy") },
    { id: "asks", title: "Needs you", area: { column: 1, row: 2, columns: 6, rows: 1 }, component: "needs-you", source: own("garden.asks") },
    { id: "chat", title: null, area: { column: 7, row: 2, columns: 6, rows: 3 }, component: "conversation", source: own("garden.conversation") },
    { id: "card", title: null, area: { column: 1, row: 3, columns: 6, rows: 1 }, component: "drawn", source: drawing("card") },
    { id: "helpers", title: "Helpers", area: { column: 1, row: 4, columns: 6, rows: 1 }, component: "tendies-started", source: own("garden.tendies") },
  ],
  "code-tendy": [
    { id: "state", title: null, area: { column: 1, row: 1, columns: 12, rows: 1 }, component: "tendy-header", source: own("garden.tendy") },
    { id: "running", title: "Always running", area: { column: 1, row: 2, columns: 12, rows: 1 }, component: "always-running", source: own("garden.running") },
    { id: "decisions", title: "Decisions", area: { column: 1, row: 3, columns: 12, rows: 1 }, component: "drawn", source: drawing("decisions") },
  ],
  lead: [...HOME_REGIONS, { id: "canvas", title: null, area: { column: 1, row: 4, columns: 12, rows: 2 }, component: "canvas", source: own("garden.canvas") }],
}

export const shippedBoard = (name: BoardComponentName): GardenBoard => lockedBoard(structuredClone({ id: `board.${name}`, regions: [...BOARD_COMPONENTS[name]] }))
