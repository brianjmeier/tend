import { realClock } from "../runtime/timers"
import { expect, test } from "bun:test"
import { mkdtemp, rm } from "node:fs/promises"

import { createDaemonRuntime } from "../runtime/daemon-runtime"
import { createPhoneGateway, gatewayDocumentAt } from "../phone/phone-gateway"
import { mintRelayKey } from "../../../../packages/protocol/src/route-relay-wire"
import { deriveArtifactGeneration, type LinuxArtifactDescriptor } from "./artifact-generation"
import { openMachineEndpointLedger, recordedRouteOf } from "./machine-endpoint-ledger"
import { machinePhoneCatalog } from "./machine-phone-catalog"
import type { MachineSealBinding } from "./machine-endpoint"
import { activateManagedPhoneOverSsh, retreatPendingManagedPhoneOverSsh } from "./managed-phone-activation-ssh"
import { createManagedPhoneTransitionGate } from "./managed-phone-transition-gate"
import type { ManagedClientFence } from "./managed-client-admission"
import type { SshConnection } from "./machine-ssh"
import { createRemoteUserServicePlan } from "./remote-user-service"

const machineId = "brian@dev.internal"
const installationId = "a".repeat(26)
const devboxRoute = "e".repeat(26)
const runtimeDigest = "c".repeat(64), bundleDigest = "d".repeat(64)
const generation = deriveArtifactGeneration(runtimeDigest, bundleDigest)
const descriptor: LinuxArtifactDescriptor = { version: 1,
  runtimeArchive: { sha256: "e".repeat(64), bytes: 100 },
  runtime: { sha256: runtimeDigest, bytes: 100 },
  daemonBundle: { sha256: bundleDigest, bytes: 100 },
  phoneProbeBundle: { sha256: "f".repeat(64), bytes: 100 },
}

const routeOf = (intent: { route: { kind: string } }) => {
  if (intent.route.kind !== "recorded") throw new Error("The machine endpoint is not recorded.")
  return intent.route as Readonly<{ kind: "recorded"; machineRouteId: string; fingerprint?: string; phoneActivationPending?: true }>
}

