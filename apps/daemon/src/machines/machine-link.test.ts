import { testClock } from "../../../../packages/protocol/src/test-clock"
import { realClock } from "../../../../packages/protocol/src/timers"
import { createDaemonRuntime } from "../runtime/daemon-runtime"
import type { Timers } from "../runtime/timers"
import { afterEach, expect, test } from "bun:test"

import { startRelay, type Relay } from "../../../relay/relay"
import { RELAY_LINK_HELLO_DEADLINE_MS, RELAY_LINK_LADDER_MS, createRouteLink, type LinkSocket, type RelayLink } from "../phone/relay-link"
import { mintRelayKey, routeIdOf, ROUTE_ENDPOINT_AWAY_CODE } from "../../../../packages/protocol/src/route-relay-wire"
import { openSealedLine, type SealSocket } from "../phone/seal-client"
import { mintSealKey, sealFingerprint } from "../phone/seal"
import { SEAL_REFUSED_CODE } from "../phone/sealed-door"
import { dialWebSocket } from "../phone/relay-link"

const running: Array<Relay | RelayLink> = []
const runtimes: ReturnType<typeof createDaemonRuntime>[] = []
afterEach(async () => {
  for (const item of running.splice(0)) await item.stop()
  for (const runtime of runtimes.splice(0)) await runtime.dispose()
})

const fixtureScope = () => { const runtime = createDaemonRuntime(); runtimes.push(runtime); return runtime.scope("services") }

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
    now: () => time,
    waits: () => pending.map((entry) => entry.ms),
    fire: () => {
      const entry = pending.shift()
      if (entry === undefined) return
      time = entry.due
      entry.callback()
    },
  }
}

