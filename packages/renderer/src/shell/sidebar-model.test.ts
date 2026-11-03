import { prOpenCount, prRowsOf } from "../../../../examples/ui/pull-request-presentation"
import { HOUR, MINUTE } from "../../../protocol/src/test-clock"
import { sidebarClock, sidebarInputs } from "./sidebar-model.test-support"
import { presentFixtureStation } from "../../../../tooling/visual/src/presentation-fixtures"
import { describe, expect, test } from "bun:test"

import type { TendBoardStation, TendBoardSession } from "../../../protocol/src/client"
import { listedStations } from "../../../protocol/src/listed-sessions"
import {
  stationIcon,
  insideChildrenOf,
  insideOf,
  sessionState,
  sidebarSections,
  stateWord,
} from "./sidebar-model"

const session = (
  id: string,
  displayName: string,
  extra: Partial<TendBoardSession> = {},
): TendBoardSession => ({
  id,
  callsign: `called-${id}`,
  identityRevision: 0,
  displayName,
  alive: true,
  machine: "local",
  terminal: "zellij",
  mail: { revision: 0, count: 0 },
  card: { station: null, agent: null },
  ...extra,
})

const glance = (
  status: "idle" | "running" | "waiting" | "exited" | "compacting" | "stopping",
  pendingRequests = 0,
): NonNullable<TendBoardSession["conversation"]> => ({
  program: "pi",
  status,
  revision: 1,
  epoch: 1,
  pendingRequests,
  asks: { waiting: 0, open: 0 },
})

const station = (
  id: string,
  title: string,
  sessions: readonly TendBoardSession[],
  extra: Partial<TendBoardStation> = {},
): TendBoardStation => presentFixtureStation({
  id,
  title,
  updatedRevision: 0,
  draw: null,
  view: null,
  sessions,
  frame: null,
  ...extra,
})

test("sidebar rows carry subtitles only from verified session targets", () => {
  const held = session("s1", "Literal name", { subtitle: "Wire subtitle" })
  const fallback = sidebarSections({ ...sidebarInputs, stations: [station("c", "C", [held])], machinePins: new Map(), folded: new Set(), expanded: new Set() })[0]!.rows[0]
  expect(fallback.subtitle).toBe("Wire subtitle")
  const authored = station("c", "C", [held], { presentation: { navigation: { label: "C", rows: [{ id: "r", title: "Authored", subtitle: "Authored subtitle", target: { session: "s1" } }] } } })
  expect(sidebarSections({ ...sidebarInputs, stations: [authored], machinePins: new Map(), folded: new Set(), expanded: new Set() })[0]!.rows[0]!.subtitle).toBe("Authored subtitle")
  const desk = station("c", "C", [held], { presentation: { navigation: { label: "C", rows: [{ id: "r", title: "Desk", target: { desk: "s1" } }] } } })
  expect(sidebarSections({ ...sidebarInputs, stations: [desk], machinePins: new Map(), folded: new Set(), expanded: new Set() })[0]!.rows[0]!.subtitle).toBeUndefined()
})

describe("a machine away reads once in the sidebar", () => {
  const pin = (stationId: string, pinned: string) => [stationId, { stationId, machineId: pinned, isThisMachine: false, pinned, declared: pinned }] as const
  const reconnecting = { kind: "reconnecting", detail: "Reconnecting to dev-brian." } as const

  test("only the first station of the machine carries its state; its other stations carry none", () => {
    const sections = sidebarSections({
      ...sidebarInputs,
      stations: [
        station("fixers", "PRs", [], { frame: reconnecting }),
        station("home", "Home", []),
        station("backlog", "Backlog", [], { frame: reconnecting }),
      ],
      machinePins: new Map([pin("fixers", "dev-brian"), pin("home", "local"), pin("backlog", "dev-brian")]),
    })
    expect(sections.map(section => [section.stationId, section.reach?.machine ?? null, section.frame?.kind ?? null])).toEqual([
      ["fixers", "dev-brian", null],
      ["home", null, null],
      ["backlog", null, null],
    ])
    expect(sections[0]!.reach?.frame).toEqual(reconnecting)
  })

  test("a station's own frame still stands on its own row", () => {
    const sections = sidebarSections({
      ...sidebarInputs,
      stations: [station("fixers", "PRs", [], { frame: { kind: "reload-failing", detail: "The build failed." } })],
      machinePins: new Map([pin("fixers", "dev-brian")]),
    })
    expect(sections[0]!.frame?.kind).toBe("reload-failing")
    expect(sections[0]!.reach).toBeNull()
  })
})

test("an unlisted session is off the sidebar and its count until it is shown", () => {
  const draft = session("s2", "New worker", { unlisted: true, conversation: glance("waiting", 1) })
  const section = sidebarSections({ ...sidebarInputs, stations: listedStations([station("c", "C", [session("s1", "Listed"), draft])]), machinePins: new Map(), folded: new Set(), expanded: new Set() })[0]!
  expect(section.rows.map((row) => row.sessionId)).toEqual(["s1"])
  expect(section.count).toBe(1)
  expect(section.needsYou).toBe(0)
})

describe("the children that count as inside", () => {
  test("the live ones only — a returned roster child is inside nothing", () => {
    const parent = session("p", "Extract", { conversation: glance("running") })
    const rank = session("c1", "rank worker", { parentId: "p", conversation: glance("running") })
    const deadline = session("c2", "deadline worker", { parentId: "p", conversation: glance("running") })
    const spike = session("c3", "spike worker", { parentId: "p", alive: false, conversation: glance("exited") })
    const workers = station("workers", "Workers", [parent, rank, deadline, spike])
    expect(insideChildrenOf(workers, "p").map((child) => child.id)).toEqual(["c1", "c2"])
    expect(insideChildrenOf(workers, "c1")).toEqual([])
  })

  test("an author's roster says which kinships are still live", () => {
    const parent = session("p", "Extract", { conversation: glance("running") })
    const live = session("c1", "rank worker", { conversation: glance("running") })
    const returned = session("c3", "spike worker", { alive: false, conversation: glance("exited") })
    const draw = {
      workers: [
        { slot: "s-p", sessionId: "p", supervisor: null, goal: "Extract", state: "running" },
        { slot: "s-rank", sessionId: "c1", supervisor: "p", goal: "rank", state: "running" },
        { slot: "s-spike", sessionId: "c3", supervisor: "p", goal: "spike", state: "returned" },
      ],
    }
    expect(insideChildrenOf(station("workers", "Workers", [parent, live, returned], { draw }), "p").map((child) => child.id)).toEqual(["c1"])
  })

  test("a live child whose seat is not open yet is inside all the same", () => {
    const parent = session("p", "Extract", { conversation: glance("running") })
    const rank = session("c1", "rank worker", { parentId: "p", conversation: glance("running") })
    const draw = {
      workers: [
        { slot: "s-p", sessionId: "p", supervisor: null, goal: "Extract", state: "running" },
        { slot: "s-rank", sessionId: "c1", supervisor: "p", goal: "rank", state: "running" },
        { slot: "s-deadline", sessionId: null, supervisor: "p", goal: "deadline", state: "pending" },
      ],
    }
    const workers = station("workers", "Workers", [parent, rank], { draw })
    expect(insideOf(workers, "p").map((child) => child.sessionId)).toEqual(["c1", null])
    expect(insideChildrenOf(workers, "p").map((child) => child.id)).toEqual(["c1"])
  })
})