const harness = async (failure?: "fence uncertain" | "marker answer lost" | "pre-marker stop" |
  "pin answer lost" | "pending clear answer lost" | "normal binding", recoveryFails = false) => {
  const stateDirectory = await mkdtemp("/tmp/tend-first-phone-activation-")
  const originalFetch = globalThis.fetch
  let relayEnrollmentRequests = 0
  globalThis.fetch = (async (...arguments_) => { relayEnrollmentRequests += 1; return originalFetch(...arguments_) }) as typeof fetch
  const runtime = createDaemonRuntime()
  const homeFile = gatewayDocumentAt(stateDirectory)
  const phone = { id: "phone", name: "Phone", pairedAt: "2026-09-24T00:00:00.000Z",
    credential: { kind: "publicKey" as const, jwk: { kty: "EC", crv: "P-256",
      x: "f83OJ3D2xF4rHf4f4xQx8anQ2hQZrSG7Vg1wA1pM4uE", y: "x_FEzRu9KQ4Tqj6lCfYFNqcQEFXqQ-PeYnDYdx5KkqA" } } }
  await homeFile.save({ enabled: true, port: 7420, devices: [phone], grantRevision: 0,
    home: { id: installationId }, relayKey: await mintRelayKey(crypto.subtle) })
  const home = await createPhoneGateway({ subtle: crypto.subtle, lan: "on", timers: realClock, now: realClock.now, random: bytes => crypto.getRandomValues(new Uint8Array(bytes)), randomId: () => crypto.randomUUID(),  scope: runtime.scope("services"), placement: "relay-only", document: homeFile })
  const transitionGate = createManagedPhoneTransitionGate({ scope: runtime.scope("services") })
  const service = createRemoteUserServicePlan({ remoteUid: String(process.getuid!()), remoteHome: "/home/brian", machineId })
  const calls: string[] = []
  const published: Array<{ path: string; contents: string }> = []
  let marker = false, phoneFiles = false, fenced = false, stopped = false
  let failNormalBinding = failure === "normal binding"
  let failedStop = false
  let currentFence: object | undefined
  let routeId: string | undefined
  let transient: MachineSealBinding | undefined
  const connection = { id: machineId,
    forward: async () => { calls.push("forward normal") },
    runRemote: async (argv: readonly string[], options?: { stdin?: string }) => {
      if (argv.at(-1) === "prepare") { calls.push("inert files absent");
        if (phoneFiles) return { exitCode: 1, stdout: "", stderr: "phone files already stand" }
        return { exitCode: 0, stdout: "managed-phone-inert-v1\n", stderr: "" } }
      if (argv.at(-1) === "restore") { calls.push("retire exact files"); phoneFiles = false; return { exitCode: 0, stdout: "managed-phone-inert-v1\n", stderr: "" } }
      if (argv[1] === "--managed-phone-maintenance-v1" && argv[2] === "phone-files-prove") {
        calls.push("prove exact standing phone files")
        if (!phoneFiles || marker) return { exitCode: 1, stdout: "", stderr: "missing exact files" }
        return { exitCode: 0, stdout: "phone-files-proved-v1\n", stderr: "" }
      }
      if (argv[1] === "--managed-phone-maintenance-v1" && argv[2] === "inert-binding") {
        calls.push("ordinary phone route inert")
        expect(phoneFiles).toBe(false)
        return { exitCode: 0, stdout: "inert-v1\n", stderr: "" }
      }
      if (argv === service.lifecycle.stop) { calls.push("stop persistent")
        if ((failure === "pre-marker stop" || failure === "pending clear answer lost") && !failedStop) {
          failedStop = true; return { exitCode: 1, stdout: "", stderr: "" }
        }
        stopped = true; return { exitCode: 0, stdout: "", stderr: "" } }
      if (argv === service.lifecycle.start) { calls.push(marker ? "start inert" : "start normal"); stopped = false; return { exitCode: 0, stdout: "", stderr: "" } }
      if (argv[3] === "observe") { calls.push("observe marker"); expect(marker).toBe(true); return { exitCode: 0, stdout: "present-v1\n", stderr: "" } }
      if (argv[3] === "read") { calls.push("read absent marker"); expect(marker).toBe(false); return { exitCode: 0, stdout: "missing-v1\n", stderr: "" } }
      if (argv[3] === "clear") { calls.push("clear marker"); marker = false; return { exitCode: 0, stdout: "cleared-v1\n", stderr: "" } }
      if (argv[4]?.endsWith("managed-phone-activation-v1.intent")) {
        calls.push("publish marker")
        published.push({ path: argv[4], contents: options?.stdin ?? "" })
        marker = true
        if (failure === "marker answer lost") throw new Error("marker answer lost")
        return { exitCode: 0, stdout: "", stderr: "" }
      }
      if (argv[1] === "--managed-phone-maintenance-v1" && argv[2] === "gateway-publish") {
        calls.push("publish projection")
        expect(marker && stopped).toBe(true)
        phoneFiles = true
        return { exitCode: 0, stdout: "tend-machine-gateway-published\n", stderr: "" }
      }
      if (argv[4]?.endsWith("/relay.url")) { calls.push("publish relay"); published.push({ path: argv[4], contents: options?.stdin ?? "" }); expect(marker && stopped).toBe(true); return { exitCode: 0, stdout: "", stderr: "" } }
      if (argv[1] === "--managed-phone-maintenance-v1" && argv[2] === "endpoint-key") {
        calls.push("mint endpoint key")
        expect(marker && stopped).toBe(true)
        routeId = devboxRoute
        return { exitCode: 0, stdout: `endpoint-key-v1 ${devboxRoute}\n`, stderr: "" }
      }
      throw new Error(`Unexpected SSH command: ${argv.join(" ")}`)
    },
  } as unknown as SshConnection
  const input = { connection, service, stateDirectory, localSocketPath: "/tmp/tend-normal-phone.sock",
    activeIdentity: { runtimeDigest, runtimeBytes: 100, bundleDigest, bundleBytes: 100 },
    artifactDescriptor: descriptor, withHomeGrantLease: home.withHomeGrantLease,
    transitionGate, relayUrl: "wss://relay.example", environment: {},
    fenceManagedClient: async (): Promise<ManagedClientFence> => {
      calls.push("fence clients")
      fenced = true
      if (failure === "fence uncertain") throw new Error("fence save uncertain")
      currentFence = { generation: calls.length }
      return currentFence as ManagedClientFence
    },
    restoreManagedClient: async (token: unknown) => {
      calls.push("release clients")
      expect(token).toBe(currentFence)
      const saved = await openMachineEndpointLedger({ stateDirectory, installationId })
      expect(saved.entries()[0]!.route.phoneActivationPending).toBeUndefined()
      fenced = false
    },
    operations: {
      recoverInsideTransition: async (turn: Parameters<Parameters<typeof transitionGate.run>[1]>[0],
        release: (token: ManagedClientFence) => Promise<void>) => {
        transitionGate.assertHeld(turn, machineId)
        calls.push("exact recovery")
        if (recoveryFails) throw new Error("exact recovery refused")
        if (!marker) return false
        phoneFiles = false
        marker = false
        stopped = false
        if (currentFence !== undefined) await release(currentFence as ManagedClientFence)
        return true
      },
      provePersistent: async () => { calls.push("prove persistent"); return { mainPid: "42" } },
      provePersistentStopped: async () => { calls.push("prove stopped"); expect(stopped).toBe(true) },
      provePersistentInert: async () => { calls.push("prove inert"); expect(marker && phoneFiles && !stopped).toBe(true) },
      probeTransient: async () => {
        calls.push("transient stopped and joined")
        expect(marker && !stopped).toBe(true)
        transient = { version: 1, machineId, installationId, machineRouteId: routeId!,
          fingerprint: "b".repeat(32), daemonInstanceId: "inert-daemon" }
        return transient
      },
      confirmBinding: async (_binding: MachineSealBinding, persist: () => Promise<void>) => {
        await persist()
        if (failure === "pin answer lost") throw new Error("pin answer lost")
      },
      clearPendingWithoutPin: async () => {
        const saved = await openMachineEndpointLedger({ stateDirectory, installationId })
        await saved.clearPhoneActivationPendingWithoutPin(machineId)
        if (failure === "pending clear answer lost") throw new Error("pending clear answer lost")
      },
      readBinding: async () => {
        calls.push("read normal binding")
        if (failNormalBinding) throw new Error("normal binding unavailable")
        return { ...transient!, daemonInstanceId: "normal-daemon" }
      },
      probeEndpoint: async () => { calls.push("sealed normal route") },
    },
  }
  return { input, calls, state: () => ({ marker, phoneFiles, fenced, stopped }),
    publishedFor: (suffix: string) => {
      const entry = published.find(candidate => candidate.path.endsWith(suffix))
      return entry === undefined ? "" : entry.contents
    },
    relayEnrollmentRequests: () => relayEnrollmentRequests,
    phoneChecksIn: () => home.touch(phone.id, "away"),
    phoneIsRevoked: () => home.revoke(phone.id),
    mintedRoute: () => routeId,
    allowNormalBinding: () => { failNormalBinding = false },
    setPartialPhoneFiles: () => { phoneFiles = true },
    seedPendingWithoutPin: async () => {
      const seeded = await openMachineEndpointLedger({ stateDirectory, installationId })
      await seeded.ensure(machineId)
      await seeded.recordRoute(machineId, devboxRoute)
      await seeded.markPhoneActivationPending(machineId)
    },
    cleanup: async () => { globalThis.fetch = originalFetch; await home.stop(); await runtime.dispose(); await rm(stateDirectory, { recursive: true, force: true }) } }
}

