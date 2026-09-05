import { afterEach, expect, test } from "bun:test"
import { existsSync } from "node:fs"
import { createHash } from "node:crypto"
import { cp, lstat, mkdir, mkdtemp, readFile, readdir, realpath, rm, symlink, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { createDaemonRuntime } from "../runtime/daemon-runtime"
import { writeOwnerFile } from "../state/owner-file"
import { openContextSourceFilesystem } from "./context-source-filesystem"
import { readContextSourceJournalAdmissions } from "./context-source-journal"
import { startDaemonServer } from "../transport/daemon-server"
import { buildProcedures } from "../transport/procedures"
import { createSessionHost } from "../sessions/session-host"
import { openStateWriter } from "../state/state-writer"
import { startContextHosting } from "./context-hosting"
import { createContextLoadService, ContextLoadPendingError } from "./context-load"
import { reconcileDaemonBeforeServing } from "../bootstrap/daemon-boot"
import type { ContextLoadInput } from "../../../../packages/tend/src/index"

const roots: string[] = [], runtimes: ReturnType<typeof createDaemonRuntime>[] = []
afterEach(async () => { for (const runtime of runtimes.splice(0)) await runtime.dispose(); for (const root of roots.splice(0)) await rm(root, { recursive: true }) })
const user = { kind: "user" as const }, context = { kind: "context" as const, contextId: "author" }
const live = { assertLive() {} }
const controller = (id = "loaded") => `import {defineContext,local} from "tend";
const terminal={id:"fake",spawn:()=>({result:Promise.resolve("one"),retire:async()=>{}}),alive:async()=>true,kill:async()=>{},attach:()=>({argv:["fake"]})};
export default defineContext({id:${JSON.stringify(id)},title:"Loaded",machine:local({terminal}),actions:{version:{description:"Version",input:{},async run(){return "loaded"}}}})`
const world = async () => {
  const root = await mkdtemp(join(await realpath(tmpdir()), "tend-public-load-")); roots.push(root)
  const stateDirectory = join(root, "state"), contextsRoot = join(root, "contexts"), source = join(root, "authoring")
  for (const path of [stateDirectory, contextsRoot, source]) await mkdir(path, { mode: 0o700 })
  await writeFile(join(source, "tend.context.ts"), controller())
  await writeFile(join(source, "tend.view.tsx"), 'export default function View(){return <div>Loaded view</div>}')
  const input: ContextLoadInput = { requestId: "request", source: { machine: "local", directory: source }, destinationName: "destination", operation: { kind: "create" } }
  const open = async (extra: Partial<Parameters<typeof createContextLoadService>[0]> = {}) => {
    const runtime = createDaemonRuntime(); runtimes.push(runtime)
    const writer = await openStateWriter({ stateDirectory }); runtime.own(() => writer.close(), "writer")
    let loads!: ReturnType<typeof createContextLoadService>
    const hosting = startContextHosting({ runtime, writer, contextsRoot: extra.contextsRoot ?? contextsRoot, stateDirectory, pollIntervalMs: 0,
      loadContext: (contextId, input, lease) => loads.load({ kind: "context", contextId }, input, lease) })
    runtime.own(() => hosting.stop())
    loads = createContextLoadService({ runtime, stateDirectory, contextsRoot, hosting, ...extra })
    await reconcileDaemonBeforeServing({ sourcePublications: loads, hosting, remoteHosting: undefined,
      sessions: { pollOnce: async () => {}, startPolling() {} } })
    return { runtime, writer, hosting, loads }
  }
  return { root, source, stateDirectory, contextsRoot, input, open }
}

test("contexts.load activates local source and replays before recapture even after restart", async () => {
  const setup = await world(), first = await setup.open()
  const receipt = await first.loads.load(user, setup.input)
  expect(receipt).toMatchObject({ requestId: "request", contextId: "loaded", destinationName: "destination", activation: { machine: "local" }, viewStatus: "built" })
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
  const options = { contextsRoot: join(alias, "contexts"), stateDirectory: join(alias, "state") }
  const first = await setup.open(options)
  await expect(first.loads.load(user, { ...setup.input, source: { machine: "local", directory: join(alias, "authoring") } })).rejects.toThrow()
  const receipt = await first.loads.load(user, setup.input)
  expect(receipt).toMatchObject({ requestId: "request", contextId: "loaded", destinationName: "destination", activation: { machine: "local" }, viewStatus: "built" })
  expect(await first.hosting.invokeAction("loaded", "version", {})).toBe("loaded")
  const [folder] = await readdir(join(setup.stateDirectory, "context-loads"))
  const [summary] = await readContextSourceJournalAdmissions(join(setup.stateDirectory, "context-loads", folder!, "journal"))
  const destination = await lstat(setup.contextsRoot, { bigint: true })
  expect(summary!.admission.authority.destinationRoot).toEqual({ directory: setup.contextsRoot, identity: { device: destination.dev.toString(), inode: destination.ino.toString() } })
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
  await symlink(inventory, join(setup.stateDirectory, "context-loads"))
  await expect(setup.open({ stateDirectory: join(alias, "state") })).rejects.toThrow("not private")
  expect(await readdir(inventory)).toEqual([])
})

test("retargeting a configured destination alias after startup refuses publication", async () => {
  const setup = await world(), alias = join(setup.root, "configured-alias"), other = join(setup.root, "other")
  await symlink(setup.root, alias)
  await mkdir(join(other, "contexts"), { recursive: true })
  const owner = await setup.open({ contextsRoot: join(alias, "contexts"), capture: async path => {
    const fs = openContextSourceFilesystem(), directory = fs.openRoot(path)
    try {
      const source = fs.inspectTree(directory).source
      await rm(alias); await symlink(other, alias)
      return source
    } finally { directory.close(); fs.close() }
  } })
  await expect(owner.loads.load(user, setup.input)).rejects.toThrow("destination parent changed")
  expect(owner.writer.current().contexts).toEqual([])
  expect(await readdir(join(other, "contexts"))).toEqual([])
  expect(existsSync(join(setup.contextsRoot, "destination"))).toBe(false)
})

test("retargeting a configured alias during publication cannot accept an identical tree under another root", async () => {
  const setup = await world(), alias = join(setup.root, "configured-alias"), other = join(setup.root, "other")
  await symlink(setup.root, alias)
  await mkdir(join(other, "contexts"), { recursive: true })
  let retargeted = false
  const owner = await setup.open({ contextsRoot: join(alias, "contexts"), write: async (path, contents, mode) => {
    await writeOwnerFile(path, contents, mode)
    if (JSON.parse(contents).phase === "published" && !retargeted) {
      await cp(join(setup.contextsRoot, "destination"), join(other, "contexts", "destination"), { recursive: true })
      await rm(alias); await symlink(other, alias)
      retargeted = true
    }
  } })
  await expect(owner.loads.load(user, setup.input)).rejects.toThrow("destination parent changed")
  expect(retargeted).toBe(true)
  expect(owner.writer.current().contexts).toEqual([])
  await expect(owner.hosting.invokeAction("loaded", "version", {})).rejects.toThrow()
  expect(await readFile(join(other, "contexts", "destination", "tend.context.ts"), "utf8")).toBe(await readFile(join(setup.contextsRoot, "destination", "tend.context.ts"), "utf8"))
})

test("contexts.load binds a global request ID to its context origin while the user can recover it", async () => {
  const setup = await world(), owner = await setup.open()
  const receipt = await owner.loads.load(context, setup.input, live)
  await expect(owner.loads.load({ kind: "context", contextId: "other" }, setup.input, live)).rejects.toThrow("another context")
  expect(await owner.loads.load(user, setup.input)).toEqual(receipt)
  await expect(owner.loads.load(user, { ...setup.input, source: { ...setup.input.source, directory: join(setup.root, "does-not-exist") } })).rejects.toThrow("different input")
  await expect(owner.loads.load({ kind: "agent" } as never, setup.input)).rejects.toThrow("trusted context")
})

test("contexts.load applies one admission budget across distinct source scopes and restart", async () => {
  const setup = await world()
  const options = { limits: { records: 2 }, prepare: async () => { throw new Error("preparation pending") } }
  const owner = await setup.open(options)
  await expect(owner.loads.load(context, setup.input, live)).rejects.toBeInstanceOf(ContextLoadPendingError)
  const other = join(setup.root, "other-source"); await mkdir(other); await writeFile(join(other, "tend.context.ts"), controller("other"))
  await expect(owner.loads.load(user, { ...setup.input, requestId: "second", source: { machine: "local", directory: other }, destinationName: "second" })).rejects.toBeInstanceOf(ContextLoadPendingError)
  await owner.runtime.dispose()
  const next = await setup.open(options)
  await expect(next.loads.load(user, { ...setup.input, requestId: "third", source: { machine: "local", directory: join(setup.root, "missing") } })).rejects.toThrow("capacity")
})

test("contexts.load refuses replacement and remote source before source access", async () => {
  const setup = await world(), owner = await setup.open()
  const missing = { ...setup.input.source, directory: join(setup.root, "missing") }
  await expect(owner.loads.load(user, { ...setup.input, source: missing, operation: { kind: "replace", expectedContextId: "loaded", expectedSourceDigest: "a".repeat(64) } })).rejects.toThrow("Replacement")
  await expect(owner.loads.load(user, { ...setup.input, source: { ...missing, machine: "remote@example" } })).rejects.toThrow("Remote")
  expect(owner.writer.current().contexts).toEqual([])
})

for (const bound of ["decodedBytes", "totalAdmissionBytes"] as const) test(`contexts.load counts ${bound} across admissions and restart`, async () => {
  const setup = await world(), first = await setup.open()
  const receipt = await first.loads.load(user, setup.input)
  const [folder] = await readdir(join(setup.stateDirectory, "context-loads"))
  const [summary] = await readContextSourceJournalAdmissions(join(setup.stateDirectory, "context-loads", folder!, "journal"))
  await first.runtime.dispose()
  const next = await setup.open({ limits: { [bound]: bound === "decodedBytes" ? summary!.decodedBytes : summary!.encodedBytes } })
  expect(await next.loads.load(user, setup.input)).toEqual(receipt)
  await expect(next.loads.load(user, { ...setup.input, requestId: "next", destinationName: "next" })).rejects.toThrow("capacity")
  expect(await readdir(join(setup.stateDirectory, "context-loads"))).toEqual([folder!])
})

test("a context retiring during capture cannot admit a load", async () => {
  const setup = await world(), entered = Promise.withResolvers<void>(), release = Promise.withResolvers<void>()
  let retired = false
  const owner = await setup.open({ capture: async path => {
    entered.resolve(); await release.promise
    const fs = openContextSourceFilesystem(), directory = fs.openRoot(path)
    try { return fs.inspectTree(directory).source } finally { directory.close(); fs.close() }
  } })
  const loading = owner.loads.load(context, setup.input, { assertLive() { if (retired) throw new Error("retired") } })
  await entered.promise; retired = true; release.resolve()
  await expect(loading).rejects.toThrow("retired")
  expect(await readdir(join(setup.stateDirectory, "context-loads"))).toEqual([])
  expect(owner.writer.current().contexts).toEqual([])
})

test("an admitted load finishes after its context retires", async () => {
  const setup = await world(), entered = Promise.withResolvers<void>(), release = Promise.withResolvers<void>()
  let retired = false
  const owner = await setup.open({ write: async (path, contents, mode) => {
    if (JSON.parse(contents).phase === "published") { entered.resolve(); await release.promise }
    return writeOwnerFile(path, contents, mode)
  } })
  const loading = owner.loads.load(context, setup.input, { assertLive() { if (retired) throw new Error("retired") } })
  await entered.promise; retired = true; release.resolve()
  const receipt = await loading
  expect(receipt.contextId).toBe("loaded")
  expect(await owner.hosting.invokeAction("loaded", "version", {})).toBe("loaded")
  expect(await owner.loads.load(user, setup.input)).toEqual(receipt)
})

test("restart reserves a published load before discovery and resumes without its source", async () => {
  const setup = await world()
  const first = await setup.open({ write: async (path, contents, mode) => {
    if (JSON.parse(contents).phase === "completed") throw new Error("receipt disk unavailable")
    return writeOwnerFile(path, contents, mode)
  } })
  await expect(first.loads.load(user, setup.input)).rejects.toBeInstanceOf(ContextLoadPendingError)
  await first.runtime.dispose(); await rm(setup.source, { recursive: true })
  const next = await setup.open()
  await expect(next.hosting.invokeAction("loaded", "version", {})).rejects.toThrow()
  const receipt = await next.loads.load(user, setup.input)
  expect(receipt.contextId).toBe("loaded")
  expect(await next.hosting.invokeAction("loaded", "version", {})).toBe("loaded")
})


test("an agent-facing authored action and user RPC share load receipts; direct agent calls are refused", async () => {
  const setup = await world()
  const author = join(setup.contextsRoot, "author"); await mkdir(author)
  await writeFile(join(author, "tend.context.ts"), controller("author").replace('async run(){return "loaded"}', `async run(tend){return tend.contexts.load(${JSON.stringify(setup.input)})}`))
  const owner = await setup.open()
  const receipt = await owner.hosting.invokeAction("author", "version", {}, { sessionId: "agent-session", contextId: "author" })
  const socketPath = join(setup.root, "rpc.sock")
  const sessions = createSessionHost({ writer: owner.writer, socketPath }); owner.runtime.own(() => sessions.stop())
  const procedures = buildProcedures({ sessions, loadContext: input => owner.loads.load(user, input),
    drawContext: (id, draw) => owner.hosting.drawContext(id, draw), actionTools: audience => owner.hosting.actionTools(audience),
    releaseMachinePin: async () => {}, reloadContext: async () => ({ fingerprint: "unused", revision: 0 }) })
  const server = await startDaemonServer({ writer: owner.writer, socketPath, procedures,
    resolveAgent: token => token === "a".repeat(32) ? { sessionId: "agent-session", contextId: "author" } : undefined })
  owner.runtime.own(() => server.stop())
  const call = (token?: string) => fetch("http://tend.local/v1/rpc/contexts.load", { unix: socketPath, method: "POST",
    headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify(setup.input) })
  const recovered = await call()
  expect(recovered.status).toBe(200)
  expect(await recovered.json()).toEqual(receipt)
  const denied = await call("a".repeat(32))
  expect(denied.status).toBe(400)
  expect(await denied.text()).toContain("cannot reach")
  const tools = await procedures["tools"]!({}, { caller: { kind: "agent", sessionId: "agent-session", contextId: "author" } } as never) as { tools: { name: string }[] }
  expect(JSON.stringify(tools)).not.toContain('"contexts.load"')
})


test("contexts.load reports a failed view separately from a working activation", async () => {
  const setup = await world()
  await writeFile(join(setup.source, "tend.view.tsx"), 'export default function View(){return <div>}')
  const owner = await setup.open()
  expect((await owner.loads.load(user, setup.input)).viewStatus).toBe("failed")
  expect(await owner.hosting.invokeAction("loaded", "version", {})).toBe("loaded")
})


test("an RPC retry with the same invocation ID recovers a pending durable load", async () => {
  const setup = await world()
  let failReceipt = true
  const owner = await setup.open({ write: async (path, contents, mode) => {
    if (JSON.parse(contents).phase === "completed" && failReceipt) { failReceipt = false; throw new Error("receipt disk unavailable") }
    return writeOwnerFile(path, contents, mode)
  } })
  const socketPath = join(setup.root, "retry.sock")
  const sessions = createSessionHost({ writer: owner.writer, socketPath }); owner.runtime.own(() => sessions.stop())
  const procedures = buildProcedures({ sessions, loadContext: input => owner.loads.load(user, input),
    drawContext: async () => {}, actionTools: () => [], releaseMachinePin: async () => {},
    reloadContext: async () => ({ fingerprint: "unused", revision: 0 }) })
  const server = await startDaemonServer({ writer: owner.writer, socketPath, procedures }); owner.runtime.own(() => server.stop())
  const call = () => fetch("http://tend.local/v1/rpc/contexts.load", { unix: socketPath, method: "POST",
    headers: { "content-type": "application/json" }, body: JSON.stringify({ ...setup.input, invocationId: "retry" }) })
  const pending = await call()
  expect(pending.status).toBe(500)
  await pending.arrayBuffer()
  expect(owner.writer.current().invocations[JSON.stringify(["user", "retry"])]).toBeUndefined()
  await rm(setup.source, { recursive: true })
  const recovered = await call()
  expect(recovered.status).toBe(200)
  expect((await recovered.json()).contextId).toBe("loaded")
  expect(await owner.hosting.invokeAction("loaded", "version", {})).toBe("loaded")
})


test("contexts.load refuses SSH execution without publishing a canonical source", async () => {
  const setup = await world()
  await writeFile(join(setup.source, "tend.context.ts"), controller().replace('{defineContext,local}', '{defineContext,ssh}').replace('machine:local({terminal})', 'machine:ssh({host:"dev-brian",terminal})'))
  const owner = await setup.open()
  await expect(owner.loads.load(user, setup.input)).rejects.toThrow("Remote context execution")
  expect(await readdir(setup.contextsRoot)).toEqual([])
  expect(owner.writer.current().contexts).toEqual([])
})


test("retirement during journal setup releases its owner for a same-process user retry", async () => {
  const setup = await world(), owner = await setup.open()
  const requestFolder = createHash("sha256").update(JSON.stringify(setup.input.requestId)).digest("hex")
  const stages = join(setup.stateDirectory, "context-loads", requestFolder, "stages")
  await expect(owner.loads.load(context, setup.input, { assertLive() {
    if (existsSync(stages)) throw new Error("activation retired during setup")
  } })).rejects.toThrow("activation retired during setup")
  expect(owner.writer.current().contexts).toEqual([])
  const receipt = await owner.loads.load(user, setup.input)
  expect(receipt.contextId).toBe("loaded")
  expect(await owner.hosting.invokeAction("loaded", "version", {})).toBe("loaded")
})