describe("children off the roster", () => {
  test("a live child hangs under its parent; a returned one leaves the tree (page 1)", () => {
    const parent = session("p", "Extract", { conversation: glance("running") })
    const live = session("c1", "worker:s-rank · rank worker", { conversation: glance("running") })
    const returned = session("c3", "spike worker", { alive: false, conversation: glance("exited") })
    const draw = {
      workers: [
        { slot: "s-p", sessionId: "p", supervisor: null, goal: "Extract", state: "running" },
        { slot: "s-rank", sessionId: "c1", supervisor: "p", goal: "rank", state: "running" },
        { slot: "s-spike", sessionId: "c3", supervisor: "p", goal: "spike", state: "returned" },
      ],
    }
    const [section] = sidebarSections({ ...sidebarInputs,
      stations: [station("workers", "Workers", [parent, live, returned], { draw })],
      machinePins: new Map(),
      folded: new Set(),
      expanded: new Set(),
    })
    expect(section?.rows.map((row) => row.name)).toEqual(["Extract"])
    expect(section?.rows[0]?.children?.map((row) => row.name)).toEqual(["worker:s-rank · rank worker"])
    expect(section?.count).toBe(1)
  })
})

describe("the state language off the snapshot", () => {
  test("alive without a conversation is settled; resting when not alive", () => {
    expect(sessionState(session("a", "A"))).toBe("settled")
    expect(sessionState(session("a", "A", { alive: false }))).toBe("resting")
  })

  test("a conversation's status and pending asks decide the word", () => {
    expect(sessionState(session("a", "A", { conversation: glance("running") }))).toBe("working")
    expect(sessionState(session("a", "A", { conversation: glance("compacting") }))).toBe("working")
    expect(sessionState(session("a", "A", { conversation: glance("waiting") }))).toBe("needs")
    expect(sessionState(session("a", "A", { conversation: glance("idle", 1) }))).toBe("needs")
    expect(sessionState(session("a", "A", { conversation: glance("idle") }))).toBe("settled")
    expect(sessionState(session("a", "A", { conversation: glance("exited") }))).toBe("resting")
    expect(stateWord("needs")).toBe("needs you")
    expect(stateWord("working")).toBe("working")
  })

  test("an asked-for stop reads stopping from the press until it lands, over the ask it will end", () => {
    expect(sessionState(session("a", "A", { conversation: glance("stopping") }))).toBe("stopping")
    expect(sessionState(session("a", "A", { conversation: glance("stopping", 1) }))).toBe("stopping")
    expect(stateWord("stopping")).toBe("stopping")
  })
})

