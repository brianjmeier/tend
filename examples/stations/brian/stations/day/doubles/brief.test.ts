import { expect, test } from "bun:test"

import type { DayWorkerLifecycleFact } from "../lib/day-worker-feed"
import { EMPTY_STATE } from "../memory"
import { doubleBriefOf, SPEC_CLIPPED_GAP, SPEC_TEXT_GAP } from "./brief"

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

test("a double's brief carries the spec text Backlog published for its block's ticket; a clipped one says so, and a ticket with none names the gap", () => {
  const item = { kind: "ticket" as const, id: "t-1", key: "ONE-1", title: "Wire the decoder", isDone: false, url: "", repository: "tend", spec: "specced" as const }
  const state = {
    ...EMPTY_STATE,
    blocks: [{ id: "b-1", name: { kind: "ticket" as const, id: "t-1", key: "ONE-1", title: "Wire the decoder", source: "tracker", isDone: false }, start: 1, end: 2, reason: "", repository: "", goalId: undefined }],
    starts: [{ state: "started" as const, requestId: "r-1", slot: "root", sessionId: "root-session", via: "delegate" as const, block: "b-1", at: 1 }],
  }
  const feed = { status: "fresh" as const, at: 3, workers: [root] }
  const items = { source: "tracker", publishedAt: 1, items: [item] }
  const specOf = (specs: { specs: { id: string; key: string; text: string; isClipped: boolean }[] }) => doubleBriefOf(state as never, feed, "root-session", items, specs)?.ticket?.spec
  expect(specOf({ specs: [{ id: "t-1", key: "ONE-1", text: "## Spec", isClipped: false }] })).toEqual({ state: "specced", text: "## Spec" })
  expect(specOf({ specs: [{ id: "t-1", key: "ONE-1", text: "## Sp", isClipped: true }] })).toEqual({ state: "specced", text: "## Sp", gap: SPEC_CLIPPED_GAP })
  expect(specOf({ specs: [{ id: "t-2", key: "ONE-2", text: "## Other", isClipped: false }] })).toEqual({ state: "specced", text: null, gap: SPEC_TEXT_GAP })
})
