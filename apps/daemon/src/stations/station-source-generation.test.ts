import { testClock } from "../../../../packages/protocol/src/test-clock"
import { afterEach, beforeEach, expect, test } from "bun:test"
import { mkdir, readFile, realpath, rename, rm, stat, symlink, writeFile } from "node:fs/promises"
import { dirname, join } from "node:path"
import { createDaemonRuntime, type DaemonRuntime } from "../runtime/daemon-runtime"
import { createStationSourceManifest, type CapturedStationSource } from "./station-source-snapshot"
import { digestEncodedStationTransferFiles } from "./station-transfer"
import { buildStationViewModule } from "./station-view"
import { readStationPin, writeStationPin, type StationPinView } from "./station-pin"
import { type StationHost, type RemoteStationDelegate, type PreparedStationReplacement } from "./station-hosting"
import { openStateWriter, type StateWriter } from "../state/state-writer"
import { TEND_BUILD_ID } from "../../../../packages/protocol/src/wire-vocabulary"
import { StationHeldElsewhere } from "../../../../packages/protocol/src/station-refusals"
import { MachineUnavailable } from "../machines/machine-failures"
import { openStationSourceFilesystem, type StationSourceFilesystem } from "./station-source-filesystem"
import { OwnerFileCommitUncertainError } from "../state/owner-file"
import { fingerprintTestDirectories, prepareTestSource, startTestHosting, type TestHostingOptions } from "../test-support/test-daemon"
import { temporaryDirectories } from "../test-support/temporary-directories"

const temporary = temporaryDirectories()

let runtime: DaemonRuntime
const roots: string[] = []
const hosts: StationHost[] = []
const filesystems: StationSourceFilesystem[] = []
beforeEach(() => { runtime = createDaemonRuntime() })
afterEach(async () => {
  for (const host of hosts.splice(0)) await host.stop()
  await runtime.dispose()
  for (const filesystem of filesystems.splice(0)) filesystem.close()
  for (const root of roots.splice(0)) await rm(root, { recursive: true })
})

const capture = (source: Record<string, string>): CapturedStationSource => {
  const bytes = Object.entries(source).map(([path, contents]) => ({ path, bytes: Buffer.from(contents) }))
  const files = bytes.map(({ path, bytes }) => ({ path, contents: bytes.toString("base64") }))
  return { manifest: createStationSourceManifest(bytes), files, sourceDigest: digestEncodedStationTransferFiles(files) }
}
const materialize = async (directory: string, source: CapturedStationSource) => {
  for (const file of source.files) {
    const path = join(directory, file.path)
    await mkdir(dirname(path), { recursive: true })
    await writeFile(path, Buffer.from(file.contents, "base64"))
  }
}
const world = async () => {
  const root = await realpath(await temporary.create("tend-generation-"))
  roots.push(root)
  await mkdir(join(root, "state"), { mode: 0o700 })
  return {
    root,
    stage: join(root, "private", "ready-request"),
    stationsRoot: join(root, "configuration", "stations"),
    canonical: join(root, "configuration", "stations", "destination"),
    stateDirectory: join(root, "state"),
  }
}
const controller = `
import { defineStation, local } from "tend"
import { title } from "./lib"
const terminal = { id: "test", spawn: () => ({ result: Promise.resolve("one"), retire: async () => {} }), alive: async () => true, kill: async () => {}, attach: () => ({ argv: ["test"] }) }
export default defineStation({ starterBoard: "blank", childRoles: [], id: "generation", title, machine: local({ terminal }), actions: {
  version: { description: "Read the loaded bundle", input: {}, async run() { return { title, loadedFrom: import.meta.url } } }
} })
`
const sourceFiles = {
  "tend.station.ts": controller,
  "lib/index.ts": 'import facts from "../facts.json"; export const title = facts.title',
  "facts.json": '{"title":"Captured"}',
}
const view = 'import { title } from "./lib"; export default function View() { return <div className="p-[37px]">{title}</div> }'
const prepare = (source: CapturedStationSource, stateDirectory: string) => prepareTestSource({ runtime, source, stateDirectory })
const fingerprints = (paths: string[]) => fingerprintTestDirectories(paths, runtime)
type HostOverrides = Pick<TestHostingOptions, "sessions" | "loadStation">
const startHost = (paths: { stationsRoot: string; stateDirectory: string }, writer: StateWriter, options: { machineId?: string; remoteStations?: RemoteStationDelegate } & HostOverrides = {}) => {
  const host = startTestHosting({ runtime, writer, ...options, stationsRoot: paths.stationsRoot, stateDirectory: paths.stateDirectory })
  hosts.push(host)
  return host
}
const stationRecord = (writer: StateWriter, id = "generation") => writer.current().stations.find(station => station.id === id)
const activeTitle = async (host: StationHost, id = "generation") => (await host.invokeAction(id, "version", {}) as { title: string }).title
const builtSource = (prepared: { view: StationPinView }) => {
  if (prepared.view.status !== "built") throw new Error("the fixture view did not build")
  return prepared.view.source
}
const pinnedController = (stateDirectory: string) => readFile(join(stateDirectory, "station-pins", "destination", "station.mjs"))

test.each(["absent", "built", "failed"] as const)("retained %s view evidence survives relocation and ordinary polling", async status => {
  const paths = await world()
  const source = capture({ ...sourceFiles, ...(status === "absent" ? {} : { "tend.view.tsx": status === "built" ? view : "export default function (" }) })
  const prepared = await prepare(source, paths.stateDirectory)
  expect(prepared.view.status).toBe(status)
  await materialize(paths.stage, source)
  await materialize(paths.canonical, source)
  const [staged, canonical] = await fingerprints([paths.stage, paths.canonical])
  expect(canonical).toEqual(staged)
  expect((await stat(paths.stage, { bigint: true })).ino).not.toBe((await stat(paths.canonical, { bigint: true })).ino)
  expect(prepared.sourceDigest).toBe(source.sourceDigest)

  const viewSource = prepared.view.status === "built" ? prepared.view.source : null
  await writeStationPin({ stateDirectory: paths.stateDirectory, directoryName: "destination",
    fingerprint: canonical!.whole, activationFingerprint: canonical!.activation,
    stationSource: Buffer.from(prepared.controllerSource, "base64"), view: prepared.view })
  const pin = await readStationPin({ stateDirectory: paths.stateDirectory, directoryName: "destination" })
  if (!("pin" in pin)) throw new Error("the retained pair was refused")
  expect(await readFile(pin.pin.stationPath)).toEqual(Buffer.from(prepared.controllerSource, "base64"))
  expect(pin.pin.view).toEqual(prepared.view)
  const record = JSON.parse(await readFile(join(dirname(pin.pin.stationPath), "pin.json"), "utf8"))
  expect(record.buildId).toBe(TEND_BUILD_ID)

  const writer = await openStateWriter({ now: testClock({ startsAt: 1_000_000_000_000 }).now, scope: runtime.scope("writer"), stateDirectory: paths.stateDirectory })
  const host = startHost(paths, writer)
  await host.tick()
  const first = stationRecord(writer)!
  expect(first.title).toBe(prepared.config.title)
  if (status === "built") expect(host.views.get("generation", canonical!.whole)).toBe(viewSource!)
  if (status === "failed") {
    expect(first.view).toBeNull()
    expect(first.conditions.find(condition => condition.kind === "reload-failing")?.detail)
      .toBe(prepared.view.status === "failed" ? prepared.view.detail : undefined)
  }
  const answer = await host.invokeAction("generation", "version", {}) as { loadedFrom: string }
  expect(answer.loadedFrom).toContain("station-pins/destination/station.mjs")
  await host.tick()
  expect(await fingerprints([paths.canonical])).toEqual([canonical!])
}, 30_000)

test.each(["controller", "view", "json"] as const)("%s changes preserve relocation identity and the correct activation boundary", async change => {
  const paths = await world()
  const files = { ...sourceFiles, "tend.view.tsx": view }
  const original = capture(files)
  await materialize(paths.stage, original)
  const [before] = await fingerprints([paths.stage])
  if (change === "controller") files["tend.station.ts"] += '\nexport const changedController = "changed"'
  if (change === "view") files["tend.view.tsx"] = view.replace("37px", "41px")
  if (change === "json") files["facts.json"] = '{"title":"Changed JSON"}'
  const changed = capture(files)
  const retained = await prepare(changed, paths.stateDirectory)
  await materialize(paths.stage, changed)
  await materialize(paths.canonical, changed)
  const [staged, canonical] = await fingerprints([paths.stage, paths.canonical])
  expect(staged).toEqual(canonical)
  expect(staged!.whole).not.toBe(before!.whole)
  if (change === "view") expect(staged!.activation).toBe(before!.activation)
  else expect(staged!.activation).not.toBe(before!.activation)
  expect(retained.config.title).toBe(change === "json" ? "Changed JSON" : "Captured")
}, 30_000)

