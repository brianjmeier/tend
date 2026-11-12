import { testClock } from "../../../../packages/protocol/src/test-clock"
import { afterEach, expect, test } from "bun:test"
import { fromPreRenameSpelling } from "../state/pre-rename-spelling"
import { mkdtemp, mkdir, readdir, rm, readFile, writeFile, truncate, rename, lstat } from "node:fs/promises"
import { realpathSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { defineStation, local, ssh } from "../../../../packages/tend/src/index"
import { createDaemonRuntime } from "../runtime/daemon-runtime"
import { syncOwnerDirectory, writeOwnerFile } from "../state/owner-file"
import { openStationSourceFilesystem } from "./station-source-filesystem"
import { createStationSourceManifest } from "./station-source-snapshot"
import { digestEncodedStationTransferFiles } from "./station-transfer"
import type { prepareCapturedStationSource } from "./station-source-build"
import type { StationHost, RemoteStationDelegate } from "./station-hosting"
import { MachineUnavailable } from "../machines/machine-failures"
import { openStateWriter } from "../state/state-writer"
import { tendiesOfRole, withTendyAdded } from "../state/tendies"
import { reconcileDaemonBeforeServing } from "../bootstrap/daemon-boot"
import { openTestSourceJournal, prepareTestSource, startTestHosting } from "../test-support/test-daemon"

const roots: string[] = [], runtimes: ReturnType<typeof createDaemonRuntime>[] = []
const globals = globalThis as Record<string, unknown>, globalKeys: string[] = []
afterEach(async () => {
  for (const runtime of runtimes.splice(0)) await runtime.dispose()
  for (const root of roots.splice(0)) await rm(root, { recursive: true })
  for (const key of globalKeys.splice(0)) delete globals[key]
})
const capture = (title = "Original", id = "captured") => {
  const source = `import {defineStation,local} from "tend"; const terminal={id:"fake",spawn:()=>({result:Promise.resolve("one"),retire:async()=>{}}),alive:async()=>true,kill:async()=>{},attach:()=>({argv:["fake"]})}; export default defineStation({ starterBoard: "blank", childRoles: [], id:${JSON.stringify(id)},title:${JSON.stringify(title)},machine:local({terminal})})`
  const raw = [{ path: "tend.station.ts", bytes: Buffer.from(source) }], files = raw.map(file => ({ path: file.path, contents: file.bytes.toString("base64") }))
  return { manifest: createStationSourceManifest(raw), files, sourceDigest: digestEncodedStationTransferFiles(files) }
}
const remoteCapture = (title: string) => {
  const text = Buffer.from(capture(title).files[0]!.contents, "base64").toString()
    .replace('import {defineStation,local}', 'import {defineStation,local,ssh}')
    .replace('machine:local({terminal})', 'machine:ssh({host:"dev-brian",terminal})')
  const raw = [{ path: "tend.station.ts", bytes: Buffer.from(text) }]
  const files = raw.map(file => ({ path: file.path, contents: file.bytes.toString("base64") }))
  return { manifest: createStationSourceManifest(raw), files, sourceDigest: digestEncodedStationTransferFiles(files) }
}
const fakePrepare: typeof prepareCapturedStationSource = async ({ source }) => ({ sourceDigest: source.sourceDigest, controllerSource: "", view: { status: "absent" }, config: defineStation({ starterBoard: "blank", childRoles: [], id: "captured", title: "Original", machine: local({ terminal: { id: "fake", spawn: () => ({ result: Promise.resolve("one"), retire: async () => {} }), alive: async () => true, kill: async () => {}, attach: () => ({ argv: ["fake"] }) } }) }) })
const world = async () => {
  const root = await mkdtemp(join(realpathSync(tmpdir()), "tend-source-journal-")); roots.push(root)
  const filesystem = openStationSourceFilesystem(), directory = filesystem.openRoot(root), identity = filesystem.identity(directory); filesystem.close()
  const runtime = createDaemonRuntime(); runtimes.push(runtime)
  const authority = { scopeId: "scope", originScope: "station-action", sourceMachineId: "local", sourceRoot: root, destinationRoot: { directory: root, identity }, allowedOperations: ["create", "replace"] as const }
  const options = { runtime, authority, journalDirectory: join(root, "journal"), stageDirectory: join(root, "stages"), prepare: fakePrepare }
  const source = capture(), input = { source: { machineId: "local", directory: root }, destinationName: "example", sourceDigest: source.sourceDigest, operation: { kind: "create" as const } }
  return { options, source, input }
}

const interruptOnce = (phase: string, timing: "before" | "after", message: string): typeof writeOwnerFile => {
  let armed = true
  return async (path, text, mode) => {
    if (armed && JSON.parse(text).phase === phase) {
      armed = false
      if (timing === "after") await writeOwnerFile(path, text, mode)
      throw new Error(message)
    }
    await writeOwnerFile(path, text, mode)
  }
}

const canonicalWorld = async (remoteStations?: RemoteStationDelegate) => {
  const setup = await world()
  const key = `canonical_${crypto.randomUUID()}`
  globalKeys.push(key)
  const sourceText = Buffer.from(setup.source.files[0]!.contents, "base64").toString()
    .replace('import {defineStation,local}', remoteStations ? 'import {defineStation,local,ssh}' : 'import {defineStation,local}')
    .replace('export default defineStation', `globalThis[${JSON.stringify(key)}]=(globalThis[${JSON.stringify(key)}]??0)+1; const evaluation=globalThis[${JSON.stringify(key)}]; export default defineStation`)
    .replace('machine:local({terminal})', `machine:${remoteStations ? 'ssh({host:"dev-brian",terminal})' : 'local({terminal})'},actions:{version:{description:"Version",input:{},async run(){return {evaluation}}}}`)
  const raw = [{ path: "tend.station.ts", bytes: Buffer.from(sourceText) }, { path: "tend.view.tsx", bytes: Buffer.from('export default function View(){return <div className="p-[37px]">Canonical</div>}') }]
  const files = raw.map(file => ({ path: file.path, contents: file.bytes.toString("base64") }))
  const source = { manifest: createStationSourceManifest(raw), files, sourceDigest: digestEncodedStationTransferFiles(files) }
  const input = { ...setup.input, sourceDigest: source.sourceDigest }
  const stateDirectory = join(setup.options.authority.destinationRoot.directory, "state")
  await mkdir(stateDirectory, { mode: 0o700 })
  const open = async (overrides: { write?: typeof writeOwnerFile; host?: (host: StationHost) => StationHost } = {}) => {
    const runtime = createDaemonRuntime(); runtimes.push(runtime)
    const writer = await openStateWriter({ now: testClock({ startsAt: 1_000_000_000_000 }).now, scope: runtime.scope("writer"), stateDirectory })
    const hosting = startTestHosting({ runtime, writer, stateDirectory, stationsRoot: setup.options.authority.destinationRoot.directory, remoteStations })
    runtime.own(() => hosting.stop())
    let preparations = 0, prepared: Awaited<ReturnType<typeof prepareTestSource>> | undefined
    const journal = await openTestSourceJournal({ ...setup.options, runtime, write: overrides.write, hosting: overrides.host?.(hosting) ?? hosting,
      prepare: async args => { preparations++; return prepared = await prepareTestSource(args) },
    })
    return { runtime, hosting, writer, journal, preparations: () => preparations, prepared: () => prepared }
  }
  return { ...setup, source, input, key, open, canonical: join(setup.options.authority.destinationRoot.directory, input.destinationName) }
}

test("canonical create activates the single prepared controller and exact view and replays historical completion", async () => {
  const setup = await canonicalWorld(), owner = await setup.open()
  const result = await owner.journal.create(owner.journal.scope, "create", setup.input, setup.source)
  expect(result.status).toBe("completed")
  if (result.status !== "completed") throw result
  expect(owner.preparations()).toBe(1)
  expect(await owner.hosting.invokeAction("captured", "version", {})).toEqual({ evaluation: 1 })
  const prepared = owner.prepared()!
  expect(prepared.view.status).toBe("built")
  if (prepared.view.status !== "built") throw new Error("missing view")
  expect(owner.hosting.views.get("captured", result.receipt.activation.fingerprint)).toBe(prepared.view.source)
  await owner.hosting.tick()
  expect(globals[setup.key]).toBe(1)
  expect(await owner.journal.create(owner.journal.scope, "create", setup.input, capture("Later"))).toEqual(result)
  await writeFile(join(setup.canonical, "tend.station.ts"), "broken later source")
  expect(await owner.journal.create(owner.journal.scope, "create", setup.input, setup.source)).toEqual(result)
  await rm(setup.canonical, { recursive: true })
  await owner.runtime.dispose()
  const next = await setup.open()
  expect(await next.journal.create(next.journal.scope, "create", setup.input, setup.source)).toEqual(result)
  expect(next.preparations()).toBe(0)
  expect(next.writer.current().revision).toBeGreaterThanOrEqual(result.receipt.activation.revision)
}, 30_000)

test.each(["before", "after"] as const)("canonical completion write failure %s durability never repeats same-process activation", async timing => {
  const setup = await canonicalWorld()
  const owner = await setup.open({ write: interruptOnce("completed", timing, "completion interrupted") })
  expect(await owner.journal.create(owner.journal.scope, "create", setup.input, setup.source)).toMatchObject({ status: "pending", reason: "io" })
  expect(await owner.hosting.invokeAction("captured", "version", {})).toEqual({ evaluation: 1 })
  const revision = owner.writer.current().revision
  await owner.journal.reconcile()
  expect((await owner.journal.create(owner.journal.scope, "create", setup.input, setup.source)).status).toBe("completed")
  expect(owner.preparations()).toBe(1)
  expect(owner.writer.current().revision).toBe(revision)
  expect(globals[setup.key]).toBe(1)
}, 30_000)

test.each(["before", "after"] as const)("canonical preparation survives a %s-durability progress failure without reevaluation", async timing => {
  const setup = await canonicalWorld()
  const owner = await setup.open({ write: interruptOnce("prepared", timing, "prepared progress interrupted") })
  expect((await owner.journal.create(owner.journal.scope, "create", setup.input, setup.source)).status).toBe("pending")
  await owner.journal.reconcile()
  expect((await owner.journal.create(owner.journal.scope, "create", setup.input, setup.source)).status).toBe("completed")
  expect(owner.preparations()).toBe(1)
  expect(await owner.hosting.invokeAction("captured", "version", {})).toEqual({ evaluation: 1 })
}, 30_000)

const bootCanonical = async (owner: Awaited<ReturnType<Awaited<ReturnType<typeof canonicalWorld>>["open"]>>) => {
  await reconcileDaemonBeforeServing({ sourcePublications: owner.journal, hosting: owner.hosting, remoteHosting: undefined,
    sessions: { pollOnce: async () => {}, startPolling: () => {} } })
}

test.each([
  ["canonical-move-intent", "before"], ["canonical-move-intent", "after"],
  ["published", "before"], ["published", "after"],
] as const)("canonical restart reconciles %s write interrupted %s durability", async (phase, timing) => {
  const setup = await canonicalWorld()
  const first = await setup.open({ write: interruptOnce(phase, timing, "simulated crash boundary") })
  expect(await first.journal.create(first.journal.scope, "create", setup.input, setup.source)).toMatchObject({ status: "pending", reason: "io" })
  expect(first.writer.current().stations).toEqual([])
  await first.runtime.dispose()
  const next = await setup.open()
  await bootCanonical(next)
  expect(next.preparations()).toBe(0)
  expect(next.writer.current().stations).toEqual([])
  const answer = await next.journal.create(next.journal.scope, "create", setup.input, capture("Not the admitted bytes"))
  expect(answer.status).toBe("completed")
  expect(next.preparations()).toBe(1)
  expect(await next.hosting.invokeAction("captured", "version", {})).toEqual({ evaluation: 2 })
  expect(await readFile(join(setup.canonical, "tend.station.ts"), "utf8")).toBe(Buffer.from(setup.source.files[0]!.contents, "base64").toString())
}, 30_000)

test("canonical ambiguous host completion stays fenced through same-process reconciliation", async () => {
  const setup = await canonicalWorld()
  let installs = 0
  const owner = await setup.open({ host: hosting => ({ ...hosting, installPreparedCreate: async input => {
    installs++
    await hosting.installPreparedCreate(input)
    throw new Error("lost host answer after commit")
  } }) })
  expect(await owner.journal.create(owner.journal.scope, "create", setup.input, setup.source)).toMatchObject({ status: "pending", reason: "activation" })
  expect(await owner.hosting.invokeAction("captured", "version", {})).toEqual({ evaluation: 1 })
  await owner.journal.reconcile()
  expect(await owner.journal.create(owner.journal.scope, "create", setup.input, setup.source)).toMatchObject({ status: "pending", reason: "activation" })
  expect(installs).toBe(1)
  expect(owner.preparations()).toBe(1)
  await owner.runtime.dispose()
  const next = await setup.open()
  await bootCanonical(next)
  expect((await next.journal.create(next.journal.scope, "create", setup.input, setup.source)).status).toBe("completed")
}, 30_000)

test("canonical recovery finishes a rename interrupted before parent sync", async () => {
  const setup = await canonicalWorld()
  const first = await setup.open({ write: async (path, text, mode) => {
    await writeOwnerFile(path, text, mode)
    if (JSON.parse(text).phase === "canonical-move-intent") throw new Error("stop at durable intent")
  } })
  expect((await first.journal.create(first.journal.scope, "create", setup.input, setup.source)).status).toBe("pending")
  await first.runtime.dispose()
  const ready = (await readdir(setup.options.stageDirectory)).find(name => name.startsWith("ready-"))!
  await rename(join(setup.options.stageDirectory, ready), setup.canonical)
  const next = await setup.open()
  await bootCanonical(next)
  expect((await next.journal.create(next.journal.scope, "create", setup.input, setup.source)).status).toBe("completed")
  expect(await next.hosting.invokeAction("captured", "version", {})).toEqual({ evaluation: 2 })
}, 30_000)

test("canonical create refuses replacement input without admitting a request", async () => {
  const setup = await canonicalWorld(), owner = await setup.open()
  await expect(owner.journal.create(owner.journal.scope, "replace", { ...setup.input,
    operation: { kind: "replace", expectedStationId: "captured", expectedSourceDigest: setup.source.sourceDigest },
    change: { subject: "Replace it", body: "", author: { kind: "user" } } }, setup.source)).rejects.toThrow("Only canonical creation")
  expect(await readdir(setup.options.journalDirectory)).toEqual([])
  expect(owner.preparations()).toBe(0)
}, 30_000)

test.each(["inode", "id"] as const)("canonical recovery preserves a competing %s and keeps unrelated work available", async conflict => {
  const setup = await canonicalWorld()
  const first = await setup.open({ write: async (path, text, mode) => {
    if (JSON.parse(text).phase === "published") throw new Error("moved but unreceipted")
    await writeOwnerFile(path, text, mode)
  } })
  expect((await first.journal.create(first.journal.scope, "create", setup.input, setup.source)).status).toBe("pending")
  await first.runtime.dispose()
  if (conflict === "inode") {
    await rename(setup.canonical, setup.canonical + ".bak")
    await mkdir(setup.canonical)
    for (const file of setup.source.files) await writeFile(join(setup.canonical, file.path), Buffer.from(file.contents, "base64"))
  } else {
    await mkdir(join(setup.options.authority.destinationRoot.directory, "competitor"))
    await writeFile(join(setup.options.authority.destinationRoot.directory, "competitor", "tend.station.ts"), Buffer.from(capture("Competitor").files[0]!.contents, "base64"))
  }
  const other = join(setup.options.authority.destinationRoot.directory, "other")
  await mkdir(other)
  const otherSource = Buffer.from(capture("Other").files[0]!.contents, "base64").toString().replace('id:"captured"', 'id:"other"')
    .replace('machine:local({terminal})', 'machine:local({terminal}),actions:{version:{description:"Read",input:{},async run(){return "Other"}}}')
  await writeFile(join(other, "tend.station.ts"), otherSource)
  const next = await setup.open()
  await bootCanonical(next)
  const evaluationBefore = globals[setup.key]
  const answer = await next.journal.create(next.journal.scope, "create", setup.input, setup.source)
  expect(answer.status).toBe("pending")
  expect(await next.hosting.invokeAction("other", "version", {})).toBe("Other")
  expect(await readFile(join(setup.canonical, "tend.station.ts"), "utf8")).toBe(Buffer.from(setup.source.files[0]!.contents, "base64").toString())
  await next.hosting.tick()
  expect(globals[setup.key]).toBe(Number(evaluationBefore) + 1)
  expect(next.writer.current().stations.find(station => station.id === "captured")?.conditions.some(condition => condition.kind === "duplicate-id") ?? conflict === "inode").toBe(true)
}, 30_000)

test("canonical shutdown joins a held publication and restart owns the moved tree", async () => {
  const setup = await canonicalWorld()
  const entered = Promise.withResolvers<void>(), released = Promise.withResolvers<void>()
  const first = await setup.open({ write: async (path, text, mode) => {
    if (JSON.parse(text).phase === "published") { entered.resolve(); await released.promise }
    await writeOwnerFile(path, text, mode)
  } })
  const operation = first.journal.create(first.journal.scope, "create", setup.input, setup.source)
  await entered.promise
  let stopped = false
  const shutdown = first.runtime.dispose().then(() => { stopped = true })
  await Promise.resolve()
  expect(stopped).toBe(false)
  released.resolve()
  expect(await operation).toMatchObject({ status: "pending", reason: "shutdown" })
  await shutdown
  expect(first.writer.current().stations).toEqual([])
  const next = await setup.open()
  await bootCanonical(next)
  expect((await next.journal.create(next.journal.scope, "create", setup.input, setup.source)).status).toBe("completed")
}, 30_000)

test("admission survives preparation failure and restart resumes its original capture", async () => {
  const { options, source, input } = await world()
  const first = await openTestSourceJournal({ ...options, prepare: async () => { throw new Error("transient compiler") } })
  expect((await first.stage(first.scope, "request", input, source)).status).toBe("pending")
  await first.close()
  let seen = ""
  const next = await openTestSourceJournal({ ...options, prepare: async args => { seen = args.source.sourceDigest; return fakePrepare(args) } })
  const result = await next.stage(next.scope, "request", input, capture("Later"))
  expect(result.status).toBe("staged")
  expect(seen).toBe(source.sourceDigest)
  expect((await next.stage(next.scope, "request", input, capture("Later again")))).toEqual(result)
  await next.close()
})

test("scope tokens and changed authority or request input cannot inherit existing admission", async () => {
  const { options, source, input } = await world()
  const first = await openTestSourceJournal({ ...options, prepare: async () => { throw new Error("pending") } })
  await expect(first.stage({ scopeId: "scope" }, "request", input, source)).rejects.toThrow("not admitted")
  await first.stage(first.scope, "request", input, source)
  await expect(first.stage(first.scope, "request", { ...input, destinationName: "different" }, source)).rejects.toThrow("different input")
  await first.close()
  await expect(openTestSourceJournal({ ...options, authority: { ...options.authority, allowedOperations: ["create"] } })).rejects.toThrow("authority changed")
  const next = await openTestSourceJournal(options)
  await expect(next.stage(first.scope, "request", input, source)).rejects.toThrow("not admitted")
  await next.close()
})

test("a generic failure after visible progress commit fences writes and preserves tree custody", async () => {
  const { options, source, input } = await world()
  let failed = false
  const journal = await openTestSourceJournal({ ...options, write: async (path, contents, mode) => {
    await writeOwnerFile(path, contents, mode)
    if (!failed && JSON.parse(contents).phase === "created") { failed = true; throw new Error("cleanup masked commit uncertainty") }
  } })
  expect(await journal.stage(journal.scope, "request", input, source)).toMatchObject({ status: "pending", reason: "io" })
  expect((await readdir(options.stageDirectory)).some(name => name.startsWith("building-"))).toBe(true)
  expect((await journal.stage(journal.scope, "second", input, source))).toEqual({ status: "pending", reason: "io" })
  await journal.reconcile()
  expect((await journal.stage(journal.scope, "request", input, source)).status).toBe("staged")
  await journal.close()
  expect((await readdir(options.stageDirectory)).some(name => name.startsWith("ready-"))).toBe(true)
})

test("failed created-record persistence leaves unknown mkdir custody untouched across restart", async () => {
  const { options, source, input } = await world()
  const journal = await openTestSourceJournal({ ...options, write: async (path, contents, mode) => { if (JSON.parse(contents).phase === "created") throw new Error("before record"); await writeOwnerFile(path, contents, mode) } })
  expect((await journal.stage(journal.scope, "request", input, source)).status).toBe("pending")
  await journal.close()
  const names = await readdir(options.stageDirectory)
  const next = await openTestSourceJournal(options)
  expect(await next.stage(next.scope, "request", input, source)).toMatchObject({ status: "pending", reason: "conflict" })
  expect(await readdir(options.stageDirectory)).toEqual(names)
  await next.close()
})

test("actual compiler identity is retained and stage replay survives reopen", async () => {
  const { options, source, input } = await world()
  const first = await openTestSourceJournal({ ...options, prepare: undefined })
  const result = await first.stage(first.scope, "actual", input, source)
  expect(result.status).toBe("staged")
  if (result.status !== "staged") throw result.error
  expect(result.receipt.facts.id).toBe("captured")
  expect(result.receipt.facts.title).toBe("Original")
  await first.close()
  const next = await openTestSourceJournal({ ...options, prepare: undefined })
  expect(await next.stage(next.scope, "actual", input, source)).toEqual(result)
  expect((await next.rebuildForUse(next.scope, "actual")).config.id).toBe("captured")
  await next.close()
}, 20_000)

test("progress from another request with identical input is refused on restart", async () => {
  const { options, source, input } = await world()
  const journal = await openTestSourceJournal(options)
  await journal.stage(journal.scope, "one", input, source)
  await journal.stage(journal.scope, "two", input, source)
  await journal.close()
  const names = (await readdir(options.journalDirectory)).filter(name => name.startsWith("progress-"))
  const first = JSON.parse(await readFile(join(options.journalDirectory, names[0]!), "utf8"))
  const second = JSON.parse(await readFile(join(options.journalDirectory, names[1]!), "utf8"))
  await writeFile(join(options.journalDirectory, names[1]!), JSON.stringify(first))
  await expect(openTestSourceJournal(options)).rejects.toThrow("record")
  await writeFile(join(options.journalDirectory, names[1]!), JSON.stringify({ ...second, receipt: { ...second.receipt, tree: first.receipt.tree } }))
  await expect(openTestSourceJournal(options)).rejects.toThrow("record")
})

test("durable receipt capacity survives restart without evicting earlier admissions", async () => {
  const { options, source, input } = await world()
  const pending = { ...options, prepare: async () => { throw new Error("retryable") } }
  const journal = await openTestSourceJournal(pending)
  for (let index = 0; index < 64; index++) await journal.stage(journal.scope, `request-${index}`, input, source)
  await expect(journal.stage(journal.scope, "overflow", input, source)).rejects.toThrow("capacity")
  await journal.close()
  const next = await openTestSourceJournal(pending)
  await expect(next.stage(next.scope, "overflow", input, source)).rejects.toThrow("capacity")
  expect((await readdir(options.journalDirectory)).filter(name => name.startsWith("admission-"))).toHaveLength(64)
  await next.close()
})

test("oversized admission and unknown crash temporary refuse before parsing or mutation", async () => {
  const { options, source, input } = await world()
  const journal = await openTestSourceJournal({ ...options, prepare: async () => { throw new Error("pending") } })
  await journal.stage(journal.scope, "one", input, source); await journal.close()
  const name = (await readdir(options.journalDirectory))[0]!
  await truncate(join(options.journalDirectory, name), 96 * 1024 * 1024 + 1)
  await expect(openTestSourceJournal(options)).rejects.toThrow("oversized")
  await rm(join(options.journalDirectory, name))
  await writeFile(join(options.journalDirectory, "unknown.tmp"), "retained", { mode: 0o600 })
  await expect(openTestSourceJournal(options)).rejects.toThrow("inventory")
  expect(await readFile(join(options.journalDirectory, "unknown.tmp"), "utf8")).toBe("retained")
})

test("valid Unicode declaration titles retain the SDK character contract", async () => {
  const { options, source, input } = await world()
  const journal = await openTestSourceJournal({ ...options, prepare: async args => { const result = await fakePrepare(args); return { ...result, config: defineStation({ ...result.config, title: "界".repeat(30) }) } } })
  const result = await journal.stage(journal.scope, "unicode", input, source)
  expect(result.status).toBe("staged")
  await journal.close()
})

test("root entries and recovered journal progress receive directory barriers before admission", async () => {
  const { options, source, input } = await world()
  const barriers: string[] = []
  const journal = await openTestSourceJournal({ ...options, syncDirectory: async path => { barriers.push(path); await syncOwnerDirectory(path) }, write: async (path, contents, mode) => { expect(barriers.length).toBeGreaterThanOrEqual(3); await writeOwnerFile(path, contents, mode) } })
  expect((await journal.stage(journal.scope, "barriers", input, source)).status).toBe("staged")
  expect(barriers).toContain(options.journalDirectory)
  await journal.close()
})

test("runtime disposal joins a held journal startup and rejects late acquisition", async () => {
  const { options } = await world()
  const entered = Promise.withResolvers<void>(), release = Promise.withResolvers<void>()
  let first = true
  const opening = openTestSourceJournal({ ...options, syncDirectory: async path => { if (first) { first = false; entered.resolve(); await release.promise } await syncOwnerDirectory(path) } })
  const answer = opening.then(() => "opened", () => "interrupted")
  try {
    await entered.promise
    let finished = false
    const disposing = options.runtime.dispose().then(() => { finished = true })
    await Bun.sleep(0)
    expect(finished).toBe(false)
    release.resolve()
    expect(await answer).toBe("interrupted")
    await disposing
  } finally { release.resolve() }
}, 2000)

test("a held preparation refuses extra admission without retaining a queue of captures", async () => {
  const { options, source, input } = await world()
  const entered = Promise.withResolvers<void>(), release = Promise.withResolvers<void>()
  const journal = await openTestSourceJournal({ ...options, prepare: async args => { entered.resolve(); await release.promise; return fakePrepare(args) } })
  const first = journal.stage(journal.scope, "first", input, source)
  await entered.promise
  const flood = Array.from({ length: 16 }, (_, index) => journal.stage(journal.scope, `extra-${index}`, input, source))
  const answers = Promise.allSettled(flood)
  release.resolve()
  await first
  expect((await answers).every(answer => answer.status === "rejected" && String(answer.reason).includes("busy"))).toBe(true)
  expect((await readdir(options.journalDirectory)).filter(name => name.startsWith("admission-"))).toHaveLength(1)
  await journal.close()
})

test("retry reloads its bounded immutable capture instead of retaining a cached payload", async () => {
  const { options, source, input } = await world()
  let calls = 0
  const journal = await openTestSourceJournal({ ...options, prepare: async () => { calls++; throw new Error("pending") } })
  await journal.stage(journal.scope, "reload", input, source)
  const name = (await readdir(options.journalDirectory)).find(name => name.startsWith("admission-"))!
  await writeFile(join(options.journalDirectory, name), "{}")
  expect(await journal.stage(journal.scope, "reload", input, source)).toMatchObject({ status: "pending", reason: "conflict" })
  expect(calls).toBe(1)
  await journal.close()
})

test("a moved tree survives a rejected staged receipt and restart completes it", async () => {
  const { options, source, input } = await world()
  const journal = await openTestSourceJournal({ ...options, write: async (path, contents, mode) => { if (JSON.parse(contents).phase === "staged") throw undefined; await writeOwnerFile(path, contents, mode) } })
  expect(await journal.stage(journal.scope, "move", input, source)).toMatchObject({ status: "pending", reason: "io" })
  expect((await readdir(options.stageDirectory)).filter(name => name.startsWith("ready-"))).toHaveLength(1)
  await journal.close()
  const reopened = await openTestSourceJournal(options)
  expect((await reopened.stage(reopened.scope, "move", input, source)).status).toBe("staged")
  await reopened.close()
})

test("shutdown joins held preparation and returns no staged result", async () => {
  const { options, source, input } = await world()
  const entered = Promise.withResolvers<void>(), release = Promise.withResolvers<void>()
  const journal = await openTestSourceJournal({ ...options, prepare: async args => { entered.resolve(); await release.promise; return fakePrepare(args) } })
  const staging = journal.stage(journal.scope, "closing", input, source)
  await entered.promise
  let closed = false
  const closing = journal.close().then(() => { closed = true })
  await Bun.sleep(0)
  expect(closed).toBe(false)
  release.resolve()
  expect(await staging).toMatchObject({ status: "pending", reason: "shutdown" })
  await closing
})

test("prepared SSH and adapter facts preserve valid SDK strings within the record bound", async () => {
  const { options, source, input } = await world()
  const host = "alias".repeat(150)
  const journal = await openTestSourceJournal({ ...options, prepare: async args => {
    const prepared = await fakePrepare(args)
    return { ...prepared, config: defineStation({ ...prepared.config, machine: ssh({ host, terminal: prepared.config.machine.terminal }) }) }
  } })
  const result = await journal.stage(journal.scope, "ssh-facts", input, source)
  expect(result.status).toBe("staged")
  if (result.status === "staged") expect(result.receipt.facts.machine.host).toBe(host)
  await journal.close()
})

test("runtime disposal immediately rejects new admissions before asynchronous cleanup", async () => {
  const { options, source, input } = await world()
  const journal = await openTestSourceJournal(options)
  const disposing = options.runtime.dispose()
  await expect(journal.stage(journal.scope, "too-late", input, source)).rejects.toThrow("closed")
  await disposing
})

test("recovered move retains both the original tree and a competing source occupant", async () => {
  const { options, source, input } = await world()
  const journal = await openTestSourceJournal({ ...options, write: async (path, contents, mode) => { if (JSON.parse(contents).phase === "staged") throw new Error("receipt"); await writeOwnerFile(path, contents, mode) } })
  await journal.stage(journal.scope, "competing", input, source)
  const ready = (await readdir(options.stageDirectory)).find(name => name.startsWith("ready-"))!
  const building = ready.replace("ready-", "building-")
  await mkdir(join(options.stageDirectory, building))
  await writeFile(join(options.stageDirectory, building, "unknown"), "retain")
  await journal.close()
  const reopened = await openTestSourceJournal(options)
  expect(await reopened.stage(reopened.scope, "competing", input, source)).toMatchObject({ status: "pending", reason: "conflict" })
  expect(await readFile(join(options.stageDirectory, building, "unknown"), "utf8")).toBe("retain")
  expect(await readdir(join(options.stageDirectory, ready))).toContain("tend.station.ts")
  await reopened.close()
})

test("shutdown joins a held rebuild and does not return a prepared config", async () => {
  const { options, source, input } = await world()
  const entered = Promise.withResolvers<void>(), release = Promise.withResolvers<void>()
  let calls = 0
  const journal = await openTestSourceJournal({ ...options, prepare: async args => { if (++calls === 2) { entered.resolve(); await release.promise } return fakePrepare(args) } })
  await journal.stage(journal.scope, "rebuild-close", input, source)
  const rebuilding = journal.rebuildForUse(journal.scope, "rebuild-close")
  const answer = rebuilding.then(() => "returned", error => String(error))
  await entered.promise
  const closing = journal.close()
  release.resolve()
  expect(await answer).toContain("closed during preparation")
  await closing
})

const replacementWorld = async (overrides: Parameters<Awaited<ReturnType<typeof canonicalWorld>>["open"]>[0] = {}, replacement = capture("Replacement")) => {
  const setup = await canonicalWorld(), owner = await setup.open(overrides)
  const created = await owner.journal.create(owner.journal.scope, "original", setup.input, setup.source)
  if (created.status !== "completed") throw created
  const input = { ...setup.input, sourceDigest: replacement.sourceDigest,
    operation: { kind: "replace" as const, expectedStationId: "captured", expectedSourceDigest: setup.source.sourceDigest },
    change: { subject: "Replace the captured tree", body: "Why: the journal test exchanges it.", author: { kind: "user" as const } } }
  return { setup, owner, replacement, input }
}

test("same remote request settles through the journal after one typed sync outage without an owner restart", async () => {
  const machineId = "brian@dev.internal"
  let sourceDirectory = "", current = false, fingerprint = "", failOnce = false
  let syncs = 0, receipts = 0, hostCalls = 0, exchanges = 0
  const remote: RemoteStationDelegate = {
    ready: async () => {}, ownershipForSource: () => undefined, machineForStation: () => undefined, ownershipClaims: () => [],
    publicationOwnershipForSource: () => current ? { stationId: "captured", sourceDirectory, machineId, fingerprint, host: "dev-brian" } : undefined,
    retirePublication: async () => { current = false },
    syncStation: async (_input, _beforeSync, publicationSync) => {
      syncs++
      if (failOnce) {
        failOnce = false
        expect(publicationSync).toBe(true)
        throw new MachineUnavailable({ machineId })
      }
    },
    publicationReceipt: async (_id, version) => {
      receipts++
      fingerprint = version
      current = true
      return { fingerprint: version, revision: receipts === 1 ? 41 : 83, machine: machineId, viewStatus: "absent" }
    },
    removeStation: async () => true, releaseStation: async () => {}, setReloadFailure() {}, setCarryCondition() {}, setCollision() {}, reconcileSources: async () => {},
  }
  const setup = await canonicalWorld(remote)
  sourceDirectory = setup.canonical
  const owner = await setup.open({ host: hosting => ({ ...hosting, installPreparedReplacement: input => {
    hostCalls++
    return hosting.installPreparedReplacement({ ...input, publishSource: () => {
      const published = input.publishSource()
      exchanges++
      return published
    } })
  } }) })
  const created = await owner.journal.create(owner.journal.scope, "original", setup.input, setup.source)
  expect(created.status).toBe("completed")
  const replacement = remoteCapture("Replacement")
  const input = { ...setup.input, sourceDigest: replacement.sourceDigest,
    operation: { kind: "replace" as const, expectedStationId: "captured", expectedSourceDigest: setup.source.sourceDigest } }
  failOnce = true
  const result = await owner.journal.replace(owner.journal.scope, "replacement", input, replacement)
  expect(result.status).toBe("completed")
  if (result.status !== "completed") throw result
  expect(result.receipt.activation).toMatchObject({ machine: machineId, fingerprint, revision: 83 })
  expect(syncs).toBe(3)
  expect(receipts).toBe(2)
  expect(hostCalls).toBe(1)
  expect(exchanges).toBe(1)
  expect(await owner.journal.replace(owner.journal.scope, "replacement", input, replacement)).toEqual(result)
  expect(hostCalls).toBe(1)
}, 30_000)

test("replacement intent is durable before hosting exchanges the old and captured trees", async () => {
  let calls = 0
  const world = await replacementWorld({ host: hosting => ({ ...hosting, installPreparedReplacement: async input => {
    calls++
    const names = await readdir(world.setup.options.journalDirectory)
    const records = await Promise.all(names.filter(name => name.startsWith("progress-")).map(async name => JSON.parse(await readFile(join(world.setup.options.journalDirectory, name), "utf8"))))
    expect(records.some(record => record.phase === "replacement-intent")).toBe(true)
    expect(await readFile(join(world.setup.canonical, "tend.station.ts"), "utf8")).toBe(Buffer.from(world.setup.source.files[0]!.contents, "base64").toString())
    return hosting.installPreparedReplacement(input)
  } }) })
  const answer = await world.owner.journal.replace(world.owner.journal.scope, "replacement", world.input, world.replacement)
  expect(answer.status).toBe("completed")
  expect(calls).toBe(1)
  expect(world.owner.writer.current().stations.find(station => station.id === "captured")?.title).toBe("Replacement")
  expect(await world.owner.journal.replace(world.owner.journal.scope, "replacement", world.input, capture("Ignored later bytes"))).toEqual(answer)
  expect(calls).toBe(1)
}, 30_000)

test.each(["before", "after"] as const)("replacement intent write interrupted %s durability leaves original source and runtime intact", async timing => {
  let calls = 0
  const world = await replacementWorld({ write: interruptOnce("replacement-intent", timing, "intent interrupted"),
    host: hosting => ({ ...hosting, installPreparedReplacement: async input => { calls++; return hosting.installPreparedReplacement(input) } }) })
  expect(await world.owner.journal.replace(world.owner.journal.scope, "replacement", world.input, world.replacement)).toMatchObject({ status: "pending", reason: "io" })
  expect(calls).toBe(0)
  expect(world.owner.writer.current().stations.find(station => station.id === "captured")?.title).toBe("Original")
  expect(await readFile(join(world.setup.canonical, "tend.station.ts"), "utf8")).toBe(Buffer.from(world.setup.source.files[0]!.contents, "base64").toString())
}, 30_000)

test("an exchanged replacement with a rejected handoff stays fenced across journal reconciliation", async () => {
  let calls = 0
  const world = await replacementWorld({ host: hosting => ({ ...hosting, installPreparedReplacement: async input => {
    calls++
    return hosting.installPreparedReplacement({ ...input, publishSource: () => {
      input.publishSource()
      throw new Error("interrupted after exchange")
    } })
  } }) })
  expect(await world.owner.journal.replace(world.owner.journal.scope, "replacement", world.input, world.replacement)).toMatchObject({ status: "pending", reason: "activation" })
  expect(world.owner.writer.current().stations.find(station => station.id === "captured")?.title).toBe("Original")
  expect(await readFile(join(world.setup.canonical, "tend.station.ts"), "utf8")).toBe(Buffer.from(world.replacement.files[0]!.contents, "base64").toString())
  await world.owner.journal.reconcile()
  expect(await world.owner.journal.resumeReplace(world.owner.journal.scope, "replacement")).toMatchObject({ status: "pending", reason: "activation" })
  expect(calls).toBe(1)
  const progress = await Promise.all((await readdir(world.setup.options.journalDirectory)).filter(name => name.startsWith("progress-")).map(async name => JSON.parse(await readFile(join(world.setup.options.journalDirectory, name), "utf8"))))
  expect(progress.find(record => record.phase === "replacement-exchanged")).toBeDefined()
}, 30_000)

const expectReplacementCustodyFenced = async (world: Awaited<ReturnType<typeof replacementWorld>>) => {
  await world.owner.journal.reconcile()
  expect(await world.owner.journal.resumeReplace(world.owner.journal.scope, "replacement")).toMatchObject({ status: "pending", reason: "activation" })
  await world.owner.runtime.dispose()
  const names = await readdir(world.setup.options.journalDirectory)
  const records = await Promise.all(names.filter(name => name.startsWith("progress-")).map(async name => JSON.parse(await readFile(join(world.setup.options.journalDirectory, name), "utf8"))))
  const progress = records.find(record => record.phase === "replacement-intent" || record.phase === "replacement-exchanged")
  expect(progress).toBeDefined()
  expect(await readFile(join(world.setup.canonical, "tend.station.ts"), "utf8")).toBe(Buffer.from(world.replacement.files[0]!.contents, "base64").toString())
  expect(await readFile(join(world.setup.options.stageDirectory, progress.stage.name, "tend.station.ts"), "utf8")).toBe(Buffer.from(world.setup.source.files[0]!.contents, "base64").toString())
}

test.each(["error", "undefined"] as const)("replacement preserves an %s exchange rejection alongside custody release failures", async kind => {
  const primary = kind === "error" ? new Error("exchange outcome unavailable") : undefined
  const world = await replacementWorld({ host: hosting => ({ ...hosting, installPreparedReplacement: async input => {
    const exchange = input.filesystem.exchangeOwnedTrees
    input.filesystem.exchangeOwnedTrees = (left, right) => { exchange(left, right); throw primary }
    try { return await hosting.installPreparedReplacement(input) }
    finally { input.filesystem.exchangeOwnedTrees = exchange }
  } }) })
  const result = await world.owner.journal.replace(world.owner.journal.scope, "replacement", world.input, world.replacement)
  expect(result.status).toBe("pending")
  if (result.status !== "pending") throw result
  expect(result.error).toBeInstanceOf(AggregateError)
  const failure = result.error as AggregateError
  expect(failure.errors).toHaveLength(3)
  expect(failure.errors[0]).toBe(primary)
  expect(failure.errors.slice(1).every(error => error instanceof Error && error.message.includes("release"))).toBe(true)
  expect(failure.cause).toBe(primary)
  await expectReplacementCustodyFenced(world)
}, 30_000)

for (const boundary of ["inspection", "acknowledgment"] as const) test.each(["error", "undefined"] as const)(`replacement preserves an %s host rejection alongside ${boundary} failure`, async kind => {
  const primary = kind === "error" ? new Error("host acceptance uncertain") : undefined
  const secondary = new Error(`${boundary} failed after host rejection`)
  const world = await replacementWorld({
    write: async (path, contents, mode) => {
      if (boundary === "acknowledgment" && JSON.parse(contents).phase === "replacement-exchanged") throw secondary
      return writeOwnerFile(path, contents, mode)
    },
    host: hosting => ({ ...hosting, installPreparedReplacement: async input => {
      await hosting.installPreparedReplacement(input)
      if (boundary === "inspection") {
        const inspect = input.filesystem.inspectTree
        input.filesystem.inspectTree = directory => { input.filesystem.inspectTree = inspect; throw secondary }
      }
      throw primary
    } }),
  })
  const result = await world.owner.journal.replace(world.owner.journal.scope, "replacement", world.input, world.replacement)
  expect(result.status).toBe("pending")
  if (result.status !== "pending") throw result
  expect(result.error).toBeInstanceOf(AggregateError)
  expect((result.error as AggregateError).errors).toEqual([primary, secondary])
  expect((result.error as AggregateError).cause).toBe(primary)
  await expectReplacementCustodyFenced(world)
}, 30_000)

test.each(["replacement-exchanged", "replacement-completed"] as const)("a failed %s acknowledgment resumes without repeating an accepted activation", async phase => {
  let calls = 0
  const world = await replacementWorld({ write: interruptOnce(phase, "before", "acknowledgment interrupted"),
    host: hosting => ({ ...hosting, installPreparedReplacement: async input => { calls++; return hosting.installPreparedReplacement(input) } }) })
  expect(await world.owner.journal.replace(world.owner.journal.scope, "replacement", world.input, world.replacement)).toMatchObject({ status: "pending", reason: "io" })
  const revision = world.owner.writer.current().revision
  expect(world.owner.writer.current().stations.find(station => station.id === "captured")?.title).toBe("Replacement")
  await world.owner.journal.reconcile()
  expect((await world.owner.journal.resumeReplace(world.owner.journal.scope, "replacement")).status).toBe("completed")
  expect(calls).toBe(1)
  expect(world.owner.writer.current().revision).toBe(revision)
}, 30_000)

test.each([
  ["replacement-intent", "after"], ["replacement-exchanged", "before"],
  ["replacement-exchanged", "after"], ["replacement-completed", "before"],
] as const)("replacement restart reconciles %s interrupted %s durability into a verified active pin", async (phase, timing) => {
  const world = await replacementWorld({ write: interruptOnce(phase, timing, "replacement crash boundary") })
  await world.owner.writer.write(document => ({ ...document, stations: document.stations.map(station => ({ ...station,
    draw: { kept: true }, defaults: { agent: { model: { provider: "test", modelId: "retained" } } } })) }))
  expect((await world.owner.journal.replace(world.owner.journal.scope, "replacement", world.input, world.replacement)).status).toBe("pending")
  await world.owner.runtime.dispose()
  const next = await world.setup.open()
  await bootCanonical(next)
  const answer = await next.journal.resumeReplace(next.journal.scope, "replacement")
  expect(answer.status).toBe("completed")
  expect(next.writer.current().stations.find(station => station.id === "captured")?.title).toBe("Replacement")
  expect(next.writer.current().stations.find(station => station.id === "captured")?.draw).toEqual({ kept: true })
  expect(next.writer.current().stations.find(station => station.id === "captured")?.defaults).toEqual({ agent: { model: { provider: "test", modelId: "retained" } } })
  if (answer.status !== "completed") throw answer
  const { readStationPin } = await import("./station-pin")
  const pin = await readStationPin({ stateDirectory: join(world.setup.options.authority.destinationRoot.directory, "state"), directoryName: "example" })
  expect("pin" in pin && pin.pin.fingerprint).toBe(answer.receipt.activation.fingerprint)
  expect(await next.journal.resumeReplace(next.journal.scope, "replacement")).toEqual(answer)
}, 30_000)

test("replacement crash after exchange but before state acceptance recovers without swapping back", async () => {
  let exchanges = 0
  const world = await replacementWorld({ host: hosting => ({ ...hosting, installPreparedReplacement: input => hosting.installPreparedReplacement({ ...input,
    publishSource: () => { exchanges++; input.publishSource(); throw new Error("crash before state acceptance") },
  }) }) })
  expect(await world.owner.journal.replace(world.owner.journal.scope, "replacement", world.input, world.replacement)).toMatchObject({ status: "pending", reason: "activation" })
  expect(world.owner.writer.current().stations.find(station => station.id === "captured")?.title).toBe("Original")
  await world.owner.runtime.dispose()
  const next = await world.setup.open({ host: hosting => ({ ...hosting, installPreparedReplacement: input => hosting.installPreparedReplacement({ ...input,
    publishSource: () => { exchanges++; return input.publishSource() },
  }) }) })
  await bootCanonical(next)
  expect((await next.journal.resumeReplace(next.journal.scope, "replacement")).status).toBe("completed")
  expect(exchanges).toBe(1)
  expect(next.writer.current().stations.find(station => station.id === "captured")?.title).toBe("Replacement")
}, 30_000)

test.each(["replacement-exchanged", "replacement-completed"] as const)("cached replacement acceptance refuses an externally reversed source pair after %s interruption", async phase => {
  const world = await replacementWorld({ write: interruptOnce(phase, "before", "acknowledgment interrupted") })
  expect((await world.owner.journal.replace(world.owner.journal.scope, "replacement", world.input, world.replacement)).status).toBe("pending")
  const names = await readdir(world.setup.options.journalDirectory)
  const records = await Promise.all(names.filter(name => name.startsWith("progress-")).map(async name => JSON.parse(await readFile(join(world.setup.options.journalDirectory, name), "utf8"))))
  const progress = records.find(record => record.phase === "replacement-intent" || record.phase === "replacement-exchanged")
  const displaced = join(world.setup.options.stageDirectory, progress.stage.name), temporary = `${displaced}-swap`
  await rename(world.setup.canonical, temporary)
  await rename(displaced, world.setup.canonical)
  await rename(temporary, displaced)
  await world.owner.journal.reconcile()
  expect(await world.owner.journal.resumeReplace(world.owner.journal.scope, "replacement")).toMatchObject({ status: "pending", reason: "conflict" })
  expect(await readFile(join(world.setup.canonical, "tend.station.ts"), "utf8")).toBe(Buffer.from(world.setup.source.files[0]!.contents, "base64").toString())
  expect(await readFile(join(displaced, "tend.station.ts"), "utf8")).toBe(Buffer.from(world.replacement.files[0]!.contents, "base64").toString())
}, 30_000)

test("replacement restart restores an externally reversed exact pair before exchange acknowledgment", async () => {
  let exchanges = 0
  const host = (hosting: StationHost): StationHost => ({ ...hosting, installPreparedReplacement: input => hosting.installPreparedReplacement({ ...input,
    publishSource: () => { exchanges++; return input.publishSource() },
  }) })
  const world = await replacementWorld({ host, write: interruptOnce("replacement-exchanged", "before", "exchange acknowledgment interrupted") })
  expect((await world.owner.journal.replace(world.owner.journal.scope, "replacement", world.input, world.replacement)).status).toBe("pending")
  const revision = world.owner.writer.current().revision
  await world.owner.runtime.dispose()
  const names = await readdir(world.setup.options.journalDirectory)
  const records = await Promise.all(names.filter(name => name.startsWith("progress-")).map(async name => JSON.parse(await readFile(join(world.setup.options.journalDirectory, name), "utf8"))))
  const progress = records.find(record => record.phase === "replacement-intent")
  const displaced = join(world.setup.options.stageDirectory, progress.stage.name), temporary = `${displaced}-swap`
  await rename(world.setup.canonical, temporary)
  await rename(displaced, world.setup.canonical)
  await rename(temporary, displaced)
  const next = await world.setup.open({ host })
  await bootCanonical(next)
  const answer = await next.journal.resumeReplace(next.journal.scope, "replacement")
  expect(answer.status).toBe("completed")
  if (answer.status !== "completed") throw answer
  expect(answer.receipt.activation.revision).toBe(revision)
  expect(exchanges).toBe(2)
  expect(next.writer.current().stations.find(station => station.id === "captured")?.title).toBe("Replacement")
  expect(await readFile(join(world.setup.canonical, "tend.station.ts"), "utf8")).toBe(Buffer.from(world.replacement.files[0]!.contents, "base64").toString())
  expect(await readFile(join(displaced, "tend.station.ts"), "utf8")).toBe(Buffer.from(world.setup.source.files[0]!.contents, "base64").toString())
  const { readStationPin } = await import("./station-pin")
  const pin = await readStationPin({ stateDirectory: join(world.setup.options.authority.destinationRoot.directory, "state"), directoryName: "example" })
  expect("pin" in pin && pin.pin.fingerprint).toBe(answer.receipt.activation.fingerprint)
}, 30_000)

test.each(["identity", "digest"] as const)("a rejected replacement %s releases the destination and replays after restart", async mismatch => {
  const world = await replacementWorld()
  const wrong = { ...world.input, operation: { ...world.input.operation,
    ...(mismatch === "identity" ? { expectedStationId: "not-the-old-station" } : { expectedSourceDigest: "f".repeat(64) }) } }
  const rejected = await world.owner.journal.replace(world.owner.journal.scope, "rejected", wrong, world.replacement)
  expect(rejected).toMatchObject({ status: "rejected" })
  expect(await world.owner.hosting.invokeAction("captured", "version", {})).toEqual({ evaluation: 1 })
  expect(await readFile(join(world.setup.canonical, "tend.station.ts"), "utf8")).toBe(Buffer.from(world.setup.source.files[0]!.contents, "base64").toString())
  expect((await world.owner.journal.replace(world.owner.journal.scope, "corrected", world.input, world.replacement)).status).toBe("completed")
  await world.owner.runtime.dispose()
  const next = await world.setup.open()
  await bootCanonical(next)
  expect(await next.journal.resumeReplace(next.journal.scope, "rejected")).toEqual(rejected)
  expect(next.preparations()).toBe(0)
  const input = { ...world.input, operation: { ...world.input.operation, expectedSourceDigest: world.replacement.sourceDigest } }
  expect((await next.journal.replace(next.journal.scope, "after-restart", input, world.replacement)).status).toBe("completed")
}, 30_000)

test("ID-changing replacement immediately removes an empty old region", async () => {
  const world = await replacementWorld({}, capture("Successor", "successor"))
  expect((await world.owner.journal.replace(world.owner.journal.scope, "replacement", world.input, world.replacement)).status).toBe("completed")
  expect(world.owner.writer.current().stations.find(station => station.id === "captured")).toBeUndefined()
  expect(world.owner.writer.current().stations.find(station => station.id === "successor")?.title).toBe("Successor")
}, 30_000)

test("ID-changing replacement recovery preserves historical session identity", async () => {
  const world = await replacementWorld({ write: interruptOnce("replacement-completed", "before", "completion crash") }, capture("Successor", "successor"))
  const session = { id: "survivor", callsign: "called-survivor", identityRevision: 0, displayName: "Survivor", alive: true, machine: "local", terminal: "historical-terminal",
    terminalSessionId: "historical-session", token: "historical-token", launch: { executable: "sh" }, card: { station: null, agent: null }, asks: [], board: { template: { id: "blank", regions: [] }, proposals: [] } }
  await world.owner.writer.write(document => withTendyAdded(document, "captured", session))
  expect((await world.owner.journal.replace(world.owner.journal.scope, "replacement", world.input, world.replacement)).status).toBe("pending")
  await world.owner.runtime.dispose()
  const next = await world.setup.open()
  await bootCanonical(next)
  expect((await next.journal.resumeReplace(next.journal.scope, "replacement")).status).toBe("completed")
  const prior = next.writer.current().stations.find(station => station.id === "captured")
  expect(tendiesOfRole(next.writer.current(), "captured")).toEqual([session])
  expect(prior?.conditions.map(condition => condition.kind)).toContain("station-unavailable")
  expect(tendiesOfRole(next.writer.current(), "successor")).toEqual([])
}, 30_000)

test("an accepted no-op replacement resumes without exchanging its identical trees", async () => {
  let exchanges = 0
  const wrap = (hosting: StationHost): StationHost => ({ ...hosting, installPreparedReplacement: input => hosting.installPreparedReplacement({ ...input,
    publishSource: () => { exchanges++; return input.publishSource() },
  }) })
  const world = await replacementWorld({ write: interruptOnce("replacement-completed", "before", "no-op acknowledgment interrupted"), host: wrap })
  const input = { ...world.input, sourceDigest: world.setup.source.sourceDigest }
  expect((await world.owner.journal.replace(world.owner.journal.scope, "replacement", input, world.setup.source)).status).toBe("pending")
  expect(exchanges).toBe(0)
  await world.owner.runtime.dispose()
  const next = await world.setup.open({ host: wrap })
  await bootCanonical(next)
  expect((await next.journal.resumeReplace(next.journal.scope, "replacement")).status).toBe("completed")
  expect(exchanges).toBe(0)
}, 30_000)

test("replacement recovery repairs a rejected pin write before acknowledging the retained activation", async () => {
  const world = await replacementWorld({ host: hosting => ({ ...hosting, installPreparedReplacement: async input => {
    const pins = join(world.setup.options.authority.destinationRoot.directory, "state", "station-pins"), saved = `${pins}-saved`
    await rename(pins, saved)
    await writeFile(pins, "blocked pin directory")
    try { return await hosting.installPreparedReplacement(input) }
    finally { await rm(pins); await rename(saved, pins) }
  } }) })
  expect(await world.owner.journal.replace(world.owner.journal.scope, "replacement", world.input, world.replacement)).toMatchObject({ status: "pending", reason: "activation" })
  const acceptedRevision = world.owner.writer.current().revision
  await world.owner.runtime.dispose()
  const next = await world.setup.open()
  await bootCanonical(next)
  const answer = await next.journal.resumeReplace(next.journal.scope, "replacement")
  expect(answer.status).toBe("completed")
  if (answer.status !== "completed") throw answer
  expect(answer.receipt.activation.revision).toBe(acceptedRevision)
  const { readStationPin } = await import("./station-pin")
  const pin = await readStationPin({ stateDirectory: join(world.setup.options.authority.destinationRoot.directory, "state"), directoryName: "example" })
  expect("pin" in pin && pin.pin.fingerprint).toBe(answer.receipt.activation.fingerprint)
  expect("pin" in pin && pin.pin.view.status).toBe("absent")
  expect(next.writer.current().stations.find(station => station.id === "captured")?.title).toBe("Replacement")
}, 30_000)

test("replacement restart refuses a byte-identical competing displaced tree without releasing its reservation", async () => {
  const world = await replacementWorld({ write: interruptOnce("replacement-completed", "before", "completion interrupted") })
  expect((await world.owner.journal.replace(world.owner.journal.scope, "replacement", world.input, world.replacement)).status).toBe("pending")
  await world.owner.runtime.dispose()
  const records = await Promise.all((await readdir(world.setup.options.journalDirectory)).filter(name => name.startsWith("progress-")).map(async name => JSON.parse(await readFile(join(world.setup.options.journalDirectory, name), "utf8"))))
  const progress = records.find(record => record.phase === "replacement-exchanged")
  const displaced = join(world.setup.options.stageDirectory, progress.stage.name), saved = `${displaced}-saved`
  await rename(displaced, saved)
  await mkdir(displaced, { mode: 0o700 })
  for (const file of world.setup.source.files) await writeFile(join(displaced, file.path), Buffer.from(file.contents, "base64"))
  const next = await world.setup.open()
  await bootCanonical(next)
  expect(await next.journal.resumeReplace(next.journal.scope, "replacement")).toMatchObject({ status: "pending", reason: "conflict" })
  await expect(next.hosting.reload("captured", progress.generation.fingerprints.whole)).rejects.toThrow()
  expect(await readFile(join(world.setup.canonical, "tend.station.ts"), "utf8")).toBe(Buffer.from(world.replacement.files[0]!.contents, "base64").toString())
  expect(await readFile(join(saved, "tend.station.ts"), "utf8")).toBe(Buffer.from(world.setup.source.files[0]!.contents, "base64").toString())
  expect(await readFile(join(displaced, "tend.station.ts"), "utf8")).toBe(Buffer.from(world.setup.source.files[0]!.contents, "base64").toString())
}, 30_000)


test.each(["before", "after"] as const)("rejection settlement interrupted %s durability retains custody until recovery", async timing => {
  const world = await replacementWorld({ write: interruptOnce("replacement-rejected", timing, "rejection settlement interrupted") })
  const wrong = { ...world.input, operation: { ...world.input.operation, expectedStationId: "wrong" } }
  expect((await world.owner.journal.replace(world.owner.journal.scope, "rejected", wrong, world.replacement)).status).toBe("pending")
  await expect(world.owner.hosting.reserveSourcePublication(world.owner.hosting.createSourcePublicationOwner(), {
    directoryName: world.input.destinationName, stationId: "captured", requestKey: "f".repeat(64), parentIdentity: world.setup.options.authority.destinationRoot.identity,
  })).rejects.toThrow("already reserved")
  expect((await world.owner.journal.replace(world.owner.journal.scope, "corrected", world.input, world.replacement)).status).toBe("pending")
  expect(await readFile(join(world.setup.canonical, "tend.station.ts"), "utf8")).toBe(Buffer.from(world.setup.source.files[0]!.contents, "base64").toString())
  await world.owner.runtime.dispose()
  const next = await world.setup.open()
  await bootCanonical(next)
  expect(await next.journal.resumeReplace(next.journal.scope, "rejected")).toEqual({ status: "rejected", reason: "expected-station" })
  expect((await next.journal.replace(next.journal.scope, "corrected", world.input, world.replacement)).status).toBe("completed")
}, 30_000)

test("durable rejection survives failed reservation release and never reacquires after restart", async () => {
  let refuseRelease = false
  const world = await replacementWorld({ host: hosting => ({ ...hosting, releaseSourcePublication: async (owner, handle) => {
    if (refuseRelease) throw new Error("release interrupted")
    return hosting.releaseSourcePublication(owner, handle)
  } }) })
  refuseRelease = true
  const wrong = { ...world.input, operation: { ...world.input.operation, expectedStationId: "wrong" } }
  expect((await world.owner.journal.replace(world.owner.journal.scope, "rejected", wrong, world.replacement)).status).toBe("pending")
  await expect(world.owner.hosting.reserveSourcePublication(world.owner.hosting.createSourcePublicationOwner(), {
    directoryName: world.input.destinationName, stationId: "captured", requestKey: "f".repeat(64), parentIdentity: world.setup.options.authority.destinationRoot.identity,
  })).rejects.toThrow("already reserved")
  refuseRelease = false
  expect(await world.owner.journal.resumeReplace(world.owner.journal.scope, "rejected")).toEqual({ status: "rejected", reason: "expected-station" })
  expect(await world.owner.hosting.invokeAction("captured", "version", {})).toEqual({ evaluation: 1 })
  await world.owner.runtime.dispose()
  const next = await world.setup.open({ host: hosting => ({ ...hosting, reserveSourcePublication: async (owner, claim) => {
    if (claim.expectedStationId === "wrong") throw new Error("terminal rejection reacquired exclusion")
    return hosting.reserveSourcePublication(owner, claim)
  } }) })
  await bootCanonical(next)
  expect(await next.journal.resumeReplace(next.journal.scope, "rejected")).toEqual({ status: "rejected", reason: "expected-station" })
  expect((await next.journal.replace(next.journal.scope, "corrected", world.input, world.replacement)).status).toBe("completed")
}, 30_000)

test("a proven host refusal cannot settle an exchanged or competing pair", async () => {
  const world = await replacementWorld({ host: hosting => ({ ...hosting, installPreparedReplacement: async input => {
    input.publishSource()
    return { status: "rejected", reason: "ownership" }
  } }) })
  expect(await world.owner.journal.replace(world.owner.journal.scope, "replacement", world.input, world.replacement)).toMatchObject({ status: "pending", reason: "activation" })
  await world.owner.journal.reconcile()
  expect(await world.owner.journal.resumeReplace(world.owner.journal.scope, "replacement")).toMatchObject({ status: "pending", reason: "activation" })
  await expect(world.owner.hosting.reserveSourcePublication(world.owner.hosting.createSourcePublicationOwner(), {
    directoryName: world.input.destinationName, stationId: "captured", requestKey: "f".repeat(64), parentIdentity: world.setup.options.authority.destinationRoot.identity,
  })).rejects.toThrow("already reserved")
}, 30_000)


test.each(["same-process", "restart"] as const)("a claim racing preflight settles rejection before %s correction", async recovery => {
  let compete = true
  const world = await replacementWorld({ host: hosting => ({ ...hosting, installPreparedReplacement: async input => {
    if (compete) {
      compete = false
      const competitor = join(world.setup.options.authority.destinationRoot.directory, "competitor")
      await mkdir(competitor)
      for (const file of world.replacement.files) await writeFile(join(competitor, file.path), Buffer.from(file.contents, "base64"))
    }
    return hosting.installPreparedReplacement(input)
  } }) })
  const filesystem = openStationSourceFilesystem()
  try {
    expect(await world.owner.hosting.preflightReplacement({ directoryName: world.input.destinationName,
      expectedStationId: "captured", expectedSourceDigest: world.setup.source.sourceDigest,
      expectedParentIdentity: world.setup.options.authority.destinationRoot.identity, filesystem })).toEqual({ status: "ready" })
  } finally { filesystem.close() }
  const inode = (await lstat(world.setup.canonical)).ino
  const rejected = await world.owner.journal.replace(world.owner.journal.scope, "rejected", world.input, world.replacement)
  expect(rejected).toEqual({ status: "rejected", reason: "ownership" })
  expect((await lstat(world.setup.canonical)).ino).toBe(inode)
  expect(await readFile(join(world.setup.canonical, "tend.station.ts"), "utf8")).toBe(Buffer.from(world.setup.source.files[0]!.contents, "base64").toString())
  expect(Object.keys(world.owner.writer.current().invocations).some(key => key.includes("station-source-replacement"))).toBe(false)
  await rm(join(world.setup.options.authority.destinationRoot.directory, "competitor"), { recursive: true })
  let owner = world.owner
  if (recovery === "restart") { await owner.runtime.dispose(); owner = await world.setup.open(); await bootCanonical(owner) }
  expect(await owner.journal.resumeReplace(owner.journal.scope, "rejected")).toEqual(rejected)
  expect((await owner.journal.replace(owner.journal.scope, "corrected", world.input, world.replacement)).status).toBe("completed")
}, 30_000)


test("failed discovery after durable rejection retries without reacquiring source custody", async () => {
  const world = await replacementWorld({ write: interruptOnce("replacement-rejected", "before", "settlement interrupted") })
  const wrong = { ...world.input, operation: { ...world.input.operation, expectedStationId: "wrong" } }
  expect((await world.owner.journal.replace(world.owner.journal.scope, "rejected", wrong, world.replacement)).status).toBe("pending")
  await world.owner.runtime.dispose()
  const entered = Promise.withResolvers<void>(), proceed = Promise.withResolvers<void>()
  let terminal = false, failDiscovery = true
  const next = await world.setup.open({ host: hosting => ({ ...hosting,
    reserveSourcePublication: async (owner, claim) => {
      if (terminal && claim.expectedStationId === "wrong") throw new Error("terminal rejection reacquired custody")
      return hosting.reserveSourcePublication(owner, claim)
    },
    reconcileReleasedSource: async directory => {
      terminal = true
      if (failDiscovery) { entered.resolve(); await proceed.promise; failDiscovery = false; throw new Error("discovery interrupted") }
      return hosting.reconcileReleasedSource(directory)
    },
  }) })
  await bootCanonical(next)
  const pending = next.journal.resumeReplace(next.journal.scope, "rejected")
  await entered.promise
  const owner = next.hosting.createSourcePublicationOwner()
  const handle = await next.hosting.reserveSourcePublication(owner, { directoryName: world.input.destinationName,
    stationId: "captured", requestKey: "f".repeat(64), parentIdentity: world.setup.options.authority.destinationRoot.identity })
  await next.hosting.releaseSourcePublication(owner, handle)
  proceed.resolve()
  expect((await pending).status).toBe("pending")
  expect(await next.journal.resumeReplace(next.journal.scope, "rejected")).toEqual({ status: "rejected", reason: "expected-station" })
  expect((await next.journal.replace(next.journal.scope, "corrected", world.input, world.replacement)).status).toBe("completed")
}, 30_000)

test("rejection records validate their reason, stage evidence and replacement admission", async () => {
  const world = await replacementWorld()
  const wrong = { ...world.input, operation: { ...world.input.operation, expectedStationId: "wrong" } }
  expect((await world.owner.journal.replace(world.owner.journal.scope, "rejected", wrong, world.replacement)).status).toBe("rejected")
  const records = await Promise.all((await readdir(world.setup.options.journalDirectory)).map(async name =>
    fromPreRenameSpelling(JSON.parse(await readFile(join(world.setup.options.journalDirectory, name), "utf8"))) as any))
  expect(records.some(record => record.reason === "expected-station")).toBe(true)
  const record = records.find(record => record.phase === "replacement-rejected")
  const admission = records.find(record => record.requestId === "rejected")
  const format = await import("./station-source-journal-format")
  expect(format.progress(record, admission)).toEqual(record)
  for (const invalid of [{ ...record, reason: "anything" }, { ...record, from: "unknown" },
    { ...record, stage: { ...record.stage, name: "another-stage" } },
    { ...record, original: { ...record.original, treeIdentity: record.stage.treeIdentity } }]) {
    expect(() => format.progress(invalid, admission)).toThrow("invalid")
  }
  expect(() => format.progress(record, { ...admission, input: { ...admission.input, operation: { kind: "create" } } })).toThrow("invalid")
}, 30_000)
