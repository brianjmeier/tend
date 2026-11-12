import "../../renderer/test-support/test-dom"

import { afterEach, describe, expect, test } from "bun:test"
import { cleanup, render, within } from "../../renderer/test-support/render"

import type { WireSnapshot } from "../../protocol/src/board-snapshot"
import type { TendBoardSnapshot } from "../../protocol/src/client"
import { lockedBoard, type GardenBoard as WireBoard } from "../../protocol/src/garden-board"
import { createSnapshotMerger, type SnapshotSource } from "../../protocol/src/snapshot-merge"
import { STARTER_BOARDS } from "../../protocol/src/garden-starter-boards"
import type { Shape } from "../../protocol/src/garden-template"
import { asking, minutesAgo, role, snapshotOf, tendy, working, WORLD_NOW, type Planted, type Role } from "../test-support/world"
import { GardenBoard } from "./board"
import { answerOf, boardsOf, gardenOf } from "./snapshot-boards"
import type { Board, ShapeViews, Tab } from "./views"

afterEach(cleanup)

const NOW = WORLD_NOW

const GARDEN = lockedBoard(STARTER_BOARDS.garden)
const HOME_BOARD = lockedBoard(STARTER_BOARDS.home)

const ASKING = asking("Make the cap a setting per endpoint, or per plan?", [["endpoint", "Per endpoint"], ["plan", "Per plan"]], "request-7")

const LEADS = role("leads", "Leads", { childRoles: ["workers"], agent: null, frame: null })
const WORKERS = role("workers", "Workers", { childRoles: [], agent: "pi", frame: null })
const PANTRY = role("pantry", "Pantry", { childRoles: [], agent: null, frame: { kind: "loop-failing", detail: "disk 94%, new leases paused" } })

const billingOn = (board: WireBoard, name: string): Planted => tendy("billing", { name, role: "leads", parent: null, conversation: null, board, machine: "local", minutes: 5 })

const WORKING_TENDIES: readonly Planted[] = [
  tendy("tidal-wren", { name: "tidal-wren", role: "workers", parent: "billing", conversation: ASKING, board: GARDEN, machine: "local", minutes: 5 }),
  tendy("quiet-heron", { name: "quiet-heron", role: "workers", parent: "billing", conversation: working("Reading the second commit."), board: GARDEN, machine: "local", minutes: 5 }),
  tendy("calm-moth", { name: "calm-moth", role: "workers", parent: "quiet-heron", conversation: null, board: GARDEN, machine: "local", minutes: 14 }),
]

const gardenWith = ({ billing, name, roles, home }: { readonly billing: WireBoard; readonly name: string; readonly roles: readonly Role[]; readonly home: WireBoard }): TendBoardSnapshot =>
  snapshotOf({ revision: 3, roles, tendies: [billingOn(billing, name), ...WORKING_TENDIES], home, homeTendy: { kind: "none" }, pins: [] })

const ROLES: readonly Role[] = [LEADS, WORKERS, PANTRY]

const SNAPSHOT: TendBoardSnapshot = gardenWith({ billing: GARDEN, name: "Billing rewrite", roles: ROLES, home: HOME_BOARD })

const withBillingBoard = (drawn: WireBoard): TendBoardSnapshot => gardenWith({ billing: drawn, name: "Billing rewrite", roles: ROLES, home: HOME_BOARD })

const grownOf = (snapshot: TendBoardSnapshot) => {
  const grown = gardenOf(snapshot)
  if (grown === null) throw new Error("The snapshot carries no gardens.")
  return grown
}

const boardsOfSnapshot = (snapshot: TendBoardSnapshot): ((tab: Tab) => Board | null) => boardsOf(grownOf(snapshot), NOW)

