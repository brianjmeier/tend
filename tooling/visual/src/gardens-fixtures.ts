import type { OpenTab, Opening } from "tend/gardens"

import type { TendArchivedSession, TendBoardSnapshot, TendChatPort } from "../../../packages/protocol/src/client"
import type { BoardRecord } from "../../../packages/boards/src/board-geometry"
import { asking, idle, minutesAgo, role, snapshotOf, tendy, working, WORLD_NOW, type Planted, type Role } from "../../../packages/gardens/test-support/world"
import { lockedBoard, type GardenBoard, type Proposal } from "../../../packages/protocol/src/garden-board"
import { CORE_SOURCES, own, STARTER_BOARDS } from "../../../packages/protocol/src/garden-starter-boards"
import type { HomeTendy } from "../../../packages/protocol/src/garden-home"
import { addedOneByOne, SAMPLE_BOARDS, taken } from "../../../packages/protocol/test-support/garden-boards"
import type { Template } from "../../../packages/protocol/src/garden-template"
import type { OpenAsksListing } from "../../../packages/protocol/src/open-asks-wire"

export const FIXTURE_NOW = WORLD_NOW

const WORKER_BOARD: Template = taken(
  addedOneByOne(
    {
      id: "worker",
      regions: [
        { id: "tendy", title: null, area: { column: 1, row: 1, columns: 12, rows: 1 }, component: "tendy-header", source: own("garden.tendy") },
        { id: "conversation", title: null, area: { column: 1, row: 2, columns: 8, rows: 2 }, component: "conversation", source: own("garden.conversation") },
        { id: "asks", title: "Asks you", area: { column: 9, row: 2, columns: 4, rows: 1 }, component: "needs-you", source: own("garden.asks") },
        { id: "started", title: "Tendies it started", area: { column: 9, row: 3, columns: 4, rows: 1 }, component: "tendies-started", source: own("garden.tendies") },
      ],
    },
    CORE_SOURCES,
  ),
)

const PROPOSALS: readonly Proposal[] = [
  {
    id: "proposal-running",
    edit: { kind: "add", region: { id: "running", title: "Always running", area: { column: 1, row: 5, columns: 12, rows: 1 }, component: "always-running", source: own("garden.running") } },
    by: { kind: "tendy", sessionId: "tidal-wren" },
    at: minutesAgo(3),
  },
  { id: "proposal-asks", edit: { kind: "remove", region: "asks" }, by: { kind: "person" }, at: minutesAgo(1) },
]

const DEV_BOX = "brian@dev.internal"

const ROLES: readonly Role[] = [
  role("leads", "Leads", { agent: "pi", frame: null }),
  role("workers", "Workers", { agent: "pi", frame: null }),
  role("planners", "Planners", { agent: "pi", frame: null }),
  role("reviewers", "Reviewers", { agent: "pi", frame: null }),
  role("fixers", "Fixers", { agent: "pi", frame: null }),
  role("pantry", "Pantry", { agent: "pi", frame: { kind: "loop-failing", detail: "disk 94%, new leases paused" } }),
  role("tunnels", "Tunnels", { agent: "pi", frame: null }),
]

const REMOTE_ROLES: readonly string[] = ["reviewers"]

const ROUNDING: BoardRecord = {
  name: "Rounding cases",
  revision: 1,
  shapes: [
    { id: "line", kind: "rect", x: 0, y: 0, w: 220, h: 64, text: "Line total" },
    { id: "tax", kind: "rect", x: 300, y: 0, w: 220, h: 64, text: "Tax per line" },
    { id: "round", kind: "diamond", x: 600, y: -18, w: 220, h: 100, text: "Round per line or per invoice?" },
    { id: "jpy", kind: "rect", x: 900, y: -80, w: 220, h: 64, text: "JPY: no minor unit" },
    { id: "chf", kind: "rect", x: 900, y: 20, w: 220, h: 64, text: "CHF: nearest 0.05" },
    { id: "usd", kind: "rect", x: 900, y: 120, w: 220, h: 64, text: "USD, EUR: half up" },
    { id: "a1", kind: "arrow", from: "line", to: "tax" },
    { id: "a2", kind: "arrow", from: "tax", to: "round" },
    { id: "a3", kind: "arrow", from: "round", to: "jpy" },
    { id: "a4", kind: "arrow", from: "round", to: "chf" },
    { id: "a5", kind: "arrow", from: "round", to: "usd" },
  ],
}

