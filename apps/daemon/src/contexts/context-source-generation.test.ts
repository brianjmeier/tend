/** Retained-generation boundary proof; no journal or canonical publisher. */
import { afterEach, beforeEach, expect, test } from "bun:test"
import { mkdir, mkdtemp, readFile, realpath, rename, rm, stat, symlink, writeFile } from "node:fs/promises"
import { dirname, join } from "node:path"
import { tmpdir } from "node:os"
import { createDaemonRuntime, type DaemonRuntime } from "../runtime/daemon-runtime"
import { createContextSourceManifest, type CapturedContextSource } from "./context-source-snapshot"
import { digestEncodedContextTransferFiles } from "./context-transfer"
import { prepareCapturedContextSource } from "./context-source-build"
import { fingerprintContextDirectories } from "./context-discovery"
import { buildContextViewModule } from "./context-view"
import { readContextPin, writeContextPin, type ContextPinView } from "./context-pin"
import { startContextHosting, type ContextHost, type RemoteContextDelegate } from "./context-hosting"
import { openStateWriter, type StateWriter } from "../state/state-writer"
import { TEND_BUILD_ID } from "../../../../packages/protocol/src/wire-vocabulary"
import { openContextSourceFilesystem, type ContextSourceFilesystem } from "./context-source-filesystem"

let runtime: DaemonRuntime
const roots: string[] = []
const hosts: ContextHost[] = []
const writers: StateWriter[] = []
const filesystems: ContextSourceFilesystem[] = []
beforeEach(() => { runtime = createDaemonRuntime() })
afterEach(async () => {
  for (const host of hosts.splice(0)) await host.stop()
  await runtime.dispose()
  for (const writer of writers.splice(0)) await writer.close()
  for (const filesystem of filesystems.splice(0)) filesystem.close()
  for (const root of roots.splice(0)) await rm(root, { recursive: true })
})

const capture = (source: Record<string, string>): CapturedContextSource => {
  const bytes = Object.entries(source).map(([path, contents]) => ({ path, bytes: Buffer.from(contents) }))
  const files = bytes.map(({ path, bytes }) => ({ path, contents: bytes.toString("base64") }))
  return { manifest: createContextSourceManifest(bytes), files, sourceDigest: digestEncodedContextTransferFiles(files) }
}
const materialize = async (directory: string, source: CapturedContextSource) => {
  for (const file of source.files) {
    const path = join(directory, file.path)
    await mkdir(dirname(path), { recursive: true })
    await writeFile(path, Buffer.from(file.contents, "base64"))
  }
}
const world = async () => {
  const root = await mkdtemp(join(await realpath(tmpdir()), "tend-generation-"))
  roots.push(root)
  await mkdir(join(root, "state"), { mode: 0o700 })
  return {
    root,
    stage: join(root, "private", "ready-request"),
    contextsRoot: join(root, "configuration", "contexts"),
    canonical: join(root, "configuration", "contexts", "destination"),
    stateDirectory: join(root, "state"),
  }
}
const controller = `
import { defineContext, local } from "tend"
import { title } from "./lib"
const terminal = { id: "test", spawn: () => ({ result: Promise.resolve("one"), retire: async () => {} }), alive: async () => true, kill: async () => {}, attach: () => ({ argv: ["test"] }) }
export default defineContext({ id: "generation", title, machine: local({ terminal }), actions: {
  version: { description: "Read the loaded bundle", input: {}, async run() { return { title, loadedFrom: import.meta.url } } }
} })
`
const sourceFiles = {
  "tend.context.ts": controller,
  "lib/index.ts": 'import facts from "../facts.json"; export const title = facts.title',
  "facts.json": '{"title":"Captured"}',
}
const view = 'import { title } from "./lib"; export default function View() { return <div className="p-[37px]">{title}</div> }'
const prepare = (source: CapturedContextSource, stateDirectory: string) => prepareCapturedContextSource({ runtime, source, stateDirectory })
const fingerprints = (paths: string[]) => fingerprintContextDirectories(paths, { runtime })
/** A daemon (re)start over the same state; every host is stopped by afterEach. */
const startHost = (paths: { contextsRoot: string; stateDirectory: string }, writer: StateWriter, options: { machineId?: string; remoteContexts?: RemoteContextDelegate } = {}) => {
  const host = startContextHosting({ runtime, writer, ...options, contextsRoot: paths.contextsRoot, stateDirectory: paths.stateDirectory, pollIntervalMs: 0 })
  hosts.push(host)
  return host
}
const contextRecord = (writer: StateWriter, id = "generation") => writer.current().contexts.find(context => context.id === id)
const builtSource = (prepared: { view: ContextPinView }) => {
  if (prepared.view.status !== "built") throw new Error("the fixture view did not build")
  return prepared.view.source
}
const pinnedController = (stateDirectory: string) => readFile(join(stateDirectory, "context-pins", "destination", "context.mjs"))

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

  // Model an existing historical pin through its public owner. This proves
  // retained artifact restoration, not a new same-process installation API.
  const viewSource = prepared.view.status === "built" ? prepared.view.source : null
  await writeContextPin({ stateDirectory: paths.stateDirectory, directoryName: "destination",
    fingerprint: canonical!.whole, activationFingerprint: canonical!.activation,
    contextSource: Buffer.from(prepared.controllerSource, "base64"), view: prepared.view })
  const pin = await readContextPin({ stateDirectory: paths.stateDirectory, directoryName: "destination" })
  if (!("pin" in pin)) throw new Error("the retained pair was refused")
  expect(await readFile(pin.pin.contextPath)).toEqual(Buffer.from(prepared.controllerSource, "base64"))
  expect(pin.pin.view).toEqual(prepared.view)
  const record = JSON.parse(await readFile(join(dirname(pin.pin.contextPath), "pin.json"), "utf8"))
  expect(record.buildId).toBe(TEND_BUILD_ID)

  const writer = await openStateWriter({ stateDirectory: paths.stateDirectory }); writers.push(writer)
  const host = startHost(paths, writer)
  await host.tick()
  const first = contextRecord(writer)!
  expect(first.title).toBe(prepared.config.title)
  expect(first.pendingVersion).toBeNull()
  if (status === "built") expect(host.views.get("generation", canonical!.whole)).toBe(viewSource!)
  if (status === "failed") {
    expect(first.view).toBeNull()
    expect(first.conditions.find(condition => condition.kind === "reload-failing")?.detail)
      .toBe(prepared.view.status === "failed" ? prepared.view.detail : undefined)
  }
  const answer = await host.invokeAction("generation", "version", {}) as { loadedFrom: string }
  expect(answer.loadedFrom).toContain("context-pins/destination/context.mjs")
  await host.tick()
  expect(contextRecord(writer)?.pendingVersion).toBeNull()
  expect(await fingerprints([paths.canonical])).toEqual([canonical!])
}, 30_000)

