import { testClock } from "../../../../packages/protocol/src/test-clock"
import { createDaemonRuntime } from "../runtime/daemon-runtime"
import { afterEach, expect, test } from "bun:test"

import { createMemoryMachineFenceRegistry } from "../../../relay/machine-fence"
import { createMemoryHomeFenceStore } from "../../../relay/home-fence"
import { sha256Hex } from "../../../../packages/protocol/src/frames"
import { startRelay, type Relay } from "../../../relay/relay"
import { RELAY_LINK_HELLO_DEADLINE_MS, RELAY_LINK_LADDER_MS } from "../phone/relay-link"
import {
  createMachineLink,
  type LinkSocket,
  type MachineLink,
} from "../phone/relay-link"

const INSTALLATION = "bcdefghijklmnopqrstuvwxyza"
const MACHINE_ROUTE = "cdefghijklmnopqrstuvwxyzab"
const SECRET = "machine-a-secret-long-enough"

const running: Array<Relay | MachineLink> = []
afterEach(async () => {
  for (const item of running.splice(0)) await item.stop()
})

const until = async (condition: () => boolean): Promise<void> => {
  while (!condition()) await Bun.sleep(10)
  expect(condition()).toBe(true)
}

const manualTimers = () => {
  let time = 0
  const pending: Array<{ callback: () => void; ms: number; due: number }> = []
  return {
    timers: {
      setTimeout: (callback: () => void, ms: number) => {
        const entry = { callback, ms, due: time + ms }
        pending.push(entry)
        return entry
      },
      clearTimeout: (handle: unknown) => {
        const index = pending.indexOf(handle as (typeof pending)[number])
        if (index !== -1) pending.splice(index, 1)
      },
    },
    waits: () => pending.map((entry) => entry.ms),
    fire: () => {
      const entry = pending.shift()
      if (entry === undefined) return
      time = entry.due
      entry.callback()
    },
  }
}

