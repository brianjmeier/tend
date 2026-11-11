import {
  addRegion,
  HOME_TEMPLATE,
  moveRegion,
  sourcesOf,
  type Board,
  type GridArea,
  type OpenTab,
  type Parsed,
  type Tab,
  type Template,
  type TendyRowView,
} from "tend/gardens"

const taken = (outcome: Parsed): Template => {
  if (outcome.kind === "refused") throw new Error(outcome.reasons.join("\n"))
  return outcome.template
}

const HOME_SOURCES = sourcesOf([
  [
    { name: "garden.tendy", params: { garden: "home" } },
    {
      shape: "tendy",
      view: {
        name: "Home",
        scarf: "home",
        role: null,
        facts: ["5 gardens", "14 Tendies working"],
        said: {
          kind: "list",
          items: [
            'Ship "Retry webhook deliveries". It is on fix round 3.',
            "Answer the pairing fallback question, asked 09:12.",
            "Docs site met its end overnight. Confirm it.",
          ],
        },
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
          { id: "billing", name: "Billing rewrite", state: { state: "settled", word: "on track" }, faces: ["garden", "builder", "builder", "reviewer", "fixer"], line: "2 of 6 shipped · 3 pull requests open" },
          { id: "pairing", name: "Phone pairing", state: { state: "needs", word: "2 need you" }, faces: ["garden", "builder", "planner"], line: "1 of 4 shipped · 1 pull request open" },
          { id: "reviews", name: "Reviews", state: { state: "settled", word: "2 in review" }, faces: ["garden", "reviewer", "reviewer"], line: "#3977 in review · #3961 waits on its author" },
          { id: "upkeep", name: "Upkeep", state: { state: "broken", word: "1 stalled" }, faces: ["garden", "keeper", "builder"], line: '"Fallback switch-back" silent for 18 min' },
          { id: "scratch", name: "Scratch", state: { state: "resting", word: "resting" }, faces: ["garden", "builder"], line: "One throwaway Tendy, idle since Monday" },
        ],
        suggestion: 'Tendy suggests "Docs search": 3 tickets drafted from your notes.',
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
            id: "pairing-fallback",
            who: { id: "amber-lion", name: "amber-lion", role: "builder", garden: "Phone pairing" },
            at: "09:12",
            question: "The scan fails on guest wifi. Fall back to a 6-digit code, or show an error?",
            options: [
              { key: "A", label: "6-digit code" },
              { key: "B", label: "Show an error" },
            ],
          },
          {
            id: "retry-cap",
            who: { id: "tidal-wren", name: "tidal-wren", role: "builder", garden: "Billing rewrite" },
            at: "10:31",
            question: "Make the cap a setting per endpoint, or per plan?",
            options: [],
          },
        ],
      },
    },
  ],
  [
    { name: "garden.running", params: { garden: "home" } },
    {
      shape: "running",
      view: {
        items: [
          { name: "Pantry", line: "disk 94%, new leases paused", tone: "warn" },
          { name: "Tunnels", line: "2 open, both held by Tendies", tone: "plain" },
          { name: "GitHub", line: "3,160 of 5,000 calls left this hour", tone: "plain" },
          { name: "Safety gate", line: "41 calls judged today, 2 refused", tone: "plain" },
        ],
      },
    },
  ],
])

const header = (garden: string, columns: number) => ({
  id: "tendy",
  title: null,
  area: { columns, rows: 1, order: 0 },
  component: "tendy-header" as const,
  source: { name: "garden.tendy" as const, params: { garden } },
})

const BILLING_TEMPLATE: Template = {
  id: "billing",
  regions: [
    header("billing", 12),
    { id: "tendies", title: "Tendies", area: { columns: 7, rows: 2, order: 1 }, component: "tendies", source: { name: "garden.tendies", params: { garden: "billing" } } },
    { id: "pulls", title: "Pull requests", area: { columns: 5, rows: 1, order: 2 }, component: "bound-list", source: { name: "github.pulls", params: { repo: "acme/billing", which: "open" } } },
    { id: "gardens", title: "Gardens", area: { columns: 5, rows: 1, order: 3 }, component: "gardens", source: { name: "garden.gardens", params: { garden: "billing" } } },
  ],
}

