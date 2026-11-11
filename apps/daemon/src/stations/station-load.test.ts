import { createSessionFiles, launchedFolderOf, nodeSessionFilesIo } from "../sessions/session-files"
import { testIds } from "../test-support/ids"
const TEST_IDS = testIds(0)
import { afterEach, expect, test } from "bun:test"
import { existsSync } from "node:fs"
import { createHash } from "node:crypto"
import { appendFile, cp, lstat, mkdir, readFile, readdir, readlink, realpath, rename, rm, symlink, writeFile } from "node:fs/promises"
import { join } from "node:path"
import { createDaemonRuntime } from "../runtime/daemon-runtime"
import { writeOwnerFile } from "../state/owner-file"
import { openStationSourceFilesystem } from "./station-source-filesystem"
import { readStationSourceJournalAdmissions } from "./station-source-journal"
import { startDaemonServer } from "../transport/daemon-server"
import { buildProcedures } from "../transport/procedures"
import { createSessionHost } from "../sessions/session-host"
import { openStateWriter } from "../state/state-writer"
import type { StationHost } from "./station-hosting"
import { StationLoadRefusedError, StationLoadPendingError } from "./station-load"
import { answerStationHistory, createStationChangeLog } from "./station-change-log"
import { reconcileDaemonBeforeServing } from "../bootstrap/daemon-boot"
import type { CarriedLoadInput, StationLoadInput, StationLoadReceipt } from "../../../../packages/tend/src/index"
import { carriedSubtreeDigest, carryFilterOf, fingerprintCarriedTree, parseCarryManifest, readCarryManifest, sha256Hex, nodeCarriedFiles } from "./carried-tree"
import { captureCarriedSource, collectCarriedSource } from "./station-source-snapshot"
import { openSourcePublicationAuthority } from "../machines/remote-source-publication-relay"
import { createPublicationRequest, type PublicationInput } from "../machines/remote-source-publication-protocol"
import { writeStationSourceBundle } from "../../../../tooling/build/station-source-bundle"
import { bootTestHosting, createTestStationLoads, startTestHosting } from "../test-support/test-daemon"
import { testClock } from "../../../../packages/protocol/src/test-clock"
import { NO_ATTACHMENTS, TEST_LAUNCH_ENVIRONMENT } from "../test-support/launch-environment"
import { temporaryDirectories } from "../test-support/temporary-directories"
import { hostedAgentToolInputs } from "../sessions/agent-tool-inputs"

const temporary = temporaryDirectories()

test("authenticated remote capture uses the canonical journal and replays after both source and service disappear", async () => {
  const setup = await world(), runtime = createDaemonRuntime(); runtimes.push(runtime)
  const authority = await openSourcePublicationAuthority({ runtime, stateDirectory: setup.stateDirectory, machineId: "local" })
  const provision = await authority.issue("brian@dev.internal", "author", "a".repeat(64))
  const filesystem = openStationSourceFilesystem(), directory = filesystem.openRoot(setup.source)
  const capture = filesystem.inspectTree(directory).source; directory.close(); filesystem.close()
  const input = { ...setup.input, source: { machine: "brian@dev.internal", directory: "/remote/unknown-at-deployment", expectedManifest: capture.manifest } }
  const request = createPublicationRequest(provision.grant, input, capture)
  const options = { verifyPublication: authority.verify, capture: async () => { throw new Error("A received publication must never read its remote path locally.") } }
  const owner = await setup.open(options)
  await expect(owner.loads.loadPublication("foreign@host", request, capture)).rejects.toThrow("authority")
  const receipt = await owner.loads.loadPublication("brian@dev.internal", request, capture)
  expect(receipt).toMatchObject({ requestId: input.requestId, stationId: "loaded", sourceDigest: capture.sourceDigest, activation: { machine: "local" } })
  expect(await owner.hosting.invokeAction("loaded", "version", {})).toBe("loaded")
  await rm(setup.source, { recursive: true })
  await owner.runtime.dispose()
  const next = await setup.open(options)
  expect(await next.loads.loadPublication("brian@dev.internal", request)).toEqual(receipt)
  await expect(next.loads.loadPublication("brian@dev.internal", createPublicationRequest(provision.grant, { ...input, destinationName: "other" }, capture), capture)).rejects.toThrow("different input")
}, 30_000)

test("publication retirement gates new admission and pins every restored terminal journal", async () => {
  const setup = await world(), runtime = createDaemonRuntime(); runtimes.push(runtime)
  const authority = await openSourcePublicationAuthority({ runtime, stateDirectory: setup.stateDirectory, machineId: "local" })
  const provision = await authority.issue("brian@dev.internal", "author", "a".repeat(64))
  const filesystem = openStationSourceFilesystem(), directory = filesystem.openRoot(setup.source)
  const capture = filesystem.inspectTree(directory).source; directory.close(); filesystem.close()
  const input = { ...setup.input, source: { machine: "brian@dev.internal", directory: "/remote/source", expectedManifest: capture.manifest } }
  const request = createPublicationRequest(provision.grant, input, capture)
  const owner = await setup.open({ verifyPublication: authority.verify })
  await owner.loads.loadPublication("brian@dev.internal", request, capture)
  const entered = Promise.withResolvers<void>(), release = Promise.withResolvers<void>()
  const gated = owner.loads.withPublicationAuthorityGate(async grantIds => {
    expect(grantIds).toEqual([provision.grant.grantId]); entered.resolve(); await release.promise
  })
  await entered.promise
  await expect(owner.loads.loadPublication("brian@dev.internal", request)).rejects.toBeInstanceOf(StationLoadPendingError)
  release.resolve(); await gated
  await owner.runtime.dispose()
  const restored = await setup.open({ verifyPublication: authority.verify })
  await restored.loads.withPublicationAuthorityGate(async grantIds => expect(grantIds).toEqual([provision.grant.grantId]))
}, 30_000)

test("canonical SSH publication retains the execution host receipt across restart", async () => {
  const setup = await world()
  await writeFile(join(setup.source, "tend.station.ts"), controller().replace('{defineStation,local}', '{defineStation,ssh}').replace('machine:local({terminal})', 'machine:ssh({host:"dev-brian",terminal})'))
  const owner = await setup.open({ remoteExecution: true }, hosting => ({ ...hosting, installPreparedCreate: async input => {
    await input.publishSource?.()
    return { fingerprint: input.generation.fingerprints.whole, revision: 83, machine: "brian@dev.internal", viewStatus: "failed" }
  } }))
  const receipt = await owner.loads.load(user, setup.input)
  expect(receipt.activation).toMatchObject({ machine: "brian@dev.internal", revision: 83 })
  expect(receipt.viewStatus).toBe("failed")
  await owner.runtime.dispose(); await rm(setup.source, { recursive: true })
  const next = await setup.open({ remoteExecution: true })
  expect(await next.loads.load(user, setup.input)).toEqual(receipt)
}, 30_000)

test("an explicitly supplied local manifest remains intended input through capture and replay", async () => {
  const setup = await world(), owner = await setup.open()
  const filesystem = openStationSourceFilesystem(), directory = filesystem.openRoot(setup.source)
  const expectedManifest = filesystem.inspectTree(directory).source.manifest; directory.close(); filesystem.close()
  const valid = { ...setup.input, source: { ...setup.input.source, expectedManifest } }
  const changedManifest = { ...expectedManifest, files: expectedManifest.files.map((file, index) => index === 0 ? { ...file, sha256: "f".repeat(64) } : file) }
  const invalid = { ...valid, source: { ...valid.source, expectedManifest: changedManifest } }
  await expect(owner.loads.load(user, invalid)).rejects.toThrow("manifest")
  const receipt = await owner.loads.load(user, valid)
  await rm(setup.source, { recursive: true }); await owner.runtime.dispose()
  const next = await setup.open()
  expect(await next.loads.load(user, valid)).toEqual(receipt)
  await expect(next.loads.load(user, invalid)).rejects.toThrow("different input")
}, 30_000)

const roots: string[] = [], runtimes: ReturnType<typeof createDaemonRuntime>[] = [], restores: Array<() => void> = []
afterEach(async () => {
  for (const runtime of runtimes.splice(0)) await runtime.dispose()
  for (const restore of restores.splice(0)) restore()
  for (const root of roots.splice(0)) await rm(root, { recursive: true })
})
const privateStateHome = (path: string) => {
  const previous = process.env.XDG_STATE_HOME
  process.env.XDG_STATE_HOME = path
  restores.push(() => { if (previous === undefined) delete process.env.XDG_STATE_HOME; else process.env.XDG_STATE_HOME = previous })
}
const user = { kind: "user" as const }, station = { kind: "station" as const, stationId: "author" }
const change = { subject: "Rewrite the controller", body: "Why: the test replaces the running source.\nTested: bun test station-load.test.ts" }
const live = { assertLive() {} }
const controller = (id = "loaded", version = "loaded", agentGrants = false) => `import {defineStation,local} from "tend";
const terminal={id:"fake",spawn:()=>({result:Promise.resolve("one"),retire:async()=>{}}),alive:async()=>true,kill:async()=>{},attach:()=>({argv:["fake"]})};
export default defineStation({ starterBoard: "blank", childRoles: [], id:${JSON.stringify(id)},title:"Loaded",machine:local({terminal}),${agentGrants ? `sessionCapabilities:{forSession(){return [{resources:["@action"],operations:["actions.${id}.version"]}]}},` : ""}actions:{version:{description:"Version",input:{},async run(){return ${JSON.stringify(version)}}}}})`
const world = async () => {
  const root = await realpath(await temporary.create("tend-public-load-")); roots.push(root)
  const stateDirectory = join(root, "state"), stationsRoot = join(root, "stations"), source = join(root, "authoring")
  for (const path of [stateDirectory, stationsRoot, source]) await mkdir(path, { mode: 0o700 })
  await writeFile(join(source, "tend.station.ts"), controller())
  await writeFile(join(source, "tend.view.tsx"), 'export default function View(){return <div>Loaded view</div>}')
  const input: StationLoadInput = { requestId: "request", source: { machine: "local", directory: source }, destinationName: "destination", operation: { kind: "create" } }
  const open = async (extra: Partial<Parameters<typeof createTestStationLoads>[0]> = {}, host?: (hosting: StationHost) => StationHost, agents = false) => {
    const runtime = createDaemonRuntime(); runtimes.push(runtime)
    const writer = await openStateWriter({ now: testClock({ startsAt: 1_000_000_000_000 }).now, scope: runtime.scope("writer"), stateDirectory })
    let loads!: ReturnType<typeof createTestStationLoads>
    const changes = createStationChangeLog({ scope: runtime.scope("services"), stateDirectory, clock: testClock({ startsAt: 0 }) })
    const hostingOptions = { changes,
      loadStation: (stationId: string, input: StationLoadInput, lease: never, actor?: never) => loads.load({ kind: "station", stationId, ...(actor === undefined ? {} : { actor }) }, input, lease) }
    const agentWorld = agents
      ? await bootTestHosting({ runtime, writer, stationsRoot: extra.stationsRoot ?? stationsRoot, stateDirectory, socketPath: join(root, "agents.sock"), hosting: hostingOptions as never })
      : undefined
    const hosting = agentWorld?.host ?? startTestHosting({ runtime, writer, stationsRoot: extra.stationsRoot ?? stationsRoot, stateDirectory, ...hostingOptions } as never)
    runtime.own(() => hosting.stop())
    loads = createTestStationLoads({ runtime, stateDirectory, stationsRoot, hosting: host?.(hosting) ?? hosting, changes, ...extra })
    await reconcileDaemonBeforeServing({ sourcePublications: loads, hosting, remoteHosting: undefined,
      sessions: { pollOnce: async () => {}, startPolling() {} } })
    return { runtime, writer, hosting, loads, changes, sessions: agentWorld?.sessions }
  }
  return { root, source, stateDirectory, stationsRoot, input, open }
}

