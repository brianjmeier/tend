import { expect, test } from "bun:test"

import type { SessionMessage, Tend } from "tend"

import { doubleSignalId, type DoubleSignal } from "./claims"
import { claimMailWasSent } from "./mailbox"

const signal = { epoch: "afk-one", slot: "slot-one", sessionId: "worker-one", workerTitle: "Worker one", lifecycle: "resting" as const, signalAt: "2026-09-21T12:01:00Z", mailBody: "Claim one" }
const claim: DoubleSignal = { ...signal, id: doubleSignalId(signal) }
const message = (revision: number, from: SessionMessage["from"], requestId: string): SessionMessage => ({
  id: `message-${revision}`, revision, from, body: claim.mailBody, createdAt: "2026-09-21T12:02:00Z", requestId, meta: { delivery: "queue" },
})

test("Back treats only Day's committed claim mail as in-flight, found by the claim's requestId, including later mailbox pages", async () => {
  const messages = Array.from({ length: 32 }, (_, index) => message(index + 1, { kind: "station", stationId: "other" }, claim.id))
  messages.push(message(33, { kind: "station", stationId: "day" }, claim.id))
  const sessions = { messages: async ({ afterRevision = 0 }: { afterRevision?: number }) => {
    const page = messages.filter((entry) => entry.revision > afterRevision).slice(0, 32)
    return { messages: page, nextRevision: page.at(-1)?.revision ?? afterRevision }
  } } as Tend["sessions"]
  expect(await claimMailWasSent(sessions, "day", "double-one", claim)).toBe(true)
  expect(await claimMailWasSent(sessions, "another-day", "double-one", claim)).toBe(false)
})

test("the same words under another requestId are not the claim's mail", async () => {
  const messages = [message(1, { kind: "station", stationId: "day" }, "double-claim-another")]
  const sessions = { messages: async () => ({ messages, nextRevision: 1 }) } as unknown as Tend["sessions"]
  expect(await claimMailWasSent(sessions, "day", "double-one", claim)).toBe(false)
})
