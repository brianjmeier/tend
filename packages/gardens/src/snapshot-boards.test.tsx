import "../../renderer/test-support/test-dom"

import { afterEach, describe, expect, test } from "bun:test"
import { cleanup, render, within } from "../../renderer/test-support/render"

import type { WireSession, WireSnapshot, WireStation } from "../../protocol/src/board-snapshot"
import type { TendBoardSnapshot } from "../../protocol/src/client"
import type { GardenBoard as WireBoard } from "../../protocol/src/garden-board"
import { createSnapshotMerger, type SnapshotSource } from "../../protocol/src/snapshot-merge"
import { STARTER_BOARDS } from "../../protocol/src/garden-starter-boards"
import { sourceKey, type Shape } from "../../protocol/src/garden-template"
import { answerOf, boardsOf, gardenSnapshotOf, GardenBoard, rolesOffered, tendiesOf, type Board, type ShapeViews, type Tab } from "./index"

afterEach(cleanup)

const NOW = Date.parse("2026-11-11T12:00:00.000Z")
const minutesAgo = (minutes: number): string => new Date(NOW - minutes * 60_000).toISOString()

const board = (template: keyof typeof STARTER_BOARDS): WireBoard => ({ template: STARTER_BOARDS[template], proposals: [] })

const session = (id: string, name: string, more: Partial<WireSession>): WireSession => ({
  id,
  callsign: `called-${id}`,
  identityRevision: 0,
  displayName: name,
  alive: true,
  machine: "local",
  terminal: "fake",
  mail: { revision: 0, count: 0 },
  card: { station: null, agent: null },
  board: board("garden"),
  lastActiveAt: minutesAgo(5),
  ...more,
})

const station = (id: string, title: string, sessions: readonly WireSession[], frame: WireStation["frame"], childRoles: readonly string[]): WireStation => ({
  id,
  title,
  updatedRevision: 0,
  draw: null,
  childRoles: [...childRoles],
  view: null,
  sessions: [...sessions],
  frame,
})

const working = { program: "pi", status: "running" as const, revision: 1, epoch: 1, pendingRequests: 0, asks: { waiting: 0, open: 0 }, statusLine: "Reading the second commit." }
const asking = {
  program: "pi",
  status: "waiting" as const,
  revision: 1,
  epoch: 1,
  pendingRequests: 1,
  asks: { waiting: 1, open: 1 },
  question: "Make the cap a setting per endpoint, or per plan?",
  ask: { requestId: "request-7", kind: "select" as const, options: [{ value: "endpoint", label: "Per endpoint" }, { value: "plan", label: "Per plan" }] },
}

const SNAPSHOT: TendBoardSnapshot = {
  revision: 3,
  homeGarden: { board: board("home"), tendy: { kind: "none" } },
  stations: [
    station("leads", "Leads", [session("billing", "Billing rewrite", { subtitle: "acme/billing" })], null, ["workers"]),
    {
      ...station(
        "workers",
        "Workers",
        [
          session("tidal-wren", "tidal-wren", { parentId: "billing", conversation: asking }),
          session("quiet-heron", "quiet-heron", { parentId: "billing", conversation: working }),
          session("calm-moth", "calm-moth", { parentId: "quiet-heron", lastActiveAt: minutesAgo(14) }),
        ],
        null,
        [],
      ),
      agent: "pi",
    },
    station("pantry", "Pantry", [], { kind: "loop-failing", detail: "disk 94%, new leases paused" }, []),
  ],
  machinePins: [],
}

const withBillingBoard = (snapshot: TendBoardSnapshot, drawn: WireBoard): TendBoardSnapshot => ({
  ...snapshot,
  stations: snapshot.stations.map((each) => ({ ...each, sessions: each.sessions.map((one) => (one.id === "billing" ? { ...one, board: drawn } : one)) })),
})

const boardsOfSnapshot = (snapshot: TendBoardSnapshot): ((tab: Tab) => Board | null) => {
  const garden = gardenSnapshotOf(snapshot)
  if (garden === null) throw new Error("The snapshot carries no gardens.")
  return boardsOf(garden, NOW)
}

const viewOf = <S extends Shape>(board: Board, name: string, shape: S): ShapeViews[S] => {
  const found = board.sources[sourceKey({ name, params: {} })]
  if (found === undefined || found.shape !== shape) throw new Error(`${name} sent no ${shape}.`)
  return found.view as ShapeViews[S]
}