describe("sections", () => {
  const workers = station("workers", "Workers", [
    session("w1", "Rest", { alive: false }),
    session("w2", "Working", { conversation: glance("running") }),
    session("w3", "Asks", { conversation: glance("waiting") }),
    session("w4", "Boarded", {
      conversation: { ...glance("idle"), boards: { b: { name: "b", revision: 1, shapes: [] } } },
    }),
  ])

  test("renamed legacy-pattern names stay literal and empty names fall back to the id", () => {
    const [section] = sidebarSections({ ...sidebarInputs,
      stations: [station("workers", "Workers", [session("renamed", "worker:new-key · Renamed literally"), session("empty-id", "")])],
      machinePins: new Map(),
      folded: new Set(),
      expanded: new Set(),
    })
    expect(section?.rows.map((row) => row.name)).toEqual(["worker:new-key · Renamed literally", "empty-id"])
  })

  test("rows are sessions, ordered needs you · live · resting, with a board glyph", () => {
    const [section] = sidebarSections({ ...sidebarInputs,
      stations: [workers],
      machinePins: new Map([["workers", { stationId: "workers", machineId: "dev-brian", isThisMachine: false, pinned: "dev-brian", declared: null }]]),
      folded: new Set(),
      expanded: new Set(),
    })
    expect(section?.rows.map((row) => row.name)).toEqual(["Asks", "Working", "Boarded", "Rest"])
    expect(section?.rows.map((row) => row.state)).toEqual(["needs", "working", "settled", "resting"])
    expect(section?.rows[2]?.glyph).toBe("shapes")
    expect(section?.machine).toBe("dev-brian")
    expect(section?.count).toBe(4)
    expect(section?.add).toBe(true)
    expect(section?.icon).toBe("users")
    expect(section?.rows[0]?.tab).toBe("d:workers/session:w3")
  })

  test("a detached sheet swaps the glyph for the window's", () => {
    const [section] = sidebarSections({ ...sidebarInputs,
      stations: [workers],
      machinePins: new Map(),
      folded: new Set(),
      expanded: new Set(),
      isInWindow: (holder) => "session" in holder && holder.session === "w4",
    })
    expect(section?.rows.find((row) => row.name === "Boarded")?.glyph).toBe("external")
  })

  test("six rows show; the rest fold behind '+ N more' until expanded", () => {
    const many = station(
      "many",
      "Many",
      Array.from({ length: 9 }, (_, index) => session(`m${index}`, `M${index}`)),
    )
    const [folded] = sidebarSections({ ...sidebarInputs, stations: [many], machinePins: new Map(), folded: new Set(), expanded: new Set() })
    expect(folded?.rows).toHaveLength(6)
    expect(folded?.hidden).toBe(3)
    const [opened] = sidebarSections({ ...sidebarInputs, stations: [many], machinePins: new Map(), folded: new Set(), expanded: new Set(["many"]) })
    expect(opened?.rows).toHaveLength(9)
    expect(opened?.hidden).toBe(0)
    expect(opened?.expanded).toBe(true)
  })

  test("the open worker past the six shows under them and '+ N more' counts one fewer", () => {
    const many = station("many", "Many", Array.from({ length: 9 }, (_, index) => session(`m${index}`, `M${index}`)))
    const [all] = sidebarSections({ ...sidebarInputs, stations: [many], expanded: new Set(["many"]) })
    const [section] = sidebarSections({ ...sidebarInputs, stations: [many], activeTab: all!.rows[8]!.tab })
    expect(section?.rows.map((row) => row.name)).toEqual(["M0", "M1", "M2", "M3", "M4", "M5", "M8"])
    expect(section?.hidden).toBe(2)
    const [within] = sidebarSections({ ...sidebarInputs, stations: [many], activeTab: all!.rows[2]!.tab })
    expect(within?.rows).toHaveLength(6)
    expect(within?.hidden).toBe(3)
  })

  test("a folded section shows only the open worker's row", () => {
    const many = station("many", "Many", Array.from({ length: 9 }, (_, index) => session(`m${index}`, `M${index}`)))
    const [all] = sidebarSections({ ...sidebarInputs, stations: [many], expanded: new Set(["many"]) })
    const [section] = sidebarSections({ ...sidebarInputs, stations: [many], folded: new Set(["many"]), activeTab: all!.rows[7]!.tab })
    expect(section?.open).toBe(false)
    expect(section?.rows.map((row) => row.name)).toEqual(["M7"])
    expect(section?.hidden).toBe(0)
    const [idle] = sidebarSections({ ...sidebarInputs, stations: [many], folded: new Set(["many"]) })
    expect(idle?.rows).toEqual([])
  })

  test("folds and frames ride the section", () => {
    const framed = station("shells", "Shells", [], {
      frame: { kind: "provisioning", detail: "Uploading…" },
    })
    const [section] = sidebarSections({ ...sidebarInputs, stations: [framed], machinePins: new Map(), folded: new Set(["shells"]), expanded: new Set() })
    expect(section?.open).toBe(false)
    expect(section?.frame?.kind).toBe("provisioning")
    expect(section?.icon).toBe("terminal")
  })

  test("Pull requests rows are the board's Needs you · Working · Yours plates, with no +", () => {
    const draw = {
      yourCall: [{ pr: 3075, title: "workspace document registry" }, { pr: 3131 }],
      reviewing: [],
      fixing: [{ pr: 3268, title: "select deep-linked comment card" }],
      yours: [{ pr: 3119, title: "ADR-053" }, { pr: 3268, title: "select deep-linked comment card" }],
      market: [{ pr: 3220, title: "market" }],
      draftPrs: [{ pr: 3300, title: "draft" }],
      switches: { reviewing: false, fixing: true },
    }
    expect(prRowsOf(draw)?.map((row) => `${row.number} ${row.state}`)).toEqual([
      "3075 needs", "3131 needs", "3268 working", "3119 resting",
    ])
    expect(prRowsOf(draw)?.[1]?.title).toBe("")
    expect(prOpenCount(draw)).toBe(6)
    expect(prRowsOf({ sections: [] })).toBeNull()
    expect(prRowsOf(null)).toBeNull()
    const [section] = sidebarSections({ ...sidebarInputs,
      stations: [station("fixers", "Pull requests", [session("lane-1", "fix lane")], { draw })],
      machinePins: new Map(),
      folded: new Set(),
      expanded: new Set(),
    })
    expect(section?.add).toBe(false)
    expect(section?.count).toBe(4)
    expect(section?.rows.map((row) => row.name)).toEqual([
      "#3075 workspace document registry",
      "#3131",
      "#3268 select deep-linked comment card",
      "#3119 ADR-053",
    ])
    expect(section?.rows[0]?.tab).toBe("d:fixers/3075")
    expect(section?.icon).toBe("git")
  })

  test("undeclared icons use the generic leaf, regardless of workflow names", () => {
    expect(stationIcon({ id: "planner", title: "Planner" })).toBe("leaf")
    expect(stationIcon({ id: "toolwrights", title: "Toolwrights" })).toBe("leaf")
    expect(stationIcon({ id: "pr-babysitters", title: "PR Babysitters" })).toBe("leaf")
    expect(stationIcon({ id: "x", title: "Something" })).toBe("leaf")
  })
})

describe("the wire additions (ledger 18 a · 177)", () => {
  test("the icon is the declaration's; the heuristic only when none is declared or it is unknown", () => {
    expect(stationIcon({ id: "workers", title: "Workers", icon: "bolt" })).toBe("bolt")
    expect(stationIcon({ id: "workers", title: "Workers", icon: "no-such-glyph" })).toBe("leaf")
    expect(stationIcon({ id: "x", title: "Pull requests" })).toBe("leaf")
  })

  test("children hang under their parent from `parentId`, live ones only; rows and children carry the age of their last activity", () => {
    const clock = sidebarClock()
    const parent = session("p", "Extract", { createdAt: new Date(clock.at(-2 * HOUR)).toISOString(), lastActiveAt: new Date(clock.at(-MINUTE)).toISOString(), conversation: glance("running") })
    const live = session("c1", "rank worker", { parentId: "p", createdAt: new Date(clock.at(-14 * MINUTE)).toISOString(), conversation: glance("running") })
    const returned = session("c2", "spike worker", { parentId: "p", alive: false, createdAt: new Date(clock.at(-3 * HOUR)).toISOString(), conversation: glance("exited") })
    const [section] = sidebarSections({ ...sidebarInputs,
      stations: [station("workers", "Workers", [parent, live, returned], { actions: [{ name: "delegate", title: "New worker…", primary: true, takesInput: true }] })],
      machinePins: new Map(),
      folded: new Set(),
      expanded: new Set(),
      now: clock.now(),
    })
    expect(section!.rows.map((row) => [row.name, row.age, row.children?.map((child) => [child.name, child.age])])).toEqual([
      ["Extract", "1m", [["rank worker", "14m"]]],
    ])
    expect(section!.rows[0]?.title).toBe("called-p · since 2h · active 1m ago")
    expect(section!.count).toBe(1)
    expect(section!.add).toBe(true)
  })

  test("a station declaring actions without a primary has no +; one declaring none keeps the PR rule", () => {
    const [prs] = sidebarSections({ ...sidebarInputs,
      stations: [station("fixers", "Pull requests", [], { actions: [{ name: "refresh", title: "Refresh", takesInput: false }], draw: { yourCall: [], reviewing: [], fixing: [], yours: [] } })],
      machinePins: new Map(),
      folded: new Set(),
      expanded: new Set(),
    })
    expect(prs!.add).toBe(false)
    const [shells] = sidebarSections({ ...sidebarInputs, stations: [station("shells", "Shells", [])], machinePins: new Map(), folded: new Set(), expanded: new Set() })
    expect(shells!.add).toBe(true)
  })
})

