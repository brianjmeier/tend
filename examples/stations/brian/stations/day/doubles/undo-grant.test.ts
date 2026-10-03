import { expect, test } from "bun:test"

import { HOUR, MINUTE, testClock } from "tend/testing"

import { decodeDoubleClaimBook, doubleSignalId, markDoubleEpochClosed, settleClaim, type DoubleClaimBook, type DoubleSignal } from "./claims"
import { markDoubleRetired, retiringDoublesOf } from "./retire"
import { markUndoRevoked, openUndoGrant, recordUndo, UNDO_GRANT_MS, undoGrantsToRevoke, undoPlanOf } from "./undo-grant"

const startsAt = Date.parse("2026-09-21T12:00:00Z")
const clockOf = () => testClock({ startsAt })
const isoAt = (clock: ReturnType<typeof clockOf>, offset: number): string => new Date(clock.at(offset)).toISOString()
const fixture = async () => {
  const clock = clockOf()
  const signal = { epoch: "afk-one", slot: "slot-one", sessionId: "worker-one", workerTitle: "Worker one", lifecycle: "resting" as const,
    signalAt: isoAt(clock, MINUTE), mailBody: "Claim one", doubleId: "double-one" }
  const claim: DoubleSignal = { ...signal, id: doubleSignalId(signal) }
  const answered = settleClaim({ claims: [claim], doubleSessions: [{ workerId: "worker-one", epoch: "afk-one", doubleId: "double-one" }], retiredSlots: [], decisions: [], closedEpochs: [], reviewed: [], escalations: [] },
    { claimId: claim.id, workerId: "worker-one", outcome: "answered", question: "Keep the decoder?", options: ["keep", "replace"], answer: "Keep it.", reason: "The Goal keeps behaviour.", undo: "Reply replace.", reach: "local",
      performedOperation: "actions.workers.answer", performedInputJson: "{}" }, "double-one", isoAt(clock, 3 * MINUTE))
  await clock.advance(2 * HOUR)
  return { clock, claim, answered, doors: { dayId: "day", workersId: "workers" } }
}
const closed = (book: DoubleClaimBook): DoubleClaimBook => markDoubleEpochClosed(book, "worker-one", "afk-one")

test("while its window's grant stands, Talk to the double only opens it", async () => {
  const { clock, claim, answered, doors } = await fixture()
  expect(undoPlanOf(answered, claim.id, clock.now(), doors)).toEqual({ kind: "open", doubleId: "double-one" })
})

test("after Back it is re-granted for that one claim: its Worker, the doors it used, a fresh epoch, a bounded time, and a brief to undo only its own decision", async () => {
  const { clock, claim, answered, doors } = await fixture()
  const plan = undoPlanOf(closed(answered), claim.id, clock.now(), doors)
  if (plan.kind !== "mint") throw new Error("expected a mint")
  expect(plan.grant).toMatchObject({ claimId: claim.id, doubleId: "double-one", resources: ["worker-one"], state: "active",
    operations: ["actions.workers.readWorkerTranscript", "actions.day.recordDoubleUndo", "actions.workers.answer", "actions.workers.replyToWorker"],
    until: isoAt(clock, 2 * HOUR + UNDO_GRANT_MS) })
  expect(plan.grant.epoch).not.toBe("afk-one")
  expect(plan.brief).toContain("undo or correct your own earlier decision on this one claim")
  expect(plan.brief).toContain("Do not tell the Worker who answered before")
  expect(plan.brief).toStartWith("The person reviewing your earlier decision is in this chat")
  expect(plan.brief).not.toMatch(/Brian|\bback\b|\baway\b|\bAFK\b/i)
  const opened = openUndoGrant(closed(answered), plan.grant)
  expect(decodeDoubleClaimBook(JSON.parse(JSON.stringify(opened)))).toEqual(opened)
  await clock.advance(MINUTE)
  expect(undoPlanOf(opened, claim.id, clock.now(), doors).kind).toBe("open")
  await clock.advance(UNDO_GRANT_MS - MINUTE + 1)
  const later = undoPlanOf(opened, claim.id, clock.now(), doors)
  expect(later.kind === "mint" && later.grant.epoch !== plan.grant.epoch).toBe(true)
})