const pairedOf = (board: Board, region: string) => {
  const found = board.regions.find((each) => each.region.id === region)
  if (found === undefined) throw new Error(`${board.name} draws no ${region}.`)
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
    expect(home.regions.map(({ region }) => region)).toEqual([...STARTER_BOARDS.home.regions])
    expect(viewOf(home, "tendy", "tendy")).toMatchObject({ garden: "home", name: "Home", role: null, layout: { kind: "locked" } })
    expect(viewOf(home, "asks", "asks").asks).toEqual([
      {
        id: "tidal-wren",
        who: { id: "tidal-wren", name: "tidal-wren", role: "Workers", garden: "Billing rewrite" },
        at: "5m",
        question: "Make the cap a setting per endpoint, or per plan?",
        options: [
          { key: "A", label: "Per endpoint" },
          { key: "B", label: "Per plan" },
        ],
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
    expect(billing.regions.map(({ region }) => region)).toEqual([...STARTER_BOARDS.garden.regions])
    expect(rows.map((row) => [row.id, row.state, row.line, row.age, row.started.map((child) => child.id)])).toEqual([
      ["tidal-wren", "needs", "Make the cap a setting per endpoint, or per plan?", "5m", []],
      ["quiet-heron", "working", "Reading the second commit.", "5m", ["calm-moth"]],
    ])
    expect(rows[1]!.started[0]).toMatchObject({ id: "calm-moth", state: "idle", age: "14m", machine: null })
    expect(viewOf(billing, "tendy", "tendy")).toMatchObject({ garden: "billing", name: "Billing rewrite", role: "Leads", facts: ["idle", "in Home", "3 Tendies"], canStart: true })
    expect(viewOf(billing, "conversation", "conversation")).toEqual({ tendy: "billing" })
    expect(viewOf(boardsOfSnapshot(SNAPSHOT)(opened("tidal-wren"))!, "tendy", "tendy")).toMatchObject({ role: "Workers", facts: ["needs you", "in Billing rewrite"], canStart: false })
  })

  test("a row's moves offer the roles its parent offers, and every garden it may grow in that offers its role, never one inside its own", () => {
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
      ],
    })
  })

  test("a header offers New Tendy only where the New Tendy dialog would list a role: a garden whose roles have no agent offers none", () => {
    const agentless = gardenWith({ billing: GARDEN, name: "Billing rewrite", roles: ROLES.map(({ agent: _agent, ...each }) => each), home: HOME_BOARD })
    const header = (snapshot: TendBoardSnapshot, tab: Tab) => viewOf(boardsOfSnapshot(snapshot)(tab)!, "tendy", "tendy")

    const offered = (snapshot: TendBoardSnapshot, garden: string) => grownOf(snapshot).rolesOffered(garden)

    expect(offered(SNAPSHOT, "billing")).toEqual([{ value: "workers", label: "Workers" }])
    expect([header(SNAPSHOT, HOME).canStart, header(SNAPSHOT, opened("billing")).canStart]).toEqual([true, true])
    expect(offered(agentless, "billing")).toEqual([])
    expect(offered(agentless, "home")).toEqual([])
    expect([header(agentless, HOME).canStart, header(agentless, opened("billing")).canStart]).toEqual([false, false])
    render(<GardenBoard board={boardsOfSnapshot(agentless)(HOME)!} onAct={() => {}} />)
    expect(within(region("tendy")).queryByRole("button", { name: "New Tendy" })).toBeNull()
  })

  test("a region bound to a station's own source draws what that station's draw feeds under its name, whatever params the region gives; an unfed or unknown shape stays empty", () => {
    const pulls = { id: "pulls", title: "Pull requests", area: { column: 1, row: 5, columns: 6, rows: 1 }, component: "bound-list" as const, source: { name: "prs.open", params: { repo: "acme/billing" } } }
    const quiet = { ...pulls, id: "quiet", source: { name: "prs.closed", params: {} } }
    const odd = { ...pulls, id: "odd", source: { name: "prs.odd", params: {} } }
    const list = { from: "github · 2m", items: [{ id: "#41", title: "Cap retries per endpoint", end: "2h", word: "review", tone: "warn" as const }] }
    const prs = { ...role("prs", "PRs", { childRoles: [], agent: null, frame: null }), draw: { rows: [], sources: { open: { shape: "list", view: list }, odd: { shape: "spreadsheet", view: {} } } } }
    const fed = gardenWith({ billing: lockedBoard({ ...STARTER_BOARDS.garden, regions: [...STARTER_BOARDS.garden.regions, pulls, quiet, odd] }), name: "Billing rewrite", roles: [...ROLES, prs], home: HOME_BOARD })
    const billing = boardsOfSnapshot(fed)(opened("billing"))!

    expect(pairedOf(billing, "pulls").view).toEqual({ shape: "list", view: list })
    expect(pairedOf(billing, "quiet").view).toBeNull()
    expect(pairedOf(billing, "odd").view).toBeNull()
    render(<GardenBoard board={billing} onAct={() => {}} />)
    expect(region("pulls").textContent).toContain("Cap retries per endpoint")
  })

  test("a region bound to the garden's canvas draws the canvas of that garden's Tendy; Home has one only once it has a Tendy", () => {
    const canvas = { name: "garden.canvas", params: {} }
    const drawing = lockedBoard({ id: "drawing", regions: [{ id: "canvas", title: null, area: { column: 1, row: 1, columns: 12, rows: 1 }, component: "canvas", source: canvas }] })
    const drawn = gardenWith({ billing: drawing, name: "Billing rewrite", roles: ROLES, home: drawing })

    expect(viewOf(boardsOfSnapshot(drawn)(opened("billing"))!, "canvas", "canvas")).toEqual({ tendy: "billing" })
    expect(pairedOf(boardsOfSnapshot(drawn)(HOME)!, "canvas").view).toBeNull()
    expect(viewOf(boardsOfSnapshot({ ...drawn, homeGarden: { board: drawing, tendy: { kind: "tendy", id: "billing" } } })(HOME)!, "canvas", "canvas")).toEqual({ tendy: "billing" })
  })

  test("the Tendy floats over a board that draws neither its conversation nor its canvas, and stays off one that does", () => {
    const boards = boardsOfSnapshot(SNAPSHOT)

    expect(boards(HOME)!.tendy).toEqual({ name: "Home", palette: "home", bubble: "1 ask waits on you.", talk: expect.objectContaining({ kind: "choose" }) })
    expect(boards(opened("billing"))!.tendy).toBeNull()
    expect(boardsOfSnapshot(withBillingBoard(lockedBoard(STARTER_BOARDS.blank)))(opened("billing"))!.tendy).toMatchObject({ name: "Billing rewrite", talk: { kind: "tendy", tendy: "billing" } })
  })

  test("a Tendy no snapshot shows has no board, and an old daemon's snapshot without Home's garden draws none", () => {
    expect(boardsOfSnapshot(SNAPSHOT)(opened("gone"))).toBeNull()
    expect(gardenOf({ revision: 1, stations: [] })).toBeNull()
  })

  test("an answer names the ask's request and the exact value of the option pressed", () => {
    const garden = grownOf(SNAPSHOT)

    expect(answerOf(garden, "tidal-wren", "B")).toEqual({ session: "tidal-wren", request: "request-7", value: "plan" })
    expect(answerOf(garden, "tidal-wren", "C")).toBeNull()
    expect(answerOf(garden, "quiet-heron", "A")).toBeNull()
  })

  test("a proposal draws in place: an added region joins the board, a moved one stands where it would go, a removed one stays until the lock, and the header counts the changes", () => {
    const proposed: WireBoard = {
      template: STARTER_BOARDS.garden,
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
      ["conversation", 3, [{ id: "p-2", region: "conversation", change: "remove", by: "you" }]],
      ["asks", 5, [{ id: "p-1", region: "asks", change: "move", by: "tidal-wren" }]],
      ["note", 5, [{ id: "p-3", region: "note", change: "add", by: "Workers" }]],
    ])
    expect(viewOf(billing, "tendy", "tendy").layout).toEqual({ kind: "changes", count: 3 })
  })

  test("a region removed and then added again under the same id draws once, where the add puts it, with both proposals waiting on it", () => {
    const readded = { ...STARTER_BOARDS.garden.regions.find((each) => each.id === "asks")!, area: { column: 1, row: 6, columns: 6, rows: 1 } }
    const proposed: WireBoard = {
      template: STARTER_BOARDS.garden,
      proposals: [
        { id: "p-1", edit: { kind: "remove", region: "asks" }, by: { kind: "person" }, at: minutesAgo(2) },
        { id: "p-2", edit: { kind: "add", region: readded }, by: { kind: "tendy", sessionId: "tidal-wren" }, at: minutesAgo(1) },
      ],
    }
    const billing = boardsOfSnapshot(withBillingBoard(proposed))(opened("billing"))!

    const asks = billing.regions.filter(({ region }) => region.id === "asks")
    expect(asks.map(({ region }) => region)).toEqual([readded])
    expect(asks[0]!.proposals.map((each) => [each.id, each.region, each.change])).toEqual([
      ["p-1", "asks", "remove"],
      ["p-2", "asks", "add"],
    ])
  })

  test("each board carries its garden's name as the snapshot has it now", () => {
    const renamed = gardenWith({ billing: GARDEN, name: "Billing, take two", roles: ROLES, home: HOME_BOARD })

    expect(boardsOfSnapshot(SNAPSHOT)(HOME)!.name).toBe("Home")
    expect(boardsOfSnapshot(SNAPSHOT)(opened("billing"))!.name).toBe("Billing rewrite")
    expect(boardsOfSnapshot(renamed)(opened("billing"))!.name).toBe("Billing, take two")
  })

  test("a proposal by a Tendy no snapshot shows any more reads as the id it was made by", () => {
    const proposed: WireBoard = { ...GARDEN, proposals: [{ id: "p-1", edit: { kind: "remove", region: "asks" }, by: { kind: "tendy", sessionId: "long-gone" }, at: minutesAgo(1) }] }

    expect(pairedOf(boardsOfSnapshot(withBillingBoard(proposed))(opened("billing"))!, "asks").proposals).toEqual([{ id: "p-1", region: "asks", change: "remove", by: "long-gone" }])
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

  test("asked twice for the same tab, one snapshot's boards hand back the board they built", () => {
    const boards = boardsOfSnapshot(SNAPSHOT)

    expect(boards(HOME)).toBe(boards(HOME)!)
    expect(boards(opened("billing"))).toBe(boards({ kind: "tendy", id: "billing", name: "an older name" })!)
  })
})

