import { testClock } from "../../packages/protocol/src/test-clock"
import { createDaemonRuntime } from "../daemon/src/runtime/daemon-runtime"
import { afterEach, expect, test } from "bun:test"
import { mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"

import {
  createMemoryMachineFenceRegistry,
  type MachineFence,
  type MachineFenceRegistry,
} from "./machine-fence"
import { createMemoryHomeFenceStore } from "./home-fence"
import { openSqliteHomeFenceStore } from "./home-fence-sqlite"
import { sha256Hex } from "../../packages/protocol/src/frames"
import { startRelay, type Relay } from "./relay"
import { createRelayCore } from "./relay-core"
import { startRelayProgram } from "./relay-program"
import { createLegacyHomeRelayLink, type HomeLink } from "../daemon/src/phone/home-link"
import { createMachineLink, type MachineLink } from "../daemon/src/phone/relay-link"

const ENROLL_PATH = "/_tend/v1/machine-enroll"
const INSTALLATION = "abcdefghijklmnopqrstuvwxyz"
const OTHER_INSTALLATION = "bcdefghijklmnopqrstuvwxyza"
const MACHINE_ROUTE = "cdefghijklmnopqrstuvwxyzab"
const HOME_SECRET = "home-secret-long-enough"
const OTHER_HOME_SECRET = "other-home-secret-long-enough"
const MACHINE_SECRET = "machine-secret-long-enough"
const trustedLegacyOwners = [{ homeId: INSTALLATION, generation: 0, secretDigest: new Bun.CryptoHasher("sha256").update(HOME_SECRET).digest("hex") }, { homeId: OTHER_INSTALLATION, generation: 0, secretDigest: new Bun.CryptoHasher("sha256").update(OTHER_HOME_SECRET).digest("hex") }]
const MACHINE_SECRET_DIGEST =
  "9dbed761530aa5498b196f28328604b18e06bf93d3fcfc51798bd0da8d733862"

const running: Array<Relay | HomeLink | MachineLink> = []
const temporaryDirectories: string[] = []
afterEach(async () => {
  for (const item of running.splice(0)) await item.stop()
  for (const directory of temporaryDirectories.splice(0)) {
    await rm(directory, { recursive: true, force: true })
  }
})

const until = async (condition: () => boolean): Promise<void> => {
  while (!condition()) await Bun.sleep(10)
  expect(condition()).toBe(true)
}

const relayWith = (
  machineFences: MachineFenceRegistry,
  machineEnrollment: Pick<MachineFenceRegistry, "enroll"> = machineFences,
): Relay => {
  const relay = startRelay({
    hostname: "127.0.0.1",
    port: 0,
    publicUrl: "https://relay.test",
    homeFences: createMemoryHomeFenceStore(trustedLegacyOwners),
    machineFences,
    machineEnrollment,
  })
  running.push(relay)
  return relay
}

const connectHome = async (
  relay: Relay,
  answer: (request: Request) => Promise<Response> = async () =>
    new Response(null, { status: 404 }),
  identity = { id: INSTALLATION, secret: HOME_SECRET },
): Promise<HomeLink> => {
  const home = createLegacyHomeRelayLink({ timers: testClock({ startsAt: 0 }).timers, now: testClock({ startsAt: 0 }).now,
    scope: fixtureScope(),
    relayUrl: `ws://127.0.0.1:${relay.port}/hosts`,
    identity,
    answer,
  })
  running.push(home)
  home.connect()
  await until(() => home.status().state === "connected")
  return home
}

test("two live homes on one relay cannot enroll machines for each other", async () => {
  const machineFences = createMemoryMachineFenceRegistry()
  const relay = relayWith(machineFences)
  await connectHome(relay)
  await connectHome(relay, undefined, { id: OTHER_INSTALLATION, secret: OTHER_HOME_SECRET })

  const other = enrollmentBody({ installationId: OTHER_INSTALLATION, secretDigest: await sha256Hex("other-machine-secret-long-enough") })
  expect((await enroll(relay, other)).status).toBe(401)
  expect((await enroll(relay, enrollmentBody(), { authorization: `Tend-Home ${OTHER_HOME_SECRET}` })).status).toBe(401)
  expect(await machineFences.authenticateExisting(other as MachineFence)).toEqual({ kind: "refused" })

  expect((await enroll(relay, enrollmentBody())).status).toBe(200)
  expect((await enroll(relay, other, { authorization: `Tend-Home ${OTHER_HOME_SECRET}` })).status).toBe(200)
  expect((await machineFences.authenticateExisting(other as MachineFence)).kind).toBe("accepted")
  expect((await machineFences.authenticateExisting({ ...other, installationId: INSTALLATION } as MachineFence)).kind).toBe("refused")
})

const enrollmentBody = (overrides: Record<string, unknown> = {}) => ({
  installationId: INSTALLATION,
  machineRouteId: MACHINE_ROUTE,
  generation: 0,
  secretDigest: MACHINE_SECRET_DIGEST,
  ...overrides,
})

const enroll = (
  relay: Relay,
  body: Record<string, unknown>,
  headers: Record<string, string> = {},
): Promise<Response> =>
  fetch(`${relay.url}${ENROLL_PATH}`, {
    method: "POST",
    headers: {
      authorization: `Tend-Home ${HOME_SECRET}`,
      "content-type": "application/json",
      "x-tend-home-generation": "0",
      ...headers,
    },
    body: JSON.stringify(body),
  })

const expectSealedMachineRoute = async (relay: Relay): Promise<void> => {
  const socket = new WebSocket(
    `ws://127.0.0.1:${relay.port}/i/${INSTALLATION}/m/${MACHINE_ROUTE}/pipe`,
  )
  const closed = new Promise<CloseEvent>((resolve) => {
    socket.addEventListener("close", resolve)
  })
  await new Promise<void>((resolve) => socket.addEventListener("open", () => resolve()))
  expect((await closed).code).toBe(4403)
}

test("an exact live home enrolls one idempotent machine that remains reachable after the home stops", async () => {
  const machineFences = createMemoryMachineFenceRegistry()
  const relay = relayWith(machineFences)
  const home = await connectHome(relay)

  const attempts = await Promise.all([
    enroll(relay, enrollmentBody()),
    enroll(relay, enrollmentBody()),
  ])
  for (const response of attempts) {
    expect(response.status).toBe(200)
    expect(response.headers.get("cache-control")).toBe("no-store")
    expect(await response.json()).toEqual({
      installationId: INSTALLATION,
      machineRouteId: MACHINE_ROUTE,
      generation: 0,
    })
  }

  await home.stop()
  await until(() => relay.connectedHomes().length === 0)

  const machine = createMachineLink({ timers: testClock({ startsAt: 0 }).timers, now: testClock({ startsAt: 0 }).now,
    scope: fixtureScope(),
    relayUrl: `ws://127.0.0.1:${relay.port}/hosts`,
    identity: {
      installationId: INSTALLATION,
      machineRouteId: MACHINE_ROUTE,
      generation: 0,
      secret: MACHINE_SECRET,
    },
    answer: async () => {
      throw new Error("the relay forwarded plaintext to the machine")
    },
  })
  running.push(machine)
  machine.connect()
  await until(() => machine.status().state === "connected")

  await expectSealedMachineRoute(relay)
})

test("an unconfigured relay program admits its home and refuses only machine enrollment", async () => {
  const relay = startRelayProgram({
    PORT: "0",
    TEND_RELAY_BIND: "127.0.0.1",
    TEND_RELAY_PUBLIC_URL: "https://relay.test",
  })
  running.push(relay)
  const home = await connectHome(relay, async () => Response.json({ owner: "local Mac" }))

  expect(home.status().state).toBe("connected")
  expect((await enroll(relay, enrollmentBody())).status).toBe(503)
})

test("a machine registry without durable home ownership keeps the machine door closed", async () => {
  const directory = await mkdtemp(join(tmpdir(), "tend-unfenced-machine-"))
  temporaryDirectories.push(directory)
  const relay = startRelayProgram({
    PORT: "0",
    TEND_RELAY_BIND: "127.0.0.1",
    TEND_RELAY_PUBLIC_URL: "https://relay.test",
    TEND_RELAY_MACHINE_FENCE_PATH: join(directory, "machine-fences.sqlite"),
  })
  running.push(relay)
  const home = await connectHome(relay)
  expect(home.status().relayDoors).toEqual(["hosts", "pipe"])
  expect((await enroll(relay, enrollmentBody())).status).toBe(503)
})

test("the configured relay program preserves an enrolled devbox across a full restart", async () => {
  const directory = await mkdtemp(join(tmpdir(), "tend-machine-enrollment-"))
  temporaryDirectories.push(directory)
  const environment = {
    PORT: "0",
    TEND_RELAY_BIND: "127.0.0.1",
    TEND_RELAY_PUBLIC_URL: "https://relay.test",
    TEND_RELAY_MACHINE_FENCE_PATH: join(directory, "machine-fences.sqlite"),
    TEND_RELAY_HOME_FENCE_PATH: join(directory, "home-fences.sqlite"),
  }
  const trustedHome = openSqliteHomeFenceStore(environment.TEND_RELAY_HOME_FENCE_PATH)
  await trustedHome.authenticateOrRegister(trustedLegacyOwners[0]!)
  trustedHome.close()
  const first = startRelayProgram(environment)
  running.push(first)
  const home = await connectHome(first)
  expect((await enroll(first, enrollmentBody())).status).toBe(200)

  await home.stop()
  running.splice(running.indexOf(home), 1)
  await first.stop()
  running.splice(running.indexOf(first), 1)

  const restarted = startRelayProgram(environment)
  running.push(restarted)
  const machine = createMachineLink({ timers: testClock({ startsAt: 0 }).timers, now: testClock({ startsAt: 0 }).now,
    scope: fixtureScope(),
    relayUrl: `ws://127.0.0.1:${restarted.port}/hosts`,
    identity: {
      installationId: INSTALLATION,
      machineRouteId: MACHINE_ROUTE,
      generation: 0,
      secret: MACHINE_SECRET,
    },
    answer: async () => {
      throw new Error("the relay forwarded plaintext after restart")
    },
  })
  running.push(machine)
  machine.connect()
  await until(() => machine.status().state === "connected")

  await expectSealedMachineRoute(restarted)
})

test("a departed installation cannot be reclaimed to enroll a foreign machine", async () => {
  const directory = await mkdtemp(join(tmpdir(), "tend-home-machine-fence-"))
  temporaryDirectories.push(directory)
  const trustedHome = openSqliteHomeFenceStore(join(directory, "home-fences.sqlite"))
  await trustedHome.authenticateOrRegister(trustedLegacyOwners[0]!)
  trustedHome.close()
  const relay = startRelayProgram({
    PORT: "0",
    TEND_RELAY_BIND: "127.0.0.1",
    TEND_RELAY_PUBLIC_URL: "https://relay.test",
    TEND_RELAY_MACHINE_FENCE_PATH: join(directory, "machine-fences.sqlite"),
    TEND_RELAY_HOME_FENCE_PATH: join(directory, "home-fences.sqlite"),
  })
  running.push(relay)
  const owner = await connectHome(relay)
  await owner.stop()
  running.splice(running.indexOf(owner), 1)
  await until(() => relay.connectedHomes().length === 0)

  const attacker = new WebSocket(`ws://127.0.0.1:${relay.port}/hosts`)
  const outcome = new Promise<"greeted" | "refused">((resolve) => {
    attacker.addEventListener("message", event => {
      if (JSON.parse(String(event.data)).t === "hello") resolve("greeted")
    })
    attacker.addEventListener("close", () => resolve("refused"))
  })
  await new Promise<void>(resolve => attacker.addEventListener("open", () => resolve()))
  attacker.send(JSON.stringify({ t: "auth", hostId: INSTALLATION, secret: "foreign-home-secret-long-enough" }))
  expect(await outcome).toBe("refused")
  const response = await enroll(relay, enrollmentBody({ machineRouteId: "defghijklmnopqrstuvwxyzabc" }), {
    authorization: "Tend-Home foreign-home-secret-long-enough",
  })
  expect(response.status).toBe(401)
  attacker.close()
})

test("invalid enrollment input and a departed home create no machine fence", async () => {
  const machineFences = createMemoryMachineFenceRegistry()
  const relay = relayWith(machineFences)
  const home = await connectHome(relay)

  for (const [name, body, headers, status] of [
    ["wrong home secret", enrollmentBody(), { authorization: "Tend-Home wrong-home-secret-long-enough" }, 401],
    ["wrong home generation", enrollmentBody(), { "x-tend-home-generation": "1" }, 401],
    ["another installation", enrollmentBody({ installationId: OTHER_INSTALLATION }), {}, 401],
    ["browser origin", enrollmentBody(), { origin: "https://attacker.test" }, 403],
    ["unknown key", enrollmentBody({ surprise: true }), {}, 400],
    ["nonzero machine generation", enrollmentBody({ generation: 1 }), {}, 400],
  ] as const) {
    const response = await enroll(relay, body, headers)
    expect(response.status, name).toBe(status)
  }

  const oversized = await enroll(
    relay,
    enrollmentBody({ secretDigest: "x".repeat(5_000) }),
  )
  expect(oversized.status).toBe(413)

  await home.stop()
  await until(() => relay.connectedHomes().length === 0)
  expect((await enroll(relay, enrollmentBody())).status).toBe(401)
  expect(
    await machineFences.authenticateExisting({
      installationId: INSTALLATION,
      machineRouteId: MACHINE_ROUTE,
      generation: 0,
      secretDigest: await sha256Hex(MACHINE_SECRET),
    }),
  ).toEqual({ kind: "refused" })
})

test("machine enrollment attempts are bounded per source address", async () => {
  const machineFences = createMemoryMachineFenceRegistry()
  const relay = relayWith(machineFences)
  await connectHome(relay)

  for (let attempt = 0; attempt < 10; attempt += 1) {
    expect(
      (
        await enroll(relay, enrollmentBody(), {
          authorization: "Tend-Home wrong-home-secret-long-enough",
        })
      ).status,
    ).toBe(401)
  }
  expect(
    (
      await enroll(relay, enrollmentBody(), {
        authorization: "Tend-Home wrong-home-secret-long-enough",
      })
    ).status,
  ).toBe(429)
})

test("malformed enrollment attempts consume the same source-address budget", async () => {
  const machineFences = createMemoryMachineFenceRegistry()
  const relay = relayWith(machineFences)
  await connectHome(relay)

  const malformedAttempt = () => fetch(`${relay.url}${ENROLL_PATH}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: "{",
  })
  for (let attempt = 0; attempt < 10; attempt += 1) {
    expect((await malformedAttempt()).status).toBe(400)
  }
  expect((await malformedAttempt()).status).toBe(429)
})

test("a live home cannot replace a standing machine secret", async () => {
  const machineFences = createMemoryMachineFenceRegistry()
  const standingSecret = "standing-machine-secret-long-enough"
  await machineFences.enroll({
    installationId: INSTALLATION,
    machineRouteId: MACHINE_ROUTE,
    generation: 0,
    secretDigest: await sha256Hex(standingSecret),
  })
  const relay = relayWith(machineFences)
  await connectHome(relay)

  const response = await enroll(relay, enrollmentBody())
  expect(response.status).toBe(409)
  const refusal = await response.text()
  expect(refusal).not.toContain(HOME_SECRET)
  expect(refusal).not.toContain(MACHINE_SECRET)
  expect(refusal).not.toContain(MACHINE_SECRET_DIGEST)
  expect(await machineFences.authenticateExisting({
    installationId: INSTALLATION,
    machineRouteId: MACHINE_ROUTE,
    generation: 0,
    secretDigest: await sha256Hex(standingSecret),
  })).toEqual({
    kind: "accepted",
    fence: {
      installationId: INSTALLATION,
      machineRouteId: MACHINE_ROUTE,
      generation: 0,
      secretDigest: await sha256Hex(standingSecret),
    },
  })
})

test("authorization stays admitted when the home disconnects during the durable write", async () => {
  const machineFences = createMemoryMachineFenceRegistry()
  let entered!: (candidate: MachineFence) => void
  const admitted = new Promise<MachineFence>((resolve) => {
    entered = resolve
  })
  let release!: () => void
  const held = new Promise<void>((resolve) => {
    release = resolve
  })
  const relay = relayWith(machineFences, {
    enroll: async (candidate) => {
      entered(candidate)
      await held
      return machineFences.enroll(candidate)
    },
  })
  const home = await connectHome(relay)

  const enrolling = enroll(relay, enrollmentBody())
  expect(await admitted).toEqual({
    installationId: INSTALLATION,
    machineRouteId: MACHINE_ROUTE,
    generation: 0,
    secretDigest: MACHINE_SECRET_DIGEST,
  })
  await home.stop()
  await until(() => relay.connectedHomes().length === 0)
  release()

  expect((await enrolling).status).toBe(200)
  expect(
    await machineFences.authenticateExisting({
      installationId: INSTALLATION,
      machineRouteId: MACHINE_ROUTE,
      generation: 0,
      secretDigest: MACHINE_SECRET_DIGEST,
    }),
  ).toEqual({
    kind: "accepted",
    fence: {
      installationId: INSTALLATION,
      machineRouteId: MACHINE_ROUTE,
      generation: 0,
      secretDigest: MACHINE_SECRET_DIGEST,
    },
  })
})

test("authority failures and dishonest accepted results fail closed without secrets", async () => {
  for (const machineEnrollment of [
    {
      enroll: async (): Promise<never> => {
        throw new Error("database details containing no product secret")
      },
    },
    {
      enroll: async () => ({
        kind: "accepted" as const,
        fence: {
          installationId: INSTALLATION,
          machineRouteId: "defghijklmnopqrstuvwxyzabc",
          generation: 0,
          secretDigest: MACHINE_SECRET_DIGEST,
        },
      }),
    },
  ]) {
    const relay = relayWith(createMemoryMachineFenceRegistry(), machineEnrollment)
    await connectHome(relay)
    const response = await enroll(relay, enrollmentBody())
    expect(response.status).toBe(503)
    const text = await response.text()
    expect(text).not.toContain(HOME_SECRET)
    expect(text).not.toContain(MACHINE_SECRET)
    expect(text).not.toContain(MACHINE_SECRET_DIGEST)
  }
})

test("the private endpoint denies browsers, preflight, wrong media, and a streamed oversize body", async () => {
  const machineFences = createMemoryMachineFenceRegistry()
  const relay = relayWith(machineFences)
  await connectHome(relay)

  const preflight = await fetch(`${relay.url}${ENROLL_PATH}`, {
    method: "OPTIONS",
    headers: { origin: "https://attacker.test" },
  })
  expect(preflight.status).toBe(403)
  expect(preflight.headers.get("access-control-allow-origin")).toBeNull()

  const method = await fetch(`${relay.url}${ENROLL_PATH}`)
  expect(method.status).toBe(405)
  expect(method.headers.get("allow")).toBe("POST")

  const nullOrigin = await enroll(relay, enrollmentBody(), { origin: "null" })
  expect(nullOrigin.status).toBe(403)
  expect(nullOrigin.headers.get("access-control-allow-origin")).toBeNull()

  const wrongMedia = await fetch(`${relay.url}${ENROLL_PATH}`, {
    method: "POST",
    headers: { "content-type": "text/plain" },
    body: "{}",
  })
  expect(wrongMedia.status).toBe(415)

  const core = createRelayCore({
    homeFences: createMemoryHomeFenceStore(trustedLegacyOwners),
    machineFences,
    machineEnrollment: machineFences,
  })
  let pulls = 0
  let cancelled = false
  const oversized = new Request(`https://relay.test${ENROLL_PATH}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: new ReadableStream<Uint8Array>({
      pull(controller) {
        pulls += 1
        if (pulls > 5) throw new Error("the relay read beyond its enrollment bound")
        controller.enqueue(new Uint8Array(1_024))
      },
      cancel: () => { cancelled = true },
    }, { highWaterMark: 0 }),
  })
  expect(await core.enrollMachine(oversized, "streamed-address")).toMatchObject({
    status: 413,
  })
  expect(pulls).toBe(5)
  expect(cancelled).toBe(true)
  core.stop()
})

const runtimes: ReturnType<typeof createDaemonRuntime>[] = []
afterEach(async () => { for (const runtime of runtimes.splice(0)) await runtime.dispose() })
const fixtureScope = () => { const runtime = createDaemonRuntime(); runtimes.push(runtime); return runtime.scope("services") }