test.each(["controller", "view", "json"] as const)("%s changes preserve relocation identity and the correct activation boundary", async change => {
  const paths = await world()
  const files = { ...sourceFiles, "tend.view.tsx": view }
  const original = capture(files)
  await materialize(paths.stage, original)
  const [before] = await fingerprints([paths.stage])
  if (change === "controller") files["tend.context.ts"] += '\nexport const changedController = "changed"'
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

test("ordinary sibling style scans differ from captured styles without changing the context fingerprint", async () => {
  const paths = await world()
  const source = capture({ ...sourceFiles, "tend.view.tsx": view })
  await materialize(paths.canonical, source)
  const [before] = await fingerprints([paths.canonical])
  const retained = await prepare(source, paths.stateDirectory)
  await mkdir(join(paths.contextsRoot, "sibling"))
  await writeFile(join(paths.contextsRoot, "sibling", "style.tsx"), 'export const candidates = "p-[9876px]"')
  const ordinary = await buildContextViewModule(join(paths.canonical, "tend.view.tsx"))
  if (retained.view.status !== "built") throw new Error("captured view did not build")
  expect(retained.view.source).toContain("37px")
  expect(retained.view.source).not.toContain("9876px")
  expect(ordinary).toContain("9876px")
  expect(await fingerprints([paths.canonical])).toEqual([before!])
}, 30_000)

test("ambient JSX compiler configuration can refuse an ordinary view that captured preparation accepts", async () => {
  const paths = await world()
  const source = capture({ ...sourceFiles, "tend.view.tsx": view })
  await materialize(paths.canonical, source)
  await writeFile(join(paths.contextsRoot, "tsconfig.json"), '{"compilerOptions":{"jsxImportSource":"missing-ambient-jsx"}}')
  const retained = await prepare(source, paths.stateDirectory)
  expect(retained.view.status).toBe("built")
  await expect(buildContextViewModule(join(paths.canonical, "tend.view.tsx"))).rejects.toThrow()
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
  const dependency = join(paths.contextsRoot, "node_modules", "ambient-pkg")
  await mkdir(dependency, { recursive: true })
  await writeFile(join(dependency, "package.json"), '{"name":"ambient-pkg","type":"module","exports":"./index.ts"}')
  await writeFile(join(dependency, "index.ts"), 'export const label = "Ambient package"')
  expect(await buildContextViewModule(join(paths.canonical, "tend.view.tsx"))).toContain("Ambient package")
  await expect(prepare(source, paths.stateDirectory)).rejects.toThrow("captured source")
}, 30_000)

type Gate = ReturnType<typeof Promise.withResolvers<void>>

const installWorld = async (files: Record<string, string> = sourceFiles, machineId = "local", remoteContexts?: RemoteContextDelegate) => {
  const paths = await world()
  const source = capture(files)
  const prepared = await prepare(source, paths.stateDirectory)
  await materialize(paths.stage, source)
  const [fingerprint] = await fingerprints([paths.stage])
  await mkdir(paths.contextsRoot, { recursive: true })
  const filesystem = openContextSourceFilesystem(); filesystems.push(filesystem)
  const parent = filesystem.openRoot(paths.contextsRoot)
  const persisted = await openStateWriter({ stateDirectory: paths.stateDirectory }); writers.push(persisted)
  let held: { entered: Gate; released: Gate } | undefined
  const enter = async () => {
    const gate = held; held = undefined
    if (gate) { gate.entered.resolve(); await gate.released.promise }
  }
  const writer: StateWriter = { ...persisted,
    writeIfChanged: async (update, beforePublish) => { await enter(); return persisted.writeIfChanged(update, beforePublish) },
    write: async (update, beforePublish) => { await enter(); return persisted.write(update, beforePublish) },
  }
  const holdNextWrite = () => { held = { entered: Promise.withResolvers<void>(), released: Promise.withResolvers<void>() }; return held }
  const host = startHost(paths, writer, { machineId, remoteContexts })
  const input = {
    directoryName: "destination", source, filesystem,
    expectedParentIdentity: filesystem.identity(parent),
    generation: { buildId: TEND_BUILD_ID, config: prepared.config,
      contextSource: Buffer.from(prepared.controllerSource, "base64"), view: prepared.view, fingerprints: fingerprint! },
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
  return { paths, source, prepared, parent, filesystem, writer, host, input, holdNextWrite }
}
type InstallWorld = Awaited<ReturnType<typeof installWorld>>
/** A create whose publication parks until the test releases it. */
const heldInstall = (setup: InstallWorld) => {
  const entered = Promise.withResolvers<void>(), released = Promise.withResolvers<void>()
  const install = setup.host.installPreparedCreate({ ...setup.input, publishSource: async () => {
    entered.resolve(); await released.promise
    return setup.input.publishSource()
  } })
  return { install, entered, released }
}
/** The ordinary publication, recording whether it was ever reached. */
const observedPublish = (setup: InstallWorld) => {
  const seen = { called: false }
  return { seen, publishSource: async () => { seen.called = true; return setup.input.publishSource() } }
}

test("prepared create preserves its evaluated closure and exact view through polling and restart", async () => {
  const key = `generation_${crypto.randomUUID().replaceAll("-", "")}`
  const counted = controller.replace('export default defineContext', `const evaluated = globalThis[${JSON.stringify(key)}] = (globalThis[${JSON.stringify(key)}] ?? 0) + 1;\nexport default defineContext`)
    .replace("return { title, loadedFrom: import.meta.url }", "return { title, evaluated }")
  const setup = await installWorld({ ...sourceFiles, "tend.context.ts": counted, "tend.view.tsx": view })
  await mkdir(join(setup.paths.contextsRoot, "sibling"))
  await writeFile(join(setup.paths.contextsRoot, "sibling", "styles.tsx"), 'const candidates = "p-[9876px]"')
  const receipt = await setup.host.installPreparedCreate(setup.input)
  expect((globalThis as Record<string, unknown>)[key]).toBe(1)
  expect(await setup.host.invokeAction("generation", "version", {})).toEqual({ title: "Captured", evaluated: 1 })
  expect(setup.host.views.get("generation", receipt.fingerprint)).toBe(builtSource(setup.prepared))
  await setup.host.tick()
  expect((globalThis as Record<string, unknown>)[key]).toBe(1)
  expect(setup.writer.current().contexts[0]?.pendingVersion).toBeNull()
  await setup.host.stop()
  const restored = startHost(setup.paths, setup.writer)
  await restored.tick()
  expect(restored.views.get("generation", receipt.fingerprint)).toBe(builtSource(setup.prepared))
  await writeFile(join(setup.paths.canonical, "tend.view.tsx"), view.replace("37px", "43px"))
  await restored.tick()
  const pending = contextRecord(setup.writer)!.pendingVersion!
  await restored.reload("generation", pending.fingerprint)
  expect(await pinnedController(setup.paths.stateDirectory)).toEqual(Buffer.from(setup.prepared.controllerSource, "base64"))
  expect(setup.filesystem.identity(setup.parent)).toEqual(setup.input.expectedParentIdentity)
  delete (globalThis as Record<string, unknown>)[key]
}, 30_000)

test.each(["absent", "failed"] as const)("prepared %s view keeps its outcome on restart", async status => {
  const setup = await installWorld({ ...sourceFiles, ...(status === "failed" ? { "tend.view.tsx": "export default function (" } : {}) })
  await setup.host.installPreparedCreate(setup.input)
  const assertOutcome = () => {
    const context = contextRecord(setup.writer)!
    expect(context.view).toBeNull()
    expect(context.pendingVersion).toBeNull()
    expect(context.conditions.find(condition => condition.kind === "reload-failing")?.detail)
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
  await mkdir(join(setup.paths.contextsRoot, "sibling"))
  await writeFile(join(setup.paths.contextsRoot, "sibling", "styles.tsx"), 'const candidates = "p-[9876px]"')
  await writeFile(join(setup.paths.canonical, "tend.view.tsx"), view.replace("37px", "41px"))
  await setup.host.tick()
  const pending = contextRecord(setup.writer)!.pendingVersion!
  expect(pending.fingerprint).not.toBe(first.fingerprint)
  expect(setup.host.views.get("generation", pending.fingerprint)).toContain("9876px")
  const receipt = await setup.host.reload("generation", pending.fingerprint)
  expect(receipt.fingerprint).toBe(pending.fingerprint)
  expect(contextRecord(setup.writer)!.pendingVersion).toBeNull()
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
      await rename(setup.paths.contextsRoot, setup.paths.contextsRoot + "-original")
      await mkdir(setup.paths.contextsRoot)
      await materialize(setup.paths.canonical, setup.source)
    }
    return record
  } })).rejects.toThrow("prepared context cannot be installed")
  expect(setup.writer.current().contexts).toEqual([])
  expect(await readFile(join(setup.paths.canonical, "tend.context.ts"), "utf8")).toBe(controller)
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
  await expect(setup.host.installPreparedCreate(input)).rejects.toThrow("prepared context cannot be installed")
  expect(publish.seen.called).toBe(false)
  expect(setup.writer.current().contexts).toEqual([])
}, 30_000)

