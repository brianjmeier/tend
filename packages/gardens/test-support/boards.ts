import { HOME_TEMPLATE, sourcesOf, type Board, type Sources, type Template } from "../src/index"

export const HOME_SOURCES: Sources = sourcesOf([
  [
    { name: "garden.tendy", params: { garden: "home" } },
    {
      shape: "tendy",
      view: {
        name: "Home",
        scarf: "home",
        role: null,
        facts: ["2 gardens"],
        said: { kind: "list", items: ["Answer the pairing question."] },
        state: null,
        canStart: false,
      },
    },
  ],
  [
    { name: "garden.gardens", params: { garden: "home" } },
    {
      shape: "gardens",
      view: {
        garden: "home",
        gardens: [
          { id: "billing", name: "Billing rewrite", state: { state: "settled", word: "on track" }, faces: ["garden", "builder"], line: "2 of 6 shipped" },
          { id: "pairing", name: "Phone pairing", state: { state: "needs", word: "1 needs you" }, faces: ["garden"], line: "1 of 4 shipped" },
        ],
        suggestion: null,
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
            who: { id: "amber-lion", name: "amber-lion", role: "builder", garden: "Phone pairing" },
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
    {
      id: "tendies",
      title: "Tendies",
      area: { columns: 7, rows: 2, order: 0 },
      component: "tendies",
      source: { name: "garden.tendies", params: { garden: "billing" } },
    },
  ],
}

export const BILLING_SOURCES: Sources = sourcesOf([
  [
    { name: "garden.tendies", params: { garden: "billing" } },
    {
      shape: "tendies",
      view: {
        from: "tend · live",
        tendies: [
          { id: "tidal-wren", name: "tidal-wren", role: "builder", line: "Cap per endpoint, or per plan?", age: "41m", state: "needs", started: [] },
          {
            id: "quiet-heron",
            name: "quiet-heron",
            role: "builder",
            line: "Waiting on one Tendy it started.",
            age: "2h",
            state: "working",
            started: [{ id: "calm-moth", name: "calm-moth", role: "planner", line: "Listing the rounding cases.", age: "14m", state: "working", started: [] }],
          },
        ],
      },
    },
  ],
])

export const boardOf = (template: Template, sources: Sources, name: string): Board => ({
  template,
  sources,
  tendy: { name, scarf: "home", bubble: "Three things need you.", chat: [{ from: "tendy", text: "Morning." }], tray: "closed" },
})

export const HOME_BOARD = boardOf(HOME_TEMPLATE, HOME_SOURCES, "Home")
