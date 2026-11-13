import "../../renderer/test-support/test-dom"

import { afterEach, describe, expect, test } from "bun:test"
import { cleanup, fireEvent, render, within } from "../../renderer/test-support/render"

import type { WireSnapshot } from "../../protocol/src/board-snapshot"
import type { TendBoardSnapshot } from "../../protocol/src/client"
import { lockedBoard, type GardenBoard as WireBoard } from "../../protocol/src/garden-board"
import { createSnapshotMerger, type SnapshotSource } from "../../protocol/src/snapshot-merge"
import { STARTER_BOARDS } from "../../protocol/src/garden-starter-boards"
import { SAMPLE_BOARDS } from "../../protocol/test-support/garden-boards"
import type { Shape } from "../../protocol/src/garden-template"
import { asking, minutesAgo, role, snapshotOf, tendy, working, WORLD_NOW, type Planted, type Role } from "../test-support/world"
import { GardenBoard } from "./board"
import { answerOf, boardsOf, gardenOf } from "./index"
import type { Board, ShapeViews, Tab, TendAsks, TendyRowView } from "./views"
import type { AskQuestion, SessionAsk } from "../../protocol/src/session-ask"

afterEach(cleanup)

const NOW = WORLD_NOW

const GARDEN = lockedBoard(SAMPLE_BOARDS.garden)
const HOME_BOARD = lockedBoard(SAMPLE_BOARDS.home)

const ASKING = asking("Make the cap a setting per endpoint, or per plan?", [["endpoint", "Per endpoint"], ["plan", "Per plan"]], "request-7")

const LEADS = role("leads", "Leads", { agent: null, frame: null })
const WORKERS = role("workers", "Workers", { agent: "pi", frame: null })
const PANTRY = role("pantry", "Pantry", { agent: null, frame: { kind: "loop-failing", detail: "disk 94%, new leases paused" } })

const billingOn = (board: WireBoard, name: string): Planted => tendy("billing", { name, role: "leads", parent: null, conversation: null, board, machine: "local", minutes: 5 })

const WORKING_TENDIES: readonly Planted[] = [
  tendy("tidal-wren", { name: "tidal-wren", role: "workers", parent: "billing", conversation: ASKING, board: GARDEN, machine: "local", minutes: 5 }),
  tendy("quiet-heron", { name: "quiet-heron", role: "workers", parent: "billing", conversation: working("Reading the second commit."), board: GARDEN, machine: "local", minutes: 5 }),
  tendy("calm-moth", { name: "calm-moth", role: "workers", parent: "quiet-heron", conversation: null, board: GARDEN, machine: "local", minutes: 14 }),
]

const gardenWith = ({ billing, name, roles, home }: { readonly billing: WireBoard; readonly name: string; readonly roles: readonly Role[]; readonly home: WireBoard }): TendBoardSnapshot =>
  snapshotOf({ revision: 3, roles, tendies: [billingOn(billing, name), ...WORKING_TENDIES], home, homeTendy: { kind: "none" }, pins: [] })

const ROLES: readonly Role[] = [LEADS, WORKERS, PANTRY]

const WORKERS_PALETTE = "station-2"

const SNAPSHOT: TendBoardSnapshot = gardenWith({ billing: GARDEN, name: "Billing rewrite", roles: ROLES, home: HOME_BOARD })

const withBillingBoard = (drawn: WireBoard): TendBoardSnapshot => gardenWith({ billing: drawn, name: "Billing rewrite", roles: ROLES, home: HOME_BOARD })

const NO_TEND_ASKS: TendAsks = { phase: "ready", bySession: new Map() }

const boardsWithAsks = (snapshot: TendBoardSnapshot, tendAsks: TendAsks): ((tab: Tab) => Board | null) => boardsOf(gardenOf(snapshot), NOW, tendAsks)

const boardsOfSnapshot = (snapshot: TendBoardSnapshot): ((tab: Tab) => Board | null) => boardsWithAsks(snapshot, NO_TEND_ASKS)