test("a queued create waits for the poll and refreshes a new competing declaration before publication", async () => {
  const setup = await installWorld()
  await materialize(join(setup.paths.contextsRoot, "existing"), capture({ ...sourceFiles, "tend.context.ts": controller.replace('id: "generation"', 'id: "existing"') }))
  const gate = setup.holdNextWrite()
  const poll = setup.host.tick()
  await gate.entered.promise
  const publish = observedPublish(setup)
  const install = setup.host.installPreparedCreate({ ...setup.input, publishSource: publish.publishSource })
  const refusal = install.then(() => undefined, error => error)
  await materialize(join(setup.paths.contextsRoot, "competitor"), setup.source)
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
  expect(await readFile(join(setup.paths.canonical, "tend.context.ts"), "utf8")).toBe(controller)
  expect(setup.writer.current().contexts).toEqual([])
}, 30_000)

const claimDelegate = (claims: Array<{ contextId: string; sourceName: string }>): RemoteContextDelegate => ({
  ready: async () => {},
  ownershipForSource: name => claims.find(claim => claim.sourceName === name),
  ownershipClaims: () => claims,
  syncContext: async () => { throw new Error("unexpected remote sync") },
  removeContext: async () => false,
  releaseContext: async () => {},
  setReloadFailure: () => {},
  setCollision: () => {},
  reconcileSources: async () => {},
})

