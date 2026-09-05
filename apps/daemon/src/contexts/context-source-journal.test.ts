import { afterEach, expect, test } from "bun:test"
import { mkdtemp, mkdir, readdir, rm, readFile, writeFile, truncate, rename } from "node:fs/promises"
import { realpathSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { defineContext, local, ssh } from "../../../../packages/tend/src/index"
import { createDaemonRuntime } from "../runtime/daemon-runtime"
import { syncOwnerDirectory, writeOwnerFile } from "../state/owner-file"
import { openContextSourceFilesystem } from "./context-source-filesystem"
import { createContextSourceManifest } from "./context-source-snapshot"
import { digestEncodedContextTransferFiles } from "./context-transfer"
import { openContextSourceJournal } from "./context-source-journal"
import type { prepareCapturedContextSource } from "./context-source-build"
import { prepareCapturedContextSource as prepareSource } from "./context-source-build"
import { startContextHosting, type ContextHost } from "./context-hosting"
import { openStateWriter } from "../state/state-writer"
import { reconcileDaemonBeforeServing } from "../bootstrap/daemon-boot"

const roots: string[] = [], runtimes: ReturnType<typeof createDaemonRuntime>[] = []
/** Evaluation counters that canonical controllers publish on the global object. */
const globals = globalThis as Record<string, unknown>, globalKeys: string[] = []
afterEach(async () => {
  for (const runtime of runtimes.splice(0)) await runtime.dispose()
  for (const root of roots.splice(0)) await rm(root, { recursive: true })
  for (const key of globalKeys.splice(0)) delete globals[key]
})
const capture = (title = "Original") => {
  const source = `import {defineContext,local} from "tend"; const terminal={id:"fake",spawn:()=>({result:Promise.resolve("one"),retire:async()=>{}}),alive:async()=>true,kill:async()=>{},attach:()=>({argv:["fake"]})}; export default defineContext({id:"captured",title:${JSON.stringify(title)},machine:local({terminal})})`
  const raw = [{ path: "tend.context.ts", bytes: Buffer.from(source) }], files = raw.map(file => ({ path: file.path, contents: file.bytes.toString("base64") }))
  return { manifest: createContextSourceManifest(raw), files, sourceDigest: digestEncodedContextTransferFiles(files) }
}
const fakePrepare: typeof prepareCapturedContextSource = async ({ source }) => ({ sourceDigest: source.sourceDigest, controllerSource: "", view: { status: "absent" }, config: defineContext({ id: "captured", title: "Original", machine: local({ terminal: { id: "fake", spawn: () => ({ result: Promise.resolve("one"), retire: async () => {} }), alive: async () => true, kill: async () => {}, attach: () => ({ argv: ["fake"] }) } }) }) })
const world = async () => {
  const root = await mkdtemp(join(realpathSync(tmpdir()), "tend-source-journal-")); roots.push(root)
  const filesystem = openContextSourceFilesystem(), directory = filesystem.openRoot(root), identity = filesystem.identity(directory); filesystem.close()
  const runtime = createDaemonRuntime(); runtimes.push(runtime)
  const authority = { scopeId: "scope", originScope: "context-action", sourceMachineId: "local", sourceRoot: root, destinationRoot: { directory: root, identity }, allowedOperations: ["create", "replace"] as const }
  const options = { runtime, authority, journalDirectory: join(root, "journal"), stageDirectory: join(root, "stages"), prepare: fakePrepare }
  const source = capture(), input = { source: { machineId: "local", directory: root }, destinationName: "example", sourceDigest: source.sourceDigest, operation: { kind: "create" as const } }
  return { options, source, input }
}

/** A write that fails exactly once at `phase`, before or after that record reaches disk. */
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

const canonicalWorld = async () => {
  const setup = await world()
  const key = `canonical_${crypto.randomUUID()}`
  globalKeys.push(key)
  const sourceText = Buffer.from(setup.source.files[0]!.contents, "base64").toString()
    .replace('export default defineContext', `globalThis[${JSON.stringify(key)}]=(globalThis[${JSON.stringify(key)}]??0)+1; const evaluation=globalThis[${JSON.stringify(key)}]; export default defineContext`)
    .replace('machine:local({terminal})', 'machine:local({terminal}),actions:{version:{description:"Version",input:{},async run(){return {evaluation}}}}')
  const raw = [{ path: "tend.context.ts", bytes: Buffer.from(sourceText) }, { path: "tend.view.tsx", bytes: Buffer.from('export default function View(){return <div className="p-[37px]">Canonical</div>}') }]
  const files = raw.map(file => ({ path: file.path, contents: file.bytes.toString("base64") }))
  const source = { manifest: createContextSourceManifest(raw), files, sourceDigest: digestEncodedContextTransferFiles(files) }
  const input = { ...setup.input, sourceDigest: source.sourceDigest }
  const stateDirectory = join(setup.options.authority.destinationRoot.directory, "state")
  await mkdir(stateDirectory, { mode: 0o700 })
  const open = async (overrides: { write?: typeof writeOwnerFile; host?: (host: ContextHost) => ContextHost } = {}) => {
    const runtime = createDaemonRuntime(); runtimes.push(runtime)
    const writer = await openStateWriter({ stateDirectory }); runtime.own(() => writer.close(), "writer")
    const hosting = startContextHosting({ runtime, writer, stateDirectory, contextsRoot: setup.options.authority.destinationRoot.directory, pollIntervalMs: 0 })
    runtime.own(() => hosting.stop())
    let preparations = 0, prepared: Awaited<ReturnType<typeof prepareSource>> | undefined
    const journal = await openContextSourceJournal({ ...setup.options, runtime, write: overrides.write, hosting: overrides.host?.(hosting) ?? hosting,
      prepare: async args => { preparations++; return prepared = await prepareSource(args) },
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
  await writeFile(join(setup.canonical, "tend.context.ts"), "broken later source")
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
  expect(first.writer.current().contexts).toEqual([])
  await first.runtime.dispose()
  const next = await setup.open()
  await bootCanonical(next)
  expect(next.preparations()).toBe(0)
  expect(next.writer.current().contexts).toEqual([])
  const answer = await next.journal.create(next.journal.scope, "create", setup.input, capture("Not the admitted bytes"))
  expect(answer.status).toBe("completed")
  expect(next.preparations()).toBe(1)
  expect(await next.hosting.invokeAction("captured", "version", {})).toEqual({ evaluation: 2 })
  expect(await readFile(join(setup.canonical, "tend.context.ts"), "utf8")).toBe(Buffer.from(setup.source.files[0]!.contents, "base64").toString())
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
    operation: { kind: "replace", expectedContextId: "captured", expectedSourceDigest: setup.source.sourceDigest } }, setup.source)).rejects.toThrow("Only canonical creation")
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
    await writeFile(join(setup.options.authority.destinationRoot.directory, "competitor", "tend.context.ts"), Buffer.from(capture("Competitor").files[0]!.contents, "base64"))
  }
  const other = join(setup.options.authority.destinationRoot.directory, "other")
  await mkdir(other)
  const otherSource = Buffer.from(capture("Other").files[0]!.contents, "base64").toString().replace('id:"captured"', 'id:"other"')
    .replace('machine:local({terminal})', 'machine:local({terminal}),actions:{version:{description:"Read",input:{},async run(){return "Other"}}}')
  await writeFile(join(other, "tend.context.ts"), otherSource)
  const next = await setup.open()
  await bootCanonical(next)
  const evaluationBefore = globals[setup.key]
  const answer = await next.journal.create(next.journal.scope, "create", setup.input, setup.source)
  expect(answer.status).toBe("pending")
  expect(await next.hosting.invokeAction("other", "version", {})).toBe("Other")
  expect(await readFile(join(setup.canonical, "tend.context.ts"), "utf8")).toBe(Buffer.from(setup.source.files[0]!.contents, "base64").toString())
  await next.hosting.tick()
  expect(globals[setup.key]).toBe(Number(evaluationBefore) + 1)
  expect(next.writer.current().contexts.find(context => context.id === "captured")?.conditions.some(condition => condition.kind === "duplicate-id") ?? conflict === "inode").toBe(true)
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
  expect(first.writer.current().contexts).toEqual([])
  const next = await setup.open()
  await bootCanonical(next)
  expect((await next.journal.create(next.journal.scope, "create", setup.input, setup.source)).status).toBe("completed")
}, 30_000)

