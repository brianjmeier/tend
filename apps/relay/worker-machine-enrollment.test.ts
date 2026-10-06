import { expect, test } from "bun:test"

import { decodeChunk, encodeChunk, sha256Hex, type RelayControl } from "../../packages/protocol/src/frames"
import {
  RELAY_MACHINE_ENROLL_PATH,
  type HomeSession,
  type RelayCore,
} from "./relay-core"
import { createWorkerDoorState } from "./worker-door-state"
import { configureWorkerHomeFences } from "./worker-home-fence"
import type {
  WorkerHomeFenceStorage,
  WorkerHomeSocket,
} from "./worker-home-fence"

const INSTALLATION_ID = "abcdefghijklmnopqrstuvwxyz"
const MACHINE_ROUTE_ID = "cdefghijklmnopqrstuvwxyzab"
const HOME_SECRET = "home-secret-long-enough"
const MACHINE_SECRET = "machine-secret-long-enough"

class DurableStorage implements WorkerHomeFenceStorage {
  private readonly values = new Map<string, unknown>()
  private inTransaction = false

  readonly kv = {
    get: <T>(key: string): T | undefined =>
      structuredClone(this.values.get(key)) as T | undefined,
    put: (key: string, value: unknown): void => {
      this.values.set(key, structuredClone(value))
    },
    list: <T>(options?: { prefix?: string; limit?: number }): Map<string, T> => {
      const entries = [...this.values]
        .filter(([key]) =>
          options?.prefix === undefined || key.startsWith(options.prefix))
        .sort(([left], [right]) => left.localeCompare(right))
        .slice(0, options?.limit)
        .map(([key, value]) => [key, structuredClone(value) as T] as const)
      return new Map(entries)
    },
  }

  transactionSync<T>(callback: () => T): T {
    if (this.inTransaction) throw new Error("nested fake transaction")
    const before = structuredClone(this.values)
    this.inTransaction = true
    try {
      return callback()
    } catch (error) {
      this.values.clear()
      for (const [key, value] of before) this.values.set(key, value)
      throw error
    } finally {
      this.inTransaction = false
    }
  }
}

class WorkerSocket implements WorkerHomeSocket {
  readonly sent: Array<RelayControl | Uint8Array> = []
  readonly closed: Array<{ code?: number; reason?: string }> = []
  private attachment: unknown

  send(data: string | Uint8Array): void {
    this.sent.push(
      typeof data === "string"
        ? JSON.parse(data) as RelayControl
        : data,
    )
  }

  close(code?: number, reason?: string): void {
    this.closed.push({ code, reason })
  }

  serializeAttachment(value: unknown): void {
    this.attachment = structuredClone(value)
  }

  deserializeAttachment(): unknown {
    return structuredClone(this.attachment)
  }
}

const helloFrom = (
  socket: WorkerSocket,
): Extract<RelayControl, { t: "hello" }> => {
  const hello = socket.sent.find(
    (control): control is Extract<RelayControl, { t: "hello" }> =>
      !(control instanceof Uint8Array) && control.t === "hello",
  )
  if (hello === undefined) throw new Error("endpoint was not greeted")
  return hello
}

const openSealedMachinePipe = async (
  core: RelayCore,
  session: HomeSession,
  socket: WorkerSocket,
  origin: string,
): Promise<void> => {
  const request = new Request(`${origin}/pipe`)
  const route = core.routeOf(request)
  if (route === undefined) throw new Error("machine route was not recognized")
  const phoneBytes: Uint8Array[] = []
  const opened = core.pipeOpened({ send: (bytes) => phoneBytes.push(bytes), close: () => {} }, route)
  if ("refused" in opened) throw new Error(opened.reason)
  opened.frame(new Uint8Array([9, 8, 7]))
  const carried = socket.sent.at(-1)
  if (!(carried instanceof Uint8Array)) throw new Error("machine did not receive sealed bytes")
  expect(decodeChunk(carried)).toEqual({ id: opened.id, data: new Uint8Array([9, 8, 7]) })
  session.chunk(encodeChunk(opened.id, new Uint8Array([6, 5, 4])))
  expect(phoneBytes).toEqual([new Uint8Array([6, 5, 4])])
}

test("machine enrollment survives Durable Object reconstruction and carries sealed bytes", async () => {
  const storage = new DurableStorage()
  configureWorkerHomeFences(storage, "durable-object-v1", JSON.stringify({ version: 2, batchId: "known-legacy-enrollment", owners: [{ homeId: INSTALLATION_ID, generation: 0, secretDigest: await sha256Hex(HOME_SECRET) }] }))
  const first = createWorkerDoorState({
    storage,
    getWebSockets: () => [],
  }, {
    publicUrl: "https://relay.test",
    homeFenceMode: "durable-object-v1",
    report: () => {},
  })
  const homeSocket = new WorkerSocket()
  const home = first.core.homeOpened(homeSocket)
  await home.control(JSON.stringify({
    t: "auth",
    hostId: INSTALLATION_ID,
    secret: HOME_SECRET,
  } satisfies RelayControl))
  expect(helloFrom(homeSocket).origin).toBe(
    `https://relay.test/h/${INSTALLATION_ID}`,
  )

  const enrollment = await first.core.enrollMachine(new Request(
    `https://relay.test${RELAY_MACHINE_ENROLL_PATH}`,
    {
      method: "POST",
      headers: {
        authorization: `Tend-Home ${HOME_SECRET}`,
        "content-type": "application/json",
        "x-tend-home-generation": "0",
      },
      body: JSON.stringify({
        installationId: INSTALLATION_ID,
        machineRouteId: MACHINE_ROUTE_ID,
        generation: 0,
        secretDigest: await sha256Hex(MACHINE_SECRET),
      }),
    },
  ), "192.0.2.1")
  expect(enrollment.status).toBe(200)

  const malformedAttempt = (core: RelayCore) => core.enrollMachine(new Request(
    `https://relay.test${RELAY_MACHINE_ENROLL_PATH}`,
    {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "{",
    },
  ), "198.51.100.7")
  for (let attempt = 0; attempt < 10; attempt += 1) {
    expect((await malformedAttempt(first.core)).status).toBe(400)
  }
  first.core.stop()

  const reconstructed = createWorkerDoorState({
    storage,
    getWebSockets: () => [],
  }, {
    publicUrl: "https://relay.test",
    homeFenceMode: "durable-object-v1",
    report: () => {},
  })
  const machineSocket = new WorkerSocket()
  expect((await malformedAttempt(reconstructed.core)).status).toBe(429)
  const machine = reconstructed.core.homeOpened(machineSocket)
  await machine.control(JSON.stringify({
    t: "machine-auth",
    installationId: INSTALLATION_ID,
    machineRouteId: MACHINE_ROUTE_ID,
    generation: 0,
    secret: MACHINE_SECRET,
  } satisfies RelayControl))
  const hello = helloFrom(machineSocket)
  expect(hello.origin).toBe(
    `https://relay.test/i/${INSTALLATION_ID}/m/${MACHINE_ROUTE_ID}`,
  )

  await openSealedMachinePipe(
    reconstructed.core,
    machine,
    machineSocket,
    hello.origin,
  )

  reconstructed.core.stop()
})
