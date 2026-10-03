import { expect, test } from "bun:test"

import type { SessionSummary } from "tend"
import { HOUR, MINUTE, testClock } from "tend/testing"

import type { DoubleClaimBook, DoubleSignal } from "./claims"
import { doubleSignalId, grantEpochOf, markDoubleEpochClosed, settleClaim } from "./claims"
import { dispatchDoubleClaims, DOUBLE_REF_KIND } from "./dispatch"

const startsAt = Date.parse("2026-09-21T12:00:00Z")
const clockOf = () => testClock({ startsAt })
const isoAt = (clock: ReturnType<typeof clockOf>, offset: number): string => new Date(clock.at(offset)).toISOString()
const fixture = () => {
  const clock = clockOf()
  const firstSignal = { epoch: "afk-one", slot: "slot-one", sessionId: "worker-one", workerTitle: "Worker one", lifecycle: "resting" as const,
    signalAt: isoAt(clock, MINUTE), mailBody: "Review the first rest." }
  const claim: DoubleSignal = { ...firstSignal, id: doubleSignalId(firstSignal) }
  return { clock, claim }
}
const book = (claims: DoubleSignal[]): DoubleClaimBook => ({ claims, retiredSlots: [], decisions: [], closedEpochs: [], reviewed: [], escalations: [] })

test("a committed double is adopted after restart and each claim mail keeps identical retry bytes", async () => {
  const { claim } = fixture()
  const sessions: SessionSummary[] = []
  const sent: { id: string; body: string; requestId: string; tags: string[] }[] = []
  const grants: { sessionId: string; workerId: string; epoch: string; operations: string[] }[] = []
  let authorized = false
  let remembered = false
  let spawns = 0
  const ports = {
    dayId: "day", workersId: "workers", sessions,
    spawn: async (workerId: string) => { spawns += 1; return { id: `double-${workerId}` } },
    rememberDouble: async (_workerId: string, _epoch: string, doubleId: string) => { expect(doubleId).toBe("double-worker-one"); remembered = true },
    mint: async (input: (typeof grants)[number]) => { expect(remembered).toBe(true); grants.push(input); authorized = true; return { id: "grant-one" } },
    sendWhileOpen: async (_epoch: string, input: (typeof sent)[number]) => {
      if (!authorized) throw new Error("The double received work before authorization.")
      sent.push(input)
      return true
    },
    isOpen: async () => true,
  }
  await dispatchDoubleClaims(ports, book([claim]), claim.epoch)
  expect(spawns).toBe(1)
  expect(grants[0]).toMatchObject({ sessionId: "double-worker-one", workerId: "worker-one", epoch: "afk-one" })
  expect(grants[0]!.operations).toContain("actions.workers.answer")
  expect(sent).toHaveLength(2)
  expect(sent.map((input) => input.tags)).toEqual([[], ["double-claim"]])
  expect(sent[1]).toMatchObject({ body: claim.mailBody, requestId: claim.id })

  sessions.push({ id: "double-worker-one", displayName: "Double", alive: true, refs: [{ kind: DOUBLE_REF_KIND, id: "worker-one" }] })
  await dispatchDoubleClaims(ports, book([claim]), claim.epoch)
  expect(spawns).toBe(1)
  expect(sent.slice(2)).toEqual(sent.slice(0, 2))
})

test("a failed step after spawn is recovered from the next pass's session reference", async () => {
  const { claim } = fixture()
  let spawns = 0
  let failMint = true
  const sent: string[] = []
  const ports = {
    dayId: "day", workersId: "workers", sessions: [] as SessionSummary[],
    spawn: async () => { spawns += 1; return { id: "double-one" } },
    rememberDouble: async () => {},
    mint: async () => { if (failMint) throw new Error("grant store unavailable"); return { id: "grant-one" } },
    sendWhileOpen: async (_epoch: string, input: { requestId: string }) => { sent.push(input.requestId); return true },
    isOpen: async () => true,
  }
  await expect(dispatchDoubleClaims(ports, book([claim]), claim.epoch)).rejects.toThrow("grant store unavailable")
  expect(sent).toEqual([])
  ports.sessions.push({ id: "double-one", displayName: "Double", alive: true, refs: [{ kind: DOUBLE_REF_KIND, id: claim.sessionId }] })
  failMint = false
  await dispatchDoubleClaims(ports, book([claim]), claim.epoch)
  expect(spawns).toBe(1)
  expect(sent).toHaveLength(2)
})

test("Back after grant mint sends no claim to the double", async () => {
  const { claim } = fixture()
  const sent: string[] = []
  let open = true
  await dispatchDoubleClaims({
    dayId: "day", workersId: "workers", sessions: [],
    spawn: async () => ({ id: "double-one" }),
    rememberDouble: async () => {},
    mint: async () => { open = false; return { id: "grant-one" } },
    sendWhileOpen: async (_epoch, input) => { if (!open) return false; sent.push(input.body); return true },
    isOpen: async () => open,
  }, book([claim]), claim.epoch)
  expect(sent).toEqual([])
})

