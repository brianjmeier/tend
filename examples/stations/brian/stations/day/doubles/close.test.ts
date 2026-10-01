import { expect, test } from "bun:test"

import type { DoubleClaimBook, DoubleSignal } from "./claims"
import { assignDouble, decodeDoubleClaimBook, doubleSignalId, grantEpochOf, markDoubleEpochClosed, settleClaim } from "./claims"
import { closeDoubleEpochs, HANDOVER_GRACE_MS } from "./close"
import { DOUBLE_REF_KIND } from "./dispatch"

const signal = { epoch: "afk-one", slot: "slot-one", sessionId: "worker-one", workerTitle: "Worker one", lifecycle: "resting" as const, signalAt: "2026-09-21T12:01:00Z", mailBody: "Claim one" }
const claim: DoubleSignal = { ...signal, id: doubleSignalId(signal) }
const BACK = Date.parse("2026-09-21T12:30:00Z")
const book: DoubleClaimBook = { claims: [claim], doubleSessions: [], retiredSlots: [], decisions: [], closedEpochs: [], reviewed: [], escalations: [] }

test("Back waits for a delivered claim's handover, then closes its authority", async () => {
  let sent = true
  const revoked: string[] = []
  const closed: string[] = []
  const ports = {
    sessions: [{ id: "double-one", displayName: "Double", alive: true, refs: [{ kind: DOUBLE_REF_KIND, id: claim.sessionId }] }],
    isOpen: async () => false, closedAt: async () => BACK, now: () => BACK,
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
    sessions: [], isOpen: async () => false, closedAt: async () => BACK, now: () => BACK,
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
  await closeDoubleEpochs({ sessions: [], isOpen: async () => false, closedAt: async () => BACK, now: () => BACK, wasSent: async () => false,
    revoke: async (id, epoch) => { calls.push(`revoke:${id}:${epoch}`) },
    markClosed: async (worker, epoch) => { calls.push(`close:${worker}:${epoch}`) },
  }, decided)
  expect(calls).toEqual(["revoke:double-one:afk-one", "close:worker-one:afk-one"])
})

test("Back revokes an archived known double even when delivered mail has no handover", async () => {
  const assigned = assignDouble(book, claim.sessionId, claim.epoch, "double-one")
  const calls: string[] = []
  const ports = {
    sessions: [] as { id: string; displayName: string; alive: boolean; refs: { kind: string; id: string }[] }[],
    isOpen: async () => false, closedAt: async () => BACK, now: () => BACK,
    wasSent: async () => true,
    revoke: async (id: string, epoch: string) => { calls.push(`revoke:${id}:${epoch}`) },
    markClosed: async (worker: string, epoch: string) => { calls.push(`close:${worker}:${epoch}`) },
  }
  await closeDoubleEpochs(ports, assigned)
  expect(calls).toEqual(["revoke:double-one:afk-one", "close:worker-one:afk-one"])
  ports.sessions.push({ id: "double-one", displayName: "Double", alive: true, refs: [{ kind: DOUBLE_REF_KIND, id: claim.sessionId }] })
  await closeDoubleEpochs(ports, markDoubleEpochClosed(assigned, claim.sessionId, claim.epoch))
  expect(calls).toEqual(["revoke:double-one:afk-one", "close:worker-one:afk-one"])
})

test("a per-claim legacy double ID is enough to revoke an archived double", async () => {
  const legacy: DoubleClaimBook = { ...book, doubleSessions: undefined, claims: [{ ...claim, doubleId: "double-one" }] }
  const calls: string[] = []
  await closeDoubleEpochs({ sessions: [], isOpen: async () => false, closedAt: async () => BACK, now: () => BACK, wasSent: async () => true,
    revoke: async (id, epoch) => { calls.push(`revoke:${id}:${epoch}`) },
    markClosed: async (worker, epoch) => { calls.push(`close:${worker}:${epoch}`) },
  }, legacy)
  expect(calls).toEqual(["revoke:double-one:afk-one", "close:worker-one:afk-one"])
})

test("a legacy claim with no surviving double identity stays open until restore reveals its session", async () => {
  const calls: string[] = []
  const ports = {
    sessions: [] as { id: string; displayName: string; alive: boolean; refs: { kind: string; id: string }[] }[],
    isOpen: async () => false, closedAt: async () => BACK, now: () => BACK,
    wasSent: async () => false,
    revoke: async (id: string, epoch: string) => { calls.push(`revoke:${id}:${epoch}`) },
    markClosed: async (worker: string, epoch: string) => { calls.push(`close:${worker}:${epoch}`) },
  }
  const legacy = decodeDoubleClaimBook({ ...book, doubleSessions: undefined })
  await expect(closeDoubleEpochs(ports, legacy)).rejects.toThrow("restore it")
  expect(calls).toEqual([])
  ports.sessions.push({ id: "double-one", displayName: "Double", alive: true, refs: [{ kind: DOUBLE_REF_KIND, id: claim.sessionId }] })
  await closeDoubleEpochs(ports, legacy)
  expect(calls).toEqual(["revoke:double-one:afk-one", "close:worker-one:afk-one"])
})

test("Back revokes the window's grant and each ticket claim's own", async () => {
  const ticketSignal = { ...signal, lifecycle: "ticket-suggested" as const, signalAt: "2026-09-21T12:02:00Z", ticket: { kind: "north" as const, proposalId: "p-1", title: "A ticket" } }
  const ticketClaim: DoubleSignal = { ...ticketSignal, id: doubleSignalId(ticketSignal) }
  const both: DoubleClaimBook = { ...book, claims: [claim, ticketClaim], doubleSessions: [{ workerId: claim.sessionId, epoch: claim.epoch, doubleId: "double-one" }] }
  const revoked: string[] = []
  await closeDoubleEpochs({ sessions: [], isOpen: async () => false, closedAt: async () => BACK, now: () => BACK, wasSent: async () => false,
    revoke: async (_id, epoch) => { revoked.push(epoch) }, markClosed: async () => {} }, both)
  expect(revoked).toEqual(["afk-one", grantEpochOf(ticketClaim)])
})

test("a double still holding an undecided claim at Back keeps its grant until Back + 10 minutes, then Day revokes it", async () => {
  const revoked: string[] = []
  const closed: string[] = []
  const clock = { at: BACK + HANDOVER_GRACE_MS - 1 }
  const ports = {
    sessions: [{ id: "double-one", displayName: "Double", alive: true, refs: [{ kind: DOUBLE_REF_KIND, id: claim.sessionId }] }],
    isOpen: async () => false, closedAt: async () => BACK, now: () => clock.at,
    wasSent: async () => true,
    revoke: async (_id: string, epoch: string) => { revoked.push(epoch) },
    markClosed: async (_worker: string, epoch: string) => { closed.push(epoch) },
  }
  await closeDoubleEpochs(ports, book)
  expect(revoked).toEqual([])
  clock.at = BACK + HANDOVER_GRACE_MS
  await closeDoubleEpochs(ports, book)
  expect(revoked).toEqual(["afk-one"])
  expect(closed).toEqual(["afk-one"])
})
