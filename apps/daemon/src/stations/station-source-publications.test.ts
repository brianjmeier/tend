import { afterEach, expect, test } from "bun:test"
import { mkdir, mkdtemp, readdir, readFile, writeFile, rm } from "node:fs/promises"
import { realpathSync, constants, openSync, closeSync } from "node:fs"
import { execFileSync } from "node:child_process"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { writeOwnerFile } from "../state/owner-file"
import { createPublicationRequest, publicationLimits, type PublicationRequest, type PublicationSettlement } from "../machines/remote-source-publication-protocol"
import { createDaemonRuntime } from "../runtime/daemon-runtime"
import { createStationSourceManifest } from "./station-source-snapshot"
import { digestEncodedStationTransferFiles } from "./station-transfer"
import { openStationSourcePublications, SourcePublicationPendingError } from "./station-source-publications"

const roots: string[] = [], runtimes: ReturnType<typeof createDaemonRuntime>[] = []
afterEach(async () => { for (const runtime of runtimes.splice(0)) await runtime.dispose(); for (const root of roots.splice(0)) await rm(root, { recursive: true }) })
const origin = {}, owner = {}
const world = async () => {
  const root = await mkdtemp(join(realpathSync(tmpdir()), "tend-source-publications-")); roots.push(root)
  const directory = join(root, "requests"); await mkdir(directory, { mode: 0o700 })
  const bytes = [{ path: "tend.station.ts", bytes: Buffer.from("export default {}") }]
  const files = bytes.map(file => ({ path: file.path, contents: file.bytes.toString("base64") }))
  const capture = { manifest: createStationSourceManifest(bytes), files, sourceDigest: digestEncodedStationTransferFiles(files) }
  const grant = { ownerId: "owner", grantId: "grant", peerMachineId: "brian@devbox", stationId: "author", generation: "generation-1", sourceRoot: "/authoring", destinationScope: { kind: "stations-root-children" }, operations: ["create"] }
  let retired = false
  const input = { requestId: "request", source: { machine: "brian@devbox", directory: "/authoring/new", expectedManifest: capture.manifest }, destinationName: "new-station", operation: { kind: "create" } }
  const open = async (extra: Partial<Parameters<typeof openStationSourcePublications>[0]> = {}) => {
    const runtime = createDaemonRuntime(); runtimes.push(runtime)
    const store = await openStationSourcePublications({ runtime, directory,
      authorizeOrigin: async (credential: unknown) => { if (credential !== origin) throw new Error("origin refused"); return { grant, lease: { assertLive() { if (retired) throw new Error("retired") } } } },
      authorizeOwner: async (credential: unknown) => { if (credential !== owner) throw new Error("owner refused"); return { ownerId: "owner", peerMachineId: "brian@devbox" } }, ...extra,
    })
    return { runtime, store }
  }
  return { directory, input, capture, grant, open, retire: () => { retired = true } }
}

test("offline publication custody survives restart without recapturing source", async () => {
  const setup = await world(), first = await setup.open()
  const admitted = await first.store.admit(origin, setup.input, setup.capture)
  await first.runtime.dispose()
  const next = await setup.open()
  expect((await next.store.list(owner)).map(item => item.key)).toEqual([admitted.key])
})

test("custody keeps the pre-rename spelling a remote before the station rename wrote, and reopens it", async () => {
  const setup = await world(), first = await setup.open()
  const admitted = await first.store.admit(origin, setup.input, setup.capture)
  await first.runtime.dispose()
  const stored = await readFile(join(setup.directory, `request-${admitted.key}.json`), "utf8")
  expect(stored).toContain('"contextId":"author"')
  expect(stored).toContain('"kind":"contexts-root-children"')
  expect(stored).not.toContain("stationId")
  const next = await setup.open()
  expect((await next.store.read(owner, admitted.key)).request.grant.stationId).toBe("author")
})

test("authority proof gates custody admission and pins pending and settled replay", async () => {
  const setup = await world(), { store } = await setup.open()
  const pending = await store.admit(origin, setup.input, setup.capture)
  const settled = await store.admit(origin, { ...setup.input, requestId: "settled" }, setup.capture)
  await store.settle(owner, settled.key, rejection(settled))
  const entered = Promise.withResolvers<void>(), release = Promise.withResolvers<void>()
  const gated = store.withPublicationAuthorityGate(owner, async (authenticated, grants) => {
    expect(authenticated).toEqual({ ownerId: "owner", peerMachineId: "brian@devbox" })
    expect(grants.map(grant => grant.grantId)).toEqual([setup.grant.grantId]); entered.resolve(); await release.promise
  })
  await entered.promise
  await expect(store.admit(origin, { ...setup.input, requestId: "late" }, setup.capture)).rejects.toThrow("busy")
  release.resolve(); await gated
  expect((await store.read(owner, pending.key)).capture).toEqual(setup.capture)
  expect((await store.read(owner, settled.key)).settlement).toEqual(rejection(settled))
})

