import { expect, test } from "bun:test"

import type { DoubleClaimBook, DoubleSignal } from "./claims"
import { doubleSignalId, markDoubleEpochClosed, settleClaim } from "./claims"
import { closeDoubleEpochs } from "./close"
import { DOUBLE_REF_KIND } from "./dispatch"

const signal = { epoch: "afk-one", slot: "slot-one", sessionId: "worker-one", workerTitle: "Worker one", lifecycle: "resting" as const, signalAt: "2026-09-21T12:01:00Z", mailBody: "Claim one" }
const claim: DoubleSignal = { ...signal, id: doubleSignalId(signal) }
const book: DoubleClaimBook = { claims: [claim], retiredSlots: [], decisions: [], closedEpochs: [], reviewed: [], checks: [], escalations: [] }

test("Back waits for a delivered claim's handover, then closes its authority", async () => {
  let sent = true
  const revoked: string[] = []
  const closed: string[] = []
  const ports = {
    sessions: [{ id: "double-one", displayName: "Double", alive: true, refs: [{ kind: DOUBLE_REF_KIND, id: claim.sessionId }] }],
    isOpen: async () => false,
    wasSent: async () => sent,
    revoke: async (_id: string, epoch: string) => { revoked.push(epoch) },
    markClosed: async (_worker: string, epoch: string) => { closed.push(epoch) },
  }
  await closeDoubleEpochs(ports, book)
  expect(revoked).toEqual([])
  expect(closed).toEqual([])
  const decided = settleClaim(book, { claimId: claim.id, workerId: claim.sessionId, outcome: "nothing needed", question: "", options: [], answer: "", reason: "Nothing asked.", undo: "", reach: "local" }, "double-one", "2026-09-21T12:05:00Z")
  await closeDoubleEpochs(ports, decided)
  expect(revoked).toEqual(["afk-one"])
  expect(closed).toEqual(["afk-one"])
  sent = false
  await closeDoubleEpochs(ports, markDoubleEpochClosed(decided, claim.sessionId, claim.epoch))
  expect(revoked).toEqual(["afk-one"])
})

test("Back closes an unsent claim without waking a double", async () => {
  const revoked: string[] = []
  await closeDoubleEpochs({
    sessions: [], isOpen: async () => false,
    wasSent: async () => { throw new Error("No double exists") },
    revoke: async (_id, epoch) => { revoked.push(epoch) },
    markClosed: async (_worker, epoch) => { revoked.push(`closed:${epoch}`) },
  }, book)
  expect(revoked).toEqual(["closed:afk-one"])
})

test("a filed decision identifies the exact double to revoke even if the session snapshot omits it", async () => {
  const decided = settleClaim(book, { claimId: claim.id, workerId: claim.sessionId, outcome: "held", question: "Which decoder?", options: [],
    answer: "", reason: "Ask Brian.", undo: "", reach: "product" }, "double-one", "2026-09-21T12:05:00Z")
  const calls: string[] = []
  await closeDoubleEpochs({ sessions: [], isOpen: async () => false, wasSent: async () => false,
    revoke: async (id, epoch) => { calls.push(`revoke:${id}:${epoch}`) },
    markClosed: async (worker, epoch) => { calls.push(`close:${worker}:${epoch}`) },
  }, decided)
  expect(calls).toEqual(["revoke:double-one:afk-one", "close:worker-one:afk-one"])
})
