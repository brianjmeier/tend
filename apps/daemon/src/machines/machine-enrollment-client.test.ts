import { testRandom } from "../test-support/ids"
import { testIds } from "../test-support/ids"
import { testClock } from "../../../../packages/protocol/src/test-clock"
import { homeIdFromSecret } from "../../../../packages/protocol/src/home-id"
import { sha256Hex } from "../../../../packages/protocol/src/frames"
import { createDaemonRuntime } from "../runtime/daemon-runtime"
import { afterEach, expect, test } from "bun:test"

import { createMemoryMachineFenceRegistry } from "../../../relay/machine-fence"
import { createMemoryHomeFenceStore } from "../../../relay/home-fence"
import { startRelay, type Relay } from "../../../relay/relay"
import { createLegacyHomeRelayLink, type HomeLink } from "../phone/home-link"
import { createPhoneGateway, type PhoneGateway } from "../phone/phone-gateway"
import { openSealedLine, type SealSocket } from "../phone/seal-client"
import { enrollMachineEndpoint } from "./machine-enrollment-client"
import { createMachineLink, type MachineLink } from "../phone/relay-link"

const MACHINE_ROUTE = "bcdefghijklmnopqrstuvwxyza"
const HOME_SECRET = "0".repeat(64)
const INSTALLATION = await homeIdFromSecret(HOME_SECRET)
const MACHINE_SECRET = "1".repeat(64)
const running: Array<Relay | HomeLink | MachineLink | PhoneGateway> = []

afterEach(async () => {
  for (const item of running.splice(0)) await item.stop()
})

const until = async (condition: () => boolean): Promise<void> => {
  while (!condition()) await Bun.sleep(10)
  expect(condition()).toBe(true)
}

test("the live installation home enrolls the exact staged endpoint for Mac-off reconnect", async () => {
  const fences = createMemoryMachineFenceRegistry()
  const homes = createMemoryHomeFenceStore()
  expect(await homes.lookup(INSTALLATION)).toBeUndefined()
  const relay = startRelay({
    hostname: "127.0.0.1",
    port: 0,
    publicUrl: "https://relay.test",
    homeFences: homes,
    machineFences: fences,
    machineEnrollment: fences,
  })
  running.push(relay)
  const home = createLegacyHomeRelayLink({ timers: testClock({ startsAt: 0 }).timers, now: testClock({ startsAt: 0 }).now,
    scope: fixtureScope(),
    relayUrl: `ws://127.0.0.1:${relay.port}/hosts`,
    identity: { id: INSTALLATION, secret: HOME_SECRET },
    answer: async () => new Response(null, { status: 404 }),
  })
  running.push(home)
  home.connect()
  await until(() => home.status().state === "connected")
  expect(home.status().relayDoors).toContain("machine")
  expect(await homes.lookup(INSTALLATION)).toEqual({ homeId: INSTALLATION, generation: 0, secretDigest: await sha256Hex(HOME_SECRET) })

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
  const gateway = await createPhoneGateway({ lan: "on", now: testClock({ startsAt: 0 }).now, random: testRandom(0), randomId: testIds(0), timers: testClock({ startsAt: 0 }).timers,
    scope: fixtureScope(),
    placement: "relay-only",
    document: { load: async () => ({ enabled: true, port: 7420, devices: [] }), save: async () => {} },
  })
  running.push(gateway)
  await gateway.open({ health: () => Response.json({ owner: "devbox" }), wire: async () => new Response(null, { status: 404 }) })
  const machine = createMachineLink({ timers: testClock({ startsAt: 0 }).timers, now: testClock({ startsAt: 0 }).now,
    scope: fixtureScope(),
    relayUrl: `ws://127.0.0.1:${relay.port}/hosts`,
    identity: {
      installationId: INSTALLATION,
      machineRouteId: MACHINE_ROUTE,
      generation: 0,
      secret: MACHINE_SECRET,
    },
    answer: gateway.answerFromAway,
    openSealedPipe: gateway.openSealedPipe,
  })
  running.push(machine)
  machine.connect()
  await until(() => machine.status().state === "connected")
  const line = await openSealedLine({ timers: testClock({ startsAt: 0 }).timers,
    socket: new WebSocket(`ws://127.0.0.1:${relay.port}/i/${INSTALLATION}/m/${MACHINE_ROUTE}/pipe`) as unknown as SealSocket,
    fingerprint: gateway.status().fingerprint!,
  })
  try {
    const response = await line.fetch("/v1/health")
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ owner: "devbox" })
  } finally { line.close() }
})

const runtimes: ReturnType<typeof createDaemonRuntime>[] = []
afterEach(async () => { for (const runtime of runtimes.splice(0)) await runtime.dispose() })
const fixtureScope = () => { const runtime = createDaemonRuntime(); runtimes.push(runtime); return runtime.scope("services") }
