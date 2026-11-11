import { afterEach, expect, test } from "bun:test"
import { mkdir, realpath, rm } from "node:fs/promises"
import { join } from "node:path"
import { createDaemonRuntime } from "../runtime/daemon-runtime"
import { createPublicationRequest } from "./remote-source-publication-protocol"
import { collectCarriedSource, createStationSourceManifest } from "../stations/station-source-snapshot"
import { openStationSourceFilesystem } from "../stations/station-source-filesystem"
import { digestEncodedStationTransferFiles } from "../stations/station-transfer"
import { openSourcePublicationAuthority, createSourcePublicationRelay, openSourcePublicationOrigin } from "./remote-source-publication-relay"
import type { DaemonChannelClient } from "../transport/daemon-channel-client"
import { writeFile } from "node:fs/promises"
import { StationLoadPendingError, StationLoadRefusedError } from "../stations/station-load"
import { messageOf } from "../../../../packages/protocol/src/errors"
import { MachineUnavailable } from "./machine-failures"
import { temporaryDirectories } from "../test-support/temporary-directories"

const temporary = temporaryDirectories()

const roots: string[] = [], runtimes: ReturnType<typeof createDaemonRuntime>[] = [], refusals: string[] = []
const report = (message: string, error: unknown) => { refusals.push(`${message} ${messageOf(error)}`) }
afterEach(async () => {
  refusals.splice(0)
  for (const runtime of runtimes.splice(0)) await runtime.dispose()
  for (const root of roots.splice(0)) await rm(root, { recursive: true })
})
const peer = "brian@devbox", generation = "a".repeat(64)
const sourceBytes = [{ path: "tend.station.ts", bytes: Buffer.from("export default {}") }]
const files = sourceBytes.map(file => ({ path: file.path, contents: file.bytes.toString("base64") }))
const capture = { manifest: createStationSourceManifest(sourceBytes), files, sourceDigest: digestEncodedStationTransferFiles(files) }
const input = { requestId: "offline", source: { machine: peer, directory: "/new-authoring-directory", expectedManifest: capture.manifest },
  destinationName: "not-known-at-deployment", operation: { kind: "create" as const } }
const registerPublicationOwner: NonNullable<DaemonChannelClient["registerPublicationOwner"]> = async value =>
  ({ version: 1, ownerId: value.ownerId, machineId: value.machineId })
const world = async () => {
  const root = await realpath(await temporary.create("tend-publication-authority-")); roots.push(root)
  const mac = join(root, "mac"), devbox = join(root, "devbox")
  await mkdir(mac, { mode: 0o700 }); await mkdir(devbox, { mode: 0o700 })
  const open = async (stateDirectory: string, machineId: string) => {
    const runtime = createDaemonRuntime(); runtimes.push(runtime)
    return { runtime, authority: await openSourcePublicationAuthority({ runtime, stateDirectory, machineId }) }
  }
  return { root, mac, devbox, open }
}

test("the managed relay settles durable origin custody after a lost acknowledgement without republishing", async () => {
  const setup = await world(), mac = await setup.open(setup.mac, "local"), devbox = await setup.open(setup.devbox, peer)
  const provision = await mac.authority.issue(peer, "author", generation)
  await devbox.authority.accept(provision, { machineId: peer, stationId: "author", fingerprint: generation })
  const origin = await openSourcePublicationOrigin({ runtime: devbox.runtime, stateDirectory: setup.devbox, machineId: peer, authority: devbox.authority, report })
  origin.wireAuthorityGate(run => run([]))
  origin.wirePublishedGeneration(async () => generation)
  const directory = join(setup.root, "source"); await mkdir(directory)
  await writeFile(join(directory, "tend.station.ts"), sourceBytes[0]!.bytes)
  const loadInput = { ...input, source: { ...input.source, directory } }
  const concurrent = await Promise.allSettled([origin.load("author", loadInput, { assertLive() {} }), origin.load("author", loadInput, { assertLive() {} })])
  for (const result of concurrent) {
    expect(result.status).toBe("rejected")
    if (result.status === "rejected") expect(result.reason).toBeInstanceOf(StationLoadPendingError)
  }
  let publications = 0, loseAcknowledgement = true
  const receipt = { requestId: input.requestId, stationId: "child", sourceDigest: capture.sourceDigest, destinationName: input.destinationName,
    activation: { machine: peer, fingerprint: "b".repeat(64), revision: 83 }, viewStatus: "failed" as const }
  const client: DaemonChannelClient = { registerPublicationOwner, rpc: async (name, data, options) => {
    expect(options?.publicationCredential).toBe(provision.credential)
    expect(options?.maximumResponseBytes).toBeGreaterThan(0)
    const method = name.slice("source-publications.".length) as "list" | "read" | "settle"
    const result = await origin.dispatch(method, options?.publicationCredential, data)
    if (method === "settle" && loseAcknowledgement) { loseAcknowledgement = false; throw new Error("lost settlement acknowledgement") }
    return result
  }, view: async () => "", openConversationStream: async () => { throw new Error("unused") }, ping: async () => true, readSnapshots: async () => {} }
  const relay = createSourcePublicationRelay({ idleIntervalMs: 15_000, runtime: mac.runtime, authority: mac.authority,
    machines: { machineIds: () => [peer], linkGeneration: () => 1, clientForMachine: () => client, publicationAuthorityReferenceDigest: () => generation, withPublicationAuthorityGate: (_machine, run) => run([]) },
    loads: { loadPublication: async (machine, raw, source) => {
      const request = mac.authority.verify(machine, raw)
      if (request.input.requestId === "refused") throw new StationLoadRefusedError("The expected station source changed.")
      expect(request.input).toEqual(loadInput); expect(source).toEqual(capture); publications++; return receipt
    }, publicationAuthorityReferenceDigest: () => generation, withPublicationAuthorityGate: run => run([]) },
    pollIntervalMs: 0 })
  await expect(relay.pollOnce()).rejects.toThrow("lost settlement acknowledgement")
  await relay.pollOnce()
  expect(publications).toBe(1)
  const refused = { ...loadInput, requestId: "refused" }
  await expect(origin.load("author", refused, { assertLive() {} })).rejects.toBeInstanceOf(StationLoadPendingError)
  await relay.pollOnce()
  await rm(directory, { recursive: true })
  expect(refusals).toEqual([])
  expect(await origin.load("author", loadInput, { assertLive() {} })).toEqual(receipt)
  await expect(origin.load("author", refused, { assertLive() {} })).rejects.toThrow("expected station source changed")
  expect(refusals).toEqual([`[tend] a station load from the hosted station "author" was refused: Station load refused was refused: The expected station source changed.`])
})