const replacementWorld = async (options: Partial<Parameters<typeof createTestStationLoads>[0]> = {}) => {
  const setup = await world(), owner = await setup.open(options)
  const original = await owner.loads.load(user, setup.input)
  await writeFile(join(setup.source, "tend.station.ts"), controller("loaded", "replacement"))
  const input = { ...setup.input, requestId: "replacement", change, operation: {
    kind: "replace", expectedStationId: original.stationId, expectedSourceDigest: original.sourceDigest,
  } } satisfies StationLoadInput
  return { setup, owner, original, input }
}

test("stations.load replaces local source with a usable generation and replays its historical receipt after later replacement", async () => {
  const { setup, owner, original, input } = await replacementWorld()
  const replaced = await owner.loads.load(user, input)
  expect(replaced).toMatchObject({ requestId: "replacement", stationId: "loaded", destinationName: "destination", viewStatus: "built", activation: { machine: "local" } })
  expect(replaced.sourceDigest).not.toBe(original.sourceDigest)
  expect(await owner.hosting.invokeAction("loaded", "version", {})).toBe("replacement")
  await writeFile(join(setup.source, "tend.station.ts"), controller("successor", "later"))
  const laterInput: StationLoadInput = { ...input, requestId: "later", change, operation: {
    kind: "replace", expectedStationId: replaced.stationId, expectedSourceDigest: replaced.sourceDigest,
  } }
  const later = await owner.loads.load(user, laterInput)
  expect(later.stationId).toBe("successor")
  await rm(setup.source, { recursive: true })
  expect(await owner.loads.load(user, input)).toEqual(replaced)
  expect(await owner.loads.load(user, setup.input)).toEqual(original)
  expect(await owner.hosting.invokeAction("successor", "version", {})).toBe("later")
  await owner.runtime.dispose()
  const next = await setup.open()
  expect(await next.loads.load(user, input)).toEqual(replaced)
  expect(await next.loads.load(user, laterInput)).toEqual(later)
  expect(await next.hosting.invokeAction("successor", "version", {})).toBe("later")
}, 30_000)

test("a replacement whose station pairs settings.ts with its settings.json lands, locally and from a remote publication (WC-13)", async () => {
  const pairedStation = async (source: string, version: string) => {
    await writeFile(join(source, "settings.ts"), `export const version = ${JSON.stringify(version)}`)
    await writeFile(join(source, "settings.json"), '{"login":"brian"}')
    await writeFile(join(source, "tend.station.ts"), controller("loaded", "unused").replace('import {defineStation,local} from "tend";', 'import {defineStation,local} from "tend";\nimport {version} from "./settings";').replace('return "unused"', "return version"))
  }
  const setup = await world(), authorityRuntime = createDaemonRuntime(); runtimes.push(authorityRuntime)
  const authority = await openSourcePublicationAuthority({ runtime: authorityRuntime, stateDirectory: setup.stateDirectory, machineId: "local" })
  const provision = await authority.issue("brian@dev.internal", "author", "a".repeat(64))
  const owner = await setup.open({ verifyPublication: authority.verify })
  const original = await owner.loads.load(user, setup.input)

  await pairedStation(setup.source, "local replacement")
  const replaced = await owner.loads.load(user, { ...setup.input, requestId: "replacement", change, operation: {
    kind: "replace", expectedStationId: original.stationId, expectedSourceDigest: original.sourceDigest,
  } })
  expect(replaced).toMatchObject({ requestId: "replacement", stationId: "loaded", activation: { machine: "local" } })
  expect(await owner.hosting.invokeAction("loaded", "version", {})).toBe("local replacement")

  await pairedStation(setup.source, "remote replacement")
  const capture = await captureDirectory(setup.source)
  const published = { ...setup.input, requestId: "published-replacement",
    change: { ...change, author: { kind: "session" as const, id: "worker-1", machine: "brian@dev.internal" } },
    source: { machine: "brian@dev.internal", directory: "/remote/workers", expectedManifest: capture.manifest },
    operation: { kind: "replace", expectedStationId: replaced.stationId, expectedSourceDigest: replaced.sourceDigest } } satisfies PublicationInput
  const receipt = await owner.loads.loadPublication("brian@dev.internal", createPublicationRequest(provision.grant, published, capture), capture)
  expect(receipt).toMatchObject({ requestId: "published-replacement", stationId: "loaded", sourceDigest: capture.sourceDigest })
  expect(await owner.hosting.invokeAction("loaded", "version", {})).toBe("remote replacement")
}, 30_000)

test("the shipped Workers takes a one-line README replacement, locally and published from the devbox (WC-13's literal case)", async () => {
  const setup = await world(), authorityRuntime = createDaemonRuntime(); runtimes.push(authorityRuntime)
  const resource = join(setup.root, "resource")
  await writeStationSourceBundle(join(import.meta.dir, "../../../.."), resource)
  const source = join(resource, "native", "workers")
  privateStateHome(join(setup.root, "xdg-state"))
  const authority = await openSourcePublicationAuthority({ runtime: authorityRuntime, stateDirectory: setup.stateDirectory, machineId: "local" })
  const provision = await authority.issue("brian@dev.internal", "author", "a".repeat(64))
  const owner = await setup.open({ verifyPublication: authority.verify })
  const created = { requestId: "workers", source: { machine: "local", directory: source }, destinationName: "workers", operation: { kind: "create" } } satisfies StationLoadInput
  const original = await owner.loads.load(user, created)
  expect(original).toMatchObject({ stationId: "workers", activation: { machine: "local" } })

  await appendFile(join(source, "README.md"), "\nA line a local Worker staged.\n")
  const local = await owner.loads.load(user, { ...created, requestId: "workers-local-readme", change, operation: {
    kind: "replace", expectedStationId: original.stationId, expectedSourceDigest: original.sourceDigest,
  } })
  expect(local).toMatchObject({ requestId: "workers-local-readme", stationId: "workers", activation: { machine: "local" } })
  expect(local.sourceDigest).not.toBe(original.sourceDigest)

  await appendFile(join(source, "README.md"), "\nA line the devbox Worker staged.\n")
  const capture = await captureDirectory(source)
  const published = { ...created, requestId: "workers-devbox-readme",
    change: { ...change, author: { kind: "session" as const, id: "worker-1", machine: "brian@dev.internal" } },
    source: { machine: "brian@dev.internal", directory: "/remote/workers", expectedManifest: capture.manifest },
    operation: { kind: "replace", expectedStationId: local.stationId, expectedSourceDigest: local.sourceDigest } } satisfies PublicationInput
  const remote = await owner.loads.loadPublication("brian@dev.internal", createPublicationRequest(provision.grant, published, capture), capture)
  expect(remote).toMatchObject({ requestId: "workers-devbox-readme", stationId: "workers", sourceDigest: capture.sourceDigest })
}, 60_000)

test("stations.source reads the digest a replacement then accepts, names the destination, and refuses a tree the owner cannot publish", async () => {
  const { setup, owner, original } = await replacementWorld()
  const read = await owner.loads.source({ stationId: "loaded" })
  expect(read).toEqual({ stationId: "loaded", destinationName: "destination", sourceDigest: original.sourceDigest,
    manifest: { version: 1, files: expect.arrayContaining([expect.objectContaining({ path: "tend.station.ts" }), expect.objectContaining({ path: "tend.view.tsx" })]) } })
  const withFiles = await owner.loads.source({ stationId: "loaded", files: true })
  expect(withFiles.files!.map(file => file.path).sort()).toEqual(["tend.station.ts", "tend.view.tsx"])
  expect(Buffer.from(withFiles.files!.find(file => file.path === "tend.view.tsx")!.contents, "base64").toString()).toContain("Loaded view")
  expect((await owner.loads.source({ stationId: "loaded", files: false })).files).toBeUndefined()
  const replaced = await owner.loads.load(user, { ...setup.input, requestId: "from-read", change, operation: {
    kind: "replace", expectedStationId: read.stationId, expectedSourceDigest: read.sourceDigest } })
  expect((await owner.loads.source({ stationId: "loaded" })).sourceDigest).toBe(replaced.sourceDigest)
  await expect(owner.loads.source({ stationId: "nobody" })).rejects.toThrow('The source of station "nobody" cannot be read: no running station "nobody".')
  await expect(owner.loads.source({ stationId: "not an id!" })).rejects.toThrow()
  await symlink(setup.source, join(setup.stationsRoot, "destination", "lib"))
  await expect(owner.loads.source({ stationId: "loaded" })).rejects.toThrow(/cannot be read: the source at .*destination is not publishable: /)
}, 30_000)