const WEEK: BoardRecord = {
  name: "This week",
  revision: 1,
  shapes: [
    { id: "billing", kind: "rect", x: 0, y: 0, w: 240, h: 72, text: "Billing rewrite: 2 asks wait" },
    { id: "pairing", kind: "rect", x: 0, y: 130, w: 240, h: 72, text: "Phone pairing: 1 ask waits" },
    { id: "reviews", kind: "rect", x: 0, y: 260, w: 240, h: 72, text: "Reviews: #3977 in review" },
    { id: "friday", kind: "ellipse", x: 400, y: 120, w: 220, h: 92, text: "Friday: billing v2 ships" },
    { id: "w1", kind: "arrow", from: "billing", to: "friday" },
    { id: "w2", kind: "arrow", from: "pairing", to: "friday" },
    { id: "w3", kind: "arrow", from: "reviews", to: "friday" },
  ],
}

const PLAN: BoardRecord = {
  name: "Rewrite plan",
  revision: 1,
  shapes: [
    { id: "cap", kind: "rect", x: 0, y: 0, w: 220, h: 64, text: "Retry cap" },
    { id: "prorate", kind: "rect", x: 0, y: 110, w: 220, h: 64, text: "Refund proration" },
    { id: "rounding", kind: "rect", x: 0, y: 220, w: 220, h: 64, text: "Tax rounding" },
    { id: "ship", kind: "ellipse", x: 340, y: 100, w: 200, h: 84, text: "Ship billing v2" },
    { id: "p1", kind: "arrow", from: "cap", to: "ship" },
    { id: "p2", kind: "arrow", from: "prorate", to: "ship" },
    { id: "p3", kind: "arrow", from: "rounding", to: "ship" },
  ],
}

const WORKER = lockedBoard(WORKER_BOARD)
const GARDEN = lockedBoard(STARTER_BOARDS.garden)

const TENDIES: readonly Planted[] = [
  tendy("billing", { name: "Billing rewrite", role: "leads", parent: null, conversation: { ...idle("Two things need you: a cap question and a proration question."), boards: { cases: PLAN } }, board: GARDEN, machine: "local", minutes: 20 }),
  tendy("tidal-wren", { name: "Clover", role: "workers", parent: "billing", conversation: asking("Make the retry cap a setting per endpoint, or per plan?", [["endpoint", "Per endpoint"], ["plan", "Per plan"]], "request-ask-tidal-wren"), board: WORKER, machine: "local", minutes: 41 }),
  tendy("pale-lynx", { name: "Bramble", role: "fixers", parent: "billing", conversation: working("#421. Answering whether refunds prorate."), board: WORKER, machine: "local", minutes: 120 }),
  tendy("quiet-heron", { name: "Sorrel", role: "workers", parent: "billing", conversation: working("Tax rounding follow-up. Waiting on one Tendy it started."), board: GARDEN, machine: "local", minutes: 130 }),
  tendy("calm-moth", { name: "Yarrow", role: "planners", parent: "quiet-heron", conversation: { ...working("Listing the rounding cases by currency."), boards: { cases: ROUNDING } }, board: WORKER, machine: "local", minutes: 14 }),
  tendy("dusk-otter", { name: "Juniper", role: "reviewers", parent: "billing", conversation: working("#418. Reading the second commit."), board: WORKER, machine: DEV_BOX, minutes: 360 }),
  tendy("pairing", { name: "Phone pairing", role: "leads", parent: null, conversation: idle("1 of 4 shipped · 1 pull request open"), board: GARDEN, machine: "local", minutes: 50 }),
  tendy("amber-lion", { name: "Thistle", role: "workers", parent: "pairing", conversation: asking("The scan fails on guest wifi. Fall back to a 6-digit code, or show an error?", [["code", "6-digit code"], ["error", "Show an error"]], "request-ask-amber-lion"), board: WORKER, machine: "local", minutes: 138 }),
  tendy("reviews", { name: "Reviews", role: "reviewers", parent: null, conversation: idle("#3977 in review · #3961 waits on its author"), board: GARDEN, machine: DEV_BOX, minutes: 90 }),
  tendy("kind-finch", { name: "Fennel", role: "reviewers", parent: "reviews", conversation: working("#3977. Second pass on the migration."), board: WORKER, machine: DEV_BOX, minutes: 22 }),
  tendy("scratch", { name: "Scratch", role: "workers", parent: null, conversation: idle("Idle since Monday."), board: WORKER, machine: "local", minutes: 4000 }),
]