const HOME: Tab = { kind: "home" }
const opened = (id: string): Tab => ({ kind: "tendy", id, name: id })
const region = (id: string): HTMLElement => document.querySelector(`[data-region="${id}"]`) as HTMLElement

describe("the boards drawn from a snapshot", () => {
  test("Home draws its own board with every core source bound: its Tendy, the Tendies under it, their asks and what always runs", () => {
    const home = boardsOfSnapshot(SNAPSHOT)(HOME)!

    expect(home.garden).toBe("home")
    expect(home.template).toEqual(STARTER_BOARDS.home)
    expect(viewOf(home, "garden.tendy", "tendy")).toMatchObject({ garden: "home", name: "Home", role: null, layout: { kind: "locked" } })
    expect(viewOf(home, "garden.asks", "asks").asks).toEqual([
      {
        id: "tidal-wren",
        who: { id: "tidal-wren", name: "tidal-wren", role: expect.objectContaining({ label: "Workers" }), garden: "Billing rewrite" },
        at: "5m",
        question: "Make the cap a setting per endpoint, or per plan?",
        options: [
          { key: "A", label: "Per endpoint" },
          { key: "B", label: "Per plan" },
        ],
      },
    ])
    expect(viewOf(home, "garden.running", "running").items).toEqual([
      { name: "Leads", line: "1 Tendy", tone: "plain" },
      { name: "Workers", line: "3 Tendies", tone: "plain" },
      { name: "Pantry", line: "disk 94%, new leases paused", tone: "warn" },
    ])
    expect(viewOf(home, "garden.tendies", "tendies").tendies.map((row) => row.id)).toEqual(["billing"])
  })

  test("a Tendy's garden draws its own board: its Tendies in the order they grow, each started one under the Tendy that started it, and its conversation", () => {
    const billing = boardsOfSnapshot(SNAPSHOT)(opened("billing"))!
    const rows = viewOf(billing, "garden.tendies", "tendies").tendies

    expect(billing.garden).toBe("billing")
    expect(billing.template).toEqual(STARTER_BOARDS.garden)
    expect(rows.map((row) => [row.id, row.state, row.line, row.age, row.started.map((child) => child.id)])).toEqual([
      ["tidal-wren", "needs", "Make the cap a setting per endpoint, or per plan?", "5m", []],
      ["quiet-heron", "working", "Reading the second commit.", "5m", ["calm-moth"]],
    ])
    expect(rows[1]!.started[0]).toMatchObject({ id: "calm-moth", state: "idle", age: "14m", machine: null })
    expect(viewOf(billing, "garden.tendy", "tendy")).toMatchObject({ garden: "billing", name: "Billing rewrite", role: "Leads", facts: ["idle", "in Home", "3 Tendies"], canStart: true })
    expect(viewOf(billing, "garden.conversation", "conversation")).toEqual({ tendy: "billing" })
    expect(viewOf(boardsOfSnapshot(SNAPSHOT)(opened("tidal-wren"))!, "garden.tendy", "tendy")).toMatchObject({ role: "Workers", facts: ["needs you", "in Billing rewrite"], canStart: false })
  })

  test("a row's moves offer the roles its parent offers, and every garden it may grow in that offers its role, never one inside its own", () => {
    const home = boardsOfSnapshot(SNAPSHOT)(HOME)!
    const [billing] = viewOf(home, "garden.tendies", "tendies").tendies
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
    const agentless: TendBoardSnapshot = { ...SNAPSHOT, stations: SNAPSHOT.stations.map(({ agent: _agent, ...each }) => each) }
    const header = (snapshot: TendBoardSnapshot, tab: Tab) => viewOf(boardsOfSnapshot(snapshot)(tab)!, "garden.tendy", "tendy")

    const offered = (snapshot: TendBoardSnapshot, garden: string) => {
      const grown = gardenSnapshotOf(snapshot)!
      return rolesOffered(grown, tendiesOf(grown), garden)
    }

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
    const withPulls = withBillingBoard(SNAPSHOT, { template: { ...STARTER_BOARDS.garden, regions: [...STARTER_BOARDS.garden.regions, pulls, quiet, odd] }, proposals: [] })
    const fed: TendBoardSnapshot = {
      ...withPulls,
      stations: [...withPulls.stations, { ...station("prs", "PRs", [], null, []), draw: { rows: [], sources: { open: { shape: "list", view: list }, odd: { shape: "spreadsheet", view: {} } } } }],
    }
    const billing = boardsOfSnapshot(fed)(opened("billing"))!

    expect(billing.sources[sourceKey(pulls.source)]).toEqual({ shape: "list", view: list })
    expect(billing.sources[sourceKey(quiet.source)]).toBeUndefined()
    expect(billing.sources[sourceKey(odd.source)]).toBeUndefined()
    render(<GardenBoard board={billing} onAct={() => {}} />)
    expect(region("pulls").textContent).toContain("Cap retries per endpoint")
  })

  test("a region bound to the garden's canvas draws the canvas of that garden's Tendy; Home has one only once it has a Tendy", () => {
    const canvas = { name: "garden.canvas", params: {} }
    const drawing: WireBoard = { template: { id: "drawing", regions: [{ id: "canvas", title: null, area: { column: 1, row: 1, columns: 12, rows: 1 }, component: "canvas", source: canvas }] }, proposals: [] }
    const drawn: TendBoardSnapshot = { ...withBillingBoard(SNAPSHOT, drawing), homeGarden: { board: drawing, tendy: { kind: "none" } } }

    expect(viewOf(boardsOfSnapshot(drawn)(opened("billing"))!, "garden.canvas", "canvas")).toEqual({ tendy: "billing" })
    expect(boardsOfSnapshot(drawn)(HOME)!.sources[sourceKey(canvas)]).toBeUndefined()
    expect(viewOf(boardsOfSnapshot({ ...drawn, homeGarden: { board: drawing, tendy: { kind: "tendy", id: "billing" } } })(HOME)!, "garden.canvas", "canvas")).toEqual({ tendy: "billing" })
  })

  test("the Tendy floats over a board that draws neither its conversation nor its canvas, and stays off one that does", () => {
    const boards = boardsOfSnapshot(SNAPSHOT)

    expect(boards(HOME)!.tendy).toEqual({ name: "Home", palette: "home", bubble: "1 ask waits on you.", talk: expect.objectContaining({ kind: "choose" }) })
    expect(boards(opened("billing"))!.tendy).toBeNull()
    expect(boardsOfSnapshot(withBillingBoard(SNAPSHOT, { template: STARTER_BOARDS.blank, proposals: [] }))(opened("billing"))!.tendy).toMatchObject({ name: "Billing rewrite", talk: { kind: "tendy", tendy: "billing" } })
  })

  test("a Tendy no snapshot shows has no board, and an old daemon's snapshot without Home's garden draws none", () => {
    expect(boardsOfSnapshot(SNAPSHOT)(opened("gone"))).toBeNull()
    expect(gardenSnapshotOf({ revision: 1, stations: [] })).toBeNull()
  })

  test("an answer names the ask's request and the exact value of the option pressed", () => {
    const snapshot = gardenSnapshotOf(SNAPSHOT)!

    expect(answerOf(snapshot, "tidal-wren", "B")).toEqual({ session: "tidal-wren", request: "request-7", value: "plan" })
    expect(answerOf(snapshot, "tidal-wren", "C")).toBeNull()
    expect(answerOf(snapshot, "quiet-heron", "A")).toBeNull()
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
    const billing = boardsOfSnapshot(withBillingBoard(SNAPSHOT, proposed))(opened("billing"))!

    expect(billing.template.regions.map((each) => [each.id, each.area.row])).toEqual([
      ["tendy", 1],
      ["asks", 5],
      ["tendies", 2],
      ["conversation", 3],
      ["note", 5],
    ])
    expect(billing.proposals).toEqual([
      { id: "p-1", region: "asks", change: "move", by: "tidal-wren" },
      { id: "p-2", region: "conversation", change: "remove", by: "you" },
      { id: "p-3", region: "note", change: "add", by: "Workers" },
    ])
    expect(viewOf(billing, "garden.tendy", "tendy").layout).toEqual({ kind: "changes", count: 3 })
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
    const billing = boardsOfSnapshot(withBillingBoard(SNAPSHOT, proposed))(opened("billing"))!

    expect(billing.template.regions.filter((each) => each.id === "asks")).toEqual([readded])
    expect(billing.proposals.map((each) => [each.id, each.region, each.change])).toEqual([
      ["p-1", "asks", "remove"],
      ["p-2", "asks", "add"],
    ])
  })

  test("each board carries its garden's name as the snapshot has it now", () => {
    const renamed: TendBoardSnapshot = {
      ...SNAPSHOT,
      stations: SNAPSHOT.stations.map((each) => ({ ...each, sessions: each.sessions.map((one) => (one.id === "billing" ? { ...one, displayName: "Billing, take two" } : one)) })),
    }

    expect(boardsOfSnapshot(SNAPSHOT)(HOME)!.name).toBe("Home")
    expect(boardsOfSnapshot(SNAPSHOT)(opened("billing"))!.name).toBe("Billing rewrite")
    expect(boardsOfSnapshot(renamed)(opened("billing"))!.name).toBe("Billing, take two")
  })

  test("asked twice for the same tab, one snapshot's boards hand back the board they built", () => {
    const boards = boardsOfSnapshot(SNAPSHOT)

    expect(boards(HOME)).toBe(boards(HOME)!)
    expect(boards(opened("billing"))).toBe(boards({ kind: "tendy", id: "billing", name: "an older name" })!)
  })
})