test("a double that filed no account is re-granted for the claim it was handed, and briefed only that it answered", async () => {
  const { clock, claim, answered, doors } = await fixture()
  const unrecorded = closed({ ...answered, decisions: [] })
  const plan = undoPlanOf(unrecorded, claim.id, clock.now(), doors)
  if (plan.kind !== "mint") throw new Error("expected a mint")
  expect(plan.doubleId).toBe("double-one")
  expect(plan.brief).toContain("you answered the Worker's question.")
})

test("the double's undo is recorded once under its standing re-grant, which then ends; an unused one ends at its time", async () => {
  const { clock, claim, answered, doors } = await fixture()
  const plan = undoPlanOf(closed(answered), claim.id, clock.now(), doors)
  if (plan.kind !== "mint") throw new Error("expected a mint")
  const opened = openUndoGrant(closed(answered), plan.grant)
  await clock.advance(MINUTE)
  expect(undoGrantsToRevoke(opened, clock.now())).toEqual([])
  expect(undoGrantsToRevoke(opened, clock.at(2 * HOUR + UNDO_GRANT_MS))).toHaveLength(1)
  expect(() => recordUndo(opened, { claimId: claim.id, workerId: "worker-one", what: "Replied replace.", reason: "Brian prefers it." }, "double-two", clock.now())).toThrow("only for the claim it was re-granted")
  const undone = recordUndo(opened, { claimId: claim.id, workerId: "worker-one", what: "Replied replace.", reason: "Brian prefers it." }, "double-one", clock.now())
  expect(undoGrantsToRevoke(undone, clock.now())).toHaveLength(1)
  const revoked = markUndoRevoked(undone, "double-one", plan.grant.epoch)
  expect(undoGrantsToRevoke(revoked, clock.now())).toEqual([])
  expect(() => recordUndo(revoked, { claimId: claim.id, workerId: "worker-one", what: "Again.", reason: "" }, "double-one", clock.now())).toThrow()
})

test("a double retires once its worker retired, its windows closed and every answer that reached the worker was reviewed — and a retired one is never re-granted", async () => {
  const { clock, claim, answered, doors } = await fixture()
  const stale = { status: "stale" as const, at: clock.now(), workers: [] }
  const retiredFeed = { status: "fresh" as const, at: clock.now(), workers: [{ slot: "slot-one", sessionId: "worker-one", title: "Worker one", work: "done" as const, ownNeeds: false, word: "retired", hand: "", at: null, lifecycle: "retired" as const, children: [] }] }
  const reached = new Set([claim.id])
  expect(retiringDoublesOf(closed(answered), stale, reached)).toEqual([])
  expect(retiringDoublesOf(answered, retiredFeed, reached)).toEqual([])
  expect(retiringDoublesOf(closed(answered), retiredFeed, reached)).toEqual([])
  expect(retiringDoublesOf(closed(answered), retiredFeed, new Set())).toEqual([{ doubleId: "double-one", workerId: "worker-one" }])
  const reviewed = { ...closed(answered), reviewed: [claim.id] }
  expect(retiringDoublesOf(reviewed, retiredFeed, reached)).toEqual([{ doubleId: "double-one", workerId: "worker-one" }])
  expect(retiringDoublesOf({ ...reviewed, retiredSlots: ["slot-one"] }, stale, reached)).toEqual([{ doubleId: "double-one", workerId: "worker-one" }])
  const retired = markDoubleRetired(reviewed, { doubleId: "double-one", workerId: "worker-one", at: isoAt(clock, 2 * HOUR) })
  expect(retiringDoublesOf(retired, retiredFeed, reached)).toEqual([])
  expect(decodeDoubleClaimBook(JSON.parse(JSON.stringify(retired)))).toEqual(retired)
  expect(() => undoPlanOf(retired, claim.id, clock.now(), doors)).toThrow("That double is archived.")
})