test("authored navigation nests live children while preserving filtered rows and labels", () => {
  const sessions = [session("p", "raw parent"), session("c", "raw child", { parentId: "p" }), session("done", "done", { parentId: "p", alive: false }), session("hidden", "hidden")]
  const c = station("custom", "Custom", sessions)
  const [section] = sidebarSections({ ...sidebarInputs,
    stations: [{ ...c, presentation: {
      navigation: { label: "Custom", rows: [
        { id: "child", title: "Named child", target: { session: "c" }, state: "working" },
        { id: "parent", title: "Named parent", target: { session: "p" }, state: "settled" },
        { id: "done", title: "Done", target: { session: "done" }, state: "returned" },
        { id: "desk", title: "Desk", target: { desk: "d" } },
      ] },
    } }], machinePins: new Map(), folded: new Set(), expanded: new Set(),
  })
  expect(section?.rows.map(row => row.name)).toEqual(["Named parent", "Desk"])
  expect(section?.rows[0]?.children?.map(row => row.name)).toEqual(["Named child"])
  expect(section?.count).toBe(2)
})

test("under one row, the rows the author placed by `parent` and the live children the roster hangs there keep the author's one order, interleaved as written", () => {
  const sessions = [session("p", "parent"), session("c1", "first child", { parentId: "p" }), session("c2", "second child", { parentId: "p" })]
  const c = station("custom", "Custom", sessions)
  const [section] = sidebarSections({ ...sidebarInputs,
    stations: [{ ...c, presentation: {
      navigation: { label: "Custom", rows: [
        { id: "parent", title: "Parent", target: { session: "p" }, state: "working" },
        { id: "c1", title: "Roster first", target: { session: "c1" }, state: "working" },
        { id: "desk-a", title: "Placed A", parent: "parent", target: { desk: "a" } },
        { id: "c2", title: "Roster second", target: { session: "c2" }, state: "working" },
        { id: "desk-b", title: "Placed B", parent: "parent", target: { desk: "b" } },
      ] },
    } }], machinePins: new Map(), folded: new Set(), expanded: new Set(),
  })
  expect(section?.rows.map(row => row.name)).toEqual(["Parent"])
  expect(section?.rows[0]?.children?.map(row => row.name)).toEqual(["Roster first", "Placed A", "Roster second", "Placed B"])
})

test("an authored row naming another station's desk opens that station's desk", () => {
  const c = station("workers", "Workers", [session("w", "worker")])
  const [section] = sidebarSections({ ...sidebarInputs, stations: [{ ...c, presentation: { navigation: { label: "Workers", rows: [
    { id: "project:p1", title: "Deadlines", target: { station: "backlog", desk: "project:p1" } },
    { id: "own", title: "Own desk", target: { desk: "own" } },
  ] } } }], machinePins: new Map(), folded: new Set(), expanded: new Set() })
  expect(section?.rows.map(row => [row.name, row.tab])).toEqual([["Deadlines", "d:backlog/project:p1"], ["Own desk", "d:workers/own"]])
})

test("authored navigation keeps a child visible when its parent is filtered out", () => {
  const c = station("custom", "Custom", [session("p", "parent"), session("c", "child", { parentId: "p" })])
  const [section] = sidebarSections({ ...sidebarInputs, stations: [{ ...c, presentation: { navigation: { label: "Custom", rows: [{ id: "c", title: "Child", target: { session: "c" } }] } } }], machinePins: new Map(), folded: new Set(), expanded: new Set() })
  expect(section?.rows.map(row => row.name)).toEqual(["Child"])
})

test("authored navigation orders needs you, then live, then resting — a resting row with a session under it is live — and ties keep the author's order", () => {
  const onRow = (desk: string) => ({ kind: "ticket", id: desk, target: { station: "custom", desk } })
  const builder = session("b1", "Builder", { refs: [onRow("late")] })
  const navigation = { label: "Custom", rows: [
    { id: "rest", title: "Authored rest", target: { desk: "rest" }, state: "resting" as const },
    { id: "need", title: "Authored need", target: { desk: "need" }, state: "needs" as const },
    { id: "work", title: "Authored work", target: { desk: "work" }, state: "working" as const },
    { id: "late", title: "Authored late", target: { desk: "late" }, state: "resting" as const },
  ] }
  const custom: TendBoardStation = { ...station("custom", "Custom", [builder]), presentation: { navigation } }
  const options: Parameters<typeof sidebarSections>[0] = { ...sidebarInputs, stations: [custom], machinePins: new Map(), folded: new Set(), budget: 2, expanded: new Set() }
  const [limited] = sidebarSections({ ...sidebarInputs, ...options, expanded: new Set() })
  expect(limited?.rows.map((row) => row.name)).toEqual(["Authored need", "Authored work"])
  expect(limited?.hidden).toBe(2)
  const [expanded] = sidebarSections({ ...sidebarInputs, ...options, expanded: new Set(["custom"]) })
  expect(expanded?.rows.map((row) => [row.name, (row.children ?? []).map((child) => child.name)])).toEqual([
    ["Authored need", []],
    ["Authored work", []],
    ["Authored late", ["Builder"]],
    ["Authored rest", []],
  ])
  expect(expanded?.hidden).toBe(0)
})

test("the seventh authored row, working with a session under it, is among the six shown and one resting row folds", () => {
  const builder = session("b7", "Builder", { refs: [{ kind: "ticket", id: "seven", target: { station: "custom", desk: "seven" } }] })
  const resting = ["one", "two", "three", "four", "five", "six"].map((id) => ({ id, title: `Authored ${id}`, target: { desk: id }, state: "resting" as const }))
  const navigation = { label: "Custom", rows: [...resting, { id: "seven", title: "Authored seven", target: { desk: "seven" }, state: "working" as const }] }
  const [section] = sidebarSections({ ...sidebarInputs, stations: [{ ...station("custom", "Custom", [builder]), presentation: { navigation } }], machinePins: new Map(), folded: new Set(), expanded: new Set() })
  expect(section?.rows.map((row) => row.name)).toEqual(["Authored seven", "Authored one", "Authored two", "Authored three", "Authored four", "Authored five"])
  expect(section?.rows[0]?.children?.map((child) => child.name)).toEqual(["Builder"])
  expect(section?.hidden).toBe(1)
  expect(section?.count).toBe(7)
})

