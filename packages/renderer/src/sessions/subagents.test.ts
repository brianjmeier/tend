import { presentWorkers } from "../../../../examples/ui/delegated-presentation"
import { describe, expect, test } from "bun:test"

import type { ChatEntry } from "../chat/chat-session"
import type { TendBoardSession } from "../../../protocol/src/client"
import { ageOf, childrenOf, glanceOf, placeChildren, relatedChildrenOf, type SubagentFacts } from "./subagents"
import type { LifeState } from "../../../kit/src/index"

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
    const rows = childrenOf(presentWorkers({ draw: roster, sessions: [] }), "p", sessions, NOW)
    expect(rows.map((row) => [row.name, row.state, row.word, row.age, row.hand ?? null, row.returned ?? null])).toEqual([
      ["rank the boxes", "working", "working", "14m", "ranking by project now", null],
      ["deadline worker", "needs", "needs you", "41m", null, null],
      ["the SIGTERM spike", "returned", "returned", "3h", null, "the SIGTERM test went green · 2 files"],
    ])
  })

  test("a live child the snapshot no longer holds prints the goal it had and `gone`; a returned one keeps its word (TDA-14)", () => {
    const left = {
      workers: [
        { slot: "s-review", sessionId: "c9", supervisor: "p", goal: "first reviewer", state: "running", createdAt: "2026-09-03T11:00:00Z" },
        { slot: "s-spike", sessionId: "c3", supervisor: "p", goal: "the SIGTERM spike", state: "returned", createdAt: "2026-09-03T08:00:00Z", outcome: { at: "2026-09-03T09:00:00Z", summary: "went green" } },
      ],
    }
    const rows = childrenOf(presentWorkers({ draw: left, sessions: [] }), "p", new Map(), NOW)
    expect(rows.map((row) => [row.name, row.state, row.word, row.sessionId])).toEqual([
      ["first reviewer", "gone", "gone", "c9"],
      ["the SIGTERM spike", "returned", "returned", "c3"],
    ])
    /* Nothing of the join key reaches the printed facts. */
    expect(rows[0]?.name).not.toContain("c9")
  })

  test("a child carries its effort and its question, so the card can print both (ledger 223, 127)", () => {
    const asking = session("c2", "deadline worker", "waiting")
    const sessions = new Map([
      ["c1", session("c1", "worker:s-rank · rank the boxes", "running", "ranking by project now")],
      [
        "c2",
        {
          ...asking,
          conversation: {
            ...asking.conversation!,
            thinkingLevel: "xhigh",
            question: "two scopes for THE-4335 — which one?",
          },
        },
      ],
    ])
    const rows = childrenOf(presentWorkers({ draw: roster, sessions: [] }), "p", sessions, NOW)
    expect(rows.map((row) => [row.effort ?? null, row.question ?? null])).toEqual([
      [null, null],
      ["xhigh", "two scopes for THE-4335 — which one?"],
      [null, null],
    ])
  })

  test("a draw that is not the roster yields nothing", () => {
    expect(childrenOf(undefined, "p", new Map(), NOW)).toEqual([])
    expect(childrenOf({}, "p", new Map(), NOW)).toEqual([])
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
    omitted: null,
    content: null,
  })),
  stopReason: null,
  errorMessage: null,
  model: null,
})

const said = (key: string, text: string): ChatEntry => ({ ...(assistant(key, []) as Extract<ChatEntry, { kind: "assistant" }>), textParts: [text] })

describe("where a delegation happened", () => {

  test("children print at the transcript's end in roster order (ledger 56 c)", () => {
    const sessions = new Map<string, TendBoardSession>()
    const children = childrenOf(presentWorkers({ draw: roster, sessions: [] }), "p", sessions, NOW)
    const entries: ChatEntry[] = [
      assistant("a1", [{ command: "actions.workers.delegate", result: JSON.stringify({ slot: "s-deadline" }) }, { command: "actions.workers.delegate" }]),
      said("a2", "Delegated both."),
      said("a3", "Meanwhile the summary."),
      { kind: "user", key: "u1", text: "go on", imageCount: 0, local: false, entryId: null },
      assistant("a4", []),
    ]
    /* Ledger 56 (c): every child at the end, in roster order — nothing
       hangs under a call or under the agent's words. */
    const placed = placeChildren(entries, children)
    expect(placed.under.size).toBe(0)
    expect(placed.rest.map((child) => child.slot)).toEqual(children.map((child) => child.slot))
  })

  test("a delegation the turn never speaks about prints at the end too", () => {
    const children = childrenOf(presentWorkers({ draw: roster, sessions: [] }), "p", new Map(), NOW)
    const entries: ChatEntry[] = [
      assistant("a1", [{ command: "actions.workers.delegate", result: JSON.stringify({ slot: "s-rank" }) }]),
      { kind: "user", key: "u1", text: "go on", imageCount: 0, local: false, entryId: null },
    ]
    const placed = placeChildren(entries, children)
    expect(placed.under.get("a1")).toBeUndefined()
    expect(placed.rest.map((child) => child.slot)).toContain("s-rank")
  })

  test("the roster names every child's parent and whether it is still at work", () => {
    expect([...relatedChildrenOf(presentWorkers({ draw: roster, sessions: [] }))]).toEqual([
      ["c1", { parent: "p", live: true }],
      ["c2", { parent: "p", live: true }],
      ["c3", { parent: "p", live: false }],
      ["x", { parent: "q", live: true }],
    ])
    expect(relatedChildrenOf(undefined).size).toBe(0)
  })
})

test("wire parentId takes precedence over an outdated authored relationship", () => {
  const child = { ...session("c1", "Child", "running"), parentId: "new-parent" }
  const presentation = presentWorkers({ draw: roster, sessions: [child] })
  const sessions = new Map([[child.id, child]])
  expect(childrenOf(presentation, "p", sessions, NOW).some((row) => row.sessionId === child.id)).toBe(false)
  expect(childrenOf(presentation, "new-parent", sessions, NOW).map((row) => row.sessionId)).toEqual([child.id])
})

describe("the deck's folded glance", () => {
  const fact = (slot: string, state: LifeState, word: string): SubagentFacts => ({ slot, sessionId: slot, name: slot, state, word, age: "1m" })

  test("counts every state present, a child asking for you first", () => {
    expect(
      glanceOf([
        fact("a", "working", "working"),
        fact("b", "returned", "returned"),
        fact("c", "needs", "needs you"),
        fact("d", "working", "working"),
        fact("e", "returned", "returned"),
      ]),
    ).toEqual([
      { state: "needs", word: "needs you", count: 1 },
      { state: "working", word: "working", count: 2 },
      { state: "returned", word: "returned", count: 2 },
    ])
  })

  test("no children, no glance", () => {
    expect(glanceOf([])).toEqual([])
  })
})