const pairedOf = (board: Board, region: string) => {
  const found = board.regions.find((each) => each.region.id === region)
  if (found === undefined) throw new Error(`${board.garden} draws no ${region}.`)
  return found
}

const viewOf = <S extends Shape>(board: Board, region: string, shape: S): ShapeViews[S] => {
  const found = pairedOf(board, region).view
  if (found === null || found.shape !== shape) throw new Error(`${region} shows no ${shape}.`)
  return found.view as ShapeViews[S]
}

const HOME: Tab = { kind: "home" }
const opened = (id: string): Tab => ({ kind: "tendy", id, name: id })
const region = (id: string): HTMLElement => document.querySelector(`[data-region="${id}"]`) as HTMLElement

describe("the boards drawn from a snapshot", () => {
  test("Home draws its own board with every core source bound: its Tendy, the Tendies under it, their asks and what always runs", () => {
    const home = boardsOfSnapshot(SNAPSHOT)(HOME)!

    expect(home.garden).toBe("home")
    expect(home.id).toBe("home")
    expect(home.regions.map(({ region }) => region)).toEqual([...SAMPLE_BOARDS.home.regions])
    expect(viewOf(home, "tendy", "tendy")).toMatchObject({ garden: "home", name: "Home", role: null })
    expect(home.layout).toEqual({ kind: "locked" })
    expect(viewOf(home, "asks", "asks").asks).toEqual([
      {
        key: "tidal-wren",
        who: { id: "tidal-wren", name: "tidal-wren", role: "Workers", palette: WORKERS_PALETTE, garden: "Billing rewrite" },
        at: "5m",
        question: "Make the cap a setting per endpoint, or per plan?",
        questions: 1,
        options: [
          { key: "A", label: "Per endpoint", act: { kind: "answer", ask: "tidal-wren", option: "A" } },
          { key: "B", label: "Per plan", act: { kind: "answer", ask: "tidal-wren", option: "B" } },
        ],
        open: { kind: "open", tab: { kind: "tendy", id: "tidal-wren", name: "tidal-wren" } },
        about: null,
      },
    ])
    expect(viewOf(home, "running", "running").items).toEqual([
      { name: "Leads", line: "1 Tendy", tone: "plain" },
      { name: "Workers", line: "3 Tendies", tone: "plain" },
      { name: "Pantry", line: "disk 94%, new leases paused", tone: "warn" },
    ])
    expect(viewOf(home, "tendies", "tendies").tendies.map((row) => row.id)).toEqual(["billing"])
  })

  test("a Tendy's garden draws its own board: its Tendies in the order they grow, each started one under the Tendy that started it, and its conversation", () => {
    const billing = boardsOfSnapshot(SNAPSHOT)(opened("billing"))!
    const rows = viewOf(billing, "tendies", "tendies").tendies

    expect(billing.garden).toBe("billing")
    expect(billing.id).toBe("garden")
    expect(billing.regions.map(({ region }) => region)).toEqual([...SAMPLE_BOARDS.garden.regions])
    expect(rows.map((row) => [row.id, row.state, row.line, row.age, row.started.map((child) => child.id)])).toEqual([
      ["tidal-wren", "needs", "Make the cap a setting per endpoint, or per plan?", "5m", []],
      ["quiet-heron", "working", "Reading the second commit.", "5m", ["calm-moth"]],
    ])
    expect(rows[1]!.started[0]).toMatchObject({ id: "calm-moth", state: "idle", age: "14m", machine: null })
    expect(rows.map((row) => [row.palette, row.place])).toEqual([[WORKERS_PALETTE, "Billing rewrite"], [WORKERS_PALETTE, "Billing rewrite"]])
    expect(viewOf(billing, "tendy", "tendy")).toMatchObject({ garden: "billing", name: "Billing rewrite", role: "Leads", facts: ["idle", "in Home", "3 Tendies"] })
    expect(viewOf(billing, "conversation", "conversation")).toEqual({ tendy: "billing", started: rows })
    expect(viewOf(boardsOfSnapshot(SNAPSHOT)(opened("tidal-wren"))!, "tendy", "tendy")).toMatchObject({ role: "Workers", facts: ["needs you", "in Billing rewrite"] })
  })

  test("a row's moves offer every role no Tendy owns, only those that run an agent for a conversation, and every garden it may grow in, never one inside its own", () => {
    const home = boardsOfSnapshot(SNAPSHOT)(HOME)!
    const [billing] = viewOf(home, "tendies", "tendies").tendies
    const heron = billing!.started.find((row) => row.id === "quiet-heron")!

    expect(billing!.moves).toEqual({
      role: "leads",
      roles: [
        { value: "leads", label: "Leads" },
        { value: "workers", label: "Workers" },
        { value: "pantry", label: "Pantry" },
      ],
      parent: "home",
      parents: [{ value: "home", label: "Home" }],
    })
    expect(heron.moves).toEqual({
      role: "workers",
      roles: [{ value: "workers", label: "Workers" }],
      parent: "billing",
      parents: [
        { value: "home", label: "Home" },
        { value: "billing", label: "Billing rewrite" },
        { value: "tidal-wren", label: "tidal-wren" },
      ],
    })
  })

  test("a board's Tendy offers Spawn a Tendy only where the dialog would list a role: when no role has an agent, none does", () => {
    const agentless = gardenWith({ billing: GARDEN, name: "Billing rewrite", roles: ROLES.map(({ agent: _agent, ...each }) => each), home: HOME_BOARD })
    const spawns = (snapshot: TendBoardSnapshot, tab: Tab) => boardsOfSnapshot(snapshot)(tab)!.tendy.canSpawn

    const offered = (snapshot: TendBoardSnapshot, garden: string) => gardenOf(snapshot).rolesOffered(garden)

    expect(offered(SNAPSHOT, "billing")).toEqual([{ value: "workers", label: "Workers" }])
    expect([spawns(SNAPSHOT, HOME), spawns(SNAPSHOT, opened("billing")), spawns(SNAPSHOT, opened("tidal-wren"))]).toEqual([true, true, true])
    expect(offered(agentless, "billing")).toEqual([])
    expect(offered(agentless, "home")).toEqual([])
    expect([spawns(agentless, HOME), spawns(agentless, opened("billing"))]).toEqual([false, false])
    const view = render(<GardenBoard board={boardsOfSnapshot(agentless)(HOME)!} onAct={() => {}} seat={null} onSeat={() => {}} />)
    fireEvent.click(view.getByRole("button", { name: "Talk to Home" }))
    expect(view.getByRole("button", { name: "Tuck away" })).toBeDefined()
    expect(view.queryByRole("button", { name: "Spawn a Tendy" })).toBeNull()
  })

  test("a region bound to a station's own source draws what that station's draw feeds under its name, whatever params the region gives; an unfed or unknown shape stays empty", () => {
    const pulls = { id: "pulls", title: "Pull requests", area: { column: 1, row: 5, columns: 6, rows: 1 }, component: "bound-list" as const, source: { name: "prs.open", params: { repo: "acme/billing" } } }
    const quiet = { ...pulls, id: "quiet", source: { name: "prs.closed", params: {} } }
    const odd = { ...pulls, id: "odd", source: { name: "prs.odd", params: {} } }
    const list = { from: "github · 2m", items: [{ id: "#41", title: "Cap retries per endpoint", end: "2h", word: "review", tone: "warn" as const }] }
    const prs = { ...role("prs", "PRs", { agent: null, frame: null }), draw: { rows: [], sources: { open: { shape: "list", view: list }, odd: { shape: "spreadsheet", view: {} } } } }
    const fed = gardenWith({ billing: lockedBoard({ ...SAMPLE_BOARDS.garden, regions: [...SAMPLE_BOARDS.garden.regions, pulls, quiet, odd] }), name: "Billing rewrite", roles: [...ROLES, prs], home: HOME_BOARD })
    const billing = boardsOfSnapshot(fed)(opened("billing"))!

    expect(pairedOf(billing, "pulls").view).toEqual({ shape: "list", view: list })
    expect(pairedOf(billing, "quiet").view).toBeNull()
    expect(pairedOf(billing, "odd").view).toBeNull()
    render(<GardenBoard board={billing} onAct={() => {}} seat={null} onSeat={() => {}} />)
    expect(region("pulls").textContent).toContain("Cap retries per endpoint")
  })

  test("a region bound to the garden's canvas draws the canvas of that garden's Tendy; Home has one only once it has a Tendy", () => {
    const canvas = { name: "garden.canvas", params: {} }
    const drawing = lockedBoard({ id: "drawing", regions: [{ id: "canvas", title: null, area: { column: 1, row: 1, columns: 12, rows: 1 }, component: "canvas", source: canvas }] })
    const drawn = gardenWith({ billing: drawing, name: "Billing rewrite", roles: ROLES, home: drawing })

    expect(viewOf(boardsOfSnapshot(drawn)(opened("billing"))!, "canvas", "canvas")).toEqual({ tendy: "billing", asks: [] })
    expect(pairedOf(boardsOfSnapshot(drawn)(HOME)!, "canvas").view).toBeNull()
    expect(viewOf(boardsOfSnapshot({ ...drawn, homeGarden: { board: drawing, tendy: { kind: "tendy", id: "billing" } } })(HOME)!, "canvas", "canvas")).toEqual({ tendy: "billing", asks: [] })
  })

  test("every board keeps its Tendy: it offers to talk where the board does not draw its conversation, and carries who it is", () => {
    const boards = boardsOfSnapshot(SNAPSHOT)

    expect(boards(HOME)!.tendy).toEqual({ name: "Home", palette: "home", role: null, facts: ["4 Tendies"], bubble: "1 ask waits on you.", talk: expect.objectContaining({ kind: "choose" }), canSpawn: true })
    expect(boards(opened("billing"))!.tendy).toMatchObject({ name: "Billing rewrite", role: "Leads", facts: ["idle", "in Home", "3 Tendies"], talk: null })
    expect(boardsOfSnapshot(withBillingBoard(lockedBoard(STARTER_BOARDS.blank)))(opened("billing"))!.tendy).toMatchObject({ name: "Billing rewrite", talk: { kind: "tendy", tendy: "billing" } })
  })

  test("a Tendy no snapshot shows has no board", () => {
    expect(boardsOfSnapshot(SNAPSHOT)(opened("gone"))).toBeNull()
  })

  test("an answer names the ask's request and the exact value of the option pressed", () => {
    const garden = gardenOf(SNAPSHOT)

    expect(answerOf(garden, "tidal-wren", "B")).toEqual({ session: "tidal-wren", request: "request-7", value: "plan" })
    expect(answerOf(garden, "tidal-wren", "C")).toBeNull()
    expect(answerOf(garden, "quiet-heron", "A")).toBeNull()
  })

  test("a proposal draws in place: an added region joins the board, a moved one stands where it would go, a removed one stays until the lock, and the board counts the changes", () => {
    const proposed: WireBoard = {
      template: SAMPLE_BOARDS.garden,
      proposals: [
        { id: "p-1", edit: { kind: "move", region: "asks", area: { column: 1, row: 5, columns: 4, rows: 1 } }, by: { kind: "tendy", sessionId: "tidal-wren" }, at: minutesAgo(2) },
        { id: "p-2", edit: { kind: "remove", region: "conversation" }, by: { kind: "person" }, at: minutesAgo(1) },
        {
          id: "p-3",
          edit: { kind: "add", region: { id: "note", title: "Note", area: { column: 5, row: 5, columns: 4, rows: 1 }, component: "drawn", source: { name: "garden.drawing", params: { drawing: "note" } } } },
          by: { kind: "role", role: "workers" },
          at: minutesAgo(1),
        },
      ],
    }
    const billing = boardsOfSnapshot(withBillingBoard(proposed))(opened("billing"))!

    expect(billing.regions.map(({ region, proposals }) => [region.id, region.area.row, proposals])).toEqual([
      ["tendy", 1, []],
      ["tendies", 2, []],
      ["conversation", 3, [{ id: "p-2", change: "remove", by: "you" }]],
      ["asks", 5, [{ id: "p-1", change: "move", by: "tidal-wren" }]],
      ["note", 5, [{ id: "p-3", change: "add", by: "Workers" }]],
    ])
    expect(billing.layout).toEqual({ kind: "changes", count: 3 })
  })

  test("a region removed and then added again under the same id draws once, where the add puts it, with both proposals waiting on it", () => {
    const readded = { ...SAMPLE_BOARDS.garden.regions.find((each) => each.id === "asks")!, area: { column: 1, row: 6, columns: 6, rows: 1 } }
    const proposed: WireBoard = {
      template: SAMPLE_BOARDS.garden,
      proposals: [
        { id: "p-1", edit: { kind: "remove", region: "asks" }, by: { kind: "person" }, at: minutesAgo(2) },
        { id: "p-2", edit: { kind: "add", region: readded }, by: { kind: "tendy", sessionId: "tidal-wren" }, at: minutesAgo(1) },
      ],
    }
    const billing = boardsOfSnapshot(withBillingBoard(proposed))(opened("billing"))!

    const asks = billing.regions.filter(({ region }) => region.id === "asks")
    expect(asks.map(({ region }) => region)).toEqual([readded])
    expect(asks[0]!.proposals.map((each) => [each.id, each.change])).toEqual([
      ["p-1", "remove"],
      ["p-2", "add"],
    ])
  })

  test("a proposal by a Tendy no snapshot shows any more reads as the id it was made by", () => {
    const proposed: WireBoard = { ...GARDEN, proposals: [{ id: "p-1", edit: { kind: "remove", region: "asks" }, by: { kind: "tendy", sessionId: "long-gone" }, at: minutesAgo(1) }] }

    expect(pairedOf(boardsOfSnapshot(withBillingBoard(proposed))(opened("billing"))!, "asks").proposals).toEqual([{ id: "p-1", change: "remove", by: "long-gone" }])
  })

  test("Home's Tendy that is unlisted reads as not set: Home's floating Tendy offers the Tendies to choose one, and says nothing", () => {
    const hidden = tendy("hidden", { name: "Hidden", role: "leads", parent: null, conversation: working("Thinking."), board: GARDEN, machine: "local", minutes: 5 })
    const snapshot = snapshotOf({
      revision: 3,
      roles: ROLES,
      tendies: [billingOn(GARDEN, "Billing rewrite"), ...WORKING_TENDIES, { ...hidden, session: { ...hidden.session, unlisted: true } }],
      home: HOME_BOARD,
      homeTendy: { kind: "tendy", id: "hidden" },
      pins: [],
    })
    const home = boardsOfSnapshot(snapshot)(HOME)!

    expect(home.tendy).toMatchObject({ name: "Home", talk: { kind: "choose" } })
    expect(viewOf(home, "tendy", "tendy").said).toBe("")
  })
})

