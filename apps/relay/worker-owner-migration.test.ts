import { describe, expect, mock, test } from "bun:test"

import { encodeChunk, sha256Hex, type RelayControl } from "../../packages/protocol/src/frames"
import { createWorkerMachineFenceRegistry } from "./worker-machine-fence"
import { WORKER_HOME_FENCE_MODE, type WorkerHomeFenceStorage, type WorkerHomeSocket } from "./worker-home-fence"
import type { HomeSession, RelayCore } from "./relay-core"

// Only Cloudflare's host base is replaced. The production Worker constructor,
// durable admission, reconstruction, relay core and public router all execute.
mock.module("cloudflare:workers", () => ({
  DurableObject: class {
    constructor(readonly ctx: unknown, readonly env: unknown) {}
  },
}))
const { TendRelayDoor, default: worker } = await import("./worker")

class Storage implements WorkerHomeFenceStorage {
  readonly values = new Map<string, unknown>()
  readonly kv = {
    get: <T>(key: string): T | undefined => structuredClone(this.values.get(key)) as T | undefined,
    put: (key: string, value: unknown): void => { this.values.set(key, structuredClone(value)) },
    list: <T>(options?: { prefix?: string; limit?: number }): Map<string, T> => new Map([...this.values]
      .filter(([key]) => options?.prefix === undefined || key.startsWith(options.prefix))
      .sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0).slice(0, options?.limit)
      .map(([key, value]) => [key, structuredClone(value) as T])),
  }
  transactionSync<T>(callback: () => T): T {
    const before = structuredClone(this.values)
    try { return callback() }
    catch (error) { this.values.clear(); for (const [key, value] of before) this.values.set(key, value); throw error }
  }
  setAlarm = async (_at: number): Promise<void> => {}
  deleteAlarm = async (): Promise<void> => {}
}

class Socket implements WorkerHomeSocket {
  readonly sent: Array<RelayControl | Uint8Array> = []
  readonly closed: Array<{ code?: number; reason?: string }> = []
  constructor(public attachment?: unknown) {}
  send(data: string | Uint8Array): void { this.sent.push(typeof data === "string" ? JSON.parse(data) : data) }
  close(code?: number, reason?: string): void { this.closed.push({ code, reason }) }
  serializeAttachment(value: unknown): void { this.attachment = structuredClone(value) }
  deserializeAttachment(): unknown { return structuredClone(this.attachment) }
}

const HOME = "a".repeat(26), MACHINE = "b".repeat(26)
const HOME_SECRET = "trusted-home-secret-long-enough", MACHINE_SECRET = "pre-enrolled-machine-secret-long-enough"
const context = (storage: Storage, sockets: Socket[] = []) => ({ storage, getWebSockets: () => sockets }) as unknown as DurableObjectState
const stateOf = (door: InstanceType<typeof TendRelayDoor>) => door as unknown as { core: RelayCore; sessions: Map<Socket, HomeSession> }

const roundTrip = (core: RelayCore, session: HomeSession, endpoint: Socket, path: string) => {
  const route = core.routeOf(new Request(`https://relay.test${path}`))
  if (route === undefined) throw new Error("missing admitted route")
  const phone = new Socket()
  const pipe = core.pipeOpened(phone, route)
  if ("refused" in pipe) throw new Error(pipe.reason)
  try {
    pipe.frame(new Uint8Array([1, 2]))
    expect(endpoint.sent.at(-1)).toEqual(encodeChunk(pipe.id, new Uint8Array([1, 2])))
    session.chunk(encodeChunk(pipe.id, new Uint8Array([3, 4])))
    expect(phone.sent).toEqual([new Uint8Array([3, 4])])
  } finally { pipe.closed() }
}