test("stations.load accepts an identical replacement without exchanging the source or restarting its controller", async () => {
  const setup = await world()
  await writeFile(join(setup.source, "tend.station.ts"), controller().replace("export default", "let calls = 0; export default").replace('return "loaded"', "return ++calls"))
  const owner = await setup.open(), original = await owner.loads.load(user, setup.input)
  expect(await owner.hosting.invokeAction("loaded", "version", {})).toBe(1)
  const canonical = join(setup.stationsRoot, setup.input.destinationName), identity = await lstat(canonical)
  const input: StationLoadInput = { ...setup.input, requestId: "identical", change, operation: {
    kind: "replace", expectedStationId: original.stationId, expectedSourceDigest: original.sourceDigest,
  } }
  const receipt = await owner.loads.load(user, input)
  expect(receipt.activation.fingerprint).toBe(original.activation.fingerprint)
  expect((await lstat(canonical)).ino).toBe(identity.ino)
  expect(await owner.hosting.invokeAction("loaded", "version", {})).toBe(2)
  expect(await owner.loads.load(user, input)).toEqual(receipt)
}, 30_000)

test("stations.load binds both replacement expectations before recapture and across restart", async () => {
  const { setup, owner, input } = await replacementWorld()
  const receipt = await owner.loads.load(user, input)
  await rm(setup.source, { recursive: true })
  const changed = [
    { kind: "replace" as const, expectedStationId: "another", expectedSourceDigest: input.operation.expectedSourceDigest },
    { kind: "replace" as const, expectedStationId: "loaded", expectedSourceDigest: "f".repeat(64) },
    { kind: "create" as const },
  ]
  const { change: _, ...bare } = input
  const changedInputs = changed.map(operation => (operation.kind === "create" ? { ...bare, operation } : { ...input, operation }))
  for (const changedInput of changedInputs) await expect(owner.loads.load(user, changedInput)).rejects.toThrow("different input")
  await expect(owner.loads.load(user, { ...input, change: { subject: "Another subject" } })).rejects.toThrow("different input")
  await owner.runtime.dispose()
  const next = await setup.open()
  for (const changedInput of changedInputs) await expect(next.loads.load(user, changedInput)).rejects.toThrow("different input")
  expect(await next.loads.load(user, input)).toEqual(receipt)
}, 30_000)

test.each(["old identity", "old digest", "controller", "view"] as const)("stations.load replacement refuses invalid %s while keeping the old source and action usable", async failure => {
  const { setup, owner, input } = await replacementWorld()
  const canonical = join(setup.stationsRoot, setup.input.destinationName), original = await readFile(join(canonical, "tend.station.ts"), "utf8")
  const identity = await lstat(canonical)
  if (failure === "old identity") input.operation.expectedStationId = "unrelated"
  if (failure === "old digest") input.operation.expectedSourceDigest = "a".repeat(64)
  if (failure === "controller") await writeFile(join(setup.source, "tend.station.ts"), "export default defineStation({ starterBoard: \"blank\", childRoles: [], ")
  if (failure === "view") await writeFile(join(setup.source, "tend.view.tsx"), "export default function View(){return <div>}")
  const refused = await owner.loads.load(user, input).then(() => undefined, error => error)
  expect(refused).toBeInstanceOf(Error)
  if (failure === "controller") { expect(refused).toBeInstanceOf(StationLoadRefusedError); expect((refused as Error).message).toContain("The source does not build:") }
  else if (failure === "view") expect(refused).toBeInstanceOf(StationLoadPendingError)
  else expect(refused).not.toBeInstanceOf(StationLoadPendingError)
  expect(await owner.hosting.invokeAction("loaded", "version", {})).toBe("loaded")
  expect(await readFile(join(canonical, "tend.station.ts"), "utf8")).toBe(original)
  expect((await lstat(canonical)).ino).toBe(identity.ino)
}, 30_000)

test.each([
  ["replacement-intent", "after"],
  ["replacement-exchanged", "before"],
  ["replacement-completed", "before"],
] as const)("stations.load resumes replacement after %s fails %s durability without reading source again", async (phase, timing) => {
  let fail = true
  const { setup, owner, input } = await replacementWorld({ write: async (path, contents, mode) => {
    if (fail && JSON.parse(contents).phase === phase) {
      fail = false
      if (timing === "after") await writeOwnerFile(path, contents, mode)
      throw new Error("replacement receipt interrupted")
    }
    return writeOwnerFile(path, contents, mode)
  } })
  const captured = await readFile(join(setup.source, "tend.station.ts"), "utf8")
  await expect(owner.loads.load(user, input)).rejects.toBeInstanceOf(StationLoadPendingError)
  expect(await owner.hosting.invokeAction("loaded", "version", {})).toBe(phase === "replacement-intent" ? "loaded" : "replacement")
  const acceptedRevision = owner.writer.current().revision
  const canonical = join(setup.stationsRoot, setup.input.destinationName), identity = await lstat(canonical)
  await owner.runtime.dispose()
  await rm(setup.source, { recursive: true })
  const next = await setup.open()
  await expect(next.hosting.invokeAction("loaded", "version", {})).rejects.toThrow()
  const receipt = await next.loads.load(user, input)
  expect(await next.hosting.invokeAction("loaded", "version", {})).toBe("replacement")
  expect(await readFile(join(canonical, "tend.station.ts"), "utf8")).toBe(captured)
  if (phase !== "replacement-intent") {
    expect(receipt.activation.revision).toBe(acceptedRevision)
    expect((await lstat(canonical)).ino).toBe(identity.ino)
  }
  const { readStationPin } = await import("./station-pin")
  const pin = await readStationPin({ stateDirectory: setup.stateDirectory, directoryName: input.destinationName })
  expect("pin" in pin && pin.pin.fingerprint).toBe(receipt.activation.fingerprint)
  expect(await next.loads.load(user, input)).toEqual(receipt)
}, 30_000)

test("stations.load repairs a rejected replacement pin write on restart before returning the retained receipt", async () => {
  let blocked = false
  const setup = await world(), pins = join(setup.stateDirectory, "station-pins"), saved = `${pins}-saved`
  const owner = await setup.open({ write: async (path, contents, mode) => {
    await writeOwnerFile(path, contents, mode)
    if (JSON.parse(contents).phase === "replacement-intent" && !blocked) {
      blocked = true
      await rename(pins, saved)
      await writeFile(pins, "pin directory unavailable")
    }
  } })
  const original = await owner.loads.load(user, setup.input)
  await writeFile(join(setup.source, "tend.station.ts"), controller("loaded", "replacement"))
  const input: StationLoadInput = { ...setup.input, requestId: "replacement", change, operation: {
    kind: "replace", expectedStationId: original.stationId, expectedSourceDigest: original.sourceDigest,
  } }
  try { await expect(owner.loads.load(user, input)).rejects.toBeInstanceOf(StationLoadPendingError) }
  finally { if (blocked) { await rm(pins); await rename(saved, pins) } }
  expect(await owner.hosting.invokeAction("loaded", "version", {})).toBe("replacement")
  const acceptedRevision = owner.writer.current().revision
  await owner.runtime.dispose(); await rm(setup.source, { recursive: true })
  const next = await setup.open(), receipt = await next.loads.load(user, input)
  expect(receipt.activation.revision).toBe(acceptedRevision)
  expect(await next.hosting.invokeAction("loaded", "version", {})).toBe("replacement")
  const { readStationPin } = await import("./station-pin")
  const pin = await readStationPin({ stateDirectory: setup.stateDirectory, directoryName: input.destinationName })
  expect("pin" in pin && pin.pin.fingerprint).toBe(receipt.activation.fingerprint)
}, 30_000)

test("stations.load shares one busy slot and retained capacity between create and replacement", async () => {
  const entered = Promise.withResolvers<void>(), release = Promise.withResolvers<void>()
  const { setup, owner, input } = await replacementWorld({ limits: { records: 2 }, write: async (path, contents, mode) => {
    if (JSON.parse(contents).phase === "replacement-intent") { entered.resolve(); await release.promise }
    return writeOwnerFile(path, contents, mode)
  } })
  const replacing = owner.loads.load(user, input)
  await entered.promise
  const third: StationLoadInput = { ...setup.input, requestId: "third", source: { machine: "local", directory: join(setup.root, "missing") } }
  try {
    await expect(owner.loads.load(user, third)).rejects.toThrow("busy")
    await expect(owner.loads.load(user, input)).rejects.toThrow("busy")
  } finally { release.resolve() }
  const receipt = await replacing
  await expect(owner.loads.load(user, third)).rejects.toThrow("capacity")
  expect(await readdir(join(setup.stateDirectory, "station-loads"))).toHaveLength(2)
  await owner.runtime.dispose()
  const next = await setup.open({ limits: { records: 2 } })
  expect(await next.loads.load(user, input)).toEqual(receipt)
  await expect(next.loads.load(user, third)).rejects.toThrow("capacity")
}, 30_000)

test("an agent-facing authored action can replace itself, return its receipt, and keep its old handle until it returns", async () => {
  const setup = await world()
  await writeFile(join(setup.source, "tend.station.ts"), controller().replace('input:{},async run(){return "loaded"}', `input:{directory:{type:"string"},digest:{type:"string"}},async run(tend,input){
    const receipt=await tend.stations.load({requestId:"self-replace",source:{machine:"local",directory:input.directory},destinationName:"destination",operation:{kind:"replace",expectedStationId:"loaded",expectedSourceDigest:input.digest},change:{subject:"Rewrite the controller",body:"Why: the test replaces the running source.\\nTested: bun test station-load.test.ts"}});
    let revoked=false;try{await tend.draw({stale:true})}catch{revoked=true}return {receipt,revoked}
  }`))
  const source = await readFile(join(setup.source, "tend.station.ts"), "utf8")
  await writeFile(join(setup.source, "tend.station.ts"), source.replace("machine:local({terminal}),", 'machine:local({terminal}),sessionCapabilities:{forSession(){return [{resources:["@action"],operations:["actions.loaded.version"]}]}},'))
  const owner = await setup.open({}, undefined, true), original = await owner.loads.load(user, setup.input)
  const { id: agentSession } = await owner.sessions!.verbsFor("loaded").spawn({ displayName: "Worker", launch: { executable: "sh" } })
  await writeFile(join(setup.source, "tend.station.ts"), controller("loaded", "replacement"))
  const answer = await owner.hosting.invokeAction("loaded", "version", { directory: setup.source, digest: original.sourceDigest }, { sessionId: agentSession, stationId: "loaded", callsign: "far-otter" }) as {
    receipt: StationLoadReceipt; revoked: boolean
  }
  expect(answer.revoked).toBe(false)
  expect(answer.receipt.requestId).toBe("self-replace")
  expect(await owner.hosting.invokeAction("loaded", "version", {})).toBe("replacement")
  expect(owner.writer.current().stations[0]?.draw).toEqual({ stale: true })
  const input: StationLoadInput = { ...setup.input, requestId: "self-replace", change, operation: {
    kind: "replace", expectedStationId: original.stationId, expectedSourceDigest: original.sourceDigest,
  } }
  await expect(owner.loads.load({ kind: "station", stationId: "another" }, input, live)).rejects.toThrow("another station")
  expect(await owner.loads.load(user, input)).toEqual(answer.receipt)
  expect(answer.receipt.change).toMatchObject({ requestId: "self-replace", stationId: "loaded", author: { kind: "session", id: agentSession, machine: "local" },
    subject: "Rewrite the controller", from: original.sourceDigest, to: answer.receipt.sourceDigest, files: { changed: ["tend.station.ts"] } })
}, 30_000)