test("Back while a double starts never mints authority for it", async () => {
  const { claim } = fixture()
  let open = true
  let minted = false
  await dispatchDoubleClaims({
    dayId: "day", workersId: "workers", sessions: [],
    spawn: async () => { open = false; return { id: "double-one" } },
    rememberDouble: async () => {},
    mint: async () => { minted = true; return { id: "grant-one" } },
    sendWhileOpen: async () => { throw new Error("Back already won") },
    isOpen: async () => open,
  }, book([claim]), claim.epoch)
  expect(minted).toBe(false)
})

test("two claims for one Worker use one double in the same pass", async () => {
  const { clock, claim } = fixture()
  await clock.advance(2 * MINUTE)
  const secondSignal = { ...claim, lifecycle: "dialog-waiting" as const, signalAt: isoAt(clock, 2 * MINUTE) }
  const second: DoubleSignal = { ...secondSignal, id: doubleSignalId(secondSignal), mailBody: "Review the dialog wait." }
  let spawns = 0
  const sent: string[] = []
  await dispatchDoubleClaims({
    dayId: "day", workersId: "workers", sessions: [],
    spawn: async () => { spawns += 1; return { id: "double-one" } },
    rememberDouble: async () => {},
    mint: async () => ({ id: "grant-one" }),
    sendWhileOpen: async (_epoch, input) => { sent.push(input.requestId); return true },
    isOpen: async () => true,
  }, book([claim, second]), claim.epoch)
  expect(spawns).toBe(1)
  expect(new Set(sent.filter((id) => id.startsWith("double-claim-"))).size).toBe(2)
})

test("a new AFK epoch waits for the old claim to settle before reusing its double", async () => {
  const { clock, claim } = fixture()
  await clock.advance(5 * MINUTE)
  const recordedAt = isoAt(clock, 5 * MINUTE)
  await clock.advance(HOUR - 4 * MINUTE)
  const next = { ...claim, epoch: "afk-two", signalAt: isoAt(clock, HOUR + MINUTE) }
  const newer: DoubleSignal = { ...next, id: doubleSignalId(next) }
  const waiting = book([claim, newer])
  const sent: string[] = []
  const ports = {
    dayId: "day", workersId: "workers",
    sessions: [{ id: "double-one", displayName: "Double", alive: true, refs: [{ kind: DOUBLE_REF_KIND, id: claim.sessionId }] }],
    spawn: async () => { throw new Error("must reuse") },
    rememberDouble: async () => {},
    mint: async () => ({ id: "grant-two" }),
    sendWhileOpen: async (_epoch: string, input: { requestId: string }) => { sent.push(input.requestId); return true },
    isOpen: async () => true,
  }
  await dispatchDoubleClaims(ports, waiting, "afk-two")
  expect(sent).toEqual([])
  const decided = settleClaim(waiting, { claimId: claim.id, workerId: claim.sessionId, outcome: "nothing needed", question: "", options: [], answer: "", reason: "Nothing asked.", undo: "", reach: "local" }, "double-one", recordedAt)
  await dispatchDoubleClaims(ports, decided, "afk-two")
  expect(sent).toEqual([])
  await dispatchDoubleClaims(ports, markDoubleEpochClosed(decided, claim.sessionId, claim.epoch), "afk-two")
  expect(sent).toContain(newer.id)
})

test("a question claim is served under its window's grant on the Worker; a ticket claim under its own, on the Worker and that proposal, with Day's filing press and a reply to fold it", async () => {
  const { clock, claim } = fixture()
  await clock.advance(2 * MINUTE)
  const ticketSignal = { epoch: "afk-one", slot: "slot-one", sessionId: "worker-one", workerTitle: "Worker one", lifecycle: "ticket-suggested" as const,
    signalAt: isoAt(clock, 2 * MINUTE), mailBody: "File it?", ticket: { kind: "goal" as const, proposalId: "gp-1", title: "A ticket" } }
  const ticketClaim: DoubleSignal = { ...ticketSignal, id: doubleSignalId(ticketSignal) }
  const grants: { grantEpoch: string; resources: string[]; operations: string[] }[] = []
  const mandates: string[] = []
  await dispatchDoubleClaims({
    dayId: "day", workersId: "workers", sessions: [],
    spawn: async () => ({ id: "double-one" }), rememberDouble: async () => {},
    mint: async (input) => { grants.push(input); return { id: `grant-${grants.length}` } },
    sendWhileOpen: async (_epoch, input) => { mandates.push(input.body); return true },
    isOpen: async () => true,
  }, book([claim, ticketClaim]), "afk-one")
  expect(grants[0]).toMatchObject({ grantEpoch: "afk-one", resources: ["worker-one"] })
  expect(grants[1]).toMatchObject({ grantEpoch: grantEpochOf(ticketClaim), resources: ["worker-one", "gp-1"],
    operations: ["actions.day.doubleBrief", "actions.day.recordDoubleDecision", "actions.workers.readWorkerTranscript", "actions.day.fileGoalTicket", "actions.workers.replyToWorker"] })
  expect(mandates[0]).toContain("actions.day.fileGoalTicket for a Goal suggestion")
})