test("editing the authoring directory after capture cannot replace the retained pair", async () => {
  const paths = await world()
  const source = capture({ ...sourceFiles, "tend.view.tsx": view })
  const authoring = join(paths.root, "authoring")
  await materialize(authoring, source)
  await writeFile(join(authoring, "facts.json"), '{"title":"Later source"}')
  const retained = await prepare(source, paths.stateDirectory)
  await materialize(paths.stage, source)
  await materialize(paths.canonical, source)
  const [staged, canonical, later] = await fingerprints([paths.stage, paths.canonical, authoring])
  expect(staged).toEqual(canonical)
  expect(later).not.toEqual(canonical)
  expect(retained.config.title).toBe("Captured")
  expect(retained.view.status).toBe("built")
}, 30_000)

test("the shared lib/ reaches an ordinary build but not the captured one; a sibling station reaches neither (ledger 288); the fingerprint holds", async () => {
  const paths = await world()
  const source = capture({ ...sourceFiles, "tend.view.tsx": view })
  await materialize(paths.canonical, source)
  const [before] = await fingerprints([paths.canonical])
  const retained = await prepare(source, paths.stateDirectory)
  await mkdir(join(paths.stationsRoot, "sibling"))
  await writeFile(join(paths.stationsRoot, "sibling", "style.tsx"), 'export const candidates = "p-[9876px]"')
  await mkdir(join(paths.stationsRoot, "lib"), { recursive: true })
  await writeFile(join(paths.stationsRoot, "lib", "style.tsx"), 'export const candidates = "p-[5432px]"')
  const ordinary = await buildStationViewModule(join(paths.canonical, "tend.view.tsx"))
  if (retained.view.status !== "built") throw new Error("captured view did not build")
  expect(retained.view.source).toContain("37px")
  expect(retained.view.source).not.toContain("9876px")
  expect(retained.view.source).not.toContain("5432px")
  expect(ordinary).not.toContain("9876px")
  expect(ordinary).toContain("5432px")
  expect(await fingerprints([paths.canonical])).toEqual([before!])
}, 30_000)

test("ambient JSX compiler configuration can refuse an ordinary view that captured preparation accepts", async () => {
  const paths = await world()
  const source = capture({ ...sourceFiles, "tend.view.tsx": view })
  await materialize(paths.canonical, source)
  await writeFile(join(paths.stationsRoot, "tsconfig.json"), '{"compilerOptions":{"jsxImportSource":"missing-ambient-jsx"}}')
  const retained = await prepare(source, paths.stateDirectory)
  expect(retained.view.status).toBe("built")
  await expect(buildStationViewModule(join(paths.canonical, "tend.view.tsx"))).rejects.toThrow()
}, 30_000)


test("a captured package.json imported as data keeps relocation fingerprints", async () => {
  const paths = await world()
  const source = capture({ ...sourceFiles,
    "lib/index.ts": 'import facts from "../package.json"; export const title = facts.title',
    "package.json": '{"type":"module","title":"Package data"}',
  })
  const retained = await prepare(source, paths.stateDirectory)
  await materialize(paths.stage, source)
  await materialize(paths.canonical, source)
  const [staged, canonical] = await fingerprints([paths.stage, paths.canonical])
  expect(staged).toEqual(canonical)
  expect(retained.config.title).toBe("Package data")
}, 30_000)

test("ordinary ambient package resolution cannot be mistaken for a captured dependency", async () => {
  const paths = await world()
  const source = capture({ ...sourceFiles, "tend.view.tsx": 'import { label } from "ambient-pkg"; export default () => label' })
  await materialize(paths.canonical, source)
  const dependency = join(paths.stationsRoot, "node_modules", "ambient-pkg")
  await mkdir(dependency, { recursive: true })
  await writeFile(join(dependency, "package.json"), '{"name":"ambient-pkg","type":"module","exports":"./index.ts"}')
  await writeFile(join(dependency, "index.ts"), 'export const label = "Ambient package"')
  expect(await buildStationViewModule(join(paths.canonical, "tend.view.tsx"))).toContain("Ambient package")
  await expect(prepare(source, paths.stateDirectory)).rejects.toThrow("captured source")
}, 30_000)

type Gate = ReturnType<typeof Promise.withResolvers<void>>

const installWorld = async (files: Record<string, string> = sourceFiles, machineId = "local", remoteStations?: RemoteStationDelegate, overrides: HostOverrides = {}) => {
  const paths = await world()
  const source = capture(files)
  const prepared = await prepare(source, paths.stateDirectory)
  await materialize(paths.stage, source)
  const [fingerprint] = await fingerprints([paths.stage])
  await mkdir(paths.stationsRoot, { recursive: true })
  const filesystem = openStationSourceFilesystem(); filesystems.push(filesystem)
  const parent = filesystem.openRoot(paths.stationsRoot)
  const persisted = await openStateWriter({ now: testClock({ startsAt: 1_000_000_000_000 }).now, scope: runtime.scope("writer"), stateDirectory: paths.stateDirectory })
  let held: { entered: Gate; released: Gate } | undefined
  let writeFailure: "before-persist" | "accepted-before-handoff" | undefined
  const enter = async () => {
    const gate = held; held = undefined
    if (gate) { gate.entered.resolve(); await gate.released.promise }
  }
  const writer: StateWriter = { ...persisted,
    writeIfChanged: async (update, beforePublish) => {
      await enter()
      const failure = writeFailure; writeFailure = undefined
      if (failure === "before-persist") { update(persisted.current()); throw new Error("write refused before persistence") }
      if (failure === "accepted-before-handoff") {
        await persisted.writeIfChanged(update)
        throw new OwnerFileCommitUncertainError("test-state-document", new Error("injected unconfirmed handoff"))
      }
      return persisted.writeIfChanged(update, beforePublish)
    },
    write: async (update, beforePublish) => { await enter(); return persisted.write(update, beforePublish) },
  }
  const holdNextWrite = () => { held = { entered: Promise.withResolvers<void>(), released: Promise.withResolvers<void>() }; return held }
  const host = startHost(paths, writer, { machineId, remoteStations, ...overrides })
  const input = {
    directoryName: "destination", source, filesystem,
    expectedParentIdentity: filesystem.identity(parent),
    generation: { buildId: TEND_BUILD_ID, config: prepared.config,
      stationSource: Buffer.from(prepared.controllerSource, "base64"), view: prepared.view, fingerprints: fingerprint! },
    publishSource: async () => {
      await materialize(paths.canonical, source)
      const directory = filesystem.openDirectory(parent, "destination")
      try {
        const inspected = filesystem.inspectTree(directory)
        return { name: "destination", parentIdentity: filesystem.identity(parent), treeIdentity: inspected.identity,
          source: inspected.source, directories: inspected.directories }
      } finally { directory.close() }
    },
  }
  return { paths, source, prepared, parent, filesystem, writer, host, input, holdNextWrite,
    failNextWrite: (failure: typeof writeFailure) => { writeFailure = failure } }
}
type InstallWorld = Awaited<ReturnType<typeof installWorld>>

test("prepared SSH creation publishes canonical bytes and requires the declared host's actual receipt", async () => {
  const events: string[] = []
  let sourceDirectory = "", stationId = "", fingerprint = ""
  const remote: RemoteStationDelegate = { ready: async () => {}, ownershipForSource: () => undefined, machineForStation: () => undefined, ownershipClaims: () => [],
    syncStation: async input => { events.push("sync"); sourceDirectory = input.directory; stationId = input.stationId; fingerprint = input.fingerprint;
      expect(await readFile(join(input.directory, "facts.json"), "utf8")).toBe(sourceFiles["facts.json"]) },
    publicationReceipt: async (id, version, key) => { expect([id, version]).toEqual([stationId, fingerprint]); expect(key).toMatch(/^publication-/); events.push("receipt");
      return { fingerprint, revision: 83, machine: "brian@dev.internal", viewStatus: "failed" } },
    removeStation: async () => true, releaseStation: async () => {}, setReloadFailure() {}, setCarryCondition() {}, setCollision() {}, reconcileSources: async () => {},
  }
  const files = { ...sourceFiles, "tend.station.ts": controller.replace("defineStation, local", "defineStation, ssh").replace("local({ terminal })", 'ssh({ host: "dev-brian", terminal })') }
  const setup = await installWorld(files, "local", remote)
  const owner = setup.host.createSourcePublicationOwner()
  const handle = await setup.host.reserveSourcePublication(owner, { requestKey: "a".repeat(64), directoryName: "destination", stationId: "generation", parentIdentity: setup.input.expectedParentIdentity })
  const receipt = await setup.host.installPreparedCreate({ ...setup.input, reservation: { owner, handle } })
  expect(sourceDirectory).toBe(setup.paths.canonical)
  expect(events).toEqual(["sync", "receipt"])
  expect(receipt).toEqual({ fingerprint, revision: 83, machine: "brian@dev.internal", viewStatus: "failed" })
  await expect(setup.host.invokeAction("generation", "version", {})).rejects.toThrow()
}, 30_000)
const heldInstall = (setup: InstallWorld) => {
  const entered = Promise.withResolvers<void>(), released = Promise.withResolvers<void>()
  const install = setup.host.installPreparedCreate({ ...setup.input, publishSource: async () => {
    entered.resolve(); await released.promise
    return setup.input.publishSource()
  } })
  return { install, entered, released }
}
const observedPublish = (setup: InstallWorld) => {
  const seen = { called: false }
  return { seen, publishSource: async () => { seen.called = true; return setup.input.publishSource() } }
}