describe("the navigation cue", () => {
  const failed = { href: "/v1/views/workers/fp1", kind: "crash" as const, word: "view crashed", sentence: "stacks is not iterable" }
  const workers = station("workers", "Workers", [], { view: { href: "/v1/views/workers/fp1", fingerprint: "fp1" } })

  test("a failed view is the section's cue: red, worded, with the sentence", () => {
    const [section] = sidebarSections({ ...sidebarInputs,
      stations: [workers],
      machinePins: new Map(),
      folded: new Set(),
      expanded: new Set(),
      viewFailures: new Map([["workers", failed]]),
    })
    expect(section!.cue).toEqual({ state: "broken", word: "view crashed", sentence: "stacks is not iterable" })
  })

  test("a failure of a bundle the station no longer names is no cue", () => {
    const replaced = station("workers", "Workers", [], { view: { href: "/v1/views/workers/fp2", fingerprint: "fp2" } })
    const [section] = sidebarSections({ ...sidebarInputs,
      stations: [replaced],
      machinePins: new Map(),
      folded: new Set(),
      expanded: new Set(),
      viewFailures: new Map([["workers", failed]]),
    })
    expect(section!.cue).toBeUndefined()
  })

  test("no failure, no cue", () => {
    const [section] = sidebarSections({ ...sidebarInputs, stations: [workers], machinePins: new Map(), folded: new Set(), expanded: new Set() })
    expect(section!.cue).toBeUndefined()
  })
})

for (const targetKind of ["session", "desk"] as const) {
  test(`${targetKind} destinations preserve declared session lineage at every level`, () => {
    const sessions = [session("p", "Parent"), session("c", "Child", { parentId: "p" }), session("g", "Grandchild", { parentId: "c" })]
    const rows = sessions.map(s => ({ id: `nav-${s.id}`, title: s.displayName, sessionId: s.id,
      target: targetKind === "desk" ? { desk: `files-${s.id}` } : { session: s.id } }))
    const [section] = sidebarSections({ ...sidebarInputs, stations: [{ ...station("custom", "Custom", sessions), presentation: {
      navigation: { label: "Custom", rows },
    } }], machinePins: new Map(), folded: new Set(), expanded: new Set(), budget: 1 })
    expect(section?.count).toBe(1)
    expect(section?.hidden).toBe(0)
    expect(section?.rows[0]?.children?.[0]?.children?.[0]?.name).toBe("Grandchild")
    expect(section?.rows[0]?.children?.[0]?.tab).toBe(targetKind === "desk" ? "d:custom/files-c" : "d:custom/session:c")
  })
}


describe("the groups a station files its rows under", () => {
  const filed = (groups: unknown) =>
    sidebarSections({ ...sidebarInputs,
      stations: [
        {
          ...station("workers", "Workers", [
            session("w-1", "Ship worker folders", { conversation: glance("running") }),
            session("w-2", "Trace the reconnect", { alive: false }),
            session("w-3", "Nobody filed me"),
          ]),
          presentation: { grouping: groups } as TendBoardStation["presentation"],
        },
      ],
      machinePins: new Map(),
      folded: new Set(),
      expanded: new Set(),
    })[0]!

  test("each group holds the rows it names, and a row no group names keeps its place after them", () => {
    const section = filed([
      { id: "f-deep", label: "Deep links", sessions: ["w-2", "w-1"] },
    ])
    expect(section.groups?.map((group) => [group.label, group.rows.map((row) => row.name)])).toEqual([
      ["Deep links", ["Ship worker folders", "Trace the reconnect"]],
      ["", ["Nobody filed me"]],
    ])
    expect(section.rows).toHaveLength(3)
  })

  test("an empty group is not drawn — the column is narrow", () => {
    const section = filed([
      { id: "f-deep", label: "Deep links", sessions: ["w-1"] },
      { id: "f-none", label: "Notifications", sessions: [] },
    ])
    expect(section.groups?.map((group) => group.label)).toEqual(["Deep links", ""])
  })

  test("a station that publishes no grouping keeps the one flat list", () => {
    expect(filed(undefined).groups).toBeUndefined()
  })

  test("authored rows keep the column's order — needs you, then live, then resting — within the author's explicit group sequence", () => {
    const sessions = [session("w-1", "One"), session("w-2", "Two"), session("w-3", "Three")]
    const custom: TendBoardStation = { ...station("custom", "Custom", sessions), presentation: {
        navigation: { label: "Custom", rows: [
          { id: "two", title: "Two", target: { session: "w-2" }, state: "resting" },
          { id: "one", title: "One", target: { session: "w-1" }, state: "needs" },
          { id: "three", title: "Three", target: { session: "w-3" }, state: "working" },
        ] },
        grouping: [
          { id: "second", label: "Second", sessions: ["w-3"] },
          { id: "first", label: "First", sessions: ["w-1", "w-2"] },
        ],
      } }
    const options: Parameters<typeof sidebarSections>[0] = { ...sidebarInputs,
      stations: [custom],
      machinePins: new Map(),
      folded: new Set(),
      expanded: new Set(),
      budget: 2,
    }
    const [limited] = sidebarSections({ ...sidebarInputs, ...options, expanded: new Set() })
    expect(limited?.groups?.map((group) => [group.label, group.rows.map((row) => row.name)])).toEqual([
      ["Second", ["Three"]],
      ["First", ["One"]],
    ])
    const [expanded] = sidebarSections({ ...sidebarInputs, ...options, expanded: new Set(["custom"]) })
    expect(expanded?.groups?.map((group) => [group.label, group.rows.map((row) => row.name)])).toEqual([
      ["Second", ["Three"]],
      ["First", ["One", "Two"]],
    ])
  })
})

