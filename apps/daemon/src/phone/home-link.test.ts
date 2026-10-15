import { testClock } from "../../../../packages/protocol/src/test-clock"
import { realClock } from "../../../../packages/protocol/src/timers"
import { afterEach, describe, expect, test } from "bun:test"

import { createDaemonRuntime } from "../runtime/daemon-runtime"
import type { Timers } from "../runtime/timers"
import { startRelay, type Relay } from "../../../relay/relay"
import { RELAY_LINK_HELLO_DEADLINE_MS, relayFactsOf, type SealedPipeFactory } from "./relay-link"
import { encodeChunk } from "../../../../packages/protocol/src/frames"
import { mintRelayKey, ROUTE_MALFORMED_CODE, ROUTE_PIPE_ACK_BYTES, ROUTE_PIPE_BACKLOG_BOUND, routeIdOf } from "../../../../packages/protocol/src/route-relay-wire"
import { openSealedLine, LineClosed, type SealSocket } from "./seal-client"
import { mintSealKey, sealFingerprint } from "./seal"
import { SEAL_REFUSED_CODE } from "./sealed-door"
import { sessionProofMessage, type LineAudience } from "../../../../packages/protocol/src/phone-gateway-wire"
import { testRandom, testIds } from "../test-support/ids"
import { createPhoneGateway, type GatewayDocument } from "./phone-gateway"
import {
  createHomeLink,
  HOME_LINK_LADDER_MS,
  type HomeLink,
  type LinkSocket,
} from "./home-link"
import { dialWebSocket } from "./relay-link"

const runtimes: ReturnType<typeof createDaemonRuntime>[] = []
const fixtureScope = () => { const runtime = createDaemonRuntime(); runtimes.push(runtime); return runtime.scope("services") }
const running: Array<{ stop(): Promise<void> | void }> = []
afterEach(async () => {
  for (const item of running.splice(0)) await item.stop()
  for (const runtime of runtimes.splice(0)) await runtime.dispose()
})

const mintedKey = async () => {
  const key = await mintRelayKey(crypto.subtle)
  return { key, route: await routeIdOf(crypto.subtle, key.publicJwk) }
}

const manualTimers = () => {
  let time = 0
  const pending: Array<{ callback: () => void; ms: number; due: number }> = []
  const timers: Timers = {
    setTimeout: (callback, ms) => {
      const entry = { callback, ms, due: time + ms }
      pending.push(entry)
      return entry
    },
    clearTimeout: (handle) => {
      const index = pending.indexOf(handle as (typeof pending)[number])
      if (index !== -1) pending.splice(index, 1)
    },
  }
  return {
    timers,
    now: () => time,
    waits: () => pending.map((entry) => entry.ms),
    fire: () => {
      const entry = [...pending].sort((a, b) => a.due - b.due)[0]
      if (entry === undefined) return
      pending.splice(pending.indexOf(entry), 1)
      time = entry.due
      entry.callback()
    },
  }
}

const until = async (condition: () => boolean) => {
  while (!condition()) await Bun.sleep(10)
  expect(condition()).toBe(true)
}

const RELAY_NONCE = "a".repeat(43)