test("a replacement leaves a git-styled record: stations.history answers it newest first with the author, digests, file delta and message, and a Reload from disk records the user", async () => {
  const { setup, owner, original, input } = await replacementWorld()
  const { change: _, ...withoutChange } = input
  await expect(owner.loads.load(user, withoutChange)).rejects.toThrow(/change message/)
  expect(await answerStationHistory(owner.changes, { stationId: "loaded" })).toEqual({ stationId: "loaded", changes: [] })
  const replaced = await owner.loads.load(user, input)
  const entry = { at: expect.any(String), requestId: "replacement", stationId: "loaded", from: original.sourceDigest, to: replaced.sourceDigest,
    files: { added: [], changed: ["tend.station.ts"], removed: [], omitted: 0 }, author: { kind: "user" as const }, subject: change.subject, body: change.body }
  expect(replaced.change).toEqual(entry)
  expect(await answerStationHistory(owner.changes, { stationId: "loaded" })).toEqual({ stationId: "loaded", changes: [entry] })
  expect((await owner.loads.source({ stationId: "loaded" })).latestChange).toEqual(entry)
  expect(await owner.loads.load(user, input)).toEqual(replaced)
  await writeFile(join(setup.stationsRoot, "destination", "notes.md"), "reloaded by hand\n")
  await writeFile(join(setup.stationsRoot, "destination", "tend.station.ts"), controller("loaded", "reloaded"))
  await owner.hosting.tick()
  await owner.hosting.reload("loaded")
  expect(await owner.hosting.invokeAction("loaded", "version", {})).toBe("reloaded")
  const history = await answerStationHistory(owner.changes, { stationId: "loaded" })
  expect(history.changes.map(({ requestId, ...rest }) => ({ ...rest, requestId: requestId.replace(/^reload-.*/, "reload") }))).toEqual([
    { ...entry, requestId: "reload", from: replaced.sourceDigest, to: expect.stringMatching(/^[0-9a-f]{64}$/), author: { kind: "user" }, subject: "Reloaded from disk", body: "",
      files: { added: ["notes.md"], changed: ["tend.station.ts"], removed: [], omitted: 0 } },
    entry,
  ])
  expect(history.changes[0]!.to).not.toBe(replaced.sourceDigest)
  expect((await answerStationHistory(owner.changes, { stationId: "loaded", limit: 1 })).changes).toHaveLength(1)
  await owner.runtime.dispose()
  const next = await setup.open()
  expect((await answerStationHistory(next.changes, { stationId: "loaded" })).changes).toHaveLength(2)
  const subtree = { sourceDigest: "c".repeat(64), manifest: { version: 1 as const, files: [] } }
  await next.changes.record({ stationId: "loaded", requestId: "carried-into-a-slot", author: { kind: "user" }, subject: "Keep a carried file", body: "",
    carried: { slot: "setup", path: "pi", from: "/Users/brian/setup" }, from: subtree, to: { ...subtree, sourceDigest: "d".repeat(64) } })
  expect((await next.loads.source({ stationId: "loaded" })).latestChange).toEqual(history.changes[0])
}, 30_000)

test("a replacement admitted before change messages existed still opens the load service: its journal decodes without a change and the request replays", async () => {
  const { setup, owner, input } = await replacementWorld()
  const replaced = await owner.loads.load(user, input)
  await owner.runtime.dispose()
  const journal = join(setup.stateDirectory, "station-loads", createHash("sha256").update(JSON.stringify(input.requestId)).digest("hex"), "journal")
  const names = await readdir(journal)
  const admissionName = names.find(name => name.startsWith("admission-"))!, progressName = names.find(name => name.startsWith("progress-"))!
  const admitted = JSON.parse(await readFile(join(journal, admissionName), "utf8"))
  expect(admitted.input.change).toBeDefined()
  const { change: _, ...before } = admitted.input
  const inputDigest = createHash("sha256").update(JSON.stringify(before)).digest("hex")
  await writeFile(join(journal, admissionName), JSON.stringify({ ...admitted, input: before, inputDigest }))
  const progress = JSON.parse(await readFile(join(journal, progressName), "utf8"))
  await writeFile(join(journal, progressName), JSON.stringify({ ...progress, inputDigest }))
  await rm(join(setup.stateDirectory, "station-changes"), { recursive: true })
  const next = await setup.open()
  expect(await next.hosting.invokeAction("loaded", "version", {})).toBe("replacement")
  const { change: __, ...receipt } = replaced
  expect(await next.loads.load(user, input)).toEqual(receipt)
  expect(await answerStationHistory(next.changes, { stationId: "loaded" })).toEqual({ stationId: "loaded", changes: [] })
}, 30_000)

test("stations.load activates local source and replays before recapture even after restart", async () => {
  const setup = await world(), first = await setup.open()
  const receipt = await first.loads.load(user, setup.input)
  expect(receipt).toMatchObject({ requestId: "request", stationId: "loaded", destinationName: "destination", activation: { machine: "local" }, viewStatus: "built" })
  expect(await first.hosting.invokeAction("loaded", "version", {})).toBe("loaded")
  await rm(setup.source, { recursive: true })
  expect(await first.loads.load(user, setup.input)).toEqual(receipt)
  await first.runtime.dispose()
  const next = await setup.open()
  expect(await next.loads.load(user, setup.input)).toEqual(receipt)
  await expect(next.loads.load(user, { ...setup.input, destinationName: "different" })).rejects.toThrow("different input")
})

test("a configured ancestor alias loads into canonical destination authority and replays after restart", async () => {
  const setup = await world()
  const alias = join(setup.root, "configured-alias")
  await symlink(setup.root, alias)
  const options = { stationsRoot: join(alias, "stations"), stateDirectory: join(alias, "state") }
  const first = await setup.open(options)
  await expect(first.loads.load(user, { ...setup.input, source: { machine: "local", directory: join(alias, "authoring") } })).rejects.toThrow()
  const receipt = await first.loads.load(user, setup.input)
  expect(receipt).toMatchObject({ requestId: "request", stationId: "loaded", destinationName: "destination", activation: { machine: "local" }, viewStatus: "built" })
  expect(await first.hosting.invokeAction("loaded", "version", {})).toBe("loaded")
  const [folder] = await readdir(join(setup.stateDirectory, "station-loads"))
  const [summary] = await readStationSourceJournalAdmissions(join(setup.stateDirectory, "station-loads", folder!, "journal"))
  const destination = await lstat(setup.stationsRoot, { bigint: true })
  expect(summary!.admission.authority.destinationRoot).toEqual({ directory: setup.stationsRoot, identity: { device: destination.dev.toString(), inode: destination.ino.toString() } })
  expect(summary!.admission.authority.sourceRoot).toBe(setup.source)
  await first.runtime.dispose()
  await rm(setup.source, { recursive: true })
  const next = await setup.open(options)
  expect(await next.loads.load(user, setup.input)).toEqual(receipt)
})

test("a configured ancestor alias cannot hide a symlinked private inventory", async () => {
  const setup = await world()
  const alias = join(setup.root, "configured-alias"), inventory = join(setup.root, "elsewhere")
  await symlink(setup.root, alias)
  await mkdir(inventory, { mode: 0o700 })
  await symlink(inventory, join(setup.stateDirectory, "station-loads"))
  await expect(setup.open({ stateDirectory: join(alias, "state") })).rejects.toThrow("not private")
  expect(await readdir(inventory)).toEqual([])
})

test("retargeting a configured destination alias after startup refuses publication", async () => {
  const setup = await world(), alias = join(setup.root, "configured-alias"), other = join(setup.root, "other")
  await symlink(setup.root, alias)
  await mkdir(join(other, "stations"), { recursive: true })
  const owner = await setup.open({ stationsRoot: join(alias, "stations"), capture: async path => {
    const fs = openStationSourceFilesystem(), directory = fs.openRoot(path)
    try {
      const source = fs.inspectTree(directory).source
      await rm(alias); await symlink(other, alias)
      return source
    } finally { directory.close(); fs.close() }
  } })
  await expect(owner.loads.load(user, setup.input)).rejects.toThrow("destination parent changed")
  expect(owner.writer.current().stations).toEqual([])
  expect(await readdir(join(other, "stations"))).toEqual([])
  expect(existsSync(join(setup.stationsRoot, "destination"))).toBe(false)
})

test("retargeting a configured alias during publication cannot accept an identical tree under another root", async () => {
  const setup = await world(), alias = join(setup.root, "configured-alias"), other = join(setup.root, "other")
  await symlink(setup.root, alias)
  await mkdir(join(other, "stations"), { recursive: true })
  let retargeted = false
  const owner = await setup.open({ stationsRoot: join(alias, "stations"), write: async (path, contents, mode) => {
    await writeOwnerFile(path, contents, mode)
    if (JSON.parse(contents).phase === "published" && !retargeted) {
      await cp(join(setup.stationsRoot, "destination"), join(other, "stations", "destination"), { recursive: true })
      await rm(alias); await symlink(other, alias)
      retargeted = true
    }
  } })
  await expect(owner.loads.load(user, setup.input)).rejects.toThrow("destination parent changed")
  expect(retargeted).toBe(true)
  expect(owner.writer.current().stations).toEqual([])
  await expect(owner.hosting.invokeAction("loaded", "version", {})).rejects.toThrow()
  expect(await readFile(join(other, "stations", "destination", "tend.station.ts"), "utf8")).toBe(await readFile(join(setup.stationsRoot, "destination", "tend.station.ts"), "utf8"))
})

