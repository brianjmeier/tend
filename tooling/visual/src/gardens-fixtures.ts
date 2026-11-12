import type { OpenTab, Opening } from "tend/gardens"

import type { TendArchivedSession, TendBoardSnapshot, TendChatPort } from "../../../packages/protocol/src/client"
import type { BoardRecord } from "../../../packages/boards/src/board-geometry"
import { asking, idle, minutesAgo, role, snapshotOf, tendy, working, WORLD_NOW, type Conversation, type Planted, type Role } from "../../../packages/gardens/test-support/world"
import { lockedBoard, type GardenBoard, type Proposal } from "../../../packages/protocol/src/garden-board"
import { CORE_SOURCES, own, STARTER_BOARDS } from "../../../packages/protocol/src/garden-starter-boards"
import { addRegion, moveRegion, parseTemplate, type GridArea, type Parsed, type Template } from "../../../packages/protocol/src/garden-template"

export const FIXTURE_NOW = WORLD_NOW

const taken = (outcome: Parsed): Template => {
  if (outcome.kind === "refused") throw new Error(outcome.reasons.join("\n"))
  return outcome.template
}

const WORKER_BOARD: Template = taken(
  parseTemplate(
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

const moved = (template: Template, moves: readonly (readonly [string, GridArea])[]): Template =>
  moves.reduce((current, [id, area]) => taken(moveRegion(current, id, area)), template)

export const HOME_WITH_SIDEBAR: Template = taken(
  addRegion(
    moved(STARTER_BOARDS.home, [
      ["tendies", { column: 8, row: 2, columns: 5, rows: 1 }],
      ["asks", { column: 4, row: 2, columns: 4, rows: 1 }],
      ["tendy", { column: 4, row: 1, columns: 9, rows: 1 }],
      ["running", { column: 4, row: 3, columns: 9, rows: 1 }],
    ]),
    { id: "sidebar", title: "Tendies", area: { column: 1, row: 1, columns: 3, rows: 4 }, component: "tendies-started", source: own("garden.tendies") },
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
  role("leads", "Leads", { childRoles: ["workers", "fixers", "reviewers", "planners"], agent: "pi", frame: null }),
  role("workers", "Workers", { childRoles: [], agent: "pi", frame: null }),
  role("planners", "Planners", { childRoles: [], agent: "pi", frame: null }),
  role("reviewers", "Reviewers", { childRoles: ["reviewers"], agent: "pi", frame: null }),
  role("fixers", "Fixers", { childRoles: [], agent: "pi", frame: null }),
  role("pantry", "Pantry", { childRoles: [], agent: "pi", frame: { kind: "loop-failing", detail: "disk 94%, new leases paused" } }),
  role("tunnels", "Tunnels", { childRoles: [], agent: "pi", frame: null }),
]

const REMOTE_ROLES: readonly string[] = ["reviewers"]

const machineOf = (held: string): string => (REMOTE_ROLES.includes(held) ? DEV_BOX : "local")

type Seed = { readonly id: string; readonly name: string; readonly role: string; readonly parent: string | null; readonly conversation: Conversation | null; readonly minutes: number; readonly board: Template }

const seed = (id: string, name: string, held: string, parent: string | null, conversation: Conversation | null, minutes: number, board: Template): Seed => ({
  id,
  name,
  role: held,
  parent,
  conversation,
  minutes,
  board,
})

const SEEDS: readonly Seed[] = [
  seed("billing", "Billing rewrite", "leads", null, idle("Two things need you: a cap question and a proration question."), 20, STARTER_BOARDS.garden),
  seed("tidal-wren", "tidal-wren", "workers", "billing", asking("Make the retry cap a setting per endpoint, or per plan?", [["endpoint", "Per endpoint"], ["plan", "Per plan"]], "request-ask-tidal-wren"), 41, WORKER_BOARD),
  seed("pale-lynx", "pale-lynx", "fixers", "billing", working("#421. Answering whether refunds prorate."), 120, WORKER_BOARD),
  seed("quiet-heron", "quiet-heron", "workers", "billing", working("Tax rounding follow-up. Waiting on one Tendy it started."), 130, STARTER_BOARDS.garden),
  seed("calm-moth", "calm-moth", "planners", "quiet-heron", working("Listing the rounding cases by currency."), 14, WORKER_BOARD),
  seed("dusk-otter", "dusk-otter", "reviewers", "billing", working("#418. Reading the second commit."), 360, WORKER_BOARD),
  seed("pairing", "Phone pairing", "leads", null, idle("1 of 4 shipped · 1 pull request open"), 50, STARTER_BOARDS.garden),
  seed("amber-lion", "amber-lion", "workers", "pairing", asking("The scan fails on guest wifi. Fall back to a 6-digit code, or show an error?", [["code", "6-digit code"], ["error", "Show an error"]], "request-ask-amber-lion"), 138, WORKER_BOARD),
  seed("reviews", "Reviews", "reviewers", null, idle("#3977 in review · #3961 waits on its author"), 90, STARTER_BOARDS.garden),
  seed("kind-finch", "kind-finch", "reviewers", "reviews", working("#3977. Second pass on the migration."), 22, WORKER_BOARD),
  seed("scratch", "Scratch", "workers", null, idle("Idle since Monday."), 4000, WORKER_BOARD),
]

const DRAWINGS: Readonly<Record<string, BoardRecord>> = {
  "calm-moth": {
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
  },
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

const drawingOn = (planted: Seed): Conversation | null => {
  const drawing = planted.id === "billing" ? PLAN : DRAWINGS[planted.id]
  if (planted.conversation === null || drawing === undefined) return planted.conversation
  return { ...planted.conversation, boards: { cases: drawing } }
}

const plantedOf = (planted: Seed, boards: Readonly<Record<string, GardenBoard>>): Planted =>
  tendy(planted.id, {
    name: planted.name,
    role: planted.role,
    parent: planted.parent,
    conversation: drawingOn(planted),
    board: boards[planted.id] ?? lockedBoard(planted.board),
    machine: machineOf(planted.role),
    minutes: planted.minutes,
  })

const gardenOn = (home: Template, boards: Readonly<Record<string, GardenBoard>>): TendBoardSnapshot =>
  snapshotOf({
    revision: 1,
    roles: ROLES,
    tendies: SEEDS.map((planted) => plantedOf(planted, boards)),
    home: lockedBoard(home),
    homeTendy: { kind: "none" },
    pins: ROLES.filter((each) => REMOTE_ROLES.includes(each.id)).map((each) => ({ stationId: each.id, machineId: DEV_BOX, isThisMachine: false, pinned: "dev-brian", declared: "dev-brian" })),
  })

const SAID: Readonly<Record<string, readonly (readonly ["user" | "agent", string])[]>> = {
  "tidal-wren": [
    ["user", "Make the cap a setting, and keep the default at 8."],
    ["agent", "Done for the endpoint table. One question before I wire the plan side: should the cap live per endpoint or per plan?"],
  ],
  billing: [["agent", "Two things need you: tidal-wren's cap question, and pale-lynx's question on #421."]],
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
const TIDAL_WREN_TAB: OpenTab = { kind: "tendy", id: "tidal-wren", name: "tidal-wren" }

export const FIXTURE_ARCHIVED: readonly TendArchivedSession[] = [
  { stationId: "workers", id: "retry-spike", callsign: "amber-finch", displayName: "Retry spike on the webhook", subtitle: "Closed after the cap shipped", archivedAt: "2026-11-11T09:10:00.000Z", archivedBy: { kind: "person" } },
  { stationId: "workers", id: "invoice-pdf", callsign: "quiet-otter", displayName: "Invoice PDF totals", archivedAt: "2026-11-10T16:40:00.000Z", archivedBy: { kind: "itself" } },
  { stationId: "reviewers", id: "review-418", callsign: "slate-heron", displayName: "Review of #418", archivedAt: "2026-11-09T12:00:00.000Z", archivedBy: { kind: "station", stationId: "reviewers" } },
]

const CALM_MOTH_TAB: OpenTab = { kind: "tendy", id: "calm-moth", name: "calm-moth" }

const CANVAS_BESIDE: Template = {
  id: "canvas-beside",
  regions: [
    { id: "tendy", title: null, area: { column: 1, row: 1, columns: 12, rows: 1 }, component: "tendy-header", source: own("garden.tendy") },
    { id: "canvas", title: null, area: { column: 1, row: 2, columns: 8, rows: 1 }, component: "canvas", source: own("garden.canvas") },
    { id: "conversation", title: null, area: { column: 9, row: 2, columns: 4, rows: 1 }, component: "conversation", source: own("garden.conversation") },
  ],
}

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
  stations: [...snapshot.stations, { ...role("safety", "Safety", { childRoles: [], agent: null, frame: null }), sessions: [], checker: { offSince: minutesAgo(140) } }],
})

export type GardenScreen = "home" | "home-with-sidebar" | "garden" | "proposed" | "tendy" | "archive" | "canvas" | "canvas-whole" | "canvas-lead" | "checks-off"

export const SCREENS: Readonly<Record<GardenScreen, { readonly opening: Opening; readonly snapshot: TendBoardSnapshot }>> = {
  home: { opening: { tabs: [], active: { kind: "home" } }, snapshot: gardenOn(STARTER_BOARDS.home, {}) },
  "home-with-sidebar": { opening: { tabs: [], active: { kind: "home" } }, snapshot: gardenOn(HOME_WITH_SIDEBAR, {}) },
  garden: { opening: { tabs: [BILLING_TAB], active: BILLING_TAB }, snapshot: gardenOn(STARTER_BOARDS.home, {}) },
  proposed: { opening: { tabs: [BILLING_TAB], active: BILLING_TAB }, snapshot: gardenOn(STARTER_BOARDS.home, { billing: { template: STARTER_BOARDS.garden, proposals: PROPOSALS } }) },
  tendy: { opening: { tabs: [BILLING_TAB, TIDAL_WREN_TAB], active: TIDAL_WREN_TAB }, snapshot: gardenOn(STARTER_BOARDS.home, {}) },
  canvas: { opening: { tabs: [BILLING_TAB, CALM_MOTH_TAB], active: CALM_MOTH_TAB }, snapshot: gardenOn(STARTER_BOARDS.home, { "calm-moth": lockedBoard(CANVAS_BESIDE) }) },
  "canvas-lead": { opening: { tabs: [BILLING_TAB], active: BILLING_TAB }, snapshot: gardenOn(STARTER_BOARDS.home, { billing: lockedBoard(CANVAS_UNDER_TENDIES) }) },
  "canvas-whole": { opening: { tabs: [BILLING_TAB, CALM_MOTH_TAB], active: CALM_MOTH_TAB }, snapshot: gardenOn(STARTER_BOARDS.home, { "calm-moth": lockedBoard(CANVAS_WHOLE) }) },
  "checks-off": { opening: { tabs: [], active: { kind: "home" } }, snapshot: checksOff(gardenOn(STARTER_BOARDS.home, {})) },
  archive: { opening: { tabs: [BILLING_TAB, { kind: "archive" }], active: { kind: "archive" } }, snapshot: gardenOn(STARTER_BOARDS.home, {}) },
}

export const isGardenScreen = (name: string | null): name is GardenScreen => name !== null && Object.hasOwn(SCREENS, name)
