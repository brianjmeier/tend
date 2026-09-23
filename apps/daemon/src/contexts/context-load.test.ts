import { afterEach, expect, test } from "bun:test"
import { existsSync } from "node:fs"
import { createHash } from "node:crypto"
import { appendFile, cp, lstat, mkdir, mkdtemp, readFile, readdir, realpath, rename, rm, symlink, writeFile } from "node:fs/promises"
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
import type { ContextHost } from "./context-hosting"
import { ContextLoadRefusedError, ContextLoadPendingError } from "./context-load"
import { answerContextHistory, createContextChangeLog } from "./context-change-log"
import { reconcileDaemonBeforeServing } from "../bootstrap/daemon-boot"
import type { StationLoadInput } from "../../../../packages/tend/src/index"
import { openSourcePublicationAuthority } from "../machines/remote-source-publication-relay"
import { createPublicationRequest, type PublicationInput } from "../machines/remote-source-publication-protocol"
import { writeContextSourceBundle } from "../../../../tooling/build/context-source-bundle"
import { createTestContextLoads, startTestHosting } from "../test-support/test-daemon"

test("authenticated remote capture uses the canonical journal and replays after both source and service disappear", async () => {
  const setup = await world(), runtime = createDaemonRuntime(); runtimes.push(runtime)
  const authority = await openSourcePublicationAuthority({ runtime, stateDirectory: setup.stateDirectory, machineId: "local" })
  const provision = await authority.issue("brian@dev.internal", "author", "a".repeat(64))
  const filesystem = openContextSourceFilesystem(), directory = filesystem.openRoot(setup.source)
  const capture = filesystem.inspectTree(directory).source; directory.close(); filesystem.close()
  const input = { ...setup.input, source: { machine: "brian@dev.internal", directory: "/remote/unknown-at-deployment", expectedManifest: capture.manifest } }
  const request = createPublicationRequest(provision.grant, input, capture)
  const options = { verifyPublication: authority.verify, capture: async () => { throw new Error("A received publication must never read its remote path locally.") } }
  const owner = await setup.open(options)
  await expect(owner.loads.loadPublication("foreign@host", request, capture)).rejects.toThrow("authority")
  const receipt = await owner.loads.loadPublication("brian@dev.internal", request, capture)
  expect(receipt).toMatchObject({ requestId: input.requestId, contextId: "loaded", sourceDigest: capture.sourceDigest, activation: { machine: "local" } })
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
  const filesystem = openContextSourceFilesystem(), directory = filesystem.openRoot(setup.source)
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
  await expect(owner.loads.loadPublication("brian@dev.internal", request)).rejects.toBeInstanceOf(ContextLoadPendingError)
  release.resolve(); await gated
  await owner.runtime.dispose()
  const restored = await setup.open({ verifyPublication: authority.verify })
  await restored.loads.withPublicationAuthorityGate(async grantIds => expect(grantIds).toEqual([provision.grant.grantId]))
}, 30_000)