test("stations.load binds a global request ID to its station origin while the user can recover it", async () => {
  const setup = await world(), owner = await setup.open()
  const receipt = await owner.loads.load(station, setup.input, live)
  await expect(owner.loads.load({ kind: "station", stationId: "other" }, setup.input, live)).rejects.toThrow("another station")
  expect(await owner.loads.load(user, setup.input)).toEqual(receipt)
  await expect(owner.loads.load(user, { ...setup.input, source: { ...setup.input.source, directory: join(setup.root, "does-not-exist") } })).rejects.toThrow("different input")
  await expect(owner.loads.load({ kind: "agent" } as never, setup.input)).rejects.toThrow("trusted station")
})

test("stations.load applies one admission budget across distinct source scopes and restart", async () => {
  const setup = await world()
  const options = { limits: { records: 2 }, prepare: async () => { throw new Error("preparation pending") } }
  const owner = await setup.open(options)
  await expect(owner.loads.load(station, setup.input, live)).rejects.toBeInstanceOf(StationLoadPendingError)
  const other = join(setup.root, "other-source"); await mkdir(other); await writeFile(join(other, "tend.station.ts"), controller("other"))
  await expect(owner.loads.load(user, { ...setup.input, requestId: "second", source: { machine: "local", directory: other }, destinationName: "second" })).rejects.toBeInstanceOf(StationLoadPendingError)
  await owner.runtime.dispose()
  const next = await setup.open(options)
  await expect(next.loads.load(user, { ...setup.input, requestId: "third", source: { machine: "local", directory: join(setup.root, "missing") } })).rejects.toThrow("capacity")
})

test("stations.load requires replacement expectations and refuses remote source before source access", async () => {
  const setup = await world(), owner = await setup.open()
  const missing = { ...setup.input.source, directory: join(setup.root, "missing") }
  for (const operation of [
    { kind: "replace" },
    { kind: "replace", expectedStationId: "loaded" },
    { kind: "replace", expectedSourceDigest: "a".repeat(64) },
  ]) await expect(owner.loads.load(user, { ...setup.input, source: missing, change, operation } as StationLoadInput)).rejects.toThrow("requires expectedStationId and expectedSourceDigest")
  await expect(owner.loads.load(user, { ...setup.input, source: missing, change, operation: { kind: "replace", expectedStationId: "_invalid", expectedSourceDigest: "a".repeat(64) } })).rejects.toThrow("expectedStationId")
  await expect(owner.loads.load(user, { ...setup.input, source: { ...missing, machine: "remote@example" } })).rejects.toThrow("Remote")
  expect(owner.writer.current().stations).toEqual([])
  expect(await readdir(join(setup.stateDirectory, "station-loads"))).toEqual([])
})

for (const bound of ["decodedBytes", "totalAdmissionBytes"] as const) test(`stations.load counts ${bound} across admissions and restart`, async () => {
  const setup = await world(), first = await setup.open()
  const receipt = await first.loads.load(user, setup.input)
  const [folder] = await readdir(join(setup.stateDirectory, "station-loads"))
  const [summary] = await readStationSourceJournalAdmissions(join(setup.stateDirectory, "station-loads", folder!, "journal"))
  await first.runtime.dispose()
  const next = await setup.open({ limits: { [bound]: bound === "decodedBytes" ? summary!.decodedBytes : summary!.encodedBytes } })
  expect(await next.loads.load(user, setup.input)).toEqual(receipt)
  await expect(next.loads.load(user, { ...setup.input, requestId: "next", destinationName: "next" })).rejects.toThrow("capacity")
  expect(await readdir(join(setup.stateDirectory, "station-loads"))).toEqual([folder!])
})

test("a station retiring during capture cannot admit a load", async () => {
  const setup = await world(), entered = Promise.withResolvers<void>(), release = Promise.withResolvers<void>()
  let retired = false
  const owner = await setup.open({ capture: async path => {
    entered.resolve(); await release.promise
    const fs = openStationSourceFilesystem(), directory = fs.openRoot(path)
    try { return fs.inspectTree(directory).source } finally { directory.close(); fs.close() }
  } })
  const loading = owner.loads.load(station, setup.input, { assertLive() { if (retired) throw new Error("retired") } })
  await entered.promise; retired = true; release.resolve()
  await expect(loading).rejects.toThrow("retired")
  expect(await readdir(join(setup.stateDirectory, "station-loads"))).toEqual([])
  expect(owner.writer.current().stations).toEqual([])
})

test("an admitted load finishes after its station retires", async () => {
  const setup = await world(), entered = Promise.withResolvers<void>(), release = Promise.withResolvers<void>()
  let retired = false
  const owner = await setup.open({ write: async (path, contents, mode) => {
    if (JSON.parse(contents).phase === "published") { entered.resolve(); await release.promise }
    return writeOwnerFile(path, contents, mode)
  } })
  const loading = owner.loads.load(station, setup.input, { assertLive() { if (retired) throw new Error("retired") } })
  await entered.promise; retired = true; release.resolve()
  const receipt = await loading
  expect(receipt.stationId).toBe("loaded")
  expect(await owner.hosting.invokeAction("loaded", "version", {})).toBe("loaded")
  expect(await owner.loads.load(user, setup.input)).toEqual(receipt)
})

test("restart reserves a published load before discovery and resumes without its source", async () => {
  const setup = await world()
  const first = await setup.open({ write: async (path, contents, mode) => {
    if (JSON.parse(contents).phase === "completed") throw new Error("receipt disk unavailable")
    return writeOwnerFile(path, contents, mode)
  } })
  await expect(first.loads.load(user, setup.input)).rejects.toBeInstanceOf(StationLoadPendingError)
  await first.runtime.dispose(); await rm(setup.source, { recursive: true })
  const next = await setup.open()
  await expect(next.hosting.invokeAction("loaded", "version", {})).rejects.toThrow()
  const receipt = await next.loads.load(user, setup.input)
  expect(receipt.stationId).toBe("loaded")
  expect(await next.hosting.invokeAction("loaded", "version", {})).toBe("loaded")
})


test("an agent-facing authored action and user RPC share load receipts; direct agent calls are refused", async () => {
  const setup = await world()
  const author = join(setup.stationsRoot, "author"); await mkdir(author)
  await writeFile(join(author, "tend.station.ts"), controller("author", "loaded", true).replace('async run(){return "loaded"}', `async run(tend){return tend.stations.load(${JSON.stringify(setup.input)})}`))
  const owner = await setup.open({}, undefined, true)
  const { id: agentSession } = await owner.sessions!.verbsFor("author").spawn({ displayName: "Worker", launch: { executable: "sh" } })
  const receipt = await owner.hosting.invokeAction("author", "version", {}, { sessionId: agentSession, stationId: "author", callsign: "far-otter" })
  const socketPath = join(setup.root, "rpc.sock")
  const sessions = createSessionHost({ launchEnvironment: TEST_LAUNCH_ENVIRONMENT, randomId: TEST_IDS,  clock: testClock({ startsAt: 0 }), scope: owner.runtime.scope("services"), writer: owner.writer, socketPath })
  const procedures = buildProcedures({ sessions, agentToolInputs: hostedAgentToolInputs(sessions.toolSurfaceOf, owner.hosting.actionToolsRevision), sessionFiles: createSessionFiles({ io: nodeSessionFilesIo, folderOf: launchedFolderOf(sessions, process.cwd()) }), loadStation: input => owner.loads.load(user, input),
    drawStation: (id, draw) => owner.hosting.drawStation(id, draw), actionTools: audience => owner.hosting.actionTools(audience),
    releaseMachinePin: async () => {}, restartStation: async () => {}, sendStationHome: async () => {}, reloadStation: async () => ({ fingerprint: "unused", revision: 0 }) })
  const server = await startDaemonServer({ attachmentBackend: NO_ATTACHMENTS, randomId: TEST_IDS,  clock: testClock({ startsAt: 0 }), scope: owner.runtime.scope("services"), writer: owner.writer, socketPath, procedures,
    resolveAgent: token => token === "a".repeat(32) ? { sessionId: "agent-session", stationId: "author", callsign: "called-agent-session" } : undefined })
  owner.runtime.own(() => server.stop())
  const call = (token?: string) => fetch("http://tend.local/v1/rpc/stations.load", { unix: socketPath, method: "POST",
    headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify(setup.input) })
  const recovered = await call()
  expect(recovered.status).toBe(200)
  expect(await recovered.json()).toEqual(receipt)
  const denied = await call("a".repeat(32))
  expect(denied.status).toBe(400)
  expect(await denied.text()).toContain("cannot reach")
  const tools = await procedures["tools"]!({}, { caller: { kind: "agent", sessionId: "agent-session", stationId: "author" } } as never) as { tools: { name: string }[] }
  expect(JSON.stringify(tools)).not.toContain('"stations.load"')
}, 30_000)


test("stations.load reports a failed view separately from a working activation", async () => {
  const setup = await world()
  await writeFile(join(setup.source, "tend.view.tsx"), 'export default function View(){return <div>}')
  const owner = await setup.open()
  expect((await owner.loads.load(user, setup.input)).viewStatus).toBe("failed")
  expect(await owner.hosting.invokeAction("loaded", "version", {})).toBe("loaded")
})


