import { carryHostingWithoutSteps } from "../test-support/carry-hosting"
import { testIds } from "../test-support/ids"
import { afterEach, expect, test } from "bun:test"
import { bootTestHosting } from "../test-support/test-daemon"
import { mkdir, realpath, rm, writeFile } from "node:fs/promises"
import { join } from "node:path"
import { createDaemonRuntime } from "../runtime/daemon-runtime"
import { createStationSourceManifest } from "../stations/station-source-snapshot"
import { digestEncodedStationTransferFiles } from "../stations/station-transfer"
import { StationLoadPendingError } from "../stations/station-load"
import { startRemoteHostingController } from "./remote-hosting"
import { createSourcePublicationRelay, openSourcePublicationAuthority, openSourcePublicationOrigin } from "./remote-source-publication-relay"
import type { DaemonChannelClient } from "../transport/daemon-channel-client"
import { messageOf } from "../../../../packages/protocol/src/errors"
import { temporaryDirectories } from "../test-support/temporary-directories"

const temporary = temporaryDirectories()

const peer = "brian@dev.internal"
const ownerGeneration = "1955758345671806542"
const hostedSource = `
import { defineStation, ssh, type Terminal } from "tend"
const terminal: Terminal = {
  id: "fake",
  spawn: () => ({ result: Promise.resolve("remote-1"), retire: async () => {} }),
  alive: async () => true,
  kill: async () => {},
  attach: () => ({ argv: ["fake", "attach"] }),
}
export default defineStation({ starterBoard: "blank", childRoles: [], id: "workers", title: "Workers", machine: ssh({ host: "dev-brian", terminal }) })
`

const cleanups: (() => Promise<void>)[] = []
afterEach(async () => { for (const cleanup of cleanups.splice(0).reverse()) await cleanup() })

const hostedWorld = async () => {
  const root = await realpath(await temporary.create("tend-wc07-"))
  cleanups.push(() => rm(root, { recursive: true, force: true }))
  const mac = join(root, "mac"), devbox = join(root, "devbox"), stateDirectory = join(root, "state"), stationsRoot = join(stateDirectory, "hosted-stations")
  await mkdir(mac, { mode: 0o700 }); await mkdir(devbox, { mode: 0o700 }); await mkdir(stationsRoot, { mode: 0o700, recursive: true })
  const macRuntime = createDaemonRuntime(), devboxRuntime = createDaemonRuntime()
  cleanups.push(() => macRuntime.dispose(), () => devboxRuntime.dispose())
  const owner = await openSourcePublicationAuthority({ runtime: macRuntime, stateDirectory: mac, machineId: "local" })
  const authority = await openSourcePublicationAuthority({ runtime: devboxRuntime, stateDirectory: devbox, machineId: peer })
  const { writer, host: hosting } = await bootTestHosting({ runtime: devboxRuntime, stationsRoot, stateDirectory, machineId: peer })
  cleanups.push(() => hosting.stop(), () => writer.close())
  const controller = startRemoteHostingController({ carry: carryHostingWithoutSteps(), randomId: testIds(0), runtime: devboxRuntime, stateDirectory, stationsRoot, machineId: peer, hosting, writer, acceptPublication: authority.accept })
  const refusals: string[] = []
  const origin = await openSourcePublicationOrigin({ runtime: devboxRuntime, stateDirectory: devbox, machineId: peer, authority,
    report: (message, error) => { refusals.push(`${message} ${messageOf(error)}`) } })
  origin.wireAuthorityGate(controller.withPublicationAuthorityGate!)
  origin.wirePublishedGeneration(controller.publishedGeneration)
  const files = [{ path: "tend.station.ts", contents: Buffer.from(hostedSource).toString("base64") }]
  const transfer = { machineId: peer, stationId: "workers", fingerprint: ownerGeneration, transferDigest: digestEncodedStationTransferFiles(files), files }
  const draft = join(root, "station-drafts", "sess-x", "prs"); await mkdir(draft, { recursive: true })
  const draftBytes = Buffer.from("export default { id: 'prs' }")
  await writeFile(join(draft, "tend.station.ts"), draftBytes)
  const loadInput = { requestId: "replace-b6b9c930", source: { machine: peer, directory: draft, expectedManifest: createStationSourceManifest([{ path: "tend.station.ts", bytes: draftBytes }]) },
    destinationName: "prs", operation: { kind: "replace" as const, expectedStationId: "prs", expectedSourceDigest: "3".repeat(64) },
    change: { subject: "Self-review a Worker's draft PR before PRs undrafts it", body: "The first live replacement (WC-05)." } }
  return { owner, authority, hosting, controller, origin, refusals, transfer, loadInput, draftBytes, macRuntime }
}

