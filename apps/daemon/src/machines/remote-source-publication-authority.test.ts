import { afterEach, expect, test } from "bun:test"
import { mkdir, mkdtemp, readFile, readdir, realpath, rm, stat, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { createHash } from "node:crypto"
import { createDaemonRuntime } from "../runtime/daemon-runtime"
import { openSourcePublicationAuthority } from "./remote-source-publication-authority"
import { writeOwnerFile } from "../state/owner-file"
import { decodePublicationAuthorityProof, publicationHash, publicationProvisionDescriptor } from "./remote-source-publication-protocol"

const roots: string[] = [], runtimes: ReturnType<typeof createDaemonRuntime>[] = []
afterEach(async () => { for (const runtime of runtimes.splice(0)) await runtime.dispose(); for (const root of roots.splice(0)) await rm(root, { recursive: true }) })
const setup = async (limit = 4) => {
  const root = await mkdtemp(join(await realpath(tmpdir()), "tend-authority-retirement-")); roots.push(root)
  const local = join(root, "local"), remote = join(root, "remote"); await mkdir(local, { mode: 0o700 }); await mkdir(remote, { mode: 0o700 })
  const open = async (directory: string, machineId: string) => { const runtime = createDaemonRuntime(); runtimes.push(runtime); return openSourcePublicationAuthority({ runtime, stateDirectory: directory, machineId, limits: { grants: limit } }) }
  return { root, local, remote, mac: await open(local, "local"), peer: await open(remote, "dev"), open }
}
const generation = (n: number) => n.toString(16).padStart(64, "0")
const retire = async (mac: Awaited<ReturnType<typeof openSourcePublicationAuthority>>, peer: Awaited<ReturnType<typeof openSourcePublicationAuthority>>, machineId: string, protectedIds: readonly string[] = []) => {
  const request = await mac.prepare(machineId, protectedIds), owner = mac.owner(), proof = await peer.prove(request, protectedIds, { ownerId: owner.ownerId, peerMachineId: machineId })
  await mac.commit(proof)
}

test("a reclaimed generation gets a fresh ordinal and its delayed provision cannot reopen authority", async () => {
  const world = await setup(2), first = await world.mac.issue("dev", "author", generation(1))
  await world.peer.accept(first, { machineId: "dev", stationId: "author", fingerprint: generation(1) })
  await retire(world.mac, world.peer, "dev")
  expect(world.mac.inspect()).toMatchObject({ issued: 0, nextOrdinal: 2 })
  expect(world.peer.inspect()).toMatchObject({ received: 0 })
  await expect(world.peer.accept(first, { machineId: "dev", stationId: "author", fingerprint: generation(1) })).rejects.toThrow("refused")
  const second = await world.mac.issue("dev", "author", generation(1))
  expect(second.grant.grantId).not.toBe(first.grant.grantId)
  expect(second.issuanceOrdinal).toBe(2)
  await world.peer.accept(second, { machineId: "dev", stationId: "author", fingerprint: generation(1) })
})

test("bounded authority crosses four times its grant limit in generations while retaining an exact live provision", async () => {
  const limit = 3, generations = 4 * limit
  const world = await setup(limit)
  let live = await world.mac.issue("dev", "author", generation(0)); await world.peer.accept(live, { machineId: "dev", stationId: "author", fingerprint: generation(0) })
  for (let index = 1; index <= generations; index++) {
    const next = await world.mac.issue("dev", "author", generation(index)); await world.peer.accept(next, { machineId: "dev", stationId: "author", fingerprint: generation(index) })
    await retire(world.mac, world.peer, "dev", [next.grant.grantId]); live = next
    expect(world.mac.inspect().issued).toBe(1); expect(world.peer.inspect().received).toBe(1)
    expect(world.mac.inspect().bytes).toBeLessThan(1024 * 1024)
  }
  expect(world.peer.received("author", generation(generations))).toEqual(live)
}, 30_000)

test("a lost proof reply replays exactly and local capacity is released only after durable commit", async () => {
  const world = await setup(2), one = await world.mac.issue("dev", "a", generation(1)), two = await world.mac.issue("dev", "b", generation(2))
  await world.peer.accept(one, { machineId: "dev", stationId: "a", fingerprint: generation(1) }); await world.peer.accept(two, { machineId: "dev", stationId: "b", fingerprint: generation(2) })
  const request = await world.mac.prepare("dev", [two.grant.grantId]), authenticated = { ownerId: world.mac.owner().ownerId, peerMachineId: "dev" }, proof = await world.peer.prove(request, [two.grant.grantId], authenticated)
  expect(await world.peer.prove(request, [two.grant.grantId], authenticated)).toEqual(proof)
  await expect(world.peer.prove({ ...request, protectedGrantIds: [one.grant.grantId] }, [one.grant.grantId], authenticated)).rejects.toThrow("refused")
  await expect(world.mac.issue("dev", "c", generation(3))).rejects.toThrow("recovery waits")
  await world.mac.commit(proof)
  expect((await world.mac.issue("dev", "c", generation(3))).issuanceOrdinal).toBe(3)
})

test("an accepted reference above the prepared cutoff stays outside the old transaction", async () => {
  const world = await setup(3), first = await world.mac.issue("dev", "author", generation(1))
  await world.peer.accept(first, { machineId: "dev", stationId: "author", fingerprint: generation(1) })
  const request = await world.mac.prepare("dev", [])
  const next = await world.mac.issue("dev", "author", generation(2))
  await world.peer.accept(next, { machineId: "dev", stationId: "author", fingerprint: generation(2) })
  const authenticated = { ownerId: world.mac.owner().ownerId, peerMachineId: "dev" }
  const proof = await world.peer.prove(request, [next.grant.grantId], authenticated)
  await world.mac.commit(proof)
  expect(world.peer.received("author", generation(2))).toEqual(next)
  expect(world.mac.inspect().issued).toBe(1)
  const following = await world.mac.prepare("dev", [next.grant.grantId])
  expect(following.issued.map(item => item.grantId)).toEqual([next.grant.grantId])
})

test("a prepared transaction refuses an unrelated initial peer without replacing durable intent", async () => {
  const world = await setup(3), provision = await world.mac.issue("dev", "author", generation(1))
  const prepared = await world.mac.prepare("dev", [provision.grant.grantId])
  const pendingBefore = await readFile(join(world.local, "source-publication-authority.pending.json"), "utf8")
  await expect(world.mac.issue("other", "other", generation(2))).rejects.toThrow("busy")
  expect(await readFile(join(world.local, "source-publication-authority.pending.json"), "utf8")).toBe(pendingBefore)
  expect(world.mac.pending()).toMatchObject({ machineId: "dev", inventoryDigest: prepared.inventoryDigest })
})

test("prepared and pending transaction snapshots are immutable and restart restores exact proof input", async () => {
  const world = await setup(), provision = await world.mac.issue("dev", "author", generation(1))
  const prepared = await world.mac.prepare("dev", [provision.grant.grantId]), pending = world.mac.pending()!
  expect(Reflect.set(pending, "issuanceCutoff", 999)).toBe(false)
  expect(Reflect.set(pending.protectedGrantIds, "0", "changed")).toBe(false)
  await world.mac.close()
  const reopened = await world.open(world.local, "local")
  const restored = reopened.pending()!
  const { machineId: _machineId, ...request } = restored
  expect(request).toEqual(prepared)
})

test("permanent peer metadata restart preserves canonical retained-id order for exact proof replay", async () => {
  const world = await setup(), first = await world.mac.issue("dev", "zeta", generation(1)), second = await world.mac.issue("dev", "alpha", generation(2))
  await world.peer.accept(first, { machineId: "dev", stationId: "zeta", fingerprint: generation(1) })
  await world.peer.accept(second, { machineId: "dev", stationId: "alpha", fingerprint: generation(2) })
  const request = await world.mac.prepare("dev", [first.grant.grantId, second.grant.grantId])
  const authenticated = { ownerId: world.mac.owner().ownerId, peerMachineId: "dev" }
  const proof = await world.peer.prove(request, [second.grant.grantId, first.grant.grantId], authenticated)
  await world.peer.close()
  const reopened = await world.open(world.remote, "dev")
  expect(await reopened.prove(request, [first.grant.grantId, second.grant.grantId], authenticated)).toEqual(proof)
})

test("the reconciliation payload is credential-free and bounded at a full 256-grant inventory", async () => {
  const world = await setup(256)
  for (let index = 0; index < 256; index++) await world.mac.issue("dev", `c${index}`, generation(index))
  const request = await world.mac.prepare("dev", [])
  const encoded = JSON.stringify(request)
  expect(Buffer.byteLength(encoded)).toBeLessThanOrEqual(128 * 1024)
  expect(encoded).not.toContain(world.mac.owner().credential)
  expect(request.issued).toHaveLength(256)
})

test("strict legacy migration writes grant v3 and hashed permanent peer metadata before reopening", async () => {
  const world = await setup(), ownerId = "1".repeat(64), credential = "2".repeat(64), binding = { ownerId, grantId: "legacy_grant", peerMachineId: "dev", stationId: "author", generation: generation(1), sourceRoot: "/", destinationScope: { kind: "stations-root-children" as const }, operations: ["create", "replace"] as const }
  await world.mac.close(); await writeFile(join(world.local, "source-publication-authority.json"), JSON.stringify({ version: 1, ownerId, credential, issued: [{ grant: binding, credential }], received: [] }), { mode: 0o600 })
  const migrated = await world.open(world.local, "local")
  expect(migrated.owner()).toEqual({ ownerId, credential }); expect(migrated.inspect()).toMatchObject({ issued: 1, nextOrdinal: 1 })
  const grant = JSON.parse(await readFile(join(world.local, "source-publication-authority.json"), "utf8"))
  expect(grant.version).toBe(3)
  expect(grant.peers).toHaveLength(1)
  const peerNames = await readdir(join(world.local, "source-publication-authority-peers"))
  expect(peerNames).toEqual([`${grant.peers[0][0]}.json`])
  await migrated.close()
  const reopened = await world.open(world.local, "local")
  expect(await reopened.issue("dev", "author", generation(1))).toEqual({ grant: binding, credential })
})

test("the abandoned compact v2 authority refuses without rewriting evidence", async () => {
  const world = await setup(); await world.mac.close()
  const path = join(world.local, "source-publication-authority.json")
  const bytes = JSON.stringify({ version: 2, ownerId: "a".repeat(64), credential: "b".repeat(64), nextOrdinal: 1, peers: [], issued: [], received: [] })
  await writeFile(path, bytes, { mode: 0o600 })
  await expect(world.open(world.local, "local")).rejects.toThrow("refused")
  expect(await readFile(path, "utf8")).toBe(bytes)
})

test("a missing manifest peer refuses restart instead of recreating a floor-zero record", async () => {
  const world = await setup(), provision = await world.mac.issue("dev", "author", generation(1))
  expect(provision.grant.peerMachineId).toBe("dev")
  await world.mac.close()
  const grant = JSON.parse(await readFile(join(world.local, "source-publication-authority.json"), "utf8"))
  const peerPath = join(world.local, "source-publication-authority-peers", `${grant.peers[0][0]}.json`)
  await rm(peerPath)
  await expect(world.open(world.local, "local")).rejects.toThrow("invalid")
})

test("v3 rejects compact generation spellings and impossible peer proof state", async () => {
  const world = await setup(), provision = await world.mac.issue("dev", "author", generation(1)); await world.mac.close()
  const authorityPath = join(world.local, "source-publication-authority.json")
  const grant = JSON.parse(await readFile(authorityPath, "utf8"))
  grant.issued[0][4] = `~${Buffer.from(provision.grant.generation, "hex").toString("base64url")}`
  await writeFile(authorityPath, JSON.stringify(grant), { mode: 0o600 })
  await expect(world.open(world.local, "local")).rejects.toThrow("refused")

  grant.issued[0][4] = provision.grant.generation
  const peerPath = join(world.local, "source-publication-authority-peers", `${grant.peers[0][0]}.json`)
  const peer = JSON.parse(await readFile(peerPath, "utf8")); peer.revision = 1
  const peerText = JSON.stringify(peer)
  grant.peers[0][1] = createHash("sha256").update(peerText).digest("hex")
  await writeFile(peerPath, peerText, { mode: 0o600 }); await writeFile(authorityPath, JSON.stringify(grant), { mode: 0o600 })
  await expect(world.open(world.local, "local")).rejects.toThrow("refused")
})

test("boot removes only an exact standing authority temp and preserves unexplained temp evidence", async () => {
  const world = await setup(); await world.mac.close()
  const authorityPath = join(world.local, "source-publication-authority.json"), bytes = await readFile(authorityPath, "utf8")
  const identicalTemp = `${authorityPath}.00000000-0000-4000-8000-000000000001.tmp`
  await writeFile(identicalTemp, bytes, { mode: 0o600 })
  const reopened = await world.open(world.local, "local"); await reopened.close()
  await expect(stat(identicalTemp)).rejects.toMatchObject({ code: "ENOENT" })

  const malformedTemp = `${authorityPath}.00000000-0000-4000-8000-000000000002.tmp`
  await writeFile(malformedTemp, "{", { mode: 0o600 })
  await expect(world.open(world.local, "local")).rejects.toThrow("refused")
  expect(await readFile(malformedTemp, "utf8")).toBe("{")
})

test("a malformed temp UUID remains unknown evidence even when its bytes equal the standing manifest", async () => {
  const world = await setup(); await world.mac.close()
  const authorityPath = join(world.local, "source-publication-authority.json")
  const malformedName = `${authorityPath}.a.tmp`, bytes = await readFile(authorityPath, "utf8")
  await writeFile(malformedName, bytes, { mode: 0o600 })
  await expect(world.open(world.local, "local")).rejects.toThrow("refused")
  expect(await readFile(malformedName, "utf8")).toBe(bytes)
})

test("an unexplained peer replacement temp is preserved and blocks admission", async () => {
  const world = await setup(); await world.mac.issue("dev", "author", generation(1)); await world.mac.close()
  const grant = JSON.parse(await readFile(join(world.local, "source-publication-authority.json"), "utf8"))
  const peerPath = join(world.local, "source-publication-authority-peers", `${grant.peers[0][0]}.json`)
  const temporary = `${peerPath}.00000000-0000-4000-8000-000000000003.tmp`
  await writeFile(temporary, "partial", { mode: 0o600 })
  await expect(world.open(world.local, "local")).rejects.toThrow("refused")
  expect(await readFile(temporary, "utf8")).toBe("partial")
})

test("malformed applying intent cannot authorize deletion of an exact after-peer temp", async () => {
  const world = await setup(); await world.mac.close()
  const runtime = createDaemonRuntime(); runtimes.push(runtime)
  let writes = 0
  const interrupted = await openSourcePublicationAuthority({ runtime, stateDirectory: world.local, machineId: "local", write: async (target, text, mode) => {
    await writeOwnerFile(target, text, mode)
    if (++writes === 1) throw new Error("intent durable")
  } })
  await expect(interrupted.issue("dev", "author", generation(1))).rejects.toThrow("intent durable"); await interrupted.close()
  const pendingPath = join(world.local, "source-publication-authority.pending.json"), pending = JSON.parse(await readFile(pendingPath, "utf8"))
  pending.unknown = true
  await writeFile(pendingPath, JSON.stringify(pending), { mode: 0o600 })
  const peerPath = join(world.local, "source-publication-authority-peers", `${pending.peerKey}.json`)
  const temporary = `${peerPath}.00000000-0000-4000-8000-000000000004.tmp`
  const peerBytes = JSON.stringify(pending.nextPeer); await writeFile(temporary, peerBytes, { mode: 0o600 })
  await expect(world.open(world.local, "local")).rejects.toThrow("refused")
  expect(await readFile(temporary, "utf8")).toBe(peerBytes)
  expect(JSON.parse(await readFile(pendingPath, "utf8"))).toHaveProperty("unknown", true)
})

test.each(["beforeGrantHash", "afterGrantHash"] as const)("a wrong %s preserves exact after-peer temp and applying evidence", async hashField => {
  const world = await setup(); await world.mac.close()
  const runtime = createDaemonRuntime(); runtimes.push(runtime)
  let writes = 0
  const interrupted = await openSourcePublicationAuthority({ runtime, stateDirectory: world.local, machineId: "local", write: async (target, text, mode) => {
    await writeOwnerFile(target, text, mode)
    if (++writes === 1) throw new Error("intent durable")
  } })
  await expect(interrupted.issue("dev", "author", generation(1))).rejects.toThrow("intent durable"); await interrupted.close()
  const pendingPath = join(world.local, "source-publication-authority.pending.json"), pending = JSON.parse(await readFile(pendingPath, "utf8"))
  pending[hashField] = "0".repeat(64); const pendingBytes = JSON.stringify(pending); await writeFile(pendingPath, pendingBytes, { mode: 0o600 })
  const peerPath = join(world.local, "source-publication-authority-peers", `${pending.peerKey}.json`), temporary = `${peerPath}.00000000-0000-4000-8000-000000000006.tmp`
  const peerBytes = JSON.stringify(pending.nextPeer); await writeFile(temporary, peerBytes, { mode: 0o600 })
  await expect(world.open(world.local, "local")).rejects.toThrow("refused")
  expect(await readFile(temporary, "utf8")).toBe(peerBytes)
  expect(await readFile(pendingPath, "utf8")).toBe(pendingBytes)
})

test("malformed pending evidence prevents cleanup of an identical root temp", async () => {
  const world = await setup(), provision = await world.mac.issue("dev", "author", generation(1)); await world.mac.prepare("dev", [provision.grant.grantId]); await world.mac.close()
  const pendingPath = join(world.local, "source-publication-authority.pending.json"), pending = JSON.parse(await readFile(pendingPath, "utf8")); pending.unknown = true
  await writeFile(pendingPath, JSON.stringify(pending), { mode: 0o600 })
  const authorityPath = join(world.local, "source-publication-authority.json"), temporary = `${authorityPath}.00000000-0000-4000-8000-000000000005.tmp`
  const bytes = await readFile(authorityPath, "utf8"); await writeFile(temporary, bytes, { mode: 0o600 })
  await expect(world.open(world.local, "local")).rejects.toThrow("refused")
  expect(await readFile(temporary, "utf8")).toBe(bytes)
})

const legacyNearLimitRecord = (kind: "issued" | "received", padding: number) => {
  const ownerId = "1".repeat(64), credential = "2".repeat(64), machine = `dev-${"m".repeat(500)}`
  const provisions = Array.from({ length: 256 }, (_, index) => {
    const itemOwner = kind === "issued" ? ownerId : `owner_${index}_${"o".repeat(110)}`
    const itemCredential = kind === "issued" ? credential : index.toString(16).padStart(64, "0")
    const peerMachineId = kind === "issued" ? `dev_${index}_${"m".repeat(500)}`.slice(0, 512) : machine
    const grant = { ownerId: itemOwner, grantId: `grant_${index}_${"g".repeat(110)}`, peerMachineId, stationId: `station_${index}_${"c".repeat(60)}`,
      generation: index.toString(16).padStart(64, "0"), sourceRoot: `/${index}/\"${"é".repeat(padding)}`, destinationScope: { kind: "stations-root-children" as const }, operations: ["create", "replace"] as const }
    return { grant, credential: itemCredential }
  })
  const record = { version: 1, ownerId, credential, issued: kind === "issued" ? provisions : [], received: kind === "received" ? provisions : [] }
  return { record, provisions }
}

const nearLimitLegacy = (kind: "issued" | "received") => {
  const maximumBytes = 1024 * 1024, maximumPadding = 3_600, slope = 256 * Buffer.byteLength("é")
  const baseBytes = Buffer.byteLength(JSON.stringify(legacyNearLimitRecord(kind, 1).record))
  const padding = Math.min(Math.floor((maximumBytes - 1 - baseBytes) / slope) + 1, maximumPadding)
  const { record, provisions } = legacyNearLimitRecord(kind, padding)
  return { record, bytes: Buffer.byteLength(JSON.stringify(record)), provisions }
}

test.each(["issued", "received"] as const)("near-limit legacy %s authority encodes the maximal padding under 1 MiB", kind => {
  const maximumBytes = 1024 * 1024, maximumPadding = 3_600, slope = 256 * Buffer.byteLength("é")
  const baseBytes = Buffer.byteLength(JSON.stringify(legacyNearLimitRecord(kind, 1).record))
  const candidate = Math.floor((maximumBytes - 1 - baseBytes) / slope) + 1
  expect(candidate).toBeGreaterThanOrEqual(1)
  expect(candidate).toBeLessThanOrEqual(maximumPadding)
  const padding = Math.min(candidate, maximumPadding)
  const chosen = nearLimitLegacy(kind), atPadding = legacyNearLimitRecord(kind, padding).record
  expect(chosen.bytes).toBe(Buffer.byteLength(JSON.stringify(atPadding)))
  expect(chosen.record).toEqual(atPadding)
  expect(chosen.bytes).toBeLessThan(maximumBytes)
  const nextBytes = Buffer.byteLength(JSON.stringify(legacyNearLimitRecord(kind, padding + 1).record))
  expect(nextBytes - chosen.bytes).toBe(slope)
  if (padding < maximumPadding) expect(nextBytes).toBeGreaterThanOrEqual(maximumBytes)
})

test.each(["issued", "received"] as const)("near-limit distinct-field legacy %s authority migrates within the 1 MiB grant file and reopens exact identities", async kind => {
  const world = await setup(256), legacy = nearLimitLegacy(kind), directory = kind === "issued" ? world.local : world.remote
  if (kind === "issued") await world.mac.close(); else await world.peer.close()
  expect(legacy.bytes).toBeGreaterThan(1_040_000)
  expect(legacy.bytes).toBeLessThan(1024 * 1024)
  const path = join(directory, "source-publication-authority.json")
  await writeFile(path, JSON.stringify(legacy.record), { mode: 0o600 })
  const migrated = await world.open(directory, kind === "issued" ? "local" : legacy.provisions[0]!.grant.peerMachineId)
  expect((await stat(path)).size).toBeLessThan(1024 * 1024)
  await migrated.close()
  const reopened = await world.open(directory, kind === "issued" ? "local" : legacy.provisions[0]!.grant.peerMachineId)
  if (kind === "issued") {
    for (const provision of legacy.provisions) expect(await reopened.issue(provision.grant.peerMachineId, provision.grant.stationId, provision.grant.generation)).toEqual(provision)
    await reopened.close()
    let encoded = ""
    const runtime = createDaemonRuntime(); runtimes.push(runtime)
    const simulated = await openSourcePublicationAuthority({ runtime, stateDirectory: directory, machineId: "local", limits: { grants: 256 },
      write: async (target, text, mode) => { encoded = text; await writeOwnerFile(target, text, mode) } })
    for (const provision of legacy.provisions) {
      const request = await simulated.prepare(provision.grant.peerMachineId, [provision.grant.grantId])
      const retainedGrantIds = [provision.grant.grantId]
      await simulated.commit(decodePublicationAuthorityProof({ ...request, retainedGrantIds, proofDigest: publicationHash({ ...request, retainedGrantIds }) }))
    }
    expect(Buffer.byteLength(encoded)).toBeLessThan(1024 * 1024)
  } else {
    for (const provision of legacy.provisions) expect(reopened.received(provision.grant.stationId, provision.grant.generation)).toEqual(provision)
    expect(reopened.inspect().received).toBe(256)
  }
}, 90_000)

test.each([1, 2, 3] as const)("legacy migration recovers after durable write boundary %s", async stopAfter => {
  const world = await setup(); await world.mac.close()
  const ownerId = "a".repeat(64), credential = "b".repeat(64), path = join(world.local, "source-publication-authority.json")
  const legacyGrant = { ownerId, grantId: "legacy_boundary", peerMachineId: "dev", stationId: "author", generation: generation(1), sourceRoot: "/",
    destinationScope: { kind: "stations-root-children" }, operations: ["create", "replace"] }
  const legacy = { version: 1, ownerId, credential, issued: [{ grant: legacyGrant, credential }], received: [] }
  await writeFile(path, JSON.stringify(legacy), { mode: 0o600 })
  const runtime = createDaemonRuntime(); runtimes.push(runtime)
  let writes = 0
  await expect(openSourcePublicationAuthority({ runtime, stateDirectory: world.local, machineId: "local", write: async (target, text, mode) => {
    await writeOwnerFile(target, text, mode)
    if (++writes === stopAfter) throw new Error("migration interrupted")
  } })).rejects.toThrow("migration interrupted")
  const reopened = await world.open(world.local, "local")
  expect(reopened.owner()).toEqual({ ownerId, credential })
  const stored = JSON.parse(await readFile(path, "utf8"))
  expect(stored.version).toBe(3)
  await expect(stat(join(world.local, "source-publication-authority.pending.json"))).rejects.toMatchObject({ code: "ENOENT" })
})

test.each([1, 2, 3] as const)("initial peer issue recovers after durable applying boundary %s", async stopAfter => {
  const world = await setup(); await world.mac.close()
  const runtime = createDaemonRuntime(); runtimes.push(runtime)
  let writes = 0
  const interrupted = await openSourcePublicationAuthority({ runtime, stateDirectory: world.local, machineId: "local", write: async (target, text, mode) => {
    await writeOwnerFile(target, text, mode)
    if (++writes === stopAfter) throw new Error("issue interrupted")
  } })
  await expect(interrupted.issue("dev", "author", generation(9))).rejects.toThrow("issue interrupted")
  await interrupted.close()
  const reopened = await world.open(world.local, "local")
  const restored = await reopened.issue("dev", "author", generation(9))
  expect(restored.issuanceOrdinal).toBe(1)
  expect(reopened.inspect()).toMatchObject({ issued: 1, nextOrdinal: 2 })
  await expect(stat(join(world.local, "source-publication-authority.pending.json"))).rejects.toMatchObject({ code: "ENOENT" })
})

test("authority scope closes admission immediately and joins an active durable write", async () => {
  const world = await setup(); await world.mac.close()
  const runtime = createDaemonRuntime(); runtimes.push(runtime)
  const entered = Promise.withResolvers<void>(), release = Promise.withResolvers<void>()
  const authority = await openSourcePublicationAuthority({ runtime, stateDirectory: world.local, machineId: "local", write: async (target, text, mode) => {
    entered.resolve(); await release.promise; await writeOwnerFile(target, text, mode)
  } })
  const issuing = authority.issue("dev", "author", generation(1)); await entered.promise
  let closed = false
  const closing = authority.close().then(() => { closed = true })
  await Promise.resolve()
  expect(closed).toBe(false)
  await expect(authority.issue("dev", "other", generation(2))).rejects.toThrow("closed")
  release.resolve(); await issuing; await closing
  expect(closed).toBe(true)
})

test.each([1, 2, 3] as const)("local retirement commit recovers after durable applying boundary %s", async stopAfter => {
  const world = await setup(2), retired = await world.mac.issue("dev", "retired", generation(1)), kept = await world.mac.issue("dev", "kept", generation(2))
  await world.peer.accept(retired, { machineId: "dev", stationId: "retired", fingerprint: generation(1) })
  await world.peer.accept(kept, { machineId: "dev", stationId: "kept", fingerprint: generation(2) })
  const request = await world.mac.prepare("dev", [kept.grant.grantId]), owner = world.mac.owner()
  const proof = await world.peer.prove(request, [kept.grant.grantId], { ownerId: owner.ownerId, peerMachineId: "dev" })
  await world.mac.close()
  const runtime = createDaemonRuntime(); runtimes.push(runtime)
  let writes = 0
  const interrupted = await openSourcePublicationAuthority({ runtime, stateDirectory: world.local, machineId: "local", write: async (target, text, mode) => {
    await writeOwnerFile(target, text, mode)
    if (++writes === stopAfter) throw new Error("commit interrupted")
  } })
  await expect(interrupted.commit(proof)).rejects.toThrow("commit interrupted")
  await interrupted.close()
  const reopened = await world.open(world.local, "local")
  expect(reopened.inspect()).toMatchObject({ issued: 1 })
  expect(await reopened.issue("dev", "kept", generation(2))).toEqual(kept)
  expect((await reopened.issue("dev", "new", generation(3))).issuanceOrdinal).toBe(3)
})

test.each([1, 2, 3] as const)("remote retirement proof recovers after durable applying boundary %s", async stopAfter => {
  const world = await setup(2), retired = await world.mac.issue("dev", "retired", generation(1)), kept = await world.mac.issue("dev", "kept", generation(2))
  await world.peer.accept(retired, { machineId: "dev", stationId: "retired", fingerprint: generation(1) })
  await world.peer.accept(kept, { machineId: "dev", stationId: "kept", fingerprint: generation(2) })
  const request = await world.mac.prepare("dev", [kept.grant.grantId]), owner = world.mac.owner(); await world.peer.close()
  const runtime = createDaemonRuntime(); runtimes.push(runtime)
  let writes = 0
  const interrupted = await openSourcePublicationAuthority({ runtime, stateDirectory: world.remote, machineId: "dev", write: async (target, text, mode) => {
    await writeOwnerFile(target, text, mode)
    if (++writes === stopAfter) throw new Error("proof interrupted")
  } })
  await expect(interrupted.prove(request, [kept.grant.grantId], { ownerId: owner.ownerId, peerMachineId: "dev" })).rejects.toThrow("proof interrupted")
  await interrupted.close()
  const reopened = await world.open(world.remote, "dev")
  expect(reopened.inspect()).toMatchObject({ received: 1 })
  expect(reopened.received("kept", generation(2))).toEqual(kept)
  await expect(Promise.resolve().then(() => reopened.received("retired", generation(1)))).rejects.toThrow("refused")
})

test("a role-invalid legacy authority refuses without rewriting recoverable bytes", async () => {
  const world = await setup(); await world.mac.close()
  const path = join(world.local, "source-publication-authority.json"), legacy = nearLimitLegacy("received").record, bytes = JSON.stringify(legacy)
  await writeFile(path, bytes, { mode: 0o600 })
  const runtime = createDaemonRuntime(); runtimes.push(runtime)
  await expect(openSourcePublicationAuthority({ runtime, stateDirectory: world.local, machineId: "local" })).rejects.toThrow("refused")
  expect(await readFile(path, "utf8")).toBe(bytes)
})

test("legacy owner credentials remain distinct across v3 peer restart and proof retirement", async () => {
  const world = await setup(); await world.peer.close()
  const ownerId = "shared_owner", machineId = "dev", rootOwner = "a".repeat(64), rootCredential = "b".repeat(64)
  const provision = (index: number) => ({ grant: { ownerId, grantId: `legacy_${index}`, peerMachineId: machineId, stationId: `station_${index}`,
    generation: generation(index), sourceRoot: `/source/${index}`, destinationScope: { kind: "stations-root-children" as const }, operations: ["create", "replace"] as const },
    credential: index.toString().repeat(64) })
  const first = provision(1), second = provision(2), path = join(world.remote, "source-publication-authority.json")
  await writeFile(path, JSON.stringify({ version: 1, ownerId: rootOwner, credential: rootCredential, issued: [], received: [first, second] }), { mode: 0o600 })
  const migrated = await world.open(world.remote, machineId); await migrated.close()
  const reopened = await world.open(world.remote, machineId)
  expect(await reopened.authorizeOwner(first.credential)).toEqual({ ownerId, peerMachineId: machineId })
  expect(await reopened.authorizeOwner(second.credential)).toEqual({ ownerId, peerMachineId: machineId })
  const issued = [publicationProvisionDescriptor(first)], request = { version: 1 as const, peerRevision: 1, issuanceCutoff: 0,
    inventoryDigest: publicationHash(issued), issued, protectedGrantIds: [] }
  await reopened.prove(request, [], { ownerId, peerMachineId: machineId }, first.credential)
  expect(reopened.received(second.grant.stationId, second.grant.generation)).toEqual(second)
  expect(() => reopened.received(first.grant.stationId, first.grant.generation)).toThrow("refused")
})

test("legacy received peers may retain the same grant id under distinct authenticated triples", async () => {
  const world = await setup(); await world.peer.close()
  const rootOwner = "a".repeat(64), rootCredential = "b".repeat(64), machineId = "dev", sharedGrantId = "shared_grant"
  const provision = (ownerId: string, stationId: string, credential: string) => ({ grant: { ownerId, grantId: sharedGrantId, peerMachineId: machineId,
    stationId, generation: generation(1), sourceRoot: "/", destinationScope: { kind: "stations-root-children" as const }, operations: ["create", "replace"] as const }, credential })
  const first = provision("owner_a", "station_a", "1".repeat(64)), second = provision("owner_b", "station_b", "2".repeat(64))
  await writeFile(join(world.remote, "source-publication-authority.json"), JSON.stringify({ version: 1, ownerId: rootOwner, credential: rootCredential, issued: [], received: [first, second] }), { mode: 0o600 })
  const migrated = await world.open(world.remote, machineId); await migrated.close()
  const reopened = await world.open(world.remote, machineId)
  expect(reopened.received("station_a", generation(1))).toEqual(first)
  expect(reopened.received("station_b", generation(1))).toEqual(second)
  expect(reopened.receivedGrantIdsFor({ ownerId: first.grant.ownerId, peerMachineId: machineId }, first.credential, [first.grant])).toEqual([sharedGrantId])
  expect(() => reopened.receivedGrantIdsFor({ ownerId: first.grant.ownerId, peerMachineId: machineId }, first.credential,
    [{ ...first.grant, stationId: second.grant.stationId }])).toThrow("refused")
})

test("owner registration enables legacy issued recovery against an empty remote without creating a grant", async () => {
  const world = await setup(256); await world.mac.close(); await world.peer.close()
  const ownerId = "a".repeat(64), credential = "b".repeat(64)
  const provisions = Array.from({ length: 256 }, (_, index) => ({ grant: { ownerId, grantId: `legacy_${index}`, peerMachineId: "dev", stationId: `station_${index}`,
    generation: generation(index), sourceRoot: "/", destinationScope: { kind: "stations-root-children" as const }, operations: ["create", "replace"] as const }, credential }))
  await writeFile(join(world.local, "source-publication-authority.json"), JSON.stringify({ version: 1, ownerId, credential, issued: provisions, received: [] }), { mode: 0o600 })
  await writeFile(join(world.remote, "source-publication-authority.json"), JSON.stringify({ version: 1, ownerId: "c".repeat(64), credential: "d".repeat(64), issued: [], received: [] }), { mode: 0o600 })
  const local = await world.open(world.local, "local"), remote = await world.open(world.remote, "dev")
  await remote.registerOwner({ version: 1, ownerId, machineId: "dev", credential })
  expect(remote.inspect()).toMatchObject({ issued: 0, received: 0 })
  const request = await local.prepare("dev", []), proof = await remote.prove(request, [], { ownerId, peerMachineId: "dev" }, credential)
  await local.commit(proof)
  expect(local.inspect()).toMatchObject({ issued: 0, nextOrdinal: 1 })
})

test.each([1, 2, 3] as const)("owner registration recovers after durable applying boundary %s and exact replay writes nothing", async stopAfter => {
  const world = await setup(); await world.peer.close()
  const registration = { version: 1 as const, ownerId: world.mac.owner().ownerId, machineId: "dev", credential: world.mac.owner().credential }
  const runtime = createDaemonRuntime(); runtimes.push(runtime); let writes = 0
  const interrupted = await openSourcePublicationAuthority({ runtime, stateDirectory: world.remote, machineId: "dev", write: async (target, text, mode) => {
    await writeOwnerFile(target, text, mode); if (++writes === stopAfter) throw new Error("registration interrupted")
  } })
  await expect(interrupted.registerOwner(registration)).rejects.toThrow("registration interrupted"); await interrupted.close()
  const reopened = await world.open(world.remote, "dev"); await reopened.registerOwner(registration)
  const before = await stat(join(world.remote, "source-publication-authority.json")); await reopened.registerOwner(registration)
  const after = await stat(join(world.remote, "source-publication-authority.json")); expect(after.mtimeMs).toBe(before.mtimeMs)
  await expect(reopened.registerOwner({ ...registration, machineId: "wrong" })).rejects.toThrow("refused")
})

test("all 256 peers retain independent 256-descriptor proofs without an aggregate cap", async () => {
  const world = await setup(256); await world.peer.close()
  const rootOwner = "a".repeat(64), rootCredential = "b".repeat(64), machineId = "dev"
  const provisions = Array.from({ length: 256 }, (_, index) => ({ grant: { ownerId: `owner_${index}`, grantId: `known_${index}`,
    peerMachineId: machineId, stationId: `station_${index}`, generation: generation(index), sourceRoot: "/",
    destinationScope: { kind: "stations-root-children" as const }, operations: ["create", "replace"] as const }, credential: index.toString(16).padStart(64, "0") }))
  const authorityPath = join(world.remote, "source-publication-authority.json")
  await writeFile(authorityPath, JSON.stringify({ version: 1, ownerId: rootOwner, credential: rootCredential, issued: [], received: provisions }), { mode: 0o600 })
  const migrated = await world.open(world.remote, machineId); await migrated.close()
  let maximumPeerWrite = 0, maximumPendingWrite = 0
  const runtime = createDaemonRuntime(); runtimes.push(runtime)
  const simulated = await openSourcePublicationAuthority({ runtime, stateDirectory: world.remote, machineId, limits: { grants: 256 },
    write: async (target, text, mode) => {
      if (target.includes("source-publication-authority-peers")) maximumPeerWrite = Math.max(maximumPeerWrite, Buffer.byteLength(text))
      if (target.endsWith("source-publication-authority.pending.json")) maximumPendingWrite = Math.max(maximumPendingWrite, Buffer.byteLength(text))
      await writeOwnerFile(target, text, mode)
    } })
  for (let peerIndex = 0; peerIndex < provisions.length; peerIndex++) {
    const known = publicationProvisionDescriptor(provisions[peerIndex]!)
    const issued = [known, ...Array.from({ length: 255 }, (_, index) => ({ grantId: `unseen_${peerIndex}_${index}`,
      issuanceOrdinal: index + 1, provisionDigest: publicationHash([peerIndex, index]) }))]
    const protectedGrantIds = issued.map(item => item.grantId)
    const request = { version: 1 as const, peerRevision: 1, issuanceCutoff: 256, inventoryDigest: publicationHash(issued), issued, protectedGrantIds }
    const proof = await simulated.prove(request, [], { ownerId: provisions[peerIndex]!.grant.ownerId, peerMachineId: machineId }, provisions[peerIndex]!.credential)
    expect(proof.retainedGrantIds).toHaveLength(256)
  }
  expect(maximumPeerWrite).toBeLessThanOrEqual(128 * 1024)
  expect(maximumPendingWrite).toBeLessThanOrEqual(256 * 1024)
}, 90_000)
