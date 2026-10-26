import { expect, test } from "bun:test"
import { rm } from "node:fs/promises"
import { join } from "node:path"
import { createDaemonRuntime } from "../runtime/daemon-runtime"
import { createMachineEndpointLedgerOwner, type MachineEndpointIntent } from "./machine-endpoint-ledger"
import { createManagedPhoneTransitionGate } from "./managed-phone-transition-gate"
import { createRemoteUserServicePlan } from "./remote-user-service"
import { describeLinuxArtifact } from "./artifact-generation"
import { createHomeMachineGrantSync } from "./home-machine-grant-sync"
import { machineGrantDigest, type MachineGrantProjection } from "./machine-device-grants"
import { reconcileManagedMachinePhone } from "./remote-stations"
import { temporaryDirectories } from "../test-support/temporary-directories"

const temporary = temporaryDirectories()

const machineId = "brian@dev.internal", installationId = "a".repeat(26), fingerprint = "e".repeat(32)
const fingerprintOf = (intent: MachineEndpointIntent | undefined): string | undefined =>
  intent?.route.kind === "recorded" ? intent.route.fingerprint : undefined
const fixture = async (phoneState: "existing" | "inert" = "existing") => {
  const stateDirectory = await temporary.create("tend-phone-controller-")
  const runtime = createDaemonRuntime(), scope = runtime.scope("services")
  const endpointLedgers = createMachineEndpointLedgerOwner({ stateDirectory })
  const ledger = await endpointLedgers.forInstallation(installationId)
  await ledger.ensure(machineId)
  await ledger.recordRoute(machineId, "b".repeat(26))
  let enabled = true, online = true, acknowledge = true, revision = 3, accepted = 0, seal = fingerprint, daemon = "daemon-one", changeDaemon = false
  let confirmed = 0
  const order: string[] = []
  const projection = (): MachineGrantProjection => ({ version: 1, machineId, installationId, revision, grants: [] })
  const receipt = (value: MachineGrantProjection) => ({ version: 1 as const, revision: value.revision, digest: machineGrantDigest(value) })
  const sync = createHomeMachineGrantSync({ projection: async () => projection(),
    send: async value => { order.push("grants"); if (!online) throw new Error("offline"); accepted = value.revision; return receipt(value) },
    status: async () => { if (!online) throw new Error("offline"); return receipt({ ...projection(), revision: accepted }) },
    onConverged: async value => { if (!acknowledge) throw new Error("home ACK uncertain"); confirmed = value.revision },
  })
  const descriptor = describeLinuxArtifact({ runtime: new Uint8Array([1]), runtimeArchive: Bun.gzipSync(new Uint8Array([1])), daemonBundle: new TextEncoder().encode("controller daemon") })
  const prepared = () => ({ service: createRemoteUserServicePlan({ remoteUid: "1000", remoteHome: "/home/brian", machineId }),
    activeIdentity: { runtimeDigest: descriptor.runtime.sha256, runtimeBytes: descriptor.runtime.bytes, bundleDigest: descriptor.daemonBundle.sha256, bundleBytes: descriptor.daemonBundle.bytes },
    artifactDescriptor: descriptor, phoneState })
  const input = { machineId, endpointLedgers, transitionGate: createManagedPhoneTransitionGate({ scope }),
    readHome: async () => ({ enabled, port: 7420, devices: [], home: { id: installationId, secret: "c".repeat(64) } }),
    readRelay: async () => "wss://relay.example/hosts",
    withHomeGrantLease: async <T>(_home: unknown, work: (signal: AbortSignal) => Promise<T>) => { order.push("lease"); try { return await work(new AbortController().signal) } finally { order.push("release") } },
    prepare: async () => { order.push("prepare"); return prepared() }, synchronize: sync.synchronize,
    activate: async (_prepared: ReturnType<typeof prepared>, synchronizeHeld: () => Promise<void>) => { order.push("activate"); await synchronizeHeld(); phoneState = "existing" },
    refreshClient: async () => { order.push("refresh") },
    readBinding: async () => { if (!online) throw new Error("offline"); order.push("binding"); return { version: 1 as const, machineId, installationId, machineRouteId: "b".repeat(26), fingerprint: seal, daemonInstanceId: daemon } },
    probe: async () => { order.push("sealed"); if (changeDaemon) daemon = "daemon-two" },
  }
  return { input, ledger, order, accepted: () => accepted, confirmed: () => confirmed,
    offline: () => { online = false }, online: () => { online = true }, revoke: () => { revision += 1 }, failAck: () => { acknowledge = false },
    off: () => { enabled = false }, changeSeal: () => { seal = "f".repeat(32) }, changeDaemon: () => { changeDaemon = true },
    close: async () => { await runtime.dispose(); await rm(stateDirectory, { recursive: true, force: true }) },
  }
}

