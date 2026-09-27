import { expect, test } from "bun:test"

import type { SessionSummary } from "tend"

import type { DoubleSignal } from "./claims"
import { dispatchDoubleClaims, DOUBLE_REF_KIND } from "./dispatch"

const claim: DoubleSignal = { epoch: "afk-one", slot: "slot-one", sessionId: "worker-one", lifecycle: "resting", signalAt: "2026-09-21T12:01:00Z", mailBody: "Review the first rest." }

test("a committed double is adopted after restart and each claim mail keeps identical retry bytes", async () => {
  const sessions: SessionSummary[] = []
  const sent: { id: string; body: string; requestId: string }[] = []
  const grants: { sessionId: string; workerId: string; epoch: string; operations: string[] }[] = []
  const order: string[] = []
  let spawns = 0
  const ports = {
    dayId: "day", workersId: "workers", sessions,
    spawn: async (workerId: string) => { order.push("spawn"); spawns += 1; return { id: `double-${workerId}` } },
    mint: async (input: (typeof grants)[number]) => { order.push("mint"); grants.push(input); return { id: "grant-one" } },
    sendWhileOpen: async (_epoch: string, input: (typeof sent)[number]) => { order.push("send"); sent.push(input); return true },
    isOpen: async () => true,
  }
  await dispatchDoubleClaims(ports, [claim], claim.epoch)
  expect(spawns).toBe(1)
  expect(grants[0]).toMatchObject({ sessionId: "double-worker-one", workerId: "worker-one", epoch: "afk-one" })
  expect(grants[0]!.operations).toContain("actions.workers.answer")
  expect(sent).toHaveLength(2)
  expect(order.slice(0, 4)).toEqual(["spawn", "mint", "send", "send"])

  sessions.push({ id: "double-worker-one", displayName: "Double", alive: true, refs: [{ kind: DOUBLE_REF_KIND, id: "worker-one" }] })
  await dispatchDoubleClaims(ports, [claim], claim.epoch)
  expect(spawns).toBe(1)
  expect(sent.slice(2)).toEqual(sent.slice(0, 2))
})

test("a failed step after spawn is recovered from the next pass's session reference", async () => {
  let spawns = 0
  let failMint = true
  const sent: string[] = []
  const ports = {
    dayId: "day", workersId: "workers", sessions: [] as SessionSummary[],
    spawn: async () => { spawns += 1; return { id: "double-one" } },
    mint: async () => { if (failMint) throw new Error("grant store unavailable"); return { id: "grant-one" } },
    sendWhileOpen: async (_epoch: string, input: { requestId: string }) => { sent.push(input.requestId); return true },
    isOpen: async () => true,
  }
  await expect(dispatchDoubleClaims(ports, [claim], claim.epoch)).rejects.toThrow("grant store unavailable")
  expect(sent).toEqual([])
  ports.sessions.push({ id: "double-one", displayName: "Double", alive: true, refs: [{ kind: DOUBLE_REF_KIND, id: claim.sessionId }] })
  failMint = false
  await dispatchDoubleClaims(ports, [claim], claim.epoch)
  expect(spawns).toBe(1)
  expect(sent).toHaveLength(2)
})

test("Back after grant mint sends no claim to the double", async () => {
  const sent: string[] = []
  let open = true
  await dispatchDoubleClaims({
    dayId: "day", workersId: "workers", sessions: [],
    spawn: async () => ({ id: "double-one" }),
    mint: async () => { open = false; return { id: "grant-one" } },
    sendWhileOpen: async (_epoch, input) => { if (!open) return false; sent.push(input.body); return true },
    isOpen: async () => open,
  }, [claim], claim.epoch)
  expect(sent).toEqual([])
})

test("two claims for one Worker use one double in the same pass", async () => {
  let spawns = 0
  const sent: string[] = []
  await dispatchDoubleClaims({
    dayId: "day", workersId: "workers", sessions: [],
    spawn: async () => { spawns += 1; return { id: "double-one" } },
    mint: async () => ({ id: "grant-one" }),
    sendWhileOpen: async (_epoch, input) => { sent.push(input.requestId); return true },
    isOpen: async () => true,
  }, [claim, { ...claim, lifecycle: "dialog-waiting", signalAt: "2026-09-21T12:02:00Z", mailBody: "Review the dialog wait." }], claim.epoch)
  expect(spawns).toBe(1)
  expect(new Set(sent.filter((id) => id.startsWith("double-claim-"))).size).toBe(2)
})