const REMOTE = { machineId: "brian@dev.internal", label: "dev-brian" } as const

const started = (id: string, parent: string | null, machine: string): Planted =>
  tendy(id, { name: id, role: "workers", parent, conversation: null, board: GARDEN, machine, minutes: 5 })

const near = (id: string, parent: string | null): Planted => started(id, parent, "local")

const machineSnapshot = (revision: number, roles: readonly Role[], tendies: readonly Planted[]): WireSnapshot =>
  snapshotOf({ revision, roles, tendies, home: HOME_BOARD, homeTendy: { kind: "none" }, pins: [] })

const grownIn = (snapshot: TendBoardSnapshot) => grownOf(snapshot).tendies

const treeOf = (tendies: readonly Planted[]) => grownIn(machineSnapshot(1, [WORKERS], tendies)).map(({ session, parent }) => [session.id, parent])

describe("the tree of Tendies", () => {
  test("each Tendy grows under the Tendy that started it, parents before children, whatever order they arrive in", () => {
    expect(treeOf([near("child", "lead"), near("grandchild", "child"), near("lead", null)]))
      .toEqual([["lead", "home"], ["child", "lead"], ["grandchild", "child"]])
  })

  test("a Tendy whose parent is not in the tree is in Home, and so are Tendies caught in a loop", () => {
    expect(treeOf([near("stray", "unreachable"), near("a", "b"), near("b", "a"), near("self", "self")]))
      .toEqual([["stray", "home"], ["self", "home"], ["a", "home"], ["b", "a"]])
  })

  test("an unlisted Tendy is in no tree, and a Tendy it started is in Home", () => {
    const hidden = near("hidden", null)
    expect(treeOf([{ ...hidden, session: { ...hidden.session, unlisted: true } }, near("seen", "hidden")])).toEqual([["seen", "home"]])
  })

  test("a Tendy carries its own board, its machine, and the roles its station lets it start", () => {
    const drawn = lockedBoard(STARTER_BOARDS.blank)
    const [lead, far] = grownIn(
      machineSnapshot(1, [LEADS, WORKERS], [
        tendy("lead", { name: "lead", role: "leads", parent: null, conversation: null, board: drawn, machine: "local", minutes: 5 }),
        started("far", "lead", REMOTE.machineId),
      ]),
    )
    expect([lead, far].map((grown) => [grown!.session.id, grown!.session.displayName, grown!.parent, grown!.session.machine, grown!.session.board, grown!.station.childRoles, grown!.station.id])).toEqual([
      ["lead", "lead", "home", "local", drawn, ["workers"], "leads"],
      ["far", "far", "lead", REMOTE.machineId, GARDEN, [], "workers"],
    ])
  })
})