const REMOTE = { machineId: "brian@dev.internal", label: "dev-brian" } as const

const grownIn = (stations: readonly WireStation[]) => {
  const snapshot = gardenSnapshotOf({ revision: 1, homeGarden: { board: board("home"), tendy: { kind: "none" } }, stations })
  if (snapshot === null) throw new Error("The snapshot carries no gardens.")
  return tendiesOf(snapshot)
}

const started = (id: string, parentId: string | undefined, more: Partial<WireSession>): WireSession => session(id, id, { ...(parentId === undefined ? {} : { parentId }), ...more })

const treeOf = (sessions: readonly WireSession[]) => grownIn([station("workers", "Workers", sessions, null, [])]).map(({ id, parent }) => [id, parent])

describe("the tree of Tendies", () => {
  test("each Tendy grows under the Tendy that started it, parents before children, whatever order they arrive in", () => {
    expect(treeOf([started("child", "lead", {}), started("grandchild", "child", {}), started("lead", undefined, {})]))
      .toEqual([["lead", "home"], ["child", "lead"], ["grandchild", "child"]])
  })

  test("a Tendy whose parent is not in the tree is in Home, and so are Tendies caught in a loop", () => {
    expect(treeOf([started("stray", "unreachable", {}), started("a", "b", {}), started("b", "a", {}), started("self", "self", {})]))
      .toEqual([["stray", "home"], ["self", "home"], ["a", "home"], ["b", "a"]])
  })

  test("an unlisted Tendy is in no tree, and a Tendy it started is in Home", () => {
    expect(treeOf([started("hidden", undefined, { unlisted: true }), started("seen", "hidden", {})])).toEqual([["seen", "home"]])
  })

  test("a Tendy carries its own board, its machine, and the roles its station lets it start", () => {
    const drawn = { template: STARTER_BOARDS.blank, proposals: [] }
    const [lead, far] = grownIn([
      station("leads", "Leads", [started("lead", undefined, { board: drawn })], null, ["workers"]),
      station("workers", "Workers", [started("far", "lead", { machine: REMOTE.machineId })], null, []),
    ])
    expect([lead, far].map((tendy) => [tendy!.id, tendy!.name, tendy!.parent, tendy!.machine, tendy!.board, tendy!.roles, tendy!.station.id])).toEqual([
      ["lead", "lead", "home", "local", drawn, ["workers"], "leads"],
      ["far", "far", "lead", REMOTE.machineId, board("garden"), [], "workers"],
    ])
  })
})