test("prepared create preserves its evaluated closure and exact view through polling and restart", async () => {
  const key = `generation_${crypto.randomUUID().replaceAll("-", "")}`
  const counted = controller.replace('export default defineStation', `const evaluated = globalThis[${JSON.stringify(key)}] = (globalThis[${JSON.stringify(key)}] ?? 0) + 1;\nexport default defineStation`)
    .replace("return { title, loadedFrom: import.meta.url }", "return { title, evaluated }")
  const setup = await installWorld({ ...sourceFiles, "tend.station.ts": counted, "tend.view.tsx": view })
  await mkdir(join(setup.paths.stationsRoot, "sibling"))
  await writeFile(join(setup.paths.stationsRoot, "sibling", "styles.tsx"), 'const candidates = "p-[9876px]"')
  const receipt = await setup.host.installPreparedCreate(setup.input)
  expect((globalThis as Record<string, unknown>)[key]).toBe(1)
  expect(await setup.host.invokeAction("generation", "version", {})).toEqual({ title: "Captured", evaluated: 1 })
  expect(setup.host.views.get("generation", receipt.fingerprint)).toBe(builtSource(setup.prepared))
  await setup.host.tick()
  expect((globalThis as Record<string, unknown>)[key]).toBe(1)
  await setup.host.stop()
  const restored = startHost(setup.paths, setup.writer)
  await restored.tick()
  expect(restored.views.get("generation", receipt.fingerprint)).toBe(builtSource(setup.prepared))
  await writeFile(join(setup.paths.canonical, "tend.view.tsx"), view.replace("37px", "43px"))
  await restored.tick()
  await restored.reload("generation", restored.readyVersion("generation")!)
  expect(await pinnedController(setup.paths.stateDirectory)).toEqual(Buffer.from(setup.prepared.controllerSource, "base64"))
  expect(setup.filesystem.identity(setup.parent)).toEqual(setup.input.expectedParentIdentity)
  delete (globalThis as Record<string, unknown>)[key]
}, 30_000)

test.each(["absent", "failed"] as const)("prepared %s view keeps its outcome on restart", async status => {
  const setup = await installWorld({ ...sourceFiles, ...(status === "failed" ? { "tend.view.tsx": "export default function (" } : {}) })
  await setup.host.installPreparedCreate(setup.input)
  const assertOutcome = () => {
    const station = stationRecord(setup.writer)!
    expect(station.view).toBeNull()
    expect(station.conditions.find(condition => condition.kind === "reload-failing")?.detail)
      .toBe(setup.prepared.view.status === "failed" ? setup.prepared.view.detail : undefined)
  }
  assertOutcome()
  await setup.host.tick(); assertOutcome()
  await setup.host.stop()
  const restored = startHost(setup.paths, setup.writer)
  await restored.tick(); assertOutcome()
}, 30_000)

test("later edits build and reload under ordinary view rules", async () => {
  const setup = await installWorld({ ...sourceFiles, "tend.view.tsx": view })
  const first = await setup.host.installPreparedCreate(setup.input)
  await mkdir(join(setup.paths.stationsRoot, "lib"), { recursive: true })
  await writeFile(join(setup.paths.stationsRoot, "lib", "styles.tsx"), 'const candidates = "p-[9876px]"')
  await writeFile(join(setup.paths.canonical, "tend.view.tsx"), view.replace("37px", "41px"))
  await setup.host.tick()
  const pending = { fingerprint: setup.host.readyVersion("generation")! }
  expect(pending.fingerprint).not.toBe(first.fingerprint)
  expect(setup.host.views.get("generation", pending.fingerprint)).toContain("9876px")
  const receipt = await setup.host.reload("generation", pending.fingerprint)
  expect(receipt.fingerprint).toBe(pending.fingerprint)
}, 30_000)

test.each(["whole", "activation", "contents", "tree", "parent"] as const)("prepared create refuses changed %s after publication without deleting source", async change => {
  const setup = await installWorld()
  const generation = { ...setup.input.generation, fingerprints: { ...setup.input.generation.fingerprints } }
  if (change === "whole" || change === "activation") generation.fingerprints[change] = "0".repeat(64)
  await expect(setup.host.installPreparedCreate({ ...setup.input, generation, publishSource: async () => {
    const record = await setup.input.publishSource()
    if (change === "contents") await writeFile(join(setup.paths.canonical, "facts.json"), '{"title":"Tampered"}')
    if (change === "tree") {
      await rename(setup.paths.canonical, setup.paths.canonical + "-original")
      await materialize(setup.paths.canonical, setup.source)
    }
    if (change === "parent") {
      await rename(setup.paths.stationsRoot, setup.paths.stationsRoot + "-original")
      await mkdir(setup.paths.stationsRoot)
      await materialize(setup.paths.canonical, setup.source)
    }
    return record
  } })).rejects.toThrow("prepared station cannot be installed")
  expect(setup.writer.current().stations).toEqual([])
  expect(await readFile(join(setup.paths.canonical, "tend.station.ts"), "utf8")).toBe(controller)
  expect(setup.filesystem.identity(setup.parent)).toEqual(setup.input.expectedParentIdentity)
}, 30_000)

test.each(["build", "name", "root", "transport", "host-mode"] as const)("prepared create refuses invalid %s before publication", async invalid => {
  const setup = await installWorld(sourceFiles, invalid === "host-mode" ? "test@remote" : "local")
  const publish = observedPublish(setup)
  const input = { ...setup.input, generation: { ...setup.input.generation }, publishSource: publish.publishSource }
  if (invalid === "build") input.generation.buildId = "other-build"
  if (invalid === "name") input.directoryName = ".hidden"
  if (invalid === "root") input.expectedParentIdentity = { device: "0", inode: "0" }
  if (invalid === "transport") input.generation.config = { ...input.generation.config, machine: { transport: "ssh", host: "test@remote" } } as typeof input.generation.config
  await expect(setup.host.installPreparedCreate(input)).rejects.toThrow("prepared station cannot be installed")
  expect(publish.seen.called).toBe(false)
  expect(setup.writer.current().stations).toEqual([])
}, 30_000)

test("a queued create waits for the poll and refreshes a new competing declaration before publication", async () => {
  const setup = await installWorld()
  await materialize(join(setup.paths.stationsRoot, "existing"), capture({ ...sourceFiles, "tend.station.ts": controller.replace('id: "generation"', 'id: "existing"') }))
  const gate = setup.holdNextWrite()
  const poll = setup.host.tick()
  await gate.entered.promise
  const publish = observedPublish(setup)
  const install = setup.host.installPreparedCreate({ ...setup.input, publishSource: publish.publishSource })
  const refusal = install.then(() => undefined, error => error)
  await materialize(join(setup.paths.stationsRoot, "competitor"), setup.source)
  expect(publish.seen.called).toBe(false)
  gate.released.resolve()
  await poll
  expect((await refusal)?.message).toContain("generation")
  expect(publish.seen.called).toBe(false)
  await expect(stat(setup.paths.canonical)).rejects.toThrow()
}, 30_000)

test.each(["stop", "root"] as const)("%s disposal joins a held publication and queued poll without nested admission", async shutdown => {
  const setup = await installWorld()
  const { install, entered, released } = heldInstall(setup)
  const refusal = install.then(() => undefined, error => error)
  await entered.promise
  let pollFinished = false, stopped = false
  const poll = setup.host.tick().then(() => { pollFinished = true })
  const stop = (shutdown === "stop" ? setup.host.stop() : runtime.dispose()).then(() => { stopped = true })
  await Promise.resolve()
  expect(pollFinished).toBe(false)
  expect(stopped).toBe(false)
  released.resolve()
  expect((await refusal)?.message).toContain("hosting is closed")
  await poll; await stop
  expect(await readFile(join(setup.paths.canonical, "tend.station.ts"), "utf8")).toBe(controller)
  expect(setup.writer.current().stations).toEqual([])
}, 30_000)

const claimDelegate = (claims: Array<{ stationId: string; sourceName: string; host: string }>): RemoteStationDelegate => ({
  ready: async () => {},
  ownershipForSource: name => claims.find(claim => claim.sourceName === name),
  machineForStation: () => undefined, ownershipClaims: () => claims,
  syncStation: async () => { throw new Error("unexpected remote sync") },
  removeStation: async () => false,
  releaseStation: async () => {},
  setReloadFailure: () => {},
  setCarryCondition: () => {}, setCollision: () => {},
  reconcileSources: async () => {},
})