const HOME_TENDY: Planted = tendy("this-week", { name: "This week", role: "leads", parent: null, conversation: { ...idle("Three asks wait on you across two gardens."), boards: { cases: WEEK } }, board: GARDEN, machine: "local", minutes: 6 })

const TENDED: HomeTendy = { kind: "tendy", id: "this-week" }
const UNTENDED: HomeTendy = { kind: "none" }

const withBoard = (planted: Planted, board: GardenBoard | undefined): Planted => (board === undefined ? planted : { ...planted, session: { ...planted.session, board } })

const nameOf = (id: string): string => `${id[0]!.toUpperCase()}${id.slice(1)}`

const quiet = (id: string, role: string, parent: string | null, minutes: number): Planted =>
  tendy(id, { name: nameOf(id), role, parent, conversation: idle("Done for now."), board: WORKER, machine: "local", minutes })

const busy = (id: string, role: string, parent: string | null, minutes: number): Planted =>
  tendy(id, { name: nameOf(id), role, parent, conversation: working("At work."), board: WORKER, machine: "local", minutes })

const named = (planted: Planted, name: string, says: string): Planted => ({
  ...planted,
  session: { ...planted.session, displayName: name, conversation: { ...planted.session.conversation!, statusLine: says } },
})

const MORE_GARDENS: readonly Planted[] = [
  named(quiet("onboarding", "leads", null, 1440), "Onboarding flow", "Shipped. Waiting on copy."),
  quiet("aster", "workers", "onboarding", 1440),
  quiet("birch", "workers", "onboarding", 1500),
  quiet("chive", "reviewers", "onboarding", 2880),
  quiet("dill", "planners", "onboarding", 2900),
  named(busy("search", "leads", null, 12), "Search index", "Refactoring the ranking pass."),
  busy("maple", "workers", "search", 12),
  busy("tulip", "reviewers", "maple", 8),
  busy("poppy", "workers", "search", 40),
  busy("ginger", "fixers", "search", 25),
  quiet("lilac", "workers", "search", 180),
  quiet("walnut", "planners", "search", 300),
  named(quiet("pricing", "leads", null, 2880), "Pricing page", "3 of 3 shipped."),
  quiet("basil", "workers", "pricing", 2880),
  quiet("crocus", "workers", "pricing", 2900),
  quiet("holly", "reviewers", "pricing", 4320),
  named(busy("mobile", "leads", null, 4), "Mobile sync", "Conflict resolution, second pass."),
  busy("willow", "workers", "mobile", 4),
  busy("peony", "workers", "mobile", 18),
  busy("rowan", "reviewers", "mobile", 9),
  quiet("kelp", "fixers", "mobile", 120),
  named(quiet("docs", "leads", null, 7200), "Docs sweep", "Idle since Friday."),
  quiet("moss", "workers", "docs", 7200),
  quiet("nettle", "reviewers", "docs", 7200),
  named(busy("flaky", "leads", null, 60), "Flaky tests", "Bisecting the upload timeout."),
  busy("quince", "fixers", "flaky", 60),
  quiet("lotus", "reviewers", "quince", 120),
  busy("daisy", "fixers", "flaky", 30),
  quiet("fern", "workers", "flaky", 240),
  named(quiet("tokens", "leads", null, 5760), "Design tokens", "Waiting on the palette review."),
  quiet("laurel", "workers", "tokens", 5760),
  quiet("thyme", "planners", "tokens", 5800),
]

const worldOn = (home: Template, boards: Readonly<Record<string, GardenBoard>>, homeTendy: HomeTendy, more: readonly Planted[]): TendBoardSnapshot =>
  snapshotOf({
    revision: 1,
    roles: ROLES,
    tendies: [...(homeTendy.kind === "tendy" ? [HOME_TENDY] : []), ...TENDIES, ...more].map((planted) => withBoard(planted, boards[planted.session.id])),
    home: lockedBoard(home),
    homeTendy,
    pins: ROLES.filter((each) => REMOTE_ROLES.includes(each.id)).map((each) => ({ stationId: each.id, machineId: DEV_BOX, isThisMachine: false, pinned: "dev-brian", declared: "dev-brian" })),
  })

