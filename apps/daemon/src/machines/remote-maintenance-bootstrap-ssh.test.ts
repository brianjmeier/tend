import { realClock } from "../runtime/timers"
import { testClock } from "../../../../packages/protocol/src/test-clock"
import { expect, test } from "bun:test"
import { mkdtemp, readFile, rm, writeFile, chmod, symlink } from "node:fs/promises"
import { join } from "node:path"
import { machinePhoneProjection, probePhoneEndpoint, publishMachineGatewayCommand } from "./remote-maintenance-bootstrap-ssh"
import { mintSealKey } from "../phone/seal"
import { TEND_BUILD_ID } from "../../../../packages/protocol/src/wire-vocabulary"

const binding = { version: 1 as const, machineId: "brian@dev.internal", installationId: "a".repeat(26), machineRouteId: "b".repeat(26), fingerprint: "c".repeat(32), daemonInstanceId: "remote-observed-instance" }
const baseUrl = `https://relay.test/i/${binding.installationId}/m/${binding.machineRouteId}/`
const generation = "a".repeat(64)

test("a station-heavy restart retries the pinned sealed route and proves device refusal", async () => {
  let elapsed = 0, closes = 0
  const requests: string[] = []
  await probePhoneEndpoint({ clock: testClock({ startsAt: 0 }), baseUrl, expectedGeneration: generation, binding,
    sleep: async ms => { elapsed += ms },
    openLine: async (url, fingerprint) => {
      expect(url).toBe(baseUrl.replace("https:", "wss:") + "pipe")
      expect(fingerprint).toBe(binding.fingerprint)
      if (elapsed < 15_000) throw new Error("machine offline")
      return { close: () => { closes++ }, closed: Promise.resolve({ code: 1000, reason: "" }), fetch: async path => {
        requests.push(path)
        return path === "/v1/health" ? Response.json({ status: "ready", gateway: true, buildId: TEND_BUILD_ID, artifactGeneration: generation, daemonInstanceId: binding.daemonInstanceId }) : Response.json({ error: { code: "device-unpaired" } }, { status: 401 })
      } }
    },
  })
  expect(elapsed).toBe(15_000)
  expect(requests).toEqual(["/v1/health", "/v1/board/stream"])
  expect(closes).toBe(1)
})

test("a mismatched namespace never opens a relay connection", async () => {
  let opened = 0
  await expect(probePhoneEndpoint({ clock: testClock({ startsAt: 0 }), baseUrl: baseUrl.replace("/m/", "/h/"), expectedGeneration: generation, binding, sleep: async () => {}, openLine: async () => { opened++; throw new Error("unexpected") } })).rejects.toThrow("does not match")
  expect(opened).toBe(0)
})

test("plain HTML or a different daemon behind the pin cannot report ready", async () => {
  for (const response of [() => new Response("<html>relay page</html>"), () => Response.json({ status: "ready", gateway: true, buildId: TEND_BUILD_ID, artifactGeneration: generation, daemonInstanceId: "replacement" })]) {
    await expect(probePhoneEndpoint({ clock: testClock({ startsAt: 0 }), baseUrl, expectedGeneration: generation, binding, sleep: async () => {}, openLine: async () => ({ close() {}, closed: Promise.resolve({ code: 1000, reason: "" }), fetch: async () => response() }) })).rejects.toThrow("did not become ready")
  }
})

test("lease abort joins an in-flight sealed fetch and line close before the probe returns", async () => {
  const lease = new AbortController()
  const fetching = Promise.withResolvers<void>()
  const releaseFetch = Promise.withResolvers<void>()
  const closed = Promise.withResolvers<{ code: number; reason: string }>()
  let fetchAborted = false, settled = false, opens = 0, closes = 0, sleeps = 0
  const probing = probePhoneEndpoint({ clock: realClock,  baseUrl, expectedGeneration: generation, binding, signal: lease.signal,
    sleep: async () => { sleeps++ },
    openLine: async () => {
      if (opens++ > 0) throw new Error("machine offline")
      return { close: () => { closes++ }, closed: closed.promise, fetch: async (_path, init) => {
        fetching.resolve()
        return new Promise<Response>((resolve, reject) => {
          init?.signal?.addEventListener("abort", () => { fetchAborted = true; reject(new Error("sealed fetch aborted")) }, { once: true })
          void releaseFetch.promise.then(() => resolve(new Response("<html>not ready</html>")))
        })
      } }
    },
  }).finally(() => { settled = true })
  await fetching.promise
  lease.abort()
  await Promise.resolve()
  const abortedBeforeRelease = fetchAborted
  releaseFetch.resolve()
  await Promise.resolve()
  const settledBeforeClose = settled
  closed.resolve({ code: 1000, reason: "" })
  await expect(probing).rejects.toThrow(/cancelled/)
  expect(abortedBeforeRelease).toBe(true)
  expect(settledBeforeClose).toBe(false)
  expect({ opens, closes, sleeps }).toEqual({ opens: 1, closes: 1, sleeps: 0 })
})

