import {
  addRegion,
  moveRegion,
  parseTemplate,
  sourcesOf,
  type Board,
  type GridArea,
  type OpenTab,
  type Parsed,
  type Scarf,
  type SourceCatalogue,
  type Tab,
  type Template,
  type TendyRowView,
} from "tend/gardens"

const CATALOGUE: SourceCatalogue = {
  "garden.tendy": { shape: "tendy", params: ["garden"] },
  "tendy.self": { shape: "tendy", params: ["tendy"] },
  "garden.gardens": { shape: "gardens", params: ["garden"] },
  "garden.asks": { shape: "asks", params: ["garden"] },
  "tendy.asks": { shape: "asks", params: ["tendy"] },
  "garden.tendies": { shape: "tendies", params: ["garden"] },
  "tendy.started": { shape: "tendies", params: ["tendy"] },
  "garden.running": { shape: "running", params: ["garden"] },
  "github.pulls": { shape: "list", params: ["repo", "which"] },
  "tendy.drawing": { shape: "drawing", params: ["tendy", "drawing"] },
}

const BUILDER: Scarf = { label: "builder", palette: "station-2" }
const FIXER: Scarf = { label: "fixer", palette: "station-3" }
const REVIEWER: Scarf = { label: "reviewer", palette: "station-4" }
const PLANNER: Scarf = { label: "planner", palette: "station-1" }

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
        palette: "home",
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
          { id: "billing", name: "Billing rewrite", state: { state: "settled", word: "on track" }, faces: ["station-6", "station-2", "station-2", "station-4", "station-3"], line: "2 of 6 shipped · 3 pull requests open" },
          { id: "pairing", name: "Phone pairing", state: { state: "needs", word: "2 need you" }, faces: ["station-6", "station-2", "station-1"], line: "1 of 4 shipped · 1 pull request open" },
          { id: "reviews", name: "Reviews", state: { state: "settled", word: "2 in review" }, faces: ["station-6", "station-4", "station-4"], line: "#3977 in review · #3961 waits on its author" },
          { id: "upkeep", name: "Upkeep", state: { state: "broken", word: "1 stalled" }, faces: ["station-6", "station-5", "station-2"], line: '"Fallback switch-back" silent for 18 min' },
          { id: "scratch", name: "Scratch", state: { state: "resting", word: "resting" }, faces: ["station-6", "station-2"], line: "One throwaway Tendy, idle since Monday" },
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
            who: { id: "amber-lion", name: "amber-lion", role: BUILDER, garden: "Phone pairing" },
            at: "09:12",
            question: "The scan fails on guest wifi. Fall back to a 6-digit code, or show an error?",
            options: [
              { key: "A", label: "6-digit code" },
              { key: "B", label: "Show an error" },
            ],
          },
          {
            id: "retry-cap",
            who: { id: "tidal-wren", name: "tidal-wren", role: BUILDER, garden: "Billing rewrite" },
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

const checked = (template: Template): Template => taken(parseTemplate(template, CATALOGUE))

const HOME_TEMPLATE = checked({
  id: "home",
  regions: [
    { id: "tendy", title: null, area: { column: 1, row: 1, columns: 4, rows: 1 }, component: "tendy-header", source: { name: "garden.tendy", params: { garden: "home" } } },
    { id: "gardens", title: "Gardens", area: { column: 5, row: 1, columns: 8, rows: 2 }, component: "gardens", source: { name: "garden.gardens", params: { garden: "home" } } },
    { id: "asks", title: "Needs you", area: { column: 1, row: 2, columns: 4, rows: 1 }, component: "needs-you", source: { name: "garden.asks", params: { garden: "home" } } },
    { id: "running", title: "Always running", area: { column: 1, row: 3, columns: 8, rows: 1 }, component: "always-running", source: { name: "garden.running", params: { garden: "home" } } },
  ],
})

const BILLING_TEMPLATE = checked({
  id: "billing",
  regions: [
    { id: "tendy", title: null, area: { column: 1, row: 1, columns: 12, rows: 1 }, component: "tendy-header", source: { name: "garden.tendy", params: { garden: "billing" } } },
    { id: "tendies", title: "Tendies", area: { column: 1, row: 2, columns: 7, rows: 2 }, component: "tendies", source: { name: "garden.tendies", params: { garden: "billing" } } },
    { id: "pulls", title: "Pull requests", area: { column: 8, row: 2, columns: 5, rows: 1 }, component: "bound-list", source: { name: "github.pulls", params: { repo: "acme/billing", which: "open" } } },
    { id: "gardens", title: "Gardens", area: { column: 8, row: 3, columns: 5, rows: 1 }, component: "gardens", source: { name: "garden.gardens", params: { garden: "billing" } } },
  ],
})

const row = (id: string, role: Scarf, state: TendyRowView["state"], age: string, line: string, started: readonly TendyRowView[]): TendyRowView => ({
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
        palette: "station-6",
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
          row("tidal-wren", BUILDER, "needs", "41m", "Retry webhook deliveries. Cap per endpoint, or per plan?", []),
          row("pale-lynx", FIXER, "needs", "2d", "#421. A reviewer asked whether refunds prorate.", []),
          row("quiet-heron", BUILDER, "working", "2h", "Tax rounding follow-up. Waiting on one Tendy it started.", [
            row("calm-moth", PLANNER, "working", "14m", "Listing the rounding cases by currency.", []),
          ]),
          row("dusk-otter", REVIEWER, "working", "6h", "#418. Reading the second commit.", []),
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
        gardens: [{ id: "invoice-migration", name: "Invoice migration", state: { state: "settled", word: "on track" }, faces: ["station-6", "station-2"], line: "A garden planted inside this one" }],
        suggestion: null,
      },
    },
  ],
])