const placed = (id: string, held: string, parent: string | null): Planted =>
  tendy(id, { name: id, role: held, parent, conversation: null, board: GARDEN, machine: "local", minutes: 5 })

const PLACING: TendBoardSnapshot = (() => {
  const hidden = placed("hidden", "leads", null)
  return snapshotOf({
    revision: 1,
    roles: [
      role("leads", "Leads", { agent: null, frame: null }),
      role("workers", "Workers", { agent: "pi", frame: null }),
      { ...role("mine", "Mine", { agent: "pi", frame: null }), ownerSessionId: "lead" },
    ],
    tendies: [
      placed("lead", "leads", null),
      { ...hidden, session: { ...hidden.session, unlisted: true } },
      placed("w1", "workers", "lead"),
      placed("w2", "workers", "w1"),
      placed("stray", "workers", "nowhere"),
      placed("a", "workers", "b"),
      placed("b", "workers", "a"),
      placed("seen", "workers", "hidden"),
    ],
    home: HOME_BOARD,
    homeTendy: { kind: "none" },
    pins: [],
  })
})()

const everyRow = (rows: readonly TendyRowView[]): readonly TendyRowView[] => rows.flatMap((row) => [row, ...everyRow(row.started)])

const movesIn = (snapshot: TendBoardSnapshot) =>
  everyRow(viewOf(boardsOfSnapshot(snapshot)(HOME)!, "tendies", "tendies").tendies).map(({ id, moves }) => [
    id,
    moves.parent,
    moves.roles.map((choice) => choice.value),
    moves.parents.map((choice) => choice.value),
  ])

