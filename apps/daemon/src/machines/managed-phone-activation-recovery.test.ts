import { expect, test } from "bun:test"

import { recoverPendingManagedPhoneActivation } from "./managed-phone-activation-recovery"
import { createManagedPhoneActivationIntent } from "./managed-phone-activation-intent"
import { MachineUnavailable } from "./machine-failures"

const machineId = "brian@dev.internal"
const installationId = "a".repeat(26)
const artifactGeneration = "c".repeat(64)
const intent = createManagedPhoneActivationIntent({
  installationRoot: "/home/brian/.local/share/dev.michiadas.tend",
  stateDirectory: "/home/brian/.local/share/dev.michiadas.tend/state",
  ownerUid: "1000", artifactGeneration,
  endpoint: { machineId, installationId },
  gateway: { enabled: true, port: 7420, devices: [], grantRevision: 0 },
  relayUrl: "wss://relay.example",
})
const expected = { machineId, installationId }

const harness = (failAt?: string) => {
  const calls: string[] = []
  const state = { marker: intent.text as string | null, files: true, inert: false, fenced: false }
  const port = {
    readPending: async () => { calls.push("read"); return state.marker },
    observeExact: async () => { calls.push("observe"); if (failAt === "observe") throw new Error("observe lost") },
    fenceManagedClient: async () => { calls.push("fence"); state.fenced = true; if (failAt === "fence") throw new Error("fence lost") },
    proveRetirable: async () => { calls.push("retirable"); if (failAt === "retirable") throw new Error("retirable proof lost") },
    stopPersistent: async () => { calls.push("stop"); if (failAt === "stop") throw new Error("stop lost") },
    proveStopped: async () => { calls.push("stopped"); if (failAt === "stopped") throw new Error("stop proof lost") },
    retireExactFiles: async () => { calls.push("retire"); state.files = false; if (failAt === "retire") throw new Error("retire lost") },
    startPersistentInert: async () => { calls.push("start inert"); state.inert = true; if (failAt === "start inert") throw new Error("start lost") },
    provePersistentInert: async () => { calls.push("prove inert"); if (failAt === "prove inert") throw new Error("inert proof lost") },
    clearExactIntent: async () => { calls.push("clear"); state.marker = null; if (failAt === "clear") throw new Error("clear lost") },
    releaseManagedClient: async () => { calls.push("release"); state.fenced = false; if (failAt === "release") throw new Error("release lost") },
  }
  return { calls, state, port }
}

test("restart recovery removes only the interrupted publication, proves an inert persistent service, then retires the marker and releases admission", async () => {
  const { calls, state, port } = harness()
  expect(await recoverPendingManagedPhoneActivation({ expected, port })).toBe(true)
  expect(calls).toEqual(["read", "observe", "fence", "retirable", "stop", "stopped", "retire", "start inert", "prove inert", "clear", "release"])
  expect(state).toEqual({ marker: null, files: false, inert: true, fenced: false })
})

test("a foreign or malformed marker refuses before any client fence or service mutation", async () => {
  const foreign = harness()
  await expect(recoverPendingManagedPhoneActivation({ expected: { ...expected, machineId: "someone@else" }, port: foreign.port })).rejects.toThrow(/activation intent/)
  expect(foreign.calls).toEqual(["read"])
  const malformed = harness()
  malformed.state.marker = "not JSON"
  await expect(recoverPendingManagedPhoneActivation({ expected, port: malformed.port })).rejects.toThrow(/activation intent/)
  expect(malformed.calls).toEqual(["read"])
})

test("each crash before exact retirement leaves a pending marker that keeps ordinary startup inert", async () => {
  for (const failure of ["observe", "fence", "retirable", "stop", "stopped", "retire", "start inert", "prove inert"] as const) {
    const { calls, state, port } = harness(failure)
    await expect(recoverPendingManagedPhoneActivation({ expected, port })).rejects.toThrow("lost")
    expect(state.marker).toBe(intent.text)
    expect(calls).not.toContain("clear")
    expect(calls).not.toContain("release")
    const retry = harness()
    Object.assign(retry.state, state)
    await recoverPendingManagedPhoneActivation({ expected, port: retry.port })
    expect(retry.state.files).toBe(false)
    expect(retry.state.marker).toBeNull()
  }
})

test("an uncertain marker clear occurs only after an inert proof, never while the credential can restart the door", async () => {
  const { calls, state, port } = harness("clear")
  await expect(recoverPendingManagedPhoneActivation({ expected, port })).rejects.toThrow("clear lost")
  expect(calls.indexOf("prove inert")).toBeLessThan(calls.indexOf("clear"))
  expect(state.marker).toBeNull()
  expect(state.files).toBe(false)
  expect(state.inert).toBe(true)
  expect(state.fenced).toBe(true)
})

test("a failure after the stop starts the persistent service again under the standing marker, so the machine stays up and inert", async () => {
  for (const failure of ["stop", "stopped", "retire"] as const) {
    const { calls, state, port } = harness(failure)
    await expect(recoverPendingManagedPhoneActivation({ expected, port })).rejects.toThrow("lost")
    expect(calls.at(-1)).toBe("start inert")
    expect(state.marker).toBe(intent.text)
    expect(state.inert).toBe(true)
    expect(state.fenced).toBe(true)
  }
})

test("a restart that also fails after a post-stop failure reports both failures", async () => {
  const { port } = harness("retire")
  const failing = { ...port, startPersistentInert: async () => { throw new Error("start lost") } }
  const outcome = recoverPendingManagedPhoneActivation({ expected, port: failing })
  await expect(outcome).rejects.toBeInstanceOf(AggregateError)
  await expect(outcome).rejects.toThrow(/restart/)
})

test("files that can never be retired refuse the recovery before the stop, so nothing is stopped or restarted", async () => {
  for (let pass = 0; pass < 2; pass += 1) {
    const { calls, state, port } = harness("retirable")
    await expect(recoverPendingManagedPhoneActivation({ expected, port })).rejects.toThrow("retirable proof lost")
    expect(calls).toEqual(["read", "observe", "fence", "retirable"])
    expect(state.marker).toBe(intent.text)
    expect(state.fenced).toBe(true)
  }
})

test("a marker another generation wrote is recovered without comparing it to itself", async () => {
  const { port } = harness()
  expect(await recoverPendingManagedPhoneActivation({ expected: { machineId, installationId }, port })).toBe(true)
})

test("a lost machine whose restart also fails is still reported as an unavailable machine, carrying both causes", async () => {
  const { port } = harness()
  const lost = new MachineUnavailable({ machineId })
  const failing = { ...port, retireExactFiles: async () => { throw lost }, startPersistentInert: async () => { throw new Error("start lost") } }
  const failure = await recoverPendingManagedPhoneActivation({ expected, port: failing }).then(() => undefined, (error: unknown) => error)
  expect(failure).toBeInstanceOf(MachineUnavailable)
  expect(((failure as MachineUnavailable).cause as AggregateError).errors).toEqual([lost, expect.any(Error)])
})