const ownerRelay = (world: Awaited<ReturnType<typeof hostedWorld>>) => {
  const client: DaemonChannelClient = { registerPublicationOwner: async value => ({ version: 1, ownerId: value.ownerId, machineId: value.machineId }),
    rpc: (name, data, options) => world.origin.dispatch(name.slice("source-publications.".length) as never, options?.publicationCredential, data),
    view: async () => "", openConversationStream: async () => { throw new Error("unused") }, ping: async () => true, readSnapshots: async () => {} }
  const published = [{ stationId: "workers", generation: ownerGeneration }]
  const draftDigest = digestEncodedStationTransferFiles([{ path: "tend.station.ts", contents: world.draftBytes.toString("base64") }])
  const receiptOf = (requestId: string) => ({ requestId, stationId: "prs", sourceDigest: draftDigest, destinationName: "prs",
    activation: { machine: "local", fingerprint: "e798c542280f", revision: 2 }, viewStatus: "built" as const })
  const settled: string[] = []
  const relay = createSourcePublicationRelay({ idleIntervalMs: 15_000, runtime: world.macRuntime, authority: world.owner,
    machines: { machineIds: () => [peer], linkGeneration: () => 1, clientForMachine: () => client, publicationAuthorityReferenceDigest: () => ownerGeneration, withPublicationAuthorityGate: (_machine, run) => run(published) },
    loads: { loadPublication: async (machine, raw) => {
      const request = world.owner.verify(machine, raw)
      settled.push(request.input.requestId)
      return receiptOf(request.input.requestId)
    }, publicationAuthorityReferenceDigest: () => "none", withPublicationAuthorityGate: run => run([]) },
    pollIntervalMs: 0 })
  return { relay, settled, receiptOf }
}

const lease = { assertLive() {} }

test("a hosted station's stations.load is admitted under the generation the owner issued, though the hosting's own version fingerprint differs from it", async () => {
  const world = await hostedWorld()
  const provision = await world.owner.issue(peer, "workers", ownerGeneration)
  await world.controller.sync(world.transfer)
  expect(await world.controller.publishedGeneration("workers")).toBeUndefined()
  await world.controller.activate({ machineId: peer, stationId: "workers", fingerprint: ownerGeneration, transferDigest: world.transfer.transferDigest, publication: provision })

  const hosted = world.hosting.publicationGeneration("workers")
  expect(hosted?.fingerprint).toBeDefined()
  expect(hosted!.fingerprint).not.toBe(ownerGeneration)
  expect(await world.controller.publishedGeneration("workers")).toBe(ownerGeneration)

  expect(() => world.authority.received("workers", hosted!.fingerprint))
    .toThrow(`The source publication authority was refused: no received grant for workers@${hosted!.fingerprint}.`)
  expect(world.authority.received("workers", ownerGeneration).grant.generation).toBe(ownerGeneration)

  const admitted = world.origin.load("workers", world.loadInput, lease)
  await expect(admitted).rejects.toBeInstanceOf(StationLoadPendingError)
  await expect(admitted).rejects.toThrow("is waiting for the Tend app that owns your configuration")

  const owner = ownerRelay(world)
  await owner.relay.pollOnce()
  expect(owner.settled).toEqual([world.loadInput.requestId])
  expect(await world.origin.load("workers", world.loadInput, lease)).toEqual(owner.receiptOf(world.loadInput.requestId))
  expect(world.refusals).toEqual([])
})

test("a load from a station this host has not activated is refused with the check named, in the daemon log too", async () => {
  const world = await hostedWorld()
  await expect(world.origin.load("prs", world.loadInput, lease)).rejects.toThrow("The source publication authority was refused: no published generation for prs.")
  expect(world.refusals).toEqual([`[tend] a station load from the hosted station "prs" was refused: The source publication authority was refused: no published generation for prs.`])
})