test.each(["create", "replace"] as const)("an RPC retry with the same invocation ID recovers a pending durable %s load", async operation => {
  const setup = await world()
  let failReceipt = true
  const owner = await setup.open({ write: async (path, contents, mode) => {
    if (JSON.parse(contents).phase === (operation === "create" ? "completed" : "replacement-completed") && failReceipt) { failReceipt = false; throw new Error("receipt disk unavailable") }
    return writeOwnerFile(path, contents, mode)
  } })
  let input = setup.input
  if (operation === "replace") {
    const original = await owner.loads.load(user, setup.input)
    await writeFile(join(setup.source, "tend.station.ts"), controller("loaded", "replacement"))
    input = { ...setup.input, requestId: "replacement", change, operation: {
      kind: "replace", expectedStationId: original.stationId, expectedSourceDigest: original.sourceDigest,
    } }
  }
  const socketPath = join(setup.root, "retry.sock")
  const sessions = createSessionHost({ launchEnvironment: TEST_LAUNCH_ENVIRONMENT, randomId: TEST_IDS,  clock: testClock({ startsAt: 0 }), scope: owner.runtime.scope("services"), writer: owner.writer, socketPath })
  const procedures = buildProcedures({ sessions, agentToolInputs: sessions.toolSurfaceOf, sessionFiles: createSessionFiles({ io: nodeSessionFilesIo, folderOf: launchedFolderOf(sessions, process.cwd()) }), loadStation: input => owner.loads.load(user, input),
    drawStation: async () => {}, actionTools: () => [], releaseMachinePin: async () => {}, restartStation: async () => {}, sendStationHome: async () => {},
    reloadStation: async () => ({ fingerprint: "unused", revision: 0 }) })
  const token = "a".repeat(32)
  const server = await startDaemonServer({ attachmentBackend: NO_ATTACHMENTS, randomId: TEST_IDS,  clock: testClock({ startsAt: 0 }), scope: owner.runtime.scope("services"), writer: owner.writer, socketPath, procedures,
    resolveAgent: supplied => supplied === token ? { sessionId: "agent-session", stationId: "loaded", callsign: "called-agent-session" } : undefined })
  owner.runtime.own(() => server.stop())
  const call = (authorization?: string) => fetch("http://tend.local/v1/rpc/stations.load", { unix: socketPath, method: "POST",
    headers: { "content-type": "application/json", ...(authorization ? { authorization: `Bearer ${authorization}` } : {}) }, body: JSON.stringify({ ...input, invocationId: "retry" }) })
  const denied = await call(token)
  expect(denied.status).toBe(400)
  expect(await denied.text()).toContain("cannot reach")
  const pending = await call()
  expect(pending.status).toBe(500)
  await pending.arrayBuffer()
  expect(owner.writer.current().invocations[JSON.stringify(["user", "retry"])]).toBeUndefined()
  await rm(setup.source, { recursive: true })
  const recovered = await call()
  expect(recovered.status).toBe(200)
  expect((await recovered.json()).stationId).toBe("loaded")
  expect(await owner.hosting.invokeAction("loaded", "version", {})).toBe(operation === "create" ? "loaded" : "replacement")
}, 30_000)


test("a tree that reaches outside itself is refused, not left pending: the view's alias import names the file and the reason, and the journal keeps no admission to retry", async () => {
  const setup = await world()
  await writeFile(join(setup.source, "tend.view.tsx"), 'import { Body } from "@ui/conversation-pi"\nexport default function View(){return <Body/>}')
  const owner = await setup.open()
  const refused = await owner.loads.load(user, setup.input).catch((error: unknown) => error)
  expect(refused).toBeInstanceOf(StationLoadRefusedError)
  expect((refused as StationLoadRefusedError).code).toBe("invalid-source")
  expect((refused as Error).message).toContain('The source does not build: The captured source cannot resolve "@ui/conversation-pi": only captured relative files and framework modules are available.')
  expect(await readdir(setup.stationsRoot)).toEqual([])
  expect(owner.writer.current().stations).toEqual([])
})

test("stations.load refuses SSH execution without publishing a canonical source", async () => {
  const setup = await world()
  await writeFile(join(setup.source, "tend.station.ts"), controller().replace('{defineStation,local}', '{defineStation,ssh}').replace('machine:local({terminal})', 'machine:ssh({host:"dev-brian",terminal})'))
  const owner = await setup.open()
  await expect(owner.loads.load(user, setup.input)).rejects.toThrow("Remote station execution")
  expect(await readdir(setup.stationsRoot)).toEqual([])
  expect(owner.writer.current().stations).toEqual([])
})


test("retirement during journal setup releases its owner for a same-process user retry", async () => {
  const setup = await world(), owner = await setup.open()
  const requestFolder = createHash("sha256").update(JSON.stringify(setup.input.requestId)).digest("hex")
  const stages = join(setup.stateDirectory, "station-loads", requestFolder, "stages")
  await expect(owner.loads.load(station, setup.input, { assertLive() {
    if (existsSync(stages)) throw new Error("activation retired during setup")
  } })).rejects.toThrow("activation retired during setup")
  expect(owner.writer.current().stations).toEqual([])
  const receipt = await owner.loads.load(user, setup.input)
  expect(receipt.stationId).toBe("loaded")
  expect(await owner.hosting.invokeAction("loaded", "version", {})).toBe("loaded")
})


const captureDirectory = async (path: string) => {
  const filesystem = openStationSourceFilesystem(), directory = filesystem.openRoot(path)
  try { return filesystem.inspectTree(directory).source } finally { directory.close(); filesystem.close() }
}

test.each([
  ["identity", "same-process"], ["digest", "same-process"], ["identity", "restart"], ["digest", "restart"],
] as const)("replacement preflight refuses %s before capture or admission and permits %s correction", async (mismatch, recovery) => {
  const setup = await world()
  let captures = 0
  const options = { capture: async (path: string) => { captures++; return captureDirectory(path) } }
  let owner = await setup.open(options)
  const original = await owner.loads.load(user, setup.input)
  await writeFile(join(setup.source, "tend.station.ts"), controller("loaded", "corrected"))
  captures = 0
  const input = { ...setup.input, requestId: "preflight", change, operation: {
    kind: "replace", expectedStationId: original.stationId, expectedSourceDigest: original.sourceDigest,
  } } satisfies StationLoadInput
  const bad = { ...input, source: { machine: "local" as const, directory: join(setup.root, "never-read") }, operation: { ...input.operation,
    ...(mismatch === "identity" ? { expectedStationId: "wrong" } : { expectedSourceDigest: "f".repeat(64) }),
  } }
  const inventory = await readdir(join(setup.stateDirectory, "station-loads"))
  const refused = await owner.loads.load(user, bad).then(() => undefined, error => error)
  expect(refused).toBeInstanceOf(Error)
  expect(refused).not.toBeInstanceOf(StationLoadPendingError)
  expect(captures).toBe(0)
  expect(await readdir(join(setup.stateDirectory, "station-loads"))).toEqual(inventory)
  const filesystem = openStationSourceFilesystem(), parent = filesystem.openRoot(setup.stationsRoot)
  try {
    const publicationOwner = owner.hosting.createSourcePublicationOwner()
    const handle = await owner.hosting.reserveSourcePublication(publicationOwner, {
      directoryName: input.destinationName, stationId: "loaded", expectedStationId: "loaded", requestKey: "a".repeat(64), parentIdentity: filesystem.identity(parent),
    })
    await owner.hosting.releaseSourcePublication(publicationOwner, handle)
  } finally { parent.close(); filesystem.close() }
  if (recovery === "restart") { await owner.runtime.dispose(); owner = await setup.open(options) }
  expect((await owner.loads.load(user, input)).requestId).toBe("preflight")
  expect(captures).toBe(1)
  expect(await owner.hosting.invokeAction("loaded", "version", {})).toBe("corrected")
}, 30_000)


test.each(["same-process", "restart"] as const)("a claim racing public preflight remains terminal through %s correction and replay", async recovery => {
  const setup = await world()
  let preflights = 0, captures = 0, race = true
  const options = { capture: async (path: string) => { captures++; return captureDirectory(path) } }
  const host = (hosting: StationHost): StationHost => ({ ...hosting, preflightReplacement: async input => {
    preflights++
    const answer = await hosting.preflightReplacement(input)
    if (race && answer.status === "ready") {
      race = false
      const competitor = join(setup.stationsRoot, "competitor")
      await mkdir(competitor)
      await writeFile(join(competitor, "tend.station.ts"), controller())
    }
    return answer
  } })
  let owner = await setup.open(options, host)
  const original = await owner.loads.load(user, setup.input)
  captures = 0
  await writeFile(join(setup.source, "tend.station.ts"), controller("loaded", "corrected"))
  const input = { ...setup.input, requestId: "raced", change, operation: {
    kind: "replace", expectedStationId: original.stationId, expectedSourceDigest: original.sourceDigest,
  } } satisfies StationLoadInput
  const refused = await owner.loads.load(user, input).then(() => undefined, error => error)
  expect(refused).toBeInstanceOf(Error)
  expect(refused).not.toBeInstanceOf(StationLoadPendingError)
  expect(refused.message).toContain("ownership")
  expect(captures).toBe(1)
  expect(preflights).toBe(1)
  expect(await readdir(join(setup.stateDirectory, "station-loads"))).toHaveLength(2)
  await rm(join(setup.stationsRoot, "competitor"), { recursive: true })
  if (recovery === "restart") { await owner.runtime.dispose(); owner = await setup.open(options, host) }
  await expect(owner.loads.load(user, input)).rejects.toThrow(refused.message)
  await expect(owner.loads.load(user, { ...input, operation: { ...input.operation, expectedStationId: "changed" } })).rejects.toThrow("different input")
  expect(captures).toBe(1)
  expect(preflights).toBe(1)
  const correctedInput = { ...input, requestId: "corrected" }
  const corrected = await owner.loads.load(user, correctedInput)
  expect(await owner.hosting.invokeAction("loaded", "version", {})).toBe("corrected")
  expect(captures).toBe(2)
  expect(preflights).toBe(2)
  await rm(setup.source, { recursive: true })
  await owner.runtime.dispose()
  const next = await setup.open(options, host)
  await expect(next.loads.load(user, input)).rejects.toThrow(refused.message)
  expect(await next.loads.load(user, correctedInput)).toEqual(corrected)
  expect(captures).toBe(2)
  expect(preflights).toBe(2)
}, 30_000)

test("retirement during replacement preflight refuses before capture and admission", async () => {
  const setup = await world()
  let retired = false, captures = 0
  const owner = await setup.open({ capture: async path => { captures++; return captureDirectory(path) } }, hosting => ({ ...hosting,
    preflightReplacement: async input => { const answer = await hosting.preflightReplacement(input); retired = true; return answer },
  }))
  const original = await owner.loads.load(user, setup.input)
  captures = 0
  const input = { ...setup.input, requestId: "retired", change, operation: {
    kind: "replace", expectedStationId: original.stationId, expectedSourceDigest: original.sourceDigest,
  } } satisfies StationLoadInput
  const inventory = await readdir(join(setup.stateDirectory, "station-loads"))
  await expect(owner.loads.load(station, input, { assertLive() { if (retired) throw new Error("retired during preflight") } })).rejects.toThrow("retired during preflight")
  expect(captures).toBe(0)
  expect(await readdir(join(setup.stateDirectory, "station-loads"))).toEqual(inventory)
}, 30_000)