test("authority proof receives every durable grant before authenticated peer filtering", async () => {
  const setup = await world(), foreignOrigin = {}, foreignGrant = { ...setup.grant, ownerId: "foreign-owner", grantId: "foreign-grant",
    stationId: "foreign-author" }
  const { store } = await setup.open({ authorizeOrigin: async credential => {
    if (credential === origin) return { grant: setup.grant, lease: { assertLive() {} } }
    if (credential === foreignOrigin) return { grant: foreignGrant, lease: { assertLive() {} } }
    throw new Error("origin refused")
  } })
  await store.admit(origin, setup.input, setup.capture)
  await store.admit(foreignOrigin, { ...setup.input, requestId: "foreign", source: { ...setup.input.source, directory: "/authoring/foreign" } }, setup.capture)
  await store.withPublicationAuthorityGate(owner, async (_authenticated, grants) => {
    expect(grants.map(grant => grant.grantId).sort()).toEqual(["foreign-grant", "grant"])
  })
})

test("claimed public identities cannot substitute for trusted origin or owner authorization", async () => {
  const setup = await world(), { store } = await setup.open()
  await expect(store.admit({ stationId: "author" }, setup.input, setup.capture)).rejects.toThrow("origin refused")
  await expect(store.list({ ownerId: "owner" })).rejects.toThrow("owner refused")
  expect(await readdir(setup.directory)).toEqual([])
})


const rejection = (request: PublicationRequest): PublicationSettlement => ({ version: 1, key: request.key, inputDigest: request.inputDigest,
  outcome: { status: "rejected", code: "conflict", message: "The canonical destination belongs to another station." } })
const interrupt = (target: "admission" | "settlement" | "release", timing: "before" | "after"): typeof writeOwnerFile => {
  let armed = true
  return async (path, text, mode) => {
    const record = JSON.parse(text)
    const matches = target === "settlement" ? path.includes("result-") : target === "release" ? record.request && !record.capture : record.capture
    if (armed && matches) { armed = false; if (timing === "after") await writeOwnerFile(path, text, mode); throw new Error("write interrupted") }
    await writeOwnerFile(path, text, mode)
  }
}

test("admitted source and input remain immutable and owner settlement outlives the activation lease", async () => {
  const setup = await world(), { store } = await setup.open()
  const request = await store.admit(origin, setup.input, setup.capture)
  expect(await store.admit(origin, setup.input)).toEqual(request)
  await expect(store.admit(origin, { ...setup.input, source: { ...setup.input.source, directory: "/authoring/later" } }, setup.capture)).rejects.toThrow("different input")
  setup.capture.files[0]!.contents = Buffer.from("changed source").toString("base64")
  expect((await store.read(owner, request.key)).capture?.files[0]?.contents).not.toBe(setup.capture.files[0]!.contents)
  setup.retire()
  await expect(store.admit(origin, { ...setup.input, requestId: "late" }, setup.capture)).rejects.toThrow("retired")
  expect(await store.settle(owner, request.key, rejection(request))).toEqual(rejection(request))
  expect((await store.read(owner, request.key)).capture).toBeUndefined()
})

test.each(["before", "after"] as const)("admission interrupted %s durability reconciles without duplicating a request", async timing => {
  const setup = await world(), first = await setup.open({ write: interrupt("admission", timing) })
  const failure = await first.store.admit(origin, setup.input, setup.capture).catch(error => error)
  expect(failure).toBeInstanceOf(SourcePublicationPendingError)
  expect(failure.message).toContain("write interrupted")
  await expect(first.store.list(owner)).rejects.toThrow("reconciliation")
  await first.runtime.dispose()
  const next = await setup.open()
  const request = await next.store.admit(origin, setup.input, setup.capture)
  expect((await next.store.list(owner)).map(item => item.key)).toEqual([request.key])
  expect((await next.store.read(owner, request.key)).capture).toEqual(setup.capture)
})

