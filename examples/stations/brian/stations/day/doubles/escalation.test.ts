import { expect, test } from "bun:test"
import { createHash } from "node:crypto"

import { canonicalJson, type GrantCallSummary } from "tend"
import { MINUTE, SECOND, testClock } from "tend/testing"

import type { DayWorkerFeed } from "../lib/day-worker-feed"
import { planningClockOf } from "../time"
import { claimSignals, decodeDoubleClaimBook, doubleSignalId, EMPTY_DOUBLE_CLAIMS, finishDoubleEscalation, settleClaim, type DoubleSignal } from "./claims"
import { catchUpOf } from "./catch-up"
import { escalationStep, ESCALATION_WAIT_MS } from "./escalation"

const startsAt = Date.parse("2026-09-21T12:00:00Z")
const clockOf = () => testClock({ startsAt })
const isoAt = (clock: ReturnType<typeof clockOf>, offset: number): string => new Date(clock.at(offset)).toISOString()
const claimOf = (clock: ReturnType<typeof clockOf>): DoubleSignal => {
  const signal = { epoch: "afk-one", slot: "slot-one", sessionId: "worker-one", workerTitle: "Worker", lifecycle: "resting" as const,
    signalAt: isoAt(clock, MINUTE), inputRevision: 3, mailBody: "Read claim." }
  return { ...signal, id: doubleSignalId(signal) }
}
const feedOf = (clock: ReturnType<typeof clockOf>, claim: DoubleSignal, revision: number): DayWorkerFeed => ({ status: "fresh", at: clock.at(2 * MINUTE), workers: [{
  slot: "slot-one", sessionId: "worker-one", title: "Worker", work: "needs", ownNeeds: true, word: "waiting", hand: "", at: null,
  lifecycle: "resting", signalAt: claim.signalAt, inputRevision: revision, children: [],
}] })
const decisionOf = (claim: DoubleSignal) => ({ claimId: claim.id, workerId: claim.sessionId, outcome: "held" as const, question: "Which decoder?", options: ["old", "new"], answer: "", reason: "Ask first.", undo: "", reach: "local" as const, proposedDefault: "Keep the old decoder.", inputRevision: 3 })
const bookOf = (clock: ReturnType<typeof clockOf>, claim: DoubleSignal) => settleClaim({ ...EMPTY_DOUBLE_CLAIMS, claims: [claim] }, decisionOf(claim), "double-one", isoAt(clock, 2 * MINUTE))
const planningClock = () => planningClockOf({ zone: "Europe/Madrid" })

test("Day saves Workers' input revision with the original claim", async () => {
  const clock = clockOf()
  await clock.advance(MINUTE)
  const claim = claimOf(clock)
  const claimed = claimSignals(EMPTY_DOUBLE_CLAIMS, feedOf(clock, claim, 3), { epoch: claim.epoch, from: clock.now() - 1 })
  expect(claimed.added[0]?.inputRevision).toBe(3)
  expect(decodeDoubleClaimBook(JSON.parse(JSON.stringify(claimed.book))).claims[0]?.inputRevision).toBe(3)
})

test("one-minute fallback uses the publisher-owned baseline and stable exact instruction", async () => {
  const clock = clockOf()
  const claim = claimOf(clock)
  const current = bookOf(clock, claim)
  await clock.advance(2 * MINUTE)
  const feed = feedOf(clock, claim, 3)
  await clock.advance(ESCALATION_WAIT_MS - 1)
  const deadline = clock.now() + 1
  expect(escalationStep(current, claim.id, feed, claim.epoch, clock.now(), "workers")).toEqual({ kind: "wait", until: deadline })
  await clock.advance(1)
  const step = escalationStep(current, claim.id, feed, claim.epoch, clock.now(), "workers")
  expect(step).toMatchObject({ kind: "send", requestId: `double-default-${claim.id}` })
  if (step.kind !== "send") throw new Error("Expected the default instruction.")
  expect(step.body).toContain('"expectedInputRevision":3')
  expect(step.body).toContain('"text":"Keep the old decoder."')
  await clock.advance(1)
  expect(escalationStep(current, claim.id, feed, claim.epoch, clock.now(), "workers")).toEqual(step)
  const recovered = decodeDoubleClaimBook(JSON.parse(JSON.stringify(current)))
  expect(escalationStep(recovered, claim.id, feed, claim.epoch, clock.now(), "workers")).toEqual(step)
  expect(escalationStep(finishDoubleEscalation(current, claim.id, "sent", isoAt(clock, 2 * MINUTE + ESCALATION_WAIT_MS)), claim.id, feed, claim.epoch, clock.now(), "workers")).toEqual({ kind: "hold" })
})