test("canonical SSH publication retains the execution host receipt across restart", async () => {
  const setup = await world()
  await writeFile(join(setup.source, "tend.context.ts"), controller().replace('{defineContext,local}', '{defineContext,ssh}').replace('machine:local({terminal})', 'machine:ssh({host:"dev-brian",terminal})'))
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
  const filesystem = openContextSourceFilesystem(), directory = filesystem.openRoot(setup.source)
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
  /* Only after every hosted station is gone: a loop tick reads XDG_STATE_HOME afresh. */
  for (const restore of restores.splice(0)) restore()
  for (const root of roots.splice(0)) await rm(root, { recursive: true })
})
/** Point the state root at a private directory until this test's runtimes are disposed. */
const privateStateHome = (path: string) => {
  const previous = process.env.XDG_STATE_HOME
  process.env.XDG_STATE_HOME = path
  restores.push(() => { if (previous === undefined) delete process.env.XDG_STATE_HOME; else process.env.XDG_STATE_HOME = previous })
}
const user = { kind: "user" as const }, context = { kind: "context" as const, contextId: "author" }
const change = { subject: "Rewrite the controller", body: "Why: the test replaces the running source.\nTested: bun test context-load.test.ts" }
const live = { assertLive() {} }
const controller = (id = "loaded", version = "loaded") => `import {defineContext,local} from "tend";
const terminal={id:"fake",spawn:()=>({result:Promise.resolve("one"),retire:async()=>{}}),alive:async()=>true,kill:async()=>{},attach:()=>({argv:["fake"]})};
export default defineContext({id:${JSON.stringify(id)},title:"Loaded",machine:local({terminal}),actions:{version:{description:"Version",input:{},async run(){return ${JSON.stringify(version)}}}}})`
const world = async () => {
  const root = await mkdtemp(join(await realpath(tmpdir()), "tend-public-load-")); roots.push(root)
  const stateDirectory = join(root, "state"), contextsRoot = join(root, "contexts"), source = join(root, "authoring")
  for (const path of [stateDirectory, contextsRoot, source]) await mkdir(path, { mode: 0o700 })
  await writeFile(join(source, "tend.context.ts"), controller())
  await writeFile(join(source, "tend.view.tsx"), 'export default function View(){return <div>Loaded view</div>}')
  const input: StationLoadInput = { requestId: "request", source: { machine: "local", directory: source }, destinationName: "destination", operation: { kind: "create" } }
  const open = async (extra: Partial<Parameters<typeof createTestContextLoads>[0]> = {}, host?: (hosting: ContextHost) => ContextHost) => {
    const runtime = createDaemonRuntime(); runtimes.push(runtime)
    const writer = await openStateWriter({ scope: runtime.scope("writer"), stateDirectory })
    let loads!: ReturnType<typeof createTestContextLoads>
    const changes = createContextChangeLog({ scope: runtime.scope("services"), stateDirectory })
    const hosting = startTestHosting({ runtime, writer, contextsRoot: extra.contextsRoot ?? contextsRoot, stateDirectory, changes,
      loadContext: (contextId, input, lease, actor) => loads.load({ kind: "context", contextId, ...(actor === undefined ? {} : { actor }) }, input, lease) })
    runtime.own(() => hosting.stop())
    loads = createTestContextLoads({ runtime, stateDirectory, contextsRoot, hosting: host?.(hosting) ?? hosting, changes, ...extra })
    await reconcileDaemonBeforeServing({ sourcePublications: loads, hosting, remoteHosting: undefined,
      sessions: { pollOnce: async () => {}, startPolling() {} } })
    return { runtime, writer, hosting, loads, changes }
  }
  return { root, source, stateDirectory, contextsRoot, input, open }
}

const replacementWorld = async (options: Partial<Parameters<typeof createTestContextLoads>[0]> = {}) => {
  const setup = await world(), owner = await setup.open(options)
  const original = await owner.loads.load(user, setup.input)
  await writeFile(join(setup.source, "tend.context.ts"), controller("loaded", "replacement"))
  const input = { ...setup.input, requestId: "replacement", change, operation: {
    kind: "replace", expectedContextId: original.contextId, expectedSourceDigest: original.sourceDigest,
  } } satisfies StationLoadInput
  return { setup, owner, original, input }
}

test("contexts.load replaces local source with a usable generation and replays its historical receipt after later replacement", async () => {
  const { setup, owner, original, input } = await replacementWorld()
  const replaced = await owner.loads.load(user, input)
  expect(replaced).toMatchObject({ requestId: "replacement", contextId: "loaded", destinationName: "destination", viewStatus: "built", activation: { machine: "local" } })
  expect(replaced.sourceDigest).not.toBe(original.sourceDigest)
  expect(await owner.hosting.invokeAction("loaded", "version", {})).toBe("replacement")
  await writeFile(join(setup.source, "tend.context.ts"), controller("successor", "later"))
  const laterInput: StationLoadInput = { ...input, requestId: "later", change, operation: {
    kind: "replace", expectedContextId: replaced.contextId, expectedSourceDigest: replaced.sourceDigest,
  } }
  const later = await owner.loads.load(user, laterInput)
  expect(later.contextId).toBe("successor")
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
  /* Workers' own layout: the entry imports "./settings" beside the settings.json the daemon writes. */
  const pairedStation = async (source: string, version: string) => {
    await writeFile(join(source, "settings.ts"), `export const version = ${JSON.stringify(version)}`)
    await writeFile(join(source, "settings.json"), '{"login":"brian"}')
    await writeFile(join(source, "tend.context.ts"), controller("loaded", "unused").replace('import {defineContext,local} from "tend";', 'import {defineContext,local} from "tend";\nimport {version} from "./settings";').replace('return "unused"', "return version"))
  }
  const setup = await world(), authorityRuntime = createDaemonRuntime(); runtimes.push(authorityRuntime)
  const authority = await openSourcePublicationAuthority({ runtime: authorityRuntime, stateDirectory: setup.stateDirectory, machineId: "local" })
  const provision = await authority.issue("brian@dev.internal", "author", "a".repeat(64))
  const owner = await setup.open({ verifyPublication: authority.verify })
  const original = await owner.loads.load(user, setup.input)

  await pairedStation(setup.source, "local replacement")
  const replaced = await owner.loads.load(user, { ...setup.input, requestId: "replacement", change, operation: {
    kind: "replace", expectedContextId: original.contextId, expectedSourceDigest: original.sourceDigest,
  } })
  expect(replaced).toMatchObject({ requestId: "replacement", contextId: "loaded", activation: { machine: "local" } })
  expect(await owner.hosting.invokeAction("loaded", "version", {})).toBe("local replacement")

  await pairedStation(setup.source, "remote replacement")
  const filesystem = openContextSourceFilesystem(), directory = filesystem.openRoot(setup.source)
  const capture = filesystem.inspectTree(directory).source; directory.close(); filesystem.close()
  /* A Worker on the devbox stamps its own change, as WC-07's literal case did. */
  const published = { ...setup.input, requestId: "published-replacement",
    change: { ...change, author: { kind: "session" as const, id: "worker-1", machine: "brian@dev.internal" } },
    source: { machine: "brian@dev.internal", directory: "/remote/workers", expectedManifest: capture.manifest },
    operation: { kind: "replace", expectedContextId: replaced.contextId, expectedSourceDigest: replaced.sourceDigest } } satisfies PublicationInput
  const receipt = await owner.loads.loadPublication("brian@dev.internal", createPublicationRequest(provision.grant, published, capture), capture)
  expect(receipt).toMatchObject({ requestId: "published-replacement", contextId: "loaded", sourceDigest: capture.sourceDigest })
  expect(await owner.hosting.invokeAction("loaded", "version", {})).toBe("remote replacement")
}, 30_000)