test("first phone activation keeps the grant lease through marker, joined transient, pin and normal route proof", async () => {
  const world = await harness()
  try {
    const normal = await activateManagedPhoneOverSsh(world.input)
    expect(normal.daemonInstanceId).toBe("normal-daemon")
    expect(world.calls.indexOf("publish marker")).toBeLessThan(world.calls.indexOf("publish projection"))
    expect(world.calls.indexOf("publish relay")).toBeLessThan(world.calls.indexOf("mint endpoint key"))
    expect(world.calls.indexOf("transient stopped and joined")).toBeLessThan(world.calls.indexOf("clear marker"))
    expect(world.calls.indexOf("clear marker")).toBeLessThan(world.calls.indexOf("read normal binding"))
    expect(world.calls.at(-1)).toBe("release clients")
    expect(world.calls).not.toContain("publish credential")
    expect(world.relayEnrollmentRequests()).toBe(0)
    const ledger = await openMachineEndpointLedger({ stateDirectory: world.input.stateDirectory, installationId })
    expect(recordedRouteOf(ledger.entries()[0]!)).toBe(devboxRoute)
    expect(routeOf(ledger.entries()[0]!).fingerprint).toBe("b".repeat(32))
    expect(world.mintedRoute()).toBe(devboxRoute)
    expect(world.state()).toEqual({ marker: false, phoneFiles: true, fenced: false, stopped: false })
  } finally { await world.cleanup() }
})