test("lease abort during sealed opening prevents a retry after joined cleanup", async () => {
  const lease = new AbortController()
  const opening = Promise.withResolvers<void>()
  const stopped = Promise.withResolvers<void>()
  const cleanup = Promise.withResolvers<void>()
  let sawSignal = false, settled = false, opens = 0, sleeps = 0
  const probing = probePhoneEndpoint({ clock: realClock,  baseUrl, expectedGeneration: generation, binding, signal: lease.signal,
    sleep: async () => { sleeps++ },
    openLine: async (_url, _fingerprint, signal) => {
      opens++
      sawSignal = signal instanceof AbortSignal && !signal.aborted
      opening.resolve()
      if (!sawSignal) throw new Error("the sealed opener had no lease signal")
      return new Promise((_, reject) => {
        const retire = () => { stopped.resolve(); void cleanup.promise.then(() => reject(new Error("sealed opening cancelled"))) }
        if (signal.aborted) retire()
        else signal.addEventListener("abort", retire, { once: true })
      })
    },
  }).finally(() => { settled = true })
  await opening.promise
  lease.abort()
  if (sawSignal) await stopped.promise
  await Promise.resolve()
  expect(settled).toBe(false)
  cleanup.resolve()
  await expect(probing).rejects.toThrow(/cancelled/)
  expect(sawSignal).toBe(true)
  expect({ opens, sleeps }).toEqual({ opens: 1, sleeps: 0 })
})

test("a successful sealed proof cannot return after the lease aborts during line cleanup", async () => {
  const lease = new AbortController()
  const closing = Promise.withResolvers<void>()
  const closed = Promise.withResolvers<{ code: number; reason: string }>()
  const probing = probePhoneEndpoint({ clock: realClock,  baseUrl, expectedGeneration: generation, binding, signal: lease.signal,
    sleep: async () => { throw new Error("a valid proof must not retry") },
    openLine: async () => ({
      close: () => closing.resolve(), closed: closed.promise,
      fetch: async path => path === "/v1/health"
        ? Response.json({ status: "ready", gateway: true, buildId: TEND_BUILD_ID, artifactGeneration: generation, daemonInstanceId: binding.daemonInstanceId })
        : Response.json({ error: { code: "device-unpaired" } }, { status: 401 }),
    }),
  })
  await closing.promise
  lease.abort()
  closed.resolve({ code: 1000, reason: "" })
  await expect(probing).rejects.toThrow(/cancelled/)
})

const publish = async (root: string, contents: object) => {
  const command = publishMachineGatewayCommand({ runtimePath: process.execPath, path: join(root, "gateway.json"), ownerUid: String(process.getuid!()), contents: JSON.stringify(contents) })
  const sourceLauncher = new URL("../../../../tooling/build/linux-runtime-launcher.ts", import.meta.url).pathname
  const child = Bun.spawn([process.execPath, sourceLauncher, ...command.argv.slice(1)], { stdin: new Blob([command.stdin]), stdout: "pipe", stderr: "pipe" })
  const [code, stdout, stderr] = await Promise.all([child.exited, new Response(child.stdout).text(), new Response(child.stderr).text()])
  return { code, stdout, stderr }
}

