import { expect, test } from "bun:test"
import { mkdtemp, rm } from "node:fs/promises"

import { gatewayDocumentAt } from "../phone/phone-gateway"
import type { MachineSealBinding } from "./machine-endpoint"
import { openMachineEndpointLedger } from "./machine-endpoint-ledger"
import { activateManagedPhoneOverSsh } from "./managed-phone-activation-ssh"
import type { ProbePhoneEndpointInput } from "./remote-maintenance-bootstrap-ssh"
import type { SshConnection } from "./machine-ssh"
import { createRemoteUserServicePlan } from "./remote-user-service"

const machineId = "brian@dev.internal"
const installationId = "a".repeat(26)
const fingerprint = "b".repeat(32)

const harness = async (changeAt: "relay-disable" | "relay-revoke" | "credential-revoke" | null) => {
  const stateDirectory = await mkdtemp("/tmp/tend-activation-adapter-")
  const home = { id: installationId, secret: "s".repeat(64) }
  const gateway = gatewayDocumentAt(stateDirectory)
  await gateway.save({ enabled: true, port: 7420, devices: [], grantRevision: 0, home })
  const service = createRemoteUserServicePlan({
    remoteUid: String(process.getuid!()), remoteHome: "/home/brian", machineId,
  })
  const calls: string[] = []
  const connection = {
    id: machineId,
    forward: async () => { calls.push("forward") },
    runRemote: async (argv: readonly string[]) => {
      if (argv.at(-1) === "prepare") { calls.push("prepare"); return { exitCode: 0, stdout: "managed-phone-inert-v1\n", stderr: "" } }
      if (argv.at(-1) === "restore") { calls.push("restore files"); return { exitCode: 0, stdout: "managed-phone-inert-v1\n", stderr: "" } }
      if (argv === service.lifecycle.stop) calls.push("stop")
      else if (argv === service.lifecycle.start) calls.push("start")
      else if (argv[2]?.includes("tend-machine-gateway-published")) {
        calls.push("publish gateway")
        return { exitCode: 0, stdout: "tend-machine-gateway-published\n", stderr: "" }
      } else if (argv[4] === `${service.daemon.stateDirectory}/relay.url`) {
        calls.push("publish relay")
        if (changeAt?.startsWith("relay-") === true) await gateway.save({ enabled: changeAt !== "relay-disable", port: 7420, devices: [], grantRevision: 1, home })
      } else if (argv[4] === service.daemon.machineEndpoint.credentialPath) {
        calls.push("publish credential")
        if (changeAt === "credential-revoke") await gateway.save({ enabled: true, port: 7420, devices: [], grantRevision: 1, home })
      }
      else throw new Error("Unexpected SSH command")
      return { exitCode: 0, stdout: "", stderr: "" }
    },
  } as unknown as SshConnection
  const input = {
    connection, service, stateDirectory, localSocketPath: "/tmp/activation-test.sock",
    activeIdentity: { runtimeDigest: "c".repeat(64), runtimeBytes: 100, bundleDigest: "d".repeat(64), bundleBytes: 100 },
    relayUrl: "wss://relay.example/hosts",
    fenceManagedClient: async () => { calls.push("fence") },
    restoreManagedClient: async () => {
      calls.push("release")
      if (changeAt === null) {
        const ledger = await openMachineEndpointLedger({ stateDirectory, installationId })
        const row = ledger.entries()[0]
        expect(row?.fingerprint).toBe(fingerprint)
      }
    },
    operations: {
      provePersistent: async () => { calls.push("prove local"); return { mainPid: "42" } },
      enroll: async ({ intent }: { intent: { installationId: string; machineRouteId: string; generation: 0 } }) => {
        calls.push("enroll")
        return { installationId: intent.installationId, machineRouteId: intent.machineRouteId, generation: intent.generation }
      },
      readBinding: async (request: { version: 1; machineId: string; installationId: string; machineRouteId: string }): Promise<MachineSealBinding> => {
        calls.push("read binding")
        return { ...request, fingerprint, daemonInstanceId: "expected-daemon" }
      },
      probeEndpoint: async () => { calls.push("prove route") },
    },
  }
  return { input, calls, cleanup: () => rm(stateDirectory, { recursive: true, force: true }) }
}

test("SSH activation releases its fence only after route proof and durable pin", async () => {
  const { input, calls, cleanup } = await harness(null)
  try {
    const binding = await activateManagedPhoneOverSsh(input)
    expect(binding.fingerprint).toBe(fingerprint)
    expect(calls).toEqual([
      "enroll", "prove local", "prepare", "fence", "stop", "publish gateway",
      "publish relay", "publish credential", "start", "prove local", "forward",
      "read binding", "prove route", "release",
    ])
  } finally { await cleanup() }
})

test("a disabled home after relay publication never publishes the credential and restores admission", async () => {
  const { input, calls, cleanup } = await harness("relay-disable")
  try {
    await expect(activateManagedPhoneOverSsh(input)).rejects.toThrow("grants changed")
    expect(calls).not.toContain("publish credential")
    expect(calls.slice(-5)).toEqual(["stop", "restore files", "start", "prove local", "release"])
  } finally { await cleanup() }
})

test("a new grant revision after relay publication never publishes a stale credential", async () => {
  const { input, calls, cleanup } = await harness("relay-revoke")
  try {
    await expect(activateManagedPhoneOverSsh(input)).rejects.toThrow("grants changed")
    expect(calls).not.toContain("publish credential")
    expect(calls.at(-1)).toBe("release")
  } finally { await cleanup() }
})