describe("what a session is on", () => {
  const onTicket = (desk: string) => ({ kind: "ticket", id: desk, url: `https://linear.app/t/${desk}`, target: { station: "backlog", desk } })
  const backlog = (rows: readonly { id: string; title: string; state?: "needs" | "working" | "settled"; sessionId?: string }[], sessions: readonly TendBoardSession[] = []) =>
    station("backlog", "Backlog", sessions, { icon: "leaf", presentation: { navigation: { label: "Backlog", rows: rows.map((row) => ({ id: row.id, title: row.title, target: { desk: row.id }, ...(row.state === undefined ? {} : { state: row.state }), ...(row.sessionId === undefined ? {} : { sessionId: row.sessionId }) })) } } })
  const sections = (stations: readonly TendBoardStation[], budget?: number) =>
    sidebarSections({ ...sidebarInputs, stations, machinePins: new Map(), folded: new Set(), expanded: new Set(), ...(budget === undefined ? {} : { budget }) })
  const names = (rows: readonly { name: string; children?: readonly { name: string }[] }[] | undefined) =>
    (rows ?? []).map((row) => [row.name, (row.children ?? []).map((child) => child.name)] as const)

  test("a Workers session on a Backlog row is drawn once, under that row in Backlog, with Workers' own word", () => {
    const builder = session("b1", "Builder", { refs: [onTicket("TEN-12")], conversation: glance("waiting", 1) })
    const other = session("b2", "Other builder")
    const workers: TendBoardStation = { ...station("workers", "Workers", [builder, other]), presentation: { navigation: { label: "Workers", rows: [
      { id: "b1", title: "Builder", target: { session: "b1" }, state: "working", subtitle: "Asked by spec" },
      { id: "b2", title: "Other builder", target: { session: "b2" }, state: "working" },
    ] } } }
    const [backlogSection, workersSection] = sections([backlog([{ id: "TEN-12", title: "TEN-12 · Deadline notifications", state: "settled" }, { id: "TEN-13", title: "TEN-13" }]), workers])
    expect(names(backlogSection!.rows)).toEqual([["TEN-12 · Deadline notifications", ["Builder"]], ["TEN-13", []]])
    const landed = backlogSection!.rows[0]!.children![0]!
    expect(landed).toMatchObject({ state: "working", subtitle: "Asked by spec", sessionId: "b1", tab: "d:workers/session:b1" })
    expect(names(workersSection!.rows)).toEqual([["Other builder", []]])
    expect(workersSection!.count).toBe(1)
    expect(backlogSection!.count).toBe(2)
  })

  test("a session whose subject is filtered off stays in Workers; the first landing ref wins in author order; a ref for a session's own row is home", () => {
    const stray = session("b1", "Stray builder", { refs: [onTicket("TEN-99")] })
    const twice = session("b2", "Two subjects", { refs: [onTicket("TEN-99"), onTicket("TEN-13"), onTicket("TEN-12")] })
    const workers = station("workers", "Workers", [stray, twice])
    const spec = session("s1", "Spec", { refs: [onTicket("TEN-12")] })
    const [backlogSection, workersSection] = sections([backlog([{ id: "TEN-12", title: "TEN-12", sessionId: "s1" }, { id: "TEN-13", title: "TEN-13" }], [spec]), workers])
    expect(names(backlogSection!.rows)).toEqual([["TEN-12", []], ["TEN-13", ["Two subjects"]]])
    expect(names(workersSection!.rows)).toEqual([["Stray builder", []]])
    expect(backlogSection!.rows[1]!.children![0]).toMatchObject({ tab: "d:workers/session:b2", sessionId: "b2", state: "settled" })
  })

  test("a landing that leads back to itself is no landing: both stay home", () => {
    const a = session("a", "A", { refs: [{ kind: "x", id: "s", target: { station: "backlog", desk: "TEN-1" } }] })
    const s = session("s", "S", { refs: [{ kind: "x", id: "a", target: { station: "workers", desk: "session:a" } }] })
    const workers: TendBoardStation = { ...station("workers", "Workers", [a]), presentation: { navigation: { label: "Workers", rows: [{ id: "a", title: "A", target: { session: "a" } }] } } }
    const [backlogSection, workersSection] = sections([backlog([{ id: "TEN-1", title: "TEN-1", sessionId: "s" }], [s]), workers])
    expect(names(backlogSection!.rows)).toEqual([["TEN-1", []]])
    expect(names(workersSection!.rows)).toEqual([["A", []]])
  })

  test("the Backlog header counts what needs Brian under it — the author's word where rows are published, the session's state where none are", () => {
    const asking = session("b1", "Asking builder", { refs: [onTicket("TEN-12")], conversation: glance("waiting", 1) })
    const quiet = session("b2", "Quiet builder", { refs: [onTicket("TEN-13")], conversation: glance("waiting", 1) })
    const plain = station("plain", "Plain", [session("p1", "Needs a word", { conversation: glance("waiting", 1) }), session("p2", "Fine", { conversation: glance("running") })])
    const workers: TendBoardStation = { ...station("workers", "Workers", [asking, quiet]), presentation: { navigation: { label: "Workers", rows: [
      { id: "b1", title: "Asking builder", target: { session: "b1" }, state: "needs" },
      { id: "b2", title: "Quiet builder", target: { session: "b2" }, state: "working", subtitle: "Asked by spec" },
    ] } } }
    const [backlogSection, workersSection, plainSection] = sections([
      backlog([{ id: "TEN-12", title: "TEN-12", state: "needs" }, { id: "TEN-13", title: "TEN-13" }, { id: "TEN-14", title: "TEN-14", state: "needs" }]),
      workers,
      plain,
    ])
    expect(backlogSection!.needsYou).toBe(3)
    expect(workersSection!.needsYou).toBe(0)
    expect(plainSection!.needsYou).toBe(1)
  })

  test("a station's authored count is its badge, over the rows that say needs — zero included", () => {
    const asking = session("p1", "Needs a word", { conversation: glance("waiting", 1) })
    const counted = station("day", "Day", [asking], { presentation: { count: 7 } })
    const silenced = station("quiet", "Quiet", [session("q1", "Needs a word", { conversation: glance("waiting", 1) })], { presentation: { count: 0 } })
    const [daySection, quietSection] = sections([counted, silenced])
    expect(daySection!.needsYou).toBe(7)
    expect(quietSection!.needsYou).toBe(0)
  })

  test("the phone budget of 4 still counts top-level rows alone; a landed child rides under its row for free", () => {
    const builders = ["b1", "b2", "b3"].map((id) => session(id, id, { refs: [onTicket("TEN-1")] }))
    const workers = station("workers", "Workers", builders)
    const rows = ["TEN-1", "TEN-2", "TEN-3", "TEN-4", "TEN-5"].map((id) => ({ id, title: id }))
    const [backlogSection, workersSection] = sections([backlog(rows), workers], 4)
    expect(backlogSection!.rows.map((row) => row.name)).toEqual(["TEN-1", "TEN-2", "TEN-3", "TEN-4"])
    expect(backlogSection!.rows[0]!.children!.map((row) => row.name)).toEqual(["b1", "b2", "b3"])
    expect(backlogSection!.hidden).toBe(1)
    expect(workersSection!.rows).toEqual([])
    expect(workersSection!.open).toBe(false)
  })

  test("a session that lands carries its own live children along, and one landing on a landed row follows it", () => {
    const builder = session("b1", "Builder", { refs: [onTicket("TEN-1")] })
    const helper = session("h1", "Helper", { parentId: "b1" })
    const reviewer = session("r1", "Reviewer", { refs: [{ kind: "session", id: "b1", target: { station: "workers", desk: "session:b1" } }] })
    const workers: TendBoardStation = { ...station("workers", "Workers", [builder, helper]), presentation: { navigation: { label: "Workers", rows: [
      { id: "b1", title: "Builder", target: { session: "b1" } },
      { id: "h1", title: "Helper", target: { session: "h1" } },
    ] } } }
    const reviewers = station("reviewers", "Reviewers", [reviewer])
    const [backlogSection, workersSection, reviewersSection] = sections([backlog([{ id: "TEN-1", title: "TEN-1" }]), workers, reviewers])
    expect(names(backlogSection!.rows)).toEqual([["TEN-1", ["Builder"]]])
    expect(backlogSection!.rows[0]!.children![0]!.children!.map((row) => row.name)).toEqual(["Helper", "Reviewer"])
    expect(workersSection!.rows).toEqual([])
    expect(reviewersSection!.rows).toEqual([])
  })
})

