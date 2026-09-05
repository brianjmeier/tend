import { expect, test } from "bun:test"

import { encodeChunk, sha256Hex, type RelayControl } from "../../packages/protocol/src/frames"
import {
  RELAY_MACHINE_ENROLL_PATH,
  type HomeSession,
  type RelayCore,
} from "./relay-core"
import { createWorkerDoorState } from "./worker-door-state"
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

const within = async <T>(promise: Promise<T>, label: string): Promise<T> =>
  Promise.race([
    promise,
    Bun.sleep(250).then(() => {
      throw new Error(`${label} timed out`)
    }),
  ])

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

const answerOnePhoneRequest = async (
  core: RelayCore,
  session: HomeSession,
  socket: WorkerSocket,
  origin: string,
): Promise<Response> => {
  const request = new Request(`${origin}/v1/health`, {
    headers: { "sec-fetch-site": "same-origin" },
  })
  const route = core.routeOf(request)
  if (route === undefined) throw new Error("machine route was not recognized")
  const carrying = core.carry(request, route, "192.0.2.1")
  await Promise.resolve()
  const relayed = [...socket.sent].reverse().find(
    (control): control is Extract<RelayControl, { t: "req" }> =>
      !(control instanceof Uint8Array) && control.t === "req",
  )
  if (relayed === undefined) throw new Error("machine did not receive phone request")
  await within(session.control(JSON.stringify({
    t: "res",
    id: relayed.id,
    status: 200,
    headers: { "content-type": "text/plain" },
  } satisfies RelayControl)), "phone response head")
  session.chunk(encodeChunk(
    relayed.id,
    new TextEncoder().encode("devbox survived Worker reconstruction"),
  ))
  await within(session.control(JSON.stringify({
    t: "end",
    id: relayed.id,
  } satisfies RelayControl)), "phone response end")
  return within(carrying, "phone response")
}

test("machine enrollment survives Durable Object reconstruction and serves the phone", async () => {
  const storage = new DurableStorage()
  const first = createWorkerDoorState({
    storage,
    getWebSockets: () => [],
  }, {
    publicUrl: "https://relay.test",
    report: () => {},
  })
  const homeSocket = new WorkerSocket()
  const home = first.core.homeOpened(homeSocket)
  await within(home.control(JSON.stringify({
    t: "auth",
    hostId: INSTALLATION_ID,
    secret: HOME_SECRET,
  } satisfies RelayControl)), "home authentication")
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
    report: () => {},
  })
  const machineSocket = new WorkerSocket()
  expect((await malformedAttempt(reconstructed.core)).status).toBe(429)
  const machine = reconstructed.core.homeOpened(machineSocket)
  await within(machine.control(JSON.stringify({
    t: "machine-auth",
    installationId: INSTALLATION_ID,
    machineRouteId: MACHINE_ROUTE_ID,
    generation: 0,
    secret: MACHINE_SECRET,
  } satisfies RelayControl)), "machine authentication after reconstruction")
  const hello = helloFrom(machineSocket)
  expect(hello.origin).toBe(
    `https://relay.test/i/${INSTALLATION_ID}/m/${MACHINE_ROUTE_ID}`,
  )

  const response = await answerOnePhoneRequest(
    reconstructed.core,
    machine,
    machineSocket,
    hello.origin,
  )
  expect(response.status).toBe(200)
  expect(await response.text()).toBe("devbox survived Worker reconstruction")

  reconstructed.core.stop()
})
