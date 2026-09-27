import { expect, test } from "bun:test"

import type { DayWorkerFeed, DayWorkerLifecycleFact, DayWorkerLifecycle } from "./lib/day-worker-feed"
import { advanceWorkerStarts } from "./lifecycle"
import { decodeState, EMPTY_STATE, encodeState, type State } from "./memory"
import type { WorkerStart } from "./start"

const AT = Date.parse("2026-09-21T13:12:00Z")
const accepted: WorkerStart = { state: "accepted", requestId: "request-one", block: "block-one", slot: "slot-one", at: AT - 60_000, goalId: "goal-one" }
const day = (starts: WorkerStart[] = [accepted]): State => ({ ...EMPTY_STATE, starts })
const fact = (lifecycle: DayWorkerLifecycle, changes: Partial<DayWorkerLifecycleFact> = {}): DayWorkerLifecycleFact => ({
  slot: "slot-one", sessionId: "session-one", title: "Build Day", work: "working",
  ownNeeds: false, word: "working", hand: "", at: null, children: [], lifecycle, ...changes,
})
const feed = (status: DayWorkerFeed["status"], workers: DayWorkerLifecycleFact[]): DayWorkerFeed => ({
  status, at: status === "missing" ? null : AT, workers,
})

test("a fresh visible session starts an accepted slot once and preserves its Goal", () => {
  const first = advanceWorkerStarts(day(), feed("fresh", [fact("running")]), AT)
  expect(first.transitions).toEqual([{
    state: "started", requestId: "request-one", block: "block-one", slot: "slot-one",
    sessionId: "session-one", via: "delegate", at: AT, goalId: "goal-one",
  }])
  expect(first.state.starts).toEqual(first.transitions)
  const again = advanceWorkerStarts(first.state, feed("fresh", [fact("running")]), AT + 1_000)
  expect(again.state).toBe(first.state)
  expect(again.transitions).toEqual([])
})

test("a restart keeps the accepted slot and a persisted started stamp stays settled across ticks", () => {
  const restored = decodeState(encodeState(day()))
  const first = advanceWorkerStarts(restored, feed("fresh", [fact("running")]), AT)
  expect(first.state.starts[0]).toMatchObject({ state: "started", goalId: "goal-one" })
  const persisted = decodeState(encodeState(first.state))
  expect(advanceWorkerStarts(persisted, feed("stale", [fact("retired", { retirement: { kind: "archived" } })]), AT + 1_000).state).toBe(persisted)
  expect(advanceWorkerStarts(persisted, feed("fresh", [fact("running")]), AT + 2_000).state).toBe(persisted)
})

test.each(["resting", "dialog-waiting", "returned"] as const)("a first fresh reading can find a session already %s", (lifecycle) => {
  expect(advanceWorkerStarts(day(), feed("fresh", [fact(lifecycle)]), AT).state.starts[0]).toMatchObject({ state: "started", sessionId: "session-one" })
})

test("missing, stale, unknown, and an absent slot never advance or retire an accepted start", () => {
  const state = day()
  for (const reading of [
    feed("missing", []),
    feed("stale", [fact("retired", { retirement: { kind: "archived" } })]),
    feed("fresh", [fact("unknown")]),
    feed("fresh", []),
  ]) {
    const result = advanceWorkerStarts(state, reading, AT)
    expect(result.state).toBe(state)
    expect(result.transitions).toEqual([])
  }
})

test("an explicit launch failure makes the slot retryable, and an old slot cannot overwrite a new attempt", () => {
  const failure = fact("failed", { sessionId: null, failure: { at: "2026-09-21T13:11:00Z", message: "Clone failed" } })
  const failed = advanceWorkerStarts(day(), feed("fresh", [failure]), AT)
  expect(failed.state.starts[0]).toEqual({
    state: "failed", requestId: "request-one", block: "block-one", slot: "slot-one",
    why: "Clone failed", at: AT, goalId: "goal-one",
  })
  const retry: WorkerStart = { state: "asked", requestId: "request-two", block: "block-one", at: AT + 1_000, goalId: "goal-one" }
  const retried = { ...failed.state, starts: [...failed.state.starts, retry] }
  expect(advanceWorkerStarts(retried, feed("fresh", [failure]), AT + 2_000).state).toBe(retried)
  const acceptedRetry: WorkerStart = { state: "accepted", requestId: "request-two", block: "block-one", slot: "slot-two", at: AT + 2_000, goalId: "goal-one" }
  const waiting = { ...retried, starts: [...failed.state.starts, acceptedRetry] }
  expect(advanceWorkerStarts(waiting, feed("fresh", [failure]), AT + 3_000).state).toBe(waiting)
  expect(advanceWorkerStarts(waiting, feed("fresh", [failure, fact("running", { slot: "slot-two", sessionId: "session-two" })]), AT + 4_000).state.starts[1]).toMatchObject({ state: "started", slot: "slot-two", sessionId: "session-two" })
})

test("only an explicit tombstone retires an accepted or matching started session", () => {
  const tombstone = fact("retired", { retirement: { kind: "archived" } })
  expect(advanceWorkerStarts(day(), feed("fresh", [tombstone]), AT).state.starts[0]).toEqual({
    state: "retired", requestId: "request-one", block: "block-one", slot: "slot-one",
    sessionId: "session-one", reason: "archived", at: AT, goalId: "goal-one",
  })
  const started = advanceWorkerStarts(day(), feed("fresh", [fact("running")]), AT).state
  expect(advanceWorkerStarts(started, feed("fresh", [fact("unknown")]), AT + 1_000).state).toBe(started)
  expect(advanceWorkerStarts(started, feed("stale", [tombstone]), AT + 1_000).state).toBe(started)
  expect(advanceWorkerStarts(started, feed("missing", []), AT + 1_000).state).toBe(started)
  expect(advanceWorkerStarts(started, feed("fresh", [fact("retired", { sessionId: "other", retirement: { kind: "departed" } })]), AT + 1_000).state).toBe(started)
  expect(advanceWorkerStarts(started, feed("fresh", [tombstone]), AT + 1_000).state.starts[0]).toMatchObject({ state: "retired", sessionId: "session-one", reason: "archived" })
})

test("a child Worker slot is found under its parent without transitioning the parent", () => {
  const parent = fact("running", { slot: "other", sessionId: "other-session", children: [fact("dialog-waiting")] })
  expect(advanceWorkerStarts(day(), feed("fresh", [parent]), AT).state.starts[0]).toMatchObject({ state: "started", sessionId: "session-one" })
})

test("duplicate facts for one slot are ambiguous and cannot move its stamp", () => {
  const state = day()
  const reading = feed("fresh", [fact("running"), fact("retired", { retirement: { kind: "archived" } })])
  expect(advanceWorkerStarts(state, reading, AT).state).toBe(state)
})
