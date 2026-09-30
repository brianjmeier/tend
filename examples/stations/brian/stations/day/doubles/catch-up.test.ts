import { expect, test } from "bun:test"
import { createHash } from "node:crypto"

import { canonicalJson, type GrantCallSummary } from "tend"

import { claimSignals, doubleSignalId, EMPTY_DOUBLE_CLAIMS, reviewDoubleAnswers, settleClaim } from "./claims"
import { catchUpOf } from "./catch-up"
import { planningClockOf } from "../time"
import type { DayWorkerLifecycleFact } from "../lib/day-worker-feed"

const at = Date.parse("2026-09-21T12:00:00Z")
const worker = (slot: string, sessionId: string): DayWorkerLifecycleFact => ({
  slot, sessionId, title: slot === "held" ? "Choose API name" : "Check decoder", work: "needs", ownNeeds: true,
  word: "waiting", hand: "", at: null, lifecycle: "resting", signalAt: "2026-09-21T12:01:00Z", children: [],
})
const feed = { status: "fresh" as const, at: at + 60_000, workers: [worker("held", "worker-held"), worker("answered", "worker-answered")] }
const window = { epoch: "afk-one", from: at }

test("Catch up leads with held questions and calls an answer observed only when the daemon saw it", () => {
  const claimed = claimSignals(EMPTY_DOUBLE_CLAIMS, feed, window)
  const held = claimed.added.find((entry) => entry.sessionId === "worker-held")!
  const answered = claimed.added.find((entry) => entry.sessionId === "worker-answered")!
  const performedInputJson = JSON.stringify({ sessionId: "worker-answered", requestId: "ask-one", answer: { kind: "text", text: "Keep it." } })
  const withHeld = settleClaim(claimed.book, { claimId: held.id, workerId: held.sessionId, outcome: "held", question: "Which API name?", options: ["old", "new"], answer: "", reason: "Both change product behavior.", undo: "", reach: "product" }, "double-held", "2026-09-21T12:02:00Z")
  const withAnswer = settleClaim(withHeld, { claimId: answered.id, workerId: answered.sessionId, outcome: "answered", question: "Keep the decoder?", options: ["keep", "replace"], answer: "Keep it.", reason: "Goal says preserve behavior.", undo: "Revert this reply.", reach: "local", performedOperation: "actions.workers.answer", performedInputJson }, "double-answered", "2026-09-21T12:03:00Z")
  const clock = planningClockOf({ zone: "Europe/Madrid" })
  const unverified = catchUpOf(withAnswer, [], feed, clock, at + 300_000, window.epoch)
  expect(unverified.waiting.map((row) => row.state)).toEqual(["held", "unverified"])
  expect(unverified.answered).toEqual([])

  const observed: GrantCallSummary = { id: "call-one", grantId: "grant-one", epoch: window.epoch, sessionId: "double-answered", operation: "actions.workers.answer", resource: "worker-answered", at: "2026-09-21T12:02:30Z", outcome: "succeeded", inputHash: createHash("sha256").update(canonicalJson(JSON.parse(performedInputJson))).digest("hex") }
  expect(catchUpOf(withAnswer, [{ ...observed, inputHash: "another answer" }], feed, clock, at + 300_000, window.epoch).answered).toEqual([])
  const caughtUp = catchUpOf(withAnswer, [observed], feed, clock, at + 300_000, window.epoch)
  expect(caughtUp.waiting).toMatchObject([{ state: "held", question: "Which API name?", workerTitle: "Choose API name", ageLabel: "3m" }])
  expect(caughtUp.answered).toMatchObject([{ state: "answered", answer: "Keep it.", workerTitle: "Check decoder" }])
  expect(catchUpOf(reviewDoubleAnswers(withAnswer, [answered.id]), [observed], feed, clock, at + 300_000, window.epoch).answered).toEqual([])

  const laterSignal = { ...answered, signalAt: "2026-09-21T12:01:30Z" }
  const later = { ...laterSignal, id: doubleSignalId(laterSignal) }
  const repeated = settleClaim({ ...withAnswer, claims: [...withAnswer.claims, later] }, {
    claimId: later.id, workerId: later.sessionId, outcome: "answered", question: "And the next change?", options: ["keep"], answer: "Keep it.", reason: "Same Goal.", undo: "Revert reply.", reach: "local", performedOperation: "actions.workers.answer", performedInputJson,
  }, "double-answered", "2026-09-21T12:05:00Z")
  expect(catchUpOf(repeated, [observed], feed, clock, at + 360_000, window.epoch).answered).toHaveLength(1)
  expect(catchUpOf(repeated, [observed], feed, clock, at + 360_000, window.epoch).waiting.at(-1)?.state).toBe("unverified")
})