test("a carried replace rides the relay unchanged: the owner receives its carried operation and the carry-filtered capture, and the origin answers the carried receipt", async () => {
  const setup = await world(), mac = await setup.open(setup.mac, "local"), devbox = await setup.open(setup.devbox, peer)
  const provision = await mac.authority.issue(peer, "workers", generation)
  await devbox.authority.accept(provision, { machineId: peer, stationId: "workers", fingerprint: generation })
  const origin = await openSourcePublicationOrigin({ runtime: devbox.runtime, stateDirectory: setup.devbox, machineId: peer, authority: devbox.authority, report })
  origin.wireAuthorityGate(run => run([]))
  origin.wirePublishedGeneration(async () => generation)
  const directory = join(setup.root, "carried", "workers", "setup", "pi", "agent"); await mkdir(directory, { recursive: true })
  await writeFile(join(directory, "lessons.md"), "lessons the devbox learned")
  await writeFile(join(directory, ".lessons-index"), "lessons.md")
  await writeFile(join(directory, "tool.sh"), "#!/bin/sh", { mode: 0o755 })
  const filesystem = openStationSourceFilesystem(), root = filesystem.openRoot(directory)
  const carried = collectCarriedSource(filesystem, root, { visits: () => true, lists: () => true, names: () => true }); root.close(); filesystem.close()
  const carriedInput = { requestId: "carry-back", source: { machine: peer, directory, expectedManifest: carried.manifest }, destinationName: "workers",
    operation: { kind: "replace" as const, expectedStationId: "workers", expectedSourceDigest: "c".repeat(64), carried: { slot: "setup", path: "pi/agent" } },
    change: { subject: "Keep the lessons the devbox learned", body: "Why: the devbox learned them." } }
  await expect(origin.load("workers", carriedInput, { assertLive() {} })).rejects.toBeInstanceOf(StationLoadPendingError)
  const receipt = { requestId: "carry-back", stationId: "workers", sourceDigest: carried.sourceDigest, destinationName: "workers",
    carried: { slot: "setup", path: "pi/agent", from: "/Users/brian/dev/ai-sharing/brian-setup", files: 3, skipped: [] } }
  const received: unknown[] = []
  const client: DaemonChannelClient = { registerPublicationOwner, rpc: async (name, data, options) =>
    origin.dispatch(name.slice("source-publications.".length) as "list" | "read" | "settle", options?.publicationCredential, data),
  view: async () => "", openConversationStream: async () => { throw new Error("unused") }, ping: async () => true, readSnapshots: async () => {} }
  const relay = createSourcePublicationRelay({ idleIntervalMs: 15_000, runtime: mac.runtime, authority: mac.authority,
    machines: { machineIds: () => [peer], linkGeneration: () => 1, clientForMachine: () => client, publicationAuthorityReferenceDigest: () => generation, withPublicationAuthorityGate: (_machine, run) => run([]) },
    loads: { loadPublication: async (machine, raw, source) => {
      received.push({ input: mac.authority.verify(machine, raw).input, source })
      return receipt
    }, publicationAuthorityReferenceDigest: () => generation, withPublicationAuthorityGate: run => run([]) },
    pollIntervalMs: 0 })
  await relay.pollOnce()
  expect(received).toEqual([{ input: { ...carriedInput, change: { ...carriedInput.change, author: { kind: "station", id: "workers" } } }, source: { ...carried, skipped: [] } }])
  expect(await origin.load("workers", carriedInput, { assertLive() {} })).toEqual(receipt)
  expect(refusals).toEqual([])
})

test("an active load reaches remote sync before publication reconciliation can gate remote ownership", async () => {
  const setup = await world(), mac = await setup.open(setup.mac, "local"), devbox = await setup.open(setup.devbox, peer)
  const provision = await mac.authority.issue(peer, "author", generation)
  await devbox.authority.accept(provision, { machineId: peer, stationId: "author", fingerprint: generation })
  const origin = await openSourcePublicationOrigin({ runtime: devbox.runtime, stateDirectory: setup.devbox, machineId: peer, authority: devbox.authority, report })
  origin.wireAuthorityGate(run => run([]))
  const client: DaemonChannelClient = { registerPublicationOwner,
    rpc: (name, data, options) => origin.dispatch(name.slice("source-publications.".length) as never, options?.publicationCredential, data),
    view: async () => "", openConversationStream: async () => { throw new Error("unused") }, ping: async () => true, readSnapshots: async () => {} }
  const loadGateEntered = Promise.withResolvers<void>(), syncFinished = Promise.withResolvers<void>()
  let remoteGated = false, loadActive = true, remoteGateCalls = 0
  const relay = createSourcePublicationRelay({ idleIntervalMs: 15_000, runtime: mac.runtime, authority: mac.authority,
    machines: { machineIds: () => [peer], linkGeneration: () => 1, clientForMachine: () => client, publicationAuthorityReferenceDigest: () => generation,
      withPublicationAuthorityGate: async (_machine, run) => {
        remoteGateCalls += 1
        remoteGated = true
        try { return await run([]) } finally { remoteGated = false }
      } },
    loads: { loadPublication: async () => { throw new Error("unused") }, publicationAuthorityReferenceDigest: () => generation,
      withPublicationAuthorityGate: async run => {
        loadGateEntered.resolve()
        await syncFinished.promise
        if (loadActive) throw new StationLoadPendingError("Station loading is busy; publication recovery will retry.")
        return run([])
      } }, pollIntervalMs: 0 })
  const activeSync = loadGateEntered.promise.then(() => {
    if (remoteGated) throw new Error("Publication authority reconciliation is busy; retry.")
  }).finally(() => syncFinished.resolve())
  const [sync, poll] = await Promise.allSettled([activeSync, relay.pollOnce()])
  expect(sync.status).toBe("fulfilled")
  expect(poll.status).toBe("rejected")
  if (poll.status === "rejected") expect(poll.reason).toBeInstanceOf(StationLoadPendingError)
  expect(remoteGateCalls).toBe(0)
  loadActive = false
  await relay.pollOnce()
  expect(remoteGateCalls).toBe(1)
})