describe("where a Tendy may be placed", () => {
  test("a row may move under Home first, then under every listed Tendy of any role, in the order Tendies grow, never itself or one inside its own garden; its roles are every role no Tendy owns", () => {
    expect(movesIn(PLACING)).toEqual([
      ["lead", "home", ["leads", "workers"], ["home", "stray", "seen", "a", "b"]],
      ["w1", "lead", ["leads", "workers"], ["home", "lead", "stray", "seen", "a", "b"]],
      ["w2", "w1", ["leads", "workers"], ["home", "lead", "w1", "stray", "seen", "a", "b"]],
      ["stray", "home", ["leads", "workers"], ["home", "lead", "w1", "w2", "seen", "a", "b"]],
      ["seen", "home", ["leads", "workers"], ["home", "lead", "w1", "w2", "stray", "a", "b"]],
      ["a", "home", ["leads", "workers"], ["home", "lead", "w1", "w2", "stray", "seen"]],
      ["b", "a", ["leads", "workers"], ["home", "lead", "w1", "w2", "stray", "seen", "a"]],
    ])
  })

  test("a new Tendy may start in any role with an agent that no Tendy owns; a garden whose Tendy the snapshot does not list offers none", () => {
    const offered = (garden: string) => gardenOf(PLACING).rolesOffered(garden).map((choice) => choice.value)

    expect([offered("home"), offered("lead"), offered("w1"), offered("hidden"), offered("gone")]).toEqual([["workers"], ["workers"], ["workers"], [], []])
  })
})