test("custody arriving during the final destination probe refuses publication", async () => {
  const claims: Array<{ stationId: string; sourceName: string; host: string }> = []
  const delegate = claimDelegate(claims)
  const lookup = delegate.ownershipForSource
  let claimsRead = false, custodyArrived = false, publications = 0
  delegate.ownershipForSource = name => { claimsRead = true; return lookup(name) }
  const setup = await installWorld(sourceFiles, "local", delegate)
  const filesystem: StationSourceFilesystem = { ...setup.filesystem,
    openRoot: path => {
      const root = setup.filesystem.openRoot(path)
      if (claimsRead && !custodyArrived) {
        custodyArrived = true
        queueMicrotask(() => claims.push({ stationId: "generation", sourceName: "destination", host: "dev-box" }))
      }
      return root
    },
  }
  const refusal = await setup.host.installPreparedCreate({ ...setup.input, filesystem, publishSource: async () => {
    publications++
    return setup.input.publishSource()
  } }).then(() => undefined, error => error)
  expect(refusal).toBeInstanceOf(StationHeldElsewhere)
  expect((refusal as StationHeldElsewhere).host).toBe("dev-box")
  expect((refusal as Error).message).toBe('"destination" is loaded on dev-box. Unload it there (Settings › Machines › Release) before loading it here.')
  expect(custodyArrived).toBe(true)
  expect(publications).toBe(0)
  await expect(stat(setup.paths.canonical)).rejects.toThrow()
}, 30_000)

test.each(["destination", "another-source"])("remote custody appearing during publication refuses %s without deleting source", async sourceName => {
  const claims: Array<{ stationId: string; sourceName: string; host: string }> = []
  const setup = await installWorld(sourceFiles, "local", claimDelegate(claims))
  const outcome = await setup.host.installPreparedCreate({ ...setup.input, publishSource: async () => {
    const record = await setup.input.publishSource()
    claims.push({ stationId: "generation", sourceName, host: "dev-box" })
    return record
  } }).then(() => undefined, error => error)
  expect(outcome).toBeInstanceOf(Error)
  expect(setup.writer.current().stations).toEqual([])
  expect(await readFile(join(setup.paths.canonical, "tend.station.ts"), "utf8")).toBe(controller)
}, 30_000)

test("a held publication serializes an existing reload and machine-pin release", async () => {
  const delegate = claimDelegate([])
  let releasedPin = false
  delegate.releaseStation = async () => { releasedPin = true }
  const setup = await installWorld(sourceFiles, "local", delegate)
  const existing = join(setup.paths.stationsRoot, "existing")
  await materialize(existing, capture({ ...sourceFiles, "tend.station.ts": controller.replace('id: "generation"', 'id: "existing"') }))
  await setup.host.tick()
  await writeFile(join(existing, "facts.json"), '{"title":"Updated"}')
  await setup.host.tick()
  const pending = { fingerprint: setup.host.readyVersion("existing")! }
  const { install, entered, released } = heldInstall(setup)
  await entered.promise
  let reloaded = false
  const reload = setup.host.reload("existing", pending.fingerprint).then(() => { reloaded = true })
  const release = setup.host.releaseMachinePin("remote")
  await Promise.resolve()
  expect(releasedPin).toBe(false)
  expect(reloaded).toBe(false)
  released.resolve()
  await install; await reload; await release
  expect(releasedPin).toBe(true)
  expect(stationRecord(setup.writer, "existing")?.title).toBe("Updated")
  expect(stationRecord(setup.writer)?.title).toBe("Captured")
}, 30_000)

test("an occupied destination is refused before the publication callback", async () => {
  const setup = await installWorld()
  await mkdir(setup.paths.canonical)
  await writeFile(join(setup.paths.canonical, "keep"), "existing bytes")
  const publish = observedPublish(setup)
  await expect(setup.host.installPreparedCreate({ ...setup.input, publishSource: publish.publishSource })).rejects.toThrow("already owned")
  expect(publish.seen.called).toBe(false)
  expect(await readFile(join(setup.paths.canonical, "keep"), "utf8")).toBe("existing bytes")
}, 30_000)

test("a view edited while stopped can reload immediately after pin restoration with exact controller bytes", async () => {
  const setup = await installWorld({ ...sourceFiles, "tend.view.tsx": view })
  await setup.host.installPreparedCreate(setup.input)
  await setup.host.stop()
  await writeFile(join(setup.paths.canonical, "tend.view.tsx"), view.replace("37px", "47px"))
  const restored = startHost(setup.paths, setup.writer)
  await restored.tick()
  const pending = { fingerprint: restored.readyVersion("generation")! }
  expect((await restored.reload("generation", pending.fingerprint)).fingerprint).toBe(pending.fingerprint)
  expect(await pinnedController(setup.paths.stateDirectory)).toEqual(Buffer.from(setup.prepared.controllerSource, "base64"))
}, 30_000)

const publicationClaim = (setup: InstallWorld, directoryName = "destination", stationId = "generation", requestKey = "a".repeat(64)) => ({
  directoryName, stationId, requestKey, parentIdentity: setup.input.expectedParentIdentity,
})
const releaseRecorder = () => {
  const released: string[] = []
  const delegate = claimDelegate([])
  delegate.releaseStation = async id => { released.push(id) }
  return { delegate, released }
}

test("a reserved source stays unevaluated and pinned while unrelated work polls, reloads and runs", async () => {
  const { delegate, released } = releaseRecorder()
  const setup = await installWorld(sourceFiles, "local", delegate)
  const owner = setup.host.createSourcePublicationOwner()
  const reservation = await setup.host.reserveSourcePublication(owner, publicationClaim(setup))
  const globals = globalThis as Record<string, unknown>
  const key = `reserved_${crypto.randomUUID()}`
  await materialize(setup.paths.canonical, capture({ ...sourceFiles,
    "tend.station.ts": `globalThis[${JSON.stringify(key)}] = true;\n` + controller
      .replace('defineStation, local }', 'defineStation, local, ssh }')
      .replace('local({ terminal })', 'ssh({ host: "test@remote", terminal })'),
    "tend.view.tsx": "export default function (",
  }))
  await writeStationPin({ stateDirectory: setup.paths.stateDirectory, directoryName: "destination",
    fingerprint: setup.input.generation.fingerprints.whole, activationFingerprint: setup.input.generation.fingerprints.activation,
    stationSource: setup.input.generation.stationSource, view: { status: "absent" } })
  const other = join(setup.paths.stationsRoot, "other")
  await materialize(other, capture({ ...sourceFiles, "tend.station.ts": controller.replace('id: "generation"', 'id: "other"') }))
  await setup.host.tick()
  expect(globals[key]).toBeUndefined()
  expect(stationRecord(setup.writer)).toBeUndefined()
  expect(await pinnedController(setup.paths.stateDirectory)).toEqual(setup.input.generation.stationSource)
  await writeFile(join(other, "facts.json"), '{"title":"Other updated"}')
  await setup.host.tick()
  await setup.host.reload("other", setup.host.readyVersion("other")!)
  expect(await setup.host.invokeAction("other", "version", {})).toMatchObject({ title: "Other updated" })
  await setup.host.releaseMachinePin("unrelated-remote")
  expect(released).toEqual(["unrelated-remote"])
  await materialize(join(setup.paths.stationsRoot, "competitor"), setup.source)
  await setup.host.tick()
  expect(stationRecord(setup.writer)?.conditions.some(condition => condition.kind === "duplicate-id")).toBe(true)
  expect(globals[key]).toBeUndefined()
  await setup.host.releaseSourcePublication(owner, reservation)
  delete globals[key]
}, 30_000)

test("a reservation retains its active generation and pin across source disappearance", async () => {
  const { delegate, released } = releaseRecorder()
  const setup = await installWorld({ ...sourceFiles, "tend.view.tsx": view }, "local", delegate)
  const receipt = await setup.host.installPreparedCreate(setup.input)
  const owner = setup.host.createSourcePublicationOwner()
  await setup.host.reserveSourcePublication(owner, publicationClaim(setup))
  await rename(setup.paths.canonical, join(setup.paths.root, "held-source"))
  await setup.host.tick()
  expect(stationRecord(setup.writer)?.title).toBe("Captured")
  expect(setup.host.views.get("generation", receipt.fingerprint)).toBe(builtSource(setup.prepared))
  expect(await setup.host.invokeAction("generation", "version", {})).toMatchObject({ title: "Captured" })
  expect(await pinnedController(setup.paths.stateDirectory)).toEqual(setup.input.generation.stationSource)
  await expect(setup.host.reload("generation", receipt.fingerprint)).rejects.toThrow()
  await expect(setup.host.releaseMachinePin("generation")).rejects.toThrow("reserved")
  expect(released).toEqual([])
}, 30_000)