describe("the stations a session owns (session-owned stations)", () => {
  const sections = (stations: readonly TendBoardStation[]) =>
    sidebarSections({ ...sidebarInputs, stations, machinePins: new Map(), folded: new Set(), expanded: new Set() })
  const owned = (id: string, title: string, owner: string, sessions: readonly TendBoardSession[] = []): TendBoardStation =>
    ({ ...station(id, title, sessions), ownerSessionId: owner })
  const extract = () => session("w-extract", "Extract", { conversation: glance("running") })

  test("an owned station is no section: it nests under its owner's row as `word · title`, opening the station's page; several keep document order", () => {
    const review = owned("review", "Review", "w-extract", [session("c-review", "reviewer", { conversation: glance("running") })])
    const build = owned("build", "Build", "w-extract")
    const held = sections([station("workers", "Workers", [extract(), session("w-other", "Other")]), review, build])
    expect(held.map((section) => section.stationId)).toEqual(["workers"])
    const [owner, other] = held[0]!.rows
    expect(owner!.name).toBe("Extract")
    expect(owner!.children!.map((row) => [row.name, row.state, row.tab])).toEqual([
      ["working · Review", "working", "review"],
      ["idle · Build", "idle", "build"],
    ])
    expect(owner!.children!.every((row) => row.sessionId === undefined)).toBe(true)
    expect(other!.children).toBeUndefined()
    expect(held[0]!.count).toBe(2)
  })

  test("the row wears its sessions' most pressing state — needs you over working — and its needs roll up to the section", () => {
    const review = owned("review", "Review", "w-extract", [
      session("c-a", "a", { conversation: glance("running") }),
      session("c-b", "b", { conversation: glance("waiting", 1) }),
      session("c-c", "c", { alive: false, conversation: glance("exited") }),
    ])
    const held = sections([station("workers", "Workers", [extract()]), review])
    expect(held[0]!.rows[0]!.children![0]).toMatchObject({ name: "needs you · Review", state: "needs" })
    expect(held[0]!.needsYou).toBe(1)
  })

  test("an owner the snapshot no longer holds draws nothing of its stations: no section, no orphan row", () => {
    const review = owned("review", "Review", "w-gone", [session("c-review", "reviewer", { conversation: glance("running") })])
    const held = sections([station("workers", "Workers", [extract()]), review])
    expect(held.map((section) => section.stationId)).toEqual(["workers"])
    expect(held[0]!.rows.map((row) => row.name)).toEqual(["Extract"])
    expect(held[0]!.rows[0]!.children).toBeUndefined()
    expect(JSON.stringify(held)).not.toContain("Review")
  })

  test("owned stations follow their owner wherever it is drawn — under an authored row, after the owner's live children, and under a landed row", () => {
    const helper = session("h1", "Helper", { parentId: "w-extract", conversation: glance("running") })
    const workers: TendBoardStation = { ...station("workers", "Workers", [extract(), helper]), presentation: { navigation: { label: "Workers", rows: [
      { id: "w-extract", title: "Extract", target: { session: "w-extract" }, state: "working" },
      { id: "h1", title: "Helper", target: { session: "h1" }, state: "working" },
    ] } } }
    const review = owned("review", "Review", "w-extract")
    const authored = sections([workers, review])
    expect(authored[0]!.rows[0]!.children!.map((row) => row.name)).toEqual(["Helper", "idle · Review"])
    const generic = sections([station("workers", "Workers", [extract(), helper]), review])
    expect(generic[0]!.rows[0]!.children!.map((row) => row.name)).toEqual(["Helper", "idle · Review"])
    const landing = session("w-extract", "Extract", { refs: [{ kind: "ticket", id: "TEN-1", url: "", target: { station: "backlog", desk: "TEN-1" } }] })
    const backlog = station("backlog", "Backlog", [], { presentation: { navigation: { label: "Backlog", rows: [{ id: "TEN-1", title: "TEN-1", target: { desk: "TEN-1" } }] } } })
    const landed = sections([backlog, station("workers", "Workers", [landing]), review])
    expect(landed[0]!.rows[0]!.children![0]!.name).toBe("Extract")
    expect(landed[0]!.rows[0]!.children![0]!.children!.map((row) => row.name)).toEqual(["idle · Review"])
    expect(landed[1]!.rows).toEqual([])
  })

  test("an author places an owned station's row (`stationId`): it nests where the author says (`parent`), wears the station's state, and the station's own row is not drawn again; a row placed under it stands there, not under its roster parent", () => {
    const helper = session("h1", "Helper", { parentId: "w-extract", conversation: glance("running") })
    const reviewer = session("c-review", "review the diff", { parentId: "w-extract", conversation: glance("running") })
    const workers: TendBoardStation = { ...station("workers", "Workers", [extract(), helper]), presentation: { navigation: { label: "Workers", rows: [
      { id: "w-extract", sessionId: "w-extract", title: "Extract", state: "working", target: { desk: "session:w-extract" } },
      { id: "h1", sessionId: "h1", title: "Helper", state: "working", target: { desk: "session:h1" } },
      { id: "unit:w-extract", title: "running · unit", state: "working", parent: "w-extract", target: { desk: "unit-plan:w-extract" } },
      { id: "node:research", title: "done · Research", state: "settled", parent: "unit:w-extract", stationId: "research", target: { desk: "node-page:research" } },
      { id: "node:review", title: "working · Review", state: "working", parent: "unit:w-extract", stationId: "review", target: { desk: "node-page:review" } },
      { id: "c-review", sessionId: "c-review", title: "review the diff", state: "working", parent: "node:review", target: { desk: "session:c-review" } },
    ] } } }
    const research = owned("research", "Research", "w-extract")
    const review = owned("review", "Review", "w-extract", [reviewer])
    const build = owned("build", "Build", "w-extract")
    const [section] = sections([workers, research, review, build])
    const owner = section!.rows[0]!
    expect(owner.name).toBe("Extract")
    expect(owner.children!.map((row) => [row.name, row.state, row.tab])).toEqual([
      ["Helper", "working", "d:workers/session:h1"],
      ["running · unit", "working", "d:workers/unit-plan:w-extract"],
      ["idle · Build", "idle", "build"],
    ])
    const unit = owner.children![1]!
    expect(unit.children!.map((row) => [row.name, row.state, row.tab])).toEqual([
      ["done · Research", "idle", "d:workers/node-page:research"],
      ["working · Review", "working", "d:workers/node-page:review"],
    ])
    const node = unit.children![1]!
    expect(node.children!.map((row) => [row.name, row.sessionId])).toEqual([["review the diff", "c-review"]])
    expect(JSON.stringify(section).match(/Research/g)!.length).toBe(1)
    expect(JSON.stringify(section).match(/Review/g)!.length).toBe(1)
    expect(section!.count).toBe(1)
  })

  test("an authored row for a session this station holds keeps the wire's facts — age, glyph — under the author's words", () => {
    const clock = sidebarClock()
    const held = session("w-extract", "Extract", { conversation: { ...glance("running"), boards: { proof: { name: "proof", revision: 1, shapes: [], selection: [] } } }, createdAt: new Date(clock.at(-5 * MINUTE)).toISOString() })
    const workers: TendBoardStation = { ...station("workers", "Workers", [held]), presentation: { navigation: { label: "Workers", rows: [
      { id: "w-extract", sessionId: "w-extract", title: "Extract the items", state: "working", target: { desk: "session:w-extract" } },
    ] } } }
    const [section] = sidebarSections({ ...sidebarInputs, stations: [workers], now: clock.now() })
    expect(section!.rows[0]).toMatchObject({ name: "Extract the items", age: "5m", glyph: "shapes" })
    expect(section!.rows[0]!.subtitle).toBeUndefined()
  })

  test("an idle owned station under a resting owner does not make the owner's row live", () => {
    const resting = session("w-extract", "Extract", { alive: false, conversation: glance("exited") })
    const working = session("w-other", "Other", { conversation: glance("running") })
    const held = sections([station("workers", "Workers", [resting, working]), owned("review", "Review", "w-extract")])
    expect(held[0]!.rows.map((row) => row.name)).toEqual(["Other", "Extract"])
  })
})