test("the shipped Workers takes a one-line README replacement, locally and published from the devbox (WC-13's literal case)", async () => {
  const setup = await world(), authorityRuntime = createDaemonRuntime(); runtimes.push(authorityRuntime)
  /* The tree the app ships: settings.ts beside its settings.json, links flattened. */
  const resource = join(setup.root, "resource")
  await writeContextSourceBundle(join(import.meta.dir, "../../../.."), resource)
  const source = join(resource, "native", "workers")
  privateStateHome(join(setup.root, "xdg-state"))
  const authority = await openSourcePublicationAuthority({ runtime: authorityRuntime, stateDirectory: setup.stateDirectory, machineId: "local" })
  const provision = await authority.issue("brian@dev.internal", "author", "a".repeat(64))
  const owner = await setup.open({ verifyPublication: authority.verify })
  const created = { requestId: "workers", source: { machine: "local", directory: source }, destinationName: "workers", operation: { kind: "create" } } satisfies StationLoadInput
  const original = await owner.loads.load(user, created)
  expect(original).toMatchObject({ contextId: "workers", activation: { machine: "local" } })

  await appendFile(join(source, "README.md"), "\nA line a local Worker staged.\n")
  const local = await owner.loads.load(user, { ...created, requestId: "workers-local-readme", change, operation: {
    kind: "replace", expectedContextId: original.contextId, expectedSourceDigest: original.sourceDigest,
  } })
  expect(local).toMatchObject({ requestId: "workers-local-readme", contextId: "workers", activation: { machine: "local" } })
  expect(local.sourceDigest).not.toBe(original.sourceDigest)

  await appendFile(join(source, "README.md"), "\nA line the devbox Worker staged.\n")
  const filesystem = openContextSourceFilesystem(), directory = filesystem.openRoot(source)
  const capture = filesystem.inspectTree(directory).source; directory.close(); filesystem.close()
  const published = { ...created, requestId: "workers-devbox-readme",
    change: { ...change, author: { kind: "session" as const, id: "worker-1", machine: "brian@dev.internal" } },
    source: { machine: "brian@dev.internal", directory: "/remote/workers", expectedManifest: capture.manifest },
    operation: { kind: "replace", expectedContextId: local.contextId, expectedSourceDigest: local.sourceDigest } } satisfies PublicationInput
  const remote = await owner.loads.loadPublication("brian@dev.internal", createPublicationRequest(provision.grant, published, capture), capture)
  expect(remote).toMatchObject({ requestId: "workers-devbox-readme", contextId: "workers", sourceDigest: capture.sourceDigest })
}, 60_000)