const row = (id: string, role: TendyRowView["role"], state: TendyRowView["state"], age: string, line: string, started: readonly TendyRowView[]): TendyRowView => ({
  id,
  name: id,
  role,
  line,
  age,
  state,
  started,
})

const BILLING_SOURCES = sourcesOf([
  [
    { name: "garden.tendy", params: { garden: "billing" } },
    {
      shape: "tendy",
      view: {
        name: "Billing rewrite",
        scarf: "garden",
        role: null,
        facts: ["acme/billing", "5 Tendies", "in Home"],
        said: { kind: "line", text: "Two things need you: tidal-wren's cap question, and a reviewer's question on #421." },
        state: { state: "resting", word: "layout locked" },
        canStart: true,
      },
    },
  ],
  [
    { name: "garden.tendies", params: { garden: "billing" } },
    {
      shape: "tendies",
      view: {
        from: "tend · live",
        tendies: [
          row("tidal-wren", "builder", "needs", "41m", "Retry webhook deliveries. Cap per endpoint, or per plan?", []),
          row("pale-lynx", "fixer", "needs", "2d", "#421. A reviewer asked whether refunds prorate.", []),
          row("quiet-heron", "builder", "working", "2h", "Tax rounding follow-up. Waiting on one Tendy it started.", [
            row("calm-moth", "planner", "working", "14m", "Listing the rounding cases by currency.", []),
          ]),
          row("dusk-otter", "reviewer", "working", "6h", "#418. Reading the second commit.", []),
        ],
      },
    },
  ],
  [
    { name: "github.pulls", params: { repo: "acme/billing", which: "open" } },
    {
      shape: "list",
      view: {
        from: "github · read 1m ago",
        items: [
          { id: "#418", title: "Retry webhook deliveries", end: "20h", word: "in review, round 3", tone: "plain" },
          { id: "#421", title: "Proration on plan change", end: "2d", word: "asked you", tone: "warn" },
          { id: "#402", title: "Invoice PDF layout", end: "4h", word: "ready to merge", tone: "ok" },
        ],
      },
    },
  ],
  [
    { name: "garden.gardens", params: { garden: "billing" } },
    {
      shape: "gardens",
      view: {
        garden: "billing",
        gardens: [{ id: "invoice-migration", name: "Invoice migration", state: { state: "settled", word: "on track" }, faces: ["garden", "builder"], line: "A garden planted inside this one" }],
        suggestion: null,
      },
    },
  ],
])

const TIDAL_WREN_TEMPLATE: Template = {
  id: "tidal-wren",
  regions: [
    { id: "tendy", title: null, area: { columns: 12, rows: 1, order: 0 }, component: "tendy-header", source: { name: "tendy.self", params: { tendy: "tidal-wren" } } },
    { id: "asks", title: "Asks you", area: { columns: 5, rows: 1, order: 1 }, component: "needs-you", source: { name: "tendy.asks", params: { tendy: "tidal-wren" } } },
    { id: "ladder", title: "Retry ladder, as built", area: { columns: 7, rows: 1, order: 2 }, component: "drawn", source: { name: "tendy.drawing", params: { tendy: "tidal-wren", drawing: "retry-ladder" } } },
    { id: "findings", title: "Findings from review round 2", area: { columns: 5, rows: 2, order: 3 }, component: "drawn", source: { name: "tendy.drawing", params: { tendy: "tidal-wren", drawing: "findings" } } },
    { id: "started", title: "Tendies it started", area: { columns: 7, rows: 1, order: 4 }, component: "tendies-started", source: { name: "tendy.started", params: { tendy: "tidal-wren" } } },
  ],
}