test("one publication the owner still has pending does not hold the rest of the peer's list: the later one settles in the same pass, and the pass still reports the pending one", async () => {
  const setup = await world(), mac = await setup.open(setup.mac, "local"), devbox = await setup.open(setup.devbox, peer)
  const provision = await mac.authority.issue(peer, "author", generation)
  await devbox.authority.accept(provision, { machineId: peer, stationId: "author", fingerprint: generation })
  const origin = await openSourcePublicationOrigin({ runtime: devbox.runtime, stateDirectory: setup.devbox, machineId: peer, authority: devbox.authority, report })
  origin.wireAuthorityGate(run => run([]))
  origin.wirePublishedGeneration(async () => generation)
  const directory = join(setup.root, "source"); await mkdir(directory)
  await writeFile(join(directory, "tend.station.ts"), sourceBytes[0]!.bytes)
  const stuck = { ...input, requestId: "stuck", source: { ...input.source, directory } }
  const later = { ...input, requestId: "later", source: { ...input.source, directory } }
  await expect(origin.load("author", stuck, { assertLive() {} })).rejects.toBeInstanceOf(StationLoadPendingError)
  await expect(origin.load("author", later, { assertLive() {} })).rejects.toBeInstanceOf(StationLoadPendingError)
  const receipt = { requestId: "later", stationId: "child", sourceDigest: capture.sourceDigest, destinationName: input.destinationName,
    activation: { machine: peer, fingerprint: "b".repeat(64), revision: 84 }, viewStatus: "built" as const }
  const client: DaemonChannelClient = { registerPublicationOwner, rpc: async (name, data, options) =>
    origin.dispatch(name.slice("source-publications.".length) as "list" | "read" | "settle", options?.publicationCredential, data),
    view: async () => "", openConversationStream: async () => { throw new Error("unused") }, ping: async () => true, readSnapshots: async () => {} }
  const relay = createSourcePublicationRelay({ idleIntervalMs: 15_000, runtime: mac.runtime, authority: mac.authority,
    machines: { machineIds: () => [peer], linkGeneration: () => 1, clientForMachine: () => client, publicationAuthorityReferenceDigest: () => generation, withPublicationAuthorityGate: (_machine, run) => run([]) },
    loads: { loadPublication: async (machine, raw) => {
      const request = mac.authority.verify(machine, raw)
      if (request.input.requestId === "stuck") throw new StationLoadPendingError("Station load stuck is pending: the owner is still building it. Retry the same request ID.")
      return receipt
    }, publicationAuthorityReferenceDigest: () => generation, withPublicationAuthorityGate: run => run([]) },
    pollIntervalMs: 0 })
  await expect(relay.pollOnce()).rejects.toThrow("Station load stuck is pending")
  expect(await origin.load("author", later, { assertLive() {} })).toEqual(receipt)
  await expect(origin.load("author", stuck, { assertLive() {} })).rejects.toBeInstanceOf(StationLoadPendingError)
  await rm(directory, { recursive: true })
})

test("a completed receipt carries its change entry whole while the settlement fits the wire's 16 KB cap; an entry too long to fit is dropped, and that receipt still settles, carrying none", async () => {
  const setup = await world(), mac = await setup.open(setup.mac, "local"), devbox = await setup.open(setup.devbox, peer)
  const provision = await mac.authority.issue(peer, "author", generation)
  await devbox.authority.accept(provision, { machineId: peer, stationId: "author", fingerprint: generation })
  const origin = await openSourcePublicationOrigin({ runtime: devbox.runtime, stateDirectory: setup.devbox, machineId: peer, authority: devbox.authority, report })
  origin.wireAuthorityGate(run => run([]))
  origin.wirePublishedGeneration(async () => generation)
  const directory = join(setup.root, "source"); await mkdir(directory)
  await writeFile(join(directory, "tend.station.ts"), sourceBytes[0]!.bytes)
  const small = { ...input, requestId: "small", source: { ...input.source, directory } }
  const large = { ...input, requestId: "large", source: { ...input.source, directory } }
  await expect(origin.load("author", small, { assertLive() {} })).rejects.toBeInstanceOf(StationLoadPendingError)
  await expect(origin.load("author", large, { assertLive() {} })).rejects.toBeInstanceOf(StationLoadPendingError)
  const paths = (list: string) => Array.from({ length: 128 }, (_, index) => `${list}/${"deeply-nested-directory/".repeat(5)}file-${index}.ts`)
  const changeOf = (requestId: string, files: { added: string[]; changed: string[]; removed: string[] }) => ({ at: "2026-09-19T01:35:00.000Z", requestId, stationId: "child",
    from: "c".repeat(64), to: "b".repeat(64), files: { ...files, omitted: 0 }, author: { kind: "session" as const, id: "sess-worker", machine: peer },
    subject: "Document the change record", body: "What changed and why." })
  const receiptOf = (requestId: string, revision: number, change: ReturnType<typeof changeOf>) => ({ requestId, stationId: "child", sourceDigest: capture.sourceDigest,
    destinationName: input.destinationName, activation: { machine: peer, fingerprint: "b".repeat(64), revision }, viewStatus: "built" as const, change })
  const smallReceipt = receiptOf("small", 85, changeOf("small", { added: ["notes.md"], changed: ["tend.station.ts"], removed: [] }))
  const largeReceipt = receiptOf("large", 86, changeOf("large", { added: paths("added"), changed: paths("changed"), removed: paths("removed") }))
  expect(Buffer.byteLength(JSON.stringify(largeReceipt.change))).toBeGreaterThan(16 * 1024)
  const client: DaemonChannelClient = { registerPublicationOwner, rpc: async (name, data, options) =>
    origin.dispatch(name.slice("source-publications.".length) as "list" | "read" | "settle", options?.publicationCredential, data),
    view: async () => "", openConversationStream: async () => { throw new Error("unused") }, ping: async () => true, readSnapshots: async () => {} }
  const relay = createSourcePublicationRelay({ idleIntervalMs: 15_000, runtime: mac.runtime, authority: mac.authority,
    machines: { machineIds: () => [peer], linkGeneration: () => 1, clientForMachine: () => client, publicationAuthorityReferenceDigest: () => generation, withPublicationAuthorityGate: (_machine, run) => run([]) },
    loads: { loadPublication: async (machine, raw) => mac.authority.verify(machine, raw).input.requestId === "small" ? smallReceipt : largeReceipt,
      publicationAuthorityReferenceDigest: () => generation, withPublicationAuthorityGate: run => run([]) },
    pollIntervalMs: 0 })
  await relay.pollOnce()
  expect(await origin.load("author", small, { assertLive() {} })).toEqual(smallReceipt)
  const { change: _dropped, ...withoutChange } = largeReceipt
  expect(await origin.load("author", large, { assertLive() {} })).toEqual(withoutChange)
  expect(refusals).toEqual([])
  await rm(directory, { recursive: true })
})