test("contexts.source reads the digest a replacement then accepts, names the destination, and refuses a tree the owner cannot publish", async () => {
  const { setup, owner, original } = await replacementWorld()
  const read = await owner.loads.source({ contextId: "loaded" })
  expect(read).toEqual({ contextId: "loaded", destinationName: "destination", sourceDigest: original.sourceDigest,
    manifest: { version: 1, files: expect.arrayContaining([expect.objectContaining({ path: "tend.context.ts" }), expect.objectContaining({ path: "tend.view.tsx" })]) } })
  const withFiles = await owner.loads.source({ contextId: "loaded", files: true })
  expect(withFiles.files!.map(file => file.path).sort()).toEqual(["tend.context.ts", "tend.view.tsx"])
  expect(Buffer.from(withFiles.files!.find(file => file.path === "tend.view.tsx")!.contents, "base64").toString()).toContain("Loaded view")
  expect((await owner.loads.source({ contextId: "loaded", files: false })).files).toBeUndefined()
  const replaced = await owner.loads.load(user, { ...setup.input, requestId: "from-read", change, operation: {
    kind: "replace", expectedContextId: read.contextId, expectedSourceDigest: read.sourceDigest } })
  expect((await owner.loads.source({ contextId: "loaded" })).sourceDigest).toBe(replaced.sourceDigest)
  await expect(owner.loads.source({ contextId: "nobody" })).rejects.toThrow('The source of context "nobody" cannot be read: no running context "nobody".')
  await expect(owner.loads.source({ contextId: "not an id!" })).rejects.toThrow()
  await symlink(setup.source, join(setup.contextsRoot, "destination", "lib"))
  await expect(owner.loads.source({ contextId: "loaded" })).rejects.toThrow(/cannot be read: the source at .*destination is not publishable: /)
}, 30_000)

test("contexts.load accepts an identical replacement without exchanging the source or restarting its controller", async () => {
  const setup = await world()
  await writeFile(join(setup.source, "tend.context.ts"), controller().replace("export default", "let calls = 0; export default").replace('return "loaded"', "return ++calls"))
  const owner = await setup.open(), original = await owner.loads.load(user, setup.input)
  expect(await owner.hosting.invokeAction("loaded", "version", {})).toBe(1)
  const canonical = join(setup.contextsRoot, setup.input.destinationName), identity = await lstat(canonical)
  const input: StationLoadInput = { ...setup.input, requestId: "identical", change, operation: {
    kind: "replace", expectedContextId: original.contextId, expectedSourceDigest: original.sourceDigest,
  } }
  const receipt = await owner.loads.load(user, input)
  expect(receipt.activation.fingerprint).toBe(original.activation.fingerprint)
  expect((await lstat(canonical)).ino).toBe(identity.ino)
  expect(await owner.hosting.invokeAction("loaded", "version", {})).toBe(2)
  expect(await owner.loads.load(user, input)).toEqual(receipt)
}, 30_000)

