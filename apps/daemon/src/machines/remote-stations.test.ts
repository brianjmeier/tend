import { carryOwnerWithoutTrees } from "../test-support/carry-hosting"
import { sequentialIds } from "./test-support/sequential-ids"
import type { StationRequest } from "../../../../packages/tend/src/index"
import { realClock, type Clock } from "../runtime/timers"
import { createDaemonLog, daemonLog } from "../runtime/daemon-log"
import { testIds } from "../test-support/ids"
import { beforeEach as beforeRuntime, afterEach as afterRuntime } from "bun:test"
import { UPLOAD_DEADLINE_FLOOR_MS } from "../../../../packages/protocol/src/request-limits"
import { createDaemonRuntime, type DaemonRuntime } from "../runtime/daemon-runtime"
import { testClock } from "../../../../packages/protocol/src/test-clock"
import { createDaemonChannelClient } from "../transport/daemon-channel-client"
import { StreamObjectError } from "../../../../packages/protocol/src/stream-objects"
let runtime: DaemonRuntime
let expectedRuntimeFailure: unknown
beforeRuntime(() => { runtime = createDaemonRuntime(); expectedRuntimeFailure = undefined })
afterRuntime(async () => {
  if (expectedRuntimeFailure === undefined) await runtime.dispose()
  else {
    const error = await runtime.dispose().then(() => undefined, error => error)
    expect(error).toBeInstanceOf(AggregateError)
    expect(error.errors).toContain(expectedRuntimeFailure)
  }
})
import { describe, expect, test } from "bun:test"
import { createHash } from "node:crypto"
import { nodeCarryFilesystem, startRemoteHostingController } from "./remote-hosting"
import {
  chmod,
  mkdir,
  mkdtemp,
  rm,
  symlink,
  readFile,
  writeFile,
} from "node:fs/promises"
import { tmpdir } from "node:os"
import { readFileSync } from "node:fs"
import { join } from "node:path"

import {
  DaemonStreamCleanupError,
  type DaemonChannelClient,
} from "../transport/daemon-channel-client"
import {
  StationSourceFailure,
  type StationTransferFile,
  type StationTransferSnapshot,
} from "../stations/station-discovery"
import { carriedTreeDigest, fingerprintCarriedTree, sha256Hex, nodeCarriedFiles } from "../stations/carried-tree"
import { digestEncodedStationTransferFiles } from "../stations/station-transfer"
import { TransferNotHeld } from "../../../../packages/protocol/src/station-refusals"
import { bootTestHosting, collectTestTransferFiles, collectTestTransferSnapshot, testFingerprinter } from "../test-support/test-daemon"
import type { RemoteMachineHandle, RemoteMachineGateway } from "./remote-stations"
import type { RemoteStationInput } from "./remote-station-types"
import {
  createPackagedLinuxArtifactDescriptorReader,
  createRemoteStationCoordinator,
  createPackagedPhoneProbeBundleReader,
  createSshMachineGateway,
  forwardTransportOver,
  readPackagedArtifact,
} from "./remote-stations"
import type {
  SshCommandResult,
  SshProcess,
  SshProcessRunner,
} from "./machine-ssh"
import {
  deriveArtifactGeneration,
  describeLinuxArtifact,
  encodeLinuxArtifactDescriptor,
  LINUX_ARTIFACT_DESCRIPTOR_MAX_BYTES,
} from "./artifact-generation"
import { openRemoteOwnershipLedger } from "./remote-ownership"
import type { RemoteStationOwnership } from "./remote-ownership-format"
import { MachineUnavailable, PublicationAuthorityBusy } from "./machine-failures"
import type { Convergence } from "./machine-provisioner"
import { createSnapshotMerger, type SnapshotSource } from "../../../../packages/protocol/src/snapshot-merge"
import type { WireStation, WireSnapshot } from "../state/state-document"
import { TEND_BUILD_ID } from "../../../../packages/protocol/src/wire-vocabulary"
import { decodePublicationProvision, type PublicationProvision } from "./remote-source-publication-protocol"
import { gatewayDocumentAt } from "../phone/phone-gateway"
import { createMachineEndpointLedgerOwner, openMachineEndpointLedger } from "./machine-endpoint-ledger"
import { createRemoteUserServicePlanAtRung, remoteUserServiceUnitIdentity } from "./remote-user-service"
import { MACHINE_GRANT_PATH, machineGrantDigest, type MachineGrantReceipt } from "./machine-device-grants"
import { MACHINE_SEAL_BINDING_PATH } from "./machine-endpoint"
import { createManagedPhoneActivationIntent } from "./managed-phone-activation-intent"
import { PHONE_PENDING_REMINDER_MS } from "./phone-reconcile-retry"

const savedPinOf = (entry: { route: { kind: string; fingerprint?: string } } | undefined): string | undefined =>
  entry?.route.kind === "recorded" ? entry.route.fingerprint : undefined
const activationPendingOf = (entry: { route: { kind: string; phoneActivationPending?: true } } | undefined): true | undefined =>
  entry?.route.kind === "recorded" ? entry.route.phoneActivationPending : undefined

for (const failureAt of ["sync", "activate"] as const) for (const publicationSync of [true, false] as const) test(`unavailable host.${failureAt} with publication=${publicationSync} has the expected outcome`, async () => {
  const machineId = "brian@dev.internal"
  let syncs = 0, activations = 0
  const client: DaemonChannelClient = {
    openConversationStream: async () => { throw new Error("unused") },
    rpc: async (method, raw) => {
      const input = raw as Record<string, unknown>
      if (method === "host.sync") {
        syncs++
        if (failureAt === "sync") throw new MachineUnavailable({ machineId })
        return { fingerprint: input.fingerprint, transferDigest: input.transferDigest, activeFingerprint: null }
      }
      if (method === "host.activate") { activations++; throw new MachineUnavailable({ machineId }) }
      throw new Error("unexpected host call")
    },
    view: async () => "",
    ping: async () => true,
    readSnapshots: async ({ signal }) => { await new Promise<void>(resolve => signal?.aborted ? resolve() : signal?.addEventListener("abort", () => resolve(), { once: true })) },
  }
  const coordinator = createRemoteStationCoordinator({ clock: testClock({ startsAt: 0 }), log: { info: () => {} }, randomId: testIds(0), runtime, carries: carryOwnerWithoutTrees(),
    merger: createSnapshotMerger({ local: empty }),
    gateway: { resolve: async () => ({ id: machineId, label: "DevBox", deployDaemon: async () => client, wrapAttach: command => command }), stop: async () => {} },
    collectFiles: async () => [{ path: "tend.station.ts", contents: Buffer.from("fixture").toString("base64") }],
  })
  const input = { directoryName: "builder", directory: "/stations/builder", stationId: "builder", title: "Builder", host: "dev-brian", terminalId: "fake", carries: [], fingerprint: "a".repeat(64) }
  if (publicationSync) await expect(coordinator.syncStation(input, undefined, true)).rejects.toBeInstanceOf(MachineUnavailable)
  else await expect(coordinator.syncStation(input)).resolves.toBeUndefined()
  expect(syncs).toBe(1)
  expect(activations).toBe(failureAt === "activate" ? 1 : 0)
  await coordinator.stop()
})

test("a burst of re-arms for one reason is one log line; a new reason or a later burst is another", async () => {
  const clock = testClock({ startsAt: 0 })
  const lines: string[] = []
  const coordinator = createRemoteStationCoordinator({ clock, log: { info: line => { lines.push(line) } }, randomId: testIds(0), runtime, carries: carryOwnerWithoutTrees(),
    merger: createSnapshotMerger({ local: empty }),
    gateway: { resolve: async () => { throw new Error("no machine in this fixture") }, stop: async () => {} },
    collectFiles: async () => [],
  })
  coordinator.rearm("sign-in")
  coordinator.rearm("sign-in")
  coordinator.rearm("sign-in")
  coordinator.rearm("wake")
  await clock.advance(1_000)
  coordinator.rearm("wake")
  expect(lines).toEqual([
    "[tend] connections re-armed (sign-in): 0 machine(s) start their redial over.",
    "[tend] connections re-armed (wake): 0 machine(s) start their redial over.",
    "[tend] connections re-armed (wake): 0 machine(s) start their redial over.",
  ])
  await coordinator.stop()
})

for (const publicationSync of [true, false] as const) test(`unavailable coordinator connection with publication=${publicationSync} has the expected outcome`, async () => {
  const machineId = "brian@dev.internal"
  let deployments = 0
  const coordinator = createRemoteStationCoordinator({ clock: testClock({ startsAt: 0 }), log: { info: () => {} }, randomId: testIds(0), runtime, carries: carryOwnerWithoutTrees(),
    merger: createSnapshotMerger({ local: empty }),
    gateway: { resolve: async () => ({ id: machineId, label: "DevBox", deployDaemon: async () => {
      deployments++
      throw new MachineUnavailable({ machineId })
    }, wrapAttach: command => command }), stop: async () => {} },
    collectFiles: async () => [{ path: "tend.station.ts", contents: Buffer.from("fixture").toString("base64") }],
  })
  const input = { directoryName: "builder", directory: "/stations/builder", stationId: "builder", title: "Builder", host: "dev-brian", terminalId: "fake", carries: [], fingerprint: "a".repeat(64) }
  if (publicationSync) await expect(coordinator.syncStation(input, undefined, true)).rejects.toBeInstanceOf(MachineUnavailable)
  else await expect(coordinator.syncStation(input)).resolves.toBeUndefined()
  expect(deployments).toBe(1)
  await coordinator.stop()
})

for (const publicationSync of [true, false] as const) test(`unavailable confirmed host.activate with publication=${publicationSync} has the expected outcome`, async () => {
  const machineId = "brian@dev.internal"
  let activations = 0
  const client: DaemonChannelClient = {
    openConversationStream: async () => { throw new Error("unused") },
    rpc: async (method, raw) => {
      const input = raw as Record<string, unknown>
      if (method === "host.sync") return { fingerprint: input.fingerprint, transferDigest: input.transferDigest, activeFingerprint: null }
      if (method === "host.activate") {
        activations++
        if (activations === 2) throw new MachineUnavailable({ machineId })
        return { fingerprint: input.fingerprint, transferDigest: input.transferDigest, revision: 1 }
      }
      throw new Error("unexpected host call")
    },
    view: async () => "",
    ping: async () => true,
    readSnapshots: async ({ signal }) => { await new Promise<void>(resolve => signal?.aborted ? resolve() : signal?.addEventListener("abort", () => resolve(), { once: true })) },
  }
  const coordinator = createRemoteStationCoordinator({ clock: testClock({ startsAt: 0 }), log: { info: () => {} }, randomId: testIds(0), runtime, carries: carryOwnerWithoutTrees(),
    merger: createSnapshotMerger({ local: empty }),
    gateway: { resolve: async () => ({ id: machineId, label: "DevBox", deployDaemon: async () => client, wrapAttach: command => command }), stop: async () => {} },
    collectFiles: async () => [{ path: "tend.station.ts", contents: Buffer.from("fixture").toString("base64") }],
  })
  const input = { directoryName: "builder", directory: "/stations/builder", stationId: "builder", title: "Builder", host: "dev-brian", terminalId: "fake", carries: [], fingerprint: "a".repeat(64) }
  await coordinator.syncStation(input)
  const reread = { ...input, history: [] }
  if (publicationSync) await expect(coordinator.syncStation(reread, undefined, true)).rejects.toBeInstanceOf(MachineUnavailable)
  else await expect(coordinator.syncStation(reread)).resolves.toBeUndefined()
  expect(activations).toBe(2)
  await coordinator.stop()
})

test("publication deployment binds each active generation and returns the actual retained host receipt", async () => {
  const provisions: unknown[] = [], requests: Record<string, unknown>[] = []
  const peer = "brian@dev.internal", fingerprint = "a".repeat(64)
  const provision = decodePublicationProvision({ credential: "b".repeat(64), grant: { ownerId: "c".repeat(64), grantId: "d".repeat(64),
    peerMachineId: peer, stationId: "builder", generation: fingerprint, sourceRoot: "/", destinationScope: { kind: "stations-root-children" }, operations: ["create", "replace"] } })
  let retained: unknown
  const client: DaemonChannelClient = {
    openConversationStream: async () => { throw new Error("unused") },
    rpc: async (method, raw) => {
      const input = raw as Record<string, unknown>; requests.push(input)
      if (method === "host.sync") return { fingerprint: input.fingerprint, transferDigest: input.transferDigest, activeFingerprint: null }
      if (input.acknowledgeAnswer) return retained
      provisions.push(input.publication)
      const receipt = { fingerprint: input.fingerprint, transferDigest: input.transferDigest, revision: 41 }
      if (!input.publicationReceipt) return receipt
      return retained = { ...receipt, machine: peer, viewStatus: "failed" }
    },
    view: async () => "",
    ping: async () => true,
    readSnapshots: async ({ signal }) => { await new Promise<void>(resolve => signal?.aborted ? resolve() : signal?.addEventListener("abort", () => resolve(), { once: true })) },
  }
  const coordinator = createRemoteStationCoordinator({ clock: testClock({ startsAt: 0 }), log: { info: () => {} }, randomId: testIds(0), runtime, carries: carryOwnerWithoutTrees(), merger: createSnapshotMerger({ local: empty }),
    gateway: { resolve: async () => ({ id: peer, label: "DevBox", deployDaemon: async () => client, wrapAttach: command => command }), stop: async () => {} },
    collectFiles: async () => [{ path: "tend.station.ts", contents: Buffer.from("fixture").toString("base64") }],
    issuePublication: async (machine, station, generation) => { expect([machine, station, generation]).toEqual([peer, "builder", fingerprint]); return provision },
  })
  const declaration = { directoryName: "builder", directory: "/stations/builder", stationId: "builder", title: "Builder", host: "dev-brian", terminalId: "fake", carries: [], fingerprint }
  await coordinator.syncStation(declaration)
  await coordinator.syncStation(declaration)
  expect(provisions).toEqual([provision])
  await expect(coordinator.publicationReceipt("builder", fingerprint, "publication-proof")).resolves.toEqual({ fingerprint, revision: 41, machine: peer, viewStatus: "failed" })
  expect(requests.at(-2)).toMatchObject({ publicationReceipt: true, publication: provision, invocationId: "publication-proof", retainAnswer: true })
  expect(requests.at(-1)).toEqual({ invocationId: "publication-proof", acknowledgeAnswer: true })
  await coordinator.retirePublication("builder")
  expect(coordinator.ownershipForSource("builder")).toBeUndefined()
  expect(coordinator.publicationOwnershipForSource("builder")).toEqual({ stationId: "builder", sourceDirectory: "/stations/builder", machineId: peer, fingerprint, host: "dev-brian" })
  const count = requests.length
  await coordinator.retirePublication("builder")
  expect(requests).toHaveLength(count)
})

test("publication authority gate holds coordinator admission and is joined by shutdown", async () => {
  const entered = Promise.withResolvers<void>(), release = Promise.withResolvers<void>()
  const coordinator = createRemoteStationCoordinator({ clock: testClock({ startsAt: 0 }), log: { info: () => {} }, randomId: testIds(0), runtime, carries: carryOwnerWithoutTrees(), merger: createSnapshotMerger({ local: empty }),
    gateway: { resolve: async () => { throw new Error("unused") }, stop: async () => {} }, collectFiles: async () => [] })
  const gated = coordinator.withPublicationAuthorityGate("brian@dev.internal", async references => {
    expect(references).toEqual([]); entered.resolve(); await release.promise
  })
  await entered.promise
  await expect(coordinator.syncStation({ directoryName: "held", directory: "/held", stationId: "held", title: "Held",
    host: "dev", terminalId: "fake", carries: [], fingerprint: "a".repeat(64) })).rejects.toBeInstanceOf(PublicationAuthorityBusy)
  let stopped = false
  const closing = coordinator.stop().then(() => { stopped = true })
  await Promise.resolve(); expect(stopped).toBe(false)
  release.resolve(); await gated; await closing
  expect(stopped).toBe(true)
})

const empty: SnapshotSource = {
  current: () => ({ revision: 0, homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] }, tendy: { kind: "none" as const } }, gardens: [], stations: [] }),
  subscribe: () => () => {},
}

for (const restarted of [false, true]) test(`a confirmed station receives newly available source metadata after restart=${restarted}`, async () => {
  const bytes = Buffer.from("fixture")
  const files = [{ path: "tend.station.ts", contents: bytes.toString("base64") }]
  const source = { destinationName: "workers", sourceDigest: digestEncodedStationTransferFiles(files),
    manifest: { version: 1 as const, files: [{ path: "tend.station.ts", byteLength: bytes.byteLength,
      sha256: new Bun.CryptoHasher("sha256").update(bytes).digest("hex") }] } }
  let retainedSource: unknown
  let durableEntries: readonly RemoteStationOwnership[] = []
  let activeFingerprint: string | null = null
  const calls: string[] = []
  const client: DaemonChannelClient = {
    openConversationStream: async () => { throw new Error("unused") },
    rpc: async (method, input) => {
      calls.push(method)
      if (method === "host.sync") {
        if (input.source !== undefined) retainedSource = input.source
        return { fingerprint: input.fingerprint, transferDigest: input.transferDigest, activeFingerprint }
      }
      if (method === "host.activate") {
        activeFingerprint = input.fingerprint as string
        return { fingerprint: input.fingerprint, transferDigest: input.transferDigest, revision: 1 }
      }
      throw new Error(`unexpected ${method}`)
    },
    view: async () => "",
    ping: async () => true,
    readSnapshots: async ({ signal }) => {
      await new Promise<void>(resolve => signal?.aborted ? resolve() : signal?.addEventListener("abort", () => resolve(), { once: true }))
    },
  }
  const open = () => createRemoteStationCoordinator({ clock: testClock({ startsAt: 0 }), log: { info: () => {} }, randomId: testIds(0), runtime, carries: carryOwnerWithoutTrees(),
    merger: createSnapshotMerger({ local: empty }),
    gateway: { resolve: async () => ({ id: "brian@dev.internal", label: "Devbox", deployDaemon: async () => client, wrapAttach: command => command }), stop: async () => {} },
    collectFiles: async () => files,
    stateDirectory: "/unused-source-metadata-ledger",
    openOwnershipLedger: async () => ({ entries: durableEntries, retained: new Map(), retain: async () => {}, replace: async entries => { durableEntries = entries.map(entry => ({ ...entry })) } }),
  })
  let coordinator = open()
  const input = { directoryName: "workers", directory: "/fixture/workers", stationId: "workers", title: "Workers", host: "dev-brian", terminalId: "fake", carries: [], fingerprint: "a".repeat(64) }
  try {
    await coordinator.syncStation(input)
    expect(retainedSource).toBeUndefined()
    expect(durableEntries[0]?.confirmed).toBe(true)
    if (restarted) { await coordinator.stop(); coordinator = open() }
    calls.length = 0
    await coordinator.syncStation({ ...input, source })
    expect(retainedSource).toEqual(source)
    expect(calls).toContain("host.sync")
    expect<string | null>(activeFingerprint).toBe(input.fingerprint)
  } finally { await coordinator.stop() }
})

const remoteStation = (id: string, title: string, machine: string): WireStation => ({
  id, title, updatedRevision: 0, draw: null, childRoles: [], view: null, frame: null,
  sessions: [{     id: `${id}-session`, callsign: `called-${id}`, identityRevision: 0, displayName: title, alive: true, machine, terminal: "fake",
    mail: { revision: 0, count: 0 }, card: { station: null, agent: null }, board: { template: { id: "garden", regions: [] }, proposals: [] },
  }],
})

const sshAnswer = (exitCode: number, stdout = ""): SshCommandResult => ({
  exitCode,
  stdout,
  stderr: "",
})

const carriedGateway = (options: {
  readonly runner: SshProcessRunner
  readonly runtimeDirectory: string
  readonly sleep?: (milliseconds: number) => Promise<void>
}) =>
  createSshMachineGateway({ leaseOpen: () => false, randomId: sequentialIds(), environment: {}, now: testClock({ startsAt: 0 }).now,
    timers: testClock({ startsAt: 0 }).timers,
    runtime,
    linuxRuntimePath: "/carried/runtime.gz",
    linuxDaemonBundlePath: "/carried/daemon.mjs",
    linuxArtifactDescriptorPath: "/carried/artifact.json",
    uid: process.getuid?.() ?? 0,
    ...options,
  })

/** Exercise the real gateway, pool, provisioner, admission and private client.
 * The runner supplies an already-owned persistent unit's exact protocol facts;
 * its forwards terminate at a disposable private HTTP fixture, never SSH. */
const privatePhoneGatewayFixture = async (phoneState: "existing" | "inert", clock: Clock) => {
  const directory = await mkdtemp("/tmp/tend-private-phone-gateway-")
  const stateDirectory = join(directory, "state")
  await mkdir(stateDirectory, { mode: 0o700 })
  const machineId = "brian@dev.internal", installationId = "a".repeat(26)
  const service = createRemoteUserServicePlanAtRung({ remoteUid: "1000", remoteHome: "/home/brian", machineId }, "current")
  const unit = remoteUserServiceUnitIdentity(service)
  const bytes = new Uint8Array([1]), archive = Bun.gzipSync(bytes), bundle = new TextEncoder().encode("private owned daemon")
  const probe = new TextEncoder().encode("private phone probe")
  const descriptor = describeLinuxArtifact({ runtime: bytes, runtimeArchive: archive, daemonBundle: bundle, phoneProbeBundle: probe })
  const generation = deriveArtifactGeneration(descriptor.runtime.sha256, descriptor.daemonBundle.sha256)
  const artifactPath = join(directory, "artifact.json"), runtimePath = join(directory, "runtime.gz"), bundlePath = join(directory, "tend-daemon-linux-x64.mjs")
  await Promise.all([writeFile(artifactPath, encodeLinuxArtifactDescriptor(descriptor), { mode: 0o600 }),
    writeFile(runtimePath, archive, { mode: 0o600 }), writeFile(bundlePath, bundle, { mode: 0o600 }),
    writeFile(join(directory, "tend-phone-probe-linux-x64.mjs"), probe, { mode: 0o600 })])
  const home = { enabled: true, port: 7420, devices: [], grantRevision: 0, home: { id: installationId, secret: "d".repeat(64) }, relayUrl: "ws://127.0.0.1:1/hosts" }
  await gatewayDocumentAt(stateDirectory).save(home)
  const endpointLedgers = createMachineEndpointLedgerOwner({ stateDirectory })
  const ledger = await endpointLedgers.forInstallation(installationId)
  await ledger.ensure(machineId)
  await ledger.recordRoute(machineId, "b".repeat(26))
  const fingerprint = "e".repeat(32)
  if (phoneState === "existing") await ledger.confirmBinding({ version: 1, machineId, installationId, machineRouteId: "b".repeat(26), fingerprint, daemonInstanceId: "daemon-owned" })
  const calls: string[] = [], servers: ReturnType<typeof Bun.serve>[] = []
  const finishers = new Set<() => void>()
  let receipt: MachineGrantReceipt | undefined, active = true, pid = 4242, lockHeld = false
  let allowActivation = true, leaseTurns = 0, failStop = false
  let marker: string | undefined, endpointKey: "standing" | "retired" = "standing"
  let stoppedReply: ReturnType<typeof Promise.withResolvers<void>> | undefined
  let stoppedStarted: ReturnType<typeof Promise.withResolvers<void>> | undefined
  let rpcReply: ReturnType<typeof Promise.withResolvers<Response>> | undefined
  let rpcStarted: ReturnType<typeof Promise.withResolvers<void>> | undefined
  let rpcSignal: AbortSignal | undefined
  const publicStarted = Promise.withResolvers<void>(), publicAbort = Promise.withResolvers<void>(), publicReply = Promise.withResolvers<void>()
  const bindingRead = Promise.withResolvers<void>()
  const homeLeaseAbort = new AbortController()
  let publicCalls = 0, grantCalls = 0
  let publicAnswers = false
  const health = () => ({ protocolVersion: 1, daemonInstanceId: `daemon-${pid}`, buildId: TEND_BUILD_ID, artifactGeneration: generation, status: "ready" })
  const words = (text: string): string[] => {
    const result: string[] = []; let current = "", quote: string | undefined, started = false
    for (let i = 0; i < text.length; i++) {
      const c = text[i]!
      if (quote === "'") { if (c === "'") quote = undefined; else current += c }
      else if (c === "\\") { current += text[++i]!; started = true }
      else if (quote === '"') { if (c === '"') quote = undefined; else current += c }
      else if (c === "'" || c === '"') { quote = c; started = true }
      else if (/\s/.test(c)) { if (started) result.push(current); current = ""; started = false }
      else { current += c; started = true }
    }
    if (started) result.push(current)
    expect(quote).toBeUndefined()
    let command = result
    for (;;) {
      if (command[3] === "tend-user-command") command = command.slice(4)
      else if (command[3] === "tend-transaction-command") command = command.slice(10)
      else break
    }
    return command
  }
  const serve = (socket: string) => {
    const server = Bun.serve({ unix: socket, fetch: async request => {
      const path = new URL(request.url).pathname
      if (path === "/v1/health") return Response.json(health())
      if (path === MACHINE_GRANT_PATH) {
        grantCalls++
        if (request.method === "POST") { const projection = await request.json(); receipt = { version: 1, revision: projection.revision, digest: machineGrantDigest(projection) } }
        return receipt === undefined ? new Response(null, { status: 403 }) : Response.json(receipt)
      }
      if (path === MACHINE_SEAL_BINDING_PATH) { bindingRead.resolve(); return Response.json({ ...await request.json(), fingerprint, daemonInstanceId: health().daemonInstanceId }) }
      if (path === "/v1/board/stream") {
        const identity = { protocolVersion: 1, daemonInstanceId: health().daemonInstanceId, streamId: "fixture-stream" }
        return new Response([ { ...identity, sequence: 0, type: "hello", buildId: TEND_BUILD_ID, artifactGeneration: generation },
          { ...identity, sequence: 1, type: "status", status: "ready" },
          { ...identity, sequence: 2, type: "snapshot", snapshot: { revision: 1, homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] }, tendy: { kind: "none" as const } }, gardens: [], stations: [] } },
        ].map(line => JSON.stringify(line) + "\n").join(""), { headers: { "content-type": "application/x-ndjson" } })
      }
      if (path.startsWith("/v1/rpc/")) {
        if (rpcReply !== undefined) { rpcSignal = request.signal; rpcStarted!.resolve(); return rpcReply.promise }
        return Response.json({ owned: true })
      }
      return new Response(null, { status: 404 })
    } })
    servers.push(server)
    return server
  }
  const runner: SshProcessRunner = {
    run: async argv => {
      if (argv[1] === "-G") return sshAnswer(0, "hostname dev.internal\nuser brian\n")
      const operation = argv.includes("-O") ? argv[argv.indexOf("-O") + 1] : undefined
      if (operation === "forward") { const socket = argv[argv.indexOf("-L") + 1]!.split(":")[0]!; serve(socket); await chmod(socket, 0o600); return sshAnswer(0) }
      if (operation !== undefined) return sshAnswer(0)
      const command = words(argv.at(-1)!)
      const label = command[3] ?? command[0]!
      calls.push(command[2] === "phone-files" ? `phone-files:${command[5]}` : label)
      if (command[0] === "uname") return sshAnswer(0, command[1] === "-s" ? "Linux\n" : "x86_64\n")
      if (command[0] === "id") return sshAnswer(0, "1000\n")
      if (label === "tend-user-home-probe") return sshAnswer(0, "brian:x:1000:1000:Brian:/home/brian:/bin/bash\n")
      if (label === "tend-user-environment-probe") return sshAnswer(0, "tend-user-environment-ready\n")
      if (label === "tend-remote-state-authority") return sshAnswer(0, "persistent-v1\n")
      if (label === "tend-phone-recovery-read") return sshAnswer(0, marker === undefined ? "missing-v1\n" : `present-v1\n${marker}`)
      if (label === "tend-managed-fresh-intent") return sshAnswer(0, "missing-v1\n")
      if (label === "tend-recovery-endpoint-key") return sshAnswer(0, endpointKey === "standing" ? `endpoint-key-v1 ${"b".repeat(26)}\n` : "endpoint-key-absent-v1\n")
      if (command[2] === "endpoint-key") return endpointKey === "standing" ? sshAnswer(0, `endpoint-key-v1 ${"b".repeat(26)}\n`) : sshAnswer(1)
      if (command[2] === "activation-intent" && command[3] === "observe") return marker === undefined ? sshAnswer(1) : sshAnswer(0, "present-v1\n")
      if (command[2] === "activation-intent" && command[3] === "clear") { marker = undefined; return sshAnswer(0, "cleared-v1\n") }
      if (command[2] === "recovery-drain") return sshAnswer(0, "transient-inert-v1\n")
      if (command[2] === "phone-files" && command[5] === "check") return sshAnswer(0, "managed-phone-restorable-v1\n")
      if (label === "tend-lock-inspect") return sshAnswer(0, lockHeld ? "mine\n" : "missing\n")
      if (label === "tend-lock-holder-inspect") return sshAnswer(0, lockHeld ? "present\n" : "missing\n")
      if (label === "tend-previous-build-orphans") return sshAnswer(0, "previous-build-orphans-cleared-v1\n")
      if (label === "tend-recovery-previous-inspect") return sshAnswer(0, "no-previous\n")
      if (label === "tend-recover") return sshAnswer(0, "valid\n")
      if (label === "tend-user-service-unit-proof") return sshAnswer(0, `${unit.digest} ${unit.bytes}\n`)
      if (label === "tend-active-generation-proof") return sshAnswer(0, `active-generation-v1\nruntime ${descriptor.runtime.sha256} ${descriptor.runtime.bytes}\ndaemon ${descriptor.daemonBundle.sha256} ${descriptor.daemonBundle.bytes}\n`)
      if (label === "tend-persistent-active-custody") return sshAnswer(0, `persistent-active-custody-v1\nactive-runtime ${descriptor.runtime.sha256} ${descriptor.runtime.bytes}\nactive-daemon ${descriptor.daemonBundle.sha256} ${descriptor.daemonBundle.bytes}\nstart-intent none\nprevious none\n`)
      if (command.includes("--property=UnitFileState,LoadState,FragmentPath,DropInPaths,NeedDaemonReload,ActiveState,SubState,MainPID")) return sshAnswer(0, `UnitFileState=enabled\nLoadState=loaded\nFragmentPath=/home/brian/.config/systemd/user/dev.michiadas.tend.daemon.service\nDropInPaths=\nNeedDaemonReload=no\nActiveState=${active ? "active" : "inactive"}\nSubState=${active ? "running" : "dead"}\nMainPID=${active ? pid : 0}\n`)
      if (command[0] === "loginctl") return sshAnswer(0, "yes\n")
      if (command[0] === "curl") return active ? sshAnswer(0, JSON.stringify(health()) + "\n200\n") : sshAnswer(7)
      if (label === "tend-maintenance-private-file-state") return sshAnswer(0, "matching-v1\n")
      if (command[2] === "retire-pre-cutover-phone-files") return sshAnswer(0, "managed-phone-current-v1\n")
      if (command[2] === "phone-files") return phoneState === "existing" ? sshAnswer(1) : sshAnswer(0, "managed-phone-inert-v1\n")
      if (command[2] === "inert-binding") return sshAnswer(0, "inert-v1\n")
      if (command[2] === "probe-artifact") return sshAnswer(0, "tend-phone-probe-artifact-v1\n")
      if (command[2] === "existing-phone-route") return sshAnswer(0, `existing-phone-route-proved-v1 ${fingerprint}\n`)
      if (command.includes("systemctl") && command.includes("stop")) {
        calls.push("service-stop")
        if (stoppedReply !== undefined) { stoppedStarted!.resolve(); await stoppedReply.promise; stoppedReply = undefined }
        if (failStop) { failStop = false; return sshAnswer(1) }
        active = false; return sshAnswer(0)
      }
      if (command.includes("systemctl") && command.includes("start")) { active = true; pid++; return sshAnswer(0) }
      return sshAnswer(0)
    },
    spawn: (argv, options) => {
      const complete = Promise.withResolvers<number>()
      if (options?.holdStdinOpen) lockHeld = true
      const control = options?.holdStdinOpen ? undefined : argv.includes("-S") ? argv[argv.indexOf("-S") + 1] : undefined
      const server = control === undefined ? undefined : serve(control)
      if (control !== undefined) void chmod(control, 0o600)
      const finish = () => { if (options?.holdStdinOpen) lockHeld = false; if (server !== undefined) void server.stop(true); complete.resolve(0); finishers.delete(finish) }
      finishers.add(finish)
      return { exited: complete.promise, kill: finish, releaseStdin: finish }
    },
  }
  const gateway = createSshMachineGateway({ leaseOpen: () => false, randomId: sequentialIds(), environment: {}, runtime, timers: clock, now: clock.now, runner,
    uid: process.getuid?.() ?? 0, runtimeDirectory: join(directory, "ssh"), stateDirectory, endpointLedgers,
    linuxRuntimePath: runtimePath, linuxDaemonBundlePath: bundlePath, linuxArtifactDescriptorPath: artifactPath,
    automaticPhoneActivation: true, canActivateMachinePhone: () => allowActivation,
    probePhoneEndpoint: async input => { publicCalls++; publicStarted.resolve(); input.signal?.addEventListener("abort", () => publicAbort.resolve(), { once: true }); if (!publicAnswers) await publicReply.promise },
  })
  gateway.setHomeGrantLease(async (_expected, work) => { try { return await work(homeLeaseAbort.signal) } finally { leaseTurns++ } })
  return { gateway, calls, ledger, bindingRead: bindingRead.promise, publicStarted: publicStarted.promise, publicAbort: publicAbort.promise,
    publicCalls: () => publicCalls, grantCalls: () => grantCalls, finishPublic: publicReply.resolve, refusePublic: publicReply.reject, answerPublicFromNow: () => { publicAnswers = true },
    leaseTurns: () => leaseTurns, preventActivation: () => { allowActivation = false }, failFirstStop: () => { failStop = true },
    allowActivation: () => { allowActivation = true },
    standRecoveryCutOffAfterKeyRetired: async () => {
      marker = createManagedPhoneActivationIntent({ installationRoot: service.daemon.root, stateDirectory: service.daemon.stateDirectory,
        ownerUid: service.owner.uid, endpoint: { machineId, installationId }, artifactGeneration: generation, gateway: home, relayUrl: home.relayUrl }).text
      endpointKey = "retired"
      await ledger.markPhoneActivationPending(machineId)
    },
    markerStands: () => marker !== undefined,
    holdFirstStop: () => { stoppedReply = Promise.withResolvers<void>(); stoppedStarted = Promise.withResolvers<void>(); return { started: stoppedStarted.promise, finish: stoppedReply.resolve } },
    holdRpc: () => { rpcReply = Promise.withResolvers<Response>(); rpcStarted = Promise.withResolvers<void>(); return {
      started: rpcStarted.promise, signal: () => rpcSignal, finish: () => { const reply = rpcReply!; rpcReply = undefined; reply.resolve(Response.json({ owned: true })) },
    } },
    close: async () => { homeLeaseAbort.abort(); publicReply.resolve(); stoppedReply?.resolve(); rpcReply?.resolve(Response.json({ owned: true })); await gateway.stop(); for (const finish of [...finishers]) finish(); await Promise.all(servers.map(server => server.stop(true))); await rm(directory, { recursive: true, force: true }) },
  }
}

const waitPrivateFixture = async (ready: () => boolean): Promise<void> => {
  while (!ready()) await Bun.sleep(5)
}

test("the gateway names the machine whose deploy is in flight and no machine once it lands", async () => {
  const world = await privatePhoneGatewayFixture("existing", testClock({ startsAt: 0 }))
  try {
    const machine = await world.gateway.resolve("dev")
    expect(world.gateway.deploying()).toBeNull()
    const deployment = machine.deployDaemon(() => {})
    await waitPrivateFixture(() => world.gateway.deploying() === "dev")
    await deployment
    expect(world.gateway.deploying()).toBeNull()
  } finally {
    await world.close()
  }
})

test("private SSH deployment and reads do not await a slow optional public phone proof", async () => {
  const world = await privatePhoneGatewayFixture("existing", testClock({ startsAt: 0 }))
  try {
    const machine = await world.gateway.resolve("dev")
    const deployment = machine.deployDaemon(() => {})
    await world.bindingRead
    expect(await Promise.race([deployment.then(() => "private-ready"), Bun.sleep(100).then(() => "held")])).toBe("private-ready")
    const client = await deployment
    await world.publicStarted
    expect(await client.rpc("stations.list", {})).toEqual({ owned: true })
    let snapshots = 0
    await client.readSnapshots({ onOpen: () => {}, onSnapshot: () => { snapshots++ }, onClosed: () => {} })
    expect(snapshots).toBe(1)
    world.refusePublic(new Error("owned relay unavailable"))
    expect(await (await machine.deployDaemon(() => {})).rpc("stations.list", {})).toEqual({ owned: true })
    expect(savedPinOf(world.ledger.entries()[0])).toBe("e".repeat(32))
  } finally { await world.close() }
})

test("optional phone activation leaves a busy real gateway RPC and reader in their private epoch", async () => {
  const world = await privatePhoneGatewayFixture("inert", testClock({ startsAt: 0 }))
  try {
    const machine = await world.gateway.resolve("dev")
    const client = await machine.deployDaemon(() => {})
    const hold = world.holdRpc(), writing = client.rpc("stations.list", {})
    await hold.started
    const before = world.leaseTurns()
    world.gateway.activationCommitted(machine.id)
    await waitPrivateFixture(() => world.leaseTurns() > before)
    expect(hold.signal()?.aborted).toBe(false)
    expect(world.calls).not.toContain("service-stop")
    expect(activationPendingOf(world.ledger.entries()[0])).not.toBe(true)
    let snapshots = 0
    await client.readSnapshots({ onOpen: () => {}, onSnapshot: () => { snapshots++ }, onClosed: () => {} })
    expect(snapshots).toBe(1)
    hold.finish()
    expect(await writing).toEqual({ owned: true })
  } finally { await world.close() }
})

test("an app holding a page-capture listen on the machine does not hold phone activation off", async () => {
  const world = await privatePhoneGatewayFixture("inert", testClock({ startsAt: 0 }))
  try {
    const machine = await world.gateway.resolve("dev")
    const client = await machine.deployDaemon(() => {})
    const hold = world.holdRpc(), listening = client.rpc("boards.capture.listen", { session: "s", board: "b" })
    await hold.started
    world.gateway.activationCommitted(machine.id)
    await waitPrivateFixture(() => world.calls.includes("service-stop"))
    expect(hold.signal()?.aborted).toBe(true)
    await expect(listening).rejects.toThrow()
  } finally { await world.close() }
})

test("a pending activation row fences the client early and still proves the home's grants before it re-enters activation", async () => {
  const clock = testClock({ startsAt: 0 })
  const logDirectory = await mkdtemp("/tmp/tend-phone-early-fence-log-")
  const logPath = join(logDirectory, "daemon.log")
  daemonLog.bind(createDaemonLog({ path: logPath, stderrFd: null, now: () => new Date(0) }))
  const world = await privatePhoneGatewayFixture("inert", clock)
  try {
    const machine = await world.gateway.resolve("dev")
    await machine.deployDaemon(() => {})
    await world.ledger.markPhoneActivationPending("brian@dev.internal")
    const grantCallsBeforeActivation = world.grantCalls()
    world.gateway.activationCommitted(machine.id)
    await waitPrivateFixture(() => world.calls.includes("service-stop") || readFileSync(logPath, "utf8").includes("remains pending"))
    expect(readFileSync(logPath, "utf8")).not.toContain("grant channel is unavailable")
    expect(world.calls).toContain("service-stop")
    expect(world.grantCalls()).toBeGreaterThan(grantCallsBeforeActivation)
  } finally {
    await world.close()
    daemonLog.bind(createDaemonLog({ now: () => new Date(0) }))
    await rm(logDirectory, { recursive: true, force: true })
  }
})

test("a pinned pending route reproves after its fence with the home's grants still proved", async () => {
  const clock = testClock({ startsAt: 0 })
  const logDirectory = await mkdtemp("/tmp/tend-phone-reproof-log-")
  const logPath = join(logDirectory, "daemon.log")
  daemonLog.bind(createDaemonLog({ path: logPath, stderrFd: null, now: () => new Date(0) }))
  const world = await privatePhoneGatewayFixture("inert", clock)
  try {
    const machine = await world.gateway.resolve("dev")
    await machine.deployDaemon(() => {})
    await world.ledger.confirmBinding({ version: 1, machineId: "brian@dev.internal", installationId: "a".repeat(26), machineRouteId: "b".repeat(26), fingerprint: "e".repeat(32), daemonInstanceId: "daemon-owned" })
    await world.ledger.markPhoneActivationPending("brian@dev.internal")
    const grantCallsBeforeActivation = world.grantCalls()
    world.gateway.activationCommitted(machine.id)
    await waitPrivateFixture(() => (readFileSync(logPath, "utf8").includes("remains pending") || world.publicCalls() > 0) && world.grantCalls() > grantCallsBeforeActivation)
    expect(readFileSync(logPath, "utf8")).not.toContain("grant channel is unavailable")
  } finally {
    await world.close()
    daemonLog.bind(createDaemonLog({ now: () => new Date(0) }))
    await rm(logDirectory, { recursive: true, force: true })
  }
})

test("activation held off by a request in flight says so once and waits on the retry steps, not in a tight loop", async () => {
  const clock = testClock({ startsAt: 0 })
  const logDirectory = await mkdtemp("/tmp/tend-phone-deferred-log-")
  const logPath = join(logDirectory, "daemon.log")
  daemonLog.bind(createDaemonLog({ path: logPath, stderrFd: null, now: () => new Date(0) }))
  const world = await privatePhoneGatewayFixture("inert", clock)
  try {
    const machine = await world.gateway.resolve("dev")
    const client = await machine.deployDaemon(() => {})
    const hold = world.holdRpc(), writing = client.rpc("stations.list", {})
    await hold.started
    world.gateway.activationCommitted(machine.id)
    let logged = ""
    await waitPrivateFixture(() => { logged = readFileSync(logPath, "utf8"); return logged.includes("remains pending") })
    const stages = () => world.calls.filter(call => call === "phone-files:prepare").length
    const stagedPerAttempt = stages()
    expect(stagedPerAttempt).toBeGreaterThan(0)
    await clock.advance(4_999)
    expect(stages()).toBe(stagedPerAttempt)
    expect(world.calls).not.toContain("service-stop")
    expect(await readFile(logPath, "utf8")).toContain(`[tend] phone access for "brian@dev.internal" remains pending:\n    Phone activation is waiting for the requests in flight to this machine to finish.\n`)
    hold.finish()
    expect(await writing).toEqual({ owned: true })
    expect(stages()).toBe(stagedPerAttempt)
    await clock.advance(1)
    await waitPrivateFixture(() => world.calls.includes("service-stop"))
    expect(stages()).toBe(2 * stagedPerAttempt)
  } finally {
    await world.close()
    daemonLog.bind(createDaemonLog({ now: () => new Date(0) }))
    await rm(logDirectory, { recursive: true, force: true })
  }
})

test("the home relay link coming up while phone activation is held off retries it at once instead of waiting out the backoff", async () => {
  const clock = testClock({ startsAt: 0 })
  const logDirectory = await mkdtemp("/tmp/tend-phone-rearm-log-")
  const logPath = join(logDirectory, "daemon.log")
  daemonLog.bind(createDaemonLog({ path: logPath, stderrFd: null, now: () => new Date(0) }))
  const world = await privatePhoneGatewayFixture("inert", clock)
  try {
    const machine = await world.gateway.resolve("dev")
    const client = await machine.deployDaemon(() => {})
    const hold = world.holdRpc(), writing = client.rpc("stations.list", {})
    await hold.started
    world.gateway.activationCommitted(machine.id)
    await waitPrivateFixture(() => readFileSync(logPath, "utf8").includes("remains pending"))
    const stages = () => world.calls.filter(call => call === "phone-files:prepare").length
    const stagedPerAttempt = stages()
    hold.finish()
    expect(await writing).toEqual({ owned: true })
    world.gateway.rearmPhoneAccess()
    await waitPrivateFixture(() => world.calls.includes("service-stop"))
    expect(stages()).toBe(2 * stagedPerAttempt)
    expect(clock.now()).toBe(0)
  } finally {
    await world.close()
    daemonLog.bind(createDaemonLog({ now: () => new Date(0) }))
    await rm(logDirectory, { recursive: true, force: true })
  }
})

test("a recovery cut off after it retired the endpoint key, before it cleared the marker, finishes on the next deploy and connects", async () => {
  const world = await privatePhoneGatewayFixture("inert", testClock({ startsAt: 0 }))
  try {
    world.preventActivation()
    await world.standRecoveryCutOffAfterKeyRetired()
    const machine = await world.gateway.resolve("dev")
    const client = await machine.deployDaemon(() => {})
    expect(await client.rpc("stations.list", {})).toEqual({ owned: true })
    expect(world.markerStands()).toBe(false)
    expect(world.calls).toContain("service-stop")
    expect(world.calls).toContain("phone-files:restore")
    expect(activationPendingOf(world.ledger.entries()[0])).toBeUndefined()
  } finally { await world.close() }
})

test("a home without its own machine greeting capability keeps optional activation inert and SSH usable", async () => {
  const world = await privatePhoneGatewayFixture("inert", testClock({ startsAt: 0 }))
  try {
    world.preventActivation()
    const machine = await world.gateway.resolve("dev"), client = await machine.deployDaemon(() => {})
    world.gateway.activationCommitted(machine.id)
    await waitPrivateFixture(() => world.calls.some(call => call === "phone-files:prepare"))
    expect(await client.rpc("stations.list", {})).toEqual({ owned: true })
    expect(world.calls).not.toContain("service-stop")
    expect(world.publicCalls()).toBe(0)
    expect(savedPinOf(world.ledger.entries()[0])).toBeUndefined()
    expect(activationPendingOf(world.ledger.entries()[0])).not.toBe(true)
  } finally { await world.close() }
})

test("new home machine capability rearms one optional cutover without a reconnect or grant change", async () => {
  const world = await privatePhoneGatewayFixture("inert", testClock({ startsAt: 0 }))
  try {
    world.preventActivation()
    const machine = await world.gateway.resolve("dev"), client = await machine.deployDaemon(() => {})
    world.gateway.activationCommitted(machine.id)
    await waitPrivateFixture(() => world.calls.filter(call => call === "phone-files:prepare").length >= 2)
    expect(await client.rpc("stations.list", {})).toEqual({ owned: true })
    expect(world.calls).not.toContain("service-stop")
    world.failFirstStop()
    const stop = world.holdFirstStop()
    world.allowActivation()
    world.gateway.rearmPhoneAccess()
    world.gateway.rearmPhoneAccess()
    await stop.started
    expect(world.calls.filter(call => call === "service-stop")).toHaveLength(1)
    expect(activationPendingOf(world.ledger.entries()[0])).toBe(true)
    world.preventActivation()
    stop.finish()
    await waitPrivateFixture(() => world.leaseTurns() > 0)
    expect(world.calls.filter(call => call === "service-stop")).toHaveLength(2)
    expect(activationPendingOf(world.ledger.entries()[0])).not.toBe(true)
  } finally { await world.close() }
})

test("failed optional activation reissues only a newly proved private client after exact inert recovery", async () => {
  const world = await privatePhoneGatewayFixture("inert", testClock({ startsAt: 0 }))
  try {
    const machine = await world.gateway.resolve("dev"), old = await machine.deployDaemon(() => {})
    world.failFirstStop()
    const before = world.leaseTurns()
    world.gateway.activationCommitted(machine.id)
    await waitPrivateFixture(() => world.leaseTurns() > before)
    world.preventActivation()
    expect(world.calls).toContain("service-stop")
    expect(activationPendingOf(world.ledger.entries()[0])).not.toBe(true)
    expect(() => old.rpc("stations.list", {})).toThrow(/fenced/)
    const proofs = world.calls.filter(call => call === "tend-active-generation-proof").length
    const fresh = await machine.deployDaemon(() => {})
    expect(fresh).toBeDefined()
    expect(fresh).not.toBe(old)
    expect(world.calls.filter(call => call === "tend-active-generation-proof").length).toBeGreaterThan(proofs)
    expect(await fresh.rpc("stations.list", {})).toEqual({ owned: true })
  } finally { await world.close() }
})

test("optional public proof coalesces across aliases and shutdown joins its retired callback", async () => {
  const world = await privatePhoneGatewayFixture("existing", testClock({ startsAt: 0 }))
  try {
    const first = await world.gateway.resolve("dev"), alias = await world.gateway.resolve("alias")
    expect(alias).toBe(first)
    await first.deployDaemon(() => {})
    await world.publicStarted
    await Promise.all([first.deployDaemon(() => {}), alias.deployDaemon(() => {})])
    world.gateway.activationCommitted(first.id)
    expect(world.publicCalls()).toBe(1)
    let stopped = false
    const stopping = world.gateway.stop().then(() => { stopped = true })
    await world.publicAbort
    expect(stopped).toBe(false)
    world.finishPublic()
    await stopping
    expect(stopped).toBe(true)
    expect(world.publicCalls()).toBe(1)
    await expect(alias.deployDaemon(() => {})).rejects.toBeInstanceOf(MachineUnavailable)
    expect(savedPinOf(world.ledger.entries()[0])).toBe("e".repeat(32))
  } finally { await world.close() }
})

test("a phone proof that fails is tried again on its own 5 s later, with no hosting pass", async () => {
  const clock = testClock({ startsAt: 0 })
  const world = await privatePhoneGatewayFixture("existing", clock)
  try {
    const machine = await world.gateway.resolve("dev")
    await machine.deployDaemon(() => {})
    await world.publicStarted
    world.refusePublic(new Error("owned relay unavailable"))
    await waitPrivateFixture(() => clock.pending().includes(5_000))
    expect(world.publicCalls()).toBe(1)
    await clock.advance(5_000)
    await waitPrivateFixture(() => world.publicCalls() === 2)
    await waitPrivateFixture(() => clock.pending().includes(15_000))
  } finally { await world.close() }
})

test("phone access that stays pending is written to the log once, without a stack", async () => {
  const clock = testClock({ startsAt: 0 })
  const logDirectory = await mkdtemp("/tmp/tend-phone-pending-log-")
  const logPath = join(logDirectory, "daemon.log")
  daemonLog.bind(createDaemonLog({ path: logPath, stderrFd: null, now: () => new Date(0) }))
  const world = await privatePhoneGatewayFixture("existing", clock)
  try {
    const machine = await world.gateway.resolve("dev")
    await machine.deployDaemon(() => {})
    await world.publicStarted
    world.refusePublic(new MachineUnavailable({ machineId: "brian@dev.internal", cause: new Error("owned relay unavailable") }))
    await waitPrivateFixture(() => clock.pending().includes(5_000))
    await clock.advance(5_000)
    await waitPrivateFixture(() => world.publicCalls() === 2)
    await waitPrivateFixture(() => clock.pending().includes(15_000))
    const pending = (await readFile(logPath, "utf8")).split("\n").filter(line => line.includes("remains pending"))
    expect(pending).toEqual(['1970-01-01T00:00:00.000Z error [tend] phone access for "brian@dev.internal" remains pending:'])
    expect(await readFile(logPath, "utf8")).toContain('    The machine "brian@dev.internal" is unreachable. owned relay unavailable\n')
    world.answerPublicFromNow()
    await clock.advance(15_000)
    await waitPrivateFixture(() => world.publicCalls() === 3 && clock.armed() === 0)
    expect(await readFile(logPath, "utf8")).toContain('[tend] phone access for "brian@dev.internal" recovered after 2 failed attempt(s) and is now ready.\n')
  } finally {
    await world.close()
    daemonLog.bind(createDaemonLog({ now: () => new Date(0) }))
    await rm(logDirectory, { recursive: true, force: true })
  }
})

test("phone access that stays pending for half an hour is written again with its attempts and how long", async () => {
  const clock = testClock({ startsAt: 0 })
  const logDirectory = await mkdtemp("/tmp/tend-phone-reminder-log-")
  const logPath = join(logDirectory, "daemon.log")
  daemonLog.bind(createDaemonLog({ path: logPath, stderrFd: null, now: () => new Date(0) }))
  const world = await privatePhoneGatewayFixture("existing", clock)
  try {
    const machine = await world.gateway.resolve("dev")
    await machine.deployDaemon(() => {})
    await world.publicStarted
    world.refusePublic(new MachineUnavailable({ machineId: "brian@dev.internal", cause: new Error("owned relay unavailable") }))
    let calls = 1
    for (const gap of [5_000, 15_000, 60_000, 300_000, 300_000, 300_000, 300_000, 300_000, 300_000]) {
      await waitPrivateFixture(() => clock.pending().includes(gap))
      await clock.advance(gap)
      calls += 1
      await waitPrivateFixture(() => world.publicCalls() === calls)
    }
    await waitPrivateFixture(() => readFileSync(logPath, "utf8").split("\n").filter(line => line.includes("remains pending")).length === 2)
    expect(readFileSync(logPath, "utf8").split("\n").filter(line => line.includes("remains pending"))).toEqual([
      '1970-01-01T00:00:00.000Z error [tend] phone access for "brian@dev.internal" remains pending:',
      '1970-01-01T00:00:00.000Z error [tend] phone access for "brian@dev.internal" remains pending after 10 failed attempts over 31 min:',
    ])
  } finally {
    await world.close()
    daemonLog.bind(createDaemonLog({ now: () => new Date(0) }))
    await rm(logDirectory, { recursive: true, force: true })
  }
})

const heldLookupRunner = () => {
  const lookupStarted = Promise.withResolvers<void>()
  const abortObserved = Promise.withResolvers<void>()
  const lookup = Promise.withResolvers<SshCommandResult>()
  const runner: SshProcessRunner = {
    run: async (argv, options) => {
      if (argv[1] !== "-G") {
        throw new Error(`unexpected SSH command: ${argv.join(" ")}`)
      }
      lookupStarted.resolve()
      options?.signal?.addEventListener("abort", () => abortObserved.resolve(), { once: true })
      return lookup.promise
    },
    spawn: () => {
      throw new Error("a stopped lookup must not publish a machine")
    },
  }
  return {
    runner,
    lookupStarted: lookupStarted.promise,
    abortObserved: abortObserved.promise,
    finishLookup: lookup.resolve,
  }
}

test("SSH gateway drains every canonical provisioner before stopping its pool", async () => {
  const runtimeDirectory = await mkdtemp("/tmp/tend-gateway-stop-")
  const order: string[] = []
  let reenteredStop: Promise<void> | undefined
  const masters = new Map<string, (exitCode: number) => void>()
  let deploymentsStarted = 0
  let allDeploymentsStarted!: () => void
  const started = new Promise<void>((resolve) => {
    allDeploymentsStarted = resolve
  })
  const runner: SshProcessRunner = {
    run: async (argv, options) => {
      const host = argv.at(-1)!
      if (argv[1] === "-G") {
        return sshAnswer(
          0,
          `hostname ${host}.internal\nuser brian\n`,
        )
      }
      if (argv.includes("-O") && argv.includes("check")) return sshAnswer(0)
      if (argv.includes("-O") && argv.includes("exit")) {
        order.push(`pool-exit:${host}`)
        return sshAnswer(0)
      }
      if ((argv.at(-1) ?? "").includes("'uname' '-s'")) {
        const remoteHost = argv.at(-2)!
        deploymentsStarted += 1
        if (deploymentsStarted === 2) allDeploymentsStarted()
        return new Promise<SshCommandResult>((_resolve, reject) => {
          options?.signal?.addEventListener(
            "abort",
            () => {
              reenteredStop = gateway.stop()
              order.push(`provisioner:${remoteHost}`)
              reject(options.signal?.reason)
            },
            { once: true },
          )
        })
      }
      throw new Error(`unexpected SSH command: ${argv.join(" ")}`)
    },
    spawn: (argv): SshProcess => {
      const host = argv.at(-1)!
      return {
        exited: new Promise<number>((resolve) => {
          masters.set(host, resolve)
        }),
        kill: () => {
          order.push(`pool-kill:${host}`)
          masters.get(host)?.(0)
        },
      }
    },
  }
  const gateway = carriedGateway({ runner, runtimeDirectory, sleep: async () => {} })
  try {
    const zulu = await gateway.resolve("zulu")
    const alpha = await gateway.resolve("alpha")
    const deployments = [zulu.deployDaemon(() => {}), alpha.deployDaemon(() => {})]
    const deploymentFailures = deployments.map((deployment) =>
      deployment.catch((error: unknown) => error),
    )
    await started

    const firstStop = gateway.stop()
    expect(gateway.stop()).toBe(firstStop)
    expect(reenteredStop).toBe(firstStop)
    await expect(firstStop).resolves.toBeUndefined()
    await Promise.all(deploymentFailures)

    expect(order.slice(0, 2)).toEqual([
      "provisioner:alpha",
      "provisioner:zulu",
    ])
    expect(
      order.slice(2).every((entry) => entry.startsWith("pool-")),
    ).toBe(true)
    await expect(gateway.resolve("later")).rejects.toThrow(
      'The machine "later" is unreachable.',
    )
  } finally {
    await gateway.stop().catch(() => undefined)
    await rm(runtimeDirectory, { recursive: true, force: true })
  }
})

test("SSH gateway reaches pool shutdown to release admitted master startup", async () => {
  const runtimeDirectory = await mkdtemp("/tmp/tend-gateway-master-start-")
  let checkEntered!: () => void
  const checkStarted = new Promise<void>((resolve) => {
    checkEntered = resolve
  })
  let checkAborted = false
  let poolExitAttempted = false
  let masterExit: ((exitCode: number) => void) | undefined
  const runner: SshProcessRunner = {
    run: async (argv, options) => {
      if (argv[1] === "-G") {
        return sshAnswer(0, "hostname master-start.internal\nuser brian\n")
      }
      const controlOperation = argv.includes("-O")
        ? argv[argv.indexOf("-O") + 1]
        : undefined
      if (controlOperation === "check") {
        checkEntered()
        return new Promise<SshCommandResult>((_resolve, reject) => {
          options?.signal?.addEventListener(
            "abort",
            () => {
              checkAborted = true
              reject(options.signal?.reason)
            },
            { once: true },
          )
        })
      }
      if (controlOperation === "exit") {
        poolExitAttempted = true
        return sshAnswer(0)
      }
      throw new Error(`unexpected SSH command: ${argv.join(" ")}`)
    },
    spawn: (): SshProcess => ({
      exited: new Promise<number>((resolve) => {
        masterExit = resolve
      }),
      kill: () => masterExit?.(0),
    }),
  }
  const gateway = carriedGateway({ runner, runtimeDirectory, sleep: async () => {} })
  try {
    const machine = await gateway.resolve("master-start")
    const deployment = machine.deployDaemon(() => {}).catch((error: unknown) => error)
    await checkStarted

    await expect(gateway.stop()).resolves.toBeUndefined()

    expect(checkAborted).toBe(true)
    expect(poolExitAttempted).toBe(true)
    expect(await deployment).toEqual(
      new MachineUnavailable({ machineId: "brian@master-start.internal" }),
    )
  } finally {
    await gateway.stop().catch(() => undefined)
    await rm(runtimeDirectory, { recursive: true, force: true })
  }
})

test.each([[false, false], [false, true], [true, false], [true, true]])("SSH gateway preserves held provision release failures with root disposal=%s and pool failure=%s", async (fromRoot, poolFails) => {
  const runtimeDirectory = await mkdtemp("/tmp/tend-gateway-failures-")
  let masterExit: ((code: number) => void) | undefined
  const releaseFailure = new Error("exact provision release failed")
  let mutationEntered!: () => void
  const mutationStarted = new Promise<void>((resolve) => {
    mutationEntered = resolve
  })
  const releaseStarted = Promise.withResolvers<void>()
  const finishRelease = Promise.withResolvers<void>()
  let poolStopped = false
  let mutationCancelled = false
  let holderExit: ((exitCode: number) => void) | undefined
  const runner: SshProcessRunner = {
    run: async (argv, options) => {
      const command = argv.at(-1) ?? ""
      if (argv[1] === "-G") {
        return sshAnswer(0, "hostname failed.internal\nuser brian\n")
      }
      if (argv.includes("-O") && argv.includes("check")) return sshAnswer(0)
      if (argv.includes("-O") && argv.includes("exit")) {
        poolStopped = true
        return sshAnswer(poolFails ? 255 : 0)
      }
      if (command.includes("'uname' '-s'")) return sshAnswer(0, "Linux\n")
      if (command.includes("'uname' '-m'")) return sshAnswer(0, "x86_64\n")
      if (command.includes("'id' '-u'")) return sshAnswer(0, "1000\n")
      if (command.includes("tend-preflight")) return sshAnswer(0)
      if (command.includes("tend-user-environment-probe")) {
        return sshAnswer(0, "tend-user-environment-ready\n")
      }
      if (command.includes("tend-user-home-probe")) {
        return sshAnswer(0, "brian:x:1000:1000:Brian:/home/brian:/bin/bash\n")
      }
      if (command.includes("tend-remote-state-authority")) {
        return sshAnswer(0, "legacy-v1\n")
      }
      if (command.includes("tend-managed-fresh-intent")) return sshAnswer(0, "missing-v1\n")
      if (command.includes("tend-root-inspect")) return sshAnswer(0)
      if (command.includes("tend-gate-inspect")) return sshAnswer(0)
      if (command.includes("tend-lock-inspect")) {
        if (mutationCancelled) {
          releaseStarted.resolve()
          await finishRelease.promise
          throw releaseFailure
        }
        return sshAnswer(0, "mine\n")
      }
      if (command.includes("tend-recovery-mutation-check")) {
        return sshAnswer(0)
      }
      if (command.includes("tend-previous-build-orphans")) {
        return sshAnswer(0, "previous-build-orphans-cleared-v1\n")
      }
      if (command.includes("tend-recovery-previous-inspect")) {
        return sshAnswer(0, "no-previous\n")
      }
      if (command.includes("tend-recover")) {
        mutationEntered()
        return new Promise<SshCommandResult>((_resolve, reject) => {
          options?.signal?.addEventListener(
            "abort",
            () => {
              mutationCancelled = true
              reject(options.signal?.reason)
            },
            { once: true },
          )
        })
      }
      throw new Error(`unexpected SSH command: ${argv.join(" ")}`)
    },
    spawn: (_argv, options): SshProcess => {
      if (options?.holdStdinOpen) {
        return {
          exited: new Promise<number>((resolve) => {
            holderExit = resolve
          }),
          releaseStdin: () => holderExit?.(0),
          kill: () => holderExit?.(0),
        }
      }
      return {
        exited: new Promise<number>((resolve) => { masterExit = resolve }),
        kill: () => { if (!poolFails) masterExit?.(0) },
      }
    },
  }
  const gateway = carriedGateway({ runner, runtimeDirectory, sleep: async () => {} })
  try {
    const machine = await gateway.resolve("failed")
    const deployment = machine.deployDaemon(() => {}).catch((error: unknown) => error)
    await mutationStarted

    const shutdown = (fromRoot ? runtime.dispose() : gateway.stop()).catch((error: unknown) => error)
    await releaseStarted.promise
    await Bun.sleep(0)
    expect(poolStopped).toBe(false)
    finishRelease.resolve()
    const shutdownFailure = await shutdown
    if (fromRoot) {
      expect(shutdownFailure).toBeInstanceOf(AggregateError)
      expect((shutdownFailure as AggregateError).errors).toHaveLength(1)
    }
    const failure = fromRoot ? (shutdownFailure as AggregateError).errors[0] : shutdownFailure
    expect(poolStopped).toBe(true)
    expectedRuntimeFailure = failure
    if (poolFails) {
      expect(failure).toBeInstanceOf(AggregateError)
      const errors = (failure as AggregateError).errors
      expect(errors).toHaveLength(2)
      expect(errors[0]).toBe(releaseFailure)
      expect(errors[1]).toBeInstanceOf(Error)
      expect((errors[1] as Error).message).toBe(
        "An SSH process could not be stopped.",
      )
    } else {
      expect(failure).toBe(releaseFailure)
    }
    expect(await deployment).toBe(releaseFailure)
  } finally {
    finishRelease.resolve()
    await gateway.stop().catch(() => undefined)
    await rm(runtimeDirectory, { recursive: true, force: true })
  }
})

test("SSH gateway advances to pool shutdown to release an admitted forward", async () => {
  const runtimeDirectory = await mkdtemp("/tmp/tend-gateway-forward-")
  const runtimeBytes = new Uint8Array([1])
  const runtimeArchive = Bun.gzipSync(runtimeBytes)
  const daemonBundle = new TextEncoder().encode("daemon")
  const descriptor = describeLinuxArtifact({
    runtime: runtimeBytes,
    runtimeArchive,
    daemonBundle,
  })
  const descriptorPath = join(runtimeDirectory, "artifact.json")
  await writeFile(descriptorPath, encodeLinuxArtifactDescriptor(descriptor), {
    mode: 0o600,
  })
  const artifactGeneration = deriveArtifactGeneration(
    descriptor.runtime.sha256,
    descriptor.daemonBundle.sha256,
  )
  let holderOwned = false
  let holderExit: ((exitCode: number) => void) | undefined
  let masterExit: ((exitCode: number) => void) | undefined
  let forwardEntered!: () => void
  const forwardStarted = new Promise<void>((resolve) => {
    forwardEntered = resolve
  })
  let forwardAborted = false
  let poolExitAttempted = false
  const runner: SshProcessRunner = {
    run: async (argv, options) => {
      const command = argv.at(-1) ?? ""
      if (argv[1] === "-G") {
        return sshAnswer(0, "hostname forward.internal\nuser brian\n")
      }
      const controlOperation = argv.includes("-O")
        ? argv[argv.indexOf("-O") + 1]
        : undefined
      if (controlOperation === "check") return sshAnswer(0)
      if (controlOperation === "forward") {
        forwardEntered()
        return new Promise<SshCommandResult>((_resolve, reject) => {
          options?.signal?.addEventListener(
            "abort",
            () => {
              forwardAborted = true
              reject(options.signal?.reason)
            },
            { once: true },
          )
        })
      }
      if (controlOperation === "exit") {
        poolExitAttempted = true
        return sshAnswer(0)
      }
      if (command.includes("'uname' '-s'")) return sshAnswer(0, "Linux\n")
      if (command.includes("'uname' '-m'")) return sshAnswer(0, "x86_64\n")
      if (command.includes("'id' '-u'")) return sshAnswer(0, "1000\n")
      if (command.includes("tend-preflight")) return sshAnswer(0)
      if (command.includes("tend-user-environment-probe")) {
        return sshAnswer(0, "tend-user-environment-ready\n")
      }
      if (command.includes("tend-user-home-probe")) {
        return sshAnswer(0, "brian:x:1000:1000:Brian:/home/brian:/bin/bash\n")
      }
      if (command.includes("tend-remote-state-authority")) {
        return sshAnswer(0, "legacy-v1\n")
      }
      if (command.includes("tend-managed-fresh-intent")) return sshAnswer(0, "missing-v1\n")
      if (command.includes("tend-root-inspect")) return sshAnswer(0)
      if (command.includes("tend-gate-inspect")) return sshAnswer(0)
      if (command.includes("tend-lock-inspect")) {
        return sshAnswer(0, holderOwned ? "mine\n" : "missing\n")
      }
      if (command.includes("tend-recovery-mutation-check")) {
        return sshAnswer(0)
      }
      if (command.includes("tend-previous-build-orphans")) {
        return sshAnswer(0, "previous-build-orphans-cleared-v1\n")
      }
      if (command.includes("tend-recovery-previous-inspect")) {
        return sshAnswer(0, "no-previous\n")
      }
      if (command.includes("tend-recover")) return sshAnswer(0, "valid\n")
      if (command.includes("'curl'")) {
        return sshAnswer(
          0,
          `${JSON.stringify({
            protocolVersion: 1,
            daemonInstanceId: "remote",
            buildId: TEND_BUILD_ID,
            artifactGeneration,
            status: "ready",
          })}\n200\n`,
        )
      }
      if (command.includes("tend-gc")) return sshAnswer(0)
      throw new Error(`unexpected SSH command: ${argv.join(" ")}`)
    },
    spawn: (_argv, options): SshProcess => {
      if (options?.holdStdinOpen) {
        holderOwned = true
        return {
          exited: new Promise<number>((resolve) => {
            holderExit = resolve
          }),
          releaseStdin: () => {
            holderOwned = false
            holderExit?.(0)
          },
          kill: () => {
            holderOwned = false
            holderExit?.(0)
          },
        }
      }
      return {
        exited: new Promise<number>((resolve) => {
          masterExit = resolve
        }),
        kill: () => masterExit?.(0),
      }
    },
  }
  const gateway = createSshMachineGateway({ leaseOpen: () => false, randomId: sequentialIds(), environment: {}, now: testClock({ startsAt: 0 }).now,
    timers: testClock({ startsAt: 0 }).timers,
    runtime,
    linuxRuntimePath: join(runtimeDirectory, "runtime.gz"),
    linuxDaemonBundlePath: join(runtimeDirectory, "daemon.mjs"),
    linuxArtifactDescriptorPath: descriptorPath,
    runner,
    uid: process.getuid?.() ?? 0,
    runtimeDirectory,
    sleep: async () => {},
  })

  try {
    const machine = await gateway.resolve("forward")
    const deployment = machine.deployDaemon(() => {}).catch((error: unknown) => error)
    await forwardStarted

    await expect(gateway.stop()).resolves.toBeUndefined()
    expect(await deployment).toEqual(
      new MachineUnavailable({ machineId: "brian@forward.internal" }),
    )
    expect(forwardAborted).toBe(true)
    expect(poolExitAttempted).toBe(true)
  } finally {
    await gateway.stop().catch(() => undefined)
    await rm(runtimeDirectory, { recursive: true, force: true })
  }
})

test("SSH gateway closes resolve admission across a held canonical lookup", async () => {
  const runtimeDirectory = await mkdtemp("/tmp/tend-gateway-race-")
  const { runner, lookupStarted, abortObserved, finishLookup } = heldLookupRunner()
  const gateway = carriedGateway({ runner, runtimeDirectory })

  try {
    const resolution = gateway.resolve("raced").catch((error: unknown) => error)
    await lookupStarted
    let stopSettled = false
    const stopping = gateway.stop().then(() => {
      stopSettled = true
    })
    await abortObserved
    await Promise.resolve()
    expect(stopSettled).toBe(false)

    expect(await resolution).toEqual(
      new MachineUnavailable({ machineId: "raced" }),
    )
    finishLookup(
      sshAnswer(0, "hostname raced.internal\nuser brian\n"),
    )
    await stopping
    expect(stopSettled).toBe(true)
    await expect(gateway.resolve("raced")).rejects.toThrow(
      'The machine "raced" is unreachable.',
    )
  } finally {
    await gateway.stop().catch(() => undefined)
    await rm(runtimeDirectory, { recursive: true, force: true })
  }
})

test("SSH gateway root disposal cancels and joins a held canonical lookup", async () => {
  const runtimeDirectory = await mkdtemp("/tmp/tend-gateway-race-")
  const { runner, lookupStarted, abortObserved, finishLookup } = heldLookupRunner()
  const gateway = carriedGateway({ runner, runtimeDirectory })

  try {
    const resolution = gateway.resolve("raced").catch((error: unknown) => error)
    await lookupStarted
    let stopSettled = false
    const stopping = runtime.dispose().then(() => {
      stopSettled = true
    })
    let refused = false
    void resolution.then(() => { refused = true })
    for (let turn = 0; turn < 20; turn += 1) await Promise.resolve()
    expect(refused).toBe(true)
    await abortObserved
    await Promise.resolve()
    expect(stopSettled).toBe(false)

    expect(await resolution).toEqual(
      new MachineUnavailable({ machineId: "raced" }),
    )
    finishLookup(
      sshAnswer(0, "hostname raced.internal\nuser brian\n"),
    )
    await stopping
    expect(stopSettled).toBe(true)
    await expect(gateway.resolve("raced")).rejects.toThrow(
      'The machine "raced" is unreachable.',
    )
  } finally {
    finishLookup(sshAnswer(0, "hostname raced.internal\nuser brian\n"))
    await gateway.stop().catch(() => undefined)
    await rm(runtimeDirectory, { recursive: true, force: true })
  }
})

test("SSH gateway preserves a canonical lookup failure settled before stop", async () => {
  const runtimeDirectory = await mkdtemp("/tmp/tend-gateway-lookup-failure-")
  const lookupFailure = new Error("canonical lookup failed")
  const runner: SshProcessRunner = {
    run: async (argv) => {
      if (argv[1] === "-G") throw lookupFailure
      throw new Error(`unexpected SSH command: ${argv.join(" ")}`)
    },
    spawn: () => {
      throw new Error("a failed lookup must not publish a machine")
    },
  }
  const gateway = carriedGateway({ runner, runtimeDirectory })

  try {
    let stopping: Promise<void> | undefined
    const failure = await gateway.resolve("failed").catch((error: unknown) => {
      stopping = gateway.stop()
      return error
    })

    expect(failure).toBe(lookupFailure)
    await expect(stopping).resolves.toBeUndefined()
  } finally {
    await gateway.stop().catch(() => undefined)
    await rm(runtimeDirectory, { recursive: true, force: true })
  }
})

test("packaged artifacts refuse symlinks before reading their target", async () => {
  const directory = await mkdtemp(join(tmpdir(), "tend-packaged-artifact-"))
  const target = join(directory, "runtime.gz")
  const carried = join(directory, "carried-runtime.gz")
  await writeFile(target, new Uint8Array([0x1f, 0x8b]))
  await symlink(target, carried)

  try {
    await expect(readPackagedArtifact(carried, 64 * 1024 * 1024)).rejects.toThrow(
      "A packaged Tend artifact could not be read safely.",
    )
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})

test("packaged artifact reads are exact and pre-allocation bounded", async () => {
  const directory = await mkdtemp(join(tmpdir(), "tend-packaged-artifact-"))
  const artifact = join(directory, "daemon.mjs")
  const bytes = new Uint8Array([0, 1, 2, 255])
  await writeFile(artifact, bytes, { mode: 0o644 })

  try {
    await expect(readPackagedArtifact(artifact, bytes.byteLength)).resolves.toEqual(
      bytes,
    )
    await expect(
      readPackagedArtifact(artifact, bytes.byteLength - 1),
    ).rejects.toThrow("A packaged Tend artifact could not be read safely.")
    await chmod(artifact, 0o666)
    await expect(readPackagedArtifact(artifact, bytes.byteLength)).rejects.toThrow(
      "A packaged Tend artifact could not be read safely.",
    )
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})

test("the packaged linux descriptor is decoded lazily once for every machine", async () => {
  const descriptor = describeLinuxArtifact({
    runtimeArchive: new Uint8Array([0x1f, 0x8b, 1]),
    runtime: new Uint8Array([1]),
    daemonBundle: new Uint8Array([2]),
  })
  const encoded = encodeLinuxArtifactDescriptor(descriptor)
  const reads: Array<{ path: string; maximumSize: number }> = []
  const readDescriptor = createPackagedLinuxArtifactDescriptorReader(
    "/Applications/Tend.app/Contents/Resources/tend-linux-x64.artifact.json",
    async (path, maximumSize) => {
      reads.push({ path, maximumSize })
      return encoded
    },
  )

  expect(reads).toEqual([])
  await expect(Promise.all([readDescriptor(), readDescriptor()])).resolves.toEqual([
    descriptor,
    descriptor,
  ])
  expect(reads).toEqual([
    {
      path: "/Applications/Tend.app/Contents/Resources/tend-linux-x64.artifact.json",
      maximumSize: LINUX_ARTIFACT_DESCRIPTOR_MAX_BYTES,
    },
  ])
})

test("a refused packaged descriptor read is cached with its safe copy", async () => {
  let reads = 0
  const readDescriptor = createPackagedLinuxArtifactDescriptorReader(
    "/Applications/Tend.app/Contents/Resources/tend-linux-x64.artifact.json",
    async () => {
      reads += 1
      return new TextEncoder().encode("{}")
    },
  )

  const first = await readDescriptor().catch((error: unknown) => error)
  const second = await readDescriptor().catch((error: unknown) => error)

  expect(reads).toBe(1)
  expect(first).toBeInstanceOf(Error)
  expect(second).toBeInstanceOf(Error)
  expect((first as Error).message).toBe(
    "A packaged Tend artifact could not be read safely.",
  )
  expect((second as Error).message).toBe(
    "A packaged Tend artifact could not be read safely.",
  )
})

test("the managed phone probe is read only from the descriptor-bound sibling artifact", async () => {
  const directory = await mkdtemp("/tmp/tend-carried-phone-probe-")
  const daemonPath = join(directory, "tend-daemon-linux-x64.mjs")
  const probePath = join(directory, "tend-phone-probe-linux-x64.mjs")
  const probe = new TextEncoder().encode("the separate phone-only bundle")
  const descriptor = describeLinuxArtifact({ runtimeArchive: new Uint8Array([1]),
    runtime: new Uint8Array([2]), daemonBundle: new Uint8Array([3]), phoneProbeBundle: probe })
  try {
    await writeFile(probePath, probe, { mode: 0o600 })
    const readProbe = createPackagedPhoneProbeBundleReader(async () => descriptor, daemonPath)
    expect(await readProbe()).toEqual(probe)
    await rm(probePath)
    expect(await readProbe()).toEqual(probe)
    await writeFile(probePath, "other bundle", { mode: 0o600 })
    await expect(createPackagedPhoneProbeBundleReader(async () => descriptor, daemonPath)()).rejects.toThrow(/artifact/)
    await expect(createPackagedPhoneProbeBundleReader(async () => descriptor, join(directory, "foreign-daemon.mjs"))()).rejects.toThrow(/artifact/)
    await rm(probePath)
    expect(await createPackagedPhoneProbeBundleReader(async () => ({ ...descriptor, phoneProbeBundle: undefined }), daemonPath)()).toBeUndefined()
  } finally { await rm(directory, { recursive: true, force: true }) }
})

test("the late-bound home grant lease refuses while phone access is off and detaches explicitly", async () => {
  const directory = await mkdtemp("/tmp/tend-late-home-grant-")
  const home = { id: "a".repeat(26), secret: "e".repeat(64) }
  const disabled = { enabled: false, port: 7420, devices: [], grantRevision: 0, home }
  const gateway = createSshMachineGateway({ leaseOpen: () => false, randomId: sequentialIds(), environment: {}, timers: realClock, now: realClock.now,  runtime, stateDirectory: directory,
    linuxRuntimePath: "/carried/runtime.gz", linuxDaemonBundlePath: "/carried/daemon.mjs",
    linuxArtifactDescriptorPath: "/carried/artifact.json" })
  try {
    await gatewayDocumentAt(directory).save(disabled)
    const publish = async () => "published"
    await expect(gateway.withHomeGrantLease(disabled, publish)).rejects.toThrow(/phone access is off/)
    let delegated = 0
    gateway.setHomeGrantLease(async (_expected, run) => { delegated++; return run(new AbortController().signal) })
    await expect(gateway.withHomeGrantLease(disabled, publish)).rejects.toThrow(/phone access is off/)
    expect(delegated).toBe(0)
    const enabled = { ...disabled, enabled: true }
    await gatewayDocumentAt(directory).save(enabled)
    await expect(gateway.withHomeGrantLease(disabled, publish)).rejects.toThrow(/phone access is off/)
    await expect(gateway.withHomeGrantLease({ ...enabled, home: { ...home, id: "b".repeat(26) } }, publish)).rejects.toThrow(/phone access is off/)
    expect(await gateway.withHomeGrantLease(enabled, publish)).toBe("published")
    expect(delegated).toBe(1)
    gateway.setHomeGrantLease(undefined)
    await expect(gateway.withHomeGrantLease(enabled, publish)).rejects.toThrow(/phone access is off/)
    gateway.setHomeGrantLease(async (_expected, run) => run(new AbortController().signal))
    await gateway.stop()
    await expect(gateway.withHomeGrantLease(enabled, publish)).rejects.toThrow(/after shutdown/)
  } finally { await gateway.stop(); await rm(directory, { recursive: true, force: true }) }
})

test("a managed machine gateway releases only its own current client-fence generation", async () => {
  const directory = await mkdtemp("/tmp/tend-gateway-admission-")
  const runner: SshProcessRunner = { run: async argv => {
    if (argv[1] === "-G") return sshAnswer(0, "hostname dev.internal\nuser brian\n")
    throw new Error("Unexpected SSH command")
  }, spawn: () => { throw new Error("A lookup must not start a process") } }
  const gateway = carriedGateway({ runner, runtimeDirectory: directory })
  try {
    const machine = await gateway.resolve("dev")
    const token = await gateway.fenceManagedClient(machine.id)
    gateway.releaseManagedClient(machine.id, token)
    expect(() => gateway.releaseManagedClient(machine.id, token)).toThrow(/generation/)
    const next = await gateway.fenceManagedClient(machine.id)
    expect(() => gateway.releaseManagedClient(machine.id, token)).toThrow(/generation/)
    gateway.releaseManagedClient(machine.id, next)
  } finally { await gateway.stop(); await rm(directory, { recursive: true, force: true }) }
})

test("a home restart refuses managed client deployment while a durable phone activation is pending", async () => {
  const directory = await mkdtemp("/tmp/tend-pending-phone-admission-")
  const stateDirectory = join(directory, "state")
  await mkdir(stateDirectory, { mode: 0o700 })
  const home = { id: "a".repeat(26), secret: "e".repeat(64) }
  const machineId = "brian@dev.internal"
  const calls: string[] = []
  const runner: SshProcessRunner = { run: async argv => {
    if (argv[1] === "-G") return sshAnswer(0, "hostname dev.internal\nuser brian\n")
    calls.push(argv.join(" "))
    throw new Error("A pending machine must not run a remote command")
  }, spawn: () => { throw new Error("A pending machine must not spawn SSH") } }
  try {
    await gatewayDocumentAt(stateDirectory).save({ enabled: false, port: 7420, devices: [], home })
    const ledger = await openMachineEndpointLedger({ stateDirectory, installationId: home.id })
    await ledger.ensure(machineId)
    await ledger.recordRoute(machineId, "b".repeat(26))
    await ledger.markPhoneActivationPending(machineId)
    for (let boot = 0; boot < 2; boot += 1) {
      const gateway = createSshMachineGateway({ leaseOpen: () => false, randomId: sequentialIds(), environment: {}, timers: realClock, now: realClock.now,  runtime, stateDirectory,
        linuxRuntimePath: "/carried/runtime.gz", linuxDaemonBundlePath: "/carried/daemon.mjs",
        linuxArtifactDescriptorPath: "/carried/artifact.json", runner, runtimeDirectory: join(directory, `ssh-${boot}`) })
      try {
        const machine = await gateway.resolve("dev")
        await expect(machine.deployDaemon(() => {})).rejects.toThrow(/pending phone activation/)
        await expect(machine.deployDaemon(() => {})).rejects.toThrow(/fenced|pending phone activation/)
        expect(calls).toEqual([])
      } finally { await gateway.stop() }
    }
    /* If the home identity is absent, the standing endpoint directory is
       still a phone custody obligation; a fresh client cannot assume it is
       unrelated just because it cannot decode the installation id. */
    await gatewayDocumentAt(stateDirectory).save({ enabled: false, port: 7420, devices: [] })
    const withoutHome = createSshMachineGateway({ leaseOpen: () => false, randomId: sequentialIds(), environment: {}, timers: realClock, now: realClock.now,  runtime, stateDirectory,
      linuxRuntimePath: "/carried/runtime.gz", linuxDaemonBundlePath: "/carried/daemon.mjs",
      linuxArtifactDescriptorPath: "/carried/artifact.json", runner, runtimeDirectory: join(directory, "ssh-no-home") })
    try {
      const machine = await withoutHome.resolve("dev")
      await expect(machine.deployDaemon(() => {})).rejects.toThrow(/pending phone activation/)
      expect(calls).toEqual([])
    } finally { await withoutHome.stop() }
  } finally { await rm(directory, { recursive: true, force: true }) }
})

test("a redial its pending phone activation refuses says why in the log once, then again only after the reminder interval", async () => {
  const directory = await mkdtemp("/tmp/tend-pending-phone-reason-")
  const stateDirectory = join(directory, "state")
  await mkdir(stateDirectory, { mode: 0o700 })
  const logPath = join(directory, "daemon.log")
  daemonLog.bind(createDaemonLog({ path: logPath, stderrFd: null, now: () => new Date(0) }))
  const clock = testClock({ startsAt: 0 })
  const home = { id: "a".repeat(26), secret: "e".repeat(64) }
  const machineId = "brian@dev.internal"
  const runner: SshProcessRunner = { run: async argv => {
    if (argv[1] === "-G") return sshAnswer(0, "hostname dev.internal\nuser brian\n")
    throw new Error("A pending machine must not run a remote command")
  }, spawn: () => { throw new Error("A pending machine must not spawn SSH") } }
  const gateway = createSshMachineGateway({ leaseOpen: () => false, randomId: sequentialIds(), environment: {}, timers: clock, now: clock.now, runtime, stateDirectory,
    linuxRuntimePath: "/carried/runtime.gz", linuxDaemonBundlePath: "/carried/daemon.mjs",
    linuxArtifactDescriptorPath: "/carried/artifact.json", runner, runtimeDirectory: join(directory, "ssh") })
  const reasons = () => readFileSync(logPath, "utf8").split("\n").filter(line => line.includes(`the pending phone activation on "${machineId}" could not be recovered`)).length
  try {
    await gatewayDocumentAt(stateDirectory).save({ enabled: true, port: 7420, devices: [], home })
    const ledger = await openMachineEndpointLedger({ stateDirectory, installationId: home.id })
    await ledger.ensure(machineId)
    await ledger.recordRoute(machineId, "b".repeat(26))
    await ledger.markPhoneActivationPending(machineId)
    const machine = await gateway.resolve("dev")
    await expect(machine.deployDaemon(() => {})).rejects.toThrow(/pending phone activation/)
    expect(reasons()).toBe(1)
    expect(readFileSync(logPath, "utf8")).toContain("waits for this home's phone door to open")
    await expect(machine.deployDaemon(() => {})).rejects.toThrow(/pending phone activation/)
    expect(reasons()).toBe(1)
    await clock.advance(PHONE_PENDING_REMINDER_MS)
    await expect(machine.deployDaemon(() => {})).rejects.toThrow(/pending phone activation/)
    expect(reasons()).toBe(2)
  } finally {
    await gateway.stop()
    daemonLog.bind(createDaemonLog({ now: () => new Date(0) }))
    await rm(directory, { recursive: true, force: true })
  }
})

const masterRunning = (pid: number, preamble = ""): SshCommandResult => ({ exitCode: 0, stdout: "", stderr: `${preamble}Master running (pid=${pid})\r\n` })

type StandingMaster = {
  readonly check: () => SshCommandResult
  readonly parent: () => Promise<SshCommandResult>
  readonly exitCloses: boolean
  readonly platform: NodeJS.Platform
  readonly pid: number
  readonly pauses: number[] | undefined
}

const standingMaster = (overrides: Partial<StandingMaster>): StandingMaster => ({
  check: () => masterRunning(4242),
  parent: async () => sshAnswer(0, "    1\n"),
  exitCloses: true,
  platform: "darwin",
  pid: 900,
  pauses: undefined,
  ...overrides,
})

const pendingBehindStandingMaster = async (master: StandingMaster) => {
  const directory = await mkdtemp("/tmp/tend-pending-standing-master-")
  const stateDirectory = join(directory, "state")
  const runtimeDirectory = join(directory, "ssh")
  await mkdir(stateDirectory, { mode: 0o700 })
  await mkdir(runtimeDirectory, { mode: 0o700 })
  const logPath = join(directory, "daemon.log")
  daemonLog.bind(createDaemonLog({ path: logPath, stderrFd: null, now: () => new Date(0) }))
  const home = { id: "a".repeat(26), secret: "e".repeat(64) }
  const machineId = "brian@dev.internal"
  const controlPath = `${runtimeDirectory}/${createHash("sha256").update(machineId).digest("hex").slice(0, 32)}.ctl`
  const standing = Bun.serve({ unix: controlPath, fetch: () => new Response("an earlier Tend's master") })
  const calls: string[] = []
  const spawns: string[][] = []
  const spawned = Promise.withResolvers<void>()
  const runner: SshProcessRunner = { run: async argv => {
    if (argv[1] === "-G") return sshAnswer(0, "hostname dev.internal\nuser brian\n")
    calls.push(argv.join(" "))
    if (argv.join(" ") === `ssh -S ${controlPath} -O check -- dev`) return master.check()
    if (argv.join(" ") === "/bin/ps -o ppid= -p 4242") return master.parent()
    if (argv.join(" ") === `ssh -S ${controlPath} -O exit -- dev`) {
      if (master.exitCloses) await standing.stop(true)
      return { exitCode: 0, stdout: "", stderr: "Exit request sent.\r\n" }
    }
    throw new Error(`unexpected ${argv.join(" ")}`)
  }, spawn: argv => {
    calls.push(`spawn ${argv.slice(0, 2).join(" ")}`)
    spawns.push([...argv])
    spawned.resolve()
    throw new Error("the new master reached the machine")
  } }
  const pauses = master.pauses
  await gatewayDocumentAt(stateDirectory).save({ enabled: true, port: 7420, devices: [], home })
  const ledger = await openMachineEndpointLedger({ stateDirectory, installationId: home.id })
  await ledger.ensure(machineId)
  await ledger.recordRoute(machineId, "b".repeat(26))
  await ledger.markPhoneActivationPending(machineId)
  const gateway = createSshMachineGateway({ leaseOpen: () => false, randomId: sequentialIds(), environment: {}, timers: realClock, now: realClock.now, runtime, stateDirectory,
    linuxRuntimePath: "/carried/runtime.gz", linuxDaemonBundlePath: "/carried/daemon.mjs",
    linuxArtifactDescriptorPath: "/carried/artifact.json", runner, runtimeDirectory, platform: master.platform, pid: master.pid,
    ...(pauses === undefined ? {} : { sleep: async (milliseconds: number) => { pauses.push(milliseconds) } }) })
  gateway.setHomeGrantLease(async (_expected, work) => work(new AbortController().signal))
  return { calls, spawns, spawned: spawned.promise, controlPath, machineId, gateway, machine: await gateway.resolve("dev"),
    refusal: (detail: string) => expect(readFileSync(logPath, "utf8")).toContain(
      `[tend] the pending phone activation on "${machineId}" could not be recovered:\n    The machine "${machineId}" is unreachable. (local) ${detail}`),
    close: async () => {
      await gateway.stop()
      await standing.stop(true)
      daemonLog.bind(createDaemonLog({ now: () => new Date(0) }))
      await rm(directory, { recursive: true, force: true })
    } }
}

test("a pending phone recovery behind an SSH master an earlier Tend left running retires that master and dials its own", async () => {
  const world = await pendingBehindStandingMaster(standingMaster({ check: () => masterRunning(4242, "Warning: Permanently added 'dev.internal' to the list of known hosts.\r\n") }))
  try {
    await expect(world.machine.deployDaemon(() => {})).rejects.toThrow("the new master reached the machine")
    expect(world.calls).toEqual([
      `ssh -S ${world.controlPath} -O check -- dev`,
      "/bin/ps -o ppid= -p 4242",
      `ssh -S ${world.controlPath} -O check -- dev`,
      `ssh -S ${world.controlPath} -O exit -- dev`,
      "spawn ssh -M",
    ])
    await expect(fetch("http://master/", { unix: world.controlPath })).rejects.toThrow()
    expect(world.spawns[0]![world.spawns[0]!.indexOf("-S") + 1]).toBe(world.controlPath)
  } finally { await world.close() }
})

test("a pending phone recovery behind an SSH master another running program holds leaves it alone and says whose it is", async () => {
  const world = await pendingBehindStandingMaster(standingMaster({ parent: async () => sshAnswer(0, "70498\n") }))
  try {
    await expect(world.machine.deployDaemon(() => {})).rejects.toThrow(MachineUnavailable)
    expect(world.calls).toEqual([`ssh -S ${world.controlPath} -O check -- dev`, "/bin/ps -o ppid= -p 4242"])
    world.refusal("Another program (pid 70498) still holds this machine's SSH connection (ssh pid 4242).")
  } finally { await world.close() }
})

test("a pending phone recovery behind an SSH master this Tend started leaves it alone and says so", async () => {
  const world = await pendingBehindStandingMaster(standingMaster({ parent: async () => sshAnswer(0, "  900\n") }))
  try {
    await expect(world.machine.deployDaemon(() => {})).rejects.toThrow(MachineUnavailable)
    expect(world.calls).toEqual([`ssh -S ${world.controlPath} -O check -- dev`, "/bin/ps -o ppid= -p 4242"])
    world.refusal("This Tend (pid 900) already holds an SSH master (ssh pid 4242) on this machine's control path.")
  } finally { await world.close() }
})

test("away from macOS a pending phone recovery behind a live SSH master never retires it and names only the master", async () => {
  const world = await pendingBehindStandingMaster(standingMaster({ platform: "linux" }))
  try {
    await expect(world.machine.deployDaemon(() => {})).rejects.toThrow(MachineUnavailable)
    expect(world.calls).toEqual([`ssh -S ${world.controlPath} -O check -- dev`])
    world.refusal("A live SSH master (pid 4242) already holds this machine's control path.")
  } finally { await world.close() }
})

test.each([
  ["fails", { exitCode: 255, stdout: "", stderr: "Control socket connect: Connection refused\r\n" }],
  ["answers without a pid", { exitCode: 0, stdout: "", stderr: "Master running\r\n" }],
  ["answers garbage", { exitCode: 0, stdout: "", stderr: "Master running (pid=0x10)\r\n" }],
] as const)("a pending phone recovery behind a live SSH master whose check %s leaves it alone", async (_case, answer) => {
  const world = await pendingBehindStandingMaster(standingMaster({ check: () => answer }))
  try {
    await expect(world.machine.deployDaemon(() => {})).rejects.toThrow(MachineUnavailable)
    expect(world.calls).toEqual([`ssh -S ${world.controlPath} -O check -- dev`])
    world.refusal(`A live SSH master that did not answer a check holds this machine's control path at ${world.controlPath}.`)
  } finally { await world.close() }
})

test("a pending phone recovery whose ps finds no such master leaves the live socket alone", async () => {
  const world = await pendingBehindStandingMaster(standingMaster({ parent: async () => sshAnswer(1) }))
  try {
    await expect(world.machine.deployDaemon(() => {})).rejects.toThrow(MachineUnavailable)
    expect(world.calls).toEqual([`ssh -S ${world.controlPath} -O check -- dev`, "/bin/ps -o ppid= -p 4242"])
    expect(await (await fetch("http://master/", { unix: world.controlPath })).text()).toBe("an earlier Tend's master")
  } finally { await world.close() }
})

test.each(["", "   \n", "1 2\n", "-1\n", "ppid\n"])("a pending phone recovery whose ps answers %j leaves the master alone", async (stdout) => {
  const world = await pendingBehindStandingMaster(standingMaster({ parent: async () => sshAnswer(0, stdout) }))
  try {
    await expect(world.machine.deployDaemon(() => {})).rejects.toThrow(MachineUnavailable)
    expect(world.calls).toEqual([`ssh -S ${world.controlPath} -O check -- dev`, "/bin/ps -o ppid= -p 4242"])
    world.refusal("Who started the SSH master (ssh pid 4242) could not be read.")
  } finally { await world.close() }
})

test("a pending phone recovery whose ps cannot start leaves the master alone and says why", async () => {
  const world = await pendingBehindStandingMaster(standingMaster({ parent: async () => { throw new Error("posix_spawn /bin/ps: ENOENT") } }))
  try {
    await expect(world.machine.deployDaemon(() => {})).rejects.toThrow(MachineUnavailable)
    expect(world.calls).toEqual([`ssh -S ${world.controlPath} -O check -- dev`, "/bin/ps -o ppid= -p 4242"])
    world.refusal("Who started the SSH master (ssh pid 4242) could not be read: posix_spawn /bin/ps: ENOENT")
  } finally { await world.close() }
})

test("a pending phone recovery whose master changes before the exit leaves the new one alone", async () => {
  const checks = [masterRunning(4242), masterRunning(4243)]
  const world = await pendingBehindStandingMaster(standingMaster({ check: () => checks.shift()! }))
  try {
    await expect(world.machine.deployDaemon(() => {})).rejects.toThrow(MachineUnavailable)
    expect(world.calls).toEqual([
      `ssh -S ${world.controlPath} -O check -- dev`,
      "/bin/ps -o ppid= -p 4242",
      `ssh -S ${world.controlPath} -O check -- dev`,
    ])
    world.refusal("The SSH master on this machine's control path changed while it was being checked (ssh pid 4242).")
  } finally { await world.close() }
})

test("a pending phone recovery behind an orphaned master that ignores the exit waits on the capped backoff, then says it did not close", async () => {
  const pauses: number[] = []
  const world = await pendingBehindStandingMaster(standingMaster({ exitCloses: false, pauses }))
  try {
    await expect(world.machine.deployDaemon(() => {})).rejects.toThrow(MachineUnavailable)
    expect(pauses).toEqual([25, 50, 100, 200, 400, 800, 1_000, 1_000, 1_000, 1_000])
    expect(world.calls.at(-1)).toBe(`ssh -S ${world.controlPath} -O exit -- dev`)
    world.refusal("The SSH connection an earlier Tend left open (ssh pid 4242) did not close when asked.")
  } finally { await world.close() }
})

test("a pending phone recovery refused at boot is dialled again on the ordinary backoff, and goes through once the master's holder is gone", async () => {
  let holder = "70498"
  const world = await pendingBehindStandingMaster(standingMaster({ parent: async () => sshAnswer(0, `${holder}\n`) }))
  const waits: Array<{ milliseconds: number; release: () => void }> = []
  const firstWait = Promise.withResolvers<void>()
  const coordinator = createRemoteStationCoordinator({ clock: testClock({ startsAt: 0 }), log: { info: () => {} }, randomId: testIds(0), runtime, carries: carryOwnerWithoutTrees(),
    merger: createSnapshotMerger({ local: empty }), gateway: world.gateway, collectFiles: async () => [],
    sleep: (milliseconds, signal) => new Promise<void>((resolve, reject) => {
      waits.push({ milliseconds, release: resolve })
      firstWait.resolve()
      signal?.addEventListener("abort", () => reject(signal.reason), { once: true })
    }) })
  try {
    await expect(coordinator.connectForMachine(world.machineId)).resolves.toBeUndefined()
    expect(world.calls).toEqual([`ssh -S ${world.controlPath} -O check -- dev`, "/bin/ps -o ppid= -p 4242"])
    await firstWait.promise
    expect(waits).toHaveLength(1)
    expect(waits[0]!.milliseconds).toBe(100)
    holder = "1"
    waits[0]!.release()
    await world.spawned
    expect(world.calls.slice(2)).toEqual([
      `ssh -S ${world.controlPath} -O check -- dev`,
      "/bin/ps -o ppid= -p 4242",
      `ssh -S ${world.controlPath} -O check -- dev`,
      `ssh -S ${world.controlPath} -O exit -- dev`,
      "spawn ssh -M",
    ])
  } finally { await coordinator.stop(); await world.close() }
})

test("a pending read that fails fences the client only until a later deploy reads no pending activation", async () => {
  const directory = await mkdtemp("/tmp/tend-unread-pending-")
  const stateDirectory = join(directory, "state")
  await mkdir(stateDirectory, { mode: 0o700 })
  const calls: string[] = []
  const runner: SshProcessRunner = { run: async argv => {
    if (argv[1] === "-G") return sshAnswer(0, "hostname dev.internal\nuser brian\n")
    calls.push(argv.join(" "))
    throw new Error("the machine is unreachable")
  }, spawn: () => { throw new Error("the machine is unreachable") } }
  await writeFile(join(stateDirectory, "gateway.json"), "{", { mode: 0o600 })
  const gateway = createSshMachineGateway({ leaseOpen: () => false, randomId: sequentialIds(), environment: {}, timers: realClock, now: realClock.now, runtime, stateDirectory,
    linuxRuntimePath: "/carried/runtime.gz", linuxDaemonBundlePath: "/carried/daemon.mjs",
    linuxArtifactDescriptorPath: "/carried/artifact.json", runner, runtimeDirectory: join(directory, "ssh") })
  try {
    const machine = await gateway.resolve("dev")
    await expect(machine.deployDaemon(() => {})).rejects.toThrow(/not a gateway document/)
    expect(calls).toEqual([])
    await gatewayDocumentAt(stateDirectory).save({ enabled: false, port: 7420, devices: [], home: { id: "a".repeat(26) } })
    const refused = await machine.deployDaemon(() => {}).then(() => undefined, (error: Error) => error)
    expect(refused?.message).toBe("the machine is unreachable")
  } finally { await gateway.stop(); await rm(directory, { recursive: true, force: true }) }
})

const transferredFiles = [
  { path: "tend.station.ts", contents: "Ynl0ZXM=" },
] as const
const transferredDigest = digestEncodedStationTransferFiles(transferredFiles)

const fakeWorld = (
  activeFingerprints: Array<string | null>,
  options?: {
    collectFiles?: () => Promise<StationTransferFile[]>
    collectSnapshot?: (directory: string) => Promise<StationTransferSnapshot>
    skew?: RemoteMachineHandle["skew"]
    streamEndsImmediately?: boolean
    askRefusal?: () => Error
    rpcMs?: number
    update?: { readonly convergence: Convergence; readonly landed: Promise<void> }
    activateRefusal?: (stationId: unknown) => Error | null
    snapshot?: WireSnapshot
    opensStreams?: true
    daemonInstance?: () => string
    onDeploy?: () => void
    sleep?: (milliseconds: number, signal?: AbortSignal) => Promise<void>
    issuePublication?: () => PublicationProvision
  },
) => {
  let instant = 0
  let streamOpens = 0
  let dropStream: (() => void) | undefined
  const openWaiters: Array<{ readonly opens: number; readonly resolve: () => void }> = []
  const logged: string[] = []
  const calls: Array<{ name: string; input: Record<string, unknown> }> = []
  const deadlines: Array<{ name: string; deadlineMs: number | undefined; lane?: "bulk" }> = []
  const held = new Set<string>()
  const client: DaemonChannelClient = {
    openConversationStream: async () => {
      throw new Error("no conversation stream in this fixture")
    },
    rpc: async (name, input, callOptions) => {
      instant += options?.rpcMs ?? 0
      calls.push({ name, input })
      deadlines.push({
        name,
        deadlineMs: callOptions?.deadlineMs,
        ...(callOptions?.lane === undefined ? {} : { lane: callOptions.lane }),
      })
      if (name === "host.sync") {
        const generation = `${input.stationId}\0${input.fingerprint}\0${input.transferDigest}`
        const isAskingHeld = input.removed !== true && input.files === undefined
        if (isAskingHeld && !held.has(generation)) throw (options?.askRefusal ?? (() => new TransferNotHeld()))()
        held.add(generation)
        return {
          fingerprint: input.fingerprint,
          transferDigest: input.transferDigest,
          activeFingerprint:
            input.removed === true
              ? "fp-1"
              : (activeFingerprints.shift() ?? null),
        }
      }
      if (name === "host.activate") {
        const refusal = options?.activateRefusal?.(input.stationId) ?? null
        if (refusal !== null) throw refusal
        return {
          fingerprint: input.fingerprint,
          transferDigest: input.transferDigest,
          revision: 7,
        }
      }
      throw new Error(`unexpected ${name}`)
    },
    view: async () => "export default 'remote view'",
    ping: async () => true,
    readSnapshots: async ({ signal, onClosed, onOpen, onSnapshot }) => {
      if (options?.streamEndsImmediately === true) {
        onClosed()
        return
      }
      if (options?.opensStreams === true) {
        streamOpens += 1
        onOpen({ daemonInstanceId: options.daemonInstance?.() ?? `daemon-${streamOpens}`, streamId: `stream-${streamOpens}` })
        for (const waiter of openWaiters.filter((entry) => entry.opens <= streamOpens)) {
          openWaiters.splice(openWaiters.indexOf(waiter), 1)
          waiter.resolve()
        }
        const dropped = await new Promise<boolean>((resolve) => {
          dropStream = () => resolve(true)
          signal?.addEventListener("abort", () => resolve(false), { once: true })
        })
        if (dropped) onClosed()
        return
      }
      if (options?.snapshot !== undefined) {
        onOpen({ daemonInstanceId: "daemon", streamId: "stream" })
        await onSnapshot(options.snapshot)
      }
      await new Promise<void>((resolve) =>
        signal?.addEventListener("abort", () => resolve(), { once: true }),
      )
    },
  }
  const streamOpened = (opens: number): Promise<void> => streamOpens >= opens
    ? Promise.resolve()
    : new Promise((resolve) => { openWaiters.push({ opens, resolve }) })
  const reconnect = (): Promise<void> => {
    const next = streamOpens + 1
    dropStream?.()
    return streamOpened(next)
  }
  const machine: RemoteMachineHandle = {
    id: "brian@dev.internal",
    label: "dev-brian",
    deployDaemon: async (converging) => {
      options?.onDeploy?.()
      if (options?.update !== undefined) {
        converging(options.update.convergence)
        await options.update.landed
      }
      return client
    },
    wrapAttach: (command) => ({ argv: ["ssh", "--", ...command.argv] }),
    ...(options?.skew === undefined ? {} : { skew: options.skew }),
  }
  const gateway: RemoteMachineGateway = {
    resolve: async () => machine,
    stop: async () => {},
  }
  const merger = createSnapshotMerger({ local: empty })
  const coordinator = createRemoteStationCoordinator({ clock: { now: () => instant }, log: { info: (message) => { logged.push(message) } }, randomId: testIds(0), runtime, carries: carryOwnerWithoutTrees(),
    gateway,
    merger,
    collectFiles: options?.collectFiles ?? (async () => [...transferredFiles]),
    ...(options?.collectSnapshot === undefined ? {} : { collectSnapshot: options.collectSnapshot }),
    sleep: options?.sleep ?? (async () => {}),
    ...(options?.issuePublication === undefined ? {} : { issuePublication: async () => options.issuePublication!() }),
  })
  const dropOnly = (): void => { dropStream?.() }
  return { calls, deadlines, coordinator, merger, logged, streamOpened, reconnect, dropOnly }
}

test("an unchanged station is collected once across passes, and a changed one once more with the worker's digest", async () => {
  const collected: string[] = []
  let fingerprint = "fp-1"
  const world = fakeWorld([], {
    collectSnapshot: async () => {
      collected.push(fingerprint)
      return {
        files: [{ path: "tend.station.ts", contents: Buffer.from(fingerprint).toString("base64") }],
        fingerprint: { whole: fingerprint, activation: `activation-${fingerprint}` },
        transferDigest: `worker-digest-${fingerprint}`,
      }
    },
  })
  const input = (): RemoteStationInput => ({ directoryName: "workers-home", directory: "/stations/workers-home", stationId: "workers",
    title: "Workers", host: "dev-brian", terminalId: "fake", carries: [], fingerprint })
  try {
    for (let pass = 0; pass < 3; pass += 1) await world.coordinator.syncStation(input())
    expect(collected).toEqual(["fp-1"])

    fingerprint = "fp-2"
    for (let pass = 0; pass < 3; pass += 1) await world.coordinator.syncStation(input())
    expect(collected).toEqual(["fp-1", "fp-2"])
    expect(world.calls.filter(call => call.name === "host.activate").map(call => call.input.transferDigest))
      .toEqual(["worker-digest-fp-1", "worker-digest-fp-2"])
  } finally { await world.coordinator.stop() }
})

test("a source transfer rides the upload deadline, not the control-command budget", async () => {
  const world = fakeWorld([null])
  await world.coordinator.syncStation({
    directoryName: "workers-home",
    directory: "/stations/workers-home",
    stationId: "workers",
    title: "Workers",
    host: "dev-brian",
    terminalId: "fake", carries: [],
    fingerprint: "fp-1",
  })
  const upload = world.deadlines.find((call) => call.name === "host.sync" && call.lane === "bulk")
  expect(upload?.deadlineMs).toBeGreaterThanOrEqual(UPLOAD_DEADLINE_FLOOR_MS)
  expect(world.deadlines.find((call) => call.name === "host.activate")?.deadlineMs).toBeUndefined()

  await expect(world.coordinator.removeStation("workers")).resolves.toBe(true)
  const tombstone = world.calls.length - 1 - [...world.calls].reverse().findIndex((call) => call.name === "host.sync" && call.input.removed === true)
  expect(tombstone).toBeGreaterThan(0)
  expect(world.deadlines[tombstone]).toEqual({ name: "host.sync", deadlineMs: undefined })
})

test("each station sync logs one line naming the station, the bytes it uploaded and the milliseconds it took", async () => {
  const world = fakeWorld([null, "fp-1"], { rpcMs: 7 })
  const input = {
    directoryName: "workers-home",
    directory: "/stations/workers-home",
    stationId: "workers",
    title: "Workers",
    host: "dev-brian",
    terminalId: "fake", carries: [],
    fingerprint: "fp-1",
  }
  await world.coordinator.syncStation(input)
  await world.coordinator.syncStation(input)
  await world.coordinator.syncStation({ ...input, fingerprint: "fp-2" })
  expect(world.logged).toEqual([
    `Synced station "workers" to brian@dev.internal: ${"tend.station.ts".length + "Ynl0ZXM=".length} bytes in 21 ms.`,
    `Synced station "workers" to brian@dev.internal: ${"tend.station.ts".length + "Ynl0ZXM=".length} bytes in 21 ms.`,
  ])
  await world.coordinator.stop()
})

test("a confirmed station whose version, bytes and shipped source are unchanged sends its machine nothing on later passes", async () => {
  const world = fakeWorld([null])
  await world.coordinator.syncStation(workersInput)
  const settled = world.calls.length
  for (let pass = 0; pass < 5; pass += 1) await world.coordinator.syncStation(workersInput)
  expect(world.calls.slice(settled)).toEqual([])
  expect(world.logged).toHaveLength(1)
  expect(world.merger.machineForStation("workers")).toBe("brian@dev.internal")
  await world.coordinator.stop()
})

test("a machine that reconnects has its unchanged station activated again once, then left alone", async () => {
  const world = fakeWorld([null], { opensStreams: true })
  await world.coordinator.syncStation(workersInput)
  await world.streamOpened(1)
  await world.coordinator.syncStation(workersInput)
  world.calls.length = 0
  await world.coordinator.syncStation(workersInput)
  expect(world.calls).toEqual([])

  await world.reconnect()
  await world.coordinator.syncStation(workersInput)
  await world.coordinator.syncStation(workersInput)
  await world.coordinator.syncStation(workersInput)
  expect(world.calls.map((call) => call.name)).toEqual(["host.activate"])
  await world.coordinator.stop()
})

test("a stream that redials the same daemon leaves its unchanged stations alone", async () => {
  const world = fakeWorld([null], { opensStreams: true, daemonInstance: () => "daemon" })
  await world.coordinator.syncStation(workersInput)
  await world.streamOpened(1)
  await world.coordinator.syncStation(workersInput)
  world.calls.length = 0
  world.logged.length = 0

  await world.reconnect()
  await world.coordinator.syncStation(workersInput)
  expect(world.calls).toEqual([])
  expect(world.logged).toEqual([])
  await world.coordinator.stop()
})

test("a pass that lands while the stream is redialing leaves its unchanged stations alone", async () => {
  const redialing = Promise.withResolvers<void>()
  let pauses = 0
  const world = fakeWorld([null], { opensStreams: true, daemonInstance: () => "daemon", sleep: async (_milliseconds, signal) => { pauses += 1; await Promise.race([redialing.promise, new Promise((resolve) => signal?.addEventListener("abort", resolve, { once: true }))]) } })
  await world.coordinator.syncStation(workersInput)
  await world.streamOpened(1)
  await world.coordinator.syncStation(workersInput)
  world.calls.length = 0
  world.logged.length = 0

  world.dropOnly()
  for (let turn = 0; pauses === 0 && turn < 100; turn += 1) await Bun.sleep(0)
  expect(pauses).toBe(1)
  await world.coordinator.syncStation(workersInput)
  expect(world.calls).toEqual([])
  expect(world.logged).toEqual([])
  redialing.resolve()
  await world.coordinator.stop()
})

test("a station whose version changed after its stream redialed syncs over the link it already holds", async () => {
  let deployments = 0
  const world = fakeWorld([null, null], { opensStreams: true, daemonInstance: () => "daemon", onDeploy: () => { deployments += 1 } })
  await world.coordinator.syncStation(workersInput)
  await world.streamOpened(1)
  await world.reconnect()
  world.calls.length = 0
  await world.coordinator.syncStation({ ...workersInput, fingerprint: "fp-2" })
  expect(world.calls.map((call) => call.name)).toEqual(["host.sync", "host.sync", "host.activate"])
  expect(deployments).toBe(1)
  await world.coordinator.stop()
})

const grantIssuedAs = (ordinal: string): PublicationProvision => decodePublicationProvision({ credential: ordinal.repeat(64), grant: { ownerId: "c".repeat(64), grantId: ordinal.repeat(64),
  peerMachineId: "brian@dev.internal", stationId: "workers", generation: "fp-1", sourceRoot: "/", destinationScope: { kind: "stations-root-children" }, operations: ["create", "replace"] } })

test("a relink that re-mints the publication grant for an unchanged station on the same daemon refreshes the grant alone", async () => {
  let grant = grantIssuedAs("1")
  const world = fakeWorld([null], { opensStreams: true, daemonInstance: () => "daemon", issuePublication: () => grant })
  await world.coordinator.syncStation(workersInput)
  await world.streamOpened(1)
  await world.coordinator.syncStation(workersInput)
  world.calls.length = 0
  world.logged.length = 0

  grant = grantIssuedAs("2")
  await world.reconnect()
  await world.coordinator.syncStation(workersInput)
  await world.coordinator.syncStation(workersInput)
  expect(world.calls).toEqual([{ name: "host.activate", input: { machineId: "brian@dev.internal", stationId: "workers", fingerprint: "fp-1", transferDigest: expect.any(String), publication: grant } }])
  expect(world.logged).toEqual([])
  await world.coordinator.stop()
})

test("a relink to a new daemon instance with a re-minted grant activates its unchanged station again", async () => {
  let grant = grantIssuedAs("1")
  const world = fakeWorld([null], { opensStreams: true, issuePublication: () => grant })
  await world.coordinator.syncStation(workersInput)
  await world.streamOpened(1)
  await world.coordinator.syncStation(workersInput)
  world.calls.length = 0
  world.logged.length = 0

  grant = grantIssuedAs("2")
  await world.reconnect()
  await world.coordinator.syncStation(workersInput)
  await world.coordinator.syncStation(workersInput)
  expect(world.calls).toEqual([{ name: "host.activate", input: expect.objectContaining({ publication: grant }) }])
  expect(world.logged).toEqual([expect.stringContaining('Synced station "workers"')])
  await world.coordinator.stop()
})

test("a changed station whose grant was re-minted by a relink syncs once", async () => {
  let grant = grantIssuedAs("1")
  const world = fakeWorld([null, null], { opensStreams: true, daemonInstance: () => "daemon", issuePublication: () => grant })
  await world.coordinator.syncStation(workersInput)
  await world.streamOpened(1)
  grant = grantIssuedAs("2")
  await world.reconnect()
  world.calls.length = 0
  for (let pass = 0; pass < 3; pass += 1) await world.coordinator.syncStation({ ...workersInput, fingerprint: "fp-2" })
  expect(world.calls.map((call) => call.name)).toEqual(["host.sync", "host.sync", "host.activate"])
  await world.coordinator.stop()
})

test("a station whose version changed syncs once to its machine, then is left alone", async () => {
  const world = fakeWorld([null, null])
  await world.coordinator.syncStation(workersInput)
  world.calls.length = 0
  for (let pass = 0; pass < 3; pass += 1) await world.coordinator.syncStation({ ...workersInput, fingerprint: "fp-2" })
  expect(world.calls.map((call) => call.name)).toEqual(["host.sync", "host.sync", "host.activate"])
  await world.coordinator.stop()
})

test("a station whose shipped source reading changed ships it once without a new version", async () => {
  const world = fakeWorld([null])
  await world.coordinator.syncStation(workersInput)
  world.calls.length = 0
  const reading = { ...workersInput, history: [] }
  for (let pass = 0; pass < 3; pass += 1) await world.coordinator.syncStation(reading)
  expect(world.calls.map((call) => call.name)).toEqual(["host.activate"])
  await world.coordinator.stop()
})

test("a sync whose recovering activation the host refused says so on its sync line", async () => {
  const world = fakeWorld(["fp-1"], { rpcMs: 7, activateRefusal: () => new Error("The host refused the activation.") })
  await world.coordinator.syncStation({
    directoryName: "workers-home",
    directory: "/stations/workers-home",
    stationId: "workers",
    title: "Workers",
    host: "dev-brian",
    terminalId: "fake", carries: [],
    fingerprint: "fp-1",
  })
  expect(world.logged.filter((line) => line.includes("station \"workers\""))).toEqual([
    `Synced station "workers" to brian@dev.internal: ${"tend.station.ts".length + "Ynl0ZXM=".length} bytes in 21 ms, but the host refused to activate it.`,
  ])
  await world.coordinator.stop()
})

test("a generation the host holds but has not activated is asked about, never uploaded again", async () => {
  let refused = true
  const world = fakeWorld(["fp-0", "fp-0"], { activateRefusal: () => refused ? new Error("The host refused the activation.") : null })
  const input = {
    directoryName: "workers-home",
    directory: "/stations/workers-home",
    stationId: "workers",
    title: "Workers",
    host: "dev-brian",
    terminalId: "fake", carries: [],
    fingerprint: "fp-1",
  }
  await world.coordinator.syncStation(input)
  refused = false
  await world.coordinator.syncStation(input)

  const syncs = world.calls
    .map((call, index) => ({ ...call, lane: world.deadlines[index]?.lane }))
    .filter((call) => call.name === "host.sync")
    .map((call) => ({ carriesFiles: call.input.files !== undefined, lane: call.lane }))
  expect(syncs).toEqual([
    { carriesFiles: false, lane: undefined },
    { carriesFiles: true, lane: "bulk" },
    { carriesFiles: false, lane: undefined },
  ])
  expect(world.merger.machineForStation("workers")).toBe("brian@dev.internal")
  await world.coordinator.stop()
})

const workersInput = {
  directoryName: "workers-home",
  directory: "/stations/workers-home",
  stationId: "workers",
  title: "Workers",
  host: "dev-brian",
  terminalId: "fake", carries: [],
  fingerprint: "fp-1",
}
const uploads = (world: ReturnType<typeof fakeWorld>) =>
  world.deadlines.filter((call) => call.name === "host.sync" && call.lane === "bulk")

test("each accepted machine snapshot is retained, and the next coordinator shows it before contact", async () => {
  const accepted: WireSnapshot = {
    revision: 5,
    homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] }, tendy: { kind: "none" as const } }, gardens: [],
    stations: [{ ...remoteStation("workers", "Workers seen last", "brian@dev.internal") }],
  }
  let entries: RemoteStationOwnership[] = []
  const retained = new Map<string, WireSnapshot>()
  let streamed = false
  const client: DaemonChannelClient = {
    openConversationStream: async () => { throw new Error("no conversation stream in this fixture") },
    rpc: async (name, input) => name === "host.sync"
      ? { fingerprint: input.fingerprint, transferDigest: input.transferDigest, activeFingerprint: input.fingerprint }
      : { fingerprint: input.fingerprint, transferDigest: input.transferDigest, revision: 1 },
    view: async () => "",
    ping: async () => true,
    readSnapshots: async (handlers) => {
      handlers.onOpen({ daemonInstanceId: "daemon", streamId: "stream" })
      await handlers.onSnapshot(accepted)
      streamed = true
      await new Promise<void>((resolve) => handlers.signal?.addEventListener("abort", () => resolve(), { once: true }))
    },
  }
  const contact = Promise.withResolvers<DaemonChannelClient>()
  const open = (deploy: () => Promise<DaemonChannelClient>) => {
    const merger = createSnapshotMerger({ local: empty })
    const coordinator = createRemoteStationCoordinator({ clock: testClock({ startsAt: 0 }), log: { info: () => {} }, randomId: testIds(0), runtime, carries: carryOwnerWithoutTrees(),
      merger,
      gateway: { resolve: async () => ({ id: "brian@dev.internal", label: "dev-brian", deployDaemon: deploy, wrapAttach: command => command }), stop: async () => {} },
      collectFiles: async () => [...transferredFiles],
      stateDirectory: "/unused-retained-snapshot-ledger",
      openOwnershipLedger: async () => ({
        entries,
        retained: new Map(retained),
        retain: async (machineId, snapshot) => { retained.set(machineId, snapshot) },
        replace: async (next) => { entries = next.map(entry => ({ ...entry })) },
      }),
    })
    return { merger, coordinator }
  }
  const first = open(async () => client)
  await first.coordinator.syncStation(workersInput)
  for (let turn = 0; !(streamed && retained.size > 0) && turn < 100; turn += 1) await Bun.sleep(0)
  expect(retained.get("brian@dev.internal")).toEqual(accepted)
  await first.coordinator.stop()

  const second = open(() => contact.promise)
  await second.coordinator.ready()
  expect(second.merger.current().stations).toMatchObject([{ id: "workers", title: "Workers seen last", frame: { kind: "provisioning", detail: "Connecting to dev-brian…" } }])
  contact.reject(new MachineUnavailable({ machineId: "brian@dev.internal" }))
  await second.coordinator.stop()
})

const updatedSnapshot: WireSnapshot = {
  revision: 1,
  homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] }, tendy: { kind: "none" as const } }, gardens: [],
  stations: [remoteStation("workers", "Workers", "brian@dev.internal"), remoteStation("pantry", "Pantry", "brian@dev.internal")],
}

test("an updating machine goes live while one of its stations fails to load, and that station reads reload-failing", async () => {
  const landed = Promise.withResolvers<void>()
  const refusal = new Error("The pantry station refused to activate.")
  const world = fakeWorld([null, null], {
    update: { convergence: { from: "0.0.1-alpha.85", to: "0.0.1-alpha.86" }, landed: landed.promise }, snapshot: updatedSnapshot,
    activateRefusal: (stationId) => stationId === "pantry" ? refusal : null,
  })
  const machine = world.merger.machine("brian@dev.internal", "dev-brian")
  const workers = world.coordinator.syncStation(workersInput)
  const pantry = world.coordinator.syncStation({ ...workersInput, directoryName: "pantry-home", directory: "/stations/pantry-home", stationId: "pantry", title: "Pantry" })
  landed.resolve()
  await Promise.all([workers, pantry])
  expect(world.merger.current().stations.find(station => station.id === "pantry")?.frame).toEqual({
    kind: "reload-failing", detail: "The new version would not load: The pantry station refused to activate.",
  })
  for (let turn = 0; machine.connectionState().kind === "updating" && turn < 100; turn += 1) await Bun.sleep(0)
  expect(machine.connectionState()).toEqual({ kind: "connected" })
  await world.coordinator.stop()
})

test("an updating machine reads live once its new daemon answers, without counting its stations through the Mac's own syncs", async () => {
  const landed = Promise.withResolvers<void>()
  const world = fakeWorld([null, null], { update: { convergence: { from: "0.0.1-alpha.85", to: "0.0.1-alpha.86" }, landed: landed.promise }, snapshot: updatedSnapshot })
  const machine = world.merger.machine("brian@dev.internal", "dev-brian")
  const frames = () => world.merger.current().stations.map((station) => station.frame?.detail ?? null)
  const workers = world.coordinator.syncStation(workersInput)
  const pantry = world.coordinator.syncStation({ ...workersInput, directoryName: "pantry-home", directory: "/stations/pantry-home", stationId: "pantry", title: "Pantry" })
  for (let turn = 0; frames().length < 2 && turn < 100; turn += 1) await Bun.sleep(0)
  expect(machine.connectionState()).toEqual({ kind: "updating", from: "0.0.1-alpha.85", to: "0.0.1-alpha.86", loading: null })
  expect(frames()).toEqual(["dev-brian · updating to alpha.86", "dev-brian · updating to alpha.86"])

  const states: string[] = []
  world.merger.subscribe(() => { states.push(machine.connectionState().kind) })
  landed.resolve()
  await Promise.all([workers, pantry])
  expect([...new Set(states)]).toEqual(["updating", "connected"])
  expect(frames()).toEqual([null, null])
  await world.coordinator.stop()
})

const twoMachineWorld = (options: { readonly updatingB: Promise<void>; readonly bSnapshot: WireSnapshot; readonly removalOnB?: () => Error }) => {
  const activations: Array<{ machine: string; stationId: unknown }> = []
  const gates = new Map<string, Promise<void>>()
  const clientOf = (machine: string, snapshot: WireSnapshot | null): DaemonChannelClient => ({
    openConversationStream: async () => { throw new Error("no conversation stream in this fixture") },
    rpc: async (name, input) => {
      if (name === "host.sync" && input.removed === true && machine === "b" && options.removalOnB !== undefined) throw options.removalOnB()
      if (name === "host.sync") return { fingerprint: input.fingerprint, transferDigest: input.transferDigest, activeFingerprint: null }
      if (name === "host.activate") {
        activations.push({ machine, stationId: input.stationId })
        await gates.get(`${machine}\0${String(input.stationId)}`)
        return { fingerprint: input.fingerprint, transferDigest: input.transferDigest, revision: 1 }
      }
      throw new Error(`unexpected ${name}`)
    },
    view: async () => "",
    ping: async () => true,
    readSnapshots: async ({ signal, onOpen, onSnapshot }) => {
      if (snapshot !== null) {
        onOpen({ daemonInstanceId: machine, streamId: "stream" })
        await onSnapshot(snapshot)
      }
      await new Promise<void>((resolve) => signal?.addEventListener("abort", () => resolve(), { once: true }))
    },
  })
  const a: RemoteMachineHandle = { id: "a@dev.internal", label: "dev-a", deployDaemon: async () => clientOf("a", null), wrapAttach: command => command }
  const b: RemoteMachineHandle = {
    id: "b@dev.internal", label: "dev-b",
    deployDaemon: async (converging) => {
      converging({ from: "0.0.1-alpha.85", to: "0.0.1-alpha.86" })
      await options.updatingB
      return clientOf("b", options.bSnapshot)
    },
    wrapAttach: command => command,
  }
  const merger = createSnapshotMerger({ local: empty })
  const coordinator = createRemoteStationCoordinator({ clock: testClock({ startsAt: 0 }), log: { info: () => {} }, randomId: testIds(0), runtime, carries: carryOwnerWithoutTrees(),
    merger,
    gateway: { resolve: async (host) => host === "dev-a" ? a : b, stop: async () => {} },
    collectFiles: async () => [...transferredFiles],
    sleep: async () => {},
  })
  return { merger, coordinator, activations, gates, b: merger.machine(b.id, b.label) }
}

test("a machine that finished updating reads live while a station moving onto it is still activating there", async () => {
  const landed = Promise.withResolvers<void>()
  const workersOnB = Promise.withResolvers<void>()
  const world = twoMachineWorld({
    updatingB: landed.promise,
    bSnapshot: { revision: 1, homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] }, tendy: { kind: "none" as const } }, gardens: [], stations: [remoteStation("pantry", "Pantry", "b@dev.internal"), remoteStation("workers", "Workers", "b@dev.internal")] },
  })
  world.gates.set("b\0workers", workersOnB.promise)
  const onA = { ...workersInput, host: "dev-a" }
  const pantry = { ...workersInput, directoryName: "pantry-home", directory: "/stations/pantry-home", stationId: "pantry", title: "Pantry", host: "dev-b" }
  await world.coordinator.syncStation(onA)
  const pantrySync = world.coordinator.syncStation(pantry)
  await world.coordinator.syncStation({ ...onA, fingerprint: "fp-2" })
  const moving = world.coordinator.syncStation({ ...onA, fingerprint: "fp-3", host: "dev-b" })
  for (let turn = 0; !world.coordinator.ownershipClaims().some(({ stationId, host }) => stationId === "workers" && host === "dev-b") && turn < 100; turn += 1) await Bun.sleep(0)
  landed.resolve()
  await pantrySync
  for (let turn = 0; !world.activations.some(({ machine, stationId }) => machine === "b" && stationId === "workers") && turn < 100; turn += 1) await Bun.sleep(0)
  for (let turn = 0; world.b.connectionState().kind === "updating" && turn < 100; turn += 1) await Bun.sleep(0)
  expect(world.b.connectionState()).toEqual({ kind: "connected" })
  workersOnB.resolve()
  await moving
  expect(world.b.connectionState()).toEqual({ kind: "connected" })
  await world.coordinator.stop()
})

test("an updating machine whose station's retirement fails still reads live once its new daemon answers", async () => {
  const landed = Promise.withResolvers<void>()
  const world = twoMachineWorld({
    updatingB: landed.promise,
    bSnapshot: { revision: 1, homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] }, tendy: { kind: "none" as const } }, gardens: [], stations: [remoteStation("pantry", "Pantry", "b@dev.internal")] },
    removalOnB: () => new MachineUnavailable({ machineId: "b@dev.internal" }),
  })
  const pantry = { ...workersInput, directoryName: "pantry-home", directory: "/stations/pantry-home", stationId: "pantry", title: "Pantry", host: "dev-b" }
  const pantrySync = world.coordinator.syncStation(pantry)
  for (let turn = 0; world.coordinator.ownershipClaims().length === 0 && turn < 100; turn += 1) await Bun.sleep(0)
  const retirement = world.coordinator.retirePublication("pantry")
  landed.resolve()
  await pantrySync
  await expect(retirement).rejects.toThrow("The publication's previous execution host is not retired yet.")
  expect(world.coordinator.ownershipClaims().map(({ stationId }) => stationId)).toEqual(["pantry"])
  for (let turn = 0; world.b.connectionState().kind === "updating" && turn < 100; turn += 1) await Bun.sleep(0)
  expect(world.b.connectionState()).toEqual({ kind: "connected" })
  await world.coordinator.stop()
})

test("a host refusing the held question for any reason but not-held is final for that pass, never an upload", async () => {
  const world = fakeWorld([null], { askRefusal: () => new Error("The hosted station transfer was refused.") })
  await expect(world.coordinator.syncStation(workersInput)).rejects.toThrow("The hosted station transfer was refused.")
  expect(uploads(world)).toEqual([])
  await world.coordinator.stop()
})

test("a host that does not know the held question (an older host) gets the upload", async () => {
  const world = fakeWorld([null], { askRefusal: () => new Error("host.sync files must be an array.") })
  await world.coordinator.syncStation(workersInput)
  expect(uploads(world)).toHaveLength(1)
  await world.coordinator.stop()
})

test("only the coded not-held refusal earns the upload, not its sentence alone", async () => {
  const world = fakeWorld([null], { askRefusal: () => new Error("The hosted station transfer is not held.") })
  await expect(world.coordinator.syncStation(workersInput)).rejects.toThrow("not held")
  expect(uploads(world)).toEqual([])
  await world.coordinator.stop()
})

test("first remote discovery syncs complete bytes and explicitly activates on the hosting daemon", async () => {
  const world = fakeWorld([null])
  await world.coordinator.syncStation({
    directoryName: "workers-home",
    directory: "/stations/workers-home",
    stationId: "workers",
    title: "Workers",
    host: "dev-brian",
    terminalId: "fake", carries: [],
    fingerprint: "fp-1",
  })

  expect(world.calls).toEqual([
    {
      name: "host.sync",
      input: {
        machineId: "brian@dev.internal",
        stationId: "workers",
        fingerprint: "fp-1",
        transferDigest: transferredDigest,
      },
    },
    {
      name: "host.sync",
      input: {
        machineId: "brian@dev.internal",
        stationId: "workers",
        fingerprint: "fp-1",
        transferDigest: transferredDigest,
        files: [{ path: "tend.station.ts", contents: "Ynl0ZXM=" }],
      },
    },
    {
      name: "host.activate",
      input: {
        machineId: "brian@dev.internal",
        stationId: "workers",
        fingerprint: "fp-1",
        transferDigest: transferredDigest,
      },
    },
  ])
  expect(world.merger.machineForStation("workers")).toBe(
    "brian@dev.internal",
  )
  await world.coordinator.stop()
})

test("a skew the deployment adopted is the machine's visible fact while it reconnects", async () => {
  const world = fakeWorld([null], {
    skew: () => ({ remoteBuildId: "0.0.1-alpha.17", localBuildId: "0.0.1-alpha.16" }),
    streamEndsImmediately: true,
  })
  await world.coordinator.syncStation({
    directoryName: "workers-home",
    directory: "/stations/workers-home",
    stationId: "workers",
    title: "Workers",
    host: "dev-brian",
    terminalId: "fake", carries: [],
    fingerprint: "fp-1",
  })
  try {
    await awaitRetained(
      () => world.merger.current().stations[0]?.frame?.kind === "reconnecting",
    )
    const frame = world.merger.current().stations[0]?.frame
    expect(frame?.kind).toBe("reconnecting")
    expect(frame?.detail).toMatch(/^The machine "brian@dev.internal" is unreachable\./)
    expect(frame?.detail).toEndWith(
      " dev-brian runs Tend 0.0.1-alpha.17; this Tend is 0.0.1-alpha.16 and did not downgrade it. Upgrade this Tend, or choose the downgrade explicitly.",
    )
  } finally {
    await world.coordinator.stop()
  }
})

test("suspending a remote declaration is local-only and leaves no active claim", async () => {
  const world = fakeWorld([null])
  await world.coordinator.syncStation({
    directoryName: "workers-home",
    directory: "/stations/workers-home",
    stationId: "workers",
    title: "Workers",
    host: "dev-brian",
    terminalId: "fake", carries: [],
    fingerprint: "fp-1",
  })
  const before = world.calls.length
  await world.coordinator.suspendStation("workers")
  expect(world.calls).toHaveLength(before)
  expect(world.coordinator.ownershipForSource("workers-home")).toBeUndefined()
  expect(world.coordinator.ownershipClaims()).toEqual([])
  expect(world.coordinator.clientForStation("workers")).toBeUndefined()
  await world.coordinator.stop()
})

test("suspended ownership readiness succeeds while its unreachable machine reconnects in the background", async () => {
  const stateDirectory = await mkdtemp(join(tmpdir(), "tend-remote-suspended-"))
  try {
    const ledger = await openRemoteOwnershipLedger({ randomId: testIds(0), stateDirectory })
    await ledger.replace([{
      stationId: "workers",
      machineId: "brian@dev.internal",
      host: "dev-brian",
      sourceDirectory: "/stations/workers-home",
      sourceName: "workers-home",
      fingerprint: "fp-1",
      title: "Workers",
      terminalId: "fake",
      confirmed: true,
      suspended: true,
    }])
    let resolves = 0
    const coordinator = createRemoteStationCoordinator({ clock: testClock({ startsAt: 0 }), log: { info: () => {} }, randomId: testIds(0), runtime, carries: carryOwnerWithoutTrees(),
      gateway: {
        resolve: async () => { resolves += 1; throw new MachineUnavailable({ machineId: "brian@dev.internal" }) },
        stop: async () => {},
      },
      merger: createSnapshotMerger({ local: empty }),
      stateDirectory,
      collectFiles: async () => [...transferredFiles],
    })
    await expect(coordinator.ready()).resolves.toBeUndefined()
    await awaitRetained(() => resolves > 0)
    expect(coordinator.clientForMachine("brian@dev.internal")).toBeUndefined()
    expect(coordinator.ownershipClaims()).toEqual([])
    await coordinator.stop()
  } finally {
    await rm(stateDirectory, { recursive: true, force: true })
  }
})

test("a suspended generation fences an in-flight sync before it can restore a station target", async () => {
  let releaseSync!: () => void
  let enteredSync!: () => void
  const syncEntered = new Promise<void>((resolve) => { enteredSync = resolve })
  const syncReleased = new Promise<void>((resolve) => { releaseSync = resolve })
  const client: DaemonChannelClient = {
    openConversationStream: async () => { throw new Error("unused") },
    rpc: async (name, input) => {
      if (name !== "host.sync") throw new Error(`unexpected ${name}`)
      enteredSync()
      await syncReleased
      return { fingerprint: input.fingerprint, transferDigest: input.transferDigest, activeFingerprint: "fp-1" }
    },
    view: async () => "",
    ping: async () => true,
    readSnapshots: async () => {},
  }
  const machine: RemoteMachineHandle = {
    id: "brian@dev.internal", label: "dev-brian", deployDaemon: async () => client,
    wrapAttach: (command) => command,
  }
  const merger = createSnapshotMerger({ local: empty })
  const coordinator = createRemoteStationCoordinator({ clock: testClock({ startsAt: 0 }), log: { info: () => {} }, randomId: testIds(0), runtime, carries: carryOwnerWithoutTrees(),
    gateway: { resolve: async () => machine, stop: async () => {} },
    merger,
    collectFiles: async () => [...transferredFiles],
  })
  const syncing = coordinator.syncStation({
    directoryName: "workers-home", directory: "/stations/workers-home", stationId: "workers",
    title: "Workers", host: "dev-brian", terminalId: "fake", carries: [], fingerprint: "fp-1",
  })
  await syncEntered
  merger.machine(machine.id, machine.label).beginStream("daemon", "stream").publish({
    revision: 1,
    homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] }, tendy: { kind: "none" as const } }, gardens: [],
    stations: [{ ...remoteStation("workers", "Workers", machine.id), draw: { remote: true } }],
  })
  await coordinator.suspendStation("workers")
  releaseSync()
  await syncing
  expect(coordinator.clientForStation("workers")).toBeUndefined()
  expect(coordinator.ownershipClaims()).toEqual([])
  expect(merger.machineForStation("workers")).toBeUndefined()
  expect(merger.machineForSession("workers-session")).toBe(machine.id)
  await coordinator.stop()
})

test("suspension invalidates a sync paused before remote ownership is published", async () => {
  let collectCalls = 0
  let releaseCollection!: () => void
  let enteredCollection!: () => void
  const collectionEntered = new Promise<void>((resolve) => { enteredCollection = resolve })
  const collectionReleased = new Promise<void>((resolve) => { releaseCollection = resolve })
  const world = fakeWorld([null, null], {
    collectFiles: async () => {
      collectCalls += 1
      if (collectCalls === 1) return [...transferredFiles]
      enteredCollection()
      await collectionReleased
      return [...transferredFiles]
    },
  })
  const input = {
    directoryName: "workers-home", directory: "/stations/workers-home", stationId: "workers",
    title: "Workers", host: "dev-brian", terminalId: "fake", carries: [],
  }
  await world.coordinator.syncStation({ ...input, fingerprint: "fp-1" })
  const syncing = world.coordinator.syncStation({ ...input, fingerprint: "fp-2" })
  await collectionEntered
  await world.coordinator.suspendStation("workers")
  const callsBefore = world.calls.length
  releaseCollection()
  await syncing
  expect(world.coordinator.ownershipClaims()).toEqual([])
  expect(world.coordinator.clientForStation("workers")).toBeUndefined()
  expect(world.calls).toHaveLength(callsBefore)
  await world.coordinator.stop()
})

test("a later Work sync intentionally resumes a suspended same-id declaration", async () => {
  const world = fakeWorld([null, null])
  const input = {
    directoryName: "workers-home", directory: "/stations/workers-home", stationId: "workers",
    title: "Workers", host: "dev-brian", terminalId: "fake", carries: [],
  }
  await world.coordinator.syncStation({ ...input, fingerprint: "fp-1" })
  await world.coordinator.suspendStation("workers")
  await world.coordinator.syncStation({ ...input, fingerprint: "fp-2" })
  expect(world.coordinator.ownershipClaims()).toEqual([
    { stationId: "workers", sourceName: "workers-home", host: "dev-brian" },
  ])
  expect(world.coordinator.clientForStation("workers")).toBeDefined()
  expect(world.merger.current().stations.filter(({ id }) => id === "workers")).toHaveLength(1)
  await world.coordinator.stop()
})

test("a suspended generation fences the activation its sync has in flight", async () => {
  let releaseActivation!: () => void
  let enteredActivation!: () => void
  const activationEntered = new Promise<void>((resolve) => { enteredActivation = resolve })
  const activationReleased = new Promise<void>((resolve) => { releaseActivation = resolve })
  let activationCalls = 0
  const client: DaemonChannelClient = {
    openConversationStream: async () => { throw new Error("unused") },
    rpc: async (name, input) => {
      if (name === "host.sync") return { fingerprint: input.fingerprint, transferDigest: input.transferDigest, activeFingerprint: "fp-0" }
      if (name !== "host.activate") throw new Error(`unexpected ${name}`)
      activationCalls += 1
      enteredActivation()
      await activationReleased
      return { fingerprint: input.fingerprint, transferDigest: input.transferDigest, revision: 1 }
    },
    view: async () => "",
    ping: async () => true,
    readSnapshots: async () => {},
  }
  const machine: RemoteMachineHandle = {
    id: "brian@dev.internal", label: "dev-brian", deployDaemon: async () => client,
    wrapAttach: (command) => command,
  }
  const coordinator = createRemoteStationCoordinator({ clock: testClock({ startsAt: 0 }), log: { info: () => {} }, randomId: testIds(0), runtime, carries: carryOwnerWithoutTrees(),
    gateway: { resolve: async () => machine, stop: async () => {} },
    merger: createSnapshotMerger({ local: empty }),
    collectFiles: async () => [...transferredFiles],
  })
  const syncing = coordinator.syncStation({
    directoryName: "workers-home", directory: "/stations/workers-home", stationId: "workers",
    title: "Workers", host: "dev-brian", terminalId: "fake", carries: [], fingerprint: "fp-1",
  })
  await activationEntered
  await coordinator.suspendStation("workers")
  releaseActivation()
  await syncing
  expect(activationCalls).toBe(1)
  expect(coordinator.clientForStation("workers")).toBeUndefined()
  await coordinator.stop()
})

test("a suspended then resumed source cannot complete its older activation over the newer one", async () => {
  let releaseActivation!: () => void
  let enteredActivation!: () => void
  const activationEntered = new Promise<void>((resolve) => { enteredActivation = resolve })
  const activationReleased = new Promise<void>((resolve) => { releaseActivation = resolve })
  const acknowledgements: string[] = []
  const client: DaemonChannelClient = {
    openConversationStream: async () => { throw new Error("unused") },
    rpc: async (name, input) => {
      if (name === "host.sync") {
        return {
          fingerprint: input.fingerprint,
          transferDigest: input.transferDigest,
          activeFingerprint: "fp-0",
        }
      }
      if (name !== "host.activate") throw new Error(`unexpected ${name}`)
      if (input.acknowledgeAnswer === true) {
        acknowledgements.push(String(input.invocationId))
        return { fingerprint: "fp-1", transferDigest: input.transferDigest, revision: 1 }
      }
      if (input.fingerprint === "fp-1") {
        enteredActivation()
        await activationReleased
      }
      return { fingerprint: input.fingerprint, transferDigest: input.transferDigest, revision: 1 }
    },
    view: async () => "",
    ping: async () => true,
    readSnapshots: async () => {},
  }
  const machine: RemoteMachineHandle = {
    id: "brian@dev.internal", label: "dev-brian", deployDaemon: async () => client,
    wrapAttach: (command) => command,
  }
  const coordinator = createRemoteStationCoordinator({ clock: testClock({ startsAt: 0 }), log: { info: () => {} }, randomId: testIds(0), runtime, carries: carryOwnerWithoutTrees(),
    gateway: { resolve: async () => machine, stop: async () => {} },
    merger: createSnapshotMerger({ local: empty }),
    collectFiles: async () => [...transferredFiles],
  })
  const input = {
    directoryName: "workers-home", directory: "/stations/workers-home", stationId: "workers",
    title: "Workers", host: "dev-brian", terminalId: "fake", carries: [],
  }
  const older = coordinator.syncStation({ ...input, fingerprint: "fp-1" })
  await activationEntered
  await coordinator.suspendStation("workers")
  const newer = coordinator.syncStation({ ...input, fingerprint: "fp-2" })
  releaseActivation()
  await older
  await newer
  expect(acknowledgements).toEqual([])
  await expect(coordinator.activate("workers", "fp-1")).rejects.toThrow('The station "workers" has no update ready to reload.')
  await coordinator.stop()
})

test("confirmed unchanged ownership restores an active generation lost with the remote hosted root once the machine reconnects", async () => {
  let activeFingerprint: string | null = null
  let stagedFingerprint: string | null = null
  let durableEntries: readonly RemoteStationOwnership[] = []
  const calls: string[] = []
  let opens = 0
  let drop: (() => void) | undefined
  let opened = Promise.withResolvers<void>()
  const client: DaemonChannelClient = {
    openConversationStream: async () => {
      throw new Error("no conversation stream in this fixture")
    },
    rpc: async (name, input) => {
      calls.push(name)
      if (name === "host.sync") {
        if (activeFingerprint !== input.fingerprint) {
          stagedFingerprint = input.fingerprint as string
        }
        return {
          fingerprint: input.fingerprint,
          transferDigest: input.transferDigest,
          activeFingerprint,
        }
      }
      if (
        activeFingerprint !== input.fingerprint &&
        stagedFingerprint !== input.fingerprint
      ) {
        throw new Error("The requested station fingerprint has not been synced.")
      }
      activeFingerprint = input.fingerprint as string
      stagedFingerprint = null
      return {
        fingerprint: input.fingerprint,
        transferDigest: input.transferDigest,
        revision: 1,
      }
    },
    view: async () => "",
    ping: async () => true,
    readSnapshots: async ({ signal, onOpen, onClosed }) => {
      opens += 1
      onOpen({ daemonInstanceId: `daemon-${opens}`, streamId: `stream-${opens}` })
      opened.resolve()
      const dropped = await new Promise<boolean>((resolve) => {
        drop = () => resolve(true)
        signal?.addEventListener("abort", () => resolve(false), { once: true })
      })
      if (dropped) onClosed()
    },
  }
  const coordinator = createRemoteStationCoordinator({ clock: testClock({ startsAt: 0 }), log: { info: () => {} }, randomId: testIds(0), runtime, carries: carryOwnerWithoutTrees(),
    sleep: async () => {},
    gateway: {
      resolve: async () => ({
        id: "brian@dev.internal",
        label: "dev-brian",
        deployDaemon: async () => client,
        wrapAttach: (command) => command,
      }),
      stop: async () => {},
    },
    merger: createSnapshotMerger({ local: empty }),
    collectFiles: async () => [...transferredFiles],
    stateDirectory: "/unused-active-proof-ledger",
    openOwnershipLedger: async () => ({
      entries: [],
      retained: new Map(),
      retain: async () => {},
      replace: async (entries) => {
        durableEntries = entries.map((entry) => ({ ...entry }))
      },
    }),
  })
  const declaration = {
    directoryName: "workers-home",
    directory: "/stations/workers-home",
    stationId: "workers",
    title: "Workers",
    host: "dev-brian",
    terminalId: "fake", carries: [],
    fingerprint: "fp-1",
  }

  await coordinator.syncStation(declaration)
  expect(durableEntries).toEqual([
    expect.objectContaining({ stationId: "workers", confirmed: true }),
  ])
  await opened.promise
  await coordinator.syncStation(declaration)
  calls.length = 0

  await coordinator.syncStation(declaration)
  expect(calls).toEqual([])

  activeFingerprint = null
  stagedFingerprint = null
  opened = Promise.withResolvers<void>()
  drop?.()
  await opened.promise
  await coordinator.syncStation(declaration)

  expect(calls).toEqual(["host.activate", "host.sync", "host.activate"])
  expect(activeFingerprint as string | null).toBe("fp-1")
  expect(coordinator.ownershipClaims()).toEqual([
    { stationId: "workers", sourceName: "workers-home", host: "dev-brian" },
  ])
  expect(durableEntries).toHaveLength(1)
  await coordinator.stop()
})

test("an untransferable local graph is refused before remote ownership or machine side effects", async () => {
  const root = await mkdtemp(join(tmpdir(), "tend-remote-untransferable-"))
  const directory = join(root, "stations", "workers-home")
  const shared = join(root, "shared.ts")
  await mkdir(directory, { recursive: true })
  await writeFile(shared, `export const title = "shared"`)
  await writeFile(
    join(directory, "tend.station.ts"),
    `import { title } from ${JSON.stringify(shared)}\nexport default title\n`,
  )
  let resolves = 0
  let daemonStarts = 0
  let remoteCalls = 0
  const client: DaemonChannelClient = {
    openConversationStream: async () => {
      throw new Error("no conversation stream in this fixture")
    },
    rpc: async () => {
      remoteCalls += 1
      return {}
    },
    view: async () => "",
    ping: async () => true,
    readSnapshots: async () => {},
  }
  const gateway: RemoteMachineGateway = {
    resolve: async () => {
      resolves += 1
      return {
        id: "brian@dev.internal",
        label: "dev-brian",
        deployDaemon: async () => {
          daemonStarts += 1
          return client
        },
        wrapAttach: (command) => command,
      }
    },
    stop: async () => {},
  }
  const coordinator = createRemoteStationCoordinator({ clock: testClock({ startsAt: 0 }), log: { info: () => {} }, randomId: testIds(0), runtime, carries: carryOwnerWithoutTrees(),
    gateway,
    merger: createSnapshotMerger({ local: empty }),
    collectFiles: (directory) => collectTestTransferFiles(directory, runtime),
  })

  try {
    await expect(
      coordinator.syncStation({
        directoryName: "workers-home",
        directory,
        stationId: "workers",
        title: "Workers",
        host: "dev-brian",
        terminalId: "fake", carries: [],
        fingerprint: "fp-1",
      }),
    ).rejects.toThrow("The station transfer layout is ambiguous.")
    expect(resolves).toBe(0)
    expect(daemonStarts).toBe(0)
    expect(remoteCalls).toBe(0)
    expect(coordinator.ownershipClaims()).toEqual([])
  } finally {
    await coordinator.stop()
    await rm(root, { recursive: true, force: true })
  }
})

test("remote sync never sends collected bytes that do not produce the authored fingerprint", async () => {
  const root = await mkdtemp(join(tmpdir(), "tend-remote-snapshot-"))
  const directory = join(root, "workers-home")
  await mkdir(directory)
  const entry = join(directory, "tend.station.ts")
  await writeFile(entry, `export default "authored"\n`)
  const authored = await testFingerprinter(runtime)(directory)
  await writeFile(entry, `export default "changed-during-collection"\n`)

  const calls: Array<{ name: string; input: Record<string, unknown> }> = []
  let collections = 0
  let resolutions = 0
  const client: DaemonChannelClient = {
    openConversationStream: async () => {
      throw new Error("no conversation stream in this fixture")
    },
    rpc: async (name, input) => {
      calls.push({ name, input })
      return name === "host.sync"
        ? {
            fingerprint: input.fingerprint,
            transferDigest: input.transferDigest,
            activeFingerprint: null,
          }
        : {
            fingerprint: input.fingerprint,
            transferDigest: input.transferDigest,
            revision: 1,
          }
    },
    view: async () => "",
    ping: async () => true,
    readSnapshots: async ({ signal }) => {
      await new Promise<void>((resolve) =>
        signal?.addEventListener("abort", () => resolve(), { once: true }),
      )
    },
  }
  const gateway: RemoteMachineGateway = {
    resolve: async () => {
      resolutions += 1
      return {
        id: "brian@dev.internal",
        label: "dev-brian",
        deployDaemon: async () => client,
        wrapAttach: (command) => command,
      }
    },
    stop: async () => {},
  }
  const coordinator = createRemoteStationCoordinator({ clock: testClock({ startsAt: 0 }), log: { info: () => {} }, randomId: testIds(0), runtime, carries: carryOwnerWithoutTrees(),
    gateway,
    merger: createSnapshotMerger({ local: empty }),
    collectSnapshot: async () => {
      collections += 1
      return collectTestTransferSnapshot(directory, runtime)
    },
  })
  const input = {
    directoryName: "workers-home",
    directory,
    stationId: "workers",
    title: "Workers",
    host: "dev-brian",
    terminalId: "fake", carries: [],
    fingerprint: authored.whole,
  }

  try {
    let retired = false
    await coordinator.syncStation(input, async () => { retired = true })
    expect(retired).toBe(false)
    expect(collections).toBe(2)
    expect(resolutions).toBe(0)
    expect(calls).toEqual([])
  } finally {
    await coordinator.stop()
    await rm(root, { recursive: true, force: true })
  }
})

test("transfer preparation precedes local retirement, and failed retirement prevents remote authority", async () => {
  let collected = false
  const world = fakeWorld([null], { collectFiles: async () => {
    collected = true
    return [...transferredFiles]
  } })
  const input = { directoryName: "station", directory: "/stations/station", stationId: "station",
    title: "Station", host: "isolated", terminalId: "fake", carries: [], fingerprint: "fp-1" }
  try {
    const failure = new Error("durable local retirement failed")
    await expect(world.coordinator.syncStation(input, async () => {
      expect(collected).toBe(true)
      expect(world.calls).toEqual([])
      throw failure
    })).rejects.toBe(failure)
    expect(world.coordinator.ownershipClaims()).toEqual([])
    expect(world.calls).toEqual([])
    await world.coordinator.syncStation(input, async () => false)
    expect(world.coordinator.ownershipClaims()).toEqual([])
    expect(world.calls).toEqual([])
    await world.coordinator.syncStation(input, async () => {
      expect(collected).toBe(true)
      expect(world.calls).toEqual([])
    })
    expect(world.calls.some(call => call.name === "host.activate")).toBe(true)
  } finally { await world.coordinator.stop() }
})

test("an ABA retry sends the fingerprint and digest of the one accepted byte snapshot", async () => {
  const root = await mkdtemp(join(tmpdir(), "tend-remote-snapshot-aba-"))
  const directory = join(root, "workers-home")
  await mkdir(directory)
  const entry = join(directory, "tend.station.ts")
  const authoredSource = `export default "authored"\n`
  await writeFile(entry, authoredSource)
  const authored = await collectTestTransferSnapshot(directory, runtime)
  await writeFile(entry, `export default "temporary-edit"\n`)

  const calls: Array<{ name: string; input: Record<string, unknown> }> = []
  let collections = 0
  let acceptedSnapshot: Awaited<
    ReturnType<typeof collectTestTransferSnapshot>
  > | undefined
  const client: DaemonChannelClient = {
    openConversationStream: async () => {
      throw new Error("no conversation stream in this fixture")
    },
    rpc: async (name, input) => {
      if (name === "host.sync" && input.files === undefined) throw new TransferNotHeld()
      calls.push({ name, input })
      return name === "host.sync"
        ? {
            fingerprint: input.fingerprint,
            transferDigest: input.transferDigest,
            activeFingerprint: null,
          }
        : {
            fingerprint: input.fingerprint,
            transferDigest: input.transferDigest,
            revision: 1,
          }
    },
    view: async () => "",
    ping: async () => true,
    readSnapshots: async ({ signal }) => {
      await new Promise<void>((resolve) =>
        signal?.addEventListener("abort", () => resolve(), { once: true }),
      )
    },
  }
  const coordinator = createRemoteStationCoordinator({ clock: testClock({ startsAt: 0 }), log: { info: () => {} }, randomId: testIds(0), runtime, carries: carryOwnerWithoutTrees(),
    gateway: {
      resolve: async () => ({
        id: "brian@dev.internal",
        label: "dev-brian",
        deployDaemon: async () => client,
        wrapAttach: (command) => command,
      }),
      stop: async () => {},
    },
    merger: createSnapshotMerger({ local: empty }),
    collectSnapshot: async () => {
      collections += 1
      const snapshot = await collectTestTransferSnapshot(directory, runtime)
      if (collections === 1) {
        await writeFile(entry, authoredSource)
      } else {
        acceptedSnapshot = snapshot
      }
      return snapshot
    },
  })

  try {
    await coordinator.syncStation({
      directoryName: "workers-home",
      directory,
      stationId: "workers",
      title: "Workers",
      host: "dev-brian",
      terminalId: "fake", carries: [],
      fingerprint: authored.fingerprint.whole,
    })
    expect(collections).toBe(2)
    expect(Object.isFrozen(acceptedSnapshot)).toBe(true)
    expect(Object.isFrozen(acceptedSnapshot!.files)).toBe(true)
    expect(Object.isFrozen(acceptedSnapshot!.files[0])).toBe(true)
    expect(Object.isFrozen(acceptedSnapshot!.fingerprint)).toBe(true)
    expect(calls[0]).toEqual({
      name: "host.sync",
      input: {
        machineId: "brian@dev.internal",
        stationId: "workers",
        fingerprint: acceptedSnapshot!.fingerprint.whole,
        transferDigest: acceptedSnapshot!.transferDigest,
        files: acceptedSnapshot!.files,
      },
    })
    expect(acceptedSnapshot!.fingerprint.whole).toBe(authored.fingerprint.whole)
  } finally {
    await coordinator.stop()
    await rm(root, { recursive: true, force: true })
  }
})

test("an older active fingerprint on the host leads to host.activate of what synced, never a pending version", async () => {
  const world = fakeWorld(["fp-1"])
  await world.coordinator.syncStation({
    directoryName: "workers",
    directory: "/stations/workers",
    stationId: "workers",
    title: "Workers",
    host: "dev-brian",
    terminalId: "fake", carries: [],
    fingerprint: "fp-2",
  })

  expect(world.calls.map(({ name }) => name)).toEqual(["host.sync", "host.sync", "host.activate"])
  expect(world.calls[2]!.input).toMatchObject({ stationId: "workers", fingerprint: "fp-2" })
  expect(Object.keys(world.merger.current().stations[0]!)).not.toContain("pendingVersion")
  await expect(world.coordinator.activate("workers", null)).rejects.toThrow()
  await world.coordinator.stop()
})

test("a delegated station keeps its remote record and overlays a failed local reload", async () => {
  let publishRemote: (() => void) | undefined
  const client: DaemonChannelClient = {
    openConversationStream: async () => {
      throw new Error("no conversation stream in this fixture")
    },
    rpc: async (name, input) =>
      name === "host.sync"
        ? {
            fingerprint: input.fingerprint,
            transferDigest: input.transferDigest,
            activeFingerprint: null,
          }
        : {
            fingerprint: input.fingerprint,
            transferDigest: input.transferDigest,
            revision: 1,
          },
    view: async () => "",
    ping: async () => true,
    readSnapshots: async (handlers) => {
      publishRemote = () => {
        handlers.onOpen({ daemonInstanceId: "daemon", streamId: "stream" })
        void handlers.onSnapshot({
          revision: 1,
          homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] }, tendy: { kind: "none" as const } }, gardens: [],
          stations: [
            {
              id: "workers",
              title: "Workers",
              updatedRevision: 1,
              draw: { lastGood: true },
              childRoles: [],
              view: null,
              sessions: [],
              frame: null,
            },
          ],
        })
      }
      await new Promise<void>((resolve) =>
        handlers.signal?.addEventListener("abort", () => resolve(), {
          once: true,
        }),
      )
    },
  }
  const gateway: RemoteMachineGateway = {
    resolve: async () => ({
      id: "brian@dev.internal",
      label: "dev-brian",
      deployDaemon: async () => client,
      wrapAttach: (command) => command,
    }),
    stop: async () => {},
  }
  const merger = createSnapshotMerger({ local: empty })
  const coordinator = createRemoteStationCoordinator({ clock: testClock({ startsAt: 0 }), log: { info: () => {} }, randomId: testIds(0), runtime, carries: carryOwnerWithoutTrees(),
    gateway,
    merger,
    collectFiles: async () => [...transferredFiles],
  })
  await coordinator.syncStation({
    directoryName: "workers-home",
    directory: "/stations/workers-home",
    stationId: "workers",
    title: "Workers",
    host: "dev-brian",
    terminalId: "fake", carries: [],
    fingerprint: "fp-1",
  })
  for (let turn = 0; publishRemote === undefined && turn < 20; turn += 1) {
    await Bun.sleep(0)
  }
  publishRemote?.()
  await Bun.sleep(0)

  coordinator.setReloadFailure("workers", "Unexpected token")
  expect(merger.current().stations).toEqual([
    expect.objectContaining({
      id: "workers",
      draw: { lastGood: true },
      frame: { kind: "reload-failing", detail: "Unexpected token" },
    }),
  ])

  coordinator.setReloadFailure("workers", null)
  expect(merger.current().stations[0]?.frame).toBeNull()
  await coordinator.stop()
})

test("removing a remote declaration retires it through the existing hosting pair", async () => {
  const world = fakeWorld([null])
  await world.coordinator.syncStation({
    directoryName: "workers",
    directory: "/stations/workers",
    stationId: "workers",
    title: "Workers",
    host: "dev-brian",
    terminalId: "fake", carries: [],
    fingerprint: "fp-1",
  })

  await expect(world.coordinator.removeStation("workers")).resolves.toBe(true)

  expect(world.calls.slice(-2)).toEqual([
    {
      name: "host.sync",
      input: {
        machineId: "brian@dev.internal",
        stationId: "workers",
        fingerprint: expect.stringMatching(/^[0-9a-f]{64}$/),
        transferDigest: digestEncodedStationTransferFiles([]),
        removed: true,
      },
    },
    {
      name: "host.activate",
      input: {
        machineId: "brian@dev.internal",
        stationId: "workers",
        fingerprint: expect.stringMatching(/^[0-9a-f]{64}$/),
        transferDigest: digestEncodedStationTransferFiles([]),
      },
    },
  ])
  expect(world.merger.machineForStation("workers")).toBeUndefined()
  await world.coordinator.stop()
})

test("a rejected initial ownership write publishes no remote claim and an exact retry converges", async () => {
  const persistenceFailure = new Error("initial ownership persistence failed")
  let failNextWrite = true
  let durableEntries: readonly RemoteStationOwnership[] = []
  let daemonStarts = 0
  const calls: string[] = []
  const client: DaemonChannelClient = {
    openConversationStream: async () => {
      throw new Error("no conversation stream in this fixture")
    },
    rpc: async (name, input) => {
      calls.push(name)
      return name === "host.sync"
        ? {
            fingerprint: input.fingerprint,
            transferDigest: input.transferDigest,
            activeFingerprint: null,
          }
        : {
            fingerprint: input.fingerprint,
            transferDigest: input.transferDigest,
            revision: 1,
          }
    },
    view: async () => "",
    ping: async () => true,
    readSnapshots: async ({ signal }) => {
      await new Promise<void>((resolve) =>
        signal?.addEventListener("abort", () => resolve(), { once: true }),
      )
    },
  }
  const merger = createSnapshotMerger({ local: empty })
  const coordinator = createRemoteStationCoordinator({ clock: testClock({ startsAt: 0 }), log: { info: () => {} }, randomId: testIds(0), runtime, carries: carryOwnerWithoutTrees(),
    gateway: {
      resolve: async () => ({
        id: "brian@dev.internal",
        label: "dev-brian",
        deployDaemon: async () => {
          daemonStarts += 1
          return client
        },
        wrapAttach: (command) => command,
      }),
      stop: async () => {},
    },
    merger,
    collectFiles: async () => [...transferredFiles],
    stateDirectory: "/unused-initial-claim-ledger",
    openOwnershipLedger: async () => ({
      entries: [],
      retained: new Map(),
      retain: async () => {},
      replace: async (entries) => {
        if (failNextWrite) {
          failNextWrite = false
          throw persistenceFailure
        }
        durableEntries = entries.map((entry) => ({ ...entry }))
      },
    }),
  })
  const declaration = {
    directoryName: "workers-home",
    directory: "/stations/workers-home",
    stationId: "workers",
    title: "Workers",
    host: "dev-brian",
    terminalId: "fake", carries: [],
    fingerprint: "fp-1",
  }

  await expect(coordinator.syncStation(declaration)).rejects.toBe(
    persistenceFailure,
  )

  expect(durableEntries).toEqual([])
  expect(coordinator.ownershipClaims()).toEqual([])
  expect(coordinator.ownershipForSource("workers-home")).toBeUndefined()
  expect(coordinator.machineForStation("workers")).toBeUndefined()
  expect(coordinator.clientForStation("workers")).toBeUndefined()
  expect(merger.machineForStation("workers")).toBeUndefined()
  expect(merger.current().stations).toEqual([])
  expect(daemonStarts).toBe(0)
  expect(calls).toEqual([])

  await expect(coordinator.syncStation(declaration)).resolves.toBeUndefined()
  expect(durableEntries).toEqual([
    expect.objectContaining({
      stationId: "workers",
      sourceName: "workers-home",
      fingerprint: "fp-1",
      confirmed: true,
    }),
  ])
  expect(coordinator.ownershipClaims()).toEqual([
    { stationId: "workers", sourceName: "workers-home", host: "dev-brian" },
  ])
  expect(coordinator.ownershipForSource("workers-home")).toEqual({
    stationId: "workers",
  })
  expect(coordinator.machineForStation("workers")).toBe(
    "brian@dev.internal",
  )
  expect(coordinator.clientForStation("workers")).toBe(client)
  expect(merger.machineForStation("workers")).toBe(
    "brian@dev.internal",
  )
  expect(merger.current().stations.map(({ id }) => id)).toEqual(["workers"])
  expect(calls).toEqual(["host.sync", "host.activate"])
  await coordinator.stop()
})

test("a hosted station stops exposing its stale client after the machine stream parks", async () => {
  const streamRelease = Promise.withResolvers<void>()
  let streamStarted = false
  const client: DaemonChannelClient = {
    openConversationStream: async () => { throw new Error("no conversation stream in this fixture") },
    rpc: async (name, input) => {
      if (name === "host.sync") return { fingerprint: input.fingerprint, transferDigest: input.transferDigest, activeFingerprint: null }
      return { fingerprint: input.fingerprint, transferDigest: input.transferDigest, revision: 1 }
    },
    view: async () => "",
    ping: async () => true,
    readSnapshots: async () => {
      streamStarted = true
      await streamRelease.promise
      throw new StreamObjectError("resource-limit", "stream parked")
    },
  }
  const merger = createSnapshotMerger({ local: empty })
  const coordinator = createRemoteStationCoordinator({ clock: testClock({ startsAt: 0 }), log: { info: () => {} }, randomId: testIds(0), runtime, carries: carryOwnerWithoutTrees(),
    gateway: {
      resolve: async () => ({ id: "brian@dev.internal", label: "dev-brian", deployDaemon: async () => client, wrapAttach: command => command }),
      stop: async () => {},
    },
    merger,
    collectFiles: async () => [...transferredFiles],
  })

  await coordinator.syncStation({
    directoryName: "workers-home",
    directory: "/stations/workers-home",
    stationId: "workers",
    title: "Workers",
    host: "dev-brian",
    terminalId: "terminal-v1",
    carries: [],
    fingerprint: "fp-1",
  })
  expect(coordinator.clientForStation("workers")).toBe(client)
  expect(coordinator.clientForMachine("brian@dev.internal")).toBe(client)
  for (let turn = 0; !streamStarted && turn < 20; turn += 1) await Bun.sleep(0)
  expect(streamStarted).toBe(true)

  streamRelease.resolve()
  for (let turn = 0; coordinator.clientForMachine("brian@dev.internal") !== undefined && turn < 20; turn += 1) await Bun.sleep(0)

  expect(coordinator.clientForMachine("brian@dev.internal")).toBeUndefined()
  expect(coordinator.clientForStation("workers")).toBeUndefined()
  await coordinator.stop()
})

const parkedRetirementWorld = async (reconnect: "client" | "unavailable" = "client") => {
  const parkedError = new StreamObjectError("resource-limit", "stream parked")
  const staleClientUsed = new Error("stale client used for retirement")
  const staleStreamParked = Promise.withResolvers<void>()
  let staleClientMustNotBeUsed = false
  let deployments = 0
  const calls: Array<{ client: string; name: string; input: Record<string, unknown> }> = []
  const answer = (name: string, input: Record<string, unknown>) => name === "host.sync"
    ? { fingerprint: input.fingerprint, transferDigest: input.transferDigest, activeFingerprint: input.removed === true ? "fp-1" : null }
    : { fingerprint: input.fingerprint, transferDigest: input.transferDigest, revision: 1 }
  const staleClient: DaemonChannelClient = {
    openConversationStream: async () => { throw new Error("no conversation stream in this fixture") },
    rpc: async (name, input) => {
      if (staleClientMustNotBeUsed) throw staleClientUsed
      calls.push({ client: "stale", name, input })
      return answer(name, input)
    },
    view: async () => "",
    ping: async () => true,
    readSnapshots: async ({ onOpen }) => {
      onOpen({ daemonInstanceId: "daemon-stale", streamId: "stream-stale" })
      staleStreamParked.resolve()
      throw parkedError
    },
  }
  const reconnectedClient: DaemonChannelClient = {
    openConversationStream: async () => { throw new Error("no conversation stream in this fixture") },
    rpc: async (name, input) => {
      calls.push({ client: "reconnected", name, input })
      return answer(name, input)
    },
    view: async () => "",
    ping: async () => true,
    readSnapshots: async ({ signal }) => {
      await new Promise<void>((resolve) =>
        signal?.addEventListener("abort", () => resolve(), { once: true }),
      )
    },
  }
  const coordinator = createRemoteStationCoordinator({ clock: testClock({ startsAt: 0 }), log: { info: () => {} }, randomId: testIds(0), runtime, carries: carryOwnerWithoutTrees(),
    gateway: {
      resolve: async () => ({
        id: "brian@dev.internal",
        label: "dev-brian",
        deployDaemon: async () => {
          deployments += 1
          if (deployments > 1 && reconnect === "unavailable") throw new MachineUnavailable({ machineId: "brian@dev.internal" })
          return deployments === 1 ? staleClient : reconnectedClient
        },
        wrapAttach: (command) => command,
      }),
      stop: async () => {},
    },
    merger: createSnapshotMerger({ local: empty }),
    collectFiles: async () => [...transferredFiles],
  })
  await coordinator.syncStation({
    directoryName: "workers-home",
    directory: "/stations/workers-home",
    stationId: "workers",
    title: "Workers",
    host: "dev-brian",
    terminalId: "fake", carries: [],
    fingerprint: "fp-1",
  })
  await staleStreamParked.promise
  staleClientMustNotBeUsed = true
  for (let turn = 0; coordinator.clientForMachine("brian@dev.internal") !== undefined && turn < 20; turn += 1) await Bun.sleep(0)
  await expect(coordinator.connectForMachine("brian@dev.internal")).rejects.toBe(parkedError)
  calls.length = 0
  return { coordinator, calls, deployments: () => deployments }
}

test("removing a station after a parked stream retires through a reconnected client", async () => {
  const world = await parkedRetirementWorld()

  await expect(world.coordinator.removeStation("workers")).resolves.toBe(true)

  expect(world.deployments()).toBe(2)
  expect(world.calls).toEqual([
    {
      client: "reconnected",
      name: "host.sync",
      input: {
        machineId: "brian@dev.internal",
        stationId: "workers",
        fingerprint: expect.stringMatching(/^[0-9a-f]{64}$/),
        transferDigest: digestEncodedStationTransferFiles([]),
        removed: true,
      },
    },
    {
      client: "reconnected",
      name: "host.activate",
      input: {
        machineId: "brian@dev.internal",
        stationId: "workers",
        fingerprint: expect.stringMatching(/^[0-9a-f]{64}$/),
        transferDigest: digestEncodedStationTransferFiles([]),
      },
    },
  ])
  expect(world.coordinator.ownershipClaims()).toEqual([])
  await world.coordinator.stop()
})

test("releasing a station after a parked stream drops the pin when reconnect is unavailable", async () => {
  const world = await parkedRetirementWorld("unavailable")

  await expect(world.coordinator.releaseStation("workers")).resolves.toBeUndefined()

  expect(world.deployments()).toBe(2)
  expect(world.calls).toEqual([])
  expect(world.coordinator.ownershipClaims()).toEqual([])
  expect(world.coordinator.machineForStation("workers")).toBeUndefined()
  await world.coordinator.stop()
})

test("a rejected replacement ownership write preserves the exact durable generation and projection until retry", async () => {
  const persistenceFailure = new Error("replacement ownership persistence failed")
  let failNextWrite = false
  let durableEntries: readonly RemoteStationOwnership[] = []
  let activeFingerprint: string | null = null
  const calls: string[] = []
  const client: DaemonChannelClient = {
    openConversationStream: async () => {
      throw new Error("no conversation stream in this fixture")
    },
    rpc: async (name, input) => {
      calls.push(name)
      if (name === "host.sync") {
        return {
          fingerprint: input.fingerprint,
          transferDigest: input.transferDigest,
          activeFingerprint,
        }
      }
      activeFingerprint = input.fingerprint as string
      return {
        fingerprint: input.fingerprint,
        transferDigest: input.transferDigest,
        revision: 1,
      }
    },
    view: async () => "",
    ping: async () => true,
    readSnapshots: async ({ signal }) => {
      await new Promise<void>((resolve) =>
        signal?.addEventListener("abort", () => resolve(), { once: true }),
      )
    },
  }
  const merger = createSnapshotMerger({ local: empty })
  const coordinator = createRemoteStationCoordinator({ clock: testClock({ startsAt: 0 }), log: { info: () => {} }, randomId: testIds(0), runtime, carries: carryOwnerWithoutTrees(),
    gateway: {
      resolve: async () => ({
        id: "brian@dev.internal",
        label: "dev-brian",
        deployDaemon: async () => client,
        wrapAttach: (command) => command,
      }),
      stop: async () => {},
    },
    merger,
    collectFiles: async () => [...transferredFiles],
    stateDirectory: "/unused-replacement-claim-ledger",
    openOwnershipLedger: async () => ({
      entries: [],
      retained: new Map(),
      retain: async () => {},
      replace: async (entries) => {
        if (failNextWrite) {
          failNextWrite = false
          throw persistenceFailure
        }
        durableEntries = entries.map((entry) => ({ ...entry }))
      },
    }),
  })
  const initial = {
    directoryName: "workers-home",
    directory: "/stations/workers-home",
    stationId: "workers",
    title: "Workers",
    host: "dev-brian",
    terminalId: "terminal-v1",
    carries: [],
    fingerprint: "fp-1",
  }
  const replacement = {
    ...initial,
    directoryName: "workers-renamed",
    directory: "/stations/workers-renamed",
    title: "Workers renamed",
    host: "dev-brian-renamed",
    terminalId: "terminal-v2",
    fingerprint: "fp-2",
  }

  await coordinator.syncStation(initial)
  const priorDurable = durableEntries.map((entry) => ({ ...entry }))
  const priorProjection = structuredClone(merger.current())
  const callsBeforeReplacement = [...calls]
  failNextWrite = true

  await expect(coordinator.syncStation(replacement)).rejects.toBe(
    persistenceFailure,
  )

  expect(durableEntries).toEqual(priorDurable)
  expect(coordinator.ownershipClaims()).toEqual([
    { stationId: "workers", sourceName: "workers-home", host: "dev-brian" },
  ])
  expect(coordinator.ownershipForSource("workers-home")).toEqual({
    stationId: "workers",
  })
  expect(coordinator.ownershipForSource("workers-renamed")).toBeUndefined()
  expect(coordinator.machineForStation("workers")).toBe(
    "brian@dev.internal",
  )
  expect(coordinator.terminalForStation("workers")).toBe("terminal-v1")
  expect(coordinator.clientForStation("workers")).toBe(client)
  expect(merger.machineForStation("workers")).toBe(
    "brian@dev.internal",
  )
  expect(merger.current()).toEqual(priorProjection)
  expect(calls).toEqual(callsBeforeReplacement)

  await expect(coordinator.syncStation(replacement)).resolves.toBeUndefined()
  expect(durableEntries).toEqual([
    {
      stationId: "workers",
      machineId: "brian@dev.internal",
      host: "dev-brian-renamed",
      sourceDirectory: "/stations/workers-renamed",
      sourceName: "workers-renamed",
      fingerprint: "fp-2",
      title: "Workers renamed",
      terminalId: "terminal-v2",
      confirmed: true,
    },
  ])
  expect(coordinator.ownershipClaims()).toEqual([
    { stationId: "workers", sourceName: "workers-renamed", host: "dev-brian-renamed" },
  ])
  expect(coordinator.ownershipForSource("workers-home")).toBeUndefined()
  expect(coordinator.ownershipForSource("workers-renamed")).toEqual({
    stationId: "workers",
  })
  expect(coordinator.terminalForStation("workers")).toBe("terminal-v2")
  expect(merger.current().stations).toEqual([
    expect.objectContaining({
      id: "workers",
      title: "Workers renamed",
    }),
  ])
  expect(calls).toEqual([...callsBeforeReplacement, "host.sync", "host.activate"])
  await coordinator.stop()
})

test("a failed ownership removal keeps the retired claim authoritative until an exact retry commits", async () => {
  const persistenceFailure = new Error("local ownership removal failed")
  let failRemovalPersistence = false
  let durableEntries: readonly RemoteStationOwnership[] = []
  const calls: Array<{ name: string; input: Record<string, unknown> }> = []
  const client: DaemonChannelClient = {
    openConversationStream: async () => {
      throw new Error("no conversation stream in this fixture")
    },
    rpc: async (name, input) => {
      calls.push({ name, input })
      return name === "host.sync"
        ? {
            fingerprint: input.fingerprint,
            transferDigest: input.transferDigest,
            activeFingerprint: input.removed === true ? "fp-1" : null,
          }
        : {
            fingerprint: input.fingerprint,
            transferDigest: input.transferDigest,
            revision: 1,
          }
    },
    view: async () => "",
    ping: async () => true,
    readSnapshots: async ({ signal }) => {
      await new Promise<void>((resolve) =>
        signal?.addEventListener("abort", () => resolve(), { once: true }),
      )
    },
  }
  const merger = createSnapshotMerger({ local: empty })
  const coordinator = createRemoteStationCoordinator({ clock: testClock({ startsAt: 0 }), log: { info: () => {} }, randomId: testIds(0), runtime, carries: carryOwnerWithoutTrees(),
    gateway: {
      resolve: async () => ({
        id: "brian@dev.internal",
        label: "dev-brian",
        deployDaemon: async () => client,
        wrapAttach: (command) => command,
      }),
      stop: async () => {},
    },
    merger,
    collectFiles: async () => [...transferredFiles],
    stateDirectory: "/unused-removal-ledger",
    openOwnershipLedger: async () => ({
      entries: [],
      retained: new Map(),
      retain: async () => {},
      replace: async (entries) => {
        if (failRemovalPersistence && entries.length === 0) {
          failRemovalPersistence = false
          throw persistenceFailure
        }
        durableEntries = entries.map((entry) => ({ ...entry }))
      },
    }),
  })
  const owner = {
    directoryName: "workers-home",
    directory: "/stations/workers-home",
    stationId: "workers",
    title: "Workers",
    host: "dev-brian",
    terminalId: "fake", carries: [],
    fingerprint: "fp-1",
  }

  await coordinator.syncStation(owner)
  failRemovalPersistence = true
  await expect(coordinator.removeStation("workers")).rejects.toBe(
    persistenceFailure,
  )

  expect(coordinator.ownershipClaims()).toEqual([
    { stationId: "workers", sourceName: "workers-home", host: "dev-brian" },
  ])
  expect(coordinator.machineForStation("workers")).toBe(
    "brian@dev.internal",
  )
  expect(durableEntries.map(({ stationId }) => stationId)).toEqual([
    "workers",
  ])
  const callsAfterRemoteRetirement = calls.length
  await expect(
    coordinator.syncStation({
      ...owner,
      directory: "/stations/competing-workers-home",
      stationId: "reviewers",
      title: "Reviewers",
      fingerprint: "fp-reviewers",
    }),
  ).rejects.toThrow("The remote station ownership ledger is invalid.")
  expect(calls).toHaveLength(callsAfterRemoteRetirement)

  await expect(coordinator.removeStation("workers")).resolves.toBe(true)
  expect(calls).toHaveLength(callsAfterRemoteRetirement)
  expect(coordinator.ownershipClaims()).toEqual([])
  expect(durableEntries).toEqual([])
  expect(merger.machineForStation("workers")).toBeUndefined()
  await coordinator.stop()
})

test("a restart retires a remotely owned station whose source disappeared while offline", async () => {
  const stateDirectory = await mkdtemp(join(tmpdir(), "tend-remote-ledger-"))
  const calls: Array<{ name: string; input: Record<string, unknown> }> = []
  const client: DaemonChannelClient = {
    openConversationStream: async () => {
      throw new Error("no conversation stream in this fixture")
    },
    rpc: async (name, input) => {
      calls.push({ name, input })
      if (name === "host.sync") {
        return {
          fingerprint: input.fingerprint,
          transferDigest: input.transferDigest,
          activeFingerprint: input.removed === true ? "fp-1" : null,
        }
      }
      return {
        fingerprint: input.fingerprint,
        transferDigest: input.transferDigest,
        revision: 1,
      }
    },
    view: async () => "",
    ping: async () => true,
    readSnapshots: async ({ signal }) => {
      await new Promise<void>((resolve) =>
        signal?.addEventListener("abort", () => resolve(), { once: true }),
      )
    },
  }
  const gateway: RemoteMachineGateway = {
    resolve: async () => ({
      id: "brian@dev.internal",
      label: "dev-brian",
      deployDaemon: async () => client,
      wrapAttach: (command) => command,
    }),
    stop: async () => {},
  }
  const open = () =>
    createRemoteStationCoordinator({ clock: testClock({ startsAt: 0 }), log: { info: () => {} }, randomId: testIds(0), runtime, carries: carryOwnerWithoutTrees(),
      gateway,
      merger: createSnapshotMerger({ local: empty }),
      collectFiles: async () => [...transferredFiles],
      stateDirectory,
    })

  try {
    const beforeRestart = open()
    await beforeRestart.syncStation({
      directoryName: "workers-home",
      directory: "/stations/workers-home",
      stationId: "workers",
      title: "Workers",
      host: "dev-brian",
      terminalId: "fake", carries: [],
      fingerprint: "fp-1",
    })
    await beforeRestart.stop()
    calls.length = 0

    const restarted = open()
    await restarted.ready()
    await restarted.reconcileSources([])

    expect(calls.map(({ name }) => name)).toEqual([
      "host.sync",
      "host.activate",
    ])
    expect(calls[0]?.input.removed).toBe(true)
    expect(restarted.machineForStation("workers")).toBeUndefined()
    await restarted.stop()
  } finally {
    await rm(stateDirectory, { recursive: true, force: true })
  }
})

test("an unreachable retirement stays durable across restart and retries on recovery", async () => {
  const stateDirectory = await mkdtemp(join(tmpdir(), "tend-remote-retry-"))
  const calls: string[] = []
  let reachable = true
  const client: DaemonChannelClient = {
    openConversationStream: async () => {
      throw new Error("no conversation stream in this fixture")
    },
    rpc: async (name, input) => {
      calls.push(name)
      return name === "host.sync"
        ? {
            fingerprint: input.fingerprint,
            transferDigest: input.transferDigest,
            activeFingerprint: input.removed === true ? "fp-1" : null,
          }
        : {
            fingerprint: input.fingerprint,
            transferDigest: input.transferDigest,
            revision: 1,
          }
    },
    view: async () => "",
    ping: async () => true,
    readSnapshots: async ({ signal }) => {
      await new Promise<void>((resolve) =>
        signal?.addEventListener("abort", () => resolve(), { once: true }),
      )
    },
  }
  const gateway: RemoteMachineGateway = {
    resolve: async () => ({
      id: "brian@dev.internal",
      label: "dev-brian",
      deployDaemon: async () => {
        if (!reachable) {
          throw new MachineUnavailable({ machineId: "brian@dev.internal" })
        }
        return client
      },
      wrapAttach: (command) => command,
    }),
    stop: async () => {},
  }
  const open = () =>
    createRemoteStationCoordinator({ clock: testClock({ startsAt: 0 }), log: { info: () => {} }, randomId: testIds(0), runtime, carries: carryOwnerWithoutTrees(),
      gateway,
      merger: createSnapshotMerger({ local: empty }),
      collectFiles: async () => [...transferredFiles],
      stateDirectory,
    })

  try {
    const owner = open()
    await owner.syncStation({
      directoryName: "workers-home",
      directory: "/stations/workers-home",
      stationId: "workers",
      title: "Workers",
      host: "dev-brian",
      terminalId: "fake", carries: [],
      fingerprint: "fp-1",
    })
    await owner.stop()
    calls.length = 0

    reachable = false
    const unreachable = open()
    await unreachable.ready()
    expect(unreachable.ownershipClaims()).toEqual([
      { stationId: "workers", sourceName: "workers-home", host: "dev-brian" },
    ])
    await unreachable.reconcileSources([])
    expect(unreachable.ownershipClaims()).toEqual([
      { stationId: "workers", sourceName: "workers-home", host: "dev-brian" },
    ])
    expect(unreachable.machineForStation("workers")).toBe(
      "brian@dev.internal",
    )
    expect(unreachable.machineIds()).toEqual(["brian@dev.internal"])
    await unreachable.stop()

    reachable = true
    const recovered = open()
    await recovered.ready()
    await recovered.reconcileSources([])
    expect(calls).toEqual(["host.sync", "host.activate"])
    expect(recovered.machineForStation("workers")).toBeUndefined()
    await recovered.stop()
  } finally {
    await rm(stateDirectory, { recursive: true, force: true })
  }
})

test("reconciliation drains every removed source before reporting the first retirement failure", async () => {
  const removalFingerprints = new Map<string, string>()
  const retirementCalls: string[] = []
  let releaseBeta!: () => void
  const betaReleased = new Promise<void>((resolve) => {
    releaseBeta = resolve
  })
  const client: DaemonChannelClient = {
    openConversationStream: async () => {
      throw new Error("no conversation stream in this fixture")
    },
    rpc: async (name, input) => {
      const stationId = input.stationId as string
      if (name === "host.sync") {
        if (input.removed === true) {
          removalFingerprints.set(stationId, input.fingerprint as string)
        }
        return {
          fingerprint: input.fingerprint,
          transferDigest: input.transferDigest,
          activeFingerprint: input.removed === true ? "fp-1" : null,
        }
      }
      if (input.fingerprint === removalFingerprints.get(stationId)) {
        retirementCalls.push(stationId)
        if (stationId === "alpha") {
          throw new Error("alpha retirement failed")
        }
        await betaReleased
      }
      return {
        fingerprint: input.fingerprint,
        transferDigest: input.transferDigest,
        revision: 1,
      }
    },
    view: async () => "",
    ping: async () => true,
    readSnapshots: async ({ signal }) => {
      await new Promise<void>((resolve) =>
        signal?.addEventListener("abort", () => resolve(), { once: true }),
      )
    },
  }
  const coordinator = createRemoteStationCoordinator({ clock: testClock({ startsAt: 0 }), log: { info: () => {} }, randomId: testIds(0), runtime, carries: carryOwnerWithoutTrees(),
    gateway: {
      resolve: async () => ({
        id: "brian@dev.internal",
        label: "dev-brian",
        deployDaemon: async () => client,
        wrapAttach: (command) => command,
      }),
      stop: async () => {},
    },
    merger: createSnapshotMerger({ local: empty }),
    collectFiles: async () => [...transferredFiles],
  })
  const declaration = {
    directory: "/stations/source",
    title: "Remote",
    host: "dev-brian",
    terminalId: "fake", carries: [],
    fingerprint: "fp-1",
  }

  await coordinator.syncStation({
    ...declaration,
    directoryName: "alpha-source",
    directory: "/stations/alpha-source",
    stationId: "alpha",
  })
  await coordinator.syncStation({
    ...declaration,
    directoryName: "beta-source",
    directory: "/stations/beta-source",
    stationId: "beta",
  })

  const reconciliation = coordinator.reconcileSources([])
  await Bun.sleep(0)
  expect(retirementCalls).toEqual(["alpha", "beta"])
  expect(
    await Promise.race([
      reconciliation.then(
        () => "resolved",
        () => "rejected",
      ),
      Bun.sleep(0).then(() => "pending"),
    ]),
  ).toBe("pending")

  releaseBeta()
  await expect(reconciliation).rejects.toThrow("alpha retirement failed")
  expect(retirementCalls).toEqual(["alpha", "beta"])
  expect(coordinator.ownershipClaims()).toEqual([
    { stationId: "alpha", sourceName: "alpha-source", host: "dev-brian" },
  ])
  await coordinator.stop()
})

test("same-id same-machine directory renames are ownership-only across live and offline discovery", async () => {
  const stateDirectory = await mkdtemp(join(tmpdir(), "tend-remote-rename-"))
  const calls: string[] = []
  const client: DaemonChannelClient = {
    openConversationStream: async () => {
      throw new Error("no conversation stream in this fixture")
    },
    rpc: async (name, input) => {
      calls.push(name)
      return name === "host.sync"
        ? {
            fingerprint: input.fingerprint,
            transferDigest: input.transferDigest,
            activeFingerprint: null,
          }
        : {
            fingerprint: input.fingerprint,
            transferDigest: input.transferDigest,
            revision: 1,
          }
    },
    view: async () => "",
    ping: async () => true,
    readSnapshots: async ({ signal }) => {
      await new Promise<void>((resolve) =>
        signal?.addEventListener("abort", () => resolve(), { once: true }),
      )
    },
  }
  const gateway: RemoteMachineGateway = {
    resolve: async () => ({
      id: "brian@dev.internal",
      label: "dev-brian",
      deployDaemon: async () => client,
      wrapAttach: (command) => command,
    }),
    stop: async () => {},
  }
  const open = () =>
    createRemoteStationCoordinator({ clock: testClock({ startsAt: 0 }), log: { info: () => {} }, randomId: testIds(0), runtime, carries: carryOwnerWithoutTrees(),
      gateway,
      merger: createSnapshotMerger({ local: empty }),
      collectFiles: async () => [...transferredFiles],
      stateDirectory,
    })
  const declaration = {
    directory: "/stations/workers-home",
    stationId: "workers",
    title: "Workers",
    host: "dev-brian",
    terminalId: "fake", carries: [],
    fingerprint: "fp-1",
  }

  try {
    const live = open()
    await live.syncStation({ ...declaration, directoryName: "workers-home" })
    calls.length = 0
    await live.syncStation({
      ...declaration,
      directory: "/stations/workers-renamed",
      directoryName: "workers-renamed",
    })
    await live.reconcileSources(["workers-renamed"])
    expect(calls).toEqual([])
    await live.stop()

    const restarted = open()
    await restarted.ready()
    calls.length = 0
    await restarted.syncStation({
      ...declaration,
      directory: "/stations/workers-again",
      directoryName: "workers-again",
    })
    await restarted.reconcileSources(["workers-again"])
    expect(calls).toEqual([])
    expect(restarted.machineForStation("workers")).toBe(
      "brian@dev.internal",
    )
    expect(restarted.clientForStation("workers")).toBe(client)
    await restarted.stop()
  } finally {
    await rm(stateDirectory, { recursive: true, force: true })
  }
})

test("source ownership rejects a second directory before side effects and permits same-directory id migration", async () => {
  const stateDirectory = await mkdtemp(join(tmpdir(), "tend-source-owner-"))
  const calls: string[] = []
  let resolutions = 0
  const client: DaemonChannelClient = {
    openConversationStream: async () => {
      throw new Error("no conversation stream in this fixture")
    },
    rpc: async (name, input) => {
      calls.push(name)
      return name === "host.sync"
        ? {
            fingerprint: input.fingerprint,
            transferDigest: input.transferDigest,
            activeFingerprint: null,
          }
        : {
            fingerprint: input.fingerprint,
            transferDigest: input.transferDigest,
            revision: 1,
          }
    },
    view: async () => "",
    ping: async () => true,
    readSnapshots: async ({ signal }) => {
      await new Promise<void>((resolve) =>
        signal?.addEventListener("abort", () => resolve(), { once: true }),
      )
    },
  }
  const coordinator = createRemoteStationCoordinator({ clock: testClock({ startsAt: 0 }), log: { info: () => {} }, randomId: testIds(0), runtime, carries: carryOwnerWithoutTrees(),
    gateway: {
      resolve: async () => {
        resolutions += 1
        return {
          id: "brian@dev.internal",
          label: "dev-brian",
          deployDaemon: async () => client,
          wrapAttach: (command) => command,
        }
      },
      stop: async () => {},
    },
    merger: createSnapshotMerger({ local: empty }),
    collectFiles: async () => [...transferredFiles],
    stateDirectory,
  })
  const declaration = {
    directoryName: "shared-home",
    directory: "/stations/shared-home",
    title: "Shared",
    host: "dev-brian",
    terminalId: "fake", carries: [],
    fingerprint: "fp-1",
  }

  try {
    await coordinator.syncStation({ ...declaration, stationId: "workers" })
    const settledResolutions = resolutions
    const settledCalls = [...calls]

    await expect(
      coordinator.syncStation({
        ...declaration,
        directory: "/other/shared-home",
        stationId: "reviewers",
      }),
    ).rejects.toThrow("The remote station ownership ledger is invalid.")
    expect(resolutions).toBe(settledResolutions)
    expect(calls).toEqual(settledCalls)
    expect(coordinator.machineForStation("reviewers")).toBeUndefined()
    expect(coordinator.ownershipForSource("shared-home")).toEqual({
      stationId: "workers",
    })

    await coordinator.syncStation({ ...declaration, stationId: "reviewers" })
    expect(coordinator.machineForStation("workers")).toBeUndefined()
    expect(coordinator.machineForStation("reviewers")).toBe(
      "brian@dev.internal",
    )
    expect(coordinator.ownershipForSource("shared-home")).toEqual({
      stationId: "reviewers",
    })
    await coordinator.stop()
  } finally {
    await rm(stateDirectory, { recursive: true, force: true })
  }
})

test("a remote edit whose activation was refused before a restart activates on the next sync", async () => {
  const stateDirectory = await mkdtemp(join(tmpdir(), "tend-remote-pending-"))
  const calls: string[] = []
  let activeFingerprint: string | null = null
  let refuseActivation = false
  const client: DaemonChannelClient = {
    openConversationStream: async () => {
      throw new Error("no conversation stream in this fixture")
    },
    rpc: async (name, input) => {
      calls.push(name)
      if (name === "host.sync") {
        return {
          fingerprint: input.fingerprint,
          transferDigest: input.transferDigest,
          activeFingerprint,
        }
      }
      if (refuseActivation) throw new Error("The host refused the activation.")
      activeFingerprint = input.fingerprint as string
      return {
        fingerprint: input.fingerprint,
        transferDigest: input.transferDigest,
        revision: 3,
      }
    },
    view: async () => "",
    ping: async () => true,
    readSnapshots: async ({ signal }) => {
      await new Promise<void>((resolve) =>
        signal?.addEventListener("abort", () => resolve(), { once: true }),
      )
    },
  }
  const gateway: RemoteMachineGateway = {
    resolve: async () => ({
      id: "brian@dev.internal",
      label: "dev-brian",
      deployDaemon: async () => client,
      wrapAttach: (command) => command,
    }),
    stop: async () => {},
  }
  const open = (merger = createSnapshotMerger({ local: empty })) => ({
    merger,
    coordinator: createRemoteStationCoordinator({ clock: testClock({ startsAt: 0 }), log: { info: () => {} }, randomId: testIds(0), runtime, carries: carryOwnerWithoutTrees(),
      gateway,
      merger,
      collectFiles: async () => [...transferredFiles],
      stateDirectory,
    }),
  })
  const declaration = {
    directoryName: "workers",
    directory: "/stations/workers",
    stationId: "workers",
    title: "Workers",
    host: "dev-brian",
    terminalId: "fake", carries: [],
  }

  try {
    const initial = open()
    await initial.coordinator.syncStation({
      ...declaration,
      fingerprint: "fp-1",
    })
    refuseActivation = true
    await initial.coordinator.syncStation({
      ...declaration,
      fingerprint: "fp-2",
    })
    await initial.coordinator.stop()
    refuseActivation = false

    calls.length = 0
    const restarted = open()
    await restarted.coordinator.ready()
    await restarted.coordinator.syncStation({
      ...declaration,
      fingerprint: "fp-2",
    })
    expect(calls).toEqual(["host.sync", "host.activate"])
    expect(String(activeFingerprint)).toBe("fp-2")
    await restarted.coordinator.stop()
  } finally {
    await rm(stateDirectory, { recursive: true, force: true })
  }
})

test("a version the host refuses to start stays a station outcome: it says why, keeps the running version, and is not retried until Reload", async () => {
  const calls: string[] = []
  let activeFingerprint: string | null = null
  let refuseActivation = false
  const client: DaemonChannelClient = {
    openConversationStream: async () => {
      throw new Error("no conversation stream in this fixture")
    },
    rpc: async (name, input) => {
      calls.push(name)
      if (name === "host.sync") {
        return {
          fingerprint: input.fingerprint,
          transferDigest: input.transferDigest,
          activeFingerprint,
        }
      }
      if (refuseActivation) throw new Error("loop setup failed")
      activeFingerprint = input.fingerprint as string
      return {
        fingerprint: input.fingerprint,
        transferDigest: input.transferDigest,
        revision: 3,
      }
    },
    view: async () => "",
    ping: async () => true,
    readSnapshots: async (handlers) => {
      handlers.onOpen({ daemonInstanceId: "daemon", streamId: "stream" })
      void handlers.onSnapshot({
        revision: 1,
        homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] }, tendy: { kind: "none" as const } }, gardens: [],
        stations: [{ id: "workers", title: "Workers", updatedRevision: 1, draw: { lastGood: true }, childRoles: [], view: null, sessions: [], frame: null }],
      })
      await new Promise<void>((resolve) =>
        handlers.signal?.addEventListener("abort", () => resolve(), { once: true }),
      )
    },
  }
  const merger = createSnapshotMerger({ local: empty })
  const coordinator = createRemoteStationCoordinator({ clock: testClock({ startsAt: 0 }), log: { info: () => {} }, randomId: testIds(0), runtime, carries: carryOwnerWithoutTrees(),
    gateway: {
      resolve: async () => ({
        id: "brian@dev.internal",
        label: "dev-brian",
        deployDaemon: async () => client,
        wrapAttach: (command) => command,
      }),
      stop: async () => {},
    },
    merger,
    collectFiles: async () => [...transferredFiles],
  })
  const declaration = {
    directoryName: "workers",
    directory: "/stations/workers",
    stationId: "workers",
    title: "Workers",
    host: "dev-brian",
    terminalId: "fake", carries: [],
  }
  const frame = () => merger.current().stations.find(station => station.id === "workers")?.frame

  await coordinator.syncStation({ ...declaration, fingerprint: "fp-1" })
  refuseActivation = true
  await coordinator.syncStation({ ...declaration, fingerprint: "fp-2" })
  coordinator.setReloadFailure("workers", null)
  expect(String(activeFingerprint)).toBe("fp-1")
  expect(frame()).toEqual({ kind: "reload-failing", detail: "The new version would not load: loop setup failed" })

  calls.length = 0
  await coordinator.syncStation({ ...declaration, fingerprint: "fp-2" })
  coordinator.setReloadFailure("workers", null)
  expect(calls).toEqual(["host.sync"])
  expect(frame()).toEqual({ kind: "reload-failing", detail: "The new version would not load: loop setup failed" })

  refuseActivation = false
  await expect(coordinator.activate("workers", null)).resolves.toMatchObject({ fingerprint: "fp-2" })
  expect(String(activeFingerprint)).toBe("fp-2")
  expect(frame()).toBeNull()
  await coordinator.stop()
})

describe("a version a host refused to start", () => {
  const refusingWorld = () => {
    const calls: Array<{ machine: string; name: string; fingerprint: unknown; removed: boolean }> = []
    const running = new Map<string, string | null>([["a", null], ["b", null]])
    const refusals = new Map<string, string>()
    const unreachableUploads = new Set<string>()
    const clientOf = (machine: string): DaemonChannelClient => ({
      openConversationStream: async () => { throw new Error("no conversation stream in this fixture") },
      rpc: async (name, input) => {
        const removed = input.removed === true
        calls.push({ machine, name, fingerprint: input.fingerprint, removed })
        if (name === "host.sync") {
          if (unreachableUploads.has(String(input.fingerprint))) {
            if (input.files === undefined) throw new TransferNotHeld()
            throw new MachineUnavailable({ machineId: `${machine}@dev.internal` })
          }
          return { fingerprint: input.fingerprint, transferDigest: input.transferDigest, activeFingerprint: removed ? input.fingerprint : running.get(machine) }
        }
        const refusal = refusals.get(`${machine}\0${String(input.fingerprint)}`)
        if (refusal !== undefined) throw new Error(refusal)
        if (!removed) running.set(machine, input.fingerprint as string)
        return { fingerprint: input.fingerprint, transferDigest: input.transferDigest, revision: 3 }
      },
      view: async () => "",
      ping: async () => true,
      readSnapshots: async ({ signal, onOpen, onSnapshot }) => {
        onOpen({ daemonInstanceId: machine, streamId: "stream" })
        await onSnapshot({ revision: 1, homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] }, tendy: { kind: "none" as const } }, gardens: [], stations: [{ id: "workers", title: "Workers", updatedRevision: 1, draw: null, childRoles: [], view: null, sessions: [], frame: null }] })
        await new Promise<void>((resolve) => signal?.addEventListener("abort", () => resolve(), { once: true }))
      },
    })
    const handleOf = (machine: string): RemoteMachineHandle => ({
      id: `${machine}@dev.internal`, label: `dev-${machine}`, deployDaemon: async () => clientOf(machine), wrapAttach: command => command,
    })
    const machines = { a: handleOf("a"), b: handleOf("b") }
    const merger = createSnapshotMerger({ local: empty })
    const coordinator = createRemoteStationCoordinator({ clock: testClock({ startsAt: 0 }), log: { info: () => {} }, randomId: testIds(0), runtime, carries: carryOwnerWithoutTrees(),
      gateway: { resolve: async (host) => host === "dev-b" ? machines.b : machines.a, stop: async () => {} },
      merger,
      collectFiles: async () => [...transferredFiles],
    })
    const frame = () => merger.current().stations.find(station => station.id === "workers")?.frame ?? null
    return { calls, running, refusals, unreachableUploads, coordinator, frame }
  }
  const workers = (fingerprint: string, host = "dev-a") => ({
    directoryName: "workers", directory: "/stations/workers", stationId: "workers", title: "Workers", host, terminalId: "fake", carries: [], fingerprint,
  })
  const refusedFp2 = async (world: ReturnType<typeof refusingWorld>) => {
    await world.coordinator.syncStation(workers("fp-1"))
    world.refusals.set("a\0fp-2", "loop setup failed")
    await world.coordinator.syncStation(workers("fp-2"))
    world.coordinator.setReloadFailure("workers", null)
    expect(world.frame()).toEqual({ kind: "reload-failing", detail: "The new version would not load: loop setup failed" })
    world.calls.length = 0
  }

  test("moved to another machine, the same version is started there", async () => {
    const world = refusingWorld()
    await refusedFp2(world)
    await world.coordinator.syncStation(workers("fp-2", "dev-b"))
    world.coordinator.setReloadFailure("workers", null)
    expect(world.calls.filter(({ machine, removed }) => machine === "b" && !removed).map(({ name }) => name)).toEqual(["host.sync", "host.activate"])
    expect(world.running.get("b")).toBe("fp-2")
    expect(world.frame()).toBeNull()
    await world.coordinator.stop()
  })

  test("released and added again, the same version is tried again", async () => {
    const world = refusingWorld()
    await refusedFp2(world)
    await world.coordinator.releaseStation("workers")
    world.refusals.clear()
    await world.coordinator.syncStation(workers("fp-2"))
    world.coordinator.setReloadFailure("workers", null)
    expect(world.running.get("a")).toBe("fp-2")
    expect(world.frame()).toBeNull()
    await world.coordinator.stop()
  })

  test("a newer version whose upload finds the machine unreachable wears the retry, not the older version's refusal", async () => {
    const world = refusingWorld()
    await refusedFp2(world)
    world.unreachableUploads.add("fp-3")
    await world.coordinator.syncStation(workers("fp-3"))
    world.coordinator.setReloadFailure("workers", null)
    expect(world.frame()).toEqual({ kind: "reload-failing", detail: "The last sync did not reach dev-a; this station keeps its current code and will retry when dev-a answers." })
    await world.coordinator.stop()
  })

  test("once the host runs that version after all, the refusal is gone", async () => {
    const world = refusingWorld()
    await refusedFp2(world)
    world.refusals.clear()
    world.running.set("a", "fp-2")
    await world.coordinator.syncStation(workers("fp-2"))
    world.coordinator.setReloadFailure("workers", null)
    expect(world.frame()).toBeNull()
    await world.coordinator.stop()
  })

  test("a Reload the host refuses again for another reason wears the new reason", async () => {
    const world = refusingWorld()
    await refusedFp2(world)
    world.refusals.set("a\0fp-2", "the loop throws now")
    await expect(world.coordinator.activate("workers", null)).rejects.toThrow("the loop throws now")
    world.coordinator.setReloadFailure("workers", null)
    expect(world.frame()).toEqual({ kind: "reload-failing", detail: "The new version would not load: the loop throws now" })
    await world.coordinator.stop()
  })
})

test("a lost activation response is exactly re-confirmed after restart", async () => {
  const stateDirectory = await mkdtemp(join(tmpdir(), "tend-remote-confirm-"))
  const machineId = "brian@dev.internal"
  let activeFingerprint: string | null = null
  let loseResponse = false
  let refuseConfirmation = false
  const activationFingerprints: string[] = []
  const client: DaemonChannelClient = {
    openConversationStream: async () => {
      throw new Error("no conversation stream in this fixture")
    },
    rpc: async (name, input) => {
      if (name === "host.sync") {
        return {
          fingerprint: input.fingerprint,
          transferDigest: input.transferDigest,
          activeFingerprint,
        }
      }
      activationFingerprints.push(input.fingerprint as string)
      activeFingerprint = input.fingerprint as string
      if (loseResponse) {
        loseResponse = false
        throw new MachineUnavailable({ machineId })
      }
      return {
        fingerprint: input.fingerprint,
        transferDigest: refuseConfirmation
          ? "wrong-transfer-digest"
          : input.transferDigest,
        revision: 4,
      }
    },
    view: async () => "",
    ping: async () => true,
    readSnapshots: async ({ signal }) => {
      await new Promise<void>((resolve) =>
        signal?.addEventListener("abort", () => resolve(), { once: true }),
      )
    },
  }
  const gateway: RemoteMachineGateway = {
    resolve: async () => ({
      id: machineId,
      label: "dev-brian",
      deployDaemon: async () => client,
      wrapAttach: (command) => command,
    }),
    stop: async () => {},
  }
  const open = () => {
    const merger = createSnapshotMerger({ local: empty })
    return {
      merger,
      coordinator: createRemoteStationCoordinator({ clock: testClock({ startsAt: 0 }), log: { info: () => {} }, randomId: testIds(0), runtime, carries: carryOwnerWithoutTrees(),
        gateway,
        merger,
        collectFiles: async () => [...transferredFiles],
        stateDirectory,
      }),
    }
  }
  const declaration = {
    directoryName: "workers",
    directory: "/stations/workers",
    stationId: "workers",
    title: "Workers",
    host: "dev-brian",
    terminalId: "fake", carries: [],
  }

  try {
    const initial = open()
    await initial.coordinator.syncStation({
      ...declaration,
      fingerprint: "fp-1",
    })
    loseResponse = true
    await initial.coordinator.syncStation({
      ...declaration,
      fingerprint: "fp-2",
    })
    await initial.coordinator.stop()

    refuseConfirmation = true
    const restarted = open()
    await restarted.coordinator.ready()
    await restarted.coordinator.syncStation({
      ...declaration,
      fingerprint: "fp-2",
    })
    expect(
      (await Bun.file(
        join(stateDirectory, "remote-station-ownership-v1.json"),
      ).json()).stations[0].confirmed,
    ).toBe(false)

    await expect(
      restarted.coordinator.activate("workers", "fp-2"),
    ).rejects.toThrow("The hosted station activation was refused: the host answered transfer digest")

    refuseConfirmation = false
    await expect(
      restarted.coordinator.activate("workers", "fp-2"),
    ).resolves.toEqual({ fingerprint: "fp-2", revision: 4 })
    expect(
      (await Bun.file(
        join(stateDirectory, "remote-station-ownership-v1.json"),
      ).json()).stations[0].confirmed,
    ).toBe(true)
    expect(activationFingerprints.filter((value) => value === "fp-2")).toEqual([
      "fp-2",
      "fp-2",
      "fp-2",
      "fp-2",
    ])
    await restarted.coordinator.stop()
  } finally {
    await rm(stateDirectory, { recursive: true, force: true })
  }
})

test("a recovered receipt stays pending until its confirmation is durable", async () => {
  const stateDirectory = await mkdtemp(join(tmpdir(), "tend-remote-recover-durable-"))
  const machineId = "brian@dev.internal"
  let activeFingerprint: string | null = null
  let confirmationWriteFails = false
  const writeFailure = new Error("The ownership ledger could not be written.")
  const activations: string[] = []
  const client: DaemonChannelClient = {
    openConversationStream: async () => {
      throw new Error("no conversation stream in this fixture")
    },
    rpc: async (name, input) => {
      if (name === "host.sync") {
        return {
          fingerprint: input.fingerprint,
          transferDigest: input.transferDigest,
          activeFingerprint,
        }
      }
      activations.push(input.fingerprint as string)
      activeFingerprint = input.fingerprint as string
      return {
        fingerprint: input.fingerprint,
        transferDigest: input.transferDigest,
        revision: 4,
      }
    },
    view: async () => "",
    ping: async () => true,
    readSnapshots: async ({ signal }) => {
      await new Promise<void>((resolve) =>
        signal?.addEventListener("abort", () => resolve(), { once: true }),
      )
    },
  }
  const merger = createSnapshotMerger({ local: empty })
  const coordinator = createRemoteStationCoordinator({ clock: testClock({ startsAt: 0 }), log: { info: () => {} }, randomId: testIds(0), runtime, carries: carryOwnerWithoutTrees(),
    gateway: {
      resolve: async () => ({
        id: machineId,
        label: "dev-brian",
        deployDaemon: async () => client,
        wrapAttach: (command) => command,
      }),
      stop: async () => {},
    },
    merger,
    collectFiles: async () => [...transferredFiles],
    stateDirectory,
    openOwnershipLedger: async options => {
      const durable = await openRemoteOwnershipLedger(options)
      return {
        entries: durable.entries,
        retained: new Map(),
        retain: async () => {},
        replace: async entries => {
          if (confirmationWriteFails && entries.some(entry => entry.confirmed)) throw writeFailure
          await durable.replace(entries)
        },
      }
    },
  })
  const declaration = {
    directoryName: "workers",
    directory: "/stations/workers",
    stationId: "workers",
    title: "Workers",
    host: "dev-brian",
    terminalId: "fake", carries: [],
  }
  const confirmed = async () =>
    (await Bun.file(join(stateDirectory, "remote-station-ownership-v1.json")).json()).stations[0].confirmed

  try {
    await coordinator.syncStation({ ...declaration, fingerprint: "fp-1" })
    confirmationWriteFails = true
    await expect(coordinator.syncStation({ ...declaration, fingerprint: "fp-2" })).rejects.toThrow(writeFailure.message)
    expect(await confirmed()).toBe(false)

    await expect(coordinator.syncStation({ ...declaration, fingerprint: "fp-2" })).rejects.toThrow(
      writeFailure.message,
    )
    expect(await confirmed()).toBe(false)
    expect(activations).toEqual(["fp-1", "fp-2", "fp-2"])

    confirmationWriteFails = false
    await coordinator.syncStation({ ...declaration, fingerprint: "fp-2" })
    expect(await confirmed()).toBe(true)
    expect(activations).toEqual(["fp-1", "fp-2", "fp-2", "fp-2"])
  } finally {
    await coordinator.stop()
    await rm(stateDirectory, { recursive: true, force: true })
  }
})

test("a lost activation response is recovered by the next sync without a reload", async () => {
  const stateDirectory = await mkdtemp(join(tmpdir(), "tend-remote-recover-"))
  const machineId = "brian@dev.internal"
  let activeFingerprint: string | null = null
  let loseResponse = false
  const activations: string[] = []
  const client: DaemonChannelClient = {
    openConversationStream: async () => {
      throw new Error("no conversation stream in this fixture")
    },
    rpc: async (name, input) => {
      if (name === "host.sync") {
        return {
          fingerprint: input.fingerprint,
          transferDigest: input.transferDigest,
          activeFingerprint,
        }
      }
      activations.push(input.fingerprint as string)
      activeFingerprint = input.fingerprint as string
      if (loseResponse) {
        loseResponse = false
        throw new MachineUnavailable({ machineId })
      }
      return {
        fingerprint: input.fingerprint,
        transferDigest: input.transferDigest,
        revision: 4,
      }
    },
    view: async () => "",
    ping: async () => true,
    readSnapshots: async ({ signal }) => {
      await new Promise<void>((resolve) =>
        signal?.addEventListener("abort", () => resolve(), { once: true }),
      )
    },
  }
  const gateway: RemoteMachineGateway = {
    resolve: async () => ({
      id: machineId,
      label: "dev-brian",
      deployDaemon: async () => client,
      wrapAttach: (command) => command,
    }),
    stop: async () => {},
  }
  const merger = createSnapshotMerger({ local: empty })
  const coordinator = createRemoteStationCoordinator({ clock: testClock({ startsAt: 0 }), log: { info: () => {} }, randomId: testIds(0), runtime, carries: carryOwnerWithoutTrees(),
    gateway,
    merger,
    collectFiles: async () => [...transferredFiles],
    stateDirectory,
  })
  const declaration = {
    directoryName: "workers",
    directory: "/stations/workers",
    stationId: "workers",
    title: "Workers",
    host: "dev-brian",
    terminalId: "fake", carries: [],
  }
  const confirmed = async () =>
    (await Bun.file(join(stateDirectory, "remote-station-ownership-v1.json")).json()).stations[0].confirmed

  try {
    await coordinator.syncStation({ ...declaration, fingerprint: "fp-1" })
    loseResponse = true
    await coordinator.syncStation({ ...declaration, fingerprint: "fp-2" })
    expect(await confirmed()).toBe(false)

    await coordinator.syncStation({ ...declaration, fingerprint: "fp-2" })
    expect(await confirmed()).toBe(true)
    expect(activations).toEqual(["fp-1", "fp-2", "fp-2"])

    await coordinator.syncStation({ ...declaration, fingerprint: "fp-2" })
    await expect(coordinator.activate("workers", "fp-2")).rejects.toThrow(
      'The station "workers" has no update ready to reload.',
    )
  } finally {
    await coordinator.stop()
    await rm(stateDirectory, { recursive: true, force: true })
  }
})

test("retained reload retries replay the exact remote activation invocation", async () => {
  const machineId = "brian@dev.internal"
  const retained = new Map<string, Record<string, unknown>>()
  const fp2Inputs: Record<string, unknown>[] = []
  let activeFingerprint: string | null = null
  let revision = 0
  let loseFp2Response = true
  const client: DaemonChannelClient = {
    openConversationStream: async () => {
      throw new Error("no conversation stream in this fixture")
    },
    rpc: async (name, input) => {
      if (name === "host.sync") {
        return {
          fingerprint: input.fingerprint,
          transferDigest: input.transferDigest,
          activeFingerprint,
        }
      }
      const invocationId = input.invocationId
      if (input.acknowledgeAnswer === true && typeof invocationId === "string") {
        const replay = retained.get(invocationId)
        if (replay === undefined) throw new Error("missing retained answer")
        retained.delete(invocationId)
        fp2Inputs.push(input)
        return replay
      }
      if (input.fingerprint === "fp-2" && invocationId === undefined) throw new Error("The host refused the activation.")
      if (input.fingerprint === "fp-2") fp2Inputs.push(input)
      if (typeof invocationId === "string") {
        const replay = retained.get(invocationId)
        if (replay !== undefined) return replay
      }
      activeFingerprint = input.fingerprint as string
      revision += 1
      const receipt = {
        fingerprint: input.fingerprint,
        transferDigest: input.transferDigest,
        revision,
      }
      if (typeof invocationId === "string" && input.retainAnswer === true) {
        retained.set(invocationId, receipt)
      }
      if (input.fingerprint === "fp-2" && loseFp2Response) {
        loseFp2Response = false
        throw new MachineUnavailable({ machineId })
      }
      return receipt
    },
    view: async () => "",
    ping: async () => true,
    readSnapshots: async ({ signal }) => {
      await new Promise<void>((resolve) =>
        signal?.addEventListener("abort", () => resolve(), { once: true }),
      )
    },
  }
  const coordinator = createRemoteStationCoordinator({ clock: testClock({ startsAt: 0 }), log: { info: () => {} }, randomId: testIds(0), runtime, carries: carryOwnerWithoutTrees(),
    gateway: {
      resolve: async () => ({
        id: machineId,
        label: "dev-brian",
        deployDaemon: async () => client,
        wrapAttach: (command) => command,
      }),
      stop: async () => {},
    },
    merger: createSnapshotMerger({ local: empty }),
    collectFiles: async () => [...transferredFiles],
  })
  const declaration = {
    directoryName: "workers",
    directory: "/stations/workers",
    stationId: "workers",
    title: "Workers",
    host: "dev-brian",
    terminalId: "fake", carries: [],
  }

  await coordinator.syncStation({ ...declaration, fingerprint: "fp-1" })
  await coordinator.syncStation({ ...declaration, fingerprint: "fp-2" })
  await expect(
    coordinator.activate("workers", "fp-2", "reload-invocation-7"),
  ).rejects.toThrow(`The machine "${machineId}" is unreachable.`)
  await expect(
    coordinator.activate("workers", "fp-2", "reload-invocation-7"),
  ).resolves.toEqual({ fingerprint: "fp-2", revision: 2 })
  expect(fp2Inputs).toEqual([
    expect.objectContaining({
      invocationId: "reload-invocation-7",
      retainAnswer: true,
    }),
    expect.objectContaining({
      invocationId: "reload-invocation-7",
      retainAnswer: true,
    }),
    {
      invocationId: "reload-invocation-7",
      acknowledgeAnswer: true,
    },
  ])
  expect(revision).toBe(2)
  expect(retained.size).toBe(0)
  await coordinator.stop()
})

test("an obsolete activation receipt cannot confirm or clear a newer generation", async () => {
  const machineId = "brian@dev.internal"
  let remoteActive: string | null = null
  let releaseFirstActivation!: () => void
  const firstActivationReleased = new Promise<void>((resolve) => {
    releaseFirstActivation = resolve
  })
  let firstActivationStarted!: () => void
  const firstActivationCommitted = new Promise<void>((resolve) => {
    firstActivationStarted = resolve
  })
  const retained = new Map<string, Record<string, unknown>>()
  const acknowledged: string[] = []
  let durableEntries: readonly RemoteStationOwnership[] = []
  const client: DaemonChannelClient = {
    openConversationStream: async () => {
      throw new Error("no conversation stream in this fixture")
    },
    rpc: async (name, input) => {
      if (name === "host.sync") {
        return {
          fingerprint: input.fingerprint,
          transferDigest: input.transferDigest,
          activeFingerprint: remoteActive,
        }
      }
      const invocationId = input.invocationId
      if (input.acknowledgeAnswer === true && typeof invocationId === "string") {
        const receipt = retained.get(invocationId)
        if (receipt === undefined) throw new Error("missing retained answer")
        retained.delete(invocationId)
        acknowledged.push(invocationId)
        return receipt
      }
      if (input.fingerprint === "fp-1" && invocationId === undefined) throw new Error("The host refused the activation.")
      const receipt = {
        fingerprint: input.fingerprint,
        transferDigest: input.transferDigest,
        revision: input.fingerprint === "fp-1" ? 2 : 1,
      }
      remoteActive = input.fingerprint as string
      if (typeof invocationId === "string" && input.retainAnswer === true) {
        retained.set(invocationId, receipt)
      }
      if (input.fingerprint === "fp-1") {
        firstActivationStarted()
        await firstActivationReleased
      }
      return receipt
    },
    view: async () => "",
    ping: async () => true,
    readSnapshots: async ({ signal }) => {
      await new Promise<void>((resolve) =>
        signal?.addEventListener("abort", () => resolve(), { once: true }),
      )
    },
  }
  const gateway: RemoteMachineGateway = {
    resolve: async () => ({
      id: machineId,
      label: "dev-brian",
      deployDaemon: async () => client,
      wrapAttach: (command) => command,
    }),
    stop: async () => {},
  }
  const open = () => {
    const merger = createSnapshotMerger({ local: empty })
    return {
      merger,
      coordinator: createRemoteStationCoordinator({ clock: testClock({ startsAt: 0 }), log: { info: () => {} }, randomId: testIds(0), runtime, carries: carryOwnerWithoutTrees(),
        gateway,
        merger,
        collectFiles: async () => [...transferredFiles],
        stateDirectory: "/unused-generation-ledger",
        openOwnershipLedger: async () => ({
          entries: durableEntries,
          retained: new Map(),
          retain: async () => {},
          replace: async (entries) => {
            durableEntries = entries.map((entry) => ({ ...entry }))
          },
        }),
      }),
    }
  }
  const declaration = {
    directoryName: "workers",
    directory: "/stations/workers",
    stationId: "workers",
    title: "Workers",
    host: "dev-brian",
    terminalId: "fake", carries: [],
  }

  const initial = open()
  await initial.coordinator.syncStation({
    ...declaration,
    fingerprint: "fp-0",
  })
  await initial.coordinator.syncStation({
    ...declaration,
    fingerprint: "fp-1",
  })
  const obsolete = initial.coordinator.activate(
    "workers",
    "fp-1",
    "activate-fp-1",
  )
  await firstActivationCommitted
  await initial.coordinator.syncStation({
    ...declaration,
    fingerprint: "fp-2",
  })
  releaseFirstActivation()
  await expect(obsolete).resolves.toEqual({ fingerprint: "fp-1", revision: 2 })

  expect(String(remoteActive)).toBe("fp-2")
  expect(acknowledged).toEqual(["activate-fp-1"])
  expect(durableEntries[0]?.fingerprint).toBe("fp-2")
  expect(durableEntries[0]?.confirmed).toBe(true)
  await initial.coordinator.stop()

  const restarted = open()
  await restarted.coordinator.ready()
  await restarted.coordinator.syncStation({
    ...declaration,
    fingerprint: "fp-2",
  })
  await restarted.coordinator.stop()
})

test("an acknowledged retained activation cannot be regressed by a queued ownership write", async () => {
  const machineId = "brian@dev.internal"
  const active = new Map<string, string>()
  let fp2Syncs = 0
  let releaseResync!: () => void
  const resyncReleased = new Promise<void>((resolve) => {
    releaseResync = resolve
  })
  let resyncReachedRemote!: () => void
  const resyncAtRemote = new Promise<void>((resolve) => {
    resyncReachedRemote = resolve
  })
  let acknowledged!: () => void
  const retainedAcknowledged = new Promise<void>((resolve) => {
    acknowledged = resolve
  })
  let activationReturned!: () => void
  const activationResponse = new Promise<void>((resolve) => {
    activationReturned = resolve
  })
  const retained = new Map<string, Record<string, unknown>>()
  const client: DaemonChannelClient = {
    openConversationStream: async () => {
      throw new Error("no conversation stream in this fixture")
    },
    rpc: async (name, input) => {
      const stationId = input.stationId as string
      if (name === "host.sync") {
        if (stationId === "workers" && input.fingerprint === "fp-2") {
          fp2Syncs += 1
          if (fp2Syncs === 2) {
            resyncReachedRemote()
            await resyncReleased
          }
        }
        return {
          fingerprint: input.fingerprint,
          transferDigest: input.transferDigest,
          activeFingerprint: active.get(stationId) ?? null,
        }
      }
      const invocationId = input.invocationId
      if (input.acknowledgeAnswer === true && typeof invocationId === "string") {
        const receipt = retained.get(invocationId)
        if (receipt === undefined) throw new Error("missing retained answer")
        retained.delete(invocationId)
        acknowledged()
        return receipt
      }
      if (stationId === "workers" && input.fingerprint === "fp-2" && invocationId === undefined) throw new Error("The host refused the activation.")
      const receipt = {
        fingerprint: input.fingerprint,
        transferDigest: input.transferDigest,
        revision: 1,
      }
      active.set(stationId, input.fingerprint as string)
      if (typeof invocationId === "string" && input.retainAnswer === true) {
        retained.set(invocationId, receipt)
        activationReturned()
      }
      return receipt
    },
    view: async () => "",
    ping: async () => true,
    readSnapshots: async ({ signal }) => {
      await new Promise<void>((resolve) =>
        signal?.addEventListener("abort", () => resolve(), { once: true }),
      )
    },
  }
  let durableEntries: readonly RemoteStationOwnership[] = []
  let holdNextWrite = false
  let releaseHeldWrite!: () => void
  let heldWriteStarted!: () => void
  const heldWriteReleased = new Promise<void>((resolve) => {
    releaseHeldWrite = resolve
  })
  const heldWrite = new Promise<void>((resolve) => {
    heldWriteStarted = resolve
  })
  let confirmationCommitted = false
  let postConfirmationDurable: boolean | undefined
  let releasePostConfirmationWrite!: () => void
  let postConfirmationWriteStarted!: () => void
  const postConfirmationWriteReleased = new Promise<void>((resolve) => {
    releasePostConfirmationWrite = resolve
  })
  const postConfirmationWrite = new Promise<void>((resolve) => {
    postConfirmationWriteStarted = resolve
  })
  const merger = createSnapshotMerger({ local: empty })
  const coordinator = createRemoteStationCoordinator({ clock: testClock({ startsAt: 0 }), log: { info: () => {} }, randomId: testIds(0), runtime, carries: carryOwnerWithoutTrees(),
    gateway: {
      resolve: async () => ({
        id: machineId,
        label: "dev-brian",
        deployDaemon: async () => client,
        wrapAttach: (command) => command,
      }),
      stop: async () => {},
    },
    merger,
    collectFiles: async () => [...transferredFiles],
    stateDirectory: "/unused-serialized-ledger",
    openOwnershipLedger: async () => ({
      entries: [],
      retained: new Map(),
      retain: async () => {},
      replace: async (entries) => {
        if (holdNextWrite) {
          holdNextWrite = false
          heldWriteStarted()
          await heldWriteReleased
        } else if (
          confirmationCommitted &&
          entries.some(({ stationId }) => stationId === "reviewers")
        ) {
          postConfirmationWriteStarted()
          await postConfirmationWriteReleased
          postConfirmationDurable ??= entries.find(
            ({ stationId }) => stationId === "workers",
          )?.confirmed
        }
        durableEntries = entries.map((entry) => ({ ...entry }))
        if (
          entries.find(({ stationId }) => stationId === "workers")
            ?.confirmed === true
        ) {
          confirmationCommitted = true
        }
      },
    }),
  })
  const workers = {
    directoryName: "workers",
    directory: "/stations/workers",
    stationId: "workers",
    title: "Workers",
    host: "dev-brian",
    terminalId: "fake", carries: [],
  }

  await coordinator.syncStation({ ...workers, fingerprint: "fp-1" })
  await coordinator.syncStation({ ...workers, fingerprint: "fp-2" })
  confirmationCommitted = false
  holdNextWrite = true
  const reviewersSync = coordinator.syncStation({
    ...workers,
    directoryName: "reviewers",
    directory: "/stations/reviewers",
    stationId: "reviewers",
    title: "Reviewers",
    fingerprint: "reviewers-fp-1",
  })
  await heldWrite
  const activation = coordinator.activate(
    "workers",
    "fp-2",
    "activate-fp-2",
  )
  await activationResponse
  await Bun.sleep(0)
  const workersResync = coordinator.syncStation({
    ...workers,
    fingerprint: "fp-2",
  })
  await Bun.sleep(0)
  releaseHeldWrite()
  await postConfirmationWrite
  await retainedAcknowledged
  releasePostConfirmationWrite()
  await resyncAtRemote

  expect(postConfirmationDurable).toBe(true)
  releaseResync()
  await Promise.all([activation, reviewersSync, workersResync])
  await coordinator.stop()
})

test("retained reload persists confirmation before publication and acknowledgement", async () => {
  const machineId = "brian@dev.internal"
  const retained = new Map<string, Record<string, unknown>>()
  let durableEntries: Array<{ readonly confirmed: boolean }> = []
  let failConfirmedWrite = false
  const persistenceFailure = new Error("local ownership persistence failed")
  let activeFingerprint: string | null = null
  let revision = 0
  let fp2Executions = 0
  const client: DaemonChannelClient = {
    openConversationStream: async () => {
      throw new Error("no conversation stream in this fixture")
    },
    rpc: async (name, input) => {
      if (name === "host.sync") {
        return {
          fingerprint: input.fingerprint,
          transferDigest: input.transferDigest,
          activeFingerprint,
        }
      }
      const invocationId = input.invocationId
      if (input.acknowledgeAnswer === true && typeof invocationId === "string") {
        const replay = retained.get(invocationId)
        if (replay === undefined) throw new Error("missing retained answer")
        retained.delete(invocationId)
        return replay
      }
      if (typeof invocationId === "string") {
        const replay = retained.get(invocationId)
        if (replay !== undefined) return replay
      }
      if (input.fingerprint === "fp-2" && invocationId === undefined) throw new Error("The host refused the activation.")
      activeFingerprint = input.fingerprint as string
      revision += 1
      if (input.fingerprint === "fp-2") fp2Executions += 1
      const receipt = {
        fingerprint: input.fingerprint,
        transferDigest: input.transferDigest,
        revision,
      }
      if (typeof invocationId === "string" && input.retainAnswer === true) {
        retained.set(invocationId, receipt)
      }
      return receipt
    },
    view: async () => "",
    ping: async () => true,
    readSnapshots: async ({ signal }) => {
      await new Promise<void>((resolve) =>
        signal?.addEventListener("abort", () => resolve(), { once: true }),
      )
    },
  }
  const merger = createSnapshotMerger({ local: empty })
  const coordinator = createRemoteStationCoordinator({ clock: testClock({ startsAt: 0 }), log: { info: () => {} }, randomId: testIds(0), runtime, carries: carryOwnerWithoutTrees(),
    gateway: {
      resolve: async () => ({
        id: machineId,
        label: "dev-brian",
        deployDaemon: async () => client,
        wrapAttach: (command) => command,
      }),
      stop: async () => {},
    },
    merger,
    collectFiles: async () => [...transferredFiles],
    stateDirectory: "/unused-test-ledger",
    openOwnershipLedger: async () => ({
      entries: [],
      retained: new Map(),
      retain: async () => {},
      replace: async (entries) => {
        if (failConfirmedWrite && entries.some((entry) => entry.confirmed)) {
          failConfirmedWrite = false
          throw persistenceFailure
        }
        durableEntries = entries.map((entry) => ({
          confirmed: entry.confirmed,
        }))
      },
    }),
  })
  const declaration = {
    directoryName: "workers",
    directory: "/stations/workers",
    stationId: "workers",
    title: "Workers",
    host: "dev-brian",
    terminalId: "fake", carries: [],
  }

  await coordinator.syncStation({ ...declaration, fingerprint: "fp-1" })
  await coordinator.syncStation({ ...declaration, fingerprint: "fp-2" })
  failConfirmedWrite = true
  await expect(
    coordinator.activate("workers", "fp-2", "reload-invocation-9"),
  ).rejects.toBe(persistenceFailure)

  expect(retained.has("reload-invocation-9")).toBe(true)
  expect(durableEntries[0]?.confirmed).toBe(false)
  await expect(
    coordinator.activate("workers", "fp-2", "reload-invocation-9"),
  ).resolves.toEqual({ fingerprint: "fp-2", revision: 2 })
  expect(fp2Executions).toBe(1)
  expect(retained.size).toBe(0)
  expect(durableEntries[0]?.confirmed).toBe(true)
  await coordinator.stop()
})

test("restart ownership reconnects by canonical machine when the authored alias disappeared", async () => {
  const stateDirectory = await mkdtemp(join(tmpdir(), "tend-canonical-owner-"))
  const resolvedTargets: string[] = []
  let aliasAvailable = true
  let deployments = 0
  const client: DaemonChannelClient = {
    openConversationStream: async () => {
      throw new Error("no conversation stream in this fixture")
    },
    rpc: async (name, input) =>
      name === "host.sync"
        ? {
            fingerprint: input.fingerprint,
            transferDigest: input.transferDigest,
            activeFingerprint: input.removed === true ? "fp-1" : null,
          }
        : {
            fingerprint: input.fingerprint,
            transferDigest: input.transferDigest,
            revision: 1,
          },
    view: async () => "",
    ping: async () => true,
    readSnapshots: async ({ signal }) => {
      await new Promise<void>((resolve) =>
        signal?.addEventListener("abort", () => resolve(), { once: true }),
      )
    },
  }
  const gateway: RemoteMachineGateway = {
    resolve: async (target) => {
      resolvedTargets.push(target)
      if (target === "old-alias" && !aliasAvailable) {
        throw new Error("The SSH host could not be resolved.")
      }
      return {
        id: "brian@dev.internal",
        label: target,
        deployDaemon: async () => {
          deployments += 1
          return client
        },
        wrapAttach: (command) => command,
      }
    },
    stop: async () => {},
  }
  const open = () =>
    createRemoteStationCoordinator({ clock: testClock({ startsAt: 0 }), log: { info: () => {} }, randomId: testIds(0), runtime, carries: carryOwnerWithoutTrees(),
      gateway,
      merger: createSnapshotMerger({ local: empty }),
      collectFiles: async () => [...transferredFiles],
      stateDirectory,
    })

  try {
    const owner = open()
    await owner.syncStation({
      directoryName: "workers-home",
      directory: "/stations/workers-home",
      stationId: "workers",
      title: "Workers",
      host: "old-alias",
      terminalId: "fake", carries: [],
      fingerprint: "fp-1",
    })
    await owner.stop()

    aliasAvailable = false
    resolvedTargets.length = 0
    deployments = 0
    const restarted = open()
    await restarted.ready()
    await awaitRetained(() => deployments === 1)
    await restarted.reconcileSources([])
    expect(resolvedTargets).toEqual(["brian@dev.internal"])
    expect(restarted.machineForStation("workers")).toBeUndefined()
    await restarted.stop()
  } finally {
    await rm(stateDirectory, { recursive: true, force: true })
  }
})

test("relocating a station retires its old machine before syncing the new one", async () => {
  const calls: Array<{ machineId: string; name: string; input: Record<string, unknown> }> = []
  const handles = new Map<string, RemoteMachineHandle>()
  for (const [host, machineId] of [
    ["dev-one", "brian@one.internal"],
    ["dev-two", "brian@two.internal"],
  ] as const) {
    const client: DaemonChannelClient = {
    openConversationStream: async () => {
      throw new Error("no conversation stream in this fixture")
    },
      rpc: async (name, input) => {
        calls.push({ machineId, name, input })
        if (name === "host.sync") {
          return {
            fingerprint: input.fingerprint,
            transferDigest: input.transferDigest,
            activeFingerprint: input.removed === true ? "fp-1" : null,
          }
        }
        return {
          fingerprint: input.fingerprint,
          transferDigest: input.transferDigest,
          revision: 7,
        }
      },
      view: async () => "",
      ping: async () => true,
      readSnapshots: async ({ signal }) => {
        await new Promise<void>((resolve) =>
          signal?.addEventListener("abort", () => resolve(), { once: true }),
        )
      },
    }
    handles.set(host, {
      id: machineId,
      label: host,
      deployDaemon: async () => client,
      wrapAttach: (command) => command,
    })
  }
  const gateway: RemoteMachineGateway = {
    resolve: async (host) => handles.get(host)!,
    stop: async () => {},
  }
  const merger = createSnapshotMerger({ local: empty })
  const coordinator = createRemoteStationCoordinator({ clock: testClock({ startsAt: 0 }), log: { info: () => {} }, randomId: testIds(0), runtime, carries: carryOwnerWithoutTrees(),
    gateway,
    merger,
    collectFiles: async () => [
      { path: "tend.station.ts", contents: "Ynl0ZXM=" },
    ],
  })
  const input = {
    directoryName: "workers",
    directory: "/stations/workers",
    stationId: "workers",
    title: "Workers",
    terminalId: "fake", carries: [],
  }

  await coordinator.syncStation({
    ...input,
    host: "dev-one",
    fingerprint: "fp-1",
  })
  await coordinator.syncStation({
    ...input,
    host: "dev-two",
    fingerprint: "fp-2",
  })

  expect(
    calls.map(({ machineId, name, input: callInput }) => [
      machineId,
      name,
      callInput.removed === true ? "removed" : callInput.fingerprint,
    ]),
  ).toEqual([
    ["brian@one.internal", "host.sync", "fp-1"],
    ["brian@one.internal", "host.activate", "fp-1"],
    ["brian@one.internal", "host.sync", "removed"],
    ["brian@one.internal", "host.activate", expect.stringMatching(/^[0-9a-f]{64}$/)],
    ["brian@two.internal", "host.sync", "fp-2"],
    ["brian@two.internal", "host.activate", "fp-2"],
  ])
  expect(merger.machineForStation("workers")).toBe("brian@two.internal")
  await coordinator.stop()
})

test("remote stream recovery keeps the last-good board and narrates provisioning only on first contact", async () => {
  const machineId = "brian@dev.internal"
  type SnapshotHandlers = Parameters<DaemonChannelClient["readSnapshots"]>[0]
  const waitFor = async (condition: () => boolean): Promise<void> => {
    for (let turn = 0; !condition() && turn < 100; turn += 1) {
      await Bun.sleep(0)
    }
    expect(condition()).toBe(true)
  }
  const snapshot = (generation: number): WireSnapshot => ({
    revision: 1,
    homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] }, tendy: { kind: "none" as const } }, gardens: [],
    stations: [
      {
        id: "workers",
        title: "Workers",
        updatedRevision: generation,
        draw: { generation },
        childRoles: [],
        view: {
          href: `/v1/views/workers/view-${generation}`,
          fingerprint: `view-${generation}`,
        },
        sessions:
          generation === 1
            ? [
                {
                  id: "workers-session",
                  callsign: "called-workers-session",
                  identityRevision: 0,
                  displayName: "Workers session",
                  alive: true,
                  machine: machineId,
                  terminal: "fake",
                  mail: { revision: 0, count: 0 },
                  card: { station: null, agent: null },
                  board: { template: { id: "garden", regions: [] }, proposals: [] },
                },
              ]
            : [],
        frame: null,
      },
    ],
  })
  const streams: Array<{
    readonly handlers: SnapshotHandlers
    close(): void
  }> = []
  let deploymentCalls = 0
  const sleeps: Array<{
    readonly milliseconds: number
    readonly signal?: AbortSignal
    release(): void
  }> = []
  let streamAttempt = 0
  const client: DaemonChannelClient = {
    openConversationStream: async () => {
      throw new Error("no conversation stream in this fixture")
    },
    rpc: async (name, input) =>
      name === "host.sync"
        ? {
            fingerprint: input.fingerprint,
            transferDigest: input.transferDigest,
            activeFingerprint: null,
          }
        : {
            fingerprint: input.fingerprint,
            transferDigest: input.transferDigest,
            revision: 1,
          },
    view: async (_stationId, fingerprint) => `source ${fingerprint}`,
    ping: async () => true,
    readSnapshots: async (handlers) => {
      streamAttempt += 1
      if (streamAttempt === 2) throw new Error("transient stream failure")
      await new Promise<void>((resolve) => {
        let settled = false
        const finish = () => {
          if (settled) return
          settled = true
          resolve()
        }
        streams.push({
          handlers,
          close: () => {
            handlers.onClosed()
            finish()
          },
        })
        handlers.signal?.addEventListener("abort", finish, { once: true })
      })
    },
  }
  let admitDaemon!: () => void
  const daemonAdmitted = new Promise<void>((resolve) => {
    admitDaemon = resolve
  })
  const merger = createSnapshotMerger({ local: empty })
  const narration: string[] = []
  const unsubscribe = merger.subscribe((snapshot) => {
    const frame = snapshot.stations[0]?.frame
    const next =
      frame === undefined
        ? "absent"
        : frame === null
          ? "ready"
          : `${frame.kind}:${frame.detail}`
    if (narration.at(-1) !== next) narration.push(next)
  })
  const coordinator = createRemoteStationCoordinator({ clock: testClock({ startsAt: 0 }), log: { info: () => {} }, randomId: testIds(0), runtime, carries: carryOwnerWithoutTrees(),
    gateway: {
      resolve: async () => ({
        id: machineId,
        label: "dev-brian",
        deployDaemon: async () => {
          deploymentCalls += 1
          await daemonAdmitted
          return client
        },
        wrapAttach: (command) => command,
      }),
      stop: async () => {},
    },
    merger,
    collectFiles: async () => [...transferredFiles],
    sleep: async (milliseconds, signal) =>
      new Promise<void>((resolve) => {
        let settled = false
        const release = () => {
          if (settled) return
          settled = true
          signal?.removeEventListener("abort", release)
          resolve()
        }
        signal?.addEventListener("abort", release, { once: true })
        sleeps.push({ milliseconds, signal, release })
      }),
  })
  const syncing = coordinator.syncStation({
    directoryName: "workers",
    directory: "/stations/workers",
    stationId: "workers",
    title: "Workers",
    host: "dev-brian",
    terminalId: "fake", carries: [],
    fingerprint: "fp-1",
  })

  await waitFor(() => merger.current().stations.length > 0)
  expect(merger.current().stations[0]?.frame).toEqual({
    kind: "provisioning",
    detail: "Connecting to dev-brian…",
  })

  admitDaemon()
  await syncing
  await waitFor(() => streams.length > 0)
  const first = streams[0]!
  first.handlers.onOpen({ daemonInstanceId: "daemon-1", streamId: "stream-1" })
  const firstSnapshot = snapshot(1)
  await first.handlers.onSnapshot(firstSnapshot)
  expect(coordinator.views.get("workers", "view-1")).toBe("source view-1")

  first.close()
  await waitFor(() => sleeps.length > 0)
  expect(sleeps.map(({ milliseconds }) => milliseconds)).toEqual([100])
  const reconnecting = merger.current()
  expect(reconnecting.stations[0]).toEqual({
    ...firstSnapshot.stations[0],
    updatedRevision: reconnecting.revision,
    frame: {
      kind: "reconnecting",
      detail: `The machine "${machineId}" is unreachable. Reconnecting (the connection dropped).`,
      reason: "transport",
    },
  })
  expect(coordinator.views.get("workers", "view-1")).toBe("source view-1")

  sleeps[0]!.release()
  await waitFor(() => sleeps.length >= 2)
  expect(sleeps.map(({ milliseconds }) => milliseconds)).toEqual([100, 200])
  sleeps[1]!.release()
  await waitFor(() => streams.length >= 2)
  expect(deploymentCalls).toBe(1)
  const recovered = streams[1]!
  recovered.handlers.onOpen({
    daemonInstanceId: "daemon-2",
    streamId: "stream-2",
  })
  expect(merger.current().stations[0]?.frame?.kind).toBe("reconnecting")
  await recovered.handlers.onSnapshot(snapshot(2))
  expect(coordinator.views.get("workers", "view-1")).toBeUndefined()
  expect(coordinator.views.get("workers", "view-2")).toBe("source view-2")

  recovered.close()
  await waitFor(() => sleeps.length >= 3)
  expect(sleeps.map(({ milliseconds }) => milliseconds)).toEqual([
    100,
    200,
    100,
  ])
  expect(narration).toEqual([
    "provisioning:Connecting to dev-brian…",
    "ready",
    `reconnecting:The machine "${machineId}" is unreachable. Reconnecting (the connection dropped).`,
    `reconnecting:The machine "${machineId}" is unreachable. Reconnect attempt 1 failed: the connection dropped.`,
    `reconnecting:The machine "${machineId}" is unreachable. Reconnecting, attempt 2 (the connection dropped).`,
    "ready",
    `reconnecting:The machine "${machineId}" is unreachable. Reconnecting (the connection dropped).`,
  ])

  const stopping = coordinator.stop()
  await stopping
  expect(sleeps[2]?.signal?.aborted).toBe(true)
  unsubscribe()
})

test("concurrent aliases for one canonical machine share one deployment and one stream lifecycle", async () => {
  const machineId = "brian@dev.internal"
  const waitForStream = async (condition: () => boolean): Promise<void> => {
    for (let turn = 0; !condition() && turn < 100; turn += 1) {
      await Bun.sleep(0)
    }
    expect(condition()).toBe(true)
  }
  let resolvedAliases = 0
  let releaseAliases!: () => void
  const aliasesReleased = new Promise<void>((resolve) => {
    releaseAliases = resolve
  })
  let deployments = 0
  let streams = 0
  const client: DaemonChannelClient = {
    openConversationStream: async () => {
      throw new Error("no conversation stream in this fixture")
    },
    rpc: async (name, input) =>
      name === "host.sync"
        ? {
            fingerprint: input.fingerprint,
            transferDigest: input.transferDigest,
            activeFingerprint: null,
          }
        : {
            fingerprint: input.fingerprint,
            transferDigest: input.transferDigest,
            revision: 1,
          },
    view: async () => "",
    ping: async () => true,
    readSnapshots: async ({ signal }) => {
      streams += 1
      await new Promise<void>((resolve) =>
        signal?.addEventListener("abort", () => resolve(), { once: true }),
      )
    },
  }
  const coordinator = createRemoteStationCoordinator({ clock: testClock({ startsAt: 0 }), log: { info: () => {} }, randomId: testIds(0), runtime, carries: carryOwnerWithoutTrees(),
    gateway: {
      resolve: async (host) => {
        resolvedAliases += 1
        if (resolvedAliases === 2) releaseAliases()
        await aliasesReleased
        return {
          id: machineId,
          label: host,
          deployDaemon: async () => {
            deployments += 1
            return client
          },
          wrapAttach: (command) => command,
        }
      },
      stop: async () => {},
    },
    merger: createSnapshotMerger({ local: empty }),
    collectFiles: async () => [...transferredFiles],
  })

  await Promise.all([
    coordinator.syncStation({
      directoryName: "workers-home",
      directory: "/stations/workers-home",
      stationId: "workers",
      title: "Workers",
      host: "devbox-alias-one",
      terminalId: "fake", carries: [],
      fingerprint: "fp-workers",
    }),
    coordinator.syncStation({
      directoryName: "planner-home",
      directory: "/stations/planner-home",
      stationId: "planner",
      title: "Planner",
      host: "devbox-alias-two",
      terminalId: "fake", carries: [],
      fingerprint: "fp-planner",
    }),
  ])
  await waitForStream(() => streams > 0)

  expect(deployments).toBe(1)
  expect(streams).toBe(1)
  await coordinator.stop()
})

test("coordinator starts gateway cancellation before joining an in-flight deployment", async () => {
  const machineId = "brian@dev.internal"
  const order: string[] = []
  let deploymentStarted!: () => void
  const started = new Promise<void>((resolve) => {
    deploymentStarted = resolve
  })
  let cancelDeployment!: () => void
  const deployment = new Promise<DaemonChannelClient>((_resolve, reject) => {
    cancelDeployment = () => {
      order.push("deployment-cancelled")
      reject(new MachineUnavailable({ machineId }))
    }
  })
  const coordinator = createRemoteStationCoordinator({ clock: testClock({ startsAt: 0 }), log: { info: () => {} }, randomId: testIds(0), runtime, carries: carryOwnerWithoutTrees(),
    gateway: {
      resolve: async () => ({
        id: machineId,
        label: "dev-brian",
        deployDaemon: async () => {
          order.push("deployment-started")
          deploymentStarted()
          return deployment
        },
        wrapAttach: (command) => command,
      }),
      stop: async () => {
        order.push("gateway-stop")
        cancelDeployment()
      },
    },
    merger: createSnapshotMerger({ local: empty }),
    collectFiles: async () => [...transferredFiles],
  })
  const syncing = coordinator.syncStation({
    directoryName: "workers-home",
    directory: "/stations/workers-home",
    stationId: "workers",
    title: "Workers",
    host: "dev-brian",
    terminalId: "fake", carries: [],
    fingerprint: "fp-workers",
  })

  await started
  const stopping = coordinator.stop()
  await expect(syncing).resolves.toBeUndefined()
  await expect(stopping).resolves.toBeUndefined()
  expect(order).toEqual([
    "deployment-started",
    "gateway-stop",
    "deployment-cancelled",
  ])
})

test("an initially unreachable declaration stays durable, and heals in the background by syncing once its machine answers", async () => {
  const machineId = "brian@dev.internal"
  let deployments = 0
  let releaseRetry!: () => void
  const retryHeld = new Promise<void>((resolve) => {
    releaseRetry = resolve
  })
  const client: DaemonChannelClient = {
    openConversationStream: async () => {
      throw new Error("no conversation stream in this fixture")
    },
    rpc: async (name, input) => name === "host.sync"
      ? { fingerprint: input.fingerprint, transferDigest: input.transferDigest, activeFingerprint: input.fingerprint }
      : { fingerprint: input.fingerprint, transferDigest: input.transferDigest, revision: 1 },
    view: async () => "",
    ping: async () => true,
    readSnapshots: async (handlers) => {
      handlers.onOpen({ daemonInstanceId: "daemon", streamId: "stream" })
      await handlers.onSnapshot({
        revision: 1,
        homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] }, tendy: { kind: "none" as const } }, gardens: [],
        stations: [
          {
            id: "workers",
            title: "Workers",
            updatedRevision: 1,
            draw: { healed: true },
            childRoles: [],
            view: null,
            sessions: [],
            frame: null,
          },
        ],
      })
      await new Promise<void>((resolve) =>
        handlers.signal?.addEventListener("abort", () => resolve(), {
          once: true,
        }),
      )
    },
  }
  const gateway: RemoteMachineGateway = {
    resolve: async () => ({
      id: machineId,
      label: "dev-brian",
      deployDaemon: async () => {
        deployments += 1
        if (deployments === 1) {
          throw new MachineUnavailable({ machineId })
        }
        return client
      },
      wrapAttach: (command) => command,
    }),
    stop: async () => {},
  }
  const merger = createSnapshotMerger({ local: empty })
  const coordinator = createRemoteStationCoordinator({ clock: testClock({ startsAt: 0 }), log: { info: () => {} }, randomId: testIds(0), runtime, carries: carryOwnerWithoutTrees(),
    gateway,
    merger,
    collectFiles: async () => [...transferredFiles],
    sleep: async (_milliseconds, signal) =>
      new Promise<void>((resolve) => {
        let settled = false
        const finish = () => {
          if (settled) return
          settled = true
          signal?.removeEventListener("abort", finish)
          resolve()
        }
        void retryHeld.then(finish)
        signal?.addEventListener("abort", finish, { once: true })
      }),
  })

  const declaration = {
    directoryName: "workers",
    directory: "/stations/workers",
    stationId: "workers",
    title: "Workers",
    host: "dev-brian",
    terminalId: "fake", carries: [],
    fingerprint: "fp-1",
  }
  coordinator.onResyncWanted(() => { void coordinator.syncStation(declaration) })
  await expect(coordinator.syncStation(declaration)).resolves.toBeUndefined()

  const unreachable = merger.current()
  expect(unreachable.stations).toEqual([
    {
      id: "workers",
      title: "Workers",
      updatedRevision: unreachable.revision,
      draw: null,
      childRoles: [],
      view: null,
      sessions: [],
      frame: {
        kind: "reconnecting",
        detail: `The machine "${machineId}" is unreachable. Reconnect attempt 1 failed: the connection dropped.`,
        reason: "transport",
      },
    },
  ])
  expect(coordinator.ownershipClaims()).toEqual([
    { stationId: "workers", sourceName: "workers", host: "dev-brian" },
  ])
  expect(deployments).toBe(1)

  releaseRetry()
  for (
    let turn = 0;
    merger.current().stations[0]?.frame !== null && turn < 100;
    turn += 1
  ) {
    await Bun.sleep(0)
  }
  expect(deployments).toBe(2)
  expect(merger.current().stations[0]).toEqual(
    expect.objectContaining({ draw: { healed: true }, frame: null }),
  )
  await coordinator.stop()
})

test("a multi-cause provisioning failure is preserved instead of presented as machine-unreachable", async () => {
  const machineId = "brian@dev.internal"
  const machineUnavailable = new Error(
    `The machine "${machineId}" is unreachable.`,
  )
  const releaseFailure = new Error("the provisioning lock could not be released")
  const provisioningFailure = new AggregateError(
    [machineUnavailable, releaseFailure],
    machineUnavailable.message,
  )
  let daemonFailure: Error | undefined = provisioningFailure
  const calls: string[] = []
  const client: DaemonChannelClient = {
    openConversationStream: async () => {
      throw new Error("no conversation stream in this fixture")
    },
    rpc: async (name) => {
      calls.push(name)
      throw new Error(`unexpected ${name}`)
    },
    view: async () => "",
    ping: async () => true,
    readSnapshots: async () => {},
  }
  const gateway: RemoteMachineGateway = {
    resolve: async () => ({
      id: machineId,
      label: "dev-brian",
      deployDaemon: async () => {
        const failure = daemonFailure
        daemonFailure = undefined
        if (failure !== undefined) throw failure
        return client
      },
      wrapAttach: (command) => command,
    }),
    stop: async () => {},
  }
  const coordinator = createRemoteStationCoordinator({ clock: testClock({ startsAt: 0 }), log: { info: () => {} }, randomId: testIds(0), runtime, carries: carryOwnerWithoutTrees(),
    gateway,
    merger: createSnapshotMerger({ local: empty }),
    collectFiles: async () => [...transferredFiles],
  })

  await expect(
    coordinator.syncStation({
      directoryName: "workers",
      directory: "/stations/workers",
      stationId: "workers",
      title: "Workers",
      host: "dev-brian",
      terminalId: "fake", carries: [],
      fingerprint: "fp-1",
    }),
  ).rejects.toBe(provisioningFailure)

  expect(coordinator.clientForStation("workers")).toBeUndefined()
  expect(calls).toEqual([])
  await coordinator.stop()
})

test("an ambiguous first activation is re-synced instead of cached as complete", async () => {
  const machineId = "brian@dev.internal"
  let syncs = 0
  let activations = 0
  const client: DaemonChannelClient = {
    openConversationStream: async () => {
      throw new Error("no conversation stream in this fixture")
    },
    rpc: async (name, input) => {
      if (name === "host.sync") {
        syncs += 1
        return {
          fingerprint: input.fingerprint,
          transferDigest: input.transferDigest,
          activeFingerprint: syncs === 1 ? null : input.fingerprint,
        }
      }
      if (name === "host.activate") {
        activations += 1
        throw new MachineUnavailable({ machineId })
      }
      throw new Error(`unexpected ${name}`)
    },
    view: async () => "",
    ping: async () => true,
    readSnapshots: async ({ signal }) => {
      await new Promise<void>((resolve) =>
        signal?.addEventListener("abort", () => resolve(), { once: true }),
      )
    },
  }
  const gateway: RemoteMachineGateway = {
    resolve: async () => ({
      id: machineId,
      label: "dev-brian",
      deployDaemon: async () => client,
      wrapAttach: (command) => command,
    }),
    stop: async () => {},
  }
  const merger = createSnapshotMerger({ local: empty })
  const coordinator = createRemoteStationCoordinator({ clock: testClock({ startsAt: 0 }), log: { info: () => {} }, randomId: testIds(0), runtime, carries: carryOwnerWithoutTrees(),
    gateway,
    merger,
    collectFiles: async () => [
      { path: "tend.station.ts", contents: "Ynl0ZXM=" },
    ],
  })
  const input = {
    directoryName: "workers",
    directory: "/stations/workers",
    stationId: "workers",
    title: "Workers",
    host: "dev-brian",
    terminalId: "fake", carries: [],
    fingerprint: "fp-1",
  }

  await expect(coordinator.syncStation(input)).resolves.toBeUndefined()
  await expect(coordinator.syncStation(input)).resolves.toBeUndefined()

  expect(syncs).toBe(2)
  expect(activations).toBe(2)
  expect(coordinator.machineForStation("workers")).toBe(machineId)
  await coordinator.stop()
})

test("remote snapshots cache their immutable view before publication", async () => {
  let deliver: (() => void) | undefined
  const client: DaemonChannelClient = {
    openConversationStream: async () => {
      throw new Error("no conversation stream in this fixture")
    },
    rpc: async (_name, input) => ({
      fingerprint: input.fingerprint,
      transferDigest: input.transferDigest,
      activeFingerprint: "fp-1",
    }),
    view: async () => "export default 'remote view'",
    ping: async () => true,
    readSnapshots: async (handlers) => {
      deliver = () => {
        handlers.onOpen({ daemonInstanceId: "daemon", streamId: "stream" })
        void handlers.onSnapshot({
          revision: 2,
          homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] }, tendy: { kind: "none" as const } }, gardens: [],
          stations: [
            {
              id: "workers",
              title: "Workers",
              updatedRevision: 2,
              draw: null,
              childRoles: [],
              view: {
                href: "/v1/views/workers/fp-view",
                fingerprint: "fp-view",
              },
              sessions: [],
              frame: null,
            },
          ],
        })
      }
      await new Promise<void>((resolve) =>
        handlers.signal?.addEventListener("abort", () => resolve(), { once: true }),
      )
    },
  }
  const gateway: RemoteMachineGateway = {
    resolve: async () => ({
      id: "brian@dev.internal",
      label: "dev-brian",
      deployDaemon: async () => client,
      wrapAttach: (command) => command,
    }),
    stop: async () => {},
  }
  const merger = createSnapshotMerger({ local: empty })
  const coordinator = createRemoteStationCoordinator({ clock: testClock({ startsAt: 0 }), log: { info: () => {} }, randomId: testIds(0), runtime, carries: carryOwnerWithoutTrees(),
    gateway,
    merger,
    collectFiles: async () => [
      { path: "tend.station.ts", contents: "Ynl0ZXM=" },
    ],
  })
  await coordinator.syncStation({
    directoryName: "workers",
    directory: "/stations/workers",
    stationId: "workers",
    title: "Workers",
    host: "dev-brian",
    terminalId: "fake", carries: [],
    fingerprint: "fp-1",
  })
  for (let turn = 0; deliver === undefined && turn < 20; turn += 1) {
    await Bun.sleep(0)
  }
  deliver?.()
  for (let turn = 0; merger.current().stations[0]?.view === null && turn < 20; turn += 1) {
    await Bun.sleep(0)
  }

  expect(coordinator.views.get("workers", "fp-view")).toBe(
    "export default 'remote view'",
  )
  expect(merger.current().stations[0]?.view?.fingerprint).toBe("fp-view")
  await coordinator.stop()
})

test("remote view custody retains only semantic references and clears on retirement and stop", async () => {
  const machineId = "brian@dev.internal"
  let activeFingerprint: string | null = null
  let publish:
    | ((snapshot: WireSnapshot) => void | Promise<void>)
    | undefined
  const viewRequests = new Map<string, number>()
  const client: DaemonChannelClient = {
    openConversationStream: async () => {
      throw new Error("no conversation stream in this fixture")
    },
    rpc: async (name, input) => {
      if (name === "host.sync") {
        return {
          fingerprint: input.fingerprint,
          transferDigest: input.transferDigest,
          activeFingerprint:
            input.fingerprint === "view-22" ? null : activeFingerprint,
        }
      }
      activeFingerprint = input.fingerprint as string
      return {
        fingerprint: input.fingerprint,
        transferDigest: input.transferDigest,
        revision: 1,
      }
    },
    view: async (_stationId, fingerprint) => {
      viewRequests.set(fingerprint, (viewRequests.get(fingerprint) ?? 0) + 1)
      return `source ${fingerprint}`
    },
    ping: async () => true,
    readSnapshots: async (handlers) => {
      handlers.onOpen({ daemonInstanceId: "daemon", streamId: "stream" })
      publish = handlers.onSnapshot
      await new Promise<void>((resolve) =>
        handlers.signal?.addEventListener("abort", () => resolve(), {
          once: true,
        }),
      )
    },
  }
  const merger = createSnapshotMerger({ local: empty })
  const coordinator = createRemoteStationCoordinator({ clock: testClock({ startsAt: 0 }), log: { info: () => {} }, randomId: testIds(0), runtime, carries: carryOwnerWithoutTrees(),
    gateway: {
      resolve: async () => ({
        id: machineId,
        label: "dev-brian",
        deployDaemon: async () => client,
        wrapAttach: (command) => command,
      }),
      stop: async () => {},
    },
    merger,
    collectFiles: async () => [...transferredFiles],
  })
  const declaration = {
    directoryName: "workers",
    directory: "/stations/workers",
    stationId: "workers",
    title: "Workers",
    host: "dev-brian",
    terminalId: "fake", carries: [],
  }
  let revision = 0
  const snapshot = (
    fingerprint: string,
  ): WireSnapshot => ({
    revision: ++revision,
    homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] }, tendy: { kind: "none" as const } }, gardens: [],
    stations: [
      {
        id: "workers",
        title: "Workers",
        updatedRevision: revision,
        draw: null,
        childRoles: [],
        view: {
          href: `/v1/views/workers/${fingerprint}`,
          fingerprint,
        },
        sessions: [],
        frame: null,
      },
    ],
  })

  await coordinator.syncStation({ ...declaration, fingerprint: "view-0" })
  for (let turn = 0; publish === undefined && turn < 20; turn += 1) {
    await Bun.sleep(0)
  }
  for (let version = 0; version <= 5; version += 1) {
    await publish!(snapshot(`view-${version}`))
  }
  coordinator.setCollision(
    "workers",
    'The station "workers" has duplicate declarations.',
    "remote",
  )
  for (let version = 6; version <= 20; version += 1) {
    await publish!(snapshot(`view-${version}`))
  }
  await publish!(snapshot("view-5"))
  await publish!(snapshot("view-20"))
  coordinator.setCollision("workers", null)

  expect(viewRequests.get("view-5")).toBe(1)
  expect(coordinator.views.get("workers", "view-0")).toBe("source view-0")
  expect(coordinator.views.get("workers", "view-5")).toBeUndefined()
  expect(coordinator.views.get("workers", "view-19")).toBeUndefined()
  expect(coordinator.views.get("workers", "view-20")).toBe("source view-20")
  expect(coordinator.views.get("workers", "view-10")).toBeUndefined()

  await publish!(snapshot("view-21"))
  expect(coordinator.views.get("workers", "view-5")).toBeUndefined()
  expect(coordinator.views.get("workers", "view-19")).toBeUndefined()
  expect(coordinator.views.get("workers", "view-20")).toBeUndefined()
  expect(coordinator.views.get("workers", "view-0")).toBe("source view-0")
  expect(coordinator.views.get("workers", "view-21")).toBe("source view-21")

  await coordinator.removeStation("workers")
  await coordinator.syncStation({ ...declaration, fingerprint: "view-22" })
  expect(coordinator.views.get("workers", "view-21")).toBeUndefined()
  await publish!(snapshot("view-22"))
  expect(coordinator.views.get("workers", "view-22")).toBe("source view-22")

  await coordinator.stop()
  expect(coordinator.views.get("workers", "view-22")).toBeUndefined()
})

test("remote view custody includes machine identity across relocation", async () => {
  const deliveries = new Map<string, () => void>()
  const handles = new Map<string, RemoteMachineHandle>()
  for (const [host, machineId] of [
    ["dev-one", "brian@one.internal"],
    ["dev-two", "brian@two.internal"],
  ] as const) {
    const client: DaemonChannelClient = {
    openConversationStream: async () => {
      throw new Error("no conversation stream in this fixture")
    },
      rpc: async (name, input) =>
        name === "host.sync"
          ? {
              fingerprint: input.fingerprint,
              transferDigest: input.transferDigest,
              activeFingerprint: input.fingerprint,
            }
          : {
              fingerprint: input.fingerprint,
              transferDigest: input.transferDigest,
              revision: 1,
            },
      view: async () => `export default ${JSON.stringify(machineId)}`,
      ping: async () => true,
      readSnapshots: async (handlers) => {
        deliveries.set(machineId, () => {
          handlers.onOpen({
            daemonInstanceId: `daemon-${machineId}`,
            streamId: `stream-${machineId}`,
          })
          void handlers.onSnapshot({
            revision: 1,
            homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] }, tendy: { kind: "none" as const } }, gardens: [],
            stations: [
              {
                id: "workers",
                title: "Workers",
                updatedRevision: 1,
                draw: null,
                childRoles: [],
                view: {
                  href: "/v1/views/workers/shared-view",
                  fingerprint: "shared-view",
                },
                sessions: [],
                frame: null,
              },
            ],
          })
        })
        await new Promise<void>((resolve) =>
          handlers.signal?.addEventListener("abort", () => resolve(), {
            once: true,
          }),
        )
      },
    }
    handles.set(host, {
      id: machineId,
      label: host,
      deployDaemon: async () => client,
      wrapAttach: (command) => command,
    })
  }
  const coordinator = createRemoteStationCoordinator({ clock: testClock({ startsAt: 0 }), log: { info: () => {} }, randomId: testIds(0), runtime, carries: carryOwnerWithoutTrees(),
    gateway: {
      resolve: async (host) => handles.get(host)!,
      stop: async () => {},
    },
    merger: createSnapshotMerger({ local: empty }),
    collectFiles: async () => [...transferredFiles],
  })
  const declaration = {
    directoryName: "workers",
    directory: "/stations/workers",
    stationId: "workers",
    title: "Workers",
    terminalId: "fake", carries: [],
  }

  await coordinator.syncStation({
    ...declaration,
    host: "dev-one",
    fingerprint: "fp-one",
  })
  for (let turn = 0; !deliveries.has("brian@one.internal") && turn < 20; turn += 1) {
    await Bun.sleep(0)
  }
  deliveries.get("brian@one.internal")?.()
  await Bun.sleep(0)
  expect(coordinator.views.get("workers", "shared-view")).toContain(
    "brian@one.internal",
  )

  await coordinator.syncStation({
    ...declaration,
    host: "dev-two",
    fingerprint: "fp-two",
  })
  expect(coordinator.views.get("workers", "shared-view")).toBeUndefined()
  await coordinator.stop()
})

test("coordinator stop aborts a view fetch before draining its machine stream", async () => {
  let viewStarted!: () => void
  const started = new Promise<void>((resolve) => {
    viewStarted = resolve
  })
  let viewSignal: AbortSignal | undefined
  let gatewayStopped = false
  const client: DaemonChannelClient = {
    openConversationStream: async () => {
      throw new Error("no conversation stream in this fixture")
    },
    rpc: async (_name, input) => ({
      fingerprint: input.fingerprint,
      transferDigest: input.transferDigest,
      activeFingerprint: input.fingerprint,
    }),
    view: async (_stationId, _fingerprint, options) => {
      viewSignal = options?.signal
      viewStarted()
      await new Promise<void>((_resolve, reject) => {
        options?.signal?.addEventListener(
          "abort",
          () =>
            reject(
              new Error(
                'The machine "brian@dev.internal" is unreachable.',
              ),
            ),
          { once: true },
        )
      })
      throw new Error("the aborted view must not resolve")
    },
    ping: async () => true,
    readSnapshots: async (handlers) => {
      handlers.onOpen({ daemonInstanceId: "daemon", streamId: "stream" })
      await handlers.onSnapshot({
        revision: 1,
        homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] }, tendy: { kind: "none" as const } }, gardens: [],
        stations: [
          {
            id: "workers",
            title: "Workers",
            updatedRevision: 1,
            draw: null,
            childRoles: [],
            view: {
              href: "/v1/views/workers/fp-view",
              fingerprint: "fp-view",
            },
            sessions: [],
            frame: null,
          },
        ],
      })
    },
  }
  const gateway: RemoteMachineGateway = {
    resolve: async () => ({
      id: "brian@dev.internal",
      label: "dev-brian",
      deployDaemon: async () => client,
      wrapAttach: (command) => command,
    }),
    stop: async () => {
      gatewayStopped = true
    },
  }
  const coordinator = createRemoteStationCoordinator({ clock: testClock({ startsAt: 0 }), log: { info: () => {} }, randomId: testIds(0), runtime, carries: carryOwnerWithoutTrees(),
    gateway,
    merger: createSnapshotMerger({ local: empty }),
    collectFiles: async () => [...transferredFiles],
  })

  await coordinator.syncStation({
    directoryName: "workers",
    directory: "/stations/workers",
    stationId: "workers",
    title: "Workers",
    host: "dev-brian",
    terminalId: "fake", carries: [],
    fingerprint: "fp-1",
  })
  await started

  await coordinator.stop()
  expect(viewSignal?.aborted).toBe(true)
  expect(gatewayStopped).toBe(true)
})

test("coordinator stop reports an accepted stream that could not be released", async () => {
  const cleanupFailure = new DaemonStreamCleanupError(
    'The machine "brian@dev.internal" is unreachable.',
  )
  let streamStarted!: () => void
  const started = new Promise<void>((resolve) => {
    streamStarted = resolve
  })
  let gatewayStopped = false
  const client: DaemonChannelClient = {
    openConversationStream: async () => {
      throw new Error("no conversation stream in this fixture")
    },
    rpc: async (_name, input) => ({
      fingerprint: input.fingerprint,
      transferDigest: input.transferDigest,
      activeFingerprint: input.fingerprint,
    }),
    view: async () => "",
    ping: async () => true,
    readSnapshots: async ({ signal }) => {
      streamStarted()
      await new Promise<void>((resolve) =>
        signal?.addEventListener("abort", () => resolve(), { once: true }),
      )
      throw cleanupFailure
    },
  }
  const coordinator = createRemoteStationCoordinator({ clock: testClock({ startsAt: 0 }), log: { info: () => {} }, randomId: testIds(0), runtime, carries: carryOwnerWithoutTrees(),
    gateway: {
      resolve: async () => ({
        id: "brian@dev.internal",
        label: "dev-brian",
        deployDaemon: async () => client,
        wrapAttach: (command) => command,
      }),
      stop: async () => {
        gatewayStopped = true
      },
    },
    merger: createSnapshotMerger({ local: empty }),
    collectFiles: async () => [...transferredFiles],
  })

  await coordinator.syncStation({
    directoryName: "workers",
    directory: "/stations/workers",
    stationId: "workers",
    title: "Workers",
    host: "dev-brian",
    terminalId: "fake", carries: [],
    fingerprint: "fp-1",
  })
  await started

  await expect(coordinator.stop()).rejects.toBe(cleanupFailure)
  expectedRuntimeFailure = cleanupFailure
  expect(gatewayStopped).toBe(true)
})

test("coordinator stop aggregates supervisor custody and gateway release failures in stable order", async () => {
  const cleanupFailure = new DaemonStreamCleanupError(
    'The machine "brian@dev.internal" is unreachable.',
  )
  const gatewayFailure = new Error("exact provision release failed")
  let streamStarted!: () => void
  const started = new Promise<void>((resolve) => {
    streamStarted = resolve
  })
  const client: DaemonChannelClient = {
    openConversationStream: async () => {
      throw new Error("no conversation stream in this fixture")
    },
    rpc: async (_name, input) => ({
      fingerprint: input.fingerprint,
      transferDigest: input.transferDigest,
      activeFingerprint: input.fingerprint,
    }),
    view: async () => "",
    ping: async () => true,
    readSnapshots: async ({ signal }) => {
      streamStarted()
      await new Promise<void>((resolve) =>
        signal?.addEventListener("abort", () => resolve(), { once: true }),
      )
      throw cleanupFailure
    },
  }
  const coordinator = createRemoteStationCoordinator({ clock: testClock({ startsAt: 0 }), log: { info: () => {} }, randomId: testIds(0), runtime, carries: carryOwnerWithoutTrees(),
    gateway: {
      resolve: async () => ({
        id: "brian@dev.internal",
        label: "dev-brian",
        deployDaemon: async () => client,
        wrapAttach: (command) => command,
      }),
      stop: async () => {
        throw gatewayFailure
      },
    },
    merger: createSnapshotMerger({ local: empty }),
    collectFiles: async () => [...transferredFiles],
  })

  await coordinator.syncStation({
    directoryName: "workers",
    directory: "/stations/workers",
    stationId: "workers",
    title: "Workers",
    host: "dev-brian",
    terminalId: "fake", carries: [],
    fingerprint: "fp-1",
  })
  await started

  const failure = await coordinator.stop().catch((error: unknown) => error)
  expectedRuntimeFailure = failure
  expect(failure).toBeInstanceOf(AggregateError)
  expect((failure as AggregateError).errors).toEqual([
    cleanupFailure,
    gatewayFailure,
  ])
})

test("concurrent coordinator stops share the complete gateway drain", async () => {
  let gatewayStopStarted!: () => void
  const gatewayStarted = new Promise<void>((resolve) => {
    gatewayStopStarted = resolve
  })
  let releaseGateway!: () => void
  const gatewayReleased = new Promise<void>((resolve) => {
    releaseGateway = resolve
  })
  const coordinator = createRemoteStationCoordinator({ clock: testClock({ startsAt: 0 }), log: { info: () => {} }, randomId: testIds(0), runtime, carries: carryOwnerWithoutTrees(),
    gateway: {
      resolve: async () => {
        throw new Error("no machine should be resolved")
      },
      stop: async () => {
        gatewayStopStarted()
        await gatewayReleased
      },
    },
    merger: createSnapshotMerger({ local: empty }),
    collectFiles: async () => [...transferredFiles],
  })

  const first = coordinator.stop()
  await gatewayStarted
  const second = coordinator.stop()
  expect(
    await Promise.race([
      second.then(() => "stopped" as const),
      Bun.sleep(20).then(() => "draining" as const),
    ]),
  ).toBe("draining")
  releaseGateway()
  await expect(Promise.all([first, second])).resolves.toEqual([
    undefined,
    undefined,
  ])
})

test.each(["coordinator", "root"] as const)("coordinator shutdown joins an admitted durable-ownership restore (%s)", async mode => {
  const stateDirectory = await mkdtemp(join(tmpdir(), "tend-owner-stop-"))
  const ledger = await openRemoteOwnershipLedger({ randomId: testIds(0), stateDirectory })
  await ledger.replace([
    {
      stationId: "workers",
      machineId: "brian@dev.internal",
      host: "dev-brian",
      sourceDirectory: "/stations/workers",
      sourceName: "workers",
      fingerprint: "fp-1",
      title: "Workers",
      terminalId: "fake",
      confirmed: true,
    },
  ])
  let resolveStarted!: () => void
  const enteredResolve = new Promise<void>((resolve) => {
    resolveStarted = resolve
  })
  let releaseResolve!: () => void
  const resolveReleased = new Promise<void>((resolve) => {
    releaseResolve = resolve
  })
  let gatewayStopped = false
  const merger = createSnapshotMerger({ local: empty })
  const coordinator = createRemoteStationCoordinator({ clock: testClock({ startsAt: 0 }), log: { info: () => {} }, randomId: testIds(0), runtime, carries: carryOwnerWithoutTrees(),
    gateway: {
      resolve: async () => {
        resolveStarted()
        await resolveReleased
        return {
          id: "brian@dev.internal",
          label: "dev-brian",
          deployDaemon: async () => {
            throw new Error("the daemon must not start during shutdown")
          },
          wrapAttach: (command) => command,
        }
      },
      stop: async () => {
        gatewayStopped = true
      },
    },
    merger,
    collectFiles: async () => [...transferredFiles],
    stateDirectory,
  })

  try {
    await enteredResolve
    let stopSettled = false
    const stopping = (mode === "root" ? runtime.dispose() : coordinator.stop()).finally(() => {
      stopSettled = true
    })
    await Bun.sleep(0)
    expect(stopSettled).toBe(false)
    expect(gatewayStopped).toBe(true)

    releaseResolve()
    await stopping
    expect(coordinator.ownershipClaims()).toEqual([])
  } finally {
    releaseResolve()
    await coordinator.stop().catch(() => undefined)
    merger.stop()
    await rm(stateDirectory, { recursive: true, force: true })
  }
})

test("coordinator stop drains an admitted sync before any post-stop RPC or ownership mutation", async () => {
  let collectionStarted!: () => void
  const enteredCollection = new Promise<void>((resolve) => {
    collectionStarted = resolve
  })
  let releaseCollection!: () => void
  const collectionReleased = new Promise<void>((resolve) => {
    releaseCollection = resolve
  })
  const rpcCalls: string[] = []
  const client: DaemonChannelClient = {
    openConversationStream: async () => {
      throw new Error("no conversation stream in this fixture")
    },
    rpc: async (name, input) => {
      rpcCalls.push(name)
      return name === "host.sync"
        ? {
            fingerprint: input.fingerprint,
            transferDigest: input.transferDigest,
            activeFingerprint: null,
          }
        : {
            fingerprint: input.fingerprint,
            transferDigest: input.transferDigest,
            revision: 1,
          }
    },
    view: async () => "",
    ping: async () => true,
    readSnapshots: async () => {},
  }
  const coordinator = createRemoteStationCoordinator({ clock: testClock({ startsAt: 0 }), log: { info: () => {} }, randomId: testIds(0), runtime, carries: carryOwnerWithoutTrees(),
    gateway: {
      resolve: async () => ({
        id: "brian@dev.internal",
        label: "dev-brian",
        deployDaemon: async () => client,
        wrapAttach: (command) => command,
      }),
      stop: async () => {},
    },
    merger: createSnapshotMerger({ local: empty }),
    collectFiles: async () => {
      collectionStarted()
      await collectionReleased
      return [...transferredFiles]
    },
  })

  const admitted = coordinator.syncStation({
    directoryName: "workers",
    directory: "/stations/workers",
    stationId: "workers",
    title: "Workers",
    host: "dev-brian",
    terminalId: "fake", carries: [],
    fingerprint: "fp-1",
  })
  await enteredCollection
  const stopping = coordinator.stop()
  const stopState = await Promise.race([
    stopping.then(() => "stopped" as const),
    Bun.sleep(20).then(() => "draining" as const),
  ])

  releaseCollection()
  await admitted
  await stopping

  expect(stopState).toBe("draining")
  expect(rpcCalls).toEqual([])
  expect(coordinator.ownershipClaims()).toEqual([])
})

test("coordinator stop cancels an admitted sync RPC before activation", async () => {
  let syncStarted!: () => void
  const enteredSync = new Promise<void>((resolve) => {
    syncStarted = resolve
  })
  let releaseSync!: () => void
  const syncReleased = new Promise<void>((resolve) => {
    releaseSync = resolve
  })
  let reentered: Promise<void> | undefined
  let syncSignal: AbortSignal | undefined
  const rpcCalls: string[] = []
  const client: DaemonChannelClient = {
    openConversationStream: async () => {
      throw new Error("no conversation stream in this fixture")
    },
    rpc: async (name, input, request) => {
      rpcCalls.push(name)
      if (name === "host.sync") {
        syncSignal = request?.signal
        syncSignal?.addEventListener("abort", () => { reentered = coordinator.stop() }, { once: true })
        syncStarted()
        await syncReleased
        if (request?.signal?.aborted) {
          throw new MachineUnavailable({ machineId: "brian@dev.internal" })
        }
        return {
          fingerprint: input.fingerprint,
          transferDigest: input.transferDigest,
          activeFingerprint: null,
        }
      }
      return {
        fingerprint: input.fingerprint,
        transferDigest: input.transferDigest,
        revision: 1,
      }
    },
    view: async () => "",
    ping: async () => true,
    readSnapshots: async ({ signal }) => {
      await new Promise<void>((resolve) =>
        signal?.addEventListener("abort", () => resolve(), { once: true }),
      )
    },
  }
  const coordinator = createRemoteStationCoordinator({ clock: testClock({ startsAt: 0 }), log: { info: () => {} }, randomId: testIds(0), runtime, carries: carryOwnerWithoutTrees(),
    gateway: {
      resolve: async () => ({
        id: "brian@dev.internal",
        label: "dev-brian",
        deployDaemon: async () => client,
        wrapAttach: (command) => command,
      }),
      stop: async () => {},
    },
    merger: createSnapshotMerger({ local: empty }),
    collectFiles: async () => [...transferredFiles],
  })

  const admitted = coordinator.syncStation({
    directoryName: "workers",
    directory: "/stations/workers",
    stationId: "workers",
    title: "Workers",
    host: "dev-brian",
    terminalId: "fake", carries: [],
    fingerprint: "fp-1",
  })
  await enteredSync
  const stopping = coordinator.stop()
  expect(reentered).toBe(stopping)
  releaseSync()
  await admitted
  await stopping

  expect(syncSignal?.aborted).toBe(true)
  expect(rpcCalls).toEqual(["host.sync"])
})

test.each(["coordinator", "root"] as const)("coordinator stop joins an admitted ownership write and forbids its later RPC (%s)", async mode => {
  let writeStarted!: () => void
  const enteredWrite = new Promise<void>((resolve) => {
    writeStarted = resolve
  })
  let releaseWrite!: () => void
  const writeReleased = new Promise<void>((resolve) => {
    releaseWrite = resolve
  })
  const rpcCalls: string[] = []
  const client: DaemonChannelClient = {
    openConversationStream: async () => {
      throw new Error("no conversation stream in this fixture")
    },
    rpc: async (name, input) => {
      rpcCalls.push(name)
      return name === "host.sync"
        ? {
            fingerprint: input.fingerprint,
            transferDigest: input.transferDigest,
            activeFingerprint: null,
          }
        : {
            fingerprint: input.fingerprint,
            transferDigest: input.transferDigest,
            revision: 1,
          }
    },
    view: async () => "",
    ping: async () => true,
    readSnapshots: async () => {},
  }
  const merger = createSnapshotMerger({ local: empty })
  const coordinator = createRemoteStationCoordinator({ clock: testClock({ startsAt: 0 }), log: { info: () => {} }, randomId: testIds(0), runtime, carries: carryOwnerWithoutTrees(),
    gateway: {
      resolve: async () => ({
        id: "brian@dev.internal",
        label: "dev-brian",
        deployDaemon: async () => client,
        wrapAttach: (command) => command,
      }),
      stop: async () => {},
    },
    merger,
    collectFiles: async () => [...transferredFiles],
    stateDirectory: "/unused-test-ledger",
    openOwnershipLedger: async () => ({
      entries: [],
      retained: new Map(),
      retain: async () => {},
      replace: async () => {
        writeStarted()
        await writeReleased
      },
    }),
  })

  const admitted = coordinator.syncStation({
    directoryName: "workers",
    directory: "/stations/workers",
    stationId: "workers",
    title: "Workers",
    host: "dev-brian",
    terminalId: "fake", carries: [],
    fingerprint: "fp-1",
  })
  await enteredWrite
  const stopping = (mode === "root" ? runtime.dispose() : coordinator.stop())
  expect(
    await Promise.race([
      stopping.then(() => "stopped" as const),
      Bun.sleep(20).then(() => "draining" as const),
    ]),
  ).toBe("draining")

  releaseWrite()
  await admitted
  await stopping

  expect(rpcCalls).toEqual([])
  expect(coordinator.ownershipClaims()).toEqual([])
  expect(merger.current().stations).toEqual([])
})

test("coordinator stop cancels and joins the activation an admitted sync has in flight without publishing it", async () => {
  let activeFingerprint: string | null = null
  let activationStarted!: () => void
  const enteredActivation = new Promise<void>((resolve) => {
    activationStarted = resolve
  })
  let releaseActivation!: () => void
  const activationReleased = new Promise<void>((resolve) => {
    releaseActivation = resolve
  })
  let activationSignal: AbortSignal | undefined
  const client: DaemonChannelClient = {
    openConversationStream: async () => {
      throw new Error("no conversation stream in this fixture")
    },
    rpc: async (name, input, request) => {
      if (name === "host.sync") {
        return {
          fingerprint: input.fingerprint,
          transferDigest: input.transferDigest,
          activeFingerprint,
        }
      }
      if (input.fingerprint === "fp-2") {
        activationSignal = request?.signal
        activationStarted()
        await activationReleased
        if (request?.signal?.aborted) {
          throw new MachineUnavailable({ machineId: "brian@dev.internal" })
        }
      }
      activeFingerprint = input.fingerprint as string
      return {
        fingerprint: input.fingerprint,
        transferDigest: input.transferDigest,
        revision: input.fingerprint === "fp-2" ? 2 : 1,
      }
    },
    view: async () => "",
    ping: async () => true,
    readSnapshots: async ({ signal }) => {
      await new Promise<void>((resolve) =>
        signal?.addEventListener("abort", () => resolve(), { once: true }),
      )
    },
  }
  const merger = createSnapshotMerger({ local: empty })
  const coordinator = createRemoteStationCoordinator({ clock: testClock({ startsAt: 0 }), log: { info: () => {} }, randomId: testIds(0), runtime, carries: carryOwnerWithoutTrees(),
    gateway: {
      resolve: async () => ({
        id: "brian@dev.internal",
        label: "dev-brian",
        deployDaemon: async () => client,
        wrapAttach: (command) => command,
      }),
      stop: async () => {},
    },
    merger,
    collectFiles: async () => [...transferredFiles],
  })
  const declaration = {
    directoryName: "workers",
    directory: "/stations/workers",
    stationId: "workers",
    title: "Workers",
    host: "dev-brian",
    terminalId: "fake", carries: [],
  }

  await coordinator.syncStation({ ...declaration, fingerprint: "fp-1" })
  const activation = coordinator.syncStation({ ...declaration, fingerprint: "fp-2" }).then(
    () => ({ ok: true as const }),
    (error: unknown) => ({ ok: false as const, error }),
  )
  await enteredActivation
  const stopping = coordinator.stop()
  const stopState = await Promise.race([
    stopping.then(() => "stopped" as const),
    Bun.sleep(20).then(() => "draining" as const),
  ])

  releaseActivation()
  const outcome = await activation
  await stopping

  expect(stopState).toBe("draining")
  expect(activationSignal?.aborted).toBe(true)
  expect(outcome.ok).toBe(true)
  expect(String(activeFingerprint)).toBe("fp-1")
})

test("coordinator stop cancels and joins an admitted removal without forgetting ownership", async () => {
  let removalStarted!: () => void
  const enteredRemoval = new Promise<void>((resolve) => {
    removalStarted = resolve
  })
  let releaseRemoval!: () => void
  const removalReleased = new Promise<void>((resolve) => {
    releaseRemoval = resolve
  })
  let removalSignal: AbortSignal | undefined
  const client: DaemonChannelClient = {
    openConversationStream: async () => {
      throw new Error("no conversation stream in this fixture")
    },
    rpc: async (name, input, request) => {
      if (name === "host.sync" && input.removed === true) {
        removalSignal = request?.signal
        removalStarted()
        await removalReleased
        if (request?.signal?.aborted) {
          throw new MachineUnavailable({ machineId: "brian@dev.internal" })
        }
      }
      return name === "host.sync"
        ? {
            fingerprint: input.fingerprint,
            transferDigest: input.transferDigest,
            activeFingerprint: input.removed === true ? "fp-1" : null,
          }
        : {
            fingerprint: input.fingerprint,
            transferDigest: input.transferDigest,
            revision: 1,
          }
    },
    view: async () => "",
    ping: async () => true,
    readSnapshots: async ({ signal }) => {
      await new Promise<void>((resolve) =>
        signal?.addEventListener("abort", () => resolve(), { once: true }),
      )
    },
  }
  const coordinator = createRemoteStationCoordinator({ clock: testClock({ startsAt: 0 }), log: { info: () => {} }, randomId: testIds(0), runtime, carries: carryOwnerWithoutTrees(),
    gateway: {
      resolve: async () => ({
        id: "brian@dev.internal",
        label: "dev-brian",
        deployDaemon: async () => client,
        wrapAttach: (command) => command,
      }),
      stop: async () => {},
    },
    merger: createSnapshotMerger({ local: empty }),
    collectFiles: async () => [...transferredFiles],
  })
  await coordinator.syncStation({
    directoryName: "workers",
    directory: "/stations/workers",
    stationId: "workers",
    title: "Workers",
    host: "dev-brian",
    terminalId: "fake", carries: [],
    fingerprint: "fp-1",
  })

  expect(coordinator.admittedOperations()).toBe(0)
  const removal = coordinator.removeStation("workers")
  await enteredRemoval
  expect(coordinator.admittedOperations()).toBe(1)
  const stopping = coordinator.stop()
  const stopState = await Promise.race([
    stopping.then(() => "stopped" as const),
    Bun.sleep(20).then(() => "draining" as const),
  ])

  releaseRemoval()
  const removed = await removal
  await stopping

  expect(stopState).toBe("draining")
  expect(removalSignal?.aborted).toBe(true)
  expect(removed).toBe(false)
  expect(coordinator.admittedOperations()).toBe(0)
  expect(coordinator.ownershipClaims()).toEqual([
    { stationId: "workers", sourceName: "workers", host: "dev-brian" },
  ])
})

test("coordinator stop closes synchronous condition mutation", async () => {
  const world = fakeWorld([null])
  await world.coordinator.syncStation({
    directoryName: "workers",
    directory: "/stations/workers",
    stationId: "workers",
    title: "Workers",
    host: "dev-brian",
    terminalId: "fake", carries: [],
    fingerprint: "fp-1",
  })
  await world.coordinator.stop()
  const stoppedSnapshot = world.merger.current()

  world.coordinator.setReloadFailure("workers", "late reload failure")
  world.coordinator.setCollision("workers", "late collision", "remote")

  expect(world.merger.current()).toEqual(stoppedSnapshot)
})

const pinnedWorld = async (options: {
  readonly rpc?: (name: string) => void
} = {}) => {
  let durableEntries: readonly RemoteStationOwnership[] = []
  const calls: string[] = []
  const client: DaemonChannelClient = {
    openConversationStream: async () => {
      throw new Error("no conversation stream in this fixture")
    },
    rpc: async (name, input) => {
      calls.push(name)
      options.rpc?.(name)
      return name === "host.sync"
        ? {
            fingerprint: input.fingerprint,
            transferDigest: input.transferDigest,
            activeFingerprint: null,
          }
        : {
            fingerprint: input.fingerprint,
            transferDigest: input.transferDigest,
            revision: 1,
          }
    },
    view: async () => "",
    ping: async () => true,
    readSnapshots: async ({ signal }) => {
      await new Promise<void>((resolve) =>
        signal?.addEventListener("abort", () => resolve(), { once: true }),
      )
    },
  }
  const merger = createSnapshotMerger({ local: empty })
  const coordinator = createRemoteStationCoordinator({ clock: testClock({ startsAt: 0 }), log: { info: () => {} }, randomId: testIds(0), runtime, carries: carryOwnerWithoutTrees(),
    gateway: {
      resolve: async () => ({
        id: "brian@dev.internal",
        label: "dev-brian",
        deployDaemon: async () => client,
        wrapAttach: (command) => command,
      }),
      stop: async () => {},
    },
    merger,
    collectFiles: async () => [...transferredFiles],
    stateDirectory: "/unused-release-ledger",
    openOwnershipLedger: async () => ({
      entries: [],
      retained: new Map(),
      retain: async () => {},
      replace: async (entries) => {
        durableEntries = entries.map((entry) => ({ ...entry }))
      },
    }),
  })
  await coordinator.syncStation({
    directoryName: "workers-home",
    directory: "/stations/workers-home",
    stationId: "workers",
    title: "Workers",
    host: "dev-brian",
    terminalId: "fake", carries: [],
    fingerprint: "fp-1",
  })
  calls.length = 0
  return {
    coordinator,
    merger,
    calls,
    entries: () => durableEntries,
  }
}

test("a release tells a reachable machine before it drops the pin", async () => {
  const world = await pinnedWorld()
  expect(world.entries()).toHaveLength(1)

  await world.coordinator.releaseStation("workers")

  expect(world.calls).toEqual(["host.sync", "host.activate"])
  expect(world.entries()).toEqual([])
  expect(world.coordinator.ownershipClaims()).toEqual([])
  expect(world.coordinator.ownershipForSource("workers-home")).toBeUndefined()
  expect(world.coordinator.machineForStation("workers")).toBeUndefined()
  expect(world.merger.current().stations).toEqual([])
  await world.coordinator.stop()
})

test("a release drops the pin even when the machine holding it cannot be reached", async () => {
  const world = await pinnedWorld({
    rpc: (name) => {
      if (name === "host.sync") {
        throw new MachineUnavailable({ machineId: "brian@dev.internal" })
      }
    },
  })

  await world.coordinator.releaseStation("workers")

  expect(world.calls).toEqual(["host.sync"])
  expect(world.entries()).toEqual([])
  expect(world.coordinator.ownershipClaims()).toEqual([])
  expect(world.coordinator.machineForStation("workers")).toBeUndefined()
  await world.coordinator.stop()
})

test("a release refuses while the pinned machine still reports live sessions", async () => {
  const world = await pinnedWorld()
  world.merger
    .machine("brian@dev.internal", "dev-brian")
    .beginStream("daemon", "stream")
    .publish({
      revision: 1,
      homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] }, tendy: { kind: "none" as const } }, gardens: [],
      stations: [
        {
          id: "workers",
          title: "Workers",
          updatedRevision: 1,
          draw: null,
          childRoles: [],
          view: null,
          sessions: [
            {               id: "worker-1",
              callsign: "called-worker-1",
              identityRevision: 0,
              displayName: "Worker 1",
              alive: true,
              machine: "brian@dev.internal",
              terminal: "fake",
              mail: { revision: 0, count: 0 },
              card: { station: null, agent: null },
              board: { template: { id: "garden", regions: [] }, proposals: [] },
            },
          ],
          frame: null,
        },
      ],
    })

  await expect(world.coordinator.releaseStation("workers")).rejects.toThrow(
    /still has 1 live session on dev-brian/,
  )
  expect(world.calls).toEqual([])
  expect(world.entries()).toHaveLength(1)
  expect(world.coordinator.machineForStation("workers")).toBe(
    "brian@dev.internal",
  )
  await world.coordinator.stop()
})

test("a release names the stations no pin holds instead of quietly passing", async () => {
  const world = await pinnedWorld()
  await expect(world.coordinator.releaseStation("elsewhere")).rejects.toThrow(
    /is not held by another machine/,
  )
  expect(world.entries()).toHaveLength(1)

  await world.coordinator.stop()
  await expect(world.coordinator.releaseStation("workers")).rejects.toThrow(
    /is not held by another machine/,
  )
})

const suspendedOwnership: RemoteStationOwnership = {
  stationId: "workers", machineId: "brian@old.internal", host: "old",
  sourceDirectory: "/stations/workers-home", sourceName: "workers-home",
  fingerprint: "fp-1", title: "Workers", terminalId: "fake", confirmed: true,
  suspended: true,
}

const awaitRetained = async (condition: () => boolean) => {
  while (!condition()) await Bun.sleep(1)
  expect(condition()).toBe(true)
}

test("active ownership restart deploys each machine before any station reload without delaying readiness", async () => {
  const stateDirectory = await mkdtemp(join(tmpdir(), "tend-active-deployment-"))
  const { suspended: _, ...active } = suspendedOwnership
  const entries = [active, { ...active, stationId: "review", sourceName: "review", sourceDirectory: "/stations/review" }]
  const ledger = await openRemoteOwnershipLedger({ randomId: testIds(0), stateDirectory })
  await ledger.replace(entries)
  const deployment = Promise.withResolvers<DaemonChannelClient>()
  let deployments = 0
  const calls: string[] = []
  const client: DaemonChannelClient = {
    openConversationStream: async () => { throw new Error("unexpected conversation") },
    rpc: async name => { calls.push(name); return {} },
    view: async () => "",
    ping: async () => true,
    readSnapshots: async handlers => {
      handlers.onOpen({ daemonInstanceId: "updated-daemon", streamId: "restored" })
      await handlers.onSnapshot({ revision: 1, homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] }, tendy: { kind: "none" as const } }, gardens: [], stations: [remoteStation("workers", "Workers", active.machineId)] })
      await new Promise<void>(resolve => handlers.signal?.aborted ? resolve() : handlers.signal?.addEventListener("abort", () => resolve(), { once: true }))
    },
  }
  const merger = createSnapshotMerger({ local: empty })
  const coordinator = createRemoteStationCoordinator({ clock: testClock({ startsAt: 0 }), log: { info: () => {} }, randomId: testIds(0), runtime, carries: carryOwnerWithoutTrees(), stateDirectory, merger,
    gateway: {
      resolve: async host => {
        expect(host).toBe(active.machineId)
        return { id: host, label: "old", deployDaemon: async () => { deployments++; return deployment.promise }, wrapAttach: command => command }
      },
      stop: async () => {},
    },
  })
  try {
    await coordinator.ready()
    await awaitRetained(() => deployments > 0)
    expect(deployments).toBe(1)
    expect(coordinator.clientForMachine(active.machineId)).toBeUndefined()
    deployment.resolve(client)
    await awaitRetained(() => merger.machineForSession("workers-session") === active.machineId)
    expect(coordinator.clientForMachine(active.machineId)).toBe(client)
    expect(calls).toEqual([])
    expect((await openRemoteOwnershipLedger({ randomId: testIds(0), stateDirectory })).entries).toEqual([...entries].sort((a, b) => a.stationId.localeCompare(b.stationId)))
  } finally {
    deployment.resolve(client)
    await coordinator.stop()
    await rm(stateDirectory, { recursive: true, force: true })
  }
})

test("suspended-only restart recovers session routing without awaiting lookup or restoring authority", async () => {
  const stateDirectory = await mkdtemp(join(tmpdir(), "tend-suspended-routing-"))
  const ledger = await openRemoteOwnershipLedger({ randomId: testIds(0), stateDirectory })
  await ledger.replace([suspendedOwnership])
  let releaseLookup!: () => void
  const lookup = new Promise<void>(resolve => { releaseLookup = resolve })
  const calls: string[] = []
  const client: DaemonChannelClient = {
    openConversationStream: async () => { throw new Error("unexpected conversation") },
    rpc: async name => { calls.push(name); return {} },
    view: async () => "",
    ping: async () => true,
    readSnapshots: async handlers => {
      handlers.onOpen({ daemonInstanceId: "old-daemon", streamId: "retained" })
      await handlers.onSnapshot({ revision: 1, homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] }, tendy: { kind: "none" as const } }, gardens: [], stations: [remoteStation("workers", "Remote workers", suspendedOwnership.machineId)] })
      await new Promise<void>(resolve => handlers.signal?.addEventListener("abort", () => resolve(), { once: true }))
    },
  }
  const merger = createSnapshotMerger({ local: empty })
  const coordinator = createRemoteStationCoordinator({ clock: testClock({ startsAt: 0 }), log: { info: () => {} }, randomId: testIds(0), runtime, carries: carryOwnerWithoutTrees(),
    stateDirectory, merger,
    gateway: {
      resolve: async host => {
        expect(host).toBe(suspendedOwnership.machineId)
        await lookup
        return {
          id: host, label: "old", deployDaemon: async () => client,
          wrapAttach: command => ({ argv: ["ssh", "old", ...command.argv] }),
        }
      },
      stop: async () => {},
    },
  })
  try {
    await coordinator.ready()
    expect(coordinator.machineIds()).toEqual([suspendedOwnership.machineId])
    expect(coordinator.ownershipClaims()).toEqual([])
    expect(coordinator.machineForStation("workers")).toBeUndefined()
    releaseLookup()
    await awaitRetained(() => merger.machineForSession("workers-session") === suspendedOwnership.machineId)
    expect(coordinator.clientForMachine(suspendedOwnership.machineId)).toBe(client)
    expect(coordinator.clientForStation("workers")).toBeUndefined()
    expect(coordinator.wrapAttach(suspendedOwnership.machineId, { argv: ["attach"] })).toEqual({ argv: ["ssh", "old", "attach"] })
    expect(merger.machineForStation("workers")).toBeUndefined()
    expect(calls).toEqual([])
  } finally {
    releaseLookup()
    await coordinator.stop()
    await rm(stateDirectory, { recursive: true, force: true })
  }
})

for (const operation of ["delete", "relocate", "local-identity-change"] as const) {
  test(`suspended ${operation} preserves unreachable and failed retirement across restart before forgetting custody`, async () => {
    const stateDirectory = await mkdtemp(join(tmpdir(), `tend-suspended-${operation}-`))
    const ledger = await openRemoteOwnershipLedger({ randomId: testIds(0), stateDirectory })
    await ledger.replace([suspendedOwnership])
    const calls: Array<{ machine: string; name: string; removed: boolean }> = []
    let reachable = false
    let retirementFails = false
    let removalPersistenceFails = false
    const persistenceFailure = new Error("suspended ownership removal failed")
    const failure = new Error("remote retirement refused")
    const clients = new Map<string, DaemonChannelClient>()
    for (const id of [suspendedOwnership.machineId, "brian@next.internal"]) {
      clients.set(id, {
        openConversationStream: async () => { throw new Error("unexpected conversation") },
        view: async () => "",
        ping: async () => true,
        readSnapshots: async ({ signal }) => {
          await new Promise<void>(resolve => signal?.addEventListener("abort", () => resolve(), { once: true }))
        },
        rpc: async (name, input) => {
          calls.push({ machine: id, name, removed: input.removed === true })
          if (id === suspendedOwnership.machineId && retirementFails) throw failure
          return name === "host.sync"
            ? { fingerprint: input.fingerprint, transferDigest: input.transferDigest, activeFingerprint: input.removed === true ? "fp-1" : null }
            : { fingerprint: input.fingerprint, transferDigest: input.transferDigest, revision: 1 }
        },
      })
    }
    const open = () => createRemoteStationCoordinator({ clock: testClock({ startsAt: 0 }), log: { info: () => {} }, randomId: testIds(0), runtime, carries: carryOwnerWithoutTrees(),
      stateDirectory, merger: createSnapshotMerger({ local: empty }),
      openOwnershipLedger: async options => {
        const durable = await openRemoteOwnershipLedger(options)
        return {
          entries: durable.entries,
          retained: new Map(),
          retain: async () => {},
          replace: async entries => {
            if (removalPersistenceFails && entries.length === 0) throw persistenceFailure
            await durable.replace(entries)
          },
        }
      },
      collectFiles: async () => [...transferredFiles],
      gateway: {
        resolve: async host => {
          const id = host === "next" ? "brian@next.internal" : suspendedOwnership.machineId
          return {
            id, label: host,
            deployDaemon: async () => {
              if (id === suspendedOwnership.machineId && !reachable) throw new MachineUnavailable({ machineId: id })
              return clients.get(id)!
            },
            wrapAttach: command => command,
          }
        },
        stop: async () => {},
      },
    })
    const apply = (coordinator: ReturnType<typeof open>) => operation === "delete"
      ? coordinator.reconcileSources([])
      : operation === "local-identity-change"
      ? coordinator.reconcileSources(["workers-home"], [{ sourceName: "workers-home", stationId: "reviewers" }])
      : coordinator.syncStation({
        directoryName: "next-home", directory: "/stations/next-home", stationId: "workers",
        title: "Next workers", host: "next", terminalId: "fake", carries: [], fingerprint: "fp-2",
      })
    let coordinator = open()
    try {
      await coordinator.ready()
      await apply(coordinator)
      expect((await openRemoteOwnershipLedger({ randomId: testIds(0), stateDirectory })).entries).toEqual([suspendedOwnership])
      expect(calls).toEqual([])
      await coordinator.stop()

      reachable = true
      retirementFails = true
      coordinator = open()
      await coordinator.ready()
      await expect(apply(coordinator)).rejects.toBe(failure)
      expect((await openRemoteOwnershipLedger({ randomId: testIds(0), stateDirectory })).entries).toEqual([suspendedOwnership])
      expect(calls.some(call => call.machine === "brian@next.internal")).toBe(false)

      retirementFails = false
      removalPersistenceFails = true
      calls.length = 0
      await expect(apply(coordinator)).rejects.toBe(persistenceFailure)
      expect((await openRemoteOwnershipLedger({ randomId: testIds(0), stateDirectory })).entries).toEqual([suspendedOwnership])
      expect(calls).toHaveLength(2)
      removalPersistenceFails = false
      await apply(coordinator)
      expect(calls.slice(0, 2)).toEqual([
        { machine: suspendedOwnership.machineId, name: "host.sync", removed: true },
        { machine: suspendedOwnership.machineId, name: "host.activate", removed: false },
      ])
      const finalEntries = (await openRemoteOwnershipLedger({ randomId: testIds(0), stateDirectory })).entries
      if (operation !== "relocate") expect(finalEntries).toEqual([])
      else {
        expect(finalEntries).toHaveLength(1)
        expect(finalEntries[0]).toMatchObject({ machineId: "brian@next.internal", sourceName: "next-home" })
        expect(finalEntries[0]?.suspended).toBeUndefined()
        expect(calls.slice(2).map(call => call.machine)).toEqual(["brian@next.internal", "brian@next.internal"])
      }
    } finally {
      await coordinator.stop()
      await rm(stateDirectory, { recursive: true, force: true })
    }
  })
}

test("coordinator startup owns ledger opening before it reenters root shutdown", async () => {
  const entered = Promise.withResolvers<void>()
  const released = Promise.withResolvers<void>()
  let stopping!: Promise<void>
  let gatewayStops = 0
  let settled = false
  const coordinator = createRemoteStationCoordinator({ clock: testClock({ startsAt: 0 }), log: { info: () => {} }, randomId: testIds(0), runtime, carries: carryOwnerWithoutTrees(),
    stateDirectory: "/unused-startup-ledger", merger: createSnapshotMerger({ local: empty }),
    gateway: {
      resolve: async () => { throw new Error("must not resolve after retirement") },
      stop: async () => { gatewayStops++ },
    },
    openOwnershipLedger: async () => {
      stopping = runtime.dispose().then(() => { settled = true })
      entered.resolve()
      await released.promise
      return { entries: [], retained: new Map(), retain: async () => {}, replace: async () => {} }
    },
  })
  await entered.promise
  expect(gatewayStops).toBe(1)
  expect(settled).toBe(false)
  released.resolve()
  await stopping
  await coordinator.ready()
  expect(coordinator.ownershipClaims()).toEqual([])
  await coordinator.stop()
  expect(gatewayStops).toBe(1)
})

test("immediate root shutdown settles an admitted sync before readiness resumes", async () => {
  let collections = 0
  let gatewayStops = 0
  const coordinator = createRemoteStationCoordinator({ clock: testClock({ startsAt: 0 }), log: { info: () => {} }, randomId: testIds(0), runtime, carries: carryOwnerWithoutTrees(),
    merger: createSnapshotMerger({ local: empty }),
    gateway: {
      resolve: async () => { throw new Error("must not resolve after retirement") },
      stop: async () => { gatewayStops++ },
    },
    collectFiles: async () => { collections++; return [...transferredFiles] },
  })
  const admitted = coordinator.syncStation({
    directoryName: "workers", directory: "/stations/workers", stationId: "workers",
    title: "Workers", host: "dev-brian", terminalId: "fake", carries: [], fingerprint: "fp-1",
  })
  await runtime.dispose()
  await expect(admitted).resolves.toBeUndefined()
  expect(collections).toBe(0)
  expect(gatewayStops).toBe(1)
  expect(coordinator.ownershipClaims()).toEqual([])
})

describe("carried trees", () => {
  const sha = (text: string) => createHash("sha256").update(text).digest("hex")
  type Tree = Readonly<Record<string, string>>
  const carryOf = (tree: Tree, run: readonly string[] = []) => {
    const files = Object.entries(tree).map(([path, text]) => ({ path, sha256: sha(text), executable: false, link: null }))
    return { slot: "setup", from: "/owner/setup", requestsTo: "workers", digest: carriedTreeDigest(files, run, sha256Hex), files, run }
  }
  type HostReply = { readonly conflicts?: readonly { path: string; carried: string | null; onMachine: string | null }[]; readonly runFailed?: string | null }

  const openCarryWorld = (reply: () => HostReply = () => ({})) => {
    const calls: Array<{ method: string; carry?: Record<string, unknown> }> = []
    const held = new Set<string>()
    const tree = new Map<string, string>()
    type Opened = { readonly id: string; readonly to: string; readonly kind: string; readonly input: unknown; readonly from: unknown; pending: boolean; refused?: string }
    const requests: Opened[] = []
    const refusals: string[] = []
    const forgetRefusals: string[] = []
    let activeFingerprint: string | null = null
    const client: DaemonChannelClient = {
      openConversationStream: async () => { throw new Error("no conversation stream in this fixture") },
      rpc: async (method, raw) => {
        const input = raw as Record<string, unknown>
        const carry = input.carry as Record<string, unknown> | undefined
        calls.push({ method, ...(carry === undefined ? {} : { carry }) })
        if (carry !== undefined) {
          if (method === "host.sync") {
            if (carry.files === undefined && !held.has(carry.digest as string)) throw new TransferNotHeld()
            held.add(carry.digest as string)
            return { slot: carry.slot, digest: carry.digest }
          }
          const answer = reply()
          return { slot: carry.slot, digest: carry.digest, written: [], deleted: [], skipped: [], conflicts: answer.conflicts ?? [], runFailed: answer.runFailed ?? null }
        }
        if (method === "host.sync") return { fingerprint: input.fingerprint, transferDigest: input.transferDigest, activeFingerprint }
        activeFingerprint = input.fingerprint as string
        return { fingerprint: input.fingerprint, transferDigest: input.transferDigest, revision: 1 }
      },
      view: async () => "",
      ping: async () => true,
      readSnapshots: async (handlers) => {
        handlers.onOpen({ daemonInstanceId: "daemon", streamId: "stream" })
        void handlers.onSnapshot({
          revision: 1,
          homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] }, tendy: { kind: "none" as const } }, gardens: [],
          stations: [{ id: "pantry", title: "Pantry", updatedRevision: 1, draw: { lastGood: true }, childRoles: [], view: null, sessions: [], frame: null }],
        })
        await new Promise<void>(resolve => handlers.signal?.addEventListener("abort", () => resolve(), { once: true }))
      },
    }
    const merger = createSnapshotMerger({ local: empty })
    const coordinator = createRemoteStationCoordinator({ clock: testClock({ startsAt: 0 }), log: { info: () => {} }, randomId: testIds(0), runtime,
      carries: {
        readFile: async path => {
          const text = tree.get(path)
          if (text === undefined) throw new Error(`no ${path}`)
          return Buffer.from(text)
        },
        requests: {
          open: async (input, from) => {
            const refusal = refusals.shift()
            if (refusal !== undefined) throw new Error(refusal)
            requests.push({ ...input, from, pending: true })
          },
          list: async (_input, from) => ({
            requests: requests.filter(request => JSON.stringify(request.from) === JSON.stringify(from)).map(({ id, to, kind, input, from: sender, pending, refused }) => ({
              id, to, kind, input, from: sender as StationRequest["from"], openedAt: "2026-10-09T00:00:00.000Z",
              outcome: pending ? { state: "pending" as const }
                : refused !== undefined ? { state: "refused" as const, refusal: refused, at: "2026-10-09T00:00:01.000Z" }
                : { state: "settled" as const, result: null, at: "2026-10-09T00:00:01.000Z", by: { kind: "user" as const } },
            })),
          }),
          forget: async ({ id }) => {
            const refusal = forgetRefusals.shift()
            if (refusal !== undefined) throw new Error(refusal)
            const index = requests.findIndex(request => request.id === id)
            if (index === -1 || requests[index]!.pending) throw new Error(`cannot forget ${id}`)
            requests.splice(index, 1)
          },
        },
      },
      gateway: { resolve: async () => ({ id: "brian@dev.internal", label: "dev-brian", deployDaemon: async () => client, wrapAttach: command => command }), stop: async () => {} },
      merger,
      collectFiles: async () => [{ path: "tend.station.ts", contents: Buffer.from("fixture").toString("base64") }],
    })
    const station = { directoryName: "pantry", directory: "/stations/pantry", stationId: "pantry", title: "Pantry", host: "dev-brian", terminalId: "fake", fingerprint: "a".repeat(64) }
    const sync = async (contents: Tree, run: readonly string[] = []) => {
      tree.clear()
      for (const [path, text] of Object.entries(contents)) tree.set(`/owner/setup/${path}`, text)
      await coordinator.syncStation({ ...station, carries: [carryOf(contents, run)] })
    }
    const carryCalls = () => calls.filter(call => call.carry !== undefined).map(call => ({ method: call.method, uploaded: Array.isArray(call.carry?.files) }))
    const frame = () => merger.current().stations.find(entry => entry.id === "pantry")?.frame ?? null
    return { coordinator, calls, carryCalls, requests, refusals, forgetRefusals, sync, frame }
  }

  test("a carry the host lacks is uploaded once and applied, and a new digest the host already holds is applied without sending files", async () => {
    const world = openCarryWorld()
    await world.sync({ "pi/AGENTS.md": "one" })
    expect(world.carryCalls()).toEqual([
      { method: "host.sync", uploaded: false },
      { method: "host.sync", uploaded: true },
      { method: "host.activate", uploaded: false },
    ])
    expect(world.calls.find(call => call.carry?.files !== undefined)?.carry).toMatchObject({
      slot: "setup", run: [], files: [{ path: "pi/AGENTS.md", contents: Buffer.from("one").toString("base64"), executable: false }],
    })
    world.calls.length = 0
    await world.sync({ "pi/AGENTS.md": "one" })
    expect(world.carryCalls()).toEqual([])
    await world.sync({ "pi/AGENTS.md": "two" })
    world.calls.length = 0
    await world.sync({ "pi/AGENTS.md": "one" })
    expect(world.carryCalls()).toEqual([
      { method: "host.sync", uploaded: false },
      { method: "host.activate", uploaded: false },
    ])
    await world.coordinator.stop()
  })

  test("an unchanged station and carry send nothing on later passes, and a changed carry sends only the carry", async () => {
    const world = openCarryWorld()
    await world.sync({ "pi/AGENTS.md": "one" })
    await world.sync({ "pi/AGENTS.md": "one" })
    world.calls.length = 0
    for (let pass = 0; pass < 4; pass += 1) await world.sync({ "pi/AGENTS.md": "one" })
    expect(world.calls).toEqual([])
    await world.sync({ "pi/AGENTS.md": "two" })
    await world.sync({ "pi/AGENTS.md": "two" })
    expect(world.calls.map(call => ({ method: call.method, carried: call.carry !== undefined }))).toEqual([
      { method: "host.sync", carried: true },
      { method: "host.sync", carried: true },
      { method: "host.activate", carried: true },
    ])
    await world.coordinator.stop()
  })

  test("files the machine changed wear carry-conflict and open exactly one request to the named station with the paths and both digests", async () => {
    const conflicts = [
      { path: "pi/lessons.md", carried: sha("two"), onMachine: sha("mine") },
      { path: "skills/foo.md", carried: null, onMachine: sha("kept") },
    ]
    const world = openCarryWorld(() => ({ conflicts }))
    await world.sync({ "pi/lessons.md": "two" })
    expect(world.frame()).toEqual({ kind: "carry-conflict", detail: "2 files changed on dev-brian: pi/lessons.md, skills/foo.md" })
    expect(world.requests).toEqual([{
      to: "workers", kind: "carry-conflict", id: expect.stringMatching(/^carry-conflict\.setup\.[0-9a-f]{32}$/), input: { slot: "setup", files: conflicts },
      from: { kind: "station", stationId: "pantry" }, pending: true,
    }])
    await world.sync({ "pi/lessons.md": "two" })
    expect(world.requests).toHaveLength(1)
    expect(world.frame()).toEqual({ kind: "carry-conflict", detail: "2 files changed on dev-brian: pi/lessons.md, skills/foo.md" })
    await world.coordinator.stop()
  })

  test("a slot asks one request at a time: a new conflict set waits while the earlier request is pending, and replaces it once that one is answered", async () => {
    let conflicts = [{ path: "pi/lessons.md", carried: sha("two"), onMachine: sha("mine") }]
    const world = openCarryWorld(() => ({ conflicts }))
    await world.sync({ "pi/lessons.md": "two" })
    expect(world.requests.map(request => request.input)).toEqual([{ slot: "setup", files: conflicts }])
    const first = world.requests[0]!.id

    conflicts = [
      { path: "pi/lessons.md", carried: sha("three"), onMachine: sha("mine") },
      { path: "skills/foo.md", carried: sha("foo"), onMachine: sha("kept") },
    ]
    await world.sync({ "pi/lessons.md": "three", "skills/foo.md": "foo" })
    expect(world.requests.map(request => request.id)).toEqual([first])
    expect(world.frame()).toEqual({ kind: "carry-conflict", detail: "2 files changed on dev-brian: pi/lessons.md, skills/foo.md" })

    world.requests[0]!.pending = false
    await world.sync({ "pi/lessons.md": "three", "skills/foo.md": "foo" })
    expect(world.requests).toEqual([expect.objectContaining({ input: { slot: "setup", files: conflicts }, pending: true })])
    expect(world.requests[0]!.id).not.toBe(first)

    await world.sync({ "pi/lessons.md": "three", "skills/foo.md": "foo" })
    expect(world.requests).toHaveLength(1)
    await world.coordinator.stop()
  })

  test("a conflict request the receiver refused to open is asked again on the next pass, and the frame drops the refusal once it opens", async () => {
    const conflicts = [{ path: "pi/lessons.md", carried: sha("two"), onMachine: sha("mine") }]
    const world = openCarryWorld(() => ({ conflicts }))
    world.refusals.push("Station workers is not loaded.")
    await world.sync({ "pi/lessons.md": "two" })
    expect(world.requests).toEqual([])
    expect(world.frame()).toEqual({ kind: "carry-conflict",
      detail: "1 file changed on dev-brian: pi/lessons.md (the request to workers was refused: Station workers is not loaded.)" })

    world.calls.length = 0
    await world.sync({ "pi/lessons.md": "two" })
    expect(world.carryCalls()).toEqual([])
    expect(world.requests).toEqual([expect.objectContaining({ input: { slot: "setup", files: conflicts }, pending: true })])
    expect(world.frame()).toEqual({ kind: "carry-conflict", detail: "1 file changed on dev-brian: pi/lessons.md" })
    await world.coordinator.stop()
  })

  test("a conflict request the receiver refused is not asked again, and the frame names the refusal", async () => {
    const conflicts = [{ path: "pi/lessons.md", carried: sha("two"), onMachine: sha("mine") }]
    const world = openCarryWorld(() => ({ conflicts }))
    await world.sync({ "pi/lessons.md": "two" })
    world.requests[0]!.pending = false
    world.requests[0]!.refused = "The receiver is gone."
    await world.sync({ "pi/lessons.md": "two" })
    expect(world.requests).toHaveLength(1)
    expect(world.frame()).toEqual({ kind: "carry-conflict", detail: "1 file changed on dev-brian: pi/lessons.md (workers refused the request: The receiver is gone.)" })
    await world.coordinator.stop()
  })

  test("an earlier answered request that cannot be forgotten says so, rather than calling the receiver's answer a refusal", async () => {
    let conflicts = [{ path: "pi/lessons.md", carried: sha("two"), onMachine: sha("mine") }]
    const world = openCarryWorld(() => ({ conflicts }))
    await world.sync({ "pi/lessons.md": "two" })
    world.requests[0]!.pending = false
    conflicts = [{ path: "pi/lessons.md", carried: sha("three"), onMachine: sha("mine") }]
    world.forgetRefusals.push("The request store is busy.")
    await world.sync({ "pi/lessons.md": "three" })
    expect(world.frame()).toEqual({ kind: "carry-conflict",
      detail: "1 file changed on dev-brian: pi/lessons.md (the earlier request to workers could not be forgotten: The request store is busy.)" })
    await world.coordinator.stop()
  })

  test("a conflict set larger than a request holds asks for the files that fit, and the frame still counts them all", async () => {
    const conflicts = Array.from({ length: 200 }, (_, index) => ({ path: `skills/skill-${String(index).padStart(3, "0")}/SKILL.md`, carried: sha(`carried ${index}`), onMachine: sha(`mine ${index}`) }))
    const world = openCarryWorld(() => ({ conflicts }))
    await world.sync({ "pi/lessons.md": "two" })
    const asked = world.requests[0]!.input as { slot: string; files: typeof conflicts }
    expect(Buffer.byteLength(JSON.stringify(asked))).toBeLessThanOrEqual(16 * 1024)
    expect(asked.files.length).toBeGreaterThan(0)
    expect(asked.files).toEqual(conflicts.slice(0, asked.files.length))
    expect(world.frame()?.detail).toStartWith("200 files changed on dev-brian: ")
    await world.coordinator.stop()
  })

  test("two syncs of one station at once carry its tree and ask its conflict set once", async () => {
    let conflicts: { path: string; carried: string; onMachine: string }[] = []
    const world = openCarryWorld(() => ({ conflicts }))
    await world.sync({ "pi/lessons.md": "one" })
    await world.sync({ "pi/lessons.md": "one" })
    conflicts = [{ path: "pi/lessons.md", carried: sha("two"), onMachine: sha("mine") }]
    world.calls.length = 0
    await Promise.all([world.sync({ "pi/lessons.md": "two" }), world.sync({ "pi/lessons.md": "two" })])
    expect(world.carryCalls().filter(call => call.method === "host.activate")).toHaveLength(1)
    expect(world.requests).toHaveLength(1)
    await world.coordinator.stop()
  })

  test("a run: line that fails wears carry-run-failed naming the line, and a clean apply takes it off", async () => {
    let runFailed: string | null = "bun install --frozen-lockfile"
    const world = openCarryWorld(() => ({ runFailed }))
    await world.sync({ "a.md": "a" }, ["bun install --frozen-lockfile"])
    expect(world.frame()).toEqual({ kind: "carry-run-failed", detail: "bun install --frozen-lockfile" })
    runFailed = null
    await world.sync({ "a.md": "b" }, ["bun install --frozen-lockfile"])
    expect(world.frame()).toBeNull()
    await world.coordinator.stop()
  })
})

test("a declared carry crosses to a real host, lands in its slot, and an edit made on the machine is kept, worn on the frame and asked of the named station", async () => {
  const root = await mkdtemp(join(tmpdir(), "tend-carry-pair-"))
  try {
    const setup = join(root, "setup")
    await mkdir(join(setup, "pi"), { recursive: true })
    await writeFile(join(setup, ".tend-carry"), "pi/\nrun: ln -sfn \"$TEND_CARRY_SLOT/pi\" ~/.pi\n")
    await writeFile(join(setup, "pi", "lessons.md"), "one")
    await writeFile(join(setup, "pi", "AGENTS.md"), "agents")
    const stateDirectory = join(root, "machine-state")
    const stationsRoot = join(stateDirectory, "hosted-stations")
    await mkdir(stationsRoot, { mode: 0o700, recursive: true })
    const machineId = "brian@dev.internal"
    const machine = await bootTestHosting({ runtime, stationsRoot, stateDirectory, machineId })
    const ran: Array<{ command: string; environment: Readonly<Record<string, string>> }> = []
    const hosted = startRemoteHostingController({ randomId: testIds(500), runtime, stateDirectory, stationsRoot, machineId, hosting: machine.host, writer: machine.writer,
      carry: { filesystem: nodeCarryFilesystem, timers: testClock({ startsAt: 0 }), clock: testClock({ startsAt: 0 }), log: () => {}, runDeadlineMs: 60_000,
        run: async ({ command, environment }) => { ran.push({ command, environment }); return { exitCode: 0, stderr: "" } } } })
    const client: DaemonChannelClient = {
      openConversationStream: async () => { throw new Error("no conversation stream in this fixture") },
      rpc: async (method, raw) => {
        const input = raw as never
        if (method === "host.sync") return "carry" in (raw as object) ? hosted.syncCarry(input) : hosted.sync(input)
        if (method === "host.activate") return "carry" in (raw as object) ? hosted.activateCarry(input) : hosted.activate(input)
        throw new Error(`unexpected ${method}`)
      },
      view: async () => "",
      ping: async () => true,
      readSnapshots: async (handlers) => {
        handlers.onOpen({ daemonInstanceId: "daemon", streamId: "stream" })
        void handlers.onSnapshot({ revision: 1, homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] }, tendy: { kind: "none" as const } }, gardens: [], stations: [{ id: "workers", title: "Pantry", updatedRevision: 1, draw: { lastGood: true }, childRoles: [], view: null, sessions: [], frame: null }] })
        await new Promise<void>(resolve => handlers.signal?.addEventListener("abort", () => resolve(), { once: true }))
      },
    }
    const requests: unknown[] = []
    const merger = createSnapshotMerger({ local: empty })
    const coordinator = createRemoteStationCoordinator({ clock: testClock({ startsAt: 0 }), log: { info: () => {} }, randomId: testIds(0), runtime,
      carries: { readFile: path => readFile(path), requests: {
        open: async (input, from) => { requests.push({ ...input, from }) },
        list: async () => ({ requests: [] }),
        forget: async ({ id }) => { throw new Error(`nothing to forget: ${id}`) },
      } },
      gateway: { resolve: async () => ({ id: machineId, label: "dev-brian", deployDaemon: async () => client, wrapAttach: command => command }), stop: async () => {} },
      merger,
      collectFiles: async () => [{ path: "tend.station.ts", contents: Buffer.from(`
import { defineStation, ssh, type Terminal } from "tend"
const terminal: Terminal = {
  id: "fake",
  spawn: () => ({ result: Promise.resolve("remote-1"), retire: async () => {} }),
  alive: async () => true,
  kill: async () => {},
  attach: () => ({ argv: ["fake", "attach"] }),
}
export default defineStation({ starterBoard: "blank", childRoles: [], id: "workers", title: "Pantry", machine: ssh({ host: "dev-brian", terminal }) })
`).toString("base64") }],
    })
    const sync = async () => {
      const tree = await fingerprintCarriedTree({ from: setup, previous: null, files: nodeCarriedFiles, hash: sha256Hex })
      await coordinator.syncStation({ directoryName: "pantry", directory: "/stations/pantry", stationId: "workers", title: "Pantry", host: "dev-brian", terminalId: "fake",
        fingerprint: "a".repeat(64), carries: [{ ...tree, slot: "setup", from: setup, requestsTo: "workers" }] })
    }
    const slot = join(stateDirectory, "carried", "workers", "setup")
    const frame = () => merger.current().stations.find(entry => entry.id === "workers")?.frame ?? null

    await sync()
    expect(await readFile(join(slot, "pi", "lessons.md"), "utf8")).toBe("one")
    expect(await readFile(join(slot, "pi", "AGENTS.md"), "utf8")).toBe("agents")
    expect(ran).toEqual([{ command: "ln -sfn \"$TEND_CARRY_SLOT/pi\" ~/.pi", environment: { TEND_CARRY_SLOT: slot } }])
    expect(frame()).toBeNull()

    await writeFile(join(slot, "pi", "lessons.md"), "learned on the machine")
    await writeFile(join(setup, "pi", "lessons.md"), "two")
    await writeFile(join(setup, "pi", "AGENTS.md"), "agents v2")
    await sync()
    expect(await readFile(join(slot, "pi", "lessons.md"), "utf8")).toBe("learned on the machine")
    expect(await readFile(join(slot, "pi", "AGENTS.md"), "utf8")).toBe("agents v2")
    expect(frame()).toEqual({ kind: "carry-conflict", detail: "1 file changed on dev-brian: pi/lessons.md" })
    const digest = (text: string) => createHash("sha256").update(text).digest("hex")
    expect(requests).toEqual([{ to: "workers", kind: "carry-conflict", id: expect.any(String), from: { kind: "station", stationId: "workers" },
      input: { slot: "setup", files: [{ path: "pi/lessons.md", carried: digest("two"), onMachine: digest("learned on the machine") }] } }])
    await coordinator.stop()
    await hosted.stop()
    await machine.host.stop()
    await machine.writer.close()
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test("a forward's liveness is judged by a ping over the forward itself, never a new remote command, and a failure report retires that generation", async () => {
  const commands: Array<readonly string[]> = []
  const invalidated: number[] = []
  const reports: Array<{ message: string; detail: unknown }> = []
  const connection = {
    id: "brian@dev.internal",
    runRemote: async (argv: readonly string[]) => {
      commands.push(argv)
      return { exitCode: 0, stdout: "", stderr: "" }
    },
  }
  const transport = forwardTransportOver(
    connection,
    {
      snapshot: () => 4,
      restoreForward: async () => false,
      failure: () => undefined,
      invalidate: async (generation) => {
        invalidated.push(generation)
        if (generation === 5) throw new Error("the master's exit could not be observed")
        if (generation === 6) throw new MachineUnavailable({ machineId: "brian@dev.internal" })
      },
    },
    (message, detail) => { reports.push({ message, detail }) },
  )
  const clock = testClock({ startsAt: 0 })
  const paths: string[] = []
  const client = createDaemonChannelClient({
    socketPath: "/tmp/forward.sock", machineId: connection.id, requestTimeoutMs: 20, timers: clock.timers, now: clock.now, report: () => {},
    transportFailure: transport,
    fetch: async (url, init) => {
      const path = new URL(String(url)).pathname
      paths.push(path)
      if (path === "/v1/health") return Response.json({ status: "ready" })
      return new Promise<Response>((_resolve, reject) => {
        init.signal?.addEventListener("abort", () => reject(init.signal?.reason), { once: true })
      })
    },
  })
  const pending = ["sessions.archived", "boards.present", "sessions.agentInfo"].map(name => client.rpc(name, {}).catch(error => error))
  await clock.advance(80)
  await Promise.all(pending)
  expect(paths.filter(path => path === "/v1/health")).toHaveLength(1)
  expect(commands).toEqual([])
  expect(invalidated).toEqual([])

  expect(transport.snapshot()).toBe(4)
  transport.report(4)
  transport.report(5)
  transport.report(6)
  await Bun.sleep(0)
  expect(invalidated).toEqual([4, 5, 6])
  expect(reports.map(({ message }) => message)).toEqual([
    '[tend] the transport of "brian@dev.internal" could not be invalidated after a failure:',
  ])
})

describe("a hosted station sync that cannot finish this pass", () => {
  const machineId = "brian@dev.internal"
  const retryWorld = (options: {
    readonly collectSnapshot?: (directory: string) => ReturnType<typeof collectTestTransferSnapshot>
    readonly answer?: (name: string, input: Record<string, unknown>) => unknown
  } = {}) => {
    const calls: string[] = []
    const failures: Array<"host.sync" | "host.activate"> = []
    const held = new Set<string>()
    let dropStream: (() => void) | undefined
    let opens = 0
    const client: DaemonChannelClient = {
      openConversationStream: async () => { throw new Error("no conversation stream in this fixture") },
      rpc: async (name, input) => {
        calls.push(name)
        if (name === "host.sync" && input.files === undefined && !held.has(String(input.transferDigest))) throw new TransferNotHeld()
        if (failures[0] === name) {
          failures.shift()
          throw new MachineUnavailable({ machineId, reason: "deadline" })
        }
        if (name === "host.sync") held.add(String(input.transferDigest))
        const answered = options.answer?.(name, input)
        if (answered !== undefined) return answered
        return name === "host.sync"
          ? { fingerprint: input.fingerprint, transferDigest: input.transferDigest, activeFingerprint: null }
          : { fingerprint: input.fingerprint, transferDigest: input.transferDigest, revision: 1 }
      },
      view: async () => "",
      ping: async () => true,
      readSnapshots: async ({ signal, onOpen, onSnapshot, onClosed }) => {
        opens += 1
        onOpen({ daemonInstanceId: `daemon-${opens}`, streamId: `stream-${opens}` })
        await onSnapshot({ revision: opens, homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] }, tendy: { kind: "none" as const } }, gardens: [], stations: [] })
        const dropped = await new Promise<boolean>((resolve) => {
          dropStream = () => resolve(true)
          signal?.addEventListener("abort", () => resolve(false), { once: true })
        })
        if (dropped) onClosed()
      },
    }
    const merger = createSnapshotMerger({ local: empty })
    const coordinator = createRemoteStationCoordinator({ clock: testClock({ startsAt: 0 }), log: { info: () => {} }, randomId: testIds(0), runtime, carries: carryOwnerWithoutTrees(),
      gateway: {
        resolve: async () => ({ id: machineId, label: "dev-brian", deployDaemon: async () => client, wrapAttach: (command) => command }),
        stop: async () => {},
      },
      merger,
      sleep: async () => {},
      ...(options.collectSnapshot === undefined
        ? { collectFiles: async () => [...transferredFiles] }
        : { collectSnapshot: options.collectSnapshot }),
    })
    const resyncs: number[] = []
    coordinator.onResyncWanted(() => { resyncs.push(opens) })
    const frame = () => merger.current().stations.find(station => station.id === "workers")?.frame ?? null
    const reconnect = async (): Promise<void> => {
      const next = opens + 1
      dropStream?.()
      for (let turn = 0; opens < next && turn < 200; turn += 1) await Bun.sleep(0)
      for (let turn = 0; turn < 20; turn += 1) await Bun.sleep(0)
    }
    return { calls, failures, coordinator, resyncs, frame, reconnect }
  }
  const input = { directoryName: "workers-home", directory: "/stations/workers-home", stationId: "workers",
    title: "Workers", host: "dev-brian", terminalId: "fake", carries: [], fingerprint: "fp-1" }

  test("a source that moves on between the sync's start and its collection gives the sync up quietly, and the sync for the new fingerprint activates", async () => {
    const root = await mkdtemp(join(tmpdir(), "tend-remote-moved-"))
    const directory = join(root, "workers-home")
    await mkdir(directory)
    await writeFile(join(directory, "tend.station.ts"), `export default "before the pull"\n`)
    const before = await collectTestTransferSnapshot(directory, runtime)
    await writeFile(join(directory, "tend.station.ts"), `export default "after the pull"\n`)
    const world = retryWorld({ collectSnapshot: (from) => collectTestTransferSnapshot(from, runtime) })
    try {
      let retired = false
      await world.coordinator.syncStation({ ...input, directory, fingerprint: before.fingerprint.whole }, async () => { retired = true })
      expect(retired).toBe(false)
      expect(world.calls).toEqual([])
      expect(world.resyncs).toHaveLength(1)
      expect(world.frame()).toBeNull()

      const after = await collectTestTransferSnapshot(directory, runtime)
      await world.coordinator.syncStation({ ...input, directory, fingerprint: after.fingerprint.whole })
      expect(world.calls).toEqual(["host.sync", "host.sync", "host.activate"])
      expect(world.resyncs).toHaveLength(1)
      expect(world.coordinator.ownershipClaims().map(({ stationId }) => stationId)).toEqual(["workers"])
    } finally {
      await world.coordinator.stop()
      await rm(root, { recursive: true, force: true })
    }
  })

  test("a source whose collected bytes keep disagreeing with its fingerprint is a failure, not an endless resync", async () => {
    const root = await mkdtemp(join(tmpdir(), "tend-remote-disagree-"))
    const directory = join(root, "workers-home")
    await mkdir(directory)
    await writeFile(join(directory, "tend.station.ts"), `export default "authored"\n`)
    const world = retryWorld({ collectSnapshot: (from) => collectTestTransferSnapshot(from, runtime) })
    try {
      await world.coordinator.syncStation({ ...input, directory, fingerprint: "a-stale-fingerprint" })
      expect(world.resyncs).toHaveLength(1)
      const failure = await world.coordinator.syncStation({ ...input, directory, fingerprint: "a-stale-fingerprint" }).then(() => undefined, (error: unknown) => error)
      expect(failure).toBeInstanceOf(StationSourceFailure)
      expect((failure as Error).message).not.toContain("refused")
      expect(world.resyncs).toHaveLength(1)
    } finally {
      await world.coordinator.stop()
      await rm(root, { recursive: true, force: true })
    }
  })

  test("an upload that times out on the channel keeps the station's code, says it will retry, and retries when the machine answers again", async () => {
    const world = retryWorld()
    try {
      world.failures.push("host.sync")
      await world.coordinator.syncStation(input)
      world.coordinator.setReloadFailure("workers", null)
      expect(world.calls).toEqual(["host.sync", "host.sync"])
      expect(world.frame()).toEqual({ kind: "reload-failing", detail: "The last sync did not reach dev-brian; this station keeps its current code and will retry when dev-brian answers." })
      expect(world.resyncs).toEqual([])

      await world.reconnect()
      expect(world.resyncs).toEqual([2])
      await world.coordinator.syncStation(input)
      world.coordinator.setReloadFailure("workers", null)
      expect(world.calls.at(-1)).toBe("host.activate")
      expect(world.frame()).toBeNull()

      await world.reconnect()
      expect(world.resyncs).toEqual([2])
    } finally {
      await world.coordinator.stop()
    }
  })

  test("an activation that times out on the channel says the sync will retry, and is retried when the machine answers again", async () => {
    const world = retryWorld()
    try {
      world.failures.push("host.activate")
      await world.coordinator.syncStation(input)
      expect(world.frame()).toEqual({ kind: "reload-failing", detail: expect.stringContaining("will retry when dev-brian answers") })
      await world.reconnect()
      expect(world.resyncs).toEqual([2])
      expect(world.frame()).toEqual({ kind: "reload-failing", detail: expect.stringContaining("will retry when dev-brian answers") })
      await world.coordinator.syncStation(input)
      expect(world.calls.filter(name => name === "host.activate")).toHaveLength(2)
      expect(world.frame()).toBeNull()
    } finally {
      await world.coordinator.stop()
    }
  })

  test("a receiving daemon that answers with another transfer digest is a refusal naming the digest", async () => {
    const world = retryWorld({ answer: (name, sent) => name === "host.sync" && sent.files !== undefined
      ? { fingerprint: sent.fingerprint, transferDigest: "f".repeat(64), activeFingerprint: null }
      : undefined })
    try {
      const refusal = await world.coordinator.syncStation(input).then(() => undefined, (error: unknown) => error)
      expect((refusal as Error).message).toContain("The hosted station transfer was refused")
      expect((refusal as Error).message).toContain(`transfer digest "${"f".repeat(64)}"`)
      expect(world.resyncs).toEqual([])
    } finally {
      await world.coordinator.stop()
    }
  })

  test("a receiving daemon that activates another fingerprint is an activation refusal naming it", async () => {
    const world = retryWorld({ answer: (name, sent) => name === "host.activate"
      ? { fingerprint: "fp-other", transferDigest: sent.transferDigest, revision: 1 }
      : undefined })
    try {
      await world.coordinator.syncStation(input)
      world.coordinator.setReloadFailure("workers", null)
      expect(world.frame()).toEqual({ kind: "reload-failing", detail: expect.stringContaining('activation was refused: the host answered fingerprint "fp-other"') })
    } finally {
      await world.coordinator.stop()
    }
  })
})