test("custody arriving during the final destination probe refuses publication", async () => {
  const claims: Array<{ contextId: string; sourceName: string }> = []
  const delegate = claimDelegate(claims)
  const lookup = delegate.ownershipForSource
  let claimsRead = false, custodyArrived = false, publications = 0
  delegate.ownershipForSource = name => { claimsRead = true; return lookup(name) }
  const setup = await installWorld(sourceFiles, "local", delegate)
  const filesystem: ContextSourceFilesystem = { ...setup.filesystem,
    openRoot: path => {
      const root = setup.filesystem.openRoot(path)
      if (claimsRead && !custodyArrived) {
        // The next real lstat yields after this root inspection. Deliver the
        // remote ownership update during that final absence probe.
        custodyArrived = true
        queueMicrotask(() => claims.push({ contextId: "generation", sourceName: "destination" }))
      }
      return root
    },
  }
  await expect(setup.host.installPreparedCreate({ ...setup.input, filesystem, publishSource: async () => {
    publications++
    return setup.input.publishSource()
  } })).rejects.toThrow("already owned")
  expect(custodyArrived).toBe(true)
  expect(publications).toBe(0)
  await expect(stat(setup.paths.canonical)).rejects.toThrow()
}, 30_000)

test.each(["destination", "another-source"])("remote custody appearing during publication refuses %s without deleting source", async sourceName => {
  const claims: Array<{ contextId: string; sourceName: string }> = []
  const setup = await installWorld(sourceFiles, "local", claimDelegate(claims))
  const outcome = await setup.host.installPreparedCreate({ ...setup.input, publishSource: async () => {
    const record = await setup.input.publishSource()
    claims.push({ contextId: "generation", sourceName })
    return record
  } }).then(() => undefined, error => error)
  expect(outcome).toBeInstanceOf(Error)
  expect(setup.writer.current().contexts).toEqual([])
  expect(await readFile(join(setup.paths.canonical, "tend.context.ts"), "utf8")).toBe(controller)
}, 30_000)

