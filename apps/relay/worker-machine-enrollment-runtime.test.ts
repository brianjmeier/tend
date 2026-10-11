import { testClock } from "../../packages/protocol/src/test-clock"
import { afterEach } from "bun:test"
import { createDaemonRuntime } from "../daemon/src/runtime/daemon-runtime"

import { afterAll, beforeAll, expect, test } from "bun:test"

import { join } from "node:path"

import { sha256Hex } from "../../packages/protocol/src/frames"
import { RELAY_MACHINE_ENROLL_PATH } from "./relay-core"
import { LocalWorkerRuntime } from "./worker-test-runtime"
import { createLegacyHomeRelayLink, type HomeLink } from "../daemon/src/phone/home-link"
import { createMachineLink, type MachineLink } from "../daemon/src/phone/relay-link"

const INSTALLATION_ID = "abcdefghijklmnopqrstuvwxyz"
const MACHINE_ROUTE_ID = "cdefghijklmnopqrstuvwxyzab"
const HOME_SECRET = "home-secret-long-enough"
const MACHINE_SECRET = "machine-secret-long-enough"

const runtime = new LocalWorkerRuntime({
  port: 18789,
  persistenceLabel: "tend-worker-machine-enrollment",
  publicUrl: "https://relay.test",
  homes: [INSTALLATION_ID],
  variables: { TEND_RELAY_HOME_FENCES: "durable-object-v1", TEND_RELAY_HOME_FENCE_MIGRATION: JSON.stringify({ version: 2, batchId: "known-legacy-enrollment", owners: [{ homeId: INSTALLATION_ID, generation: 0, secretDigest: await sha256Hex(HOME_SECRET) }] }) },
})
const links: Array<HomeLink | MachineLink> = []

const until = async (condition: () => boolean): Promise<void> => {
  while (!condition()) await Bun.sleep(10)
  expect(condition()).toBe(true)
}

const wrangler = Bun.which("wrangler", {
  PATH: [join(import.meta.dir, "node_modules/.bin"), join(import.meta.dir, "../../node_modules/.bin"), process.env.PATH].filter(Boolean).join(":"),
})
if (wrangler === null) {
  console.warn("[worker-machine-enrollment-runtime.test] skipped: local Wrangler is not installed")
}
beforeAll(async () => {
  if (wrangler === null) return
  await runtime.start()
  if (!runtime.isAvailable()) throw new Error(runtime.unavailableReason() ?? "Local Worker runtime did not start")
}, 120_000)

afterAll(async () => {
  for (const link of links.splice(0)) await link.stop()
  await runtime.stop()
})

test.skipIf(wrangler === null)("the Worker enrolls through the home and opens the machine's sealed pipe", async () => {
  const relay = runtime.relay()
  const home = createLegacyHomeRelayLink({ timers: testClock({ startsAt: 0 }).timers, now: testClock({ startsAt: 0 }).now,
    scope: fixtureScope(),
    relayUrl: `${relay.wsUrl}/hosts`,
    identity: { id: INSTALLATION_ID, secret: HOME_SECRET },
    answer: async () => {
      throw new Error("the Worker forwarded plaintext to the home")
    },
  })
  links.push(home)
  home.connect()
  await until(() => home.status().state === "connected")

  const enrolled = await fetch(`${relay.url}${RELAY_MACHINE_ENROLL_PATH}`, {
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
  })
  expect(enrolled.status).toBe(200)
  expect(await enrolled.json()).toEqual({
    installationId: INSTALLATION_ID,
    machineRouteId: MACHINE_ROUTE_ID,
    generation: 0,
  })

  await home.stop()
  links.splice(links.indexOf(home), 1)
  const machine = createMachineLink({ timers: testClock({ startsAt: 0 }).timers, now: testClock({ startsAt: 0 }).now,
    scope: fixtureScope(),
    relayUrl: `${relay.wsUrl}/hosts`,
    identity: {
      installationId: INSTALLATION_ID,
      machineRouteId: MACHINE_ROUTE_ID,
      generation: 0,
      secret: MACHINE_SECRET,
    },
    answer: async () => {
      throw new Error("the Worker forwarded plaintext to the machine")
    },
  })
  links.push(machine)
  machine.connect()
  await until(() => machine.status().state === "connected")

  const socket = new WebSocket(
    `${relay.wsUrl}/i/${INSTALLATION_ID}/m/${MACHINE_ROUTE_ID}/pipe`,
  )
  const closed = new Promise<CloseEvent>((resolve) => socket.addEventListener("close", resolve))
  await new Promise<void>((resolve) => socket.addEventListener("open", () => resolve()))
  expect((await closed).code).toBe(4403)
})

const runtimes: ReturnType<typeof createDaemonRuntime>[] = []
afterEach(async () => { for (const runtime of runtimes.splice(0)) await runtime.dispose() })
const fixtureScope = () => { const runtime = createDaemonRuntime(); runtimes.push(runtime); return runtime.scope("services") }