test.each(["delegated", "durable-before-discovery"] as const)("a reservation protects prior remote ownership from pin release: %s", async ownership => {
  const claims: Array<{ stationId: string; sourceName: string; host: string }> = []
  const delegate = claimDelegate(claims)
  if (ownership === "durable-before-discovery") delegate.ready = async () => {
    if (claims.length === 0) claims.push({ stationId: "prior-remote", sourceName: "destination", host: "dev-box" })
  }
  const released: string[] = [], synced: string[] = []
  delegate.releaseStation = async id => { released.push(id) }
  delegate.syncStation = async input => { synced.push(input.stationId) }
  const setup = await installWorld(sourceFiles, "local", delegate)
  if (ownership === "delegated") {
    await materialize(setup.paths.canonical, capture({ ...sourceFiles,
      "tend.station.ts": controller.replace('id: "generation"', 'id: "prior-remote"')
        .replace('defineStation, local }', 'defineStation, local, ssh }')
        .replace('local({ terminal })', 'ssh({ host: "test@remote", terminal })'),
    }))
    await setup.host.tick()
    expect(synced).toEqual(["prior-remote"])
  }
  const owner = setup.host.createSourcePublicationOwner()
  await setup.host.reserveSourcePublication(owner, publicationClaim(setup, "destination", "new-station"))
  await expect(setup.host.releaseMachinePin("prior-remote")).rejects.toThrow("reserved")
  expect(released).toEqual([])
}, 30_000)

test("only the owning destination-bound reservation can install and release", async () => {
  const setup = await installWorld({ ...sourceFiles, "tend.view.tsx": view })
  const owner = setup.host.createSourcePublicationOwner(), foreign = setup.host.createSourcePublicationOwner()
  const reservation = await setup.host.reserveSourcePublication(owner, publicationClaim(setup))
  expect(await setup.host.reserveSourcePublication(owner, publicationClaim(setup))).toBe(reservation)
  await expect(setup.host.releaseSourcePublication(foreign, reservation)).rejects.toThrow("owner")
  await expect(setup.host.reserveSourcePublication({} as typeof owner, publicationClaim(setup))).rejects.toThrow("owner")
  await expect(setup.host.releaseSourcePublication(owner, {} as typeof reservation)).rejects.toThrow("reservation")
  await expect(setup.host.installPreparedCreate(setup.input)).rejects.toThrow("reserved")
  await expect(setup.host.installPreparedCreate({ ...setup.input, reservation: { owner: foreign, handle: reservation } })).rejects.toThrow("owner")
  await expect(setup.host.installPreparedCreate({ ...setup.input, expectedParentIdentity: { device: "0", inode: "0" }, reservation: { owner, handle: reservation } })).rejects.toThrow("reservation")
  await expect(setup.host.installPreparedCreate({ ...setup.input, directoryName: "different", reservation: { owner, handle: reservation } })).rejects.toThrow("reservation")
  await expect(setup.host.installPreparedCreate({ ...setup.input, generation: { ...setup.input.generation, config: { ...setup.input.generation.config, id: "different" } }, reservation: { owner, handle: reservation } })).rejects.toThrow("reservation")
  const receipt = await setup.host.installPreparedCreate({ ...setup.input, reservation: { owner, handle: reservation } })
  await writeFile(join(setup.paths.canonical, "tend.view.tsx"), view.replace("37px", "57px"))
  await setup.host.tick()
  expect(setup.host.readyVersion("generation")).toBeUndefined()
  expect(setup.host.views.get("generation", receipt.fingerprint)).toBe(builtSource(setup.prepared))
  await setup.host.releaseSourcePublication(owner, reservation)
  await setup.host.tick()
  expect(setup.host.readyVersion("generation")).toBeDefined()
}, 30_000)

test("recorded canonical recovery requires its owning reservation and exact tree before activation", async () => {
  const setup = await installWorld({ ...sourceFiles, "tend.view.tsx": view })
  const { publishSource, ...input } = setup.input
  const publishedSource = await publishSource()
  const owner = setup.host.createSourcePublicationOwner()
  const handle = await setup.host.reserveSourcePublication(owner, publicationClaim(setup))
  await expect(setup.host.installPreparedCreate({ ...input, publishedSource,
    reservation: { owner: setup.host.createSourcePublicationOwner(), handle } })).rejects.toThrow("owner")
  await expect(setup.host.installPreparedCreate({ ...input,
    publishedSource: { ...publishedSource, treeIdentity: { ...publishedSource.treeIdentity, inode: "0" } },
    reservation: { owner, handle } })).rejects.toThrow("tree changed")
  expect(setup.writer.current().stations).toEqual([])
  const receipt = await setup.host.installPreparedCreate({ ...input, publishedSource, reservation: { owner, handle } })
  expect(await setup.host.invokeAction("generation", "version", {})).toMatchObject({ title: "Captured" })
  expect(setup.host.views.get("generation", receipt.fingerprint)).toBe(builtSource(setup.prepared))
  await expect(setup.host.installPreparedCreate({ ...input, publishedSource, reservation: { owner, handle } })).rejects.toThrow("owned")
}, 30_000)

test("reservation capacity, duplicate claims and foreign host capabilities refuse without replacing custody", async () => {
  const setup = await installWorld()
  const owner = setup.host.createSourcePublicationOwner()
  const handles = []
  for (let index = 0; index < 64; index++) handles.push(await setup.host.reserveSourcePublication(owner,
    publicationClaim(setup, `source-${index}`, `station-${index}`, index.toString(16).padStart(64, "0"))))
  await expect(setup.host.reserveSourcePublication(owner, publicationClaim(setup))).rejects.toThrow("capacity")
  await expect(setup.host.reserveSourcePublication(owner, publicationClaim(setup, "source-0", "different", "0".repeat(64)))).rejects.toThrow("reserved")
  const anotherHost = startHost(setup.paths, setup.writer)
  await expect(anotherHost.reserveSourcePublication(owner, publicationClaim(setup))).rejects.toThrow("owner")
  await expect(anotherHost.releaseSourcePublication(anotherHost.createSourcePublicationOwner(), handles[0]!)).rejects.toThrow("reservation")
  await setup.host.releaseSourcePublication(owner, handles[0]!)
  await setup.host.reserveSourcePublication(owner, publicationClaim(setup, "source-0"))
  await expect(setup.host.releaseSourcePublication(owner, handles[0]!)).rejects.toThrow("reservation")
}, 30_000)

test.each(["stop", "root"] as const)("%s joins a held poll before refusing queued reservation admission", async shutdown => {
  const setup = await installWorld()
  const owner = setup.host.createSourcePublicationOwner()
  const gate = setup.holdNextWrite()
  const poll = setup.host.tick()
  await gate.entered.promise
  const reservation = setup.host.reserveSourcePublication(owner, publicationClaim(setup)).then(() => undefined, error => error)
  let closed = false
  const stop = (shutdown === "stop" ? setup.host.stop() : runtime.dispose()).then(() => { closed = true })
  await Promise.resolve()
  expect(closed).toBe(false)
  gate.released.resolve()
  await poll; await stop
  expect(await reservation).toBeInstanceOf(Error)
}, 30_000)

const replacementWorld = async (files: Record<string, string> = { ...sourceFiles, "facts.json": '{"title":"Replacement"}', "tend.view.tsx": view }, overrides: HostOverrides = {}, originalController = controller, remote?: RemoteStationDelegate) => {
  const setup = await installWorld({ ...sourceFiles, "tend.station.ts": originalController, "tend.view.tsx": view }, "local", remote, overrides)
  const createOwner = remote?.publicationReceipt ? setup.host.createSourcePublicationOwner() : undefined
  const createHandle = createOwner && await setup.host.reserveSourcePublication(createOwner, publicationClaim(setup, "destination", "generation", "c".repeat(64)))
  const oldReceipt = await setup.host.installPreparedCreate(createHandle && createOwner
    ? { ...setup.input, reservation: { owner: createOwner, handle: createHandle } } : setup.input)
  if (createHandle && createOwner) await setup.host.releaseSourcePublication(createOwner, createHandle)
  const source = capture(files)
  const prepared = await prepare(source, setup.paths.stateDirectory)
  const staging = join(setup.paths.root, "replacement")
  await mkdir(staging)
  const stagingParent = setup.filesystem.openRoot(staging)
  const tree = setup.filesystem.createTree(stagingParent, "ready", source)
  const preparedDirectory = join(staging, "ready")
  const [fingerprint] = await fingerprints([preparedDirectory])
  const oldDirectory = setup.filesystem.openDirectory(setup.parent, "destination")
  const inspected = setup.filesystem.inspectTree(oldDirectory); oldDirectory.close()
  const expectedSource = { name: "destination", parentIdentity: setup.filesystem.identity(setup.parent),
    treeIdentity: inspected.identity, source: inspected.source, directories: inspected.directories }
  const oldTree = setup.filesystem.adoptTree(setup.parent, expectedSource)
  const owner = setup.host.createSourcePublicationOwner()
  const requestKey = "e".repeat(64)
  const handle = await setup.host.reserveSourcePublication(owner, { ...publicationClaim(setup, "destination", prepared.config.id, requestKey), expectedStationId: "generation" })
  let exchanges = 0
  const replacement: PreparedStationReplacement = {
    directoryName: "destination", filesystem: setup.filesystem, expectedParentIdentity: setup.input.expectedParentIdentity,
    expectedStationId: "generation", expectedSource, preparedSource: setup.filesystem.describeOwnedTree(tree), preparedDirectory, source, requestKey, reservation: { owner, handle },
    generation: { buildId: TEND_BUILD_ID, config: prepared.config, stationSource: Buffer.from(prepared.controllerSource, "base64"),
      view: prepared.view, fingerprints: fingerprint! },
    publishSource: () => { exchanges++; return setup.filesystem.exchangeOwnedTrees(tree, oldTree).left },
  }
  return { ...setup, replacement, oldReceipt, preparedReplacement: prepared, exchanges: () => exchanges }
}