test("the marker's relay and the published relay.url carry the same bytes", async () => {
  const world = await harness()
  try {
    await activateManagedPhoneOverSsh(world.input)
    const marker = world.publishedFor("managed-phone-activation-v1.intent")
    const relay = world.publishedFor("relay.url")
    expect(JSON.parse(marker).relay).toBe(relay)
  } finally { await world.cleanup() }
})

test("without a chosen relay, activation takes the relay from the environment it was handed", async () => {
  const world = await harness()
  try {
    const { relayUrl: _chosen, ...unchosen } = world.input
    await activateManagedPhoneOverSsh({ ...unchosen, environment: { TEND_RELAY_URL: "wss://handed.example" } })
    expect(world.publishedFor("relay.url")).toBe("wss://handed.example\n")
  } finally { await world.cleanup() }
})

test("an uncertain pre-marker client fence publishes no phone files and never releases its epoch", async () => {
  const world = await harness("fence uncertain")
  try {
    await expect(activateManagedPhoneOverSsh(world.input)).rejects.toThrow("fence save uncertain")
    expect(world.calls).not.toContain("publish marker")
    expect(world.calls).not.toContain("publish projection")
    expect(world.calls).not.toContain("release clients")
    expect(world.state()).toEqual({ marker: false, phoneFiles: false, fenced: true, stopped: false })
  } finally { await world.cleanup() }
})

test("a grant lease lost just after the client fence releases that fence, since no pending bit names an owner", async () => {
  const world = await harness()
  const lost = new AbortController()
  try {
    await expect(activateManagedPhoneOverSsh({ ...world.input,
      withHomeGrantLease: (expected, work) => world.input.withHomeGrantLease(expected, leased => work(AbortSignal.any([leased, lost.signal]))),
      fenceManagedClient: async () => { const token = await world.input.fenceManagedClient(); lost.abort(new Error("the shared SSH connection dropped")); return token },
    })).rejects.toThrow()
    expect(world.calls).not.toContain("publish marker")
    expect(world.calls).toContain("release clients")
    expect(world.state()).toEqual({ marker: false, phoneFiles: false, fenced: false, stopped: false })
  } finally { await world.cleanup() }
})

test("a pending write that may have landed before it failed keeps the client fence for recovery", async () => {
  const world = await harness()
  try {
    const ledger = await openMachineEndpointLedger({ stateDirectory: world.input.stateDirectory, installationId })
    await expect(activateManagedPhoneOverSsh({ ...world.input, endpointLedgers: { forInstallation: async () => ({ ...ledger,
      markPhoneActivationPending: async id => {
        const durable = await openMachineEndpointLedger({ stateDirectory: world.input.stateDirectory, installationId })
        await durable.markPhoneActivationPending(id)
        throw new Error("the pending write answer was lost")
      } }) } })).rejects.toThrow("the pending write answer was lost")
    expect(world.calls).not.toContain("release clients")
    expect(world.state()).toEqual({ marker: false, phoneFiles: false, fenced: true, stopped: false })
  } finally { await world.cleanup() }
})

test("a lost marker write answer runs exact same-turn recovery before any phone file is published", async () => {
  const world = await harness("marker answer lost")
  try {
    await expect(activateManagedPhoneOverSsh(world.input)).rejects.toThrow("marker answer lost")
    expect(world.calls).not.toContain("publish projection")
    expect(world.calls).toContain("exact recovery")
    expect(world.calls).toContain("release clients")
    const ledger = await openMachineEndpointLedger({ stateDirectory: world.input.stateDirectory, installationId })
    expect(ledger.entries()[0]!.route.phoneActivationPending).toBeUndefined()
    expect(world.state()).toEqual({ marker: false, phoneFiles: false, fenced: false, stopped: false })
  } finally { await world.cleanup() }
})