test.each([
  ["settlement", "before"], ["settlement", "after"], ["release", "before"], ["release", "after"],
] as const)("%s interrupted %s durability retains a recoverable terminal answer", async (boundary, timing) => {
  const setup = await world(), first = await setup.open({ write: interrupt(boundary, timing) })
  const request = await first.store.admit(origin, setup.input, setup.capture), result = rejection(request)
  await expect(first.store.settle(owner, request.key, result)).rejects.toThrow("write interrupted")
  const persisted = JSON.parse(await readFile(join(setup.directory, `request-${request.key}.json`), "utf8"))
  if (boundary === "settlement" || timing === "before") expect(persisted.capture).toEqual(setup.capture)
  await expect(first.store.list(owner)).rejects.toThrow("reconciliation")
  await first.runtime.dispose()
  const next = await setup.open()
  expect(await next.store.settle(owner, request.key, result)).toEqual(result)
  expect(await next.store.settle(owner, request.key, result)).toEqual(result)
  expect((await next.store.read(owner, request.key)).capture).toBeUndefined()
  await expect(next.store.settle(owner, request.key, { ...result, outcome: { ...result.outcome, message: "different answer" } })).rejects.toThrow("different settlement")
})

test("lost acknowledgement replays historical activation and frees only payload capacity", async () => {
  const setup = await world(), first = await setup.open({ limits: { records: 2, decodedBytes: setup.capture.manifest.files[0]!.byteLength } })
  const request = await first.store.admit(origin, setup.input, setup.capture)
  await expect(first.store.admit(origin, { ...setup.input, requestId: "second" }, setup.capture)).rejects.toThrow("capacity")
  const result: PublicationSettlement = { version: 1, key: request.key, inputDigest: request.inputDigest, outcome: { status: "completed", receipt: {
    requestId: request.input.requestId, stationId: "successor", sourceDigest: request.sourceDigest, destinationName: request.input.destinationName,
    activation: { machine: "brian@devbox", fingerprint: "remote-version", revision: 12 }, viewStatus: "failed",
  } } }
  await first.store.settle(owner, request.key, result)
  await first.store.admit(origin, { ...setup.input, requestId: "second" }, setup.capture)
  await first.runtime.dispose()
  const next = await setup.open({ limits: { records: 2, decodedBytes: setup.capture.manifest.files[0]!.byteLength } })
  expect(await next.store.settle(owner, request.key, result)).toEqual(result)
  expect((await next.store.read(owner, request.key)).settlement).toEqual(result)
  await expect(next.store.admit(origin, { ...setup.input, requestId: "third" }, setup.capture)).rejects.toThrow("capacity")
  expect(await next.store.list(owner)).toHaveLength(2)
})

test("foreign verified owner or peer cannot read or settle retained requests", async () => {
  const setup = await world(), { store } = await setup.open({ authorizeOwner: async credential => credential === owner
    ? { ownerId: "owner", peerMachineId: "brian@devbox" }
    : credential === "foreign-owner" ? { ownerId: "another", peerMachineId: "brian@devbox" } : { ownerId: "owner", peerMachineId: "another@peer" } })
  const request = await store.admit(origin, setup.input, setup.capture)
  for (const credential of ["foreign-owner", "foreign-peer"]) {
    expect(await store.list(credential)).toEqual([])
    await expect(store.read(credential, request.key)).rejects.toThrow("another owner or peer")
    await expect(store.settle(credential, request.key, rejection(request))).rejects.toThrow("another owner or peer")
  }
  expect((await store.read(owner, request.key)).capture).toEqual(setup.capture)
})

test("shutdown joins an admitted write and refuses concurrent custody operations", async () => {
  const setup = await world(), entered = Promise.withResolvers<void>(), proceed = Promise.withResolvers<void>()
  const first = await setup.open({ write: async (path, text, mode) => { entered.resolve(); await proceed.promise; await writeOwnerFile(path, text, mode) } })
  const pending = first.store.admit(origin, setup.input, setup.capture)
  await entered.promise
  await expect(first.store.admit(origin, { ...setup.input, requestId: "other" }, setup.capture)).rejects.toThrow("busy")
  setup.retire()
  let closed = false
  const closing = first.runtime.dispose().then(() => { closed = true })
  await Promise.resolve()
  expect(closed).toBe(false)
  await expect(first.store.list(owner)).rejects.toThrow("closed")
  proceed.resolve()
  const request = await pending
  await closing
  const next = await setup.open()
  expect((await next.store.read(owner, request.key)).capture).toEqual(setup.capture)
})