const routeRelaySocket = (options: {
  origin?: string
  base?: string
  version?: string
  doors?: readonly string[]
} = {}) => {
  const listeners: Record<string, Array<(event?: unknown) => void>> = {}
  const sent: Array<string | Uint8Array> = []
  const closes: Array<{ code: number; reason: string }> = []
  const emit = (type: string, event?: unknown) => {
    for (const listener of listeners[type] ?? []) listener(event)
  }
  const hello = () => emit("message", {
    data: JSON.stringify({
      t: "hello",
      origin: options.origin ?? "https://relay.test",
      base: options.base ?? "",
      version: options.version ?? "0.0.1-test+home-link",
      ...(options.doors === undefined ? {} : { doors: options.doors }),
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
      closes.push({ code: code ?? 1000, reason: reason ?? "" })
      for (const listener of listeners.close ?? []) listener({ code: code ?? 1000, reason: reason ?? "" })
    },
    addEventListener: (type, listener) => {
      ;(listeners[type] ??= []).push(listener as (event?: unknown) => void)
    },
  }
  return {
    socket,
    sent,
    closes,
    emit,
    challenge: () => emit("message", { data: JSON.stringify({ t: "challenge", nonce: RELAY_NONCE }) }),
  }
}

const relayOn = () => {
  const relay = startRelay({ hostname: "127.0.0.1", port: 0, now: realClock.now, timers: realClock, random: (count) => crypto.getRandomValues(new Uint8Array(count)), build: "0.0.1-test+home-link", publicUrl: null, wait: Bun.sleep, report: () => {} })
  running.push(relay)
  return relay
}

describe("the home link", () => {
  test("link-up carries what the relay said it was, and the daemon logs it once", async () => {
    const relay = relayOn()
    const relayUrl = `ws://127.0.0.1:${relay.port}`
    const { key, route } = await mintedKey()
    const logged: string[] = []
    const link = createHomeLink({ dial: dialWebSocket,  subtle: crypto.subtle, timers: testClock({ startsAt: 0 }).timers, now: testClock({ startsAt: 0 }).now,
      scope: fixtureScope(),
      relayUrl,
      key,
      route,
      answer: async () => new Response("unused"),
      log: { info: (message) => { logged.push(message) } },
    })
    running.push(link)
    link.connect()
    await until(() => link.status().state === "connected")
    expect(link.status()).toMatchObject({
      relayBuild: "0.0.1-test+home-link",
      relayDoors: ["pipe"],
    })
    expect(logged).toEqual([
      `The relay link is up: ${relayUrl} (build 0.0.1-test+home-link, doors pipe).`,
    ])
    link.disconnect()
    expect(link.status().relayBuild).toBeUndefined()
    expect(link.status().relayDoors).toBeUndefined()
  })

  test("a route hello without doors is refused, never connected, and a pipe hello's facts are read", async () => {
    const clock = manualTimers()
    const { key, route } = await mintedKey()
    const fake = routeRelaySocket({ base: `/r/${route}` })
    const link = createHomeLink({ log: { info: () => {} },  subtle: crypto.subtle, now: testClock({ startsAt: 0 }).now,
      scope: fixtureScope(),
      relayUrl: "wss://relay.test",
      key,
      route,
      timers: clock.timers,
      dial: () => fake.socket,
      answer: async () => new Response("unused"),
    })
    running.push(link)
    link.connect()
    fake.emit("open")
    fake.challenge()
    await until(() => clock.waits().includes(RELAY_LINK_HELLO_DEADLINE_MS))
    clock.fire()
    expect(link.status()).toMatchObject({ state: "failed", detail: "the relay did not greet in time" })
    expect(link.status().relayBuild).toBeUndefined()
    expect(link.status().relayDoors).toBeUndefined()
    void link.stop()

    const hello = (version: unknown) =>
      relayFactsOf({ t: "hello", origin: "o", base: "b", version: version as string, doors: ["pipe"] })
    expect(hello("")).toEqual({ doors: ["pipe"] })
    expect(hello("0.0.1-alpha.31+1a2b3c4")).toEqual({ build: "0.0.1-alpha.31+1a2b3c4", doors: ["pipe"] })
    expect(hello("x".repeat(65))).toEqual({ doors: ["pipe"] })
    expect(hello("a build\nwith a line")).toEqual({ doors: ["pipe"] })
    expect(hello(31)).toEqual({ doors: ["pipe"] })
  })

  test("a pipe's answer counts as held until the phone acknowledges it through the relay, and the home acknowledges what it reads", async () => {
    const { key, route } = await mintedKey()
    const fake = routeRelaySocket({ base: `/r/${route}`, doors: ["pipe"] })
    const received: number[] = []
    let carrier: Parameters<SealedPipeFactory>[0] | undefined
    const link = createHomeLink({ log: { info: () => {} },  subtle: crypto.subtle, now: testClock({ startsAt: 0 }).now,
      scope: fixtureScope(),
      relayUrl: "wss://relay.test",
      key,
      route,
      timers: testClock({ startsAt: 0 }).timers,
      dial: () => fake.socket,
      answer: async () => new Response("unused"),
      openSealedPipe: (given) => {
        carrier = given
        return { receive: (bytes) => { received.push(bytes.byteLength) }, close: async () => {}, sealed: true }
      },
    })
    running.push(link)
    link.connect()
    fake.emit("open")
    fake.challenge()
    await until(() => link.status().state === "connected")
    fake.emit("message", { data: JSON.stringify({ t: "pipe-open", id: 1 }) })
    if (carrier === undefined) throw new Error("the pipe was not opened")
    const opened = carrier

    expect(opened.send(new Uint8Array(1_000))).toBe(true)
    expect(opened.buffered()).toBe(1_000)
    fake.emit("message", { data: JSON.stringify({ t: "pipe-ack", id: 1, bytes: 600 }) })
    expect(opened.buffered()).toBe(400)

    fake.emit("message", { data: encodeChunk(1, new Uint8Array(ROUTE_PIPE_ACK_BYTES - 1)).buffer })
    expect(fake.sent.filter((frame) => typeof frame === "string" && frame.includes("pipe-ack"))).toEqual([])
    fake.emit("message", { data: encodeChunk(1, new Uint8Array(1)).buffer })
    expect(received).toEqual([ROUTE_PIPE_ACK_BYTES - 1, 1])
    expect(fake.sent.filter((frame) => typeof frame === "string" && frame.includes("pipe-ack")).map((frame) => JSON.parse(frame as string)))
      .toEqual([{ t: "pipe-ack", id: 1, bytes: ROUTE_PIPE_ACK_BYTES }])
  })

  test("a pipe is announced as admitted only once a device session opens on it, not when its seal opens", async () => {
    const relay = relayOn()
    const sealKey = await mintSealKey(crypto.subtle)
    const { key, route } = await mintedKey()
    const frames: string[] = []
    const link = createHomeLink({ log: { info: () => {} },  subtle: crypto.subtle, timers: realClock, now: realClock.now,
      scope: fixtureScope(),
      relayUrl: `ws://127.0.0.1:${relay.port}`,
      key,
      route,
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
      answer: async (request, admit) => {
        if (new URL(request.url).pathname === "/v1/session") admit()
        return new Response("sealed answer")
      },
    })
    running.push(link)
    link.connect()
    await until(() => link.status().state === "connected")
    const socket = new WebSocket(`ws://127.0.0.1:${relay.port}/r/${route}/pipe`) as unknown as SealSocket
    const line = await openSealedLine({ timers: realClock, socket, fingerprint: await sealFingerprint(crypto.subtle, sealKey.publicJwk) })
    await line.fetch("/v1/health")
    expect(frames.some((frame) => frame.includes("pipe-admitted"))).toBe(false)
    await line.fetch("/v1/session", { method: "POST", body: "{}" })
    await until(() => frames.some((frame) => frame.includes("pipe-admitted")))
    expect(frames.filter((frame) => frame.includes("pipe-admitted")).map((frame) => JSON.parse(frame))).toEqual([{ t: "pipe-admitted", id: 1 }])
    line.close()
    await line.closed
  })

  test("a challenge whose nonce is not the relay's shape is never signed", async () => {
    const clock = manualTimers()
    const { key, route } = await mintedKey()
    const fake = routeRelaySocket()
    const link = createHomeLink({ log: { info: () => {} },  subtle: crypto.subtle, now: testClock({ startsAt: 0 }).now,
      scope: fixtureScope(),
      relayUrl: "wss://relay.test",
      key,
      route,
      timers: clock.timers,
      dial: () => fake.socket,
      answer: async () => new Response("unused"),
    })
    running.push(link)
    link.connect()
    fake.emit("open")
    fake.emit("message", { data: JSON.stringify({ t: "challenge", nonce: "a.b" }) })
    const claims = fake.sent.filter(
      (frame) => typeof frame === "string" && JSON.parse(frame).t === "claim",
    )
    expect(claims).toEqual([])
    expect(fake.closes).toEqual([{ code: ROUTE_MALFORMED_CODE, reason: "the relay sent a malformed challenge" }])
    expect(link.status()).toMatchObject({ state: "failed" })
    expect(clock.waits()).toEqual([HOME_LINK_LADDER_MS[0]])
    void link.stop()
  })

  test("a home claims its route with its own key and a phone reaches it only through its sealed pipe", async () => {
    const relay = relayOn()
    const sealKey = await mintSealKey(crypto.subtle)
    const { key, route } = await mintedKey()
    const seen: string[] = []
    const frames: string[] = []
    const link = createHomeLink({ log: { info: () => {} },  subtle: crypto.subtle, timers: testClock({ startsAt: 0 }).timers, now: testClock({ startsAt: 0 }).now,
      scope: fixtureScope(),
      relayUrl: `ws://127.0.0.1:${relay.port}`,
      key,
      route,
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
        return new Response("sealed answer")
      },
    })
    running.push(link)
    link.connect()
    await until(() => link.status().state === "connected")
    const claim = JSON.parse(frames[0]!) as { t: string; publicKey: { x: string; y: string } }
    expect(claim.t).toBe("claim")
    expect(claim.publicKey.x).toBe(key.publicJwk.x!)
    expect(claim.publicKey.y).toBe(key.publicJwk.y!)

    const socket = new WebSocket(`ws://127.0.0.1:${relay.port}/r/${route}/pipe`) as unknown as SealSocket
    const line = await openSealedLine({ timers: testClock({ startsAt: 0 }).timers,
      socket,
      fingerprint: await sealFingerprint(crypto.subtle, sealKey.publicJwk),
    })
    expect(await (await line.fetch("/v1/echo", { method: "POST", body: "sealed request" })).text()).toBe(
      "sealed answer",
    )
    expect(seen).toEqual(["sealed request"])
    line.close()
    await line.closed
  })

  test("a phone line acknowledges what it reads, so an answer larger than the relay's backlog bound arrives whole", async () => {
    const relay = relayOn()
    const sealKey = await mintSealKey(crypto.subtle)
    const { key, route } = await mintedKey()
    const size = ROUTE_PIPE_BACKLOG_BOUND + 8 * 1024 * 1024
    const link = createHomeLink({ dial: dialWebSocket, log: { info: () => {} },  subtle: crypto.subtle, timers: realClock, now: realClock.now,
      scope: fixtureScope(),
      relayUrl: `ws://127.0.0.1:${relay.port}`,
      key,
      route,
      sealKey,
      answer: async () => new Response(new Uint8Array(size)),
    })
    running.push(link)
    link.connect()
    await until(() => link.status().state === "connected")
    const socket = new WebSocket(`ws://127.0.0.1:${relay.port}/r/${route}/pipe`) as unknown as SealSocket
    const line = await openSealedLine({ timers: realClock, socket, fingerprint: await sealFingerprint(crypto.subtle, sealKey.publicJwk) })
    expect((await (await line.fetch("/v1/large")).arrayBuffer()).byteLength).toBe(size)
    line.close()
    await line.closed
  })

  test("a relay that goes away is redialed on the ladder", async () => {
    let relay = relayOn()
    const clock = manualTimers()
    const { key, route } = await mintedKey()
    const link = createHomeLink({ dial: dialWebSocket, log: { info: () => {} },  subtle: crypto.subtle, now: testClock({ startsAt: 0 }).now,
      scope: fixtureScope(),
      relayUrl: `ws://127.0.0.1:${relay.port}`,
      key,
      route,
      timers: clock.timers,
      answer: async () => {
        throw new Error("the relay forwarded plaintext to the home")
      },
    })
    running.push(link)
    link.connect()
    await until(() => link.status().state === "connected")
    const port = relay.port
    await relay.stop()
    running.splice(running.indexOf(relay), 1)
    await until(() => link.status().state === "failed")
    expect(clock.waits()).toEqual([HOME_LINK_LADDER_MS[0]])
    relay = startRelay({ hostname: "127.0.0.1", port, now: realClock.now, timers: realClock, random: (count) => crypto.getRandomValues(new Uint8Array(count)), build: "test", publicUrl: null, wait: Bun.sleep, report: () => {} })
    running.push(relay)
    clock.fire()
    await until(() => link.status().state === "connected")
    link.disconnect()
    expect(link.status().state).toBe("off")
    expect(link.status().url).toBeNull()
    await until(() => relay.liveRoutes().length === 0)
  })

  test("a relay that never greets fails the hop with its reason and redials on the ladder", async () => {
    const clock = manualTimers()
    const reported: string[] = []
    const fake = routeRelaySocket()
    const { key, route } = await mintedKey()
    const link = createHomeLink({ log: { info: () => {} },  subtle: crypto.subtle, now: testClock({ startsAt: 0 }).now,
      scope: fixtureScope(),
      relayUrl: "wss://relay.test",
      key,
      route,
      timers: clock.timers,
      answer: async () => new Response("unused"),
      dial: () => fake.socket,
      report: (message) => { reported.push(message) },
    })
    running.push(link)
    link.connect()
    fake.emit("open")
    expect(clock.waits()).toContain(RELAY_LINK_HELLO_DEADLINE_MS)
    clock.fire()
    expect(link.status()).toMatchObject({
      state: "failed",
      detail: "the relay did not greet in time",
      connection: { kind: "reconnect-failed", attempt: 1, reason: "deadline" },
    })
    expect(reported).toEqual(["[tend home] the relay did not greet in time"])
    expect(clock.waits()).toEqual([HOME_LINK_LADDER_MS[0]])
    void link.stop()
  })

  test("a relay that times an admitted authentication out is surfaced and redialed, not retried at once", async () => {
    const clock = manualTimers()
    const fake = routeRelaySocket()
    const { key, route } = await mintedKey()
    const link = createHomeLink({ log: { info: () => {} },  subtle: crypto.subtle, now: testClock({ startsAt: 0 }).now,
      scope: fixtureScope(),
      relayUrl: "wss://relay.test",
      key,
      route,
      timers: clock.timers,
      answer: async () => new Response("unused"),
      dial: () => fake.socket,
    })
    running.push(link)
    link.connect()
    fake.emit("open")
    fake.emit("close", { code: 4409, reason: "home authentication timed out" })
    expect(link.status()).toMatchObject({
      state: "failed",
      detail: "home authentication timed out",
      connection: { kind: "reconnect-failed", attempt: 1, reason: "transport" },
    })
    expect(clock.waits()).toEqual([HOME_LINK_LADDER_MS[0]])
    void link.stop()
  })

  test("a claim that times out at the relay is redialed, never terminal", async () => {
    const clock = manualTimers()
    const fake = routeRelaySocket()
    const { key, route } = await mintedKey()
    const link = createHomeLink({ log: { info: () => {} },  subtle: crypto.subtle, now: testClock({ startsAt: 0 }).now,
      scope: fixtureScope(),
      relayUrl: "wss://relay.test",
      key,
      route,
      timers: clock.timers,
      answer: async () => new Response("unused"),
      dial: () => fake.socket,
    })
    running.push(link)
    link.connect()
    fake.emit("open")
    fake.challenge()
    fake.emit("close", { code: 4409, reason: "the claim took too long" })
    expect(link.status()).toMatchObject({
      state: "failed",
      detail: "the claim took too long",
      connection: { kind: "reconnect-failed", attempt: 1, reason: "transport" },
    })
    expect(clock.waits()).toEqual([HOME_LINK_LADDER_MS[0]])
    void link.stop()
  })

  test("every successful redial logs its own line — same address, same build, no notification", async () => {
    const clock = manualTimers()
    const logged: string[] = []
    const reported: string[] = []
    const dialed: Array<ReturnType<typeof routeRelaySocket>> = []
    const { key, route } = await mintedKey()
    const link = createHomeLink({ subtle: crypto.subtle, now: testClock({ startsAt: 0 }).now,
      scope: fixtureScope(),
      relayUrl: "wss://relay.test",
      key,
      route,
      timers: clock.timers,
      answer: async () => new Response("unused"),
      dial: () => {
        const fake = routeRelaySocket({ base: `/r/${route}`, version: "0.0.1-test+home-link", doors: ["pipe"] })
        dialed.push(fake)
        return fake.socket
      },
      log: { info: (message) => { logged.push(message) } },
      report: (message) => { reported.push(message) },
    })
    running.push(link)
    const greet = (index: number) => {
      dialed[index]!.emit("open")
      dialed[index]!.challenge()
    }
    link.connect()
    greet(0)
    await until(() => link.status().state === "connected")
    dialed[0]!.emit("close", { code: 1006, reason: "dropped" })
    expect(link.status().state).toBe("failed")
    clock.fire()
    expect(dialed).toHaveLength(2)
    greet(1)
    await until(() => link.status().state === "connected")
    expect(logged).toEqual([
      "The relay link is up: wss://relay.test (build 0.0.1-test+home-link, doors pipe).",
      "The relay link is up: wss://relay.test (build 0.0.1-test+home-link, doors pipe).",
    ])
    expect(reported).toEqual([])
  })

  test("stopping a generation joins a late sealed answer and its socket", async () => {
    const relay = relayOn()
    const sealKey = await mintSealKey(crypto.subtle)
    const { key, route } = await mintedKey()
    const requested = Promise.withResolvers<void>()
    const headers = Promise.withResolvers<Response>()
    const cancelled = Promise.withResolvers<void>()
    const releaseCancellation = Promise.withResolvers<void>()
    const body = new ReadableStream<Uint8Array>({
      cancel() {
        cancelled.resolve()
        return releaseCancellation.promise
      },
    })
    const link = createHomeLink({ dial: dialWebSocket, log: { info: () => {} },  subtle: crypto.subtle, timers: testClock({ startsAt: 0 }).timers, now: testClock({ startsAt: 0 }).now,
      scope: fixtureScope(),
      relayUrl: `ws://127.0.0.1:${relay.port}`,
      key,
      route,
      sealKey,
      answer: async () => {
        requested.resolve()
        return headers.promise
      },
    })
    running.push(link)
    link.connect()
    await until(() => link.status().state === "connected")
    const socket = new WebSocket(`ws://127.0.0.1:${relay.port}/r/${route}/pipe`) as unknown as SealSocket
    const line = await openSealedLine({ timers: testClock({ startsAt: 0 }).timers,
      socket,
      fingerprint: await sealFingerprint(crypto.subtle, sealKey.publicJwk),
    })
    const response = line.fetch("/v1/held").catch(() => undefined)
    await requested.promise

    let stopped = false
    const stopping = link.stop().then(() => { stopped = true })
    headers.resolve(new Response(body))
    await cancelled.promise
    await Bun.sleep(0)
    expect({ stopped, locked: body.locked }).toEqual({ stopped: false, locked: true })
    releaseCancellation.resolve()
    await stopping
    expect(body.locked).toBe(false)
    expect((await line.closed).code).toBe(4502)
    await response
  })
})

describe("two homes on one route relay", () => {
  test("two homes on one route relay never answer each other's phones", async () => {
    const relay = relayOn()
    const relayUrl = `ws://127.0.0.1:${relay.port}`
    const a = await homeGateway(relayUrl)
    const b = await homeGateway(relayUrl)
    await until(() => a.gateway.status().away?.state === "connected")
    await until(() => b.gateway.status().away?.state === "connected")
    const routeA = await routeIdOf(crypto.subtle, a.document().relayKey!.publicJwk)
    const routeB = await routeIdOf(crypto.subtle, b.document().relayKey!.publicJwk)
    expect(routeA).not.toBe(routeB)
    const fingerprintA = a.gateway.status().fingerprint!
    const fingerprintB = b.gateway.status().fingerprint!

    const lineA = await openSealedLine({ timers: testClock({ startsAt: 0 }).timers,
      socket: new WebSocket(`ws://127.0.0.1:${relay.port}/r/${routeA}/pipe`) as unknown as SealSocket,
      fingerprint: fingerprintA,
    })
    expect((await lineA.fetch("/v1/health")).status).toBe(200)

    const wrong = await openSealedLine({ timers: testClock({ startsAt: 0 }).timers,
      socket: new WebSocket(`ws://127.0.0.1:${relay.port}/r/${routeB}/pipe`) as unknown as SealSocket,
      fingerprint: fingerprintA,
    }).catch((error: unknown) => error)
    expect(wrong).toBeInstanceOf(LineClosed)
    expect((wrong as LineClosed).code).toBe(SEAL_REFUSED_CODE)

    const minted = a.gateway.mintCode()
    const code = minted.code!.code
    const key = await deviceKey()
    const paired = await a.gateway.pair(code, "phone", key.publicKey)
    if (paired.kind !== "paired") throw new Error("expected a pairing")
    const nonce = ((await (await a.gateway.answerFromAway(new Request("http://home/v1/session/nonce"))).json()) as { nonce: string }).nonce
    const session = await a.gateway.answerFromAway(new Request("http://home/v1/session", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ deviceId: paired.deviceId, proof: await key.sign(nonce, paired.deviceId, 0, { route: "home", fingerprint: fingerprintA }) }),
    }))
    const cookie = session.headers.get("set-cookie")?.split(";")[0] ?? ""
    const lineB = await openSealedLine({ timers: testClock({ startsAt: 0 }).timers,
      socket: new WebSocket(`ws://127.0.0.1:${relay.port}/r/${routeB}/pipe`) as unknown as SealSocket,
      fingerprint: fingerprintB,
    })
    const refused = await lineB.fetch("/v1/lines", { headers: { cookie } })
    expect(refused.status).toBe(401)
  })
})