test("a pre-marker stop failure clears pending only after absent files and ordinary phone inert proof", async () => {
  const world = await harness("pre-marker stop")
  try {
    await expect(activateManagedPhoneOverSsh(world.input)).rejects.toThrow(/activation command was refused/)
    expect(world.calls.indexOf("inert files absent")).toBeLessThan(world.calls.indexOf("release clients"))
    const ledger = await openMachineEndpointLedger({ stateDirectory: world.input.stateDirectory, installationId })
    expect(ledger.entries()[0]!.route.phoneActivationPending).toBeUndefined()
    expect(world.state()).toEqual({ marker: false, phoneFiles: false, fenced: false, stopped: false })
  } finally { await world.cleanup() }
})

test("an ambiguous persisted pin after a lost confirmation stays fenced for explicit reconciliation", async () => {
  const world = await harness("pin answer lost")
  try {
    await expect(activateManagedPhoneOverSsh(world.input)).rejects.toThrow(/activation and safe recovery both failed/)
    const ledger = await openMachineEndpointLedger({ stateDirectory: world.input.stateDirectory, installationId })
    expect(routeOf(ledger.entries()[0]!).fingerprint).toBe("b".repeat(32))
    expect(routeOf(ledger.entries()[0]!).phoneActivationPending).toBe(true)
    expect(world.calls).not.toContain("release clients")
    expect(world.state().fenced).toBe(true)
  } finally { await world.cleanup() }
})

test("a pending clear that committed but lost its answer never releases the uncertain epoch", async () => {
  const world = await harness("pending clear answer lost")
  try {
    await expect(activateManagedPhoneOverSsh(world.input)).rejects.toThrow(/activation and safe recovery both failed/)
    const ledger = await openMachineEndpointLedger({ stateDirectory: world.input.stateDirectory, installationId })
    expect(ledger.entries()[0]!.route.phoneActivationPending).toBeUndefined()
    expect(world.calls).not.toContain("release clients")
    expect(world.state().fenced).toBe(true)
  } finally { await world.cleanup() }
})

test("post-clear normal-route failure reports no success and keeps the durable pin and client fence", async () => {
  const world = await harness("normal binding")
  try {
    await expect(activateManagedPhoneOverSsh(world.input)).rejects.toThrow("normal binding unavailable")
    const ledger = await openMachineEndpointLedger({ stateDirectory: world.input.stateDirectory, installationId })
    expect(routeOf(ledger.entries()[0]!).fingerprint).toBe("b".repeat(32))
    expect(world.calls).not.toContain("release clients")
    expect(world.state()).toEqual({ marker: false, phoneFiles: true, fenced: true, stopped: false })
    expect(await machinePhoneCatalog({ installationId, relayUrl: "wss://relay.example",
      intents: ledger.entries(), bindingFor: async () => undefined })).toEqual([])
  } finally { await world.cleanup() }
})

test("a pending pinned machine with no marker re-proves exact standing files without replaying publication", async () => {
  const world = await harness("normal binding")
  try {
    await expect(activateManagedPhoneOverSsh(world.input)).rejects.toThrow("normal binding unavailable")
    const published = world.calls.filter(call => call === "publish marker" || call === "publish projection")
    world.allowNormalBinding()
    const normal = await activateManagedPhoneOverSsh(world.input)
    expect(normal.daemonInstanceId).toBe("normal-daemon")
    expect(world.calls.filter(call => call === "publish marker" || call === "publish projection")).toEqual(published)
    expect(world.calls).toContain("prove exact standing phone files")
    const ledger = await openMachineEndpointLedger({ stateDirectory: world.input.stateDirectory, installationId })
    expect(ledger.entries()[0]!.route.phoneActivationPending).toBeUndefined()
    expect(world.state()).toEqual({ marker: false, phoneFiles: true, fenced: false, stopped: false })
  } finally { await world.cleanup() }
})