test("the first loop pass, with no poll before it, connects, registers the owner and reconciles", async () => {
  const setup = await world(), mac = await setup.open(setup.mac, "local")
  await mac.authority.issue(peer, "author", generation)
  const calls: string[] = []
  const reconciled = Promise.withResolvers<void>()
  const client: DaemonChannelClient = {
    registerPublicationOwner: async value => { calls.push(`register ${value.machineId}`); return registerPublicationOwner(value) },
    rpc: async name => { calls.push(name); reconciled.resolve(); throw new Error("the fixture stops after the references question") },
    view: async () => "", openConversationStream: async () => { throw new Error("unused") }, ping: async () => true, readSnapshots: async () => {} }
  let connected: DaemonChannelClient | undefined
  const relay = createSourcePublicationRelay({ idleIntervalMs: 15_000, runtime: mac.runtime, authority: mac.authority,
    machines: { machineIds: () => [peer], linkGeneration: () => 1, clientForMachine: () => connected,
      connectForMachine: async () => { connected = client; return client },
      publicationAuthorityReferenceDigest: () => generation, withPublicationAuthorityGate: (_machine, run) => run([]) },
    loads: { loadPublication: async () => { throw new Error("must not publish") }, publicationAuthorityReferenceDigest: () => generation, withPublicationAuthorityGate: run => run([]) },
    pollIntervalMs: 10, report: () => {},
    wait: (_delayMs, signal) => new Promise<void>((_, reject) => signal.addEventListener("abort", () => reject(signal.reason), { once: true })) })
  relay.start()
  await reconciled.promise
  await relay.stop()
  expect(calls).toEqual([`register ${peer}`, "source-publications.references"])
})

test("a relay asked to start once the daemon is stopping starts no pass and lets the stop finish cleanly", async () => {
  const setup = await world(), mac = await setup.open(setup.mac, "local")
  let passes = 0
  const client: DaemonChannelClient = { registerPublicationOwner, rpc: async () => { passes += 1; return {} },
    view: async () => "", openConversationStream: async () => { throw new Error("unused") }, ping: async () => true, readSnapshots: async () => {} }
  const relay = createSourcePublicationRelay({ idleIntervalMs: 15_000, runtime: mac.runtime, authority: mac.authority,
    machines: { machineIds: () => [peer], linkGeneration: () => 1, clientForMachine: () => client, publicationAuthorityReferenceDigest: () => generation, withPublicationAuthorityGate: (_machine, run) => run([]) },
    loads: { loadPublication: async () => { throw new Error("must not publish") }, publicationAuthorityReferenceDigest: () => generation, withPublicationAuthorityGate: run => run([]) },
    pollIntervalMs: 1, report })
  const stopping = mac.runtime.dispose()
  relay.start()
  await stopping
  expect(passes).toBe(0)
})

test("a failed poll pass is reported to the daemon and latched, and the next pass still runs", async () => {
  const setup = await world(), mac = await setup.open(setup.mac, "local")
  let passes = 0
  const reports: [string, unknown][] = []
  const failure = new Error("the peer is unreachable")
  const client: DaemonChannelClient = { registerPublicationOwner, rpc: async () => { passes += 1; throw failure },
    view: async () => "", openConversationStream: async () => { throw new Error("unused") }, ping: async () => true, readSnapshots: async () => {} }
  const relay = createSourcePublicationRelay({ idleIntervalMs: 15_000, runtime: mac.runtime, authority: mac.authority,
    machines: { machineIds: () => [peer], linkGeneration: () => 1, clientForMachine: () => client, publicationAuthorityReferenceDigest: () => generation, withPublicationAuthorityGate: (_machine, run) => run([]) },
    loads: { loadPublication: async () => { throw new Error("must not publish") }, publicationAuthorityReferenceDigest: () => generation, withPublicationAuthorityGate: run => run([]) },
    pollIntervalMs: 1, report: (message, error) => reports.push([message, error]) })
  relay.start()
  while (passes < 2) {
    await Bun.sleep(2)
  }
  await relay.stop()
  expect(relay.failure()).toBe(failure)
  expect(reports.length).toBeGreaterThan(0)
  expect(reports[0]).toEqual(["[tend] a source publication relay pass failed:", failure])
})

test("an unreachable peer is reported as one line, without a stack", async () => {
  const setup = await world(), mac = await setup.open(setup.mac, "local")
  let passes = 0
  const reports: [string, unknown][] = []
  const client: DaemonChannelClient = { registerPublicationOwner, rpc: async () => { passes += 1; throw new MachineUnavailable({ machineId: peer, reason: "deadline" }) },
    view: async () => "", openConversationStream: async () => { throw new Error("unused") }, ping: async () => true, readSnapshots: async () => {} }
  const relay = createSourcePublicationRelay({ idleIntervalMs: 15_000, runtime: mac.runtime, authority: mac.authority,
    machines: { machineIds: () => [peer], linkGeneration: () => 1, clientForMachine: () => client, publicationAuthorityReferenceDigest: () => generation, withPublicationAuthorityGate: (_machine, run) => run([]) },
    loads: { loadPublication: async () => { throw new Error("must not publish") }, publicationAuthorityReferenceDigest: () => generation, withPublicationAuthorityGate: run => run([]) },
    pollIntervalMs: 1, report: (message, error) => reports.push([message, error]) })
  relay.start()
  while (passes < 2) {
    await Bun.sleep(2)
  }
  await relay.stop()
  expect(reports).toEqual([["[tend] a source publication relay pass failed:", `The machine "${peer}" is unreachable. (deadline)`]])
})