const routeRelaySocket = (options: { origin?: string; base?: string; version?: string; doors?: readonly string[] } = {}) => {
  const listeners: Record<string, Array<(event?: unknown) => void>> = {}
  const sent: Array<string | Uint8Array> = []
  const emit = (type: string, event?: unknown) => {
    for (const listener of listeners[type] ?? []) listener(event)
  }
  const hello = () => emit("message", {
    data: JSON.stringify({
      t: "hello",
      origin: options.origin ?? "https://relay.test",
      base: options.base ?? "",
      version: options.version ?? "0.0.1-test+machine-link",
      doors: options.doors ?? ["pipe"],
    }),
  })
  const socket: LinkSocket = {
    binaryType: "arraybuffer",
    readyState: 1,
    send: (data) => {
      sent.push(data)
      if (typeof data !== "string") return
      const control = JSON.parse(data) as { t: string }
      if (control.t === "claim") queueMicrotask(hello)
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
    emit,
    challenge: () => emit("message", { data: JSON.stringify({ t: "challenge", nonce: "a".repeat(43) }) }),
  }
}

const machineKey = await mintRelayKey(crypto.subtle)
const machineRoute = await routeIdOf(crypto.subtle, machineKey.publicJwk)
const otherKey = await mintRelayKey(crypto.subtle)
const otherRoute = await routeIdOf(crypto.subtle, otherKey.publicJwk)

const machineLink = (options: {
  timers: Timers
  now: () => number
  relayUrl?: string
  key?: typeof machineKey
  route?: string
  answer: (request: Request) => Promise<Response>
  sealKey?: Awaited<ReturnType<typeof mintSealKey>>
  openSealedPipe?: Parameters<typeof createRouteLink>[0]["openSealedPipe"]
  dial?: (url: string) => LinkSocket
}): RelayLink =>
  createRouteLink({ subtle: crypto.subtle,
    scope: fixtureScope(),
    relayUrl: options.relayUrl ?? "wss://relay.test",
    key: options.key ?? machineKey,
    route: options.route ?? machineRoute,
    endpointKind: "machine",
    timers: options.timers,
    now: options.now,
    answer: options.answer,
    ...(options.sealKey === undefined ? {} : { sealKey: options.sealKey }),
    ...(options.openSealedPipe === undefined ? {} : { openSealedPipe: options.openSealedPipe }),
    dial: options.dial ?? dialWebSocket,
    log: { info: () => {} },
  })

const routePipeClose = async (relay: Relay, route: string): Promise<number> => {
  const socket = new WebSocket(`ws://127.0.0.1:${relay.port}/r/${route}/pipe`)
  const closed = new Promise<CloseEvent>((resolve) => {
    socket.addEventListener("close", resolve)
  })
  await new Promise<void>((resolve) => socket.addEventListener("open", () => resolve()))
  return (await closed).code
}

test("a machine claims its route with its own key and serves a sealed pipe with HOME absent", async () => {
  const relay = startRelay({ hostname: "127.0.0.1", port: 0, now: realClock.now, timers: realClock, random: (count) => crypto.getRandomValues(new Uint8Array(count)), build: "0.0.1-test+machine-link", publicUrl: null, wait: Bun.sleep, report: () => {} })
  running.push(relay)
  const sealKey = await mintSealKey(crypto.subtle)
  const seen: string[] = []
  const frames: string[] = []
  const link = machineLink({
    timers: testClock({ startsAt: 0 }).timers,
    now: testClock({ startsAt: 0 }).now,
    relayUrl: `ws://127.0.0.1:${relay.port}`,
    sealKey,
    dial: (url) => {
      const raw = new WebSocket(url) as unknown as LinkSocket
      return {
        get binaryType() { return raw.binaryType },
        set binaryType(value: string) { raw.binaryType = value },
        get readyState() { return raw.readyState },
        get bufferedAmount() { return raw.bufferedAmount },
        send: (data) => {
          if (typeof data === "string") frames.push(data)
          raw.send(data)
        },
        close: (code, reason) => raw.close(code, reason),
        addEventListener: raw.addEventListener.bind(raw) as LinkSocket["addEventListener"],
      }
    },
    answer: async (request) => {
      seen.push(await request.text())
      return new Response("sealed machine answer")
    },
  })
  running.push(link)
  link.connect()
  await until(() => link.status().state === "connected")
  const claim = JSON.parse(frames[0]!) as { t: string; publicKey: { x: string; y: string } }
  expect(claim.t).toBe("claim")
  expect(claim.publicKey.x).toBe(machineKey.publicJwk.x!)
  expect(claim.publicKey.y).toBe(machineKey.publicJwk.y!)

  const socket = new WebSocket(`ws://127.0.0.1:${relay.port}/r/${machineRoute}/pipe`) as unknown as SealSocket
  const line = await openSealedLine({ timers: testClock({ startsAt: 0 }).timers,
    socket,
    fingerprint: await sealFingerprint(crypto.subtle, sealKey.publicJwk),
  })
  expect(await (await line.fetch("/v1/echo", { method: "POST", body: "sealed machine request" })).text()).toBe(
    "sealed machine answer",
  )
  expect(seen).toEqual(["sealed machine request"])
  line.close()
  await line.closed
})

test("a machine's key cannot claim another machine's route", async () => {
  const relay = startRelay({ hostname: "127.0.0.1", port: 0, now: realClock.now, timers: realClock, random: (count) => crypto.getRandomValues(new Uint8Array(count)), build: "test", publicUrl: null, wait: Bun.sleep, report: () => {} })
  running.push(relay)
  const link = machineLink({
    timers: testClock({ startsAt: 0 }).timers,
    now: testClock({ startsAt: 0 }).now,
    relayUrl: `ws://127.0.0.1:${relay.port}`,
    key: otherKey,
    route: machineRoute,
    answer: async () => {
      throw new Error("the relay forwarded plaintext to the machine")
    },
  })
  running.push(link)
  link.connect()
  await until(() => link.status().state === "failed")
  expect(link.status().detail).toBe("the claim does not own this route")
  expect(await routePipeClose(relay, machineRoute)).toBe(ROUTE_ENDPOINT_AWAY_CODE)
  expect(otherRoute).not.toBe(machineRoute)
})

test("a machine redials when an open relay socket stops acknowledging liveness", async () => {
  const clock = manualTimers()
  const relays = [routeRelaySocket({ base: `/r/${machineRoute}` }), routeRelaySocket({ base: `/r/${machineRoute}` })]
  let dialed = 0
  const link = machineLink({
    timers: clock.timers,
    now: clock.now,
    answer: async () => new Response(null, { status: 404 }),
    dial: () => relays[dialed++]!.socket,
  })
  running.push(link)
  link.connect()
  relays[0]!.emit("open")
  relays[0]!.challenge()
  await until(() => link.status().state === "connected")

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
  const relays = [routeRelaySocket(), routeRelaySocket()]
  let dialed = 0
  const link = machineLink({
    timers: clock.timers,
    now: clock.now,
    answer: async () => new Response(null, { status: 404 }),
    dial: () => relays[dialed++]!.socket,
  })
  running.push(link)
  link.connect()
  relays[0]!.emit("open")
  expect(link.status().connection).toEqual({ kind: "reconnecting", attempt: 1 })
  expect(clock.waits()).toEqual([RELAY_LINK_HELLO_DEADLINE_MS])
  clock.fire()
  expect(link.status().state).toBe("failed")
  expect(link.status().detail).toBe("the relay did not greet in time")
  expect(link.status().connection).toEqual({ kind: "reconnect-failed", attempt: 1, reason: "deadline" })
  expect(clock.waits()).toEqual([RELAY_LINK_LADDER_MS[0]])
  clock.fire()
  expect(dialed).toBe(2)
  void link.stop()
})

test("a refusal is terminal: the link reads exhausted and does not redial until asked again", () => {
  const clock = manualTimers()
  const relays = [routeRelaySocket(), routeRelaySocket()]
  let dialed = 0
  const link = machineLink({
    timers: clock.timers,
    now: clock.now,
    answer: async () => new Response(null, { status: 404 }),
    dial: () => relays[dialed++]!.socket,
  })
  running.push(link)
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

test("a re-arm cuts the redial pause, and probes a connected link at once", async () => {
  const clock = manualTimers()
  const relays = [routeRelaySocket({ base: `/r/${machineRoute}` }), routeRelaySocket({ base: `/r/${machineRoute}` })]
  let dialed = 0
  const link = machineLink({
    timers: clock.timers,
    now: clock.now,
    answer: async () => new Response(null, { status: 404 }),
    dial: () => relays[dialed++]!.socket,
  })
  running.push(link)
  link.connect()
  relays[0]!.emit("open")
  relays[0]!.socket.close(1006, "")
  expect(link.status().state).toBe("failed")
  expect(clock.waits()).toEqual([RELAY_LINK_LADDER_MS[0]])
  link.rearm()
  expect(dialed).toBe(2)
  expect(link.status().connection).toEqual({ kind: "reconnecting", attempt: 1, reason: "transport" })
  relays[1]!.emit("open")
  relays[1]!.challenge()
  await until(() => link.status().state === "connected")
  const pingsBefore = relays[1]!.sent.filter((frame) => String(frame).includes('"ping"')).length
  link.rearm()
  expect(relays[1]!.sent.filter((frame) => String(frame).includes('"ping"')).length).toBe(pingsBefore + 1)
  void link.stop()
})

test("a machine keeps its relay route when liveness is acknowledged", async () => {
  const clock = manualTimers()
  let dialed = 0
  const relay = routeRelaySocket({ base: `/r/${machineRoute}` })
  const link = machineLink({
    timers: clock.timers,
    now: clock.now,
    answer: async () => new Response(null, { status: 404 }),
    dial: () => {
      dialed += 1
      return relay.socket
    },
  })
  running.push(link)
  link.connect()
  relay.emit("open")
  relay.challenge()
  await until(() => link.status().state === "connected")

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

test("a pipe opened on a machine's route is refused: this door has no key", async () => {
  const relay = routeRelaySocket({ base: `/r/${machineRoute}` })
  const link = machineLink({
    timers: testClock({ startsAt: 0 }).timers,
    now: testClock({ startsAt: 0 }).now,
    answer: async () => new Response(null, { status: 404 }),
    dial: () => relay.socket,
  })
  running.push(link)
  link.connect()
  relay.emit("open")
  relay.challenge()
  await until(() => link.status().state === "connected")
  relay.emit("message", { data: JSON.stringify({ t: "pipe-open", id: 3 }) })
  expect(relay.sent.map(String).map((text) => JSON.parse(text)).at(-1)).toEqual({
    t: "pipe-close",
    id: 3,
    code: SEAL_REFUSED_CODE,
    reason: "this door has no key",
  })
  expect(link.pipes).toBe(0)
})

test("a machine delegates sealed pipe creation to the gateway and joins it on disconnect", async () => {
  const relay = routeRelaySocket({ base: `/r/${machineRoute}` })
  let opened = 0
  let closed = 0
  const received: Uint8Array[] = []
  const link = machineLink({
    timers: testClock({ startsAt: 0 }).timers,
    now: testClock({ startsAt: 0 }).now,
    answer: async () => { throw new Error("plaintext reached the machine") },
    openSealedPipe: (carrier) => {
      opened += 1
      expect(carrier.headers).toEqual({ "x-forwarded-proto": "https", "x-forwarded-host": "relay.test" })
      return { receive: bytes => received.push(bytes), close: async () => { closed += 1 }, sealed: true }
    },
    dial: () => relay.socket,
  })
  running.push(link)
  link.connect()
  relay.emit("open")
  relay.challenge()
  await until(() => link.status().state === "connected")
  relay.emit("message", { data: JSON.stringify({ t: "pipe-open", id: 3 }) })
  expect(opened).toBe(1)
  expect(link.pipes).toBe(1)
  await link.stop()
  expect(closed).toBe(1)
  expect(link.pipes).toBe(0)
})

test("synchronous gateway refusals retain no pipe ids and cannot close a replacement", async () => {
  const relay = routeRelaySocket({ base: `/r/${machineRoute}` })
  let refuse = true, retired = 0
  const closers: Array<(code: number, reason: string) => void> = []
  const link = machineLink({
    timers: testClock({ startsAt: 0 }).timers,
    now: testClock({ startsAt: 0 }).now,
    answer: async () => { throw new Error("plaintext reached the machine") },
    openSealedPipe: carrier => {
      closers.push(carrier.close)
      if (refuse) carrier.close(1001, "gateway unavailable")
      return { receive() {}, close: async () => { retired++ }, sealed: false }
    },
    dial: () => relay.socket,
  })
  running.push(link)
  link.connect()
  relay.emit("open")
  relay.challenge()
  await until(() => link.status().state === "connected")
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
