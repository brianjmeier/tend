import { prOpenCount, prRowsOf } from "../../../../examples/ui/pull-request-presentation"
import { presentFixtureContext } from "../../../../tooling/visual/src/presentation-fixtures"
import { describe, expect, test } from "bun:test"

import type { TendBoardContext, TendBoardSession } from "../../../protocol/src/client"
import {
  contextIcon,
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
  displayName,
  alive: true,
  machine: "local",
  terminal: "zellij",
  mail: { revision: 0, count: 0 },
  card: { context: null, agent: null },
  ...extra,
})

const glance = (
  status: "idle" | "running" | "waiting" | "exited" | "compacting",
  pendingRequests = 0,
): NonNullable<TendBoardSession["conversation"]> => ({
  program: "pi",
  status,
  revision: 1,
  epoch: 1,
  pendingRequests,
})

const context = (
  id: string,
  title: string,
  sessions: readonly TendBoardSession[],
  extra: Partial<TendBoardContext> = {},
): TendBoardContext => presentFixtureContext({
  id,
  title,
  updatedRevision: 0,
  draw: null,
  view: null,
  pendingVersion: null,
  sessions,
  frame: null,
  ...extra,
})

test("sidebar rows carry subtitles only from verified session targets", () => {
  const held = session("s1", "Literal name", { subtitle: "Wire subtitle" })
  const fallback = sidebarSections({ contexts: [context("c", "C", [held])], machinePins: new Map(), folded: new Set(), expanded: new Set() })[0]!.rows[0]
  expect(fallback.subtitle).toBe("Wire subtitle")
  const authored = context("c", "C", [held], { presentation: { navigation: { label: "C", rows: [{ id: "r", title: "Authored", subtitle: "Authored subtitle", target: { session: "s1" } }] } } })
  expect(sidebarSections({ contexts: [authored], machinePins: new Map(), folded: new Set(), expanded: new Set() })[0]!.rows[0]!.subtitle).toBe("Authored subtitle")
  const desk = context("c", "C", [held], { presentation: { navigation: { label: "C", rows: [{ id: "r", title: "Desk", target: { desk: "s1" } }] } } })
  expect(sidebarSections({ contexts: [desk], machinePins: new Map(), folded: new Set(), expanded: new Set() })[0]!.rows[0]!.subtitle).toBeUndefined()
})