test("a peer that stays down earns a growing pause, a success returns the pause to the plain interval and a fresh failure starts the ladder over, and a re-arm cuts a pause short", async () => {
  const setup = await world(), mac = await setup.open(setup.mac, "local")
  const reports: [string, unknown][] = [], delays: number[] = []
  const outcomes: ("down" | "up")[] = ["down", "down", "down", "up", "down"]
  const waits: (() => void)[] = []
  const paused = async (count: number) => {
    while (delays.length < count) {
      await Bun.sleep(1)
    }
  }
  const client: DaemonChannelClient = { registerPublicationOwner, rpc: async () => {
      const outcome = outcomes.shift() ?? "up"
      if (outcome === "down") throw new Error("the peer is unreachable")
      return []
    },
    view: async () => "", openConversationStream: async () => { throw new Error("unused") }, ping: async () => true, readSnapshots: async () => {} }
  const relay = createSourcePublicationRelay({ idleIntervalMs: 15_000, runtime: mac.runtime, authority: mac.authority,
    machines: { machineIds: () => [peer], linkGeneration: () => 1, clientForMachine: () => client, publicationAuthorityReferenceDigest: () => generation, withPublicationAuthorityGate: (_machine, run) => run([]) },
    loads: { loadPublication: async () => { throw new Error("must not publish") }, publicationAuthorityReferenceDigest: () => generation, withPublicationAuthorityGate: run => run([]) },
    pollIntervalMs: 10, report: (message, error) => reports.push([message, error]),
    wait: (delayMs, signal) => new Promise<void>((resolve, reject) => {
      delays.push(delayMs)
      waits.push(resolve)
      signal.addEventListener("abort", () => reject(signal.reason), { once: true })
    }) })
  relay.start()
  const step = async (count: number) => { await paused(count); waits.shift()!() }
  await step(1); await step(2); await step(3)
  expect(delays).toEqual([20, 40, 80])
  await step(4)
  expect(delays).toEqual([20, 40, 80, 10])
  await paused(5)
  expect(delays).toEqual([20, 40, 80, 10, 20])
  relay.rearm()
  await paused(6)
  expect(delays.at(-1)).toBe(10)
  await relay.stop()
  expect(reports.map(([message]) => message)).toEqual([
    "[tend] a source publication relay pass failed:",
    "[tend] the source publication relay recovered after 3 failed pass(es).",
    "[tend] a source publication relay pass failed:",
    "[tend] the source publication relay recovered after 1 failed pass(es).",
  ])
})

test("a pass the relay's own shutdown aborted is not reported as a failure", async () => {
  const setup = await world(), mac = await setup.open(setup.mac, "local")
  const entered = Promise.withResolvers<void>()
  const reports: [string, unknown][] = []
  const client: DaemonChannelClient = { registerPublicationOwner, rpc: async (_name, _input, options) => {
      entered.resolve()
      await new Promise<never>((_, reject) => options!.signal!.addEventListener("abort", () => reject(options!.signal!.reason), { once: true }))
    },
    view: async () => "", openConversationStream: async () => { throw new Error("unused") }, ping: async () => true, readSnapshots: async () => {} }
  const relay = createSourcePublicationRelay({ idleIntervalMs: 15_000, runtime: mac.runtime, authority: mac.authority,
    machines: { machineIds: () => [peer], linkGeneration: () => 1, clientForMachine: () => client, publicationAuthorityReferenceDigest: () => generation, withPublicationAuthorityGate: (_machine, run) => run([]) },
    loads: { loadPublication: async () => { throw new Error("must not publish") }, publicationAuthorityReferenceDigest: () => generation, withPublicationAuthorityGate: run => run([]) },
    pollIntervalMs: 1, report: (message, error) => reports.push([message, error]) })
  relay.start()
  await entered.promise
  await relay.stop()
  expect(reports).toEqual([])
})

test("relay shutdown aborts the managed request and joins its entered response before releasing custody", async () => {
  const setup = await world(), mac = await setup.open(setup.mac, "local")
  const entered = Promise.withResolvers<AbortSignal>(), released = Promise.withResolvers<void>()
  const client: DaemonChannelClient = { registerPublicationOwner, rpc: async (_name, _input, options) => { entered.resolve(options!.signal!); await released.promise; return [] },
    view: async () => "", openConversationStream: async () => { throw new Error("unused") }, ping: async () => true, readSnapshots: async () => {} }
  const relay = createSourcePublicationRelay({ idleIntervalMs: 15_000, runtime: mac.runtime, authority: mac.authority,
    machines: { machineIds: () => [peer], linkGeneration: () => 1, clientForMachine: () => client, publicationAuthorityReferenceDigest: () => generation, withPublicationAuthorityGate: (_machine, run) => run([]) },
    loads: { loadPublication: async () => { throw new Error("must not publish") }, publicationAuthorityReferenceDigest: () => generation, withPublicationAuthorityGate: run => run([]) }, pollIntervalMs: 0 })
  const polling = relay.pollOnce(), signal = await entered.promise
  let stopped = false
  const closing = relay.stop().then(() => { stopped = true })
  await Promise.resolve()
  expect(signal.aborted).toBe(true); expect(stopped).toBe(false)
  await expect(relay.pollOnce()).rejects.toBeInstanceOf(StationLoadPendingError)
  released.resolve(); await polling; await closing
  expect(stopped).toBe(true)
})