test("maintenance keeps the target's exact private seal while replacing only its public device projection", async () => {
  const root = await mkdtemp("/tmp/tend-gateway-preserve-")
  await chmod(root, 0o700)
  const targetSeal = await mintSealKey(crypto.subtle)
  const projection = { enabled: true, port: 7420, devices: [], grantRevision: 0 }
  try {
    expect((await publish(root, projection)).code).toBe(0)
    await writeFile(join(root, "gateway.json"), JSON.stringify({ ...projection, seal: targetSeal }), { mode: 0o600 })
    const updated = { ...projection, port: 7421 }
    const result = await publish(root, updated)
    expect(result.code, result.stderr).toBe(0)
    expect(result.stdout).toBe("tend-machine-gateway-published\n")
    expect(JSON.parse(await readFile(join(root, "gateway.json"), "utf8"))).toEqual({ ...updated, seal: targetSeal })
    expect((await publish(root, updated)).code).toBe(0)
  } finally { await rm(root, { recursive: true, force: true }) }
})

test("a stopped machine's durable grant projection can remove a key without replacing its seal", async () => {
  const root = await mkdtemp("/tmp/tend-gateway-revoke-")
  await chmod(root, 0o700)
  const seal = await mintSealKey(crypto.subtle)
  const device = { id: "phone-key", name: "Phone", credential: { kind: "publicKey", jwk: { kty: "EC", crv: "P-256", x: "x", y: "y" } }, pairedAt: "2026-09-24T00:00:00.000Z" }
  try {
    await writeFile(join(root, "gateway.json"), JSON.stringify({ enabled: true, port: 7420, devices: [device], grantRevision: 1, seal }), { mode: 0o600 })
    const result = await publish(root, { enabled: true, port: 7420, devices: [], grantRevision: 2 })
    expect(result.code, result.stderr).toBe(0)
    const standing = JSON.parse(await readFile(join(root, "gateway.json"), "utf8"))
    expect(standing).toEqual({ enabled: true, port: 7420, devices: [], grantRevision: 2, seal })
    expect(JSON.stringify(standing)).not.toContain(device.id)
    expect((await publish(root, { enabled: true, port: 7420, devices: [], grantRevision: 2 })).code).toBe(0)
    expect((await publish(root, { enabled: true, port: 7420, devices: [device], grantRevision: 1 })).code).not.toBe(0)
    expect((await publish(root, { enabled: true, port: 7420, devices: [device], grantRevision: 2 })).code).not.toBe(0)
    expect(JSON.parse(await readFile(join(root, "gateway.json"), "utf8"))).toEqual(standing)
  } finally { await rm(root, { recursive: true, force: true }) }
})

test("maintenance refuses malformed seal and linked gateway evidence without replacing it", async () => {
  const root = await mkdtemp("/tmp/tend-gateway-refuse-")
  await chmod(root, 0o700)
  const path = join(root, "gateway.json"), projection = { enabled: true, port: 7420, devices: [], grantRevision: 0 }
  try {
    const raw = JSON.stringify({ ...projection, seal: { corrupt: true } })
    await writeFile(path, raw, { mode: 0o600 })
    expect((await publish(root, projection)).code).not.toBe(0)
    expect(await readFile(path, "utf8")).toBe(raw)
    await rm(path)
    const other = join(root, "other.json")
    await writeFile(other, JSON.stringify(projection), { mode: 0o600 })
    await symlink(other, path)
    expect((await publish(root, projection)).code).not.toBe(0)
    expect(await readFile(other, "utf8")).toBe(JSON.stringify(projection))
  } finally { await rm(root, { recursive: true, force: true }) }
})

test("a machine is given only the Mac's phones that hold a key: a LAN phone's secret never leaves the Mac", () => {
  const pairedAt = "2026-09-24T00:00:00.000Z"
  const keyed = { id: "phone-key", name: "Phone", credential: { kind: "publicKey" as const, jwk: { kty: "EC", crv: "P-256", x: "x", y: "y" } }, pairedAt }
  const lan = { id: "phone-lan", name: "LAN phone", credential: { kind: "secret" as const, digest: "a".repeat(64) }, pairedAt }
  expect(machinePhoneProjection({ port: 7420, devices: [lan, keyed], grantRevision: 4 })).toEqual({ enabled: true, port: 7420, devices: [keyed], grantRevision: 4 })
  expect(machinePhoneProjection({ port: 7420, devices: [lan] })).toEqual({ enabled: true, port: 7420, devices: [], grantRevision: 0 })
  expect(() => machinePhoneProjection({ port: 7420, devices: [keyed], grantRevision: -1 })).toThrow("revision")
})