const REMOTE = { machineId: "brian@dev.internal", label: "dev-brian" } as const

const machineSnapshot = (revision: number, roles: readonly Role[], tendies: readonly Planted[]): WireSnapshot =>
  snapshotOf({ revision, roles, tendies, home: HOME_BOARD, homeTendy: { kind: "none" }, pins: [] })

const mutableSource = (snapshot: WireSnapshot): SnapshotSource => ({ current: () => snapshot, subscribe: () => () => {} })

const mergedWithRemoteTendy = (): TendBoardSnapshot => {
  const merger = createSnapshotMerger({
    local: mutableSource(
      machineSnapshot(1, [role("leads", "Leads", { agent: null, frame: null })], [
        tendy("lead", { name: "Lead", role: "leads", parent: null, conversation: null, board: GARDEN, machine: "local", minutes: 5 }),
      ]),
    ),
  })
  const machine = merger.machine(REMOTE.machineId, REMOTE.label)
  machine.registerStation("nursery", "Nursery")
  machine.beginStream("peer", "stream").publish(
    machineSnapshot(4, [role("nursery", "Nursery", { agent: null, frame: null })], [
      tendy("far", { name: "Far", role: "nursery", parent: "lead", conversation: working("Reading the second commit."), board: GARDEN, machine: REMOTE.machineId, minutes: 5 }),
    ]),
  )
  return merger.current() as TendBoardSnapshot
}