test("a remote replacement ships its source reading so the next edit can read it", async () => {
  const sshController = controller.replace("defineStation, local", "defineStation, ssh")
    .replace("local({ terminal })", 'ssh({ host: "dev-brian", terminal })')
  let reading: Parameters<RemoteStationDelegate["syncStation"]>[0]["source"]
  let sourceDirectory = "", published = false
  const remote: RemoteStationDelegate = {
    ready: async () => {}, ownershipForSource: () => undefined, machineForStation: () => undefined, ownershipClaims: () => [],
    publicationOwnershipForSource: () => published ? { stationId: "generation", sourceDirectory,
      machineId: "brian@dev.internal", fingerprint: "old", host: "dev-brian" } : undefined,
    retirePublication: async () => { published = false },
    syncStation: async input => { reading = input.source },
    publicationReceipt: async (_id, fingerprint) => ({ fingerprint, revision: 41, machine: "brian@dev.internal", viewStatus: "built" }),
    removeStation: async () => true, releaseStation: async () => {}, setReloadFailure() {}, setCarryCondition() {}, setCollision() {}, reconcileSources: async () => {},
  }
  const setup = await replacementWorld({ ...sourceFiles, "tend.station.ts": sshController,
    "facts.json": '{"title":"Replacement"}', "tend.view.tsx": view }, {}, sshController, remote)
  sourceDirectory = setup.paths.canonical
  published = true
  const receipt = await setup.host.installPreparedReplacement(setup.replacement)
  if ("status" in receipt) throw new Error(receipt.reason)
  expect(reading).toEqual({ destinationName: "destination", sourceDigest: setup.replacement.source.sourceDigest,
    manifest: setup.replacement.source.manifest })
}, 30_000)

test.each(["sync", "activate", "arbitrary"] as const)("remote replacement handles %s failure within its bound publication", async failure => {
  const machineId = "brian@dev.internal"
  const sshController = controller.replace("defineStation, local", "defineStation, ssh")
    .replace("local({ terminal })", 'ssh({ host: "dev-brian", terminal })')
  let sourceDirectory = "", current = false, fail = false, calls = 0, activations = 0
  const invocationIds: string[] = []
  const remote: RemoteStationDelegate = {
    ready: async () => {}, ownershipForSource: () => undefined, machineForStation: () => undefined, ownershipClaims: () => [],
    publicationOwnershipForSource: () => current ? { stationId: "generation", sourceDirectory, machineId, fingerprint: "old", host: "dev-brian" } : undefined,
    retirePublication: async () => { current = false },
    syncStation: async (_input, _beforeSync, publication) => {
      calls++
      if (fail && failure === "sync" && calls === 2) {
        expect(publication).toBe(true)
        throw new MachineUnavailable({ machineId })
      }
      if (fail && failure === "arbitrary" && calls === 2) throw new Error("unsafe remote disagreement")
    },
    publicationReceipt: async (_id, fingerprint, invocationId) => {
      activations++
      invocationIds.push(invocationId)
      if (fail && failure === "activate" && activations === 2) throw new MachineUnavailable({ machineId })
      return { fingerprint, revision: fail ? 83 : 41, machine: machineId, viewStatus: "built" }
    },
    removeStation: async () => true, releaseStation: async () => {}, setReloadFailure() {}, setCarryCondition() {}, setCollision() {}, reconcileSources: async () => {},
  }
  const setup = await replacementWorld({ ...sourceFiles, "tend.station.ts": sshController,
    "facts.json": '{"title":"Replacement"}', "tend.view.tsx": view }, {}, sshController, remote)
  sourceDirectory = setup.paths.canonical
  current = true
  fail = true
  if (failure === "arbitrary") {
    await expect(setup.host.installPreparedReplacement(setup.replacement)).rejects.toThrow("unsafe remote disagreement")
    expect(setup.exchanges()).toBe(1)
    expect(calls).toBe(2)
    expect(activations).toBe(1)
    return
  }
  const receipt = await setup.host.installPreparedReplacement(setup.replacement)
  if ("status" in receipt) throw new Error(receipt.reason)
  expect(receipt).toMatchObject({ fingerprint: setup.replacement.generation.fingerprints.whole, revision: 83, machine: machineId })
  expect(setup.exchanges()).toBe(1)
  expect(calls).toBe(failure === "sync" ? 3 : 2)
  expect(activations).toBe(failure === "sync" ? 2 : 3)
  expect(new Set(invocationIds.slice(1)).size).toBe(1)
  const retained = setup.writer.current().invocations[JSON.stringify(["station-source-replacement", setup.replacement.requestKey])]
  expect(retained?.outcome).toBe("result")
  if (retained?.outcome !== "result") throw new Error("missing historical receipt")
  expect(retained.result).toMatchObject({ revision: 83 })
  expect(await setup.host.installPreparedReplacement(setup.replacement)).toEqual(receipt)
  expect(setup.exchanges()).toBe(1)
}, 30_000)

test.each(["station-id", "host"] as const)("remote replacement moving %s does not retry a typed outage", async change => {
  const machineId = "brian@dev.internal"
  const sshController = controller.replace("defineStation, local", "defineStation, ssh")
    .replace("local({ terminal })", 'ssh({ host: "dev-brian", terminal })')
  const replacementController = change === "station-id" ? sshController.replace('id: "generation"', 'id: "successor"')
    : sshController.replace('host: "dev-brian"', 'host: "other-host"')
  let sourceDirectory = "", current = false, fail = false, syncs = 0
  const remote: RemoteStationDelegate = {
    ready: async () => {}, ownershipForSource: () => undefined, machineForStation: () => undefined, ownershipClaims: () => [],
    publicationOwnershipForSource: () => current ? { stationId: "generation", sourceDirectory, machineId, fingerprint: "old", host: "dev-brian" } : undefined,
    retirePublication: async () => { current = false },
    syncStation: async () => { syncs++; if (fail) throw new MachineUnavailable({ machineId }) },
    publicationReceipt: async (_id, fingerprint) => {
      current = true
      return { fingerprint, revision: 41, machine: machineId, viewStatus: "built" }
    },
    removeStation: async () => true, releaseStation: async () => {}, setReloadFailure() {}, setCarryCondition() {}, setCollision() {}, reconcileSources: async () => {},
  }
  const setup = await replacementWorld({ ...sourceFiles, "tend.station.ts": replacementController,
    "facts.json": '{"title":"Replacement"}', "tend.view.tsx": view }, {}, sshController, remote)
  sourceDirectory = setup.paths.canonical
  current = true
  fail = true
  await expect(setup.host.installPreparedReplacement(setup.replacement)).rejects.toBeInstanceOf(MachineUnavailable)
  expect(syncs).toBe(2)
  expect(setup.exchanges()).toBe(1)
}, 30_000)

test("prepared replacement keeps the old whole pair callable until the accepted handoff and retains one receipt", async () => {
  const setup = await replacementWorld()
  const gate = setup.holdNextWrite()
  const pending = setup.host.installPreparedReplacement(setup.replacement)
  await gate.entered.promise
  expect(setup.exchanges()).toBe(0)
  expect(await activeTitle(setup.host)).toBe("Captured")
  expect(stationRecord(setup.writer)?.view?.fingerprint).toBe(setup.oldReceipt.fingerprint)
  gate.released.resolve()
  const receipt = await pending
  if ("status" in receipt) throw new Error(receipt.reason)
  expect(setup.exchanges()).toBe(1)
  expect(await activeTitle(setup.host)).toBe("Replacement")
  expect(setup.host.views.get("generation", receipt.fingerprint)).toBe(builtSource(setup.preparedReplacement))
  expect(await setup.host.installPreparedReplacement(setup.replacement)).toEqual(receipt)
  expect(setup.exchanges()).toBe(1)
  await setup.host.releaseSourcePublication(setup.replacement.reservation.owner, setup.replacement.reservation.handle)
  await setup.host.tick()
  expect(stationRecord(setup.writer)?.title).toBe("Replacement")
}, 30_000)

