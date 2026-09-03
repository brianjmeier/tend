import { describe, expect, test } from "bun:test"

import type { ChatEntry } from "../chat/chat-session"
import type { TendBoardSession } from "../client"
import { ageOf, childrenOf, delegationsOf, placeChildren, rosterChildrenOf } from "./subagents"

const NOW = Date.parse("2026-09-03T12:00:00Z")

const session = (id: string, displayName: string, status: "running" | "waiting" | "idle", statusLine?: string): TendBoardSession => ({
  id,
  displayName,
  alive: true,
  machine: "dev-brian",
  terminal: "pi",
  mail: { revision: 0, count: 0 },
  card: { context: null, agent: null },
  conversation: {
    program: "pi",
    status,
    revision: 1,
    epoch: 1,
    pendingRequests: status === "waiting" ? 1 : 0,
    ...(statusLine === undefined ? {} : { statusLine }),
  },
})

const roster = {
  workers: [
    { slot: "s-parent", sessionId: "p", supervisor: null, goal: "Extract", state: "running" },
    { slot: "s-rank", sessionId: "c1", supervisor: "p", goal: "rank the boxes", state: "running", createdAt: "2026-09-03T11:46:00Z" },
    { slot: "s-deadline", sessionId: "c2", supervisor: "p", goal: "scope THE-4335", state: "running", createdAt: "2026-09-03T11:19:00Z" },
    { slot: "s-spike", sessionId: "c3", supervisor: "p", goal: "the SIGTERM spike", state: "returned", createdAt: "2026-09-03T08:00:00Z", outcome: { at: "2026-09-03T09:00:00Z", summary: "the SIGTERM test went green · 2 files" } },
    { slot: "s-other", sessionId: "x", supervisor: "q", goal: "someone else's", state: "running" },
    { slot: "s-gone", sessionId: null, supervisor: "p", goal: "lost one", state: "archived" },
  ],
}

describe("a session's background workers off the roster", () => {
  test("children are the roster's workers whose supervisor is the session, in the drawn state words", () => {
    const sessions = new Map([
      ["c1", session("c1", "worker:s-rank · rank the boxes", "running", "ranking by project now")],
      ["c2", session("c2", "deadline worker", "waiting")],
    ])
    const rows = childrenOf(roster, "p", sessions, NOW)
    expect(rows.map((row) => [row.name, row.state, row.word, row.age, row.hand ?? null, row.returned ?? null])).toEqual([
      ["rank the boxes", "working", "working", "14m", "ranking by project now", null],
      ["deadline worker", "needs", "needs you", "41m", null, null],
      ["the SIGTERM spike", "returned", "returned", "3h", null, "the SIGTERM test went green · 2 files"],
    ])
  })

  test("a draw that is not the roster yields nothing", () => {
    expect(childrenOf(null, "p", new Map(), NOW)).toEqual([])
    expect(childrenOf({ sections: [] }, "p", new Map(), NOW)).toEqual([])
  })

  test("ages print as minutes, hours, then days", () => {
    expect(ageOf("2026-09-03T11:59:40Z", NOW)).toBe("0m")
    expect(ageOf("2026-09-02T13:00:00Z", NOW)).toBe("23h")
    expect(ageOf("2026-08-31T12:00:00Z", NOW)).toBe("3d")
    expect(ageOf(undefined, NOW)).toBe("")
  })
})

const assistant = (key: string, calls: readonly { command: string; result?: string }[]): ChatEntry => ({
  kind: "assistant",
  key,
  textParts: [],
  thinkingParts: [],
  tools: calls.map((call, index) => ({
    toolCallId: `${key}-${index}`,
    toolName: "tend",
    args: { command: call.command, input: {} },
    partial: null,
    resultText: call.result ?? null,
    details: null,
    isError: false,
    done: true,
  })),
  stopReason: null,
  errorMessage: null,
  model: null,
})

const said = (key: string, text: string): ChatEntry => ({ ...(assistant(key, []) as Extract<ChatEntry, { kind: "assistant" }>), textParts: [text] })

describe("where a delegation happened", () => {
  test("a tend delegate call is a delegation; its answer's slot names the child", () => {
    const entry = assistant("a1", [
      { command: "actions.workers.delegate", result: JSON.stringify({ slot: "s-rank" }) },
      { command: "actions.workers.inspect" },
      { command: "actions.workers.delegate", result: "not json" },
    ])
    expect(delegationsOf(entry)).toEqual(["s-rank", null])
  })

  test("children print after the agent's next words about the delegation; the rest after the last turn", () => {
    const sessions = new Map<string, TendBoardSession>()
    const children = childrenOf(roster, "p", sessions, NOW)
    const entries: ChatEntry[] = [
      assistant("a1", [{ command: "actions.workers.delegate", result: JSON.stringify({ slot: "s-deadline" }) }, { command: "actions.workers.delegate" }]),
      said("a2", "Delegated both."),
      said("a3", "Meanwhile the summary."),
      { kind: "user", key: "u1", text: "go on", imageCount: 0, local: false, entryId: null },
      assistant("a4", []),
    ]
    const placed = placeChildren(entries, children)
    expect(placed.under.get("a1")).toBeUndefined()
    expect(placed.under.get("a2")?.map((child) => child.slot)).toEqual(["s-deadline", "s-rank"])
    expect(placed.under.get("a3")).toBeUndefined()
    expect(placed.rest.map((child) => child.slot)).toEqual(["s-spike"])
  })

  test("two calls in separate entries both wait for the next words (page 1: 'Delegated both.' then every row)", () => {
    const children = childrenOf(roster, "p", new Map(), NOW)
    const entries: ChatEntry[] = [
      assistant("a1", [{ command: "actions.workers.delegate", result: JSON.stringify({ slot: "s-rank" }) }]),
      assistant("a2", [{ command: "actions.workers.delegate", result: JSON.stringify({ slot: "s-deadline" }) }]),
      said("a3", "Delegated both."),
    ]
    const placed = placeChildren(entries, children)
    expect(placed.under.get("a1")).toBeUndefined()
    expect(placed.under.get("a2")).toBeUndefined()
    expect(placed.under.get("a3")?.map((child) => child.slot)).toEqual(["s-rank", "s-deadline"])
  })

  test("a delegation the turn never speaks about prints under the call itself", () => {
    const children = childrenOf(roster, "p", new Map(), NOW)
    const entries: ChatEntry[] = [
      assistant("a1", [{ command: "actions.workers.delegate", result: JSON.stringify({ slot: "s-rank" }) }]),
      { kind: "user", key: "u1", text: "go on", imageCount: 0, local: false, entryId: null },
    ]
    expect(placeChildren(entries, children).under.get("a1")?.map((child) => child.slot)).toEqual(["s-rank"])
  })

  test("the roster names every child's parent and whether it is still at work", () => {
    expect([...rosterChildrenOf(roster)]).toEqual([
      ["c1", { parent: "p", live: true }],
      ["c2", { parent: "p", live: true }],
      ["c3", { parent: "p", live: false }],
      ["x", { parent: "q", live: true }],
    ])
    expect(rosterChildrenOf(null).size).toBe(0)
  })
})