describe("a Tendy on another machine", () => {
  test("the merged snapshot lists it on its parent's board under its parent, marked with its machine in plain words", () => {
    const merged = mergedWithRemoteTendy()
    const lead = boardsOfSnapshot(merged)(opened("lead"))!

    expect(viewOf(lead, "tendies", "tendies").tendies).toEqual([expect.objectContaining({ id: "far", name: "Far", machine: "dev-brian", state: "working" })])
    render(<GardenBoard board={lead} onAct={() => {}} seat={null} onSeat={() => {}} />)
    expect(region("tendies").querySelector('[data-tendy-mark="far"]')!.getAttribute("data-state")).toBe("working")
    fireEvent.click(region("tendies").querySelector('button[aria-expanded="false"]')!)
    const far = region("tendies").querySelector('[data-tendy="far"]') as HTMLElement
    expect(within(far).getByText("on dev-brian")).toBeDefined()
    expect(within(far).getByText("Nursery")).toBeDefined()

    const home = boardsOfSnapshot(merged)(HOME)!
    expect(viewOf(home, "tendies", "tendies").tendies.map((row) => [row.id, row.machine, row.started.map((child) => [child.id, child.machine])])).toEqual([
      ["lead", null, [["far", "dev-brian"]]],
    ])
  })
})

