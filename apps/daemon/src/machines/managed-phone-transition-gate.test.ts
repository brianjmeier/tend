import { expect, test } from "bun:test"

import { createDaemonRuntime } from "../runtime/daemon-runtime"
import { createManagedPhoneTransitionGate } from "./managed-phone-transition-gate"

test("activation and recovery on one machine take turns while another machine progresses", async () => {
  const runtime = createDaemonRuntime()
  const gate = createManagedPhoneTransitionGate({ scope: runtime.scope("services") })
  const entered = Promise.withResolvers<void>()
  const release = Promise.withResolvers<void>()
  const calls: string[] = []
  try {
    const activation = gate.run("brian@dev.internal", async () => {
      calls.push("activation entered")
      entered.resolve()
      await release.promise
      calls.push("activation left")
    })
    await entered.promise
    const recovery = gate.run("brian@dev.internal", async () => { calls.push("recovery") })
    await gate.run("brian@other.internal", async () => { calls.push("other machine") })
    expect(calls).toEqual(["activation entered", "other machine"])
    release.resolve()
    await Promise.all([activation, recovery])
    expect(calls).toEqual(["activation entered", "other machine", "activation left", "recovery"])
  } finally { release.resolve(); await runtime.dispose() }
})

test("a refused activation releases the same-machine recovery turn", async () => {
  const runtime = createDaemonRuntime()
  const gate = createManagedPhoneTransitionGate({ scope: runtime.scope("services") })
  try {
    const activation = gate.run("brian@dev.internal", async () => { throw new Error("activation refused") })
    const recovery = gate.run("brian@dev.internal", async () => "recovered")
    await expect(activation).rejects.toThrow("activation refused")
    expect(await recovery).toBe("recovered")
  } finally { await runtime.dispose() }
})
