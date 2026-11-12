import type { Board, FloatingTendy, Moves, SourceCatalogue, Sources, Template } from "../src/index"
import { sourcesOf } from "./sources"

export const CATALOGUE: SourceCatalogue = {
  "garden.tendy": { shape: "tendy", params: ["garden"] },
  "garden.asks": { shape: "asks", params: ["garden"] },
  "garden.running": { shape: "running", params: ["garden"] },
  "garden.tendies": { shape: "tendies", params: ["garden"] },
  "tendy.drawing": { shape: "drawing", params: ["tendy", "drawing"] },
  "github.pulls": { shape: "list", params: ["repo", "which"] },
}

export const HOME_TEMPLATE: Template = {
  id: "home",
  regions: [
    { id: "tendy", title: null, area: { column: 1, row: 1, columns: 4, rows: 1 }, component: "tendy-header", source: { name: "garden.tendy", params: { garden: "home" } } },
    { id: "tendies", title: "Tendies", area: { column: 5, row: 1, columns: 8, rows: 2 }, component: "tendies", source: { name: "garden.tendies", params: { garden: "home" } } },
    { id: "asks", title: "Needs you", area: { column: 1, row: 2, columns: 4, rows: 1 }, component: "needs-you", source: { name: "garden.asks", params: { garden: "home" } } },
    { id: "running", title: "Always running", area: { column: 1, row: 3, columns: 8, rows: 1 }, component: "always-running", source: { name: "garden.running", params: { garden: "home" } } },
  ],
}

const builder = { label: "builder", palette: "station-2" } as const

export const MOVES: Moves = {
  role: "builder",
  roles: [
    { value: "builder", label: "builder" },
    { value: "planner", label: "planner" },
  ],
  parent: "billing",
  parents: [
    { value: "home", label: "Home" },
    { value: "billing", label: "Billing rewrite" },
  ],
}

const lead = { label: "lead", palette: "station-6" } as const

const HOME_MOVES: Moves = { role: "lead", roles: [{ value: "lead", label: "lead" }], parent: "home", parents: [{ value: "home", label: "Home" }] }

export const HOME_SOURCES: Sources = sourcesOf([
  [
    { name: "garden.tendy", params: { garden: "home" } },
    {
      shape: "tendy",
      view: {
        garden: "home",
        name: "Home",
        palette: "home",
        role: null,
        facts: ["2 gardens"],
        said: "Answer the pairing question.",
        layout: { kind: "locked" },
        canStart: false,
      },
    },
  ],
  [
    { name: "garden.tendies", params: { garden: "home" } },
    {
      shape: "tendies",
      view: {
        tendies: [
          { id: "billing", name: "Billing rewrite", role: lead, line: "2 of 6 shipped", age: "20m", state: "working", machine: null, moves: HOME_MOVES, started: [] },
          { id: "pairing", name: "Phone pairing", role: lead, line: "1 of 4 shipped", age: "50m", state: "needs", machine: null, moves: HOME_MOVES, started: [] },
        ],
      },
    },
  ],
  [
    { name: "garden.asks", params: { garden: "home" } },
    {
      shape: "asks",
      view: {
        asks: [
          {
            id: "ask-1",
            who: { id: "amber-lion", name: "amber-lion", role: { label: "builder", palette: "station-2" }, garden: "Phone pairing" },
            at: "09:12",
            question: "Fall back to a 6-digit code, or show an error?",
            options: [
              { key: "A", label: "6-digit code" },
              { key: "B", label: "Show an error" },
            ],
          },
        ],
      },
    },
  ],
  [
    { name: "garden.running", params: { garden: "home" } },
    { shape: "running", view: { items: [{ name: "Pantry", line: "disk 94%", tone: "warn" }] } },
  ],
])

export const BILLING_TEMPLATE: Template = {
  id: "billing",
  regions: [
    { id: "tendies", title: "Tendies", area: { column: 1, row: 1, columns: 7, rows: 2 }, component: "tendies", source: { name: "garden.tendies", params: { garden: "billing" } } },
  ],
}

export const BILLING_SOURCES: Sources = sourcesOf([
  [
    { name: "garden.tendies", params: { garden: "billing" } },
    {
      shape: "tendies",
      view: {
        tendies: [
          { id: "tidal-wren", name: "tidal-wren", role: builder, line: "Cap per endpoint, or per plan?", age: "41m", state: "needs", machine: null, moves: MOVES, started: [] },
          {
            id: "quiet-heron",
            name: "quiet-heron",
            role: builder,
            line: "Waiting on one Tendy it started.",
            age: "2h",
            state: "working",
            machine: null,
            moves: MOVES,
            started: [{ id: "calm-moth", name: "calm-moth", role: { label: "planner", palette: "station-1" }, line: "Listing the rounding cases.", age: "14m", state: "working", machine: null, moves: MOVES, started: [] }],
          },
        ],
      },
    },
  ],
])

const floating = (name: string): FloatingTendy => ({ name, palette: "home", bubble: "Three things need you.", talk: { kind: "tendy", tendy: "amber-lion" } })

export const HOME_TENDY = floating("Home")

export const boardOf = (template: Template, sources: Sources, name: string): Board => ({
  garden: template.id,
  name,
  template,
  proposals: [],
  sources,
  tendy: floating(name),
})

export const HOME_BOARD = boardOf(HOME_TEMPLATE, HOME_SOURCES, "Home")