const SAID: Readonly<Record<string, readonly (readonly ["user" | "agent", string])[]>> = {
  "tidal-wren": [
    ["user", "Make the cap a setting, and keep the default at 8."],
    ["agent", "Done for the endpoint table. One question before I wire the plan side: should the cap live per endpoint or per plan?"],
  ],
  billing: [["agent", "Two things need you: clover's cap question, and bramble's question on #421."]],
  "this-week": [
    ["user", "What needs me before Friday?"],
    ["agent", "Three asks, all short. Billing rewrite has two: the retry cap and refund proration. Phone pairing has one: what to do when the scan fails on guest wifi."],
  ],
}

export const fixtureChat = (): TendChatPort => {
  const stateOf = (sessionId: string) => ({
    epoch: 1,
    revision: 1,
    status: "idle",
    busy: null,
    draft: "",
    items: (SAID[sessionId] ?? []).map(([role, text], index) => ({ item: { role, parts: [{ kind: "text", text }] }, cursor: `entry-${index}` })),
    pendingRequests: [],
    statusLine: null,
    chips: [],
    widgets: [],
    queue: [],
    deliveries: [],
    program: { settings: [], commands: [], chips: [] },
    exit: null,
  })
  const quiet = async () => {}
  return {
    subscribe: (sessionId, handlers) => {
      queueMicrotask(() => {
        handlers.onLine({ kind: "hello", epoch: 1 })
        handlers.onLine({ kind: "snapshot", state: stateOf(sessionId) })
      })
      return () => {}
    },
    transcript: async (sessionId) => ({ ...stateOf(sessionId), held: true }) as never,
    programs: async () => ({ currentProgram: "pi", programs: [] }) as never,
    prompt: async () => ({ turn: "started" }) as never,
    draft: quiet,
    fork: async () => {
      throw new Error("Forking is not in the gardens harness.")
    },
    abort: quiet,
    withdraw: async () => ({ withdrawn: [] }) as never,
    recall: async () => ({ stopping: false, withdrawn: [] }) as never,
    steer: quiet,
    respond: quiet,
    configure: quiet,
  }
}

const BILLING_TAB: OpenTab = { kind: "tendy", id: "billing", name: "Billing rewrite" }
const TIDAL_WREN_TAB: OpenTab = { kind: "tendy", id: "tidal-wren", name: "Clover" }

export const FIXTURE_ARCHIVED: readonly TendArchivedSession[] = [
  { stationId: "workers", id: "retry-spike", callsign: "Alder", displayName: "Retry spike on the webhook", subtitle: "Closed after the cap shipped", archivedAt: "2026-11-11T09:10:00.000Z", archivedBy: { kind: "person" } },
  { stationId: "workers", id: "invoice-pdf", callsign: "Mallow", displayName: "Invoice PDF totals", archivedAt: "2026-11-10T16:40:00.000Z", archivedBy: { kind: "itself" } },
  { stationId: "reviewers", id: "review-418", callsign: "Larch", displayName: "Review of #418", archivedAt: "2026-11-09T12:00:00.000Z", archivedBy: { kind: "station", stationId: "reviewers" } },
]

const CALM_MOTH_TAB: OpenTab = { kind: "tendy", id: "calm-moth", name: "Yarrow" }

const CANVAS_UNDER_TENDIES: Template = {
  id: "canvas-under-tendies",
  regions: [
    { id: "tendy", title: null, area: { column: 1, row: 1, columns: 12, rows: 1 }, component: "tendy-header", source: own("garden.tendy") },
    { id: "asks", title: "Needs you", area: { column: 1, row: 2, columns: 4, rows: 1 }, component: "needs-you", source: own("garden.asks") },
    { id: "tendies", title: "Tendies", area: { column: 5, row: 2, columns: 8, rows: 1 }, component: "tendies", source: own("garden.tendies") },
    { id: "canvas", title: null, area: { column: 1, row: 3, columns: 8, rows: 1 }, component: "canvas", source: own("garden.canvas") },
    { id: "conversation", title: null, area: { column: 9, row: 3, columns: 4, rows: 1 }, component: "conversation", source: own("garden.conversation") },
  ],
}

const CANVAS_WHOLE: Template = { id: "canvas-whole", regions: [{ id: "canvas", title: null, area: { column: 1, row: 1, columns: 12, rows: 1 }, component: "canvas", source: own("garden.canvas") }] }