test("a revoke during credential publication retreats before service start", async () => {
  const { input, calls, cleanup } = await harness("credential-revoke")
  try {
    await expect(activateManagedPhoneOverSsh(input)).rejects.toThrow("grants changed")
    expect(calls).toContain("publish credential")
    expect(calls.filter(call => call === "start")).toHaveLength(1)
    expect(calls.indexOf("restore files")).toBeLessThan(calls.indexOf("start"))
    expect(calls.at(-1)).toBe("release")
  } finally { await cleanup() }
})

test("lease abort during gateway publication joins the SSH command before rollback", async () => {
  const { input, calls, cleanup } = await harness(null)
  const lease = new AbortController()
  const entered = Promise.withResolvers<void>()
  const aborted = Promise.withResolvers<void>()
  const commandCleanup = Promise.withResolvers<void>()
  const original = input.connection.runRemote.bind(input.connection)
  let sawSignal = false, settled = false
  const connection: SshConnection = { ...input.connection, runRemote: async (argv, options) => {
    if (!argv[2]?.includes("tend-machine-gateway-published")) return original(argv, options)
    const observedSignal = options?.signal
    sawSignal = observedSignal === lease.signal
    entered.resolve()
    if (!sawSignal || observedSignal === undefined) throw new Error("the publication had no lease signal")
    return new Promise((_, reject) => {
      const retire = () => { aborted.resolve(); void commandCleanup.promise.then(() => reject(new Error("SSH publication cancelled"))) }
      if (observedSignal.aborted) retire()
      else observedSignal.addEventListener("abort", retire, { once: true })
    })
  } }
  try {
    const activation = activateManagedPhoneOverSsh({ ...input, connection, signal: lease.signal,
      restoreManagedClient: async () => { calls.push("release") } }).finally(() => { settled = true })
    await entered.promise
    lease.abort()
    if (sawSignal) await aborted.promise
    const settledBeforeCleanup = settled
    commandCleanup.resolve()
    await expect(activation).rejects.toThrow(/cancelled|lease signal/)
    expect(sawSignal).toBe(true)
    expect(settledBeforeCleanup).toBe(false)
    expect(calls).not.toContain("publish relay")
    expect(calls).not.toContain("publish credential")
    expect(calls.slice(-5)).toEqual(["stop", "restore files", "start", "prove local", "release"])
  } finally { commandCleanup.resolve(); await cleanup() }
})

test("lease abort during the sealed route probe joins it before rollback or pin", async () => {
  const { input, calls, cleanup } = await harness(null)
  const lease = new AbortController()
  const entered = Promise.withResolvers<void>()
  const aborted = Promise.withResolvers<void>()
  const probeCleanup = Promise.withResolvers<void>()
  let sawSignal = false, settled = false
  const operations = { ...input.operations, probeEndpoint: async (request: ProbePhoneEndpointInput) => {
    sawSignal = request.signal === lease.signal
    calls.push("prove route")
    entered.resolve()
    if (!sawSignal) throw new Error("the probe had no lease signal")
    await new Promise<void>((_, reject) => {
      const retire = () => { aborted.resolve(); void probeCleanup.promise.then(() => reject(new Error("sealed probe cancelled"))) }
      if (request.signal!.aborted) retire()
      else request.signal!.addEventListener("abort", retire, { once: true })
    })
  } }
  try {
    const activation = activateManagedPhoneOverSsh({ ...input, operations, signal: lease.signal,
      restoreManagedClient: async () => { calls.push("release") } }).finally(() => { settled = true })
    await entered.promise
    lease.abort()
    if (sawSignal) await aborted.promise
    const settledBeforeCleanup = settled
    probeCleanup.resolve()
    await expect(activation).rejects.toThrow(/cancelled|lease signal/)
    expect(sawSignal).toBe(true)
    expect(settledBeforeCleanup).toBe(false)
    expect(calls.slice(-5)).toEqual(["stop", "restore files", "start", "prove local", "release"])
    const ledger = await openMachineEndpointLedger({ stateDirectory: input.stateDirectory, installationId })
    expect(ledger.entries()[0]?.fingerprint).toBeUndefined()
  } finally { probeCleanup.resolve(); await cleanup() }
})

test("abort during rollback waits for the restore command and keeps its original refusal", async () => {
  const { input, calls, cleanup } = await harness(null)
  const lease = new AbortController()
  const restoring = Promise.withResolvers<void>()
  const finishRestore = Promise.withResolvers<void>()
  const original = input.connection.runRemote.bind(input.connection)
  let publishedWithSignal = false, settled = false
  const connection: SshConnection = { ...input.connection, runRemote: async (argv, options) => {
    if (argv[2]?.includes("tend-machine-gateway-published")) publishedWithSignal = options?.signal === lease.signal
    if (argv.at(-1) === "restore") {
      restoring.resolve()
      await finishRestore.promise
    } else if (argv[4] === `${input.service.daemon.stateDirectory}/relay.url`) {
      throw new Error("relay publication refused")
    }
    return original(argv, options)
  } }
  try {
    const activation = activateManagedPhoneOverSsh({ ...input, connection, signal: lease.signal,
      restoreManagedClient: async () => { calls.push("release") } }).finally(() => { settled = true })
    await restoring.promise
    lease.abort()
    await Promise.resolve()
    const settledDuringRestore = settled
    finishRestore.resolve()
    await expect(activation).rejects.toThrow("relay publication refused")
    expect(publishedWithSignal).toBe(true)
    expect(settledDuringRestore).toBe(false)
    expect(calls.slice(-4)).toEqual(["restore files", "start", "prove local", "release"])
  } finally { finishRestore.resolve(); await cleanup() }
})