test.each(["view", "cadence", "id", "source", "parent", "stage"] as const)("prepared replacement refuses invalid %s before exchange and preserves its old pair", async defect => {
  const setup = await replacementWorld(defect === "view" ? { ...sourceFiles, "tend.view.tsx": "export default function (" } : undefined)
  const input = setup.replacement
  if (defect === "cadence") Object.assign(input.generation, { config: { ...input.generation.config, loop: { every: "invalid", run: async () => {} } } })
  if (defect === "id") Object.assign(input, { expectedStationId: "different" })
  if (defect === "source") await writeFile(join(setup.paths.canonical, "facts.json"), '{"title":"External"}')
  if (defect === "parent") Object.assign(input, { expectedParentIdentity: { ...input.expectedParentIdentity, inode: "0" } })
  if (defect === "stage") await writeFile(join(input.preparedDirectory, "facts.json"), '{"title":"External"}')
  await expect(setup.host.installPreparedReplacement(input)).rejects.toThrow()
  expect(setup.exchanges()).toBe(0)
  expect(await activeTitle(setup.host)).toBe("Captured")
  expect(stationRecord(setup.writer)?.view?.fingerprint).toBe(setup.oldReceipt.fingerprint)
  if (defect === "source") await writeFile(join(setup.paths.canonical, "facts.json"), '{"title":"Captured"}')
  if (defect === "stage") await writeFile(join(input.preparedDirectory, "facts.json"), '{"title":"Replacement"}')
}, 30_000)

test.each(["before-persist", "accepted-before-handoff"] as const)("prepared replacement leaves exchanged source fenced after %s failure", async failure => {
  const setup = await replacementWorld()
  setup.failNextWrite(failure)
  await expect(setup.host.installPreparedReplacement(setup.replacement)).rejects.toThrow()
  expect(setup.exchanges()).toBe(1)
  expect(await readFile(join(setup.paths.canonical, "facts.json"), "utf8")).toBe('{"title":"Replacement"}')
  expect(await activeTitle(setup.host)).toBe("Captured")
  const key = JSON.stringify(["station-source-replacement", setup.replacement.requestKey])
  expect(setup.writer.current().retainedInvocations.includes(key)).toBe(failure === "accepted-before-handoff")
  await expect(setup.host.reload("generation")).rejects.toThrow()
  await setup.host.tick()
  expect(setup.exchanges()).toBe(1)
  expect(await activeTitle(setup.host)).toBe("Captured")
}, 30_000)

test("prepared replacement rejects adapter preparation against the latest document before exchange", async () => {
  let reject = false
  let latestSessions: unknown
  const setup = await replacementWorld(undefined, { sessions: {
    verbsFor: () => new Proxy({} as import("../sessions/tend-handle").SessionVerbs, { get: () => () => { throw new Error("unused session verb") } }),
    prepareAdapterRegistry: (_update, document) => {
      if (reject) {
        latestSessions = document.stations.find(station => station.id === "generation")?.sessions
        throw new Error("registry refused")
      }
      return { commit() {} }
    },
  } })
  const gate = setup.holdNextWrite()
  const pending = setup.host.installPreparedReplacement(setup.replacement)
  await gate.entered.promise
  await setup.writer.write(document => ({ ...document, stations: document.stations.map(station =>
    station.id === "generation" ? { ...station, sessions: [historicalSession] } : station) }))
  reject = true; gate.released.resolve()
  await expect(pending).rejects.toThrow("registry refused")
  expect(latestSessions).toEqual([historicalSession])
  expect(setup.exchanges()).toBe(0)
  expect(await activeTitle(setup.host)).toBe("Captured")
}, 30_000)

test("prepared view-only replacement preserves the running controller closure", async () => {
  const key = `replacement_${crypto.randomUUID().replaceAll("-", "")}`
  const counted = controller.replace('export default defineStation', `const evaluated = globalThis[${JSON.stringify(key)}] = (globalThis[${JSON.stringify(key)}] ?? 0) + 1;\nexport default defineStation`)
    .replace("return { title, loadedFrom: import.meta.url }", "return { title, evaluated }")
  const setup = await replacementWorld({ ...sourceFiles, "tend.station.ts": counted, "tend.view.tsx": view.replace("37px", "41px") }, {}, counted)
  expect((globalThis as Record<string, unknown>)[key]).toBe(2)
  const before = await setup.host.invokeAction("generation", "version", {})
  const receipt = await setup.host.installPreparedReplacement(setup.replacement)
  if ("status" in receipt) throw new Error(receipt.reason)
  expect(await setup.host.invokeAction("generation", "version", {})).toEqual(before)
  expect(setup.host.views.get("generation", receipt.fingerprint)).toBe(builtSource(setup.preparedReplacement))
  delete (globalThis as Record<string, unknown>)[key]
}, 30_000)

test("an authored action can replace its own activation without waiting for its own retirement", async () => {
  let setup: Awaited<ReturnType<typeof replacementWorld>>
  const self = controller.replace("async run() { return { title, loadedFrom: import.meta.url } }", `async run(tend) { return await tend.stations.load({ requestId: "self", source: { machine: "local", directory: "/unused" }, destinationName: "destination", operation: { kind: "create" } }) }`)
  setup = await replacementWorld(undefined, { loadStation: async () => {
    const receipt = await setup.host.installPreparedReplacement(setup.replacement)
    if ("status" in receipt) throw new Error(receipt.reason)
    return { requestId: "self", stationId: "generation", sourceDigest: setup.replacement.source.sourceDigest,
      destinationName: "destination", activation: { machine: "local", ...receipt }, viewStatus: "built" }
  } }, self)
  const answer = await setup.host.invokeAction("generation", "version", {}) as { requestId: string }
  expect(answer.requestId).toBe("self")
  expect(await activeTitle(setup.host)).toBe("Replacement")
}, 30_000)

const historicalSession = { id: "survivor", callsign: "called-survivor", identityRevision: 0, displayName: "Survivor", alive: true, machine: "local", terminal: "old-terminal",
  terminalSessionId: "old-session", token: "historical-token", launch: { executable: "sh" }, card: { station: null, agent: null }, asks: [], board: { template: { id: "blank", regions: [] }, proposals: [] } }

test("prepared replacement changing ID preserves historical sessions and the old unavailable region", async () => {
  const setup = await replacementWorld({ ...sourceFiles, "tend.station.ts": controller.replace('id: "generation"', 'id: "successor"'), "tend.view.tsx": view })
  await setup.writer.write(document => ({ ...document, stations: document.stations.map(station => ({ ...station,
    sessions: [historicalSession], draw: { retained: true }, defaults: { agent: { model: { provider: "test", modelId: "old" } } } })) }))
  await setup.host.installPreparedReplacement(setup.replacement)
  expect(stationRecord(setup.writer)?.sessions).toEqual([historicalSession])
  expect(stationRecord(setup.writer)?.draw).toEqual({ retained: true })
  expect(stationRecord(setup.writer)?.conditions.map(condition => condition.kind)).toContain("station-unavailable")
  expect(stationRecord(setup.writer, "successor")?.sessions).toEqual([])
  await expect(setup.host.invokeAction("generation", "version", {})).rejects.toThrow()
  expect(await activeTitle(setup.host, "successor")).toBe("Captured")
}, 30_000)

test("prepared replacement refuses a competing directory and preserves both source trees", async () => {
  const setup = await replacementWorld({ ...sourceFiles, "tend.station.ts": controller.replace('id: "generation"', 'id: "competing"') })
  await materialize(join(setup.paths.stationsRoot, "competitor"), setup.replacement.source)
  expect(await setup.host.installPreparedReplacement(setup.replacement)).toEqual({ status: "rejected", reason: "ownership" })
  expect(setup.exchanges()).toBe(0)
  expect(await activeTitle(setup.host)).toBe("Captured")
}, 30_000)

test("identical prepared replacement is an accepted no-op with one bound witness", async () => {
  const setup = await replacementWorld({ ...sourceFiles, "tend.view.tsx": view })
  const receipt = await setup.host.installPreparedReplacement(setup.replacement)
  if ("status" in receipt) throw new Error(receipt.reason)
  expect(receipt.fingerprint).toBe(setup.oldReceipt.fingerprint)
  expect(setup.exchanges()).toBe(0)
  expect(await setup.host.installPreparedReplacement(setup.replacement)).toEqual(receipt)
  await expect(setup.host.installPreparedReplacement({ ...setup.replacement, expectedStationId: "rebound" })).rejects.toThrow("reservation")
}, 30_000)