const checksOff = (snapshot: TendBoardSnapshot): TendBoardSnapshot => ({
  ...snapshot,
  stations: [...snapshot.stations, { ...role("safety", "Safety", { agent: null, frame: null }), sessions: [], checker: { offSince: minutesAgo(140) } }],
})

type Screen = { readonly opening: Opening; readonly snapshot: TendBoardSnapshot; readonly asks: OpenAsksListing }

const NO_ASKS: OpenAsksListing = { hosts: [], unreachable: [] }

const ROUNDING_ASK: OpenAsksListing = {
  hosts: [{
    machine: "local",
    local: true,
    sessions: [{
      id: "calm-moth",
      displayName: "Yarrow",
      stationId: "planners",
      stationTitle: "Planners",
      asks: [{
        id: "ask:rounding",
        askedAt: minutesAgo(4),
        raisedBy: { kind: "agent" },
        context: "Listing the rounding cases by currency.",
        questions: [{
          question: "Round tax per line or once per invoice?",
          options: [{ label: "Per line", consequence: "Matches the receipts." }, { label: "Per invoice", consequence: "Matches the ledger." }],
          answer: { kind: "words" },
        }],
        wait: { waits: false, assumption: "Per line" },
        answer: null,
        about: { board: "cases", shape: "round", element: null },
      }],
    }],
  }],
  unreachable: [],
}

const gardenOn = (boards: Readonly<Record<string, GardenBoard>>): TendBoardSnapshot => worldOn(STARTER_BOARDS.home, boards, UNTENDED, [])

export const SCREENS = {
  home: { opening: { open: [], active: { kind: "home" } }, snapshot: worldOn(STARTER_BOARDS.home, {}, TENDED, []), asks: NO_ASKS },
  "home-many": { opening: { open: [BILLING_TAB], active: { kind: "home" } }, snapshot: worldOn(STARTER_BOARDS.home, {}, TENDED, MORE_GARDENS), asks: NO_ASKS },
  "home-unchosen": { opening: { open: [], active: { kind: "home" } }, snapshot: gardenOn({}), asks: NO_ASKS },
  "home-lists": { opening: { open: [], active: { kind: "home" } }, snapshot: worldOn(SAMPLE_BOARDS.home, {}, UNTENDED, []), asks: NO_ASKS },
  garden: { opening: { open: [BILLING_TAB], active: BILLING_TAB }, snapshot: gardenOn({}), asks: NO_ASKS },
  proposed: { opening: { open: [BILLING_TAB], active: BILLING_TAB }, snapshot: gardenOn({ billing: { template: SAMPLE_BOARDS.garden, proposals: PROPOSALS } }), asks: NO_ASKS },
  tendy: { opening: { open: [BILLING_TAB, TIDAL_WREN_TAB], active: TIDAL_WREN_TAB }, snapshot: gardenOn({}), asks: NO_ASKS },
  canvas: { opening: { open: [BILLING_TAB, CALM_MOTH_TAB], active: CALM_MOTH_TAB }, snapshot: gardenOn({ "calm-moth": GARDEN }), asks: NO_ASKS },
  "canvas-lead": { opening: { open: [BILLING_TAB], active: BILLING_TAB }, snapshot: gardenOn({ billing: lockedBoard(CANVAS_UNDER_TENDIES) }), asks: NO_ASKS },
  "canvas-ask": { opening: { open: [BILLING_TAB, CALM_MOTH_TAB], active: CALM_MOTH_TAB }, snapshot: gardenOn({ "calm-moth": GARDEN }), asks: ROUNDING_ASK },
  "canvas-whole": { opening: { open: [BILLING_TAB, CALM_MOTH_TAB], active: CALM_MOTH_TAB }, snapshot: gardenOn({ "calm-moth": lockedBoard(CANVAS_WHOLE) }), asks: NO_ASKS },
  "checks-off": { opening: { open: [], active: { kind: "home" } }, snapshot: checksOff(gardenOn({})), asks: NO_ASKS },
  archive: { opening: { open: [BILLING_TAB, { kind: "archive" }], active: { kind: "archive" } }, snapshot: gardenOn({}), asks: NO_ASKS },
} satisfies Readonly<Record<string, Screen>>

export type GardenScreen = keyof typeof SCREENS

export const isGardenScreen = (name: string | null): name is GardenScreen => name !== null && Object.hasOwn(SCREENS, name)
