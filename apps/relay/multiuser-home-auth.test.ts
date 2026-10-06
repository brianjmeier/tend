import { expect, test } from "bun:test"
import { createRelayCore, type HomeSocket } from "./relay-core"
import { createMemoryHomeFenceStore } from "./home-fence"
import { createMemoryMachineFenceRegistry } from "./machine-fence"
import { homeIdFromSecret } from "../../packages/protocol/src/home-id"
import { sha256Hex } from "../../packages/protocol/src/frames"

class Socket implements HomeSocket {
  messages: any[] = []
  closed: Array<{ code?: number; reason?: string }> = []
  send(data: string | Uint8Array) { if (typeof data === "string") this.messages.push(JSON.parse(data)) }
  close(code?: number, reason?: string) { this.closed.push({ code, reason }) }
}
const auth = (hostId: string, secret: string, generation = 0) => JSON.stringify({ t: "auth", hostId, secret, generation })
const request = new Request("https://relay.test/hosts")

test("fresh homes prove their actual secret before persistence and two users remain independent", async () => {
  const homes = createMemoryHomeFenceStore(), machines = createMemoryMachineFenceRegistry()
  const core = createRelayCore({ homeFences: homes, machineFences: machines, machineEnrollment: machines })
  const aSecret = "ab".repeat(32), bSecret = "cd".repeat(32)
  const a = await homeIdFromSecret(aSecret), b = await homeIdFromSecret(bSecret)
  try {
    const wrong = new Socket(), wrongSession = core.homeOpened(wrong, request)
    await wrongSession.control(auth(a, bSecret))
    expect(wrongSession.home).toBeUndefined()
    expect(wrong.closed.at(-1)?.code).toBe(4403)
    expect(await homes.lookup(a)).toBeUndefined()
    const sa = new Socket(), sb = new Socket(), aa = core.homeOpened(sa, request), bb = core.homeOpened(sb, request)
    await aa.control(auth(a, aSecret)); await bb.control(auth(b, bSecret))
    expect([...core.connectedHomes()].sort()).toEqual([a, b].sort())
    expect(sa.messages.at(-1)?.doors).toContain("machine")
    expect(sb.messages.at(-1)?.doors).toContain("machine")
    aa.closed()
    const replay = core.homeOpened(new Socket(), request)
    await replay.control(auth(a, aSecret))
    expect(replay.home?.id).toBe(a)
    expect(bb.home?.id).toBe(b)
  } finally { core.stop() }
})

test("unknown legacy users keep only existing pipes, without owner rows or enrollment capability", async () => {
  const homes = createMemoryHomeFenceStore(), machines = createMemoryMachineFenceRegistry()
  const core = createRelayCore({ homeFences: homes, machineFences: machines, machineEnrollment: machines })
  const legacy = "a".repeat(26), secret = "ef".repeat(32), socket = new Socket()
  try {
    const session = core.homeOpened(socket, request); await session.control(auth(legacy, secret))
    expect(session.home?.id).toBe(legacy)
    expect(socket.messages.at(-1)?.doors).toEqual(["hosts", "pipe"])
    expect(await homes.lookup(legacy)).toBeUndefined()
    const pipe = core.pipeOpened(new Socket(), core.routeOf(new Request(`https://relay.test/h/${legacy}/pipe`))!)
    expect("refused" in pipe).toBe(false)
    const response = await core.enrollMachine(new Request("https://relay.test/_tend/v1/machine-enroll", { method: "POST", headers: { "content-type": "application/json", authorization: `Tend-Home ${secret}`, "x-tend-home-generation": "0" }, body: JSON.stringify({ installationId: legacy, machineRouteId: "b".repeat(26), generation: 0, secretDigest: "0".repeat(64) }) }), "fixture")
    expect(response.status).toBe(401)
    expect(await machines.authenticateExisting({ installationId: legacy, machineRouteId: "b".repeat(26), generation: 0, secretDigest: "0".repeat(64) })).toEqual({ kind: "refused" })
  } finally { core.stop() }
})

test("trusted legacy owners stay fenced, and are not reminted or replaced by unknown users", async () => {
  const legacy = "a".repeat(26), secret = "ef".repeat(32)
  const homes = createMemoryHomeFenceStore([{ homeId: legacy, generation: 0, secretDigest: await sha256Hex(secret) }])
  const machines = createMemoryMachineFenceRegistry(), core = createRelayCore({ homeFences: homes, machineFences: machines, machineEnrollment: machines })
  try {
    const wrong = core.homeOpened(new Socket(), request); await wrong.control(auth(legacy, "ab".repeat(32)))
    expect(wrong.home).toBeUndefined()
    const socket = new Socket(), owner = core.homeOpened(socket, request); await owner.control(auth(legacy, secret))
    expect(owner.home?.id).toBe(legacy)
    expect(socket.messages.at(-1)?.doors).toContain("machine")
    const other = core.homeOpened(new Socket(), request); await other.control(auth("c".repeat(26), "cd".repeat(32)))
    expect(other.home?.id).toBe("c".repeat(26))
    expect(await homes.lookup("c".repeat(26))).toBeUndefined()
  } finally { core.stop() }
})

