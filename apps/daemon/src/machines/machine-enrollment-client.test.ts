import { createDaemonRuntime } from "../runtime/daemon-runtime"
import { afterEach, expect, test } from "bun:test"

import { createMemoryMachineFenceRegistry } from "../../../relay/machine-fence"
import { startRelay, type Relay } from "../../../relay/relay"
import { createHomeLink, type HomeLink } from "../phone/home-link"
import { enrollMachineEndpoint } from "./machine-enrollment-client"
import { createMachineLink, type MachineLink } from "../phone/relay-link"

const INSTALLATION = "abcdefghijklmnopqrstuvwxyz"
const MACHINE_ROUTE = "bcdefghijklmnopqrstuvwxyza"
const HOME_SECRET = "0".repeat(64)
const MACHINE_SECRET = "1".repeat(64)
const running: Array<Relay | HomeLink | MachineLink> = []

afterEach(async () => {
  for (const item of running.splice(0)) await item.stop()
})

const until = async (condition: () => boolean): Promise<void> => {
  const deadline = Date.now() + 3_000
  while (!condition() && Date.now() < deadline) await Bun.sleep(10)
  expect(condition()).toBe(true)
}

test("the live installation home enrolls the exact staged endpoint for Mac-off reconnect", async () => {
  const fences = createMemoryMachineFenceRegistry()
  const relay = startRelay({
    hostname: "127.0.0.1",
    port: 0,
    publicUrl: "https://relay.test",
    machineFences: fences,
    machineEnrollment: fences,
  })
  running.push(relay)
  const home = createHomeLink({
    scope: fixtureScope(),
    relayUrl: `ws://127.0.0.1:${relay.port}/hosts`,
    identity: { id: INSTALLATION, secret: HOME_SECRET },
    answer: async () => new Response(null, { status: 404 }),
  })
  running.push(home)
  home.connect()
  await until(() => home.status().state === "connected")

  const receipt = await enrollMachineEndpoint({
    relayUrl: `ws://127.0.0.1:${relay.port}/hosts`,
    home: { id: INSTALLATION, secret: HOME_SECRET, generation: 0 },
    intent: {
      machineId: "brian@dev.internal",
      installationId: INSTALLATION,
      machineRouteId: MACHINE_ROUTE,
      generation: 0,
      secret: MACHINE_SECRET,
      enrolled: false,
    },
  })
  expect(receipt).toEqual({
    installationId: INSTALLATION,
    machineRouteId: MACHINE_ROUTE,
    generation: 0,
  })

  await home.stop()
  const machine = createMachineLink({
    scope: fixtureScope(),
    relayUrl: `ws://127.0.0.1:${relay.port}/hosts`,
    identity: {
      installationId: INSTALLATION,
      machineRouteId: MACHINE_ROUTE,
      generation: 0,
      secret: MACHINE_SECRET,
    },
    answer: async () => Response.json({ owner: "devbox" }),
  })
  running.push(machine)
  machine.connect()
  await until(() => machine.status().state === "connected")
  const response = await fetch(
    `${relay.url}/i/${INSTALLATION}/m/${MACHINE_ROUTE}/v1/health`,
    { headers: { "sec-fetch-site": "same-origin" } },
  )
  expect(response.status).toBe(200)
  expect(await response.json()).toEqual({ owner: "devbox" })
})

const runtimes: ReturnType<typeof createDaemonRuntime>[] = []
afterEach(async () => { for (const runtime of runtimes.splice(0)) await runtime.dispose() })
const fixtureScope = () => { const runtime = createDaemonRuntime(); runtimes.push(runtime); return runtime.scope("services") }
