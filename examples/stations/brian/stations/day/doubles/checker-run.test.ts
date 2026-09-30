import { expect, test } from "bun:test"

import type { Tend } from "tend"

import type { DayDraw } from "../station"
import type { DoubleDecision } from "./claims"
import { runDoubleCheck } from "./checker-run"

const decision: DoubleDecision = {
  claimId: "claim-one", workerId: "worker-one", doubleId: "double-one", recordedAt: "2026-09-21T12:02:00Z",
  outcome: "answered", question: "Keep flag?", options: ["keep", "remove"], answer: "Keep it.",
  reason: "The Goal says preserve behavior.", undo: "Revert reply.", reach: "local",
}

test("a restart reads the already associated checker session without spawning another", async () => {
  let spawned = 0
  const associated: string[] = []
  const tend = { sessions: {
    spawn: async () => { spawned += 1; return { id: "new-checker" } },
    await: async () => ({ kind: "session", state: "resting" }),
    transcript: async () => ({ items: [{ item: { role: "agent", parts: [{ kind: "text", text: '{"verdict":"stands","reason":"The Goal decides it."}' }] } }] }),
  } } as unknown as Tend<DayDraw>
  const verdict = await runDoubleCheck({ tend, decision, sessionId: "saved-checker", sessions: [], onSession: async (id) => { associated.push(id) } })
  expect(verdict).toEqual({ verdict: "stands", reason: "The Goal decides it." })
  expect(associated).toEqual(["saved-checker"])
  expect(spawned).toBe(0)
})

test("a failed checker conversation resolves to a review wait", async () => {
  const tend = { sessions: {
    spawn: async () => ({ id: "checker-one" }),
    await: async () => { throw new Error("transport unavailable") },
  } } as unknown as Tend<DayDraw>
  expect(await runDoubleCheck({ tend, decision, sessions: [], onSession: async () => {} })).toMatchObject({ verdict: "waits", reason: expect.stringContaining("could not validate") })
})

test("a checker that never rests stops after a bounded number of await results", async () => {
  let waits = 0
  const tend = { sessions: {
    spawn: async () => ({ id: "checker-one" }),
    await: async () => { waits += 1; return { kind: "timeout" } },
  } } as unknown as Tend<DayDraw>
  expect(await runDoubleCheck({ tend, decision, sessions: [], onSession: async () => {} })).toMatchObject({ verdict: "waits" })
  expect(waits).toBe(20)
})