test("contexts.load binds both replacement expectations before recapture and across restart", async () => {
  const { setup, owner, input } = await replacementWorld()
  const receipt = await owner.loads.load(user, input)
  await rm(setup.source, { recursive: true })
  const changed = [
    { kind: "replace" as const, expectedContextId: "another", expectedSourceDigest: input.operation.expectedSourceDigest },
    { kind: "replace" as const, expectedContextId: "loaded", expectedSourceDigest: "f".repeat(64) },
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

test.each(["old identity", "old digest", "controller", "view"] as const)("contexts.load replacement refuses invalid %s while keeping the old source and action usable", async failure => {
  const { setup, owner, input } = await replacementWorld()
  const canonical = join(setup.contextsRoot, setup.input.destinationName), original = await readFile(join(canonical, "tend.context.ts"), "utf8")
  const identity = await lstat(canonical)
  if (failure === "old identity") input.operation.expectedContextId = "unrelated"
  if (failure === "old digest") input.operation.expectedSourceDigest = "a".repeat(64)
  if (failure === "controller") await writeFile(join(setup.source, "tend.context.ts"), "export default defineContext({")
  if (failure === "view") await writeFile(join(setup.source, "tend.view.tsx"), "export default function View(){return <div>}")
  const refused = await owner.loads.load(user, input).then(() => undefined, error => error)
  expect(refused).toBeInstanceOf(Error)
  // A controller that does not compile is refused for good: the bytes are the digest's, and a retry would hang the caller on the same answer.
  if (failure === "controller") { expect(refused).toBeInstanceOf(ContextLoadRefusedError); expect((refused as Error).message).toContain("The source does not build:") }
  else if (failure === "view") expect(refused).toBeInstanceOf(ContextLoadPendingError)
  else expect(refused).not.toBeInstanceOf(ContextLoadPendingError)
  expect(await owner.hosting.invokeAction("loaded", "version", {})).toBe("loaded")
  expect(await readFile(join(canonical, "tend.context.ts"), "utf8")).toBe(original)
  expect((await lstat(canonical)).ino).toBe(identity.ino)
}, 30_000)

test.each([
  ["replacement-intent", "after"],
  ["replacement-exchanged", "before"],
  ["replacement-completed", "before"],
] as const)("contexts.load resumes replacement after %s fails %s durability without reading source again", async (phase, timing) => {
  let fail = true
  const { setup, owner, input } = await replacementWorld({ write: async (path, contents, mode) => {
    if (fail && JSON.parse(contents).phase === phase) {
      fail = false
      if (timing === "after") await writeOwnerFile(path, contents, mode)
      throw new Error("replacement receipt interrupted")
    }
    return writeOwnerFile(path, contents, mode)
  } })
  const captured = await readFile(join(setup.source, "tend.context.ts"), "utf8")
  await expect(owner.loads.load(user, input)).rejects.toBeInstanceOf(ContextLoadPendingError)
  expect(await owner.hosting.invokeAction("loaded", "version", {})).toBe(phase === "replacement-intent" ? "loaded" : "replacement")
  const acceptedRevision = owner.writer.current().revision
  const canonical = join(setup.contextsRoot, setup.input.destinationName), identity = await lstat(canonical)
  await owner.runtime.dispose()
  await rm(setup.source, { recursive: true })
  const next = await setup.open()
  await expect(next.hosting.invokeAction("loaded", "version", {})).rejects.toThrow()
  const receipt = await next.loads.load(user, input)
  expect(await next.hosting.invokeAction("loaded", "version", {})).toBe("replacement")
  expect(await readFile(join(canonical, "tend.context.ts"), "utf8")).toBe(captured)
  if (phase !== "replacement-intent") {
    expect(receipt.activation.revision).toBe(acceptedRevision)
    expect((await lstat(canonical)).ino).toBe(identity.ino)
  }
  const { readContextPin } = await import("./context-pin")
  const pin = await readContextPin({ stateDirectory: setup.stateDirectory, directoryName: input.destinationName })
  expect("pin" in pin && pin.pin.fingerprint).toBe(receipt.activation.fingerprint)
  expect(await next.loads.load(user, input)).toEqual(receipt)
}, 30_000)

test("contexts.load repairs a rejected replacement pin write on restart before returning the retained receipt", async () => {
  let blocked = false
  const setup = await world(), pins = join(setup.stateDirectory, "context-pins"), saved = `${pins}-saved`
  const owner = await setup.open({ write: async (path, contents, mode) => {
    await writeOwnerFile(path, contents, mode)
    if (JSON.parse(contents).phase === "replacement-intent" && !blocked) {
      blocked = true
      await rename(pins, saved)
      await writeFile(pins, "pin directory unavailable")
    }
  } })
  const original = await owner.loads.load(user, setup.input)
  await writeFile(join(setup.source, "tend.context.ts"), controller("loaded", "replacement"))
  const input: StationLoadInput = { ...setup.input, requestId: "replacement", change, operation: {
    kind: "replace", expectedContextId: original.contextId, expectedSourceDigest: original.sourceDigest,
  } }
  try { await expect(owner.loads.load(user, input)).rejects.toBeInstanceOf(ContextLoadPendingError) }
  finally { if (blocked) { await rm(pins); await rename(saved, pins) } }
  expect(await owner.hosting.invokeAction("loaded", "version", {})).toBe("replacement")
  const acceptedRevision = owner.writer.current().revision
  await owner.runtime.dispose(); await rm(setup.source, { recursive: true })
  const next = await setup.open(), receipt = await next.loads.load(user, input)
  expect(receipt.activation.revision).toBe(acceptedRevision)
  expect(await next.hosting.invokeAction("loaded", "version", {})).toBe("replacement")
  const { readContextPin } = await import("./context-pin")
  const pin = await readContextPin({ stateDirectory: setup.stateDirectory, directoryName: input.destinationName })
  expect("pin" in pin && pin.pin.fingerprint).toBe(receipt.activation.fingerprint)
}, 30_000)

test("contexts.load shares one busy slot and retained capacity between create and replacement", async () => {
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
  expect(await readdir(join(setup.stateDirectory, "context-loads"))).toHaveLength(2)
  await owner.runtime.dispose()
  const next = await setup.open({ limits: { records: 2 } })
  expect(await next.loads.load(user, input)).toEqual(receipt)
  await expect(next.loads.load(user, third)).rejects.toThrow("capacity")
}, 30_000)

test("an agent-facing authored action can replace itself, return its receipt, and lose its old handle", async () => {
  const setup = await world()
  await writeFile(join(setup.source, "tend.context.ts"), controller().replace('input:{},async run(){return "loaded"}', `input:{directory:{type:"string"},digest:{type:"string"}},async run(tend,input){
    const receipt=await tend.stations.load({requestId:"self-replace",source:{machine:"local",directory:input.directory},destinationName:"destination",operation:{kind:"replace",expectedContextId:"loaded",expectedSourceDigest:input.digest},change:{subject:"Rewrite the controller",body:"Why: the test replaces the running source.\\nTested: bun test context-load.test.ts"}});
    let revoked=false;try{await tend.draw({stale:true})}catch{revoked=true}return {receipt,revoked}
  }`))
  const owner = await setup.open(), original = await owner.loads.load(user, setup.input)
  await writeFile(join(setup.source, "tend.context.ts"), controller("loaded", "replacement"))
  const answer = await owner.hosting.invokeAction("loaded", "version", { directory: setup.source, digest: original.sourceDigest }, { sessionId: "agent-session", contextId: "loaded" }) as {
    receipt: Awaited<ReturnType<typeof owner.loads.load>>; revoked: boolean
  }
  expect(answer.revoked).toBe(true)
  expect(answer.receipt.requestId).toBe("self-replace")
  expect(await owner.hosting.invokeAction("loaded", "version", {})).toBe("replacement")
  expect(owner.writer.current().contexts[0]?.draw).toBeNull()
  const input: StationLoadInput = { ...setup.input, requestId: "self-replace", change, operation: {
    kind: "replace", expectedContextId: original.contextId, expectedSourceDigest: original.sourceDigest,
  } }
  await expect(owner.loads.load({ kind: "context", contextId: "another" }, input, live)).rejects.toThrow("another context")
  expect(await owner.loads.load(user, input)).toEqual(answer.receipt)
  expect(answer.receipt.change).toMatchObject({ requestId: "self-replace", contextId: "loaded", author: { kind: "session", id: "agent-session", machine: "local" },
    subject: "Rewrite the controller", from: original.sourceDigest, to: answer.receipt.sourceDigest, files: { changed: ["tend.context.ts"] } })
}, 30_000)

test("a replacement leaves a git-styled record: contexts.history answers it newest first with the author, digests, file delta and message, and a Reload from disk records the user", async () => {
  const { setup, owner, original, input } = await replacementWorld()
  const { change: _, ...withoutChange } = input
  await expect(owner.loads.load(user, withoutChange)).rejects.toThrow(/change message/)
  expect(await answerContextHistory(owner.changes, { contextId: "loaded" })).toEqual({ contextId: "loaded", changes: [] })
  const replaced = await owner.loads.load(user, input)
  const entry = { at: expect.any(String), requestId: "replacement", contextId: "loaded", from: original.sourceDigest, to: replaced.sourceDigest,
    files: { added: [], changed: ["tend.context.ts"], removed: [], omitted: 0 }, author: { kind: "user" as const }, subject: change.subject, body: change.body }
  expect(replaced.change).toEqual(entry)
  expect(await answerContextHistory(owner.changes, { contextId: "loaded" })).toEqual({ contextId: "loaded", changes: [entry] })
  expect((await owner.loads.source({ contextId: "loaded" })).latestChange).toEqual(entry)
  expect(await owner.loads.load(user, input)).toEqual(replaced)
  await writeFile(join(setup.contextsRoot, "destination", "notes.md"), "reloaded by hand\n")
  await writeFile(join(setup.contextsRoot, "destination", "tend.context.ts"), controller("loaded", "reloaded"))
  await owner.hosting.tick()
  await owner.hosting.reload("loaded")
  expect(await owner.hosting.invokeAction("loaded", "version", {})).toBe("reloaded")
  const history = await answerContextHistory(owner.changes, { contextId: "loaded" })
  expect(history.changes.map(({ requestId, ...rest }) => ({ ...rest, requestId: requestId.replace(/^reload-.*/, "reload") }))).toEqual([
    { ...entry, requestId: "reload", from: replaced.sourceDigest, to: expect.stringMatching(/^[0-9a-f]{64}$/), author: { kind: "user" }, subject: "Reloaded from disk", body: "",
      files: { added: ["notes.md"], changed: ["tend.context.ts"], removed: [], omitted: 0 } },
    entry,
  ])
  expect(history.changes[0]!.to).not.toBe(replaced.sourceDigest)
  expect((await answerContextHistory(owner.changes, { contextId: "loaded", limit: 1 })).changes).toHaveLength(1)
  await owner.runtime.dispose()
  const next = await setup.open()
  expect((await answerContextHistory(next.changes, { contextId: "loaded" })).changes).toHaveLength(2)
}, 30_000)

test("a replacement admitted before change messages existed still opens the load service: its journal decodes without a change and the request replays", async () => {
  const { setup, owner, input } = await replacementWorld()
  const replaced = await owner.loads.load(user, input)
  await owner.runtime.dispose()
  const journal = join(setup.stateDirectory, "context-loads", createHash("sha256").update(JSON.stringify(input.requestId)).digest("hex"), "journal")
  const names = await readdir(journal)
  const admissionName = names.find(name => name.startsWith("admission-"))!, progressName = names.find(name => name.startsWith("progress-"))!
  const admitted = JSON.parse(await readFile(join(journal, admissionName), "utf8"))
  expect(admitted.input.change).toBeDefined()
  const { change: _, ...before } = admitted.input
  const inputDigest = createHash("sha256").update(JSON.stringify(before)).digest("hex")
  await writeFile(join(journal, admissionName), JSON.stringify({ ...admitted, input: before, inputDigest }))
  const progress = JSON.parse(await readFile(join(journal, progressName), "utf8"))
  await writeFile(join(journal, progressName), JSON.stringify({ ...progress, inputDigest }))
  await rm(join(setup.stateDirectory, "context-changes"), { recursive: true })
  const next = await setup.open()
  expect(await next.hosting.invokeAction("loaded", "version", {})).toBe("replacement")
  const { change: __, ...receipt } = replaced
  expect(await next.loads.load(user, input)).toEqual(receipt)
  expect(await answerContextHistory(next.changes, { contextId: "loaded" })).toEqual({ contextId: "loaded", changes: [] })
}, 30_000)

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

test("contexts.load requires replacement expectations and refuses remote source before source access", async () => {
  const setup = await world(), owner = await setup.open()
  const missing = { ...setup.input.source, directory: join(setup.root, "missing") }
  for (const operation of [
    { kind: "replace" },
    { kind: "replace", expectedContextId: "loaded" },
    { kind: "replace", expectedSourceDigest: "a".repeat(64) },
  ]) await expect(owner.loads.load(user, { ...setup.input, source: missing, change, operation } as StationLoadInput)).rejects.toThrow("requires expectedContextId and expectedSourceDigest")
  await expect(owner.loads.load(user, { ...setup.input, source: missing, change, operation: { kind: "replace", expectedContextId: "_invalid", expectedSourceDigest: "a".repeat(64) } })).rejects.toThrow("expectedContextId")
  await expect(owner.loads.load(user, { ...setup.input, source: { ...missing, machine: "remote@example" } })).rejects.toThrow("Remote")
  expect(owner.writer.current().contexts).toEqual([])
  expect(await readdir(join(setup.stateDirectory, "context-loads"))).toEqual([])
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
  await writeFile(join(author, "tend.context.ts"), controller("author").replace('async run(){return "loaded"}', `async run(tend){return tend.stations.load(${JSON.stringify(setup.input)})}`))
  const owner = await setup.open()
  const receipt = await owner.hosting.invokeAction("author", "version", {}, { sessionId: "agent-session", contextId: "author" })
  const socketPath = join(setup.root, "rpc.sock")
  const sessions = createSessionHost({ scope: owner.runtime.scope("services"), writer: owner.writer, socketPath })
  const procedures = buildProcedures({ sessions, loadContext: input => owner.loads.load(user, input),
    drawContext: (id, draw) => owner.hosting.drawContext(id, draw), actionTools: audience => owner.hosting.actionTools(audience),
    releaseMachinePin: async () => {}, reloadContext: async () => ({ fingerprint: "unused", revision: 0 }) })
  const server = await startDaemonServer({ scope: owner.runtime.scope("services"), writer: owner.writer, socketPath, procedures,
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
  expect(JSON.stringify(tools)).not.toContain('"stations.load"')
}, 30_000)


test("contexts.load reports a failed view separately from a working activation", async () => {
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
    await writeFile(join(setup.source, "tend.context.ts"), controller("loaded", "replacement"))
    input = { ...setup.input, requestId: "replacement", change, operation: {
      kind: "replace", expectedContextId: original.contextId, expectedSourceDigest: original.sourceDigest,
    } }
  }
  const socketPath = join(setup.root, "retry.sock")
  const sessions = createSessionHost({ scope: owner.runtime.scope("services"), writer: owner.writer, socketPath })
  const procedures = buildProcedures({ sessions, loadContext: input => owner.loads.load(user, input),
    drawContext: async () => {}, actionTools: () => [], releaseMachinePin: async () => {},
    reloadContext: async () => ({ fingerprint: "unused", revision: 0 }) })
  const token = "a".repeat(32)
  const server = await startDaemonServer({ scope: owner.runtime.scope("services"), writer: owner.writer, socketPath, procedures,
    resolveAgent: supplied => supplied === token ? { sessionId: "agent-session", contextId: "loaded" } : undefined })
  owner.runtime.own(() => server.stop())
  const call = (authorization?: string) => fetch("http://tend.local/v1/rpc/contexts.load", { unix: socketPath, method: "POST",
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
  expect((await recovered.json()).contextId).toBe("loaded")
  expect(await owner.hosting.invokeAction("loaded", "version", {})).toBe(operation === "create" ? "loaded" : "replacement")
}, 30_000)


test("a tree that reaches outside itself is refused, not left pending: the view's alias import names the file and the reason, and the journal keeps no admission to retry", async () => {
  const setup = await world()
  await writeFile(join(setup.source, "tend.view.tsx"), 'import { Body } from "@ui/conversation-pi"\nexport default function View(){return <Body/>}')
  const owner = await setup.open()
  const refused = await owner.loads.load(user, setup.input).catch((error: unknown) => error)
  expect(refused).toBeInstanceOf(ContextLoadRefusedError)
  expect((refused as ContextLoadRefusedError).code).toBe("invalid-source")
  expect((refused as Error).message).toContain('The source does not build: The captured source cannot resolve "@ui/conversation-pi": only captured relative files and framework modules are available.')
  expect(await readdir(setup.contextsRoot)).toEqual([])
  expect(owner.writer.current().contexts).toEqual([])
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


const captureDirectory = async (path: string) => {
  const filesystem = openContextSourceFilesystem(), directory = filesystem.openRoot(path)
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
  await writeFile(join(setup.source, "tend.context.ts"), controller("loaded", "corrected"))
  captures = 0
  const input = { ...setup.input, requestId: "preflight", change, operation: {
    kind: "replace", expectedContextId: original.contextId, expectedSourceDigest: original.sourceDigest,
  } } satisfies StationLoadInput
  const bad = { ...input, source: { machine: "local" as const, directory: join(setup.root, "never-read") }, operation: { ...input.operation,
    ...(mismatch === "identity" ? { expectedContextId: "wrong" } : { expectedSourceDigest: "f".repeat(64) }),
  } }
  const inventory = await readdir(join(setup.stateDirectory, "context-loads"))
  const refused = await owner.loads.load(user, bad).then(() => undefined, error => error)
  expect(refused).toBeInstanceOf(Error)
  expect(refused).not.toBeInstanceOf(ContextLoadPendingError)
  expect(captures).toBe(0)
  expect(await readdir(join(setup.stateDirectory, "context-loads"))).toEqual(inventory)
  const filesystem = openContextSourceFilesystem(), parent = filesystem.openRoot(setup.contextsRoot)
  try {
    const publicationOwner = owner.hosting.createSourcePublicationOwner()
    const handle = await owner.hosting.reserveSourcePublication(publicationOwner, {
      directoryName: input.destinationName, contextId: "loaded", expectedContextId: "loaded", requestKey: "a".repeat(64), parentIdentity: filesystem.identity(parent),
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
  const host = (hosting: ContextHost): ContextHost => ({ ...hosting, preflightReplacement: async input => {
    preflights++
    const answer = await hosting.preflightReplacement(input)
    if (race && answer.status === "ready") {
      race = false
      const competitor = join(setup.contextsRoot, "competitor")
      await mkdir(competitor)
      await writeFile(join(competitor, "tend.context.ts"), controller())
    }
    return answer
  } })
  let owner = await setup.open(options, host)
  const original = await owner.loads.load(user, setup.input)
  captures = 0
  await writeFile(join(setup.source, "tend.context.ts"), controller("loaded", "corrected"))
  const input = { ...setup.input, requestId: "raced", change, operation: {
    kind: "replace", expectedContextId: original.contextId, expectedSourceDigest: original.sourceDigest,
  } } satisfies StationLoadInput
  const refused = await owner.loads.load(user, input).then(() => undefined, error => error)
  expect(refused).toBeInstanceOf(Error)
  expect(refused).not.toBeInstanceOf(ContextLoadPendingError)
  expect(refused.message).toContain("ownership")
  expect(captures).toBe(1)
  expect(preflights).toBe(1)
  expect(await readdir(join(setup.stateDirectory, "context-loads"))).toHaveLength(2)
  await rm(join(setup.contextsRoot, "competitor"), { recursive: true })
  if (recovery === "restart") { await owner.runtime.dispose(); owner = await setup.open(options, host) }
  await expect(owner.loads.load(user, input)).rejects.toThrow(refused.message)
  await expect(owner.loads.load(user, { ...input, operation: { ...input.operation, expectedContextId: "changed" } })).rejects.toThrow("different input")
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
    kind: "replace", expectedContextId: original.contextId, expectedSourceDigest: original.sourceDigest,
  } } satisfies StationLoadInput
  const inventory = await readdir(join(setup.stateDirectory, "context-loads"))
  await expect(owner.loads.load(context, input, { assertLive() { if (retired) throw new Error("retired during preflight") } })).rejects.toThrow("retired during preflight")
  expect(captures).toBe(0)
  expect(await readdir(join(setup.stateDirectory, "context-loads"))).toEqual(inventory)
}, 30_000)