describe("Worker operator owner-first cutover", () => {
  test("the actual Worker atomically seeds the proved home and restores its old home plus pre-enrolled machine", async () => {
    const storage = new Storage()
    const owner = { homeId: HOME, generation: 0, secretDigest: await sha256Hex(HOME_SECRET) }
    const machine = { installationId: HOME, machineRouteId: MACHINE, generation: 0, secretDigest: await sha256Hex(MACHINE_SECRET) }
    await createWorkerMachineFenceRegistry(storage).enroll(machine)
    const machineBytes = structuredClone(storage.values)
    const homeSocket = new Socket({ id: HOME, secretDigest: owner.secretDigest })
    const foreign = new Socket({ id: HOME, secretDigest: await sha256Hex("foreign-owner-secret-long-enough") })
    const machineSocket = new Socket({ version: 1, kind: "machine", ...machine })
    const env = { TEND_RELAY_HOME_FENCES: WORKER_HOME_FENCE_MODE,
      TEND_RELAY_HOME_FENCE_MIGRATION: JSON.stringify({ version: 1, owners: [owner] }) }
    const door = new TendRelayDoor(context(storage, [homeSocket, foreign, machineSocket]), env as never)
    const held = stateOf(door)
    try {
      expect(homeSocket.closed).toEqual([])
      expect(machineSocket.closed).toEqual([])
      expect(foreign.closed).toEqual([{ code: 4403, reason: "stale home attachment" }])
      expect(homeSocket.attachment).toEqual({ version: 1, ...owner })
      expect(held.sessions.size).toBe(2)
      for (const [key, value] of machineBytes) expect(storage.values.get(key)).toEqual(value)
      roundTrip(held.core, held.sessions.get(homeSocket)!, homeSocket, `/h/${HOME}/pipe`)
      roundTrip(held.core, held.sessions.get(machineSocket)!, machineSocket, `/i/${HOME}/m/${MACHINE}/pipe`)
      held.sessions.get(homeSocket)!.closed()
      roundTrip(held.core, held.sessions.get(machineSocket)!, machineSocket, `/i/${HOME}/m/${MACHINE}/pipe`)
      const rival = new Socket()
      await held.core.homeOpened(rival, new Request("https://relay.test/hosts")).control(JSON.stringify({ t: "auth", hostId: HOME, secret: "foreign-owner-secret-long-enough" }))
      expect(rival.closed.at(-1)?.code).toBe(4403)
      const beforeRequests = structuredClone(storage.values)
      for (const path of ["/_tend/v1/home-owner-seed", "/_tend/v1/home-fence-migration"]) {
        const response = await door.fetch(new Request(`https://relay.test${path}`, { method: "POST", body: env.TEND_RELAY_HOME_FENCE_MIGRATION }))
        expect(response.status).toBe(404)
      }
      expect(storage.values).toEqual(beforeRequests)
      const routed = await worker.fetch(new Request("https://relay.test/health"), { RELAY: {
        idFromName: (name: string) => { expect(name).toBe("the-door"); return name },
        get: () => ({ fetch: (request: Request) => door.fetch(request) }),
      } } as never)
      expect(routed.status).toBe(200)
    } finally { held.core.stop() }
    const committed = structuredClone(storage.values)
    const reconstructed = new TendRelayDoor(context(storage), env as never)
    try { expect(storage.values).toEqual(committed) }
    finally { stateOf(reconstructed).core.stop() }
  })

  test("legacy owner evidence does not narrow an explicit multiuser operator policy", async () => {
    const storage = new Storage(), home = new Socket({ id: HOME, secretDigest: await sha256Hex(HOME_SECRET) })
    const door = new TendRelayDoor(context(storage, [home]), { ALLOWED_HOMES: `${HOME},${MACHINE}`,
      TEND_RELAY_HOME_FENCES: WORKER_HOME_FENCE_MODE,
      TEND_RELAY_HOME_FENCE_MIGRATION: JSON.stringify({ version: 1, owners: [{ homeId: HOME, generation: 0, secretDigest: await sha256Hex(HOME_SECRET) }] }),
    } as never)
    const other = new Socket()
    try {
      await stateOf(door).core.homeOpened(other, new Request("https://relay.test/hosts")).control(JSON.stringify({ t: "auth", hostId: MACHINE, secret: "other-legacy-user-secret-long-enough" }))
      expect(other.closed).toEqual([])
      expect([...stateOf(door).core.connectedHomes()].sort()).toEqual([HOME, MACHINE].sort())
    } finally { stateOf(door).core.stop() }
  })

  test("an absent migration binding preserves legacy default storage and home traffic", async () => {
    const storage = new Storage(), home = new Socket({ id: HOME, secretDigest: await sha256Hex(HOME_SECRET) })
    const initial = structuredClone(home.attachment)
    const door = new TendRelayDoor(context(storage, [home]), {} as never)
    const held = stateOf(door)
    try {
      expect(storage.values.size).toBe(0)
      expect(home.attachment).toEqual(initial)
      expect(home.closed).toEqual([])
      roundTrip(held.core, held.sessions.get(home)!, home, `/h/${HOME}/pipe`)
    } finally { held.core.stop() }
  })
})