test("a pending machine without a pin fences before examining partial remote phone files", async () => {
  const world = await harness()
  try {
    await world.seedPendingWithoutPin()
    world.setPartialPhoneFiles()
    await expect(activateManagedPhoneOverSsh(world.input)).rejects.toThrow(/activation command was refused/)
    expect(world.calls.indexOf("fence clients")).toBeLessThan(world.calls.indexOf("inert files absent"))
    expect(world.calls).not.toContain("publish marker")
    expect(world.state()).toEqual({ marker: false, phoneFiles: true, fenced: true, stopped: false })
  } finally { await world.cleanup() }
})

test("phone-off setup may retreat an unpinned pending machine only after exact inert remote proof", async () => {
  const stateDirectory = await mkdtemp("/tmp/tend-pending-phone-retreat-")
  const runtime = createDaemonRuntime()
  const homeFile = gatewayDocumentAt(stateDirectory)
  await homeFile.save({ enabled: false, port: 7420, devices: [], grantRevision: 0,
    home: { id: installationId } })
  const ledger = await openMachineEndpointLedger({ stateDirectory, installationId })
  await ledger.ensure(machineId)
  await ledger.recordRoute(machineId, devboxRoute)
  await ledger.markPhoneActivationPending(machineId)
  const transitionGate = createManagedPhoneTransitionGate({ scope: runtime.scope("services") })
  const service = createRemoteUserServicePlan({ remoteUid: String(process.getuid!()), remoteHome: "/home/brian", machineId })
  const calls: string[] = []
  let partialFiles = false, marker = false, fenced = false
  const connection = { id: machineId, runRemote: async (argv: readonly string[]) => {
    if (argv === service.lifecycle.stop) { calls.push("stop persistent"); return { exitCode: 0, stdout: "", stderr: "" } }
    if (argv === service.lifecycle.start) { calls.push("start persistent"); return { exitCode: 0, stdout: "", stderr: "" } }
    if (argv.at(-1) === "prepare") { calls.push("files absent"); return { exitCode: partialFiles ? 1 : 0,
      stdout: partialFiles ? "" : "managed-phone-inert-v1\n", stderr: "" } }
    if (argv[2] === "inert-binding") { calls.push("phone inert"); return { exitCode: 0, stdout: "inert-v1\n", stderr: "" } }
    if (argv[0] === "/bin/sh" && argv.includes("tend-phone-recovery-read")) {
      calls.push("marker absent"); return { exitCode: 0,
        stdout: marker ? "present-v1\nnot expected" : "missing-v1\n", stderr: "" }
    }
    throw new Error(`Unexpected SSH command: ${argv.join(" ")}`)
  } } as unknown as SshConnection
  const input = { connection, service, stateDirectory, transitionGate,
    fenceManagedClient: async () => { calls.push("fence"); fenced = true; return {} as ManagedClientFence },
    restoreManagedClient: async () => { calls.push("release"); fenced = false },
    operations: { provePersistentStopped: async () => { calls.push("persistent stopped") },
      observePersistent: async () => { calls.push("persistent exact"); return { mainPid: "42",
        activeIdentity: { runtimeDigest, runtimeBytes: 100, bundleDigest, bundleBytes: 100 },
        health: { buildId: "test", generation } } } },
  }
  try {
    partialFiles = true
    await expect(retreatPendingManagedPhoneOverSsh(input)).rejects.toThrow()
    expect(calls).toEqual(["fence", "marker absent", "stop persistent", "persistent stopped", "files absent"])
    expect(fenced).toBe(true)
    expect(routeOf(ledger.entries()[0]!).phoneActivationPending).toBe(true)
    calls.length = 0
    partialFiles = false
    marker = true
    await expect(retreatPendingManagedPhoneOverSsh(input)).rejects.toThrow()
    expect(calls).toEqual(["fence", "marker absent"])
    expect(routeOf(ledger.entries()[0]!).phoneActivationPending).toBe(true)
    calls.length = 0
    marker = false
    await retreatPendingManagedPhoneOverSsh(input)
    expect(calls).toEqual(["fence", "marker absent", "stop persistent", "persistent stopped", "files absent", "start persistent",
      "persistent exact", "phone inert", "release"])
    expect(fenced).toBe(false)
    const reopened = await openMachineEndpointLedger({ stateDirectory, installationId })
    expect(routeOf(reopened.entries()[0]!).phoneActivationPending).toBeUndefined()
  } finally { await runtime.dispose(); await rm(stateDirectory, { recursive: true, force: true }) }
})