const questionOf = (question: string, labels: readonly string[]): AskQuestion => ({ question, options: labels.map((label) => ({ label, consequence: "" })), answer: { kind: "words" } })

const tendAsk = (id: string, questions: readonly AskQuestion[], about: SessionAsk["about"]): SessionAsk => ({
  id,
  askedAt: minutesAgo(3),
  raisedBy: { kind: "agent" },
  context: "Choosing storage",
  questions,
  wait: { waits: true },
  answer: null,
  ...(about === undefined ? {} : { about }),
})

const ON_PLAN = { board: "plan", shape: "doc", element: "intro" } as const

const keyed = (session: string, ask: SessionAsk) => ({ key: `${session}/${ask.id}`, ask })

const BY_SESSION = new Map([
  ["quiet-heron", [keyed("quiet-heron", tendAsk("ask:db", [questionOf("Which database?", ["Postgres", "SQLite"])], ON_PLAN))]],
  ["calm-moth", [
    keyed("calm-moth", tendAsk("ask:two", [questionOf("Which region?", ["us"]), questionOf("Which size?", ["small"])], undefined)),
    keyed("calm-moth", tendAsk("ask:secret", [{ question: "Paste the token", options: [], answer: { kind: "secret" } }], undefined)),
  ]],
])

const TEND_ASKS: TendAsks = { phase: "ready", bySession: BY_SESSION }