test("a held publication serializes an existing reload and machine-pin release", async () => {
  const delegate = claimDelegate([])
  let releasedPin = false
  delegate.releaseContext = async () => { releasedPin = true }
  const setup = await installWorld(sourceFiles, "local", delegate)
  const existing = join(setup.paths.contextsRoot, "existing")
  await materialize(existing, capture({ ...sourceFiles, "tend.context.ts": controller.replace('id: "generation"', 'id: "existing"') }))
  await setup.host.tick()
  await writeFile(join(existing, "facts.json"), '{"title":"Updated"}')
  await setup.host.tick()
  const pending = contextRecord(setup.writer, "existing")!.pendingVersion!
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
  expect(contextRecord(setup.writer, "existing")?.title).toBe("Updated")
  expect(contextRecord(setup.writer)?.title).toBe("Captured")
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
  const pending = contextRecord(setup.writer)!.pendingVersion!
  expect((await restored.reload("generation", pending.fingerprint)).fingerprint).toBe(pending.fingerprint)
  expect(await pinnedController(setup.paths.stateDirectory)).toEqual(Buffer.from(setup.prepared.controllerSource, "base64"))
}, 30_000)

const publicationClaim = (setup: InstallWorld, directoryName = "destination", contextId = "generation", requestKey = "a".repeat(64)) => ({
  directoryName, contextId, requestKey, parentIdentity: setup.input.expectedParentIdentity,
})
/** A claim-free delegate that records every machine-pin release it is asked for. */
const releaseRecorder = () => {
  const released: string[] = []
  const delegate = claimDelegate([])
  delegate.releaseContext = async id => { released.push(id) }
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
    "tend.context.ts": `globalThis[${JSON.stringify(key)}] = true;\n` + controller
      .replace('defineContext, local }', 'defineContext, local, ssh }')
      .replace('local({ terminal })', 'ssh({ host: "test@remote", terminal })'),
    "tend.view.tsx": "export default function (",
  }))
  await writeContextPin({ stateDirectory: setup.paths.stateDirectory, directoryName: "destination",
    fingerprint: setup.input.generation.fingerprints.whole, activationFingerprint: setup.input.generation.fingerprints.activation,
    contextSource: setup.input.generation.contextSource, view: { status: "absent" } })
  const other = join(setup.paths.contextsRoot, "other")
  await materialize(other, capture({ ...sourceFiles, "tend.context.ts": controller.replace('id: "generation"', 'id: "other"') }))
  await setup.host.tick()
  expect(globals[key]).toBeUndefined()
  expect(contextRecord(setup.writer)).toBeUndefined()
  expect(await pinnedController(setup.paths.stateDirectory)).toEqual(setup.input.generation.contextSource)
  await writeFile(join(other, "facts.json"), '{"title":"Other updated"}')
  await setup.host.tick()
  await setup.host.reload("other", contextRecord(setup.writer, "other")!.pendingVersion!.fingerprint)
  expect(await setup.host.invokeAction("other", "version", {})).toMatchObject({ title: "Other updated" })
  await setup.host.releaseMachinePin("unrelated-remote")
  expect(released).toEqual(["unrelated-remote"])
  await materialize(join(setup.paths.contextsRoot, "competitor"), setup.source)
  await setup.host.tick()
  expect(contextRecord(setup.writer)?.conditions.some(condition => condition.kind === "duplicate-id")).toBe(true)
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
  expect(contextRecord(setup.writer)?.title).toBe("Captured")
  expect(setup.host.views.get("generation", receipt.fingerprint)).toBe(builtSource(setup.prepared))
  expect(await setup.host.invokeAction("generation", "version", {})).toMatchObject({ title: "Captured" })
  expect(await pinnedController(setup.paths.stateDirectory)).toEqual(setup.input.generation.contextSource)
  await expect(setup.host.reload("generation", receipt.fingerprint)).rejects.toThrow()
  await expect(setup.host.releaseMachinePin("generation")).rejects.toThrow("reserved")
  expect(released).toEqual([])
}, 30_000)