test("existing endpoint pin follows exact durable ACK and private/sealed daemon proof", async () => {
  const world = await fixture()
  try {
    expect(await reconcileManagedMachinePhone(world.input)).toBe("ready")
    expect(fingerprintOf(world.ledger.entries()[0])).toBe(fingerprint)
    expect(world.confirmed()).toBe(3)
    expect(world.order).toEqual(["prepare", "lease", "grants", "binding", "sealed", "binding", "release"])
  } finally { await world.close() }
})

test("a failed home ACK exposes no newly verified catalog pin", async () => {
  const world = await fixture()
  try { world.failAck(); await expect(reconcileManagedMachinePhone(world.input)).rejects.toThrow(/durably acknowledged/); expect(fingerprintOf(world.ledger.entries()[0])).toBeUndefined(); expect(world.order).not.toContain("sealed") } finally { await world.close() }
})

test("offline revoke stays pending until reconnect acknowledges the new revision", async () => {
  const world = await fixture()
  try {
    await reconcileManagedMachinePhone(world.input); world.revoke(); world.offline()
    await expect(reconcileManagedMachinePhone(world.input)).rejects.toThrow(/durably acknowledged/)
    expect(world.accepted()).toBe(3); expect(world.confirmed()).toBe(3)
    world.online(); expect(await reconcileManagedMachinePhone(world.input)).toBe("ready"); expect(world.accepted()).toBe(4); expect(world.confirmed()).toBe(4)
  } finally { await world.close() }
})

test("changed saved seal or daemon never replaces the installation pin", async () => {
  for (const change of ["seal", "daemon"] as const) {
    const world = await fixture()
    try { await reconcileManagedMachinePhone(world.input); if (change === "seal") world.changeSeal(); else world.changeDaemon(); await expect(reconcileManagedMachinePhone(world.input)).rejects.toThrow(/changed/); expect(fingerprintOf(world.ledger.entries()[0])).toBe(fingerprint) } finally { await world.close() }
  }
})

test("home-disabled and default inert setup never activate a phone endpoint", async () => {
  const world = await fixture("inert")
  try { expect(await reconcileManagedMachinePhone(world.input)).toBe("inert"); expect(world.order).toEqual(["prepare"]); world.order.length = 0; world.off(); expect(await reconcileManagedMachinePhone({ ...world.input, automaticPhoneActivation: true })).toBe("off"); expect(world.order).toEqual([]) } finally { await world.close() }
})

test("enabled automatic activation converges grants then refreshes and proves the existing route", async () => {
  const world = await fixture("inert")
  try { expect(await reconcileManagedMachinePhone({ ...world.input, automaticPhoneActivation: true, activationCommitted: true })).toBe("ready"); expect(world.order.indexOf("activate")).toBeLessThan(world.order.indexOf("refresh")); expect(world.order.indexOf("grants")).toBeLessThan(world.order.indexOf("refresh")); expect(fingerprintOf(world.ledger.entries()[0])).toBe(fingerprint) } finally { await world.close() }
})

test("ordinary adoption cannot erase a durable pending activation", async () => {
  const world = await fixture()
  try { await world.ledger.markPhoneActivationPending(machineId); await expect(reconcileManagedMachinePhone(world.input)).rejects.toThrow(/not ready/); expect(world.ledger.entries()[0]).toMatchObject({ route: { phoneActivationPending: true } }); expect(fingerprintOf(world.ledger.entries()[0])).toBeUndefined(); expect(world.order).not.toContain("sealed") } finally { await world.close() }
})


test("an uncommitted declaration cannot open an automatic machine phone door", async () => {
  const world = await fixture("inert")
  try { expect(await reconcileManagedMachinePhone({ ...world.input, automaticPhoneActivation: true })).toBe("inert"); expect(world.order).toEqual(["prepare"]); expect(fingerprintOf(world.ledger.entries()[0])).toBeUndefined() } finally { await world.close() }
})