describe("the order the stations stand in", () => {
  const board = [station("a", "A", []), station("b", "B", []), station("c", "C", [])]
  const standing = (order?: readonly string[]) =>
    sidebarSections({ ...sidebarInputs,
      stations: board,
      machinePins: new Map(),
      folded: new Set(),
      expanded: new Set(),
      ...(order === undefined ? {} : { order }),
    }).map((section) => section.stationId)

  test("an order naming every station stands in it", () => {
    expect(standing(["c", "a", "b"])).toEqual(["c", "a", "b"])
  })

  test("an order naming some: the named first in that order, the rest after in board order", () => {
    expect(standing(["c"])).toEqual(["c", "a", "b"])
  })

  test("an order naming a station no longer on the board is ignored, without a crash", () => {
    expect(standing(["b", "gone", "c"])).toEqual(["b", "c", "a"])
  })
})

describe("a station's rows hold that station's own work", () => {
  const prsStation = (sessions: readonly TendBoardSession[]) => ({
    ...station("fixers", "Pull requests", sessions),
    presentation: { navigation: { label: "Pull requests", rows: [
      { id: "project:p1", title: "Document Identity", target: { station: "backlog", desk: "project:p1" } },
      { id: "pr:1", title: "#3580", parent: "project:p1", target: { desk: "pr:1" } },
      { id: "pr:2", title: "#3995", parent: "project:p1", target: { desk: "pr:2" } },
      { id: "lead", title: "Lead", parent: "project:p1", target: { desk: "lead" } },
      { id: "other", title: "Another project", target: { desk: "other" } },
    ] } },
  })
  const onProject = { kind: "project", id: "p1", target: { station: "backlog", desk: "project:p1" } }

  test("a folded station shows only the path down to the selected row", () => {
    const [section] = sidebarSections({ ...sidebarInputs, stations: [prsStation([])], folded: new Set(["fixers"]), activeTab: "d:fixers/pr:2" })
    const path = (rows: readonly { name: string; children?: readonly unknown[] }[]): unknown =>
      rows.map((row) => [row.name, path((row.children ?? []) as never)])
    expect(path(section!.rows as never)).toEqual([["Document Identity", [["#3995", []]]]])
  })

  test("a row on another station's desk gathers only its own station's sessions; the others stay home", () => {
    const fixer = session("f1", "Fixer", { refs: [onProject] })
    const builder = session("b1", "Slice builder", { refs: [onProject] })
    const [prs, workers] = sidebarSections({ ...sidebarInputs, stations: [prsStation([fixer]), station("workers", "Workers", [builder])] })
    const project = prs!.rows.find((row) => row.name === "Document Identity")!
    expect(project.children!.map((row) => row.name)).toEqual(["#3580", "#3995", "Lead", "Fixer"])
    expect(workers!.rows.map((row) => row.name)).toEqual(["Slice builder"])
  })

  test("a session resting for over a day leaves the tree; one active 2h ago stays and reads its last activity's age", () => {
    const clock = sidebarClock()
    const at = (offset: number) => new Date(clock.at(offset)).toISOString()
    const old = session("old", "Old builder", { alive: false, refs: [onProject], createdAt: at(-5 * 24 * HOUR), lastActiveAt: at(-25 * HOUR) })
    const recent = session("new", "Recent builder", { alive: false, refs: [onProject], createdAt: at(-5 * 24 * HOUR), lastActiveAt: at(-2 * HOUR) })
    const lead = session("lead", "Lead", { conversation: glance("running") })
    const oldChild = session("oc", "Old pass", { parentId: "lead", conversation: glance("exited"), lastActiveAt: at(-25 * HOUR) })
    const liveChild = session("lc", "Live pass", { parentId: "lead", conversation: glance("running"), lastActiveAt: at(-30 * HOUR) })
    const prs = prsStation([old, recent, lead, oldChild, liveChild])
    const withLead = { ...prs, presentation: { ...prs.presentation, navigation: { ...prs.presentation.navigation, rows: [
      ...prs.presentation.navigation.rows,
      { id: "lead-session", title: "Lead session", target: { session: "lead" } },
    ] } } }
    const [section] = sidebarSections({ ...sidebarInputs, stations: [withLead], now: clock.now() })
    const project = section!.rows.find((row) => row.name === "Document Identity")!
    expect(project.children!.filter((row) => row.sessionId !== undefined).map((row) => [row.name, row.age])).toEqual([["Recent builder", "2h"]])
    const leadRow = section!.rows.find((row) => row.name === "Lead session")!
    expect(leadRow.children!.map((row) => row.name)).toEqual(["Live pass"])
  })
})