test("a person's newer input or Back suppresses the default", async () => {
  const clock = clockOf()
  const claim = claimOf(clock)
  const current = bookOf(clock, claim)
  await clock.advance(2 * MINUTE + ESCALATION_WAIT_MS)
  const deadline = clock.now()
  expect(escalationStep(current, claim.id, feedOf(clock, claim, 4), claim.epoch, deadline, "workers")).toEqual({ kind: "suppress" })
  expect(escalationStep(current, claim.id, { ...feedOf(clock, claim, 3), workers: [{ ...feedOf(clock, claim, 3).workers[0]!, signalAt: isoAt(clock, 2 * MINUTE + 30 * SECOND) }] }, claim.epoch, deadline, "workers")).toEqual({ kind: "suppress" })
  expect(escalationStep(current, claim.id, feedOf(clock, claim, 3), undefined, deadline, "workers")).toEqual({ kind: "suppress" })
  expect(escalationStep(current, claim.id, { ...feedOf(clock, claim, 3), status: "stale" }, claim.epoch, deadline, "workers")).toEqual({ kind: "hold" })
})

test("a double cannot raise the fallback baseline after Brian answered", () => {
  const clock = clockOf()
  const claim = claimOf(clock)
  const current = { ...EMPTY_DOUBLE_CLAIMS, claims: [claim] }
  const decision = decisionOf(claim)
  const recordedAt = isoAt(clock, 2 * MINUTE)
  const changed = settleClaim(current, { ...decision, inputRevision: 4 }, "double-one", recordedAt)
  expect(changed.escalations).toEqual([])
  const missing = settleClaim({ ...EMPTY_DOUBLE_CLAIMS, claims: [{ ...claim, inputRevision: undefined }] }, decision, "double-one", recordedAt)
  expect(missing.escalations).toEqual([])
  const product = settleClaim(current, { ...decision, reach: "product" }, "double-one", recordedAt)
  expect(product.escalations).toEqual([])
})

test("Catch up keeps the held history and calls the default answered once a Workers reply for the claim ran", async () => {
  const clock = clockOf()
  const claim = claimOf(clock)
  const sent = finishDoubleEscalation(bookOf(clock, claim), claim.id, "sent", isoAt(clock, 3 * MINUTE))
  const input = { workerId: claim.sessionId, claimId: claim.id, text: decisionOf(claim).proposedDefault, expectedInputRevision: claim.inputRevision }
  await clock.advance(3 * MINUTE + 10 * SECOND)
  const call: GrantCallSummary = { id: "call-one", grantId: "grant-one", epoch: claim.epoch, sessionId: "double-one", operation: "actions.workers.replyToWorker", resource: claim.sessionId,
    at: isoAt(clock, 3 * MINUTE + 10 * SECOND), outcome: "succeeded", inputHash: createHash("sha256").update(canonicalJson(input)).digest("hex") }
  const view = (calls: GrantCallSummary[]) => catchUpOf(sent, calls, feedOf(clock, claim, 3), planningClock(), clock.now(), claim.epoch)
  expect(view([]).waiting[0]).toMatchObject({ state: "held", escalation: "sent" })
  expect(view([{ ...call, outcome: "refused" }]).answered).toEqual([])
  expect(view([call]).answered[0]).toMatchObject({ state: "answered", initialOutcome: "held", escalation: "answered", answer: decisionOf(claim).proposedDefault })
  const crashed = bookOf(clock, claim)
  expect(catchUpOf(crashed, [call], feedOf(clock, claim, 3), planningClock(), clock.now(), claim.epoch).answered[0]?.escalation).toBe("answered")
  await clock.advance(20 * SECOND)
  const closed = finishDoubleEscalation(crashed, claim.id, "suppressed", isoAt(clock, 3 * MINUTE + 30 * SECOND))
  expect(catchUpOf(closed, [call], feedOf(clock, claim, 3), planningClock(), clock.now(), claim.epoch).answered[0]?.escalation).toBe("answered")
  const review = { claimId: claim.id, doubleId: "double-one", operation: call.operation, resource: call.resource, grantEpoch: call.epoch, inputHash: call.inputHash,
    said: decisionOf(claim).proposedDefault, question: "Which decoder?", verdict: "allow" as const, reason: "The Goal decides the old decoder.", checkerId: "checker-one", at: isoAt(clock, 3 * MINUTE + 5 * SECOND) }
  expect(catchUpOf({ ...sent, reviews: [review] }, [call], feedOf(clock, claim, 3), planningClock(), clock.now(), claim.epoch).answered[0])
    .toMatchObject({ reason: expect.stringContaining("Checked: The Goal decides the old decoder."), checkerId: "checker-one" })
})