test("admission survives preparation failure and restart resumes its original capture", async () => {
  const { options, source, input } = await world()
  const first = await openContextSourceJournal({ ...options, prepare: async () => { throw new Error("transient compiler") } })
  expect((await first.stage(first.scope, "request", input, source)).status).toBe("pending")
  await first.close()
  let seen = ""
  const next = await openContextSourceJournal({ ...options, prepare: async args => { seen = args.source.sourceDigest; return fakePrepare(args) } })
  const result = await next.stage(next.scope, "request", input, capture("Later"))
  expect(result.status).toBe("staged")
  expect(seen).toBe(source.sourceDigest)
  expect((await next.stage(next.scope, "request", input, capture("Later again")))).toEqual(result)
  await next.close()
})

test("scope tokens and changed authority or request input cannot inherit existing admission", async () => {
  const { options, source, input } = await world()
  const first = await openContextSourceJournal({ ...options, prepare: async () => { throw new Error("pending") } })
  await expect(first.stage({ scopeId: "scope" }, "request", input, source)).rejects.toThrow("not admitted")
  await first.stage(first.scope, "request", input, source)
  await expect(first.stage(first.scope, "request", { ...input, destinationName: "different" }, source)).rejects.toThrow("different input")
  await first.close()
  await expect(openContextSourceJournal({ ...options, authority: { ...options.authority, allowedOperations: ["create"] } })).rejects.toThrow("authority changed")
  const next = await openContextSourceJournal(options)
  await expect(next.stage(first.scope, "request", input, source)).rejects.toThrow("not admitted")
  await next.close()
})