const TIDAL_WREN_SOURCES = sourcesOf([
  [
    { name: "tendy.self", params: { tendy: "tidal-wren" } },
    {
      shape: "tendy",
      view: {
        name: "tidal-wren",
        scarf: "builder",
        role: "builder",
        facts: ["Retry webhook deliveries", "in Billing rewrite"],
        said: { kind: "line", text: "Fixing review round 3. One question waits on you." },
        state: { state: "working", word: "working" },
        canStart: false,
      },
    },
  ],
  [
    { name: "tendy.asks", params: { tendy: "tidal-wren" } },
    {
      shape: "asks",
      view: {
        asks: [
          {
            id: "retry-cap",
            who: null,
            at: "10:31",
            question: "Make the cap a setting per endpoint, or per plan?",
            options: [
              { key: "A", label: "Per endpoint" },
              { key: "B", label: "Per plan" },
            ],
          },
        ],
      },
    },
  ],
  [
    { name: "tendy.drawing", params: { tendy: "tidal-wren", drawing: "retry-ladder" } },
    {
      shape: "drawing",
      view: {
        by: "tidal-wren",
        drawing: {
          kind: "flow",
          steps: [
            { lines: ["try 1", "1 s"], tone: "plain" },
            { lines: ["try 2", "4 s"], tone: "plain" },
            { lines: ["… try 8", "2 min"], tone: "plain" },
            { lines: ["dead letter"], tone: "warn" },
          ],
        },
      },
    },
  ],
  [
    { name: "tendy.drawing", params: { tendy: "tidal-wren", drawing: "findings" } },
    {
      shape: "drawing",
      view: {
        by: "tidal-wren",
        drawing: {
          kind: "checklist",
          items: [
            { done: true, text: "Backoff resets after a success" },
            { done: true, text: "Cap at 8 tries" },
            { done: false, text: "Replace the last sleep with the injected clock" },
          ],
        },
      },
    },
  ],
  [
    { name: "tendy.started", params: { tendy: "tidal-wren" } },
    { shape: "tendies", view: { from: "tend · live", tendies: [row("calm-heron", "planner", "working", "9m", "Listing every caller of the old sleep.", [])] } },
  ],
])

const resized = (template: Template, sizes: readonly (readonly [string, GridArea])[]): Template =>
  sizes.reduce((current, [id, area]) => taken(moveRegion(current, id, area)), template)

export const HOME_WITH_SIDEBAR: Template = resized(
  taken(
    addRegion(HOME_TEMPLATE, {
      id: "sidebar",
      title: "Gardens",
      area: { columns: 3, rows: 3, order: -1 },
      component: "gardens",
      source: { name: "garden.gardens", params: { garden: "home" } },
    }),
  ),
  [
    ["tendy", { columns: 4, rows: 1, order: 0 }],
    ["gardens", { columns: 5, rows: 2, order: 1 }],
    ["asks", { columns: 4, rows: 1, order: 2 }],
    ["running", { columns: 9, rows: 1, order: 3 }],
  ],
)

export type HomeLayout = "home" | "home-with-sidebar"

const HOME_LAYOUTS: Readonly<Record<HomeLayout, Template>> = { home: HOME_TEMPLATE, "home-with-sidebar": HOME_WITH_SIDEBAR }

export const gardenBoards = (layout: HomeLayout) => (tab: Tab): Board | null => {
  if (tab.kind === "home") {
    return { template: HOME_LAYOUTS[layout], sources: HOME_SOURCES, tendy: { name: "Home", scarf: "home", bubble: "Three things need you.", chat: [], tray: "closed" } }
  }
  if (tab.kind === "garden" && tab.id === "billing") {
    return { template: BILLING_TEMPLATE, sources: BILLING_SOURCES, tendy: { name: "Billing rewrite", scarf: "garden", bubble: null, chat: [], tray: "closed" } }
  }
  if (tab.kind === "tendy" && tab.id === "tidal-wren") {
    return {
      template: TIDAL_WREN_TEMPLATE,
      sources: TIDAL_WREN_SOURCES,
      tendy: {
        name: "tidal-wren",
        scarf: "builder",
        bubble: null,
        chat: [
          { from: "person", text: "Make the cap a setting per endpoint." },
          { from: "tendy", text: "Done. The default stays 8." },
          { from: "tendy", text: "Replacing the last sleep with the injected clock." },
        ],
        tray: "open",
      },
    }
  }
  return null
}

const BILLING_TAB: OpenTab = { kind: "garden", id: "billing", name: "Billing rewrite" }
const TIDAL_WREN_TAB: OpenTab = { kind: "tendy", id: "tidal-wren", name: "tidal-wren" }

export type GardenScreen = "home" | "garden" | "tendy"

export const SCREENS: Readonly<Record<GardenScreen, { readonly opening: readonly OpenTab[]; readonly active: Tab }>> = {
  home: { opening: [], active: { kind: "home" } },
  garden: { opening: [BILLING_TAB], active: BILLING_TAB },
  tendy: { opening: [BILLING_TAB, TIDAL_WREN_TAB], active: TIDAL_WREN_TAB },
}