const homeGateway = async (relayUrl: string) => {
  const clock = testClock({ startsAt: 0 })
  let document: GatewayDocument = { enabled: true, port: 7420, devices: [] }
  const gateway = await createPhoneGateway({ subtle: crypto.subtle,
    lan: "on", now: clock.now, random: testRandom(0), randomId: testIds(0), timers: clock.timers,
    scope: fixtureScope(),
    placement: "relay-only",
    document: { load: async () => document, save: async (next) => { document = next } },
    relay: { timers: clock.timers, log: { info: () => {} }, url: relayUrl, dial: dialWebSocket },
  })
  await gateway.open({
    health: () => Response.json({ status: "ready" }),
    wire: async (_request, pathname) => Response.json({ pathname }),
  })
  running.push(gateway)
  return { gateway, document: () => document }
}

const deviceKey = async () => {
  const pair = await crypto.subtle.generateKey(
    { name: "ECDSA", namedCurve: "P-256" },
    false,
    ["sign", "verify"],
  )
  const exported = await crypto.subtle.exportKey("jwk", pair.publicKey)
  const publicKey: JsonWebKey = { kty: "EC", crv: "P-256", x: exported.x, y: exported.y }
  const sign = async (nonce: string, deviceId: string, ts: number, audience: LineAudience) => ({
    kind: "signature",
    version: 2,
    nonce,
    ts,
    route: audience.route,
    fingerprint: audience.fingerprint,
    signature: Buffer.from(
      await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, pair.privateKey, new TextEncoder().encode(sessionProofMessage(nonce, deviceId, ts, audience))),
    ).toString("base64url"),
  })
  return { publicKey, sign }
}

test("a HOME relay callback runs after HELLO status and keeps capabilities advisory", async () => {
  const fake = routeRelaySocket({ doors: ["pipe"] })
  const seen: Array<{ state: string; doors?: readonly string[] }> = []
  const clock = testClock({ startsAt: 0 })
  const { key, route } = await mintedKey()
  const link = createHomeLink({ log: { info: () => {} },  subtle: crypto.subtle, scope: fixtureScope(), timers: clock.timers, now: clock.now,
    relayUrl: "wss://relay.test", key, route, dial: () => fake.socket,
    answer: async () => new Response("unused"),
    onRelayConnected: () => { seen.push({ state: link.status().state, doors: link.status().relayDoors }) },
  })
  running.push(link)
  link.connect()
  fake.emit("open")
  expect(seen).toEqual([])
  fake.challenge()
  await until(() => seen.length === 1)
  expect(seen).toEqual([{ state: "connected", doors: ["pipe"] }])
})