test("first activation joins the current grant ACK under the home lease before fencing or publishing phone files", async () => {
  const world = await harness()
  try {
    await activateManagedPhoneOverSsh({ ...world.input, synchronizeGrants: async signal => {
      expect(signal.aborted).toBe(false)
      world.calls.push("durable machine grants")
    } })
    expect(world.calls.indexOf("durable machine grants")).toBeLessThan(world.calls.indexOf("fence clients"))
    expect(world.calls.indexOf("durable machine grants")).toBeLessThan(world.calls.indexOf("publish marker"))
  } finally { await world.cleanup() }
})

test("an unacknowledged grant revision publishes no phone marker or route", async () => {
  const world = await harness()
  try {
    await expect(activateManagedPhoneOverSsh({ ...world.input, synchronizeGrants: async () => { throw new Error("grant ACK pending") } })).rejects.toThrow(/grant ACK pending/)
    expect(world.calls).not.toContain("fence clients")
    expect(world.calls).not.toContain("publish marker")
    expect(world.calls).not.toContain("publish credential")
    expect(world.calls).not.toContain("mint endpoint key")
  } finally { await world.cleanup() }
})

test("a phone checking in while the machine deploys does not refuse its activation, and the projection carries no activity", async () => {
  const world = await harness()
  try {
    const provePersistent = world.input.operations.provePersistent
    let checkedIn = false
    const normal = await activateManagedPhoneOverSsh({ ...world.input, operations: { ...world.input.operations,
      provePersistent: async () => {
        if (!checkedIn) { checkedIn = true; await world.phoneChecksIn() }
        return provePersistent()
      } } })
    expect(checkedIn).toBe(true)
    expect((await gatewayDocumentAt(world.input.stateDirectory).load()).devices[0]!.lastSeenVia).toBe("away")
    expect(normal.daemonInstanceId).toBe("normal-daemon")
    expect(world.publishedFor("managed-phone-activation-v1.intent")).not.toContain("lastSeen")
  } finally { await world.cleanup() }
})

test("a phone unpaired while the machine deploys still refuses its activation", async () => {
  const world = await harness()
  try {
    const provePersistent = world.input.operations.provePersistent
    let revoked = false
    await expect(activateManagedPhoneOverSsh({ ...world.input, operations: { ...world.input.operations,
      provePersistent: async () => {
        if (!revoked) { revoked = true; await world.phoneIsRevoked() }
        return provePersistent()
      } } })).rejects.toThrow("latest differs from expected in devices, grantRevision (removed phone)")
    expect(world.calls).not.toContain("publish marker")
  } finally { await world.cleanup() }
})

test("a home file edited under the lease refuses the projection and names what drifted", async () => {
  const world = await harness()
  try {
    const provePersistentStopped = world.input.operations.provePersistentStopped
    const homeFile = gatewayDocumentAt(world.input.stateDirectory)
    let error: unknown
    await activateManagedPhoneOverSsh({ ...world.input, operations: { ...world.input.operations,
      provePersistentStopped: async () => {
        const standing = await homeFile.load()
        await homeFile.save({ ...standing, devices: [], grantRevision: 1 })
        return provePersistentStopped()
      } } }).catch(caught => { error = caught })
    expect(String((error as Error).message)).toContain("latest differs from expected in devices, grantRevision (removed phone)")
    expect(world.calls).not.toContain("publish projection")
  } finally { await world.cleanup() }
})

test("an activation refused by an unpairing mid-deploy succeeds when retried against the new grants", async () => {
  const world = await harness()
  try {
    const provePersistent = world.input.operations.provePersistent
    let paired = false
    await expect(activateManagedPhoneOverSsh({ ...world.input, operations: { ...world.input.operations,
      provePersistent: async () => {
        if (!paired) { paired = true; await world.phoneIsRevoked() }
        return provePersistent()
      } } })).rejects.toThrow(/phone grants changed/i)
    const normal = await activateManagedPhoneOverSsh(world.input)
    expect(normal.daemonInstanceId).toBe("normal-daemon")
  } finally { await world.cleanup() }
})