test("a generic failure after visible progress commit fences writes and preserves tree custody", async () => {
  const { options, source, input } = await world()
  let failed = false
  const journal = await openContextSourceJournal({ ...options, write: async (path, contents, mode) => {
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
  const journal = await openContextSourceJournal({ ...options, write: async (path, contents, mode) => { if (JSON.parse(contents).phase === "created") throw new Error("before record"); await writeOwnerFile(path, contents, mode) } })
  expect((await journal.stage(journal.scope, "request", input, source)).status).toBe("pending")
  await journal.close()
  const names = await readdir(options.stageDirectory)
  const next = await openContextSourceJournal(options)
  expect(await next.stage(next.scope, "request", input, source)).toMatchObject({ status: "pending", reason: "conflict" })
  expect(await readdir(options.stageDirectory)).toEqual(names)
  await next.close()
})

test("actual compiler identity is retained and stage replay survives reopen", async () => {
  const { options, source, input } = await world()
  const first = await openContextSourceJournal({ ...options, prepare: undefined })
  const result = await first.stage(first.scope, "actual", input, source)
  expect(result.status).toBe("staged")
  if (result.status !== "staged") throw result.error
  expect(result.receipt.facts.id).toBe("captured")
  expect(result.receipt.facts.title).toBe("Original")
  await first.close()
  const next = await openContextSourceJournal({ ...options, prepare: undefined })
  expect(await next.stage(next.scope, "actual", input, source)).toEqual(result)
  expect((await next.rebuildForUse(next.scope, "actual")).config.id).toBe("captured")
  await next.close()
}, 20_000)

test("progress from another request with identical input is refused on restart", async () => {
  const { options, source, input } = await world()
  const journal = await openContextSourceJournal(options)
  await journal.stage(journal.scope, "one", input, source)
  await journal.stage(journal.scope, "two", input, source)
  await journal.close()
  const names = (await readdir(options.journalDirectory)).filter(name => name.startsWith("progress-"))
  const first = JSON.parse(await readFile(join(options.journalDirectory, names[0]!), "utf8"))
  const second = JSON.parse(await readFile(join(options.journalDirectory, names[1]!), "utf8"))
  await writeFile(join(options.journalDirectory, names[1]!), JSON.stringify(first))
  await expect(openContextSourceJournal(options)).rejects.toThrow("record")
  await writeFile(join(options.journalDirectory, names[1]!), JSON.stringify({ ...second, receipt: { ...second.receipt, tree: first.receipt.tree } }))
  await expect(openContextSourceJournal(options)).rejects.toThrow("record")
})

test("durable receipt capacity survives restart without evicting earlier admissions", async () => {
  const { options, source, input } = await world()
  const pending = { ...options, prepare: async () => { throw new Error("retryable") } }
  const journal = await openContextSourceJournal(pending)
  for (let index = 0; index < 64; index++) await journal.stage(journal.scope, `request-${index}`, input, source)
  await expect(journal.stage(journal.scope, "overflow", input, source)).rejects.toThrow("capacity")
  await journal.close()
  const next = await openContextSourceJournal(pending)
  await expect(next.stage(next.scope, "overflow", input, source)).rejects.toThrow("capacity")
  expect((await readdir(options.journalDirectory)).filter(name => name.startsWith("admission-"))).toHaveLength(64)
  await next.close()
})

test("oversized admission and unknown crash temporary refuse before parsing or mutation", async () => {
  const { options, source, input } = await world()
  const journal = await openContextSourceJournal({ ...options, prepare: async () => { throw new Error("pending") } })
  await journal.stage(journal.scope, "one", input, source); await journal.close()
  const name = (await readdir(options.journalDirectory))[0]!
  await truncate(join(options.journalDirectory, name), 96 * 1024 * 1024 + 1)
  await expect(openContextSourceJournal(options)).rejects.toThrow("oversized")
  await rm(join(options.journalDirectory, name))
  await writeFile(join(options.journalDirectory, "unknown.tmp"), "retained", { mode: 0o600 })
  await expect(openContextSourceJournal(options)).rejects.toThrow("inventory")
  expect(await readFile(join(options.journalDirectory, "unknown.tmp"), "utf8")).toBe("retained")
})

test("valid Unicode declaration titles retain the SDK character contract", async () => {
  const { options, source, input } = await world()
  const journal = await openContextSourceJournal({ ...options, prepare: async args => { const result = await fakePrepare(args); return { ...result, config: defineContext({ ...result.config, title: "界".repeat(30) }) } } })
  const result = await journal.stage(journal.scope, "unicode", input, source)
  expect(result.status).toBe("staged")
  await journal.close()
})

test("root entries and recovered journal progress receive directory barriers before admission", async () => {
  const { options, source, input } = await world()
  const barriers: string[] = []
  const journal = await openContextSourceJournal({ ...options, syncDirectory: async path => { barriers.push(path); await syncOwnerDirectory(path) }, write: async (path, contents, mode) => { expect(barriers.length).toBeGreaterThanOrEqual(3); await writeOwnerFile(path, contents, mode) } })
  expect((await journal.stage(journal.scope, "barriers", input, source)).status).toBe("staged")
  expect(barriers).toContain(options.journalDirectory)
  await journal.close()
})

test("runtime disposal joins a held journal startup and rejects late acquisition", async () => {
  const { options } = await world()
  const entered = Promise.withResolvers<void>(), release = Promise.withResolvers<void>()
  let first = true
  const opening = openContextSourceJournal({ ...options, syncDirectory: async path => { if (first) { first = false; entered.resolve(); await release.promise } await syncOwnerDirectory(path) } })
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
  const journal = await openContextSourceJournal({ ...options, prepare: async args => { entered.resolve(); await release.promise; return fakePrepare(args) } })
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
  const journal = await openContextSourceJournal({ ...options, prepare: async () => { calls++; throw new Error("pending") } })
  await journal.stage(journal.scope, "reload", input, source)
  const name = (await readdir(options.journalDirectory)).find(name => name.startsWith("admission-"))!
  await writeFile(join(options.journalDirectory, name), "{}")
  expect(await journal.stage(journal.scope, "reload", input, source)).toMatchObject({ status: "pending", reason: "conflict" })
  expect(calls).toBe(1)
  await journal.close()
})

test("a moved tree survives a rejected staged receipt and restart completes it", async () => {
  const { options, source, input } = await world()
  const journal = await openContextSourceJournal({ ...options, write: async (path, contents, mode) => { if (JSON.parse(contents).phase === "staged") throw undefined; await writeOwnerFile(path, contents, mode) } })
  expect(await journal.stage(journal.scope, "move", input, source)).toMatchObject({ status: "pending", reason: "io" })
  expect((await readdir(options.stageDirectory)).filter(name => name.startsWith("ready-"))).toHaveLength(1)
  await journal.close()
  const reopened = await openContextSourceJournal(options)
  expect((await reopened.stage(reopened.scope, "move", input, source)).status).toBe("staged")
  await reopened.close()
})

test("shutdown joins held preparation and returns no staged result", async () => {
  const { options, source, input } = await world()
  const entered = Promise.withResolvers<void>(), release = Promise.withResolvers<void>()
  const journal = await openContextSourceJournal({ ...options, prepare: async args => { entered.resolve(); await release.promise; return fakePrepare(args) } })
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
  const journal = await openContextSourceJournal({ ...options, prepare: async args => {
    const prepared = await fakePrepare(args)
    return { ...prepared, config: defineContext({ ...prepared.config, machine: ssh({ host, terminal: prepared.config.machine.terminal }) }) }
  } })
  const result = await journal.stage(journal.scope, "ssh-facts", input, source)
  expect(result.status).toBe("staged")
  if (result.status === "staged") expect(result.receipt.facts.machine.host).toBe(host)
  await journal.close()
})

test("runtime disposal immediately rejects new admissions before asynchronous cleanup", async () => {
  const { options, source, input } = await world()
  const journal = await openContextSourceJournal(options)
  const disposing = options.runtime.dispose()
  await expect(journal.stage(journal.scope, "too-late", input, source)).rejects.toThrow("closed")
  await disposing
})

test("recovered move retains both the original tree and a competing source occupant", async () => {
  const { options, source, input } = await world()
  const journal = await openContextSourceJournal({ ...options, write: async (path, contents, mode) => { if (JSON.parse(contents).phase === "staged") throw new Error("receipt"); await writeOwnerFile(path, contents, mode) } })
  await journal.stage(journal.scope, "competing", input, source)
  const ready = (await readdir(options.stageDirectory)).find(name => name.startsWith("ready-"))!
  const building = ready.replace("ready-", "building-")
  await mkdir(join(options.stageDirectory, building))
  await writeFile(join(options.stageDirectory, building, "unknown"), "retain")
  await journal.close()
  const reopened = await openContextSourceJournal(options)
  expect(await reopened.stage(reopened.scope, "competing", input, source)).toMatchObject({ status: "pending", reason: "conflict" })
  expect(await readFile(join(options.stageDirectory, building, "unknown"), "utf8")).toBe("retain")
  expect(await readdir(join(options.stageDirectory, ready))).toContain("tend.context.ts")
  await reopened.close()
})

test("shutdown joins a held rebuild and does not return a prepared config", async () => {
  const { options, source, input } = await world()
  const entered = Promise.withResolvers<void>(), release = Promise.withResolvers<void>()
  let calls = 0
  const journal = await openContextSourceJournal({ ...options, prepare: async args => { if (++calls === 2) { entered.resolve(); await release.promise } return fakePrepare(args) } })
  await journal.stage(journal.scope, "rebuild-close", input, source)
  const rebuilding = journal.rebuildForUse(journal.scope, "rebuild-close")
  const answer = rebuilding.then(() => "returned", error => String(error))
  await entered.promise
  const closing = journal.close()
  release.resolve()
  expect(await answer).toContain("closed during preparation")
  await closing
})