test("a second live owner and malformed private records refuse without replacing custody", async () => {
  const setup = await world(), first = await setup.open()
  const request = await first.store.admit(origin, setup.input, setup.capture)
  await expect(setup.open()).rejects.toThrow("live owner")
  expect((await first.store.read(owner, request.key)).capture).toEqual(setup.capture)
  await first.runtime.dispose()
  await writeFile(join(setup.directory, "unknown"), "retain")
  await expect(setup.open()).rejects.toThrow("unknown")
  expect(await readFile(join(setup.directory, "unknown"), "utf8")).toBe("retain")
})


test("admission reserves encoded space for a terminal answer at the exact capacity boundary", async () => {
  const setup = await world()
  const request = createPublicationRequest(setup.grant, setup.input, setup.capture)
  const encodedBytes = Buffer.byteLength(JSON.stringify({ request, capture: setup.capture })) + publicationLimits.settlementBytes
  const { store } = await setup.open({ limits: { encodedBytes } })
  await store.admit(origin, setup.input, setup.capture)
  await expect(store.admit(origin, { ...setup.input, requestId: "other" }, setup.capture)).rejects.toThrow("capacity")
  expect(await store.settle(owner, request.key, rejection(request))).toEqual(rejection(request))
})

test("changed durable input fences reads and new admissions until explicit reconciliation", async () => {
  const setup = await world(), { store } = await setup.open()
  const request = await store.admit(origin, setup.input, setup.capture)
  const path = join(setup.directory, `request-${request.key}.json`), original = await readFile(path, "utf8")
  const record = JSON.parse(original); record.request.input.source.directory = "/authoring/changed"
  await writeFile(path, JSON.stringify(record))
  await expect(store.read(owner, request.key)).rejects.toThrow("invalid")
  await expect(store.admit(origin, { ...setup.input, requestId: "other" }, setup.capture)).rejects.toThrow("reconciliation")
  await writeFile(path, original)
  await store.reconcile()
  expect((await store.read(owner, request.key)).capture).toEqual(setup.capture)
})

test("a compact request without a durable settlement refuses restart", async () => {
  const setup = await world(), first = await setup.open()
  const request = await first.store.admit(origin, setup.input, setup.capture)
  await first.runtime.dispose()
  await writeFile(join(setup.directory, `request-${request.key}.json`), JSON.stringify({ request }), { mode: 0o600 })
  await expect(setup.open()).rejects.toThrow("lost its captured source")
})


test("caller-owned replies cannot mutate retained request or settlement facts", async () => {
  const setup = await world(), { store } = await setup.open()
  const request = await store.admit(origin, setup.input, setup.capture), original = structuredClone(request)
  expect(() => { Object.assign(request.input, { destinationName: "changed" }) }).toThrow()
  expect(await store.admit(origin, setup.input)).toEqual(original)
  const result = rejection(original)
  const returned = await store.settle(owner, original.key, result)
  expect(() => { Object.assign(returned, { inputDigest: "0".repeat(64) }) }).toThrow()
  const read = await store.read(owner, original.key)
  expect(read.settlement).toEqual(result)
  expect(() => { Object.assign(read.request.grant, { ownerId: "foreign" }) }).toThrow()
  expect((await store.read(owner, original.key)).request).toEqual(original)
})

test("restart charges settled records their actual size without pending settlement reserves", async () => {
  const setup = await world(), first = await setup.open({ limits: { encodedBytes: 20_000 } })
  for (const requestId of ["first", "second"]) {
    const request = await first.store.admit(origin, { ...setup.input, requestId }, setup.capture)
    await first.store.settle(owner, request.key, rejection(request))
  }
  await first.runtime.dispose()
  const next = await setup.open({ limits: { encodedBytes: 20_000 } })
  expect(await next.store.list(owner)).toHaveLength(2)
})

test("a correctly named FIFO refuses startup without waiting for a writer", async () => {
  const setup = await world()
  const request = createPublicationRequest(setup.grant, setup.input, setup.capture)
  const path = join(setup.directory, `request-${request.key}.json`)
  execFileSync("mkfifo", ["-m", "600", path])
  let waitedForWriter = false
  const release = setTimeout(() => {
    waitedForWriter = true
    const descriptor = openSync(path, constants.O_RDWR | constants.O_NONBLOCK)
    closeSync(descriptor)
  }, 500)
  try { await expect(setup.open()).rejects.toThrow("invalid or changed") }
  finally { clearTimeout(release) }
  expect(waitedForWriter).toBe(false)
})