const relaySocket = () => {
  const listeners: Record<string, Array<(event?: unknown) => void>> = {}
  const sent: Array<string | Uint8Array> = []
  const closedWith: Array<{ code: number; reason: string }> = []
  const socket: LinkSocket = {
    binaryType: "arraybuffer",
    readyState: 1,
    send: (data) => {
      sent.push(data)
    },
    close: (code, reason) => {
      closedWith.push({ code: code ?? 1000, reason: reason ?? "" })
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
    closedWith,
    emit: (type: string, event?: unknown) => {
      for (const listener of listeners[type] ?? []) listener(event)
    },
  }
}

test("a machine emits only its exact authentication frame after opening", async () => {
  const relay = relaySocket()
  const link = createMachineLink({ timers: testClock({ startsAt: 0 }).timers, now: testClock({ startsAt: 0 }).now,
    scope: fixtureScope(),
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

test("a machine redials when an open relay socket stops acknowledging liveness", () => {
  const clock = manualTimers()
  const relays = [relaySocket(), relaySocket()]
  let dialed = 0
  const link = createMachineLink({ now: testClock({ startsAt: 0 }).now,
    scope: fixtureScope(),
    identity: {
      installationId: INSTALLATION,
      machineRouteId: MACHINE_ROUTE,
      generation: 7,
      secret: SECRET,
    },
    answer: async () => new Response(null, { status: 404 }),
    dial: () => relays[dialed++]!.socket,
    timers: clock.timers,
  })

  link.connect()
  relays[0]!.emit("open")
  relays[0]!.emit("message", {
    data: JSON.stringify({
      t: "hello",
      origin: `https://relay.test/i/${INSTALLATION}/m/${MACHINE_ROUTE}`,
      base: `/i/${INSTALLATION}/m/${MACHINE_ROUTE}`,
    }),
  })
  expect(link.status().state).toBe("connected")

  expect(clock.waits()).toHaveLength(1)
  clock.fire()
  expect(JSON.parse(String(relays[0]!.sent.at(-1)))).toMatchObject({ t: "ping" })

  for (let missed = 1; missed < 4; missed += 1) {
    clock.fire()
    expect(link.status().state).toBe("connected")
    expect(link.status().connection).toEqual({ kind: "heartbeat-missed", missed, of: 4 })
    expect(relays[0]!.sent.filter((frame) => String(frame).includes('"ping"'))).toHaveLength(missed + 1)
  }
  clock.fire()
  expect(link.status().state).toBe("failed")
  expect(link.status().connection).toEqual({ kind: "reconnect-failed", attempt: 1, reason: "deadline" })
  expect(relays[0]!.socket.readyState).toBe(1)

  clock.fire()
  expect(dialed).toBe(2)
  expect(link.status().connection).toEqual({ kind: "reconnecting", attempt: 2, reason: "deadline" })
  void link.stop()
})

test("a relay that never greets is refused under the hello deadline and redialled", () => {
  const clock = manualTimers()
  const relays = [relaySocket(), relaySocket()]
  let dialed = 0
  const link = createMachineLink({ now: testClock({ startsAt: 0 }).now,
    scope: fixtureScope(),
    identity: { installationId: INSTALLATION, machineRouteId: MACHINE_ROUTE, generation: 7, secret: SECRET },
    answer: async () => new Response(null, { status: 404 }),
    dial: () => relays[dialed++]!.socket,
    timers: clock.timers,
  })
  link.connect()
  relays[0]!.emit("open")
  expect(link.status().connection).toEqual({ kind: "reconnecting", attempt: 1 })
  expect(clock.waits()).toEqual([RELAY_LINK_HELLO_DEADLINE_MS])
  clock.fire()
  expect(link.status().state).toBe("failed")
  expect(link.status().detail).toBe("the relay did not greet in time")
  expect(relays[0]!.closedWith).toEqual([{ code: 4408, reason: "the relay did not greet in time" }])
  expect(link.status().connection).toEqual({ kind: "reconnect-failed", attempt: 1, reason: "deadline" })
  expect(clock.waits()).toEqual([RELAY_LINK_LADDER_MS[0]])
  clock.fire()
  expect(dialed).toBe(2)
  void link.stop()
})

test("a refusal is terminal: the link reads exhausted and does not redial until asked again", () => {
  const clock = manualTimers()
  const relays = [relaySocket(), relaySocket()]
  let dialed = 0
  const link = createMachineLink({ now: testClock({ startsAt: 0 }).now,
    scope: fixtureScope(),
    identity: { installationId: INSTALLATION, machineRouteId: MACHINE_ROUTE, generation: 7, secret: SECRET },
    answer: async () => new Response(null, { status: 404 }),
    dial: () => relays[dialed++]!.socket,
    timers: clock.timers,
  })
  link.connect()
  relays[0]!.emit("open")
  relays[0]!.emit("message", { data: JSON.stringify({ t: "refused", reason: "machine ownership rotated" }) })
  relays[0]!.socket.close(4403, "rotated")
  expect(link.status().state).toBe("failed")
  expect(link.status().detail).toBe("machine ownership rotated")
  expect(link.status().connection).toEqual({ kind: "exhausted", attempts: 1 })
  expect(clock.waits()).toEqual([])
  link.rearm()
  expect(dialed).toBe(1)
  link.connect()
  expect(dialed).toBe(2)
  void link.stop()
})

test("a re-arm cuts the redial pause, and probes a connected link at once", () => {
  const clock = manualTimers()
  const relays = [relaySocket(), relaySocket()]
  let dialed = 0
  const link = createMachineLink({ now: testClock({ startsAt: 0 }).now,
    scope: fixtureScope(),
    identity: { installationId: INSTALLATION, machineRouteId: MACHINE_ROUTE, generation: 7, secret: SECRET },
    answer: async () => new Response(null, { status: 404 }),
    dial: () => relays[dialed++]!.socket,
    timers: clock.timers,
  })
  link.connect()
  relays[0]!.emit("open")
  relays[0]!.socket.close(1006, "")
  expect(link.status().state).toBe("failed")
  expect(clock.waits()).toEqual([RELAY_LINK_LADDER_MS[0]])
  link.rearm()
  expect(dialed).toBe(2)
  expect(link.status().connection).toEqual({ kind: "reconnecting", attempt: 1, reason: "transport" })
  relays[1]!.emit("open")
  relays[1]!.emit("message", {
    data: JSON.stringify({ t: "hello", origin: `https://relay.test/i/${INSTALLATION}/m/${MACHINE_ROUTE}`, base: `/i/${INSTALLATION}/m/${MACHINE_ROUTE}` }),
  })
  expect(link.status().connection).toEqual({ kind: "connected" })
  const pingsBefore = relays[1]!.sent.filter((frame) => String(frame).includes('"ping"')).length
  link.rearm()
  expect(relays[1]!.sent.filter((frame) => String(frame).includes('"ping"')).length).toBe(pingsBefore + 1)
  void link.stop()
})

test("a machine keeps its relay route when liveness is acknowledged", () => {
  const clock = manualTimers()
  const relay = relaySocket()
  let dialed = 0
  const link = createMachineLink({ now: testClock({ startsAt: 0 }).now,
    scope: fixtureScope(),
    identity: {
      installationId: INSTALLATION,
      machineRouteId: MACHINE_ROUTE,
      generation: 7,
      secret: SECRET,
    },
    answer: async () => new Response(null, { status: 404 }),
    dial: () => {
      dialed += 1
      return relay.socket
    },
    timers: clock.timers,
  })

  link.connect()
  relay.emit("open")
  relay.emit("message", {
    data: JSON.stringify({
      t: "hello",
      origin: `https://relay.test/i/${INSTALLATION}/m/${MACHINE_ROUTE}`,
      base: `/i/${INSTALLATION}/m/${MACHINE_ROUTE}`,
    }),
  })

  clock.fire()
  const ping = JSON.parse(String(relay.sent.at(-1)))
  expect(ping).toMatchObject({ t: "ping", nonce: expect.any(Number) })
  relay.emit("message", { data: JSON.stringify({ t: "pong", nonce: ping.nonce }) })

  expect(link.status().state).toBe("connected")
  expect(clock.waits()).toHaveLength(1)
  clock.fire()
  expect(JSON.parse(String(relay.sent.at(-1)))).toMatchObject({ t: "ping" })
  expect(dialed).toBe(1)
  void link.stop()
})

const machinePipeClose = async (relay: Relay): Promise<CloseEvent> => {
  const socket = new WebSocket(
    `ws://127.0.0.1:${relay.port}/i/${INSTALLATION}/m/${MACHINE_ROUTE}/pipe`,
  )
  const closed = new Promise<CloseEvent>((resolve) => {
    socket.addEventListener("close", resolve)
  })
  await new Promise<void>((resolve) => socket.addEventListener("open", () => resolve()))
  return closed
}

const realMachineLink = (relay: Relay, secret: string): MachineLink => {
  const link = createMachineLink({ timers: testClock({ startsAt: 0 }).timers, now: testClock({ startsAt: 0 }).now,
    scope: fixtureScope(),
    relayUrl: `ws://127.0.0.1:${relay.port}/hosts`,
    identity: {
      installationId: INSTALLATION,
      machineRouteId: MACHINE_ROUTE,
      generation: 0,
      secret,
    },
    answer: async () => {
      throw new Error("the relay forwarded plaintext to the machine")
    },
  })
  running.push(link)
  link.connect()
  return link
}

test("a pre-enrolled machine owns its sealed relay route", async () => {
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
    homeFences: createMemoryHomeFenceStore(),
    machineFences,
  })
  running.push(relay)
  const link = realMachineLink(relay, SECRET)
  await until(() => link.status().state === "connected")
  expect((await machinePipeClose(relay)).code).toBe(4403)
})

test("an unenrolled machine never owns a sealed relay route", async () => {
  const relay = startRelay({
    hostname: "127.0.0.1",
    port: 0,
    homeFences: createMemoryHomeFenceStore(),
    machineFences: createMemoryMachineFenceRegistry(),
  })
  running.push(relay)
  const link = realMachineLink(relay, SECRET)
  await until(() => link.status().state === "failed")
  expect((await machinePipeClose(relay)).code).toBe(4502)
})

test("a wrong secret cannot claim an existing machine's sealed route", async () => {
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
    homeFences: createMemoryHomeFenceStore(),
    machineFences,
  })
  running.push(relay)
  const link = realMachineLink(relay, "wrong-machine-secret-long-enough")
  await until(() => link.status().state === "failed")
  expect((await machinePipeClose(relay)).code).toBe(4502)
})

test("a pipe opened on a machine's route is refused: this door has no key", async () => {
  const relay = relaySocket()
  const link = createMachineLink({ timers: testClock({ startsAt: 0 }).timers, now: testClock({ startsAt: 0 }).now,
    scope: fixtureScope(),
    identity: {
      installationId: INSTALLATION,
      machineRouteId: MACHINE_ROUTE,
      generation: 7,
      secret: SECRET,
    },
    answer: async () => new Response(null, { status: 404 }),
    dial: () => relay.socket,
  })
  running.push(link)

  link.connect()
  relay.emit("open")
  relay.emit("message", {
    data: JSON.stringify({
      t: "hello",
      origin: `https://relay.test/i/${INSTALLATION}/m/${MACHINE_ROUTE}`,
      base: `/i/${INSTALLATION}/m/${MACHINE_ROUTE}`,
    }),
  })
  relay.emit("message", { data: JSON.stringify({ t: "pipe-open", id: 3 }) })
  expect(relay.sent.map(String).map((text) => JSON.parse(text)).at(-1)).toEqual({
    t: "pipe-close",
    id: 3,
    code: 4403,
    reason: "this door has no key",
  })
  expect(link.pipes).toBe(0)
})

test("a machine delegates sealed pipe creation to the gateway and joins it on disconnect", async () => {
  const relay = relaySocket()
  let opened = 0
  let closed = 0
  const received: Uint8Array[] = []
  const link = createMachineLink({ timers: testClock({ startsAt: 0 }).timers, now: testClock({ startsAt: 0 }).now,
    scope: fixtureScope(),
    identity: { installationId: INSTALLATION, machineRouteId: MACHINE_ROUTE, generation: 0, secret: SECRET },
    answer: async () => { throw new Error("plaintext reached the machine") },
    openSealedPipe: (carrier) => {
      opened += 1
      expect(carrier.headers).toEqual({ "x-forwarded-proto": "https", "x-forwarded-host": "relay.test" })
      return { receive: bytes => received.push(bytes), close: async () => { closed += 1 }, sealed: true }
    },
    dial: () => relay.socket,
  })
  link.connect()
  relay.emit("open")
  relay.emit("message", { data: JSON.stringify({ t: "hello", origin: `https://relay.test/i/${INSTALLATION}/m/${MACHINE_ROUTE}`, base: `/i/${INSTALLATION}/m/${MACHINE_ROUTE}` }) })
  relay.emit("message", { data: JSON.stringify({ t: "pipe-open", id: 3 }) })
  expect(opened).toBe(1)
  expect(link.pipes).toBe(1)
  await link.stop()
  expect(closed).toBe(1)
  expect(link.pipes).toBe(0)
})

test("synchronous gateway refusals retain no pipe ids and cannot close a replacement", async () => {
  const relay = relaySocket()
  let refuse = true, retired = 0
  const closers: Array<(code: number, reason: string) => void> = []
  const link = createMachineLink({ timers: testClock({ startsAt: 0 }).timers, now: testClock({ startsAt: 0 }).now,
    scope: fixtureScope(),
    identity: { installationId: INSTALLATION, machineRouteId: MACHINE_ROUTE, generation: 0, secret: SECRET },
    answer: async () => { throw new Error("plaintext reached the machine") },
    openSealedPipe: carrier => {
      closers.push(carrier.close)
      if (refuse) carrier.close(1001, "gateway unavailable")
      return { receive() {}, close: async () => { retired++ }, sealed: false }
    },
    dial: () => relay.socket,
  })
  link.connect()
  relay.emit("open")
  relay.emit("message", { data: JSON.stringify({ t: "hello", origin: `https://relay.test/i/${INSTALLATION}/m/${MACHINE_ROUTE}`, base: `/i/${INSTALLATION}/m/${MACHINE_ROUTE}` }) })
  const open = (id: number) => relay.emit("message", { data: JSON.stringify({ t: "pipe-open", id }) })
  for (let id = 0; id < 100; id++) { open(id); expect(link.pipes).toBe(0) }
  const refusedClose = closers[3]!
  refuse = false
  open(3)
  const oldClose = closers.at(-1)!
  expect(link.pipes).toBe(1)
  refuse = true
  open(3)
  expect(link.pipes).toBe(0)
  expect(retired).toBe(1)
  refuse = false
  open(3)
  expect(link.pipes).toBe(1)
  const frames = relay.sent.length
  oldClose(1001, "late predecessor close")
  refusedClose(1001, "late refused predecessor close")
  expect(link.pipes).toBe(1)
  expect(relay.sent).toHaveLength(frames)
  await link.stop()
  expect(retired).toBe(2)
})

const runtimes: ReturnType<typeof createDaemonRuntime>[] = []
afterEach(async () => { for (const runtime of runtimes.splice(0)) await runtime.dispose() })
const fixtureScope = () => { const runtime = createDaemonRuntime(); runtimes.push(runtime); return runtime.scope("services") }