test("prepared create rechecks the configured parent while its write is queued", async () => {
  const setup = await installWorld()
  const gate = setup.holdNextWrite()
  const pending = setup.host.installPreparedCreate(setup.input)
  await gate.entered.promise
  const saved = `${setup.paths.stationsRoot}-saved`
  const competing = join(setup.paths.root, "competing-stations")
  await materialize(join(competing, "destination"), setup.source)
  await rename(setup.paths.stationsRoot, saved)
  await symlink(competing, setup.paths.stationsRoot)
  try {
    gate.released.resolve()
    await expect(pending).rejects.toThrow("destination parent changed")
    expect(stationRecord(setup.writer)).toBeUndefined()
    expect(await readFile(join(saved, "destination", "facts.json"), "utf8")).toBe('{"title":"Captured"}')
    expect(await readFile(join(competing, "destination", "facts.json"), "utf8")).toBe('{"title":"Captured"}')
  } finally { await rm(setup.paths.stationsRoot); await rename(saved, setup.paths.stationsRoot) }
}, 30_000)

test.each(["canonical", "prepared"] as const)("prepared replacement rechecks %s inode immediately before exchange", async target => {
  const setup = await replacementWorld()
  const gate = setup.holdNextWrite()
  const pending = setup.host.installPreparedReplacement(setup.replacement)
  await gate.entered.promise
  const path = target === "canonical" ? setup.paths.canonical : setup.replacement.preparedDirectory
  const saved = `${path}-saved`
  await rename(path, saved)
  await materialize(path, target === "canonical" ? setup.source : setup.replacement.source)
  try {
    gate.released.resolve()
    await expect(pending).rejects.toThrow()
    expect(setup.exchanges()).toBe(0)
    expect(await activeTitle(setup.host)).toBe("Captured")
  } finally { await rm(path, { recursive: true }); await rename(saved, path) }
}, 30_000)

test("prepared replacement keeps its accepted witness when pin persistence fails", async () => {
  const setup = await replacementWorld()
  const pins = join(setup.paths.stateDirectory, "station-pins")
  const saved = `${pins}-saved`
  await rename(pins, saved)
  await writeFile(pins, "blocked")
  try {
    await expect(setup.host.installPreparedReplacement(setup.replacement)).rejects.toThrow()
    expect(setup.exchanges()).toBe(1)
    expect(await activeTitle(setup.host)).toBe("Replacement")
    const key = JSON.stringify(["station-source-replacement", setup.replacement.requestKey])
    expect(setup.writer.current().retainedInvocations).toContain(key)
    const replay = await setup.host.installPreparedReplacement(setup.replacement)
    if ("status" in replay) throw new Error(replay.reason)
    expect(replay.fingerprint).toBe(setup.replacement.generation.fingerprints.whole)
    expect(setup.exchanges()).toBe(1)
  } finally { await rm(pins); await rename(saved, pins) }
}, 30_000)

test("prepared replacement serializes queued poll, reload and reservation release", async () => {
  const setup = await replacementWorld()
  const gate = setup.holdNextWrite()
  const pending = setup.host.installPreparedReplacement(setup.replacement)
  await gate.entered.promise
  let polled = false, released = false
  const poll = setup.host.tick().then(() => { polled = true })
  const reload = setup.host.reload("generation", setup.replacement.generation.fingerprints.whole).then(() => "accepted", () => "refused")
  const release = setup.host.releaseSourcePublication(setup.replacement.reservation.owner, setup.replacement.reservation.handle).then(() => { released = true })
  await Promise.resolve()
  expect(polled).toBe(false)
  expect(released).toBe(false)
  gate.released.resolve()
  await pending
  await poll
  expect(await reload).toBe("refused")
  await release
  expect(await activeTitle(setup.host)).toBe("Replacement")
  expect(setup.exchanges()).toBe(1)
}, 30_000)

test("replacement recovery repairs an accepted document without a runtime handoff before returning its witness", async () => {
  const setup = await replacementWorld()
  setup.failNextWrite("accepted-before-handoff")
  await expect(setup.host.installPreparedReplacement(setup.replacement)).rejects.toThrow()
  expect((await setup.host.invokeAction("generation", "version", {}) as { title: string }).title).toBe("Captured")
  const acceptedRevision = setup.writer.current().revision
  const receipt = await setup.host.installPreparedReplacement({ ...setup.replacement, recovery: { layout: "exchanged" } })
  if ("status" in receipt) throw new Error(receipt.reason)
  expect(receipt.revision).toBe(acceptedRevision)
  expect(setup.writer.current().revision).toBeGreaterThan(acceptedRevision)
  expect((await setup.host.invokeAction("generation", "version", {}) as { title: string }).title).toBe("Replacement")
  expect(setup.exchanges()).toBe(1)
  const pin = await readStationPin({ stateDirectory: setup.paths.stateDirectory, directoryName: "destination" })
  expect("pin" in pin && pin.pin.fingerprint).toBe(receipt.fingerprint)
}, 30_000)

test("replacement recovery refuses changed displaced source despite a retained acceptance witness", async () => {
  const setup = await replacementWorld()
  await setup.host.installPreparedReplacement(setup.replacement)
  const path = join(setup.replacement.preparedDirectory, "facts.json")
  await writeFile(path, '{"title":"Changed displaced source"}')
  try {
    await expect(setup.host.installPreparedReplacement({ ...setup.replacement, recovery: { layout: "exchanged" } })).rejects.toThrow("prepared source changed")
    expect(setup.exchanges()).toBe(1)
  } finally { await writeFile(path, '{"title":"Captured"}') }
}, 30_000)


test("replacement preflight knows a remote owner by the directory, not its spelling: the ledger's path through a symlinked stations root is this destination, a sibling is not", async () => {
  let owner: { sourceDirectory: string } | undefined
  const remote: RemoteStationDelegate = { ready: async () => {}, ownershipForSource: () => undefined, machineForStation: () => undefined, ownershipClaims: () => [],
    publicationOwnershipForSource: () => owner === undefined ? undefined : { stationId: "generation", sourceDirectory: owner.sourceDirectory, machineId: "brian@dev.internal", fingerprint: "1" },
    syncStation: async () => {}, removeStation: async () => true, releaseStation: async () => {}, setReloadFailure() {}, setCarryCondition() {}, setCollision() {}, reconcileSources: async () => {},
  }
  const setup = await installWorld(sourceFiles, "local", remote)
  await setup.host.installPreparedCreate(setup.input)
  const linkedRoot = join(setup.paths.root, "stations-through-a-link")
  await symlink(setup.paths.stationsRoot, linkedRoot)
  const destination = setup.filesystem.openDirectory(setup.parent, "destination")
  const expectedSourceDigest = setup.filesystem.inspectTree(destination).source.sourceDigest; destination.close()
  const input = { directoryName: "destination", expectedStationId: "generation", expectedSourceDigest,
    expectedParentIdentity: setup.input.expectedParentIdentity, filesystem: setup.filesystem }
  owner = { sourceDirectory: join(linkedRoot, "destination") }
  expect(await setup.host.preflightReplacement(input)).toEqual({ status: "ready" })
  owner = { sourceDirectory: join(linkedRoot, "competitor") }
  expect(await setup.host.preflightReplacement(input)).toEqual({ status: "rejected", reason: "ownership" })
}, 30_000)

test("replacement preflight rejects mismatched expectations without publication or exclusion", async () => {
  const setup = await replacementWorld()
  await setup.host.releaseSourcePublication(setup.replacement.reservation.owner, setup.replacement.reservation.handle)
  const input = { directoryName: "destination", expectedStationId: "generation", expectedSourceDigest: setup.source.sourceDigest,
    expectedParentIdentity: setup.input.expectedParentIdentity, filesystem: setup.filesystem }
  const revision = setup.writer.current().revision
  expect(await setup.host.preflightReplacement({ ...input, expectedStationId: "wrong" })).toEqual({ status: "rejected", reason: "expected-station" })
  expect(await setup.host.preflightReplacement({ ...input, expectedSourceDigest: "f".repeat(64) })).toEqual({ status: "rejected", reason: "expected-source" })
  expect(await setup.host.preflightReplacement(input)).toEqual({ status: "ready" })
  expect(setup.writer.current().revision).toBe(revision)
  expect(setup.exchanges()).toBe(0)
  expect(await activeTitle(setup.host)).toBe("Captured")
  const handle = await setup.host.reserveSourcePublication(setup.replacement.reservation.owner,
    { ...publicationClaim(setup, "destination", "generation", "f".repeat(64)), expectedStationId: "generation" })
  await setup.host.releaseSourcePublication(setup.replacement.reservation.owner, handle)
}, 30_000)


test("accepted no-op recovery cannot turn a later ownership refusal into terminal rejection", async () => {
  const setup = await replacementWorld({ ...sourceFiles, "tend.view.tsx": view })
  const receipt = await setup.host.installPreparedReplacement(setup.replacement)
  if ("status" in receipt) throw new Error(receipt.reason)
  await materialize(join(setup.paths.stationsRoot, "competitor"), setup.replacement.source)
  await expect(setup.host.installPreparedReplacement({ ...setup.replacement, recovery: { layout: "unchanged" } })).rejects.toThrow("duplicate declarations")
  expect(setup.exchanges()).toBe(0)
  expect(await setup.host.installPreparedReplacement(setup.replacement)).toEqual(receipt)
}, 30_000)