test("a managed hosting grant survives both daemon restarts and permits a previously unknown child name", async () => {
  const setup = await world(), mac = await setup.open(setup.mac, "local"), devbox = await setup.open(setup.devbox, peer)
  const provision = await mac.authority.issue(peer, "author", generation)
  await devbox.authority.accept(provision, { machineId: peer, stationId: "author", fingerprint: generation })
  const request = createPublicationRequest(devbox.authority.received("author", generation).grant, input, capture)
  expect(mac.authority.verify(peer, request)).toEqual(request)
  await mac.runtime.dispose(); await devbox.runtime.dispose()
  const nextMac = await setup.open(setup.mac, "local"), nextDevbox = await setup.open(setup.devbox, peer)
  expect(await nextMac.authority.issue(peer, "author", generation)).toEqual(provision)
  expect(nextDevbox.authority.received("author", generation)).toEqual(provision)
  expect(nextMac.authority.verify(peer, request)).toEqual(request)
  expect(await nextDevbox.authority.authorizeOwner(provision.credential)).toEqual({ ownerId: provision.grant.ownerId, peerMachineId: peer })
})

test("relay automatically retires a replaced generation before bounded issue capacity is needed", async () => {
  const setup = await world()
  const macRuntime = createDaemonRuntime(), peerRuntime = createDaemonRuntime(); runtimes.push(macRuntime, peerRuntime)
  const mac = await openSourcePublicationAuthority({ runtime: macRuntime, stateDirectory: setup.mac, machineId: "local", limits: { grants: 2 } })
  const dev = await openSourcePublicationAuthority({ runtime: peerRuntime, stateDirectory: setup.devbox, machineId: peer, limits: { grants: 2 } })
  const first = await mac.issue(peer, "author", generation), secondGeneration = "b".repeat(64), second = await mac.issue(peer, "author", secondGeneration)
  await dev.accept(first, { machineId: peer, stationId: "author", fingerprint: generation }); await dev.accept(second, { machineId: peer, stationId: "author", fingerprint: secondGeneration })
  const origin = await openSourcePublicationOrigin({ runtime: peerRuntime, stateDirectory: setup.devbox, machineId: peer, authority: dev, report })
  let localReferences = [{ stationId: "author", generation: secondGeneration }], remoteReferences = [...localReferences]
  origin.wireAuthorityGate(run => run(remoteReferences))
  let reconciliations = 0
  const client: DaemonChannelClient = { registerPublicationOwner, rpc: (name, data, options) => {
      if (name === "source-publications.reconcile-authority") reconciliations += 1
      return origin.dispatch(name.slice("source-publications.".length) as never, options?.publicationCredential, data)
    },
    view: async () => "", openConversationStream: async () => { throw new Error("unused") }, ping: async () => true, readSnapshots: async () => {} }
  const relay = createSourcePublicationRelay({ idleIntervalMs: 15_000, runtime: macRuntime, authority: mac,
    machines: { machineIds: () => [peer], linkGeneration: () => 1, clientForMachine: () => client, publicationAuthorityReferenceDigest: () => localReferences.length ? secondGeneration : "none", withPublicationAuthorityGate: (_machine, run) => run(localReferences) },
    loads: { loadPublication: async () => { throw new Error("unused") }, publicationAuthorityReferenceDigest: () => generation, withPublicationAuthorityGate: run => run([]) }, pollIntervalMs: 0 })
  await relay.pollOnce()
  expect(mac.inspect().issued).toBe(1); expect(dev.inspect().received).toBe(1)
  expect(reconciliations).toBe(1)
  await relay.pollOnce()
  expect(reconciliations).toBe(1)
  localReferences = []
  await relay.pollOnce()
  expect(reconciliations).toBe(2); expect(mac.inspect().issued).toBe(1); expect(dev.inspect().received).toBe(1)
  remoteReferences = []
  let passes = 0
  while (reconciliations < 3 && passes < 20) { await relay.pollOnce(); passes += 1 }
  expect(reconciliations).toBe(3); expect(mac.inspect().issued).toBe(0); expect(dev.inspect().received).toBe(0)
  expect((await mac.issue(peer, "author", "c".repeat(64))).issuanceOrdinal).toBe(3)
})

test("an unavailable authority peer does not starve a healthy peer reconciliation", async () => {
  const setup = await world(), unavailable = "brian@offline", healthy = peer
  const macRuntime = createDaemonRuntime(), healthyRuntime = createDaemonRuntime(); runtimes.push(macRuntime, healthyRuntime)
  const mac = await openSourcePublicationAuthority({ runtime: macRuntime, stateDirectory: setup.mac, machineId: "local" })
  const healthyAuthority = await openSourcePublicationAuthority({ runtime: healthyRuntime, stateDirectory: setup.devbox, machineId: healthy })
  await mac.issue(unavailable, "offline", generation)
  const provision = await mac.issue(healthy, "healthy", generation)
  await healthyAuthority.accept(provision, { machineId: healthy, stationId: "healthy", fingerprint: generation })
  const origin = await openSourcePublicationOrigin({ runtime: healthyRuntime, stateDirectory: setup.devbox, machineId: healthy, authority: healthyAuthority, report })
  origin.wireAuthorityGate(run => run([]))
  const healthyClient: DaemonChannelClient = { registerPublicationOwner,
    rpc: (name, data, options) => origin.dispatch(name.slice("source-publications.".length) as never, options?.publicationCredential, data),
    view: async () => "", openConversationStream: async () => { throw new Error("unused") }, ping: async () => true, readSnapshots: async () => {} }
  const offline = new Error("offline peer unavailable")
  const relay = createSourcePublicationRelay({ idleIntervalMs: 15_000, runtime: macRuntime, authority: mac,
    machines: { machineIds: () => [unavailable, healthy], linkGeneration: () => 1, clientForMachine: machine => machine === healthy ? healthyClient : undefined,
      connectForMachine: async machine => { if (machine === unavailable) throw offline; return healthyClient },
      publicationAuthorityReferenceDigest: machine => machine, withPublicationAuthorityGate: (_machine, run) => run([]) },
    loads: { loadPublication: async () => { throw new Error("unused") }, publicationAuthorityReferenceDigest: () => generation,
      withPublicationAuthorityGate: run => run([]) }, pollIntervalMs: 0 })
  await expect(relay.pollOnce()).rejects.toBe(offline)
  expect(mac.inspect().issued).toBe(1)
  expect(healthyAuthority.inspect().received).toBe(0)
})

