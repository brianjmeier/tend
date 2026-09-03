import { describe, expect, test } from "bun:test"

import type { TendBoardContext, TendBoardSession } from "../client"
import {
  contextIcon,
  prOpenCount,
  prRowsOf,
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
): TendBoardContext => ({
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

describe("children off the roster", () => {
  test("a live child hangs under its parent; a returned one leaves the tree (page 1)", () => {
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
    const [section] = sidebarSections({
      contexts: [context("workers", "Workers", [parent, live, returned], { draw })],
      machinePins: new Map(),
      folded: new Set(),
      expanded: new Set(),
    })
    expect(section?.rows.map((row) => row.name)).toEqual(["Extract"])
    expect(section?.rows[0]?.children?.map((row) => row.name)).toEqual(["rank worker"])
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
    expect(section?.rows[0]?.tab).toBe("s:w3")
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

  test("icons follow the context's name", () => {
    expect(contextIcon({ id: "planner", title: "Planner" })).toBe("list")
    expect(contextIcon({ id: "toolwrights", title: "Toolwrights" })).toBe("wrench")
    expect(contextIcon({ id: "pr-babysitters", title: "PR Babysitters" })).toBe("git")
    expect(contextIcon({ id: "x", title: "Something" })).toBe("leaf")
  })
})
