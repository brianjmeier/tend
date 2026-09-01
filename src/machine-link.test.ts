/**
 * A pre-enrolled devbox reaches its own relay route without borrowing the
 * Mac's legacy home identity or opening an inbound listener.
 */
import { afterEach, expect, test } from "bun:test"

import { createMemoryMachineFenceRegistry } from "../relay/machine-fence"
import { sha256Hex } from "../relay/frames"
import { startRelay, type Relay } from "../relay/relay"
import {
  createMachineLink,
  type LinkSocket,
  type MachineLink,
} from "./relay-link"

const INSTALLATION = "bcdefghijklmnopqrstuvwxyza"
const MACHINE_ROUTE = "cdefghijklmnopqrstuvwxyzab"
const SECRET = "machine-a-secret-long-enough"

const running: Array<Relay | MachineLink> = []
afterEach(async () => {
  for (const item of running.splice(0)) await item.stop()
})

const until = async (condition: () => boolean, ms = 3_000): Promise<void> => {
  const deadline = Date.now() + ms
  while (!condition() && Date.now() < deadline) await Bun.sleep(10)
  expect(condition()).toBe(true)
}

const relaySocket = () => {
  const listeners: Record<string, Array<(event?: unknown) => void>> = {}
  const sent: Array<string | Uint8Array> = []
  const socket: LinkSocket = {
    binaryType: "arraybuffer",
    readyState: 1,
    send: (data) => {
      sent.push(data)
    },
    close: (code, reason) => {
      for (const listener of listeners.close ?? []) {
        listener({ code: code ?? 1000, reason: reason ?? "" })
      }
    },
    addEventListener: (type, listener) => {
      ;(listeners[type] ??= []).push(listener as (event?: unknown) => void)
    },
  }
  return {
    socket,
    sent,
    emit: (type: string, event?: unknown) => {
      for (const listener of listeners[type] ?? []) listener(event)
    },
  }
}

test("a machine emits only its exact authentication frame after opening", async () => {
  const relay = relaySocket()
  const link = createMachineLink({
    identity: {
      installationId: INSTALLATION,
      machineRouteId: MACHINE_ROUTE,
      generation: 7,
      secret: SECRET,
    },
    answer: async () => new Response(null, { status: 404 }),
    dial: () => relay.socket,
  })

  link.connect()
  relay.emit("open")
  expect(relay.sent.map(String).map((text) => JSON.parse(text))).toEqual([
    {
      t: "machine-auth",
      installationId: INSTALLATION,
      machineRouteId: MACHINE_ROUTE,
      generation: 7,
      secret: SECRET,
    },
  ])
  relay.emit("message", {
    data: JSON.stringify({
      t: "hello",
      origin: `https://relay.test/i/${INSTALLATION}/m/${MACHINE_ROUTE}`,
      base: `/i/${INSTALLATION}/m/${MACHINE_ROUTE}`,
    }),
  })
  expect(relay.sent).toHaveLength(1)
  await link.stop()
})

test("a pre-enrolled machine streams its daemon route straight through the relay", async () => {
  const machineFences = createMemoryMachineFenceRegistry()
  await machineFences.enroll({
    installationId: INSTALLATION,
    machineRouteId: MACHINE_ROUTE,
    generation: 0,
    secretDigest: await sha256Hex(SECRET),
  })
  const relay = startRelay({
    hostname: "127.0.0.1",
    port: 0,
    publicUrl: "https://relay.test",
    machineFences,
  })
  running.push(relay)

  const seen: Request[] = []
  const link = createMachineLink({
    relayUrl: `ws://127.0.0.1:${relay.port}/hosts`,
    identity: {
      installationId: INSTALLATION,
      machineRouteId: MACHINE_ROUTE,
      generation: 0,
      secret: SECRET,
    },
    answer: async (request) => {
      /* The carrier test supplies a fake lower door. Production may connect
         this only through the audience-scoped machine-device door. */
      seen.push(request)
      const encoder = new TextEncoder()
      return new Response(
        new ReadableStream<Uint8Array>({
          start(controller) {
            controller.enqueue(encoder.encode('{"type":"hello"}\n'))
            controller.enqueue(encoder.encode('{"owner":"devbox"}\n'))
            controller.close()
          },
        }),
        { headers: { "content-type": "application/x-ndjson" } },
      )
    },
  })
  running.push(link)

  link.connect()
  await until(() => link.status().state === "connected")
  expect(link.status().url).toBe(
    `https://relay.test/i/${INSTALLATION}/m/${MACHINE_ROUTE}`,
  )

  const response = await fetch(
    `${relay.url}/i/${INSTALLATION}/m/${MACHINE_ROUTE}/v1/board/stream`,
    { headers: { "sec-fetch-site": "same-origin" } },
  )
  expect(response.status).toBe(200)
  expect(response.headers.get("content-type")).toBe("application/x-ndjson")
  expect(await response.text()).toBe(
    '{"type":"hello"}\n{"owner":"devbox"}\n',
  )
  expect(new URL(seen[0]!.url).pathname).toBe("/v1/board/stream")
  expect(seen[0]!.headers.get("x-tend-base")).toBe(
    `/i/${INSTALLATION}/m/${MACHINE_ROUTE}`,
  )
})

test("an unenrolled machine never becomes routable", async () => {
  const relay = startRelay({
    hostname: "127.0.0.1",
    port: 0,
    publicUrl: "https://relay.test",
    machineFences: createMemoryMachineFenceRegistry(),
  })
  running.push(relay)
  const link = createMachineLink({
    relayUrl: `ws://127.0.0.1:${relay.port}/hosts`,
    identity: {
      installationId: INSTALLATION,
      machineRouteId: MACHINE_ROUTE,
      generation: 0,
      secret: SECRET,
    },
    answer: async () => Response.json({ unsafe: true }),
  })
  running.push(link)

  link.connect()
  await until(() => link.status().state === "failed")
  const response = await fetch(
    `${relay.url}/i/${INSTALLATION}/m/${MACHINE_ROUTE}/v1/health`,
    { headers: { "sec-fetch-site": "same-origin" } },
  )
  expect(response.status).toBe(502)
})

test("a wrong secret cannot claim an existing machine fence", async () => {
  const machineFences = createMemoryMachineFenceRegistry()
  await machineFences.enroll({
    installationId: INSTALLATION,
    machineRouteId: MACHINE_ROUTE,
    generation: 0,
    secretDigest: await sha256Hex(SECRET),
  })
  const relay = startRelay({
    hostname: "127.0.0.1",
    port: 0,
    publicUrl: "https://relay.test",
    machineFences,
  })
  running.push(relay)
  const link = createMachineLink({
    relayUrl: `ws://127.0.0.1:${relay.port}/hosts`,
    identity: {
      installationId: INSTALLATION,
      machineRouteId: MACHINE_ROUTE,
      generation: 0,
      secret: "wrong-machine-secret-long-enough",
    },
    answer: async () => Response.json({ unsafe: true }),
  })
  running.push(link)

  link.connect()
  await until(() => link.status().state === "failed")
  const response = await fetch(
    `${relay.url}/i/${INSTALLATION}/m/${MACHINE_ROUTE}/v1/health`,
    { headers: { "sec-fetch-site": "same-origin" } },
  )
  expect(response.status).toBe(502)
})