test("a ledger-only peer no machine names is never dialed while a named peer still reconciles", async () => {
  const setup = await world(), ghost = "brian@retired-host", healthy = peer
  const macRuntime = createDaemonRuntime(), healthyRuntime = createDaemonRuntime(); runtimes.push(macRuntime, healthyRuntime)
  const mac = await openSourcePublicationAuthority({ runtime: macRuntime, stateDirectory: setup.mac, machineId: "local" })
  const healthyAuthority = await openSourcePublicationAuthority({ runtime: healthyRuntime, stateDirectory: setup.devbox, machineId: healthy })
  await mac.issue(ghost, "retired", generation)
  const stale = await mac.issue(healthy, "healthy", generation), live = await mac.issue(healthy, "healthy", "b".repeat(64))
  await healthyAuthority.accept(stale, { machineId: healthy, stationId: "healthy", fingerprint: generation })
  await healthyAuthority.accept(live, { machineId: healthy, stationId: "healthy", fingerprint: "b".repeat(64) })
  const origin = await openSourcePublicationOrigin({ runtime: healthyRuntime, stateDirectory: setup.devbox, machineId: healthy, authority: healthyAuthority, report })
  origin.wireAuthorityGate(run => run([{ stationId: "healthy", generation: "b".repeat(64) }]))
  const healthyClient: DaemonChannelClient = { registerPublicationOwner,
    rpc: (name, data, options) => origin.dispatch(name.slice("source-publications.".length) as never, options?.publicationCredential, data),
    view: async () => "", openConversationStream: async () => { throw new Error("unused") }, ping: async () => true, readSnapshots: async () => {} }
  const dialed: string[] = []
  const relay = createSourcePublicationRelay({ idleIntervalMs: 15_000, runtime: macRuntime, authority: mac,
    machines: { machineIds: () => [healthy], linkGeneration: () => 1, clientForMachine: machine => machine === healthy ? healthyClient : undefined,
      connectForMachine: async machine => { dialed.push(machine); return machine === healthy ? healthyClient : undefined },
      publicationAuthorityReferenceDigest: machine => machine, withPublicationAuthorityGate: (_machine, run) => run([{ stationId: "healthy", generation: "b".repeat(64) }]) },
    loads: { loadPublication: async () => { throw new Error("unused") }, publicationAuthorityReferenceDigest: () => generation,
      withPublicationAuthorityGate: run => run([]) }, pollIntervalMs: 0 })
  await relay.pollOnce()
  expect(dialed).toEqual([])
  expect(mac.inspect().issued).toBe(2)
  expect(healthyAuthority.inspect().received).toBe(1)
})

test("claimed owner identities and scope-swapped grants cannot cross the managed publication binding", async () => {
  const setup = await world(), mac = await setup.open(setup.mac, "local"), devbox = await setup.open(setup.devbox, peer)
  const provision = await mac.authority.issue(peer, "author", generation)
  await expect(devbox.authority.accept(provision, { machineId: peer, stationId: "foreign", fingerprint: generation })).rejects.toThrow()
  await devbox.authority.accept(provision, { machineId: peer, stationId: "author", fingerprint: generation })
  const request = createPublicationRequest(provision.grant, input, capture)
  expect(() => mac.authority.verify("another@peer", request)).toThrow()
  expect(() => mac.authority.verify(peer, createPublicationRequest({ ...provision.grant, ownerId: "claimed" }, input, capture))).toThrow()
  expect(() => mac.authority.verify(peer, createPublicationRequest({ ...provision.grant, sourceRoot: "/new-authoring-directory" }, input, capture))).toThrow()
  await expect(devbox.authority.authorizeOwner({ ownerId: provision.grant.ownerId })).rejects.toThrow()
  await expect(devbox.authority.accept({ ...provision, credential: "f".repeat(64) }, { machineId: peer, stationId: "author", fingerprint: generation })).rejects.toThrow()
  expect(() => devbox.authority.received("author", "b".repeat(64))).toThrow()
})

test("offline origin load durably admits intended bytes and replays after source removal and restart", async () => {
  const { openSourcePublicationOrigin } = await import("./remote-source-publication-relay")
  const { writeFile } = await import("node:fs/promises")
  const setup = await world(), mac = await setup.open(setup.mac, "local"), devbox = await setup.open(setup.devbox, peer)
  const provision = await mac.authority.issue(peer, "author", generation)
  await devbox.authority.accept(provision, { machineId: peer, stationId: "author", fingerprint: generation })
  const directory = join(setup.root, "authoring"); await mkdir(directory)
  await writeFile(join(directory, "tend.station.ts"), sourceBytes[0]!.bytes)
  const requestInput = { ...input, source: { ...input.source, directory } }
  const origin = await openSourcePublicationOrigin({ runtime: devbox.runtime, stateDirectory: setup.devbox, machineId: peer, authority: devbox.authority, report })
  origin.wirePublishedGeneration(async () => generation)
  await expect(origin.load("author", requestInput, { assertLive() {} })).rejects.toThrow("waiting for the Tend app that owns your configuration")
  await rm(directory, { recursive: true })
  const listing = await origin.dispatch("list", provision.credential, {}) as { key: string }[]
  expect(listing).toHaveLength(1)
  const retained = await origin.dispatch("read", provision.credential, { key: listing[0]!.key }) as { request: ReturnType<typeof createPublicationRequest>; capture: typeof capture }
  expect(retained.capture).toEqual(capture)
  await devbox.runtime.dispose()
  const next = await setup.open(setup.devbox, peer)
  const resumed = await openSourcePublicationOrigin({ runtime: next.runtime, stateDirectory: setup.devbox, machineId: peer, authority: next.authority, report })
  resumed.wirePublishedGeneration(async () => generation)
  await expect(resumed.load("author", requestInput, { assertLive() {} })).rejects.toThrow("waiting for the Tend app that owns your configuration")
  expect(await resumed.dispatch("read", provision.credential, { key: retained.request.key })).toEqual(retained)
  await expect(resumed.load("author", { ...requestInput, destinationName: "changed" }, { assertLive() {} })).rejects.toThrow("different input")
  await expect(resumed.dispatch("read", { ownerId: provision.grant.ownerId }, { key: retained.request.key })).rejects.toThrow()
})