test("load records bound to a stations root that is no longer configured never stop the daemon: completed ones stay history, an unfinished one is recorded abandoned, and nothing is deleted", async () => {
  let stall = false
  const { setup, owner, input } = await replacementWorld({ write: async (path, contents, mode) => {
    if (stall && JSON.parse(contents).phase === "prepared") throw new Error("progress disk unavailable")
    return writeOwnerFile(path, contents, mode)
  } })
  await owner.loads.load(user, input)
  stall = true
  const stuck = { ...setup.input, requestId: "stuck", destinationName: "stuck" }
  await expect(owner.loads.load(user, stuck)).rejects.toBeInstanceOf(StationLoadPendingError)
  await owner.runtime.dispose()
  const loads = join(setup.stateDirectory, "station-loads"), folders = await readdir(loads)
  expect(folders).toHaveLength(3)
  const moved = join(setup.root, "moved-stations")
  await rename(setup.stationsRoot, moved)
  await rm(setup.source, { recursive: true })

  const next = await setup.open({ stationsRoot: moved })
  expect(await next.hosting.invokeAction("loaded", "version", {})).toBe("replacement")
  await expect(next.loads.load(user, setup.input)).rejects.toThrow(`Station load request was admitted under ${setup.stationsRoot}, which is no longer the stations root; it is history.`)
  await expect(next.loads.load(user, input)).rejects.toBeInstanceOf(StationLoadRefusedError)
  await expect(next.loads.load(user, stuck)).rejects.toThrow("Station load stuck was abandoned: ")
  const abandoned = folders.filter(folder => existsSync(join(loads, folder, "abandoned.json")))
  expect(abandoned).toHaveLength(1)
  const record = JSON.parse(await readFile(join(loads, abandoned[0]!, "abandoned.json"), "utf8"))
  expect(record).toEqual({ version: 1, requestId: "stuck", phase: "admitted",
    reason: `admitted under ${setup.stationsRoot}, which is no longer the stations root (${moved}), and never completed` })
  for (const folder of folders) expect(await readStationSourceJournalAdmissions(join(loads, folder, "journal"))).toHaveLength(1)

  await mkdir(setup.source, { mode: 0o700 })
  await writeFile(join(setup.source, "tend.station.ts"), controller("fresh", "fresh"))
  const fresh = await next.loads.load(user, { ...setup.input, requestId: "fresh", destinationName: "fresh" })
  expect(fresh.stationId).toBe("fresh")
  await next.runtime.dispose()

  const again = await setup.open({ stationsRoot: moved })
  expect(await again.hosting.invokeAction("loaded", "version", {})).toBe("replacement")
  expect(await again.loads.load(user, { ...setup.input, requestId: "fresh", destinationName: "fresh" })).toEqual(fresh)
  await expect(again.loads.load(user, stuck)).rejects.toThrow("Station load stuck was abandoned: ")
  expect(JSON.parse(await readFile(join(loads, abandoned[0]!, "abandoned.json"), "utf8"))).toEqual(record)
}, 60_000)

const carryMachine = "brian@dev.internal"
const carryWorld = async (optionsFor: (stateDirectory: string) => Promise<Partial<Parameters<typeof createTestStationLoads>[0]>> = async () => ({})) => {
  const setup = await world()
  const options = await optionsFor(setup.stateDirectory)
  const from = join(setup.root, "setup"), proposal = join(setup.root, "slot", "pi", "agent")
  for (const directory of [join(from, "pi", "agent"), join(from, "pi", "other"), join(from, "scripts"), join(from, "notes"), proposal]) await mkdir(directory, { recursive: true })
  await writeFile(join(from, ".tend-carry"), "pi/\n!**/node_modules/\nscripts/\n")
  await writeFile(join(from, "pi", "agent", "lessons.md"), "lessons from the Mac")
  await writeFile(join(from, "pi", "agent", "AGENTS.md"), "agents")
  await writeFile(join(from, "pi", "agent", "old.md"), "retired on the devbox")
  await writeFile(join(from, "pi", "other", "keep.md"), "a sibling subtree")
  await writeFile(join(from, "scripts", "run.sh"), "#!/bin/sh\necho run", { mode: 0o755 })
  await writeFile(join(from, "notes", "unlisted.md"), "never carried")
  await writeFile(join(proposal, "lessons.md"), "lessons the devbox learned")
  await writeFile(join(proposal, "AGENTS.md"), "agents")
  await writeFile(join(proposal, ".lessons-index"), "lessons.md")
  await writeFile(join(proposal, "tool.sh"), "#!/bin/sh\necho tool", { mode: 0o755 })
  await symlink(join(proposal, "lessons.md"), join(proposal, "linked.md"))
  const tree = await fingerprintCarriedTree({ from, previous: null, files: nodeCarriedFiles, hash: sha256Hex })
  const owner = await setup.open(options, hosting => ({ ...hosting, carriedDeclarations: stationId => stationId === "carrier"
    ? { directoryName: "carrier", machineId: carryMachine, carries: [{ ...tree, slot: "setup", from, requestsTo: "workers" }] } : undefined }))
  const subtreeDigest = async (path: string) => {
    const now = await fingerprintCarriedTree({ from, previous: null, files: nodeCarriedFiles, hash: sha256Hex })
    return carriedSubtreeDigest(now.files.filter(file => file.path.startsWith(`${path}/`) && file.link === null).map(file => ({ path: file.path.slice(path.length + 1), sha256: file.sha256, executable: file.executable, link: null })))
  }
  const ownerFiles = async () => Object.fromEntries(await Promise.all((await readdir(from, { recursive: true, withFileTypes: true }))
    .filter(entry => entry.isFile()).map(async entry => [join(entry.parentPath, entry.name).slice(from.length + 1), await readFile(join(entry.parentPath, entry.name), "utf8")] as const)))
  const carriedChange = { subject: "Keep the lessons the devbox learned", body: "Why: the devbox learned them.\nTested: read them back." }
  const request = async (requestId: string, path = "pi/agent"): Promise<CarriedLoadInput> => ({ requestId, source: { machine: "local", directory: proposal }, destinationName: "carrier",
    operation: { kind: "replace", expectedStationId: "carrier", expectedSourceDigest: await subtreeDigest(path), carried: { slot: "setup", path } }, change: carriedChange })
  return { setup, owner, from, proposal, subtreeDigest, ownerFiles, request, carriedChange }
}

test("a carried replace with the subtree's current digest writes exactly that subtree under from, records History as carried, and the next reading sees the files equal", async () => {
  const { owner, from, proposal, subtreeDigest, ownerFiles, request, carriedChange } = await carryWorld()
  const input = await request("carry-back")
  const receipt = await owner.loads.load(user, input, live)
  expect(receipt).toMatchObject({ requestId: "carry-back", stationId: "carrier", destinationName: "carrier",
    carried: { slot: "setup", path: "pi/agent", from, files: 4, skipped: ["linked.md"] } })
  expect(await ownerFiles()).toEqual({
    ".tend-carry": "pi/\n!**/node_modules/\nscripts/\n",
    "notes/unlisted.md": "never carried",
    "pi/agent/.lessons-index": "lessons.md",
    "pi/agent/AGENTS.md": "agents",
    "pi/agent/lessons.md": "lessons the devbox learned",
    "pi/agent/tool.sh": "#!/bin/sh\necho tool",
    "pi/other/keep.md": "a sibling subtree",
    "scripts/run.sh": "#!/bin/sh\necho run",
  })
  expect((await lstat(join(from, "pi", "agent", "tool.sh"))).mode & 0o111).toBe(0o111)
  expect((await lstat(join(from, "pi", "agent", "lessons.md"))).mode & 0o111).toBe(0)
  expect(await subtreeDigest("pi/agent")).toBe(receipt.sourceDigest)
  const [entry] = await owner.changes.history("carrier")
  expect(entry).toMatchObject({ requestId: "carry-back", stationId: "carrier", author: { kind: "user" }, ...carriedChange,
    from: input.operation.expectedSourceDigest, to: receipt.sourceDigest, carried: { slot: "setup", path: "pi/agent", from },
    files: { added: ["pi/agent/.lessons-index", "pi/agent/tool.sh"], changed: ["pi/agent/lessons.md"], removed: ["pi/agent/old.md"], omitted: 0 } })
  expect(receipt.change).toEqual(entry)
  expect(await owner.changes.reading("carrier")).toBeNull()
  expect(await owner.loads.load(user, input, live)).toEqual(receipt)
  expect(await owner.loads.load(user, { ...input, requestId: "already-standing" }, live)).toEqual({ ...receipt, requestId: "already-standing" })
  expect(await owner.changes.history("carrier")).toEqual([entry])
  await writeFile(join(from, "pi", "agent", "AGENTS.md"), "edited on the Mac after the bytes landed")
  expect(await owner.loads.load(user, input, live)).toEqual(receipt)
  await writeFile(join(proposal, "lessons.md"), "a second thought")
  await expect(owner.loads.load(user, { ...input, requestId: "stale" }, live)).rejects.toThrow("Station load stale was refused: expected-source.")
  expect((await ownerFiles())["pi/agent/lessons.md"]).toBe("lessons the devbox learned")
  expect(await owner.changes.history("carrier")).toHaveLength(1)
}, 30_000)

test("a carried proposal beside an unlisted node_modules of more than 4,096 files lands, reads none of it, and names only the symlinks the carry lists", async () => {
  const { owner, from, proposal, ownerFiles, request } = await carryWorld()
  const installed = join(proposal, "node_modules")
  await mkdir(join(installed, ".bin"), { recursive: true })
  for (let index = 0; index < 4_200; index++) await writeFile(join(installed, `dependency-${index}.js`), `installed ${index}`)
  await symlink(join(installed, "dependency-0.js"), join(installed, ".bin", "tool"))
  const local = await owner.loads.load(user, await request("beside-installed"), live)
  expect(local.carried).toEqual({ slot: "setup", path: "pi/agent", from, files: 4, skipped: ["linked.md"] })
  expect(Object.keys(await ownerFiles()).filter(path => path.includes("node_modules"))).toEqual([])
  const manifest = await readCarryManifest(from)
  const filesystem = openStationSourceFilesystem(), directory = filesystem.openRoot(proposal)
  try {
    const collected = collectCarriedSource(filesystem, directory, carryFilterOf(manifest, "pi/agent"))
    expect(captureCarriedSource(filesystem, directory, collected.manifest).manifest).toEqual(collected.manifest)
    expect(captureCarriedSource(filesystem, directory, collected.manifest).skipped).toEqual(["linked.md"])
  } finally { directory.close(); filesystem.close() }
}, 60_000)

