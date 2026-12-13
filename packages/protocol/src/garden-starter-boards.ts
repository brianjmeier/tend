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

export type BoardComponentName = "home" | "garden" | "blank" | "agent" | "code-tendy" | "lead" | "snoozed"

const HOME_REGIONS: readonly Region[] = [
  { id: "gardens", title: "Gardens", component: "gardens", source: own("garden.tendies") },
  { id: "asks", title: "Needs you", component: "needs-you", source: own("garden.asks") },
]

export const CANVAS_REGION: Region = { id: "canvas", title: null, component: "canvas", source: own("garden.canvas") }

export const BOARD_COMPONENTS: Readonly<Record<BoardComponentName, readonly Region[]>> = {
  home: HOME_REGIONS,
  garden: [
    CANVAS_REGION,
    { id: "asks", title: "Needs you", component: "needs-you", source: own("garden.asks") },
    { id: "conversation", title: null, component: "conversation", source: own("garden.conversation") },
  ],
  blank: [],
  agent: [
    { id: "header", title: null, component: "tendy-header", source: own("garden.tendy") },
    { id: "asks", title: "Needs you", component: "needs-you", source: own("garden.asks") },
    { id: "chat", title: null, component: "conversation", source: own("garden.conversation") },
    { id: "card", title: null, component: "drawn", source: drawing("card") },
    { id: "helpers", title: "Helpers", component: "tendies-started", source: own("garden.tendies") },
  ],
  "code-tendy": [
    { id: "state", title: null, component: "tendy-header", source: own("garden.tendy") },
    { id: "running", title: "Always running", component: "always-running", source: own("garden.running") },
    { id: "decisions", title: "Decisions", component: "drawn", source: drawing("decisions") },
  ],
  lead: [...HOME_REGIONS, CANVAS_REGION],
  snoozed: [
    { id: "asks", title: "Needs you", component: "needs-you", source: own("garden.asks") },
    { id: "gardens", title: "Snoozed here", component: "tendies-started", source: own("garden.tendies") },
    { id: "conversation", title: null, component: "conversation", source: own("garden.conversation") },
  ],
}

export const shippedBoard = (name: BoardComponentName): GardenBoard => lockedBoard(structuredClone({ id: `board.${name}`, regions: [...BOARD_COMPONENTS[name]] }))