/* Ledger 119 (a) / 280: ONE rule for 'N inside' on the whole screen. */
describe("the children that count as inside", () => {
  test("the live ones only — a returned roster child is inside nothing", () => {
    const parent = session("p", "Extract", { conversation: glance("running") })
    const rank = session("c1", "rank worker", { parentId: "p", conversation: glance("running") })
    const deadline = session("c2", "deadline worker", { parentId: "p", conversation: glance("running") })
    const spike = session("c3", "spike worker", { parentId: "p", alive: false, conversation: glance("exited") })
    const workers = context("workers", "Workers", [parent, rank, deadline, spike])
    expect(insideChildrenOf(workers, "p").map((child) => child.id)).toEqual(["c1", "c2"])
    /* Nothing hangs under a child, and a session that names itself is no
       parent of itself. */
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
    expect(insideChildrenOf(context("workers", "Workers", [parent, live, returned], { draw }), "p").map((child) => child.id)).toEqual(["c1"])
  })

  test("a live child whose seat is not open yet is inside all the same", () => {
    const parent = session("p", "Extract", { conversation: glance("running") })
    const rank = session("c1", "rank worker", { parentId: "p", conversation: glance("running") })
    /* A worker just delegated: live on the roster, no session on the
       snapshot yet — the pane draws its row, so the chip counts it. */
    const draw = {
      workers: [
        { slot: "s-p", sessionId: "p", supervisor: null, goal: "Extract", state: "running" },
        { slot: "s-rank", sessionId: "c1", supervisor: "p", goal: "rank", state: "running" },
        { slot: "s-deadline", sessionId: null, supervisor: "p", goal: "deadline", state: "pending" },
      ],
    }
    const workers = context("workers", "Workers", [parent, rank], { draw })
    expect(insideOf(workers, "p").map((child) => child.sessionId)).toEqual(["c1", null])
    /* The surfaces that draw a ROW still get only the seated one. */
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
    const [section] = sidebarSections({
      contexts: [context("workers", "Workers", [parent, live, returned], { draw })],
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
})

describe("sections", () => {
  const workers = context("workers", "Workers", [
    session("w1", "Rest", { alive: false }),
    session("w2", "Working", { conversation: glance("running") }),
    session("w3", "Asks", { conversation: glance("waiting") }),
    session("w4", "Boarded", {
      conversation: { ...glance("idle"), boards: { b: { name: "b", revision: 1, shapes: [] } } },
    }),
  ])

  test("renamed legacy-pattern names stay literal and empty names fall back to the id", () => {
    const [section] = sidebarSections({
      contexts: [context("workers", "Workers", [session("renamed", "worker:new-key · Renamed literally"), session("empty-id", "")])],
      machinePins: new Map(),
      folded: new Set(),
      expanded: new Set(),
    })
    expect(section?.rows.map((row) => row.name)).toEqual(["worker:new-key · Renamed literally", "empty-id"])
  })

  test("rows are sessions, ordered needs you · live · resting, with a board glyph", () => {
    const [section] = sidebarSections({
      contexts: [workers],
      machinePins: new Map([["workers", { contextId: "workers", pinned: "dev-brian", declared: null }]]),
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
    /* One way in (DK-09): a row opens the session's own desk. */
    expect(section?.rows[0]?.tab).toBe("d:workers/session:w3")
  })

  test("a detached sheet swaps the glyph for the window's", () => {
    const [section] = sidebarSections({
      contexts: [workers],
      machinePins: new Map(),
      folded: new Set(),
      expanded: new Set(),
      detachedSessionIds: new Set(["w4"]),
    })
    expect(section?.rows.find((row) => row.name === "Boarded")?.glyph).toBe("external")
  })

  test("six rows show; the rest fold behind '+ N more' until expanded", () => {
    const many = context(
      "many",
      "Many",
      Array.from({ length: 9 }, (_, index) => session(`m${index}`, `M${index}`)),
    )
    const [folded] = sidebarSections({ contexts: [many], machinePins: new Map(), folded: new Set(), expanded: new Set() })
    expect(folded?.rows).toHaveLength(6)
    expect(folded?.hidden).toBe(3)
    const [opened] = sidebarSections({ contexts: [many], machinePins: new Map(), folded: new Set(), expanded: new Set(["many"]) })
    expect(opened?.rows).toHaveLength(9)
    expect(opened?.hidden).toBe(0)
    expect(opened?.expanded).toBe(true)
  })

  test("folds, pending versions and frames ride the section", () => {
    const framed = context("shells", "Shells", [], {
      pendingVersion: { fingerprint: "f" },
      frame: { kind: "provisioning", detail: "Uploading…" },
    })
    const [section] = sidebarSections({ contexts: [framed], machinePins: new Map(), folded: new Set(["shells"]), expanded: new Set() })
    expect(section?.open).toBe(false)
    expect(section?.pending).toBe(true)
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
    const [section] = sidebarSections({
      contexts: [context("prs", "Pull requests", [session("lane-1", "fix lane")], { draw })],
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
    expect(section?.rows[0]?.tab).toBe("d:prs/3075")
    expect(section?.icon).toBe("git")
  })

  test("undeclared icons use the generic leaf, regardless of workflow names", () => {
    expect(contextIcon({ id: "planner", title: "Planner" })).toBe("leaf")
    expect(contextIcon({ id: "toolwrights", title: "Toolwrights" })).toBe("leaf")
    expect(contextIcon({ id: "pr-babysitters", title: "PR Babysitters" })).toBe("leaf")
    expect(contextIcon({ id: "x", title: "Something" })).toBe("leaf")
  })
})

describe("the wire additions (ledger 18 a · 177)", () => {
  test("the icon is the declaration's; the heuristic only when none is declared or it is unknown", () => {
    expect(contextIcon({ id: "workers", title: "Workers", icon: "bolt" })).toBe("bolt")
    expect(contextIcon({ id: "workers", title: "Workers", icon: "no-such-glyph" })).toBe("leaf")
    expect(contextIcon({ id: "x", title: "Pull requests" })).toBe("leaf")
  })

  test("children hang under their parent from `parentId`, live ones only; rows and children carry the session's age", () => {
    const now = Date.parse("2026-09-03T12:00:00Z")
    const parent = session("p", "Extract", { createdAt: "2026-09-03T10:00:00Z", lastActiveAt: "2026-09-03T11:59:00Z", conversation: glance("running") })
    const live = session("c1", "rank worker", { parentId: "p", createdAt: "2026-09-03T11:46:00Z", conversation: glance("running") })
    const returned = session("c2", "spike worker", { parentId: "p", alive: false, createdAt: "2026-09-03T09:00:00Z", conversation: glance("exited") })
    const [section] = sidebarSections({
      contexts: [context("workers", "Workers", [parent, live, returned], { actions: [{ name: "delegate", title: "New worker…", primary: true, takesInput: true }] })],
      machinePins: new Map(),
      folded: new Set(),
      expanded: new Set(),
      now,
    })
    expect(section!.rows.map((row) => [row.name, row.age, row.children?.map((child) => [child.name, child.age])])).toEqual([
      ["Extract", "2h", [["rank worker", "14m"]]],
    ])
    expect(section!.rows[0]?.title).toBe("since 2h · active 1m ago")
    expect(section!.count).toBe(1)
    expect(section!.add).toBe(true)
  })

  test("a context declaring actions without a primary has no +; one declaring none keeps the PR rule", () => {
    const [prs] = sidebarSections({
      contexts: [context("prs", "Pull requests", [], { actions: [{ name: "refresh", title: "Refresh", takesInput: false }], draw: { yourCall: [], reviewing: [], fixing: [], yours: [] } })],
      machinePins: new Map(),
      folded: new Set(),
      expanded: new Set(),
    })
    expect(prs!.add).toBe(false)
    const [shells] = sidebarSections({ contexts: [context("shells", "Shells", [])], machinePins: new Map(), folded: new Set(), expanded: new Set() })
    expect(shells!.add).toBe(true)
  })
})

test("authored navigation nests live children while preserving filtered rows and labels", () => {
  const sessions = [session("p", "raw parent"), session("c", "raw child", { parentId: "p" }), session("done", "done", { parentId: "p", alive: false }), session("hidden", "hidden")]
  const c = context("custom", "Custom", sessions)
  const [section] = sidebarSections({
    contexts: [{ ...c, presentation: {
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

test("authored navigation keeps a child visible when its parent is filtered out", () => {
  const c = context("custom", "Custom", [session("p", "parent"), session("c", "child", { parentId: "p" })])
  const [section] = sidebarSections({ contexts: [{ ...c, presentation: { navigation: { label: "Custom", rows: [{ id: "c", title: "Child", target: { session: "c" } }] } } }], machinePins: new Map(), folded: new Set(), expanded: new Set() })
  expect(section?.rows.map(row => row.name)).toEqual(["Child"])
})

test("authored navigation keeps its mixed-state order through budgeting and expansion", () => {
  const navigation = { label: "Custom", rows: [
    { id: "rest", title: "Authored rest", target: { desk: "rest" }, state: "resting" as const },
    { id: "need", title: "Authored need", target: { desk: "need" }, state: "needs" as const },
    { id: "work", title: "Authored work", target: { desk: "work" }, state: "working" as const },
  ] }
  const custom: TendBoardContext = { ...context("custom", "Custom", []), presentation: { navigation } }
  const options: Parameters<typeof sidebarSections>[0] = { contexts: [custom], machinePins: new Map(), folded: new Set(), budget: 2, expanded: new Set() }
  const [limited] = sidebarSections({ ...options, expanded: new Set() })
  expect(limited?.rows.map((row) => row.name)).toEqual(["Authored rest", "Authored need"])
  expect(limited?.hidden).toBe(1)
  const [expanded] = sidebarSections({ ...options, expanded: new Set(["custom"]) })
  expect(expanded?.rows.map((row) => row.name)).toEqual(["Authored rest", "Authored need", "Authored work"])
  expect(expanded?.hidden).toBe(0)
})

/* UX-09 (TDA-01): a context whose view failed wears the cue beside its
   count — the state dot in red, the word for a reader, the sentence as the
   tooltip — and only while the context still names the bundle that failed. */
describe("the navigation cue", () => {
  const failed = { href: "/v1/views/workers/fp1", kind: "crash" as const, word: "view crashed", sentence: "stacks is not iterable" }
  const workers = context("workers", "Workers", [], { view: { href: "/v1/views/workers/fp1", fingerprint: "fp1" } })

  test("a failed view is the section's cue: red, worded, with the sentence", () => {
    const [section] = sidebarSections({
      contexts: [workers],
      machinePins: new Map(),
      folded: new Set(),
      expanded: new Set(),
      viewFailures: new Map([["workers", failed]]),
    })
    expect(section!.cue).toEqual({ state: "broken", word: "view crashed", sentence: "stacks is not iterable" })
  })

  test("a failure of a bundle the context no longer names is no cue", () => {
    const replaced = context("workers", "Workers", [], { view: { href: "/v1/views/workers/fp2", fingerprint: "fp2" } })
    const [section] = sidebarSections({
      contexts: [replaced],
      machinePins: new Map(),
      folded: new Set(),
      expanded: new Set(),
      viewFailures: new Map([["workers", failed]]),
    })
    expect(section!.cue).toBeUndefined()
  })

  test("no failure, no cue", () => {
    const [section] = sidebarSections({ contexts: [workers], machinePins: new Map(), folded: new Set(), expanded: new Set() })
    expect(section!.cue).toBeUndefined()
  })
})

for (const targetKind of ["session", "desk"] as const) {
  test(`${targetKind} destinations preserve declared session lineage at every level`, () => {
    const sessions = [session("p", "Parent"), session("c", "Child", { parentId: "p" }), session("g", "Grandchild", { parentId: "c" })]
    const rows = sessions.map(s => ({ id: `nav-${s.id}`, title: s.displayName, sessionId: s.id,
      target: targetKind === "desk" ? { desk: `files-${s.id}` } : { session: s.id } }))
    const [section] = sidebarSections({ contexts: [{ ...context("custom", "Custom", sessions), presentation: {
      navigation: { label: "Custom", rows },
    } }], machinePins: new Map(), folded: new Set(), expanded: new Set(), budget: 1 })
    expect(section?.count).toBe(1)
    expect(section?.hidden).toBe(0)
    expect(section?.rows[0]?.children?.[0]?.children?.[0]?.name).toBe("Grandchild")
    expect(section?.rows[0]?.children?.[0]?.tab).toBe(targetKind === "desk" ? "d:custom/files-c" : "d:custom/session:c")
  })
}

/* ————— a context's own grouping in the column (folders, decided) ————— */

describe("the groups a context files its rows under", () => {
  const filed = (groups: unknown) =>
    sidebarSections({
      contexts: [
        {
          ...context("workers", "Workers", [
            session("w-1", "Ship worker folders", { conversation: glance("running") }),
            session("w-2", "Trace the reconnect", { alive: false }),
            session("w-3", "Nobody filed me"),
          ]),
          presentation: { grouping: groups } as TendBoardContext["presentation"],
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
      /* Inside a folder the sidebar's own order still decides: what is live
         before what rests (h2). */
      ["Deep links", ["Ship worker folders", "Trace the reconnect"]],
      ["", ["Nobody filed me"]],
    ])
    /* The flat list is unchanged: the section's order and its budget. */
    expect(section.rows).toHaveLength(3)
  })

  test("an empty group is not drawn — the column is narrow", () => {
    const section = filed([
      { id: "f-deep", label: "Deep links", sessions: ["w-1"] },
      { id: "f-none", label: "Notifications", sessions: [] },
    ])
    expect(section.groups?.map((group) => group.label)).toEqual(["Deep links", ""])
  })

  test("a context that publishes no grouping keeps the one flat list", () => {
    expect(filed(undefined).groups).toBeUndefined()
  })

  test("authored rows keep their order within the author's explicit group sequence", () => {
    const sessions = [session("w-1", "One"), session("w-2", "Two"), session("w-3", "Three")]
    const custom: TendBoardContext = { ...context("custom", "Custom", sessions), presentation: {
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
    const options: Parameters<typeof sidebarSections>[0] = {
      contexts: [custom],
      machinePins: new Map(),
      folded: new Set(),
      expanded: new Set(),
      budget: 2,
    }
    const [limited] = sidebarSections({ ...options, expanded: new Set() })
    expect(limited?.groups?.map((group) => [group.label, group.rows.map((row) => row.name)])).toEqual([
      ["First", ["Two", "One"]],
    ])
    const [expanded] = sidebarSections({ ...options, expanded: new Set(["custom"]) })
    expect(expanded?.groups?.map((group) => [group.label, group.rows.map((row) => row.name)])).toEqual([
      ["Second", ["Three"]],
      ["First", ["Two", "One"]],
    ])
  })
})