describe("Tend asks in Needs you", () => {
  test("Home lists every Tendy's open Tend asks beside the program questions, keyed by ask, with options only for one question that is no secret", () => {
    const asks = viewOf(boardsWithAsks(SNAPSHOT, TEND_ASKS)(HOME)!, "asks", "asks").asks

    expect(asks.map((ask) => [ask.key, ask.who.id, ask.question, ask.questions, ask.options.map((option) => option.label), ask.about])).toEqual([
      ["tidal-wren", "tidal-wren", "Make the cap a setting per endpoint, or per plan?", 1, ["Per endpoint", "Per plan"], null],
      ["quiet-heron/ask:db", "quiet-heron", "Which database?", 1, ["Postgres", "SQLite"], ON_PLAN],
      ["calm-moth/ask:two", "calm-moth", "Which region?", 2, [], null],
      ["calm-moth/ask:secret", "calm-moth", "Paste the token", 1, [], null],
    ])
    expect(asks[1]!.at).toBe("3m")
  })

  test("a Tendy's board lists the Tend asks of that Tendy and the Tendies it started, and its canvas carries the asks about a thing on it", () => {
    const heron = boardsWithAsks(SNAPSHOT, TEND_ASKS)(opened("quiet-heron"))!
    expect(viewOf(heron, "asks", "asks").asks.map((ask) => ask.key)).toEqual(["quiet-heron/ask:db", "calm-moth/ask:two", "calm-moth/ask:secret"])
    expect(viewOf(boardsWithAsks(SNAPSHOT, TEND_ASKS)(opened("calm-moth"))!, "asks", "asks").asks.map((ask) => ask.key)).toEqual(["calm-moth/ask:two", "calm-moth/ask:secret"])

    const canvas: WireBoard = lockedBoard({ id: "canvas", regions: [{ id: "canvas", title: null, area: { column: 1, row: 1, columns: 12, rows: 1 }, component: "canvas", source: { name: "garden.canvas", params: {} } }] })
    const drawn = snapshotOf({ revision: 3, roles: ROLES, tendies: [billingOn(GARDEN, "Billing rewrite"), ...WORKING_TENDIES.map((planted) => planted.session.id === "quiet-heron" ? { ...planted, session: { ...planted.session, board: canvas } } : planted)], home: HOME_BOARD, homeTendy: { kind: "none" }, pins: [] })
    expect(viewOf(boardsWithAsks(drawn, TEND_ASKS)(opened("quiet-heron"))!, "canvas", "canvas").asks.map((ask) => ask.key)).toEqual(["quiet-heron/ask:db"])
  })

  test("a pressed option answers the Tend ask with the option's words; a card of several questions says how many and offers only Open; Open on an ask about a thing goes there", () => {
    const acts: unknown[] = []
    render(<GardenBoard board={boardsWithAsks(SNAPSHOT, TEND_ASKS)(HOME)!} onAct={(act) => void acts.push(act)} seat={null} onSeat={() => {}} />)
    const db = region("asks").querySelector('[data-ask="quiet-heron/ask:db"]') as HTMLElement
    const two = region("asks").querySelector('[data-ask="calm-moth/ask:two"]') as HTMLElement

    fireEvent.click(within(db).getByRole("button", { name: "B · SQLite" }))
    expect(within(db).getByText("on the canvas")).toBeDefined()
    fireEvent.click(within(db).getByRole("button", { name: "Open quiet-heron" }))
    expect(within(two).getByText("2 questions")).toBeDefined()
    expect(within(two).getAllByRole("button").map((button) => button.textContent)).toEqual(["Open"])
    fireEvent.click(within(two).getByRole("button", { name: "Open calm-moth" }))
    expect(acts).toEqual([
      { kind: "answer-ask", tendy: "quiet-heron", ask: "ask:db", value: "SQLite" },
      { kind: "open-at", tab: { kind: "tendy", id: "quiet-heron", name: "quiet-heron" }, about: ON_PLAN },
      { kind: "open", tab: { kind: "tendy", id: "calm-moth", name: "calm-moth" } },
    ])
  })

  test("while Tend's questions are still being read, Needs you does not say nothing waits", () => {
    const asks = viewOf(boardsWithAsks(SNAPSHOT, { phase: "loading" })(opened("quiet-heron"))!, "asks", "asks")
    expect(asks).toEqual({ asks: [], troubles: [], read: { phase: "loading" } })
    render(<GardenBoard board={boardsWithAsks(SNAPSHOT, { phase: "loading" })(opened("quiet-heron"))!} onAct={() => {}} seat={null} onSeat={() => {}} />)
    expect(within(region("asks")).queryByText("Nothing waits on you.")).toBeNull()
  })

  test("when Tend's questions could not be read, Needs you says so with the reason and Retry reads them again", () => {
    const acts: unknown[] = []
    render(<GardenBoard board={boardsWithAsks(SNAPSHOT, { phase: "failed", message: "the daemon did not answer" })(opened("quiet-heron"))!} onAct={(act) => void acts.push(act)} seat={null} onSeat={() => {}} />)
    const asks = within(region("asks"))
    expect(asks.getByText("Tend's questions could not be read: the daemon did not answer")).toBeDefined()
    expect(asks.queryByText("Nothing waits on you.")).toBeNull()
    fireEvent.click(asks.getByRole("button", { name: "Retry" }))
    expect(acts).toEqual([{ kind: "read-asks" }])
  })
})