test("a later trusted legacy import replaces an unproved standing endpoint after exact owner proof", async () => {
  const legacy = "a".repeat(26), wrongSecret = "ab".repeat(32), realSecret = "cd".repeat(32)
  const homes = createMemoryHomeFenceStore(), core = createRelayCore({ homeFences: homes })
  try {
    const wrong = new Socket(), unproved = core.homeOpened(wrong, request); await unproved.control(auth(legacy, wrongSecret))
    const real = { homeId: legacy, generation: 0, secretDigest: await sha256Hex(realSecret) }
    // Trusted private operator import, not a relay auth request.
    expect(await homes.authenticateOrRegister(real)).toEqual({ kind: "accepted", fence: real })
    const current = core.homeOpened(new Socket(), request); await current.control(auth(legacy, realSecret))
    expect(current.home?.secretDigest).toBe(real.secretDigest)
    expect(wrong.closed.at(-1)).toEqual({ code: 4000, reason: "replaced" })
  } finally { core.stop() }
})

test("the current durable owner supersedes a stale standing generation", async () => {
  const legacy = "a".repeat(26), oldSecret = "ab".repeat(32), secret = "cd".repeat(32)
  const before = { homeId: legacy, generation: 0, secretDigest: await sha256Hex(oldSecret) }
  const after = { homeId: legacy, generation: 1, secretDigest: await sha256Hex(secret) }
  const homes = createMemoryHomeFenceStore([before]), core = createRelayCore({ homeFences: homes })
  try {
    const socket = new Socket(), stale = core.homeOpened(socket, request); await stale.control(auth(legacy, oldSecret))
    expect(await homes.rotate(before, after)).toEqual({ kind: "accepted", fence: after })
    const current = core.homeOpened(new Socket(), request); await current.control(auth(legacy, secret, 1))
    expect(current.home?.generation).toBe(1)
    expect(socket.closed.at(-1)).toEqual({ code: 4000, reason: "replaced" })
  } finally { core.stop() }
})

test("a held missing-owner lookup cannot downgrade a legacy home after a trusted import", async () => {
  const legacy = "a".repeat(26), secret = "ab".repeat(32), wrong = "cd".repeat(32)
  const store = createMemoryHomeFenceStore(), entered = Promise.withResolvers<void>(), released = Promise.withResolvers<void>()
  let reads = 0
  const homes = { ...store, lookup: async (id: string) => {
    const captured = await store.lookup(id)
    if (++reads === 1) { entered.resolve(); await released.promise }
    return captured
  } }
  const core = createRelayCore({ homeFences: homes }), socket = new Socket(), session = core.homeOpened(socket, request)
  try {
    const attempt = session.control(auth(legacy, wrong)); await entered.promise
    await store.authenticateOrRegister({ homeId: legacy, generation: 0, secretDigest: await sha256Hex(secret) })
    released.resolve(); await attempt
    expect(session.home).toBeUndefined()
    expect(socket.closed.at(-1)?.code).toBe(4403)
    expect(await store.lookup(legacy)).toEqual({ homeId: legacy, generation: 0, secretDigest: await sha256Hex(secret) })
  } finally { released.resolve(); core.stop() }
})

test("two fresh owned homes cannot enroll or change each other's machine fence", async () => {
  const sa = "ab".repeat(32), sb = "cd".repeat(32), a = await homeIdFromSecret(sa), b = await homeIdFromSecret(sb)
  const homes = createMemoryHomeFenceStore(), machines = createMemoryMachineFenceRegistry(), core = createRelayCore({ homeFences: homes, machineFences: machines, machineEnrollment: machines })
  const route = "e".repeat(26), digest = "f".repeat(64)
  const enroll = (installationId: string, secret: string) => core.enrollMachine(new Request("https://relay.test/_tend/v1/machine-enroll", { method: "POST", headers: { "content-type": "application/json", authorization: `Tend-Home ${secret}`, "x-tend-home-generation": "0" }, body: JSON.stringify({ installationId, machineRouteId: route, generation: 0, secretDigest: digest }) }), "fixture")
  try {
    await core.homeOpened(new Socket(), request).control(auth(a, sa)); await core.homeOpened(new Socket(), request).control(auth(b, sb))
    expect((await enroll(b, sa)).status).toBe(401)
    expect((await enroll(a, sb)).status).toBe(401)
    expect(await machines.authenticateExisting({ installationId: b, machineRouteId: route, generation: 0, secretDigest: digest })).toEqual({ kind: "refused" })
    expect((await enroll(a, sa)).status).toBe(200)
    expect((await enroll(b, sb)).status).toBe(200)
    expect((await machines.authenticateExisting({ installationId: a, machineRouteId: route, generation: 0, secretDigest: digest })).kind).toBe("accepted")
    expect((await machines.authenticateExisting({ installationId: b, machineRouteId: route, generation: 0, secretDigest: digest })).kind).toBe("accepted")
  } finally { core.stop() }
})
