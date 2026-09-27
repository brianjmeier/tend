import { expect, test } from "bun:test"

import type { DayWorkerLifecycleFact } from "../lib/day-worker-feed"
import { EMPTY_STATE } from "../memory"
import { doubleBriefOf } from "./brief"

const child: DayWorkerLifecycleFact = {
  slot: "child", sessionId: "child-session", title: "Review API", work: "working", ownNeeds: false,
  word: "reviewing", hand: "", at: null, lifecycle: "running", children: [],
}
const root: DayWorkerLifecycleFact = {
  slot: "root", sessionId: "root-session", title: "Build Day", work: "working", ownNeeds: false,
  word: "building", hand: "", at: null, lifecycle: "running", children: [child],
}

test("a child double reads the current Goal of its root block, not an old Worker brief", () => {
  const state = {
    ...EMPTY_STATE,
    blocks: [{ id: "block-one", name: { kind: "text" as const, line: "Build Day", isResolving: false }, start: 1, end: 2, reason: "", repository: "", goalId: "goal-one" }],
    starts: [{ state: "started" as const, requestId: "start-one", slot: "root", sessionId: "root-session", via: "delegate" as const, block: "block-one", at: 1 }],
    goals: [{ id: "goal-one", line: "Make review clear", agreedAt: 2, revision: 2, history: [{ line: "Old line", at: 1 }, { line: "Make review clear", at: 2 }] }],
  }
  const feed = { status: "fresh" as const, at: 3, workers: [root] }
  expect(doubleBriefOf(state, feed, "child-session")).toMatchObject({
    workerId: "child-session", workerTitle: "Review API", block: { id: "block-one", title: "Build Day" },
    goal: { id: "goal-one", line: "Make review clear", revision: 2 },
  })
  expect(doubleBriefOf(state, feed, "unrelated-session")).toBeNull()
  expect(doubleBriefOf(state, { ...feed, status: "stale" }, "child-session")).toBeNull()
  expect(doubleBriefOf(state, { ...feed, workers: [{ ...root, sessionId: "replacement-session" }] }, "child-session")?.block).toBeNull()
})
