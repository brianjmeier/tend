import { expect, test } from "bun:test"

import { decodeDoubleClaimBook, doubleSignalId, markDoubleEpochClosed, settleClaim, type DoubleClaimBook, type DoubleSignal } from "./claims"
import { markDoubleRetired, retiringDoublesOf } from "./retire"
import { markUndoRevoked, openUndoGrant, recordUndo, UNDO_GRANT_MS, undoGrantsToRevoke, undoPlanOf } from "./undo-grant"

const signal = { epoch: "afk-one", slot: "slot-one", sessionId: "worker-one", workerTitle: "Worker one", lifecycle: "resting" as const, signalAt: "2026-09-21T12:01:00Z", mailBody: "Claim one", doubleId: "double-one" }
const claim: DoubleSignal = { ...signal, id: doubleSignalId(signal) }
const answered = settleClaim({ claims: [claim], doubleSessions: [{ workerId: "worker-one", epoch: "afk-one", doubleId: "double-one" }], retiredSlots: [], decisions: [], closedEpochs: [], reviewed: [], escalations: [] },
  { claimId: claim.id, workerId: "worker-one", outcome: "answered", question: "Keep the decoder?", options: ["keep", "replace"], answer: "Keep it.", reason: "The Goal keeps behaviour.", undo: "Reply replace.", reach: "local",
    performedOperation: "actions.workers.answer", performedInputJson: "{}" }, "double-one", "2026-09-21T12:03:00Z")
const doors = { dayId: "day", workersId: "workers" }
const now = Date.parse("2026-09-21T14:00:00Z")
const closed = (book: DoubleClaimBook): DoubleClaimBook => markDoubleEpochClosed(book, "worker-one", "afk-one")

test("while its window's grant stands, Talk to the double only opens it", () => {
  expect(undoPlanOf(answered, claim.id, now, doors)).toEqual({ kind: "open", doubleId: "double-one" })
})

test("after Back it is re-granted for that one claim: its Worker, the doors it used, a fresh epoch, a bounded time, and a brief to undo only its own decision", () => {
  const plan = undoPlanOf(closed(answered), claim.id, now, doors)
  if (plan.kind !== "mint") throw new Error("expected a mint")
  expect(plan.grant).toMatchObject({ claimId: claim.id, doubleId: "double-one", resources: ["worker-one"], state: "active",
    operations: ["actions.workers.readWorkerTranscript", "actions.day.recordDoubleUndo", "actions.workers.answer", "actions.workers.replyToWorker"],
    until: new Date(now + UNDO_GRANT_MS).toISOString() })
  expect(plan.grant.epoch).not.toBe("afk-one")
  expect(plan.brief).toContain("undo or correct your own earlier decision on this one claim")
  expect(plan.brief).toContain("Do not tell the Worker who answered before")
  expect(plan.brief).toStartWith("The person reviewing your earlier decision is in this chat")
  expect(plan.brief).not.toMatch(/Brian|\bback\b|\baway\b|\bAFK\b/i)
  const opened = openUndoGrant(closed(answered), plan.grant)
  expect(decodeDoubleClaimBook(JSON.parse(JSON.stringify(opened)))).toEqual(opened)
  expect(undoPlanOf(opened, claim.id, now + 60_000, doors).kind).toBe("open")
  const later = undoPlanOf(opened, claim.id, now + UNDO_GRANT_MS + 1, doors)
  expect(later.kind === "mint" && later.grant.epoch !== plan.grant.epoch).toBe(true)
})

test("a double that filed no account is re-granted for the claim it was handed, and briefed only that it answered", () => {
  const unrecorded = closed({ ...answered, decisions: [] })
  const plan = undoPlanOf(unrecorded, claim.id, now, doors)
  if (plan.kind !== "mint") throw new Error("expected a mint")
  expect(plan.doubleId).toBe("double-one")
  expect(plan.brief).toContain("you answered the Worker's question.")
})

test("the double's undo is recorded once under its standing re-grant, which then ends; an unused one ends at its time", () => {
  const plan = undoPlanOf(closed(answered), claim.id, now, doors)
  if (plan.kind !== "mint") throw new Error("expected a mint")
  const opened = openUndoGrant(closed(answered), plan.grant)
  expect(undoGrantsToRevoke(opened, now + 60_000)).toEqual([])
  expect(undoGrantsToRevoke(opened, now + UNDO_GRANT_MS)).toHaveLength(1)
  expect(() => recordUndo(opened, { claimId: claim.id, workerId: "worker-one", what: "Replied replace.", reason: "Brian prefers it." }, "double-two", now)).toThrow("only for the claim it was re-granted")
  const undone = recordUndo(opened, { claimId: claim.id, workerId: "worker-one", what: "Replied replace.", reason: "Brian prefers it." }, "double-one", now + 60_000)
  expect(undoGrantsToRevoke(undone, now + 60_000)).toHaveLength(1)
  const revoked = markUndoRevoked(undone, "double-one", plan.grant.epoch)
  expect(undoGrantsToRevoke(revoked, now + 60_000)).toEqual([])
  expect(() => recordUndo(revoked, { claimId: claim.id, workerId: "worker-one", what: "Again.", reason: "" }, "double-one", now + 60_000)).toThrow()
})

test("a double retires once its worker retired, its windows closed and every answer that reached the worker was reviewed — and a retired one is never re-granted", () => {
  const stale = { status: "stale" as const, at: now, workers: [] }
  const retiredFeed = { status: "fresh" as const, at: now, workers: [{ slot: "slot-one", sessionId: "worker-one", title: "Worker one", work: "done" as const, ownNeeds: false, word: "retired", hand: "", at: null, lifecycle: "retired" as const, children: [] }] }
  const reached = new Set([claim.id])
  expect(retiringDoublesOf(closed(answered), stale, reached)).toEqual([])
  expect(retiringDoublesOf(answered, retiredFeed, reached)).toEqual([])
  expect(retiringDoublesOf(closed(answered), retiredFeed, reached)).toEqual([])
  expect(retiringDoublesOf(closed(answered), retiredFeed, new Set())).toEqual([{ doubleId: "double-one", workerId: "worker-one" }])
  const reviewed = { ...closed(answered), reviewed: [claim.id] }
  expect(retiringDoublesOf(reviewed, retiredFeed, reached)).toEqual([{ doubleId: "double-one", workerId: "worker-one" }])
  expect(retiringDoublesOf({ ...reviewed, retiredSlots: ["slot-one"] }, stale, reached)).toEqual([{ doubleId: "double-one", workerId: "worker-one" }])
  const retired = markDoubleRetired(reviewed, { doubleId: "double-one", workerId: "worker-one", at: "2026-09-21T14:00:00.000Z" })
  expect(retiringDoublesOf(retired, retiredFeed, reached)).toEqual([])
  expect(decodeDoubleClaimBook(JSON.parse(JSON.stringify(retired)))).toEqual(retired)
  expect(() => undoPlanOf(retired, claim.id, now, doors)).toThrow("That double is archived.")
})