const mutableSource = (snapshot: WireSnapshot): SnapshotSource => ({ current: () => snapshot, subscribe: () => () => {} })

const mergedWithRemoteTendy = (): TendBoardSnapshot => {
  const merger = createSnapshotMerger({
    local: mutableSource(
      machineSnapshot(1, [role("leads", "Leads", { childRoles: ["nursery"], agent: null, frame: null })], [
        tendy("lead", { name: "Lead", role: "leads", parent: null, conversation: null, board: GARDEN, machine: "local", minutes: 5 }),
      ]),
    ),
  })
  const machine = merger.machine(REMOTE.machineId, REMOTE.label)
  machine.registerStation("nursery", "Nursery")
  machine.beginStream("peer", "stream").publish(
    machineSnapshot(4, [role("nursery", "Nursery", { childRoles: ["workers"], agent: null, frame: null })], [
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
    render(<GardenBoard board={lead} onAct={() => {}} />)
    const far = region("tendies").querySelector('[data-tendy="far"]') as HTMLElement
    expect(within(far).getByText("on dev-brian")).toBeDefined()
    expect(within(far).getByText("Nursery")).toBeDefined()

    const home = boardsOfSnapshot(merged)(HOME)!
    expect(viewOf(home, "tendies", "tendies").tendies.map((row) => [row.id, row.machine, row.started.map((child) => [child.id, child.machine])])).toEqual([
      ["lead", null, [["far", "dev-brian"]]],
    ])
  })
})

