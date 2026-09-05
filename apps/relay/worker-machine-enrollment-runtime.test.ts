/** Actual Worker routing parity for the private enrollment control plane. */

import { afterAll, beforeAll, expect, test } from "bun:test"

import { sha256Hex } from "../../packages/protocol/src/frames"
import { RELAY_MACHINE_ENROLL_PATH } from "./relay-core"
import { LocalWorkerRuntime } from "./worker-test-runtime"
import { createHomeLink, type HomeLink } from "../daemon/src/phone/home-link"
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
})
const links: Array<HomeLink | MachineLink> = []

const until = async (condition: () => boolean, ms = 3_000): Promise<void> => {
  const deadline = Date.now() + ms
  while (!condition() && Date.now() < deadline) await Bun.sleep(10)
  expect(condition()).toBe(true)
}

beforeAll(async () => {
  await runtime.start()
}, 120_000)

afterAll(async () => {
  for (const link of links.splice(0)) await link.stop()
  await runtime.stop()
})

test("the Worker forwards home-authorized enrollment and then routes the machine", async () => {
  if (!runtime.isAvailable()) {
    console.warn(
      `[worker-machine-enrollment-runtime.test] skipped: ${runtime.unavailableReason()}`,
    )
    return
  }
  const relay = runtime.relay()
  const home = createHomeLink({
    relayUrl: `${relay.wsUrl}/hosts`,
    identity: { id: INSTALLATION_ID, secret: HOME_SECRET },
    answer: async () => new Response(null, { status: 404 }),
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
  const machine = createMachineLink({
    relayUrl: `${relay.wsUrl}/hosts`,
    identity: {
      installationId: INSTALLATION_ID,
      machineRouteId: MACHINE_ROUTE_ID,
      generation: 0,
      secret: MACHINE_SECRET,
    },
    answer: async () => Response.json({ owner: "Worker devbox" }),
  })
  links.push(machine)
  machine.connect()
  await until(() => machine.status().state === "connected")

  const response = await fetch(
    `${relay.url}/i/${INSTALLATION_ID}/m/${MACHINE_ROUTE_ID}/v1/health`,
    { headers: { "sec-fetch-site": "same-origin" } },
  )
  expect(response.status).toBe(200)
  expect(await response.json()).toEqual({ owner: "Worker devbox" })
})