const mutableSource = (snapshot: WireSnapshot): SnapshotSource => ({ current: () => snapshot, subscribe: () => () => {} })

const mergedWithRemoteTendy = (): TendBoardSnapshot => {
  const merger = createSnapshotMerger({
    local: mutableSource({
      revision: 1,
      homeGarden: { board: board("home"), tendy: { kind: "none" } },
      stations: [station("leads", "Leads", [session("lead", "Lead", {})], null, ["nursery"])],
    }),
  })
  const machine = merger.machine(REMOTE.machineId, REMOTE.label)
  machine.registerStation("nursery", "Nursery")
  machine.beginStream("peer", "stream").publish({
    revision: 4,
    homeGarden: { board: board("home"), tendy: { kind: "none" } },
    stations: [station("nursery", "Nursery", [session("far", "Far", { machine: REMOTE.machineId, parentId: "lead", conversation: working })], null, ["workers"])],
  })
  return merger.current() as TendBoardSnapshot
}

describe("a Tendy on another machine", () => {
  test("the merged snapshot lists it on its parent's board under its parent, marked with its machine in plain words", () => {
    const merged = mergedWithRemoteTendy()
    const lead = boardsOfSnapshot(merged)(opened("lead"))!

    expect(viewOf(lead, "garden.tendies", "tendies").tendies).toEqual([expect.objectContaining({ id: "far", name: "Far", machine: "dev-brian", state: "working" })])
    render(<GardenBoard board={lead} onAct={() => {}} />)
    const far = region("tendies").querySelector('[data-tendy="far"]') as HTMLElement
    expect(within(far).getByText("on dev-brian")).toBeDefined()
    expect(within(far).getByText("Nursery")).toBeDefined()

    const home = boardsOfSnapshot(merged)(HOME)!
    expect(viewOf(home, "garden.tendies", "tendies").tendies.map((row) => [row.id, row.machine, row.started.map((child) => [child.id, child.machine])])).toEqual([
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

const machineSnapshot = (revision: number, stations: readonly WireStation[]): WireSnapshot => ({ revision, homeGarden: { board: board("home"), tendy: { kind: "none" } }, stations: [...stations] })

const remoteTendy = (id: string, parentId: string): WireSession => started(id, parentId, { machine: REMOTE.machineId })

const mergedTree = (merged: WireSnapshot) => grownIn(merged.stations).map(({ id, parent, machine }) => [id, parent, machine])

describe("the merged snapshot's tree of Tendies", () => {
  test("a remote Tendy nests under the Tendy that started it on the reading machine, and its own child under it", () => {
    const local = publishing(machineSnapshot(3, [station("leads", "Leads", [started("lead", undefined, {})], null, [])]))
    const merger = createSnapshotMerger({ local: local.source })
    const machine = merger.machine(REMOTE.machineId, REMOTE.label)
    machine.registerStation("workers", "Workers")
    machine.beginStream("daemon", "stream").publish(machineSnapshot(9, [station("workers", "Workers", [remoteTendy("far", "lead"), remoteTendy("farther", "far")], null, [])]))
    expect(mergedTree(merger.current())).toEqual([["lead", "home", "local"], ["far", "lead", REMOTE.machineId], ["farther", "far", REMOTE.machineId]])
  })

  test("a Tendy whose parent no machine shows is in Home", () => {
    const merger = createSnapshotMerger({ local: publishing(machineSnapshot(3, [])).source })
    const machine = merger.machine(REMOTE.machineId, REMOTE.label)
    machine.registerStation("workers", "Workers")
    machine.beginStream("daemon", "stream").publish(machineSnapshot(9, [station("workers", "Workers", [remoteTendy("stray", "unreachable")], null, [])]))
    expect(mergedTree(merger.current())).toEqual([["stray", "home", REMOTE.machineId]])
  })

  test("a parent that arrives later takes its child in, and the merged snapshot is published again", () => {
    const local = publishing(machineSnapshot(3, []))
    const merger = createSnapshotMerger({ local: local.source })
    const machine = merger.machine(REMOTE.machineId, REMOTE.label)
    machine.registerStation("workers", "Workers")
    machine.beginStream("daemon", "stream").publish(machineSnapshot(9, [station("workers", "Workers", [remoteTendy("far", "lead")], null, [])]))
    const before = merger.current()
    local.publish(machineSnapshot(4, [station("leads", "Leads", [started("lead", undefined, {})], null, [])]))
    expect(merger.current().revision).toBeGreaterThan(before.revision)
    expect(mergedTree(merger.current())).toEqual([["lead", "home", "local"], ["far", "lead", REMOTE.machineId]])
  })

  test("this machine's Tendies grow first, then each other machine's, whatever order the stations arrive in", () => {
    const tree = grownIn([
      station("workers", "Workers", [remoteTendy("far", "gone"), started("near", undefined, {})], null, []),
      station("reviewers", "Reviewers", [started("other", undefined, { machine: "brian@another" })], null, []),
    ]).map(({ id }) => id)
    expect(tree).toEqual(["near", "other", "far"])
  })
})
