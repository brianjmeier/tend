import { expect, test } from "bun:test"
import { createHash } from "node:crypto"

import { canonicalJson, type GrantCallSummary } from "tend"

import type { DayWorkerFeed } from "../lib/day-worker-feed"
import { claimSignals, decodeDoubleClaimBook, doubleSignalId, EMPTY_DOUBLE_CLAIMS, finishDoubleEscalation, settleClaim, type DoubleSignal } from "./claims"
import { catchUpOf } from "./catch-up"
import { escalationStep, ESCALATION_WAIT_MS } from "./escalation"
import { planningClockOf } from "../time"

const recordedAt = "2026-09-21T12:02:00Z"
const signal = { epoch: "afk-one", slot: "slot-one", sessionId: "worker-one", workerTitle: "Worker", lifecycle: "resting" as const, signalAt: "2026-09-21T12:01:00Z", inputRevision: 3, mailBody: "Read claim." }
const claim: DoubleSignal = { ...signal, id: doubleSignalId(signal) }
const feed = (revision: number): DayWorkerFeed => ({ status: "fresh", at: Date.parse(recordedAt), workers: [{
  slot: "slot-one", sessionId: "worker-one", title: "Worker", work: "needs", ownNeeds: true, word: "waiting", hand: "", at: null,
  lifecycle: "resting", signalAt: claim.signalAt, inputRevision: revision, children: [],
}] })
const decision = { claimId: claim.id, workerId: claim.sessionId, outcome: "held" as const, question: "Which decoder?", options: ["old", "new"], answer: "", reason: "Ask first.", undo: "", reach: "local" as const, proposedDefault: "Keep the old decoder.", inputRevision: 3 }
const book = () => settleClaim({ ...EMPTY_DOUBLE_CLAIMS, claims: [claim] }, decision, "double-one", recordedAt)

test("Day saves Workers' input revision with the original claim", () => {
  const claimed = claimSignals(EMPTY_DOUBLE_CLAIMS, feed(3), { epoch: claim.epoch, from: Date.parse(claim.signalAt) - 1 })
  expect(claimed.added[0]?.inputRevision).toBe(3)
  expect(decodeDoubleClaimBook(JSON.parse(JSON.stringify(claimed.book))).claims[0]?.inputRevision).toBe(3)
})

test("one-minute fallback uses the publisher-owned baseline and stable exact instruction", () => {
  const current = book()
  const deadline = Date.parse(recordedAt) + ESCALATION_WAIT_MS
  expect(escalationStep(current, claim.id, feed(3), claim.epoch, deadline - 1, "workers")).toEqual({ kind: "wait", until: deadline })
  const step = escalationStep(current, claim.id, feed(3), claim.epoch, deadline, "workers")
  expect(step).toMatchObject({ kind: "send", requestId: `double-default-${claim.id}` })
  if (step.kind !== "send") throw new Error("Expected the default instruction.")
  expect(step.body).toContain('"expectedInputRevision":3')
  expect(step.body).toContain('"text":"Keep the old decoder."')
  expect(escalationStep(current, claim.id, feed(3), claim.epoch, deadline + 1, "workers")).toEqual(step)
  const recovered = decodeDoubleClaimBook(JSON.parse(JSON.stringify(current)))
  expect(escalationStep(recovered, claim.id, feed(3), claim.epoch, deadline, "workers")).toEqual(step)
  expect(escalationStep(finishDoubleEscalation(current, claim.id, "sent", recordedAt), claim.id, feed(3), claim.epoch, deadline, "workers")).toEqual({ kind: "hold" })
})

test("a person's newer input or Back suppresses the default", () => {
  const current = book()
  const deadline = Date.parse(recordedAt) + ESCALATION_WAIT_MS
  expect(escalationStep(current, claim.id, feed(4), claim.epoch, deadline, "workers")).toEqual({ kind: "suppress" })
  expect(escalationStep(current, claim.id, { ...feed(3), workers: [{ ...feed(3).workers[0]!, signalAt: "2026-09-21T12:02:30Z" }] }, claim.epoch, deadline, "workers")).toEqual({ kind: "suppress" })
  expect(escalationStep(current, claim.id, feed(3), undefined, deadline, "workers")).toEqual({ kind: "suppress" })
  expect(escalationStep(current, claim.id, { ...feed(3), status: "stale" }, claim.epoch, deadline, "workers")).toEqual({ kind: "hold" })
})

test("a double cannot raise the fallback baseline after Brian answered", () => {
  const changed = settleClaim({ ...EMPTY_DOUBLE_CLAIMS, claims: [claim] }, { ...decision, inputRevision: 4 }, "double-one", recordedAt)
  expect(changed.escalations).toEqual([])
  const missing = settleClaim({ ...EMPTY_DOUBLE_CLAIMS, claims: [{ ...claim, inputRevision: undefined }] }, decision, "double-one", recordedAt)
  expect(missing.escalations).toEqual([])
  const product = settleClaim({ ...EMPTY_DOUBLE_CLAIMS, claims: [claim] }, { ...decision, reach: "product" }, "double-one", recordedAt)
  expect(product.escalations).toEqual([])
})

test("Catch up keeps the held history and calls the default answered once a Workers reply for the claim ran", () => {
  const sent = finishDoubleEscalation(book(), claim.id, "sent", "2026-09-21T12:03:00Z")
  const input = { workerId: claim.sessionId, claimId: claim.id, text: decision.proposedDefault, expectedInputRevision: claim.inputRevision }
  const call: GrantCallSummary = { id: "call-one", grantId: "grant-one", epoch: claim.epoch, sessionId: "double-one", operation: "actions.workers.replyToWorker", resource: claim.sessionId, at: "2026-09-21T12:03:10Z", outcome: "succeeded", inputHash: createHash("sha256").update(canonicalJson(input)).digest("hex") }
  const view = (calls: GrantCallSummary[]) => catchUpOf(sent, calls, feed(3), planningClockOf({ zone: "Europe/Madrid" }), Date.parse(call.at), claim.epoch)
  expect(view([]).waiting[0]).toMatchObject({ state: "held", escalation: "sent" })
  expect(view([{ ...call, outcome: "refused" }]).answered).toEqual([])
  expect(view([call]).answered[0]).toMatchObject({ state: "answered", initialOutcome: "held", escalation: "answered", answer: decision.proposedDefault })
  const crashed = book()
  expect(catchUpOf(crashed, [call], feed(3), planningClockOf({ zone: "Europe/Madrid" }), Date.parse(call.at), claim.epoch).answered[0]?.escalation).toBe("answered")
  const closed = finishDoubleEscalation(crashed, claim.id, "suppressed", "2026-09-21T12:03:30Z")
  expect(catchUpOf(closed, [call], feed(3), planningClockOf({ zone: "Europe/Madrid" }), Date.parse(call.at), claim.epoch).answered[0]?.escalation).toBe("answered")
  const review = { claimId: claim.id, doubleId: "double-one", operation: call.operation, resource: call.resource, grantEpoch: call.epoch, inputHash: call.inputHash,
    said: decision.proposedDefault, question: "Which decoder?", verdict: "allow" as const, reason: "The Goal decides the old decoder.", checkerId: "checker-one", at: "2026-09-21T12:03:05Z" }
  expect(catchUpOf({ ...sent, reviews: [review] }, [call], feed(3), planningClockOf({ zone: "Europe/Madrid" }), Date.parse(call.at), claim.epoch).answered[0])
    .toMatchObject({ reason: expect.stringContaining("Checked: The Goal decides the old decoder."), checkerId: "checker-one" })
})