test.each(["delegated", "durable-before-discovery"] as const)("a reservation protects prior remote ownership from pin release: %s", async ownership => {
  const claims: Array<{ contextId: string; sourceName: string }> = []
  const delegate = claimDelegate(claims)
  if (ownership === "durable-before-discovery") delegate.ready = async () => {
    if (claims.length === 0) claims.push({ contextId: "prior-remote", sourceName: "destination" })
  }
  const released: string[] = [], synced: string[] = []
  delegate.releaseContext = async id => { released.push(id) }
  delegate.syncContext = async input => { synced.push(input.contextId) }
  const setup = await installWorld(sourceFiles, "local", delegate)
  if (ownership === "delegated") {
    await materialize(setup.paths.canonical, capture({ ...sourceFiles,
      "tend.context.ts": controller.replace('id: "generation"', 'id: "prior-remote"')
        .replace('defineContext, local }', 'defineContext, local, ssh }')
        .replace('local({ terminal })', 'ssh({ host: "test@remote", terminal })'),
    }))
    await setup.host.tick()
    expect(synced).toEqual(["prior-remote"])
  }
  const owner = setup.host.createSourcePublicationOwner()
  await setup.host.reserveSourcePublication(owner, publicationClaim(setup, "destination", "new-context"))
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
  expect(contextRecord(setup.writer)?.pendingVersion).toBeNull()
  expect(setup.host.views.get("generation", receipt.fingerprint)).toBe(builtSource(setup.prepared))
  await setup.host.releaseSourcePublication(owner, reservation)
  await setup.host.tick()
  expect(contextRecord(setup.writer)?.pendingVersion).not.toBeNull()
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
  expect(setup.writer.current().contexts).toEqual([])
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
    publicationClaim(setup, `source-${index}`, `context-${index}`, index.toString(16).padStart(64, "0"))))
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

test("prepared create rechecks the configured parent while its write is queued", async () => {
  const setup = await installWorld()
  const gate = setup.holdNextWrite()
  const pending = setup.host.installPreparedCreate(setup.input)
  await gate.entered.promise
  const saved = `${setup.paths.contextsRoot}-saved`
  const competing = join(setup.paths.root, "competing-contexts")
  await materialize(join(competing, "destination"), setup.source)
  await rename(setup.paths.contextsRoot, saved)
  await symlink(competing, setup.paths.contextsRoot)
  try {
    gate.released.resolve()
    await expect(pending).rejects.toThrow("destination parent changed")
    expect(contextRecord(setup.writer)).toBeUndefined()
    expect(await readFile(join(saved, "destination", "facts.json"), "utf8")).toBe('{"title":"Captured"}')
    expect(await readFile(join(competing, "destination", "facts.json"), "utf8")).toBe('{"title":"Captured"}')
  } finally { await rm(setup.paths.contextsRoot); await rename(saved, setup.paths.contextsRoot) }
}, 30_000)
