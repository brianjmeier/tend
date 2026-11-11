import type { Template } from "./template"

const own = (name: string) => ({ name, params: {} })

export const STARTER_BOARD_NAMES = ["home", "garden", "blank"] as const

export type StarterBoardName = (typeof STARTER_BOARD_NAMES)[number]

export const STARTER_BOARDS: Readonly<Record<StarterBoardName, Template>> = {
  home: {
    id: "home",
    regions: [
      { id: "tendy", title: null, area: { column: 1, row: 1, columns: 12, rows: 1 }, component: "tendy-header", source: own("garden.tendy") },
      { id: "asks", title: "Needs you", area: { column: 1, row: 2, columns: 4, rows: 1 }, component: "needs-you", source: own("garden.asks") },
      { id: "gardens", title: "Gardens", area: { column: 5, row: 2, columns: 8, rows: 1 }, component: "gardens", source: own("garden.gardens") },
      { id: "running", title: "Always running", area: { column: 1, row: 3, columns: 12, rows: 1 }, component: "always-running", source: own("garden.running") },
    ],
  },
  garden: {
    id: "garden",
    regions: [
      { id: "tendy", title: null, area: { column: 1, row: 1, columns: 12, rows: 1 }, component: "tendy-header", source: own("garden.tendy") },
      { id: "asks", title: "Needs you", area: { column: 1, row: 2, columns: 4, rows: 1 }, component: "needs-you", source: own("garden.asks") },
      { id: "tendies", title: "Tendies", area: { column: 5, row: 2, columns: 8, rows: 1 }, component: "tendies", source: own("garden.tendies") },
      { id: "gardens", title: "Gardens", area: { column: 1, row: 3, columns: 12, rows: 1 }, component: "gardens", source: own("garden.gardens") },
      { id: "conversation", title: null, area: { column: 1, row: 4, columns: 12, rows: 1 }, component: "conversation", source: own("garden.conversation") },
    ],
  },
  blank: { id: "blank", regions: [] },
}

export const isStarterBoardName = (name: unknown): name is StarterBoardName =>
  (STARTER_BOARD_NAMES as readonly unknown[]).includes(name)