test("a carried replace in a subtree whose link the machine shows as skipped lands the file change and leaves the owner's carried link in place", async () => {
  const { owner, from, ownerFiles, request } = await carryWorld()
  await symlink("AGENTS.md", join(from, "pi", "agent", "linked.md"))
  const receipt = await owner.loads.load(user, await request("carry-over-link"), live)
  expect(receipt).toMatchObject({ requestId: "carry-over-link", carried: { slot: "setup", path: "pi/agent", from, files: 4, skipped: ["linked.md"] } })
  expect((await ownerFiles())["pi/agent/lessons.md"]).toBe("lessons the devbox learned")
  expect((await lstat(join(from, "pi", "agent", "linked.md"))).isSymbolicLink()).toBe(true)
  expect(await readlink(join(from, "pi", "agent", "linked.md"))).toBe("AGENTS.md")
}, 30_000)

test("a machine file at a path where the owner has a carried link is refused as shadowed and writes nothing", async () => {
  const { owner, from, ownerFiles, request } = await carryWorld()
  await symlink("AGENTS.md", join(from, "pi", "agent", "tool.sh"))
  const before = await ownerFiles()
  await expect(owner.loads.load(user, await request("refuse-over-link"), live))
    .rejects.toThrow("pi/agent/tool.sh is a symlink on the machine and a file on the owner; a carried replace does not carry symlinks.")
  expect(await ownerFiles()).toEqual(before)
}, 30_000)

test("a carried requestId that already landed refuses a different proposal instead of answering its receipt", async () => {
  const { owner, proposal, request } = await carryWorld()
  const input = await request("landed-once")
  await owner.loads.load(user, input, live)
  await writeFile(join(proposal, "lessons.md"), "a second thought under the same request")
  await expect(owner.loads.load(user, input, live)).rejects.toThrow("already admitted with different input")
  await expect(owner.loads.load(user, { ...input, change: { ...input.change!, subject: "Another message" } }, live)).rejects.toThrow("already admitted with different input")
}, 30_000)

test("a carried replace is refused on a create, outside the manifest's listed subtrees, through an owner-side symlink, with an unlisted file, for an undeclared slot or station, and touches nothing", async () => {
  const { setup, owner, from, proposal, ownerFiles, request } = await carryWorld()
  const before = await ownerFiles()
  const input = await request("refused")
  await expect(owner.loads.load(user, { ...input, operation: { kind: "create", carried: input.operation.carried } } as never, live)).rejects.toThrow("Only a replace lands in a carried tree")
  await expect(owner.loads.load(user, await request("unlisted-subtree", "notes"), live)).rejects.toThrow(`notes is not a subtree setup carries`)
  await expect(owner.loads.load(user, { ...input, operation: { ...input.operation, carried: { slot: "setup", path: "pi/node_modules" } } }, live)).rejects.toThrow("pi/node_modules is not a subtree setup carries")
  await expect(owner.loads.load(user, { ...input, operation: { ...input.operation, carried: { slot: "elsewhere", path: "pi/agent" } } }, live)).rejects.toThrow('carrier carries no slot "elsewhere"')
  await expect(owner.loads.load(user, { ...input, destinationName: "other" }, live)).rejects.toThrow("expected-station")
  await expect(owner.loads.load(user, { ...input, operation: { ...input.operation, carried: { slot: "setup", path: "../escape" } } }, live)).rejects.toThrow("without . or ..")
  const outside = join(setup.root, "outside")
  await mkdir(outside)
  await symlink(outside, join(from, "pi", "linked"))
  await expect(owner.loads.load(user, await request("through-link", "pi/linked"), live)).rejects.toThrow("pi/linked is not a directory on the owner; a carried replace does not follow it.")
  expect(await readdir(outside)).toEqual([])
  await mkdir(join(proposal, "node_modules"))
  await writeFile(join(proposal, "node_modules", "dependency.js"), "installed on the devbox")
  const filesystem = openStationSourceFilesystem(), directory = filesystem.openRoot(proposal)
  const listed = await (async () => { try { return collectCarriedSource(filesystem, directory, { visits: () => true, lists: () => true, names: () => true }).manifest } finally { directory.close(); filesystem.close() } })()
  await expect(owner.loads.load(user, { ...input, source: { ...input.source, expectedManifest: listed } }, live)).rejects.toThrow("does not list pi/agent/node_modules/dependency.js")
  await rm(join(proposal, "node_modules"), { recursive: true })
  await writeFile(join(from, "pi", "agent", "linked.md"), "a regular file on the Mac")
  await expect(owner.loads.load(user, await request("over-a-symlink"), live)).rejects.toThrow("pi/agent/linked.md is a symlink on the machine and a file on the owner; a carried replace does not carry symlinks.")
  expect(await ownerFiles()).toEqual({ ...before, "pi/agent/linked.md": "a regular file on the Mac" })
  expect(await owner.changes.history("carrier")).toEqual([])
}, 30_000)

test("a carried replace captured against an expected manifest refuses to remove owner files under a directory the machine never showed, rather than deleting them past a symlink", async () => {
  const { setup, owner, from, proposal, ownerFiles, request } = await carryWorld()
  await mkdir(join(from, "pi", "agent", "a", "sub"), { recursive: true })
  await writeFile(join(from, "pi", "agent", "a", "sub", "kept.md"), "only the Mac holds this")
  await mkdir(join(proposal, "a"))
  await mkdir(join(setup.root, "elsewhere"))
  await symlink(join(setup.root, "elsewhere"), join(proposal, "a", "sub"))
  const before = await ownerFiles()
  const input = await request("past-a-symlink")
  const filesystem = openStationSourceFilesystem(), directory = filesystem.openRoot(proposal)
  const expectedManifest = (() => { try { return collectCarriedSource(filesystem, directory, carryFilterOf(parseCarryManifest("pi/\n"), "pi/agent")).manifest } finally { directory.close(); filesystem.close() } })()
  await expect(owner.loads.load(user, { ...input, source: { ...input.source, expectedManifest } }, live))
    .rejects.toThrow("Station load past-a-symlink was refused: the machine shows no file beside pi/agent/a/sub/kept.md, so it could be under a symlink there; remove it on the owner if it should go.")
  expect(await ownerFiles()).toEqual(before)
  expect(await owner.changes.history("carrier")).toEqual([])
}, 30_000)

test("a carried replace published from the machine rides the publication path and records the session that proposed it", async () => {
  const runtime = createDaemonRuntime(); runtimes.push(runtime)
  const peerMachine = carryMachine
  let authority!: Awaited<ReturnType<typeof openSourcePublicationAuthority>>
  const { owner, from, proposal, ownerFiles, request, carriedChange } = await carryWorld(async stateDirectory => {
    authority = await openSourcePublicationAuthority({ runtime, stateDirectory, machineId: "local" })
    return { verifyPublication: authority.verify }
  })
  const provision = await authority.issue(peerMachine, "workers", "a".repeat(64))
  const filesystem = openStationSourceFilesystem(), directory = filesystem.openRoot(proposal)
  const capture = captureCarriedSource(filesystem, directory, collectCarriedSource(filesystem, directory, carryFilterOf(await readCarryManifest(from), "pi/agent")).manifest); directory.close(); filesystem.close()
  const local = await request("published")
  const published = { ...local, source: { machine: peerMachine, directory: "/home/brian/.local/share/dev.michiadas.tend/state/carried/carrier/setup/pi/agent", expectedManifest: capture.manifest },
    change: { ...carriedChange, author: { kind: "session" as const, id: "worker-1", machine: peerMachine } } }
  const publication = createPublicationRequest(provision.grant, published, capture)
  const receipt = await owner.loads.loadPublication(peerMachine, publication, capture)
  expect(receipt).toMatchObject({ requestId: "published", stationId: "carrier", carried: { slot: "setup", path: "pi/agent", from, files: 4, skipped: ["linked.md"] } })
  expect((await ownerFiles())["pi/agent/lessons.md"]).toBe("lessons the devbox learned")
  expect((await owner.changes.history("carrier"))[0]).toMatchObject({ author: { kind: "session", id: "worker-1", machine: peerMachine }, carried: { slot: "setup", path: "pi/agent", from } })
  expect(await owner.loads.loadPublication(peerMachine, publication, capture)).toEqual(receipt)
}, 30_000)

test("a carried replace lands only from the person or the machine its carry goes to: another machine's publication and a local station are refused and write nothing", async () => {
  const runtime = createDaemonRuntime(); runtimes.push(runtime)
  const otherMachine = "brian@other.internal"
  let authority!: Awaited<ReturnType<typeof openSourcePublicationAuthority>>
  const { owner, from, proposal, ownerFiles, request, carriedChange } = await carryWorld(async stateDirectory => {
    authority = await openSourcePublicationAuthority({ runtime, stateDirectory, machineId: "local" })
    return { verifyPublication: authority.verify }
  })
  const before = await ownerFiles()
  const provision = await authority.issue(otherMachine, "carrier", "a".repeat(64))
  const filesystem = openStationSourceFilesystem(), directory = filesystem.openRoot(proposal)
  const capture = captureCarriedSource(filesystem, directory, collectCarriedSource(filesystem, directory, carryFilterOf(await readCarryManifest(from), "pi/agent")).manifest); directory.close(); filesystem.close()
  const local = await request("from-elsewhere")
  const published = { ...local, source: { machine: otherMachine, directory: "/home/brian/carried/pi/agent", expectedManifest: capture.manifest },
    change: { ...carriedChange, author: { kind: "session" as const, id: "worker-2", machine: otherMachine } } }
  await expect(owner.loads.loadPublication(otherMachine, createPublicationRequest(provision.grant, published, capture), capture))
    .rejects.toThrow(`carrier carries to ${carryMachine}, and only that machine or the person lands a carried replace.`)
  await expect(owner.loads.load(station, await request("from-a-local-station"), live))
    .rejects.toThrow(`Station load from-a-local-station was refused: carrier carries to ${carryMachine}, and only that machine or the person lands a carried replace.`)
  expect(await ownerFiles()).toEqual(before)
  expect(await owner.changes.history("carrier")).toEqual([])
}, 30_000)