const publishing = (initial: WireSnapshot) => {
  let current = initial
  const subscribers = new Set<(snapshot: WireSnapshot) => void>()
  const source: SnapshotSource = {
    current: () => current,
    subscribe: (subscriber) => {
      subscribers.add(subscriber)
      return () => subscribers.delete(subscriber)
    },
  }
  const publish = (next: WireSnapshot): void => {
    current = next
    for (const subscriber of subscribers) subscriber(next)
  }
  return { source, publish }
}

const remoteTendy = (id: string, parent: string): Planted => started(id, parent, REMOTE.machineId)

const LEADS_ALONE = role("leads", "Leads", { childRoles: [], agent: null, frame: null })

const mergedTree = (merged: WireSnapshot) => grownIn(merged).map(({ session, parent }) => [session.id, parent, session.machine])

describe("the merged snapshot's tree of Tendies", () => {
  test("a remote Tendy nests under the Tendy that started it on the reading machine, and its own child under it", () => {
    const local = publishing(machineSnapshot(3, [LEADS_ALONE], [{ ...near("lead", null), role: "leads" }]))
    const merger = createSnapshotMerger({ local: local.source })
    const machine = merger.machine(REMOTE.machineId, REMOTE.label)
    machine.registerStation("workers", "Workers")
    machine.beginStream("daemon", "stream").publish(machineSnapshot(9, [WORKERS], [remoteTendy("far", "lead"), remoteTendy("farther", "far")]))
    expect(mergedTree(merger.current())).toEqual([["lead", "home", "local"], ["far", "lead", REMOTE.machineId], ["farther", "far", REMOTE.machineId]])
  })

  test("a Tendy whose parent no machine shows is in Home", () => {
    const merger = createSnapshotMerger({ local: publishing(machineSnapshot(3, [], [])).source })
    const machine = merger.machine(REMOTE.machineId, REMOTE.label)
    machine.registerStation("workers", "Workers")
    machine.beginStream("daemon", "stream").publish(machineSnapshot(9, [WORKERS], [remoteTendy("stray", "unreachable")]))
    expect(mergedTree(merger.current())).toEqual([["stray", "home", REMOTE.machineId]])
  })

  test("a parent that arrives later takes its child in, and the merged snapshot is published again", () => {
    const local = publishing(machineSnapshot(3, [], []))
    const merger = createSnapshotMerger({ local: local.source })
    const machine = merger.machine(REMOTE.machineId, REMOTE.label)
    machine.registerStation("workers", "Workers")
    machine.beginStream("daemon", "stream").publish(machineSnapshot(9, [WORKERS], [remoteTendy("far", "lead")]))
    const before = merger.current()
    local.publish(machineSnapshot(4, [LEADS_ALONE], [{ ...near("lead", null), role: "leads" }]))
    expect(merger.current().revision).toBeGreaterThan(before.revision)
    expect(mergedTree(merger.current())).toEqual([["lead", "home", "local"], ["far", "lead", REMOTE.machineId]])
  })

  test("this machine's Tendies grow first, then each other machine's, whatever order the stations arrive in", () => {
    const reviewers = role("reviewers", "Reviewers", { childRoles: [], agent: null, frame: null })
    const tree = grownIn(machineSnapshot(1, [WORKERS, reviewers], [remoteTendy("far", "gone"), near("near", null), { ...started("other", null, "brian@another"), role: "reviewers" }])).map(({ session }) => session.id)
    expect(tree).toEqual(["near", "other", "far"])
  })
})