const TIDAL_WREN_TEMPLATE = checked({
  id: "tidal-wren",
  regions: [
    { id: "tendy", title: null, area: { column: 1, row: 1, columns: 12, rows: 1 }, component: "tendy-header", source: { name: "tendy.self", params: { tendy: "tidal-wren" } } },
    { id: "asks", title: "Asks you", area: { column: 1, row: 2, columns: 5, rows: 1 }, component: "needs-you", source: { name: "tendy.asks", params: { tendy: "tidal-wren" } } },
    { id: "ladder", title: "Retry ladder, as built", area: { column: 6, row: 2, columns: 7, rows: 1 }, component: "drawn", source: { name: "tendy.drawing", params: { tendy: "tidal-wren", drawing: "retry-ladder" } } },
    { id: "findings", title: "Findings from review round 2", area: { column: 1, row: 3, columns: 5, rows: 2 }, component: "drawn", source: { name: "tendy.drawing", params: { tendy: "tidal-wren", drawing: "findings" } } },
    { id: "started", title: "Tendies it started", area: { column: 6, row: 3, columns: 7, rows: 1 }, component: "tendies-started", source: { name: "tendy.started", params: { tendy: "tidal-wren" } } },
    { id: "note", title: "Why the ladder stops at 8", area: { column: 6, row: 4, columns: 7, rows: 1 }, component: "drawn", source: { name: "tendy.drawing", params: { tendy: "tidal-wren", drawing: "note" } } },
  ],
})

const TIDAL_WREN_SOURCES = sourcesOf([
  [
    { name: "tendy.self", params: { tendy: "tidal-wren" } },
    {
      shape: "tendy",
      view: {
        name: "tidal-wren",
        palette: "station-2",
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
    { name: "tendy.drawing", params: { tendy: "tidal-wren", drawing: "note" } },
    {
      shape: "drawing",
      view: {
        by: "tidal-wren",
        drawing: {
          kind: "html",
          html: "<style>body{margin:0;font:13px/1.45 system-ui,sans-serif;color:#6e6676}b{color:#292430}</style><p><b>Eight tries reach two minutes.</b> Past that the endpoint is down, not slow, and the dead letter queue holds the call for a person.</p>",
        },
      },
    },
  ],
  [
    { name: "tendy.started", params: { tendy: "tidal-wren" } },
    { shape: "tendies", view: { from: "tend · live", tendies: [row("calm-heron", PLANNER, "working", "9m", "Listing every caller of the old sleep.", [])] } },
  ],
])

const moved = (template: Template, moves: readonly (readonly [string, GridArea])[]): Template =>
  moves.reduce((current, [id, area]) => taken(moveRegion(current, id, area, CATALOGUE)), template)

export const HOME_WITH_SIDEBAR: Template = taken(
  addRegion(
    moved(HOME_TEMPLATE, [
      ["gardens", { column: 8, row: 1, columns: 5, rows: 2 }],
      ["asks", { column: 4, row: 2, columns: 4, rows: 1 }],
      ["tendy", { column: 4, row: 1, columns: 4, rows: 1 }],
      ["running", { column: 4, row: 3, columns: 9, rows: 1 }],
    ]),
    { id: "sidebar", title: "Gardens", area: { column: 1, row: 1, columns: 3, rows: 4 }, component: "gardens", source: { name: "garden.gardens", params: { garden: "home" } } },
    CATALOGUE,
  ),
)

export type HomeLayout = "home" | "home-with-sidebar"

const HOME_LAYOUTS: Readonly<Record<HomeLayout, Template>> = { home: HOME_TEMPLATE, "home-with-sidebar": HOME_WITH_SIDEBAR }

export const gardenBoards = (layout: HomeLayout) => (tab: Tab): Board | null => {
  if (tab.kind === "home") {
    return { template: HOME_LAYOUTS[layout], sources: HOME_SOURCES, tendy: { name: "Home", palette: "home", bubble: "Three things need you.", chat: [], tray: "closed" } }
  }
  if (tab.kind === "garden" && tab.id === "billing") {
    return { template: BILLING_TEMPLATE, sources: BILLING_SOURCES, tendy: { name: "Billing rewrite", palette: "station-6", bubble: null, chat: [], tray: "closed" } }
  }
  if (tab.kind === "tendy" && tab.id === "tidal-wren") {
    return {
      template: TIDAL_WREN_TEMPLATE,
      sources: TIDAL_WREN_SOURCES,
      tendy: {
        name: "tidal-wren",
        palette: "station-2",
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