test("source changes against the intended manifest refuse before origin admission", async () => {
  const { openSourcePublicationOrigin } = await import("./remote-source-publication-relay")
  const { writeFile, readdir } = await import("node:fs/promises")
  const setup = await world(), mac = await setup.open(setup.mac, "local"), devbox = await setup.open(setup.devbox, peer)
  const provision = await mac.authority.issue(peer, "author", generation)
  await devbox.authority.accept(provision, { machineId: peer, stationId: "author", fingerprint: generation })
  const directory = join(setup.root, "changed"); await mkdir(directory); await writeFile(join(directory, "tend.station.ts"), "different bytes")
  const origin = await openSourcePublicationOrigin({ runtime: devbox.runtime, stateDirectory: setup.devbox, machineId: peer, authority: devbox.authority, report })
  origin.wirePublishedGeneration(async () => generation)
  await expect(origin.load("author", { ...input, source: { ...input.source, directory } }, { assertLive() {} })).rejects.toThrow()
  expect(await readdir(join(setup.devbox, "source-publications"))).toEqual([])
})

const simulatedRelay = async (options: { linkGeneration: () => number | undefined; until: number
  atTime?: (now: number, propose: () => Promise<void>) => Promise<void> }) => {
  const setup = await world(), mac = await setup.open(setup.mac, "local"), devbox = await setup.open(setup.devbox, peer)
  const provision = await mac.authority.issue(peer, "author", generation)
  await devbox.authority.accept(provision, { machineId: peer, stationId: "author", fingerprint: generation })
  const origin = await openSourcePublicationOrigin({ runtime: devbox.runtime, stateDirectory: setup.devbox, machineId: peer, authority: devbox.authority, report })
  const hosted = [{ stationId: "author", generation }]
  origin.wireAuthorityGate(run => run(hosted))
  origin.wirePublishedGeneration(async () => generation)
  const directory = join(setup.root, "source"); await mkdir(directory)
  await writeFile(join(directory, "tend.station.ts"), sourceBytes[0]!.bytes)
  const proposal = { ...input, requestId: "worker-proposal", source: { ...input.source, directory } }
  const propose = async () => { await expect(origin.load("author", proposal, { assertLive() {} })).rejects.toBeInstanceOf(StationLoadPendingError) }
  const calls: { at: number; name: string }[] = [], delays: { at: number; delayMs: number }[] = [], settled: number[] = []
  let now = 0
  const finished = Promise.withResolvers<void>()
  const client: DaemonChannelClient = {
    registerPublicationOwner: async value => { calls.push({ at: now, name: "register" }); return registerPublicationOwner(value) },
    rpc: async (name, data, rpcOptions) => {
      const method = name.slice("source-publications.".length)
      calls.push({ at: now, name: method })
      return origin.dispatch(method as never, rpcOptions?.publicationCredential, data)
    },
    view: async () => "", openConversationStream: async () => { throw new Error("unused") }, ping: async () => true, readSnapshots: async () => {} }
  const receipt = { requestId: proposal.requestId, stationId: "child", sourceDigest: capture.sourceDigest, destinationName: input.destinationName,
    activation: { machine: peer, fingerprint: "b".repeat(64), revision: 90 }, viewStatus: "built" as const }
  const relay = createSourcePublicationRelay({ idleIntervalMs: 15_000, runtime: mac.runtime, authority: mac.authority,
    machines: { machineIds: () => [peer], clientForMachine: () => client, linkGeneration: options.linkGeneration,
      publicationAuthorityReferenceDigest: () => generation, withPublicationAuthorityGate: (_machine, run) => run(hosted) },
    loads: { loadPublication: async () => { settled.push(now); return receipt },
      publicationAuthorityReferenceDigest: () => generation, withPublicationAuthorityGate: run => run([]) },
    pollIntervalMs: 1000, report,
    wait: async (delayMs, signal) => {
      delays.push({ at: now, delayMs })
      if (now >= options.until) {
        finished.resolve()
        return new Promise<void>((_, reject) => signal.addEventListener("abort", () => reject(signal.reason), { once: true }))
      }
      now += delayMs
      await options.atTime?.(now, propose)
    } })
  relay.start()
  await finished.promise
  await relay.stop()
  return { calls, delays, settled, answer: () => origin.load("author", proposal, { assertLive() {} }), receipt }
}

test("an idle machine is asked one listing at a long interval: over two simulated minutes it is registered once, and the pause grows to fifteen seconds", async () => {
  const { calls, delays } = await simulatedRelay({ linkGeneration: () => 1, until: 120_000 })
  expect(calls.filter(call => call.name === "register")).toHaveLength(1)
  expect(Math.max(...delays.map(delay => delay.delayMs))).toBe(15_000)
  expect(delays.slice(-3).map(delay => delay.delayMs)).toEqual([15_000, 15_000, 15_000])
  expect(calls.filter(call => call.name === "list").length).toBeLessThanOrEqual(13)
  expect(calls.length).toBeLessThanOrEqual(16)
  expect(refusals).toEqual([])
})

test("a publication the machine admits while the relay is idle is settled within fifteen seconds, and the relay then polls every second again", async () => {
  let proposedAt: number | undefined
  const { settled, delays, answer, receipt } = await simulatedRelay({ linkGeneration: () => 1, until: 120_000, atTime: async (now, propose) => {
    if (proposedAt === undefined && now >= 60_000) { proposedAt = now; await propose() }
  } })
  expect(proposedAt).toBeDefined()
  expect(settled).toHaveLength(1)
  expect(settled[0]! - proposedAt!).toBeLessThanOrEqual(15_000)
  expect(delays.find(delay => delay.at >= settled[0]!)?.delayMs).toBe(1000)
  expect(await answer()).toEqual(receipt)
  expect(refusals).toEqual([])
})

test("a reconnect re-registers the owner once, and later passes on that link register nothing", async () => {
  let link = 1
  const { calls } = await simulatedRelay({ linkGeneration: () => link, until: 120_000, atTime: async now => { if (now >= 40_000) link = 2 } })
  const registers = calls.filter(call => call.name === "register")
  expect(registers).toHaveLength(2)
  expect(registers[1]!.at).toBeGreaterThanOrEqual(40_000)
  expect(calls.filter(call => call.at === registers[1]!.at).map(call => call.name)).toEqual(["register", "references", "reconcile-authority", "list", "references"])
})
