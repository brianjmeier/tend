/**
 * The home link through the real relay, in process: dial, greet, redial,
 * and pairing-code publication.
 */
import { afterEach, describe, expect, test } from "bun:test"

import { createDaemonRuntime } from "../runtime/daemon-runtime"
import type { Timers } from "../runtime/timers"
import { startRelay, type Relay } from "../../../relay/relay"
import { openSealedLine, type SealSocket } from "./seal-client"
import { mintSealKey, sealFingerprint } from "./seal"
import {
  createHomeLink,
  HOME_LINK_LADDER_MS,
  type HomeLink,
  type LinkSocket,
} from "./home-link"

const runtimes: ReturnType<typeof createDaemonRuntime>[] = []
const fixtureScope = () => { const runtime = createDaemonRuntime(); runtimes.push(runtime); return runtime.scope("services") }
const running: Array<Relay | HomeLink> = []
afterEach(async () => {
  for (const item of running.splice(0)) await item.stop()
  for (const runtime of runtimes.splice(0)) await runtime.dispose()
})

const HOME = "abcdefghijklmnopqrstuvwxyz"
const identity = { id: HOME, secret: "0".repeat(64) }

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
    /** Fires the timer due soonest — a heartbeat armed earlier but due
     *  later never jumps the clock past a poll. */
    fire: () => {
      const entry = [...pending].sort((a, b) => a.due - b.due)[0]
      if (entry === undefined) return
      pending.splice(pending.indexOf(entry), 1)
      time = entry.due
      entry.callback()
    },
  }
}

const until = async (condition: () => boolean, ms = 3_000) => {
  const deadline = Date.now() + ms
  while (!condition() && Date.now() < deadline) await Bun.sleep(10)
  expect(condition()).toBe(true)
}

const relaySocket = (bufferedAmount?: () => number | undefined) => {
  const listeners: Record<string, Array<(event?: unknown) => void>> = {}
  const sent: Array<string | Uint8Array> = []
  const socket: LinkSocket = {
    binaryType: "arraybuffer",
    readyState: 1,
    get bufferedAmount() { return bufferedAmount?.() },
    send: (data) => { sent.push(data) },
    close: (code, reason) => {
      for (const listener of listeners.close ?? []) listener({ code: code ?? 1000, reason: reason ?? "" })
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

const relayOn = () => {
  const relay = startRelay({ hostname: "127.0.0.1", port: 0, publicUrl: "https://relay.test" })
  running.push(relay)
  return relay
}

describe("the home link", () => {
  test("legacy plaintext request controls are ignored", async () => {
    const fake = relaySocket()
    let answers = 0
    const link = createHomeLink({
      scope: fixtureScope(),
      relayUrl: "wss://relay.test/hosts",
      identity,
      dial: () => fake.socket,
      answer: async () => {
        answers += 1
        return new Response("plaintext")
      },
    })
    running.push(link)
    link.connect()
    fake.emit("open")
    fake.emit("message", {
      data: JSON.stringify({ t: "hello", origin: "https://relay.test/h/home", base: "/h/home" }),
    })
    const sentBefore = fake.sent.length
    fake.emit("message", {
      data: JSON.stringify({ t: "req", id: 1, method: "GET", path: "/v1/health", headers: {} }),
    })
    fake.emit("message", { data: JSON.stringify({ t: "abort", id: 1 }) })
    await Bun.sleep(0)
    expect(answers).toBe(0)
    expect(fake.sent).toHaveLength(sentBefore)
  })

  test("a phone reaches the home only through a sealed relay pipe", async () => {
    const relay = relayOn()
    const key = await mintSealKey(crypto.subtle)
    const seen: string[] = []
    const link = createHomeLink({
      scope: fixtureScope(),
      relayUrl: `ws://127.0.0.1:${relay.port}/hosts`,
      identity,
      sealKey: key,
      answer: async (request) => {
        seen.push(await request.text())
        return new Response("sealed answer")
      },
    })
    running.push(link)
    link.connect()
    await until(() => link.status().state === "connected")
    const socket = new WebSocket(`ws://127.0.0.1:${relay.port}/h/${HOME}/pipe`) as unknown as SealSocket
    const line = await openSealedLine({
      socket,
      fingerprint: await sealFingerprint(crypto.subtle, key.publicJwk),
    })
    expect(await (await line.fetch("/v1/echo", { method: "POST", body: "sealed request" })).text()).toBe(
      "sealed answer",
    )
    expect(seen).toEqual(["sealed request"])
    line.close()
    await line.closed
  })

  test("a relay that goes away is redialed on the ladder", async () => {
    let relay = relayOn()
    const clock = manualTimers()
    const link = createHomeLink({
      scope: fixtureScope(),
      relayUrl: `ws://127.0.0.1:${relay.port}/hosts`,
      identity,
      timers: clock.timers,
      answer: async () => {
        throw new Error("the relay forwarded plaintext to the home")
      },
    })
    running.push(link)
    link.connect()
    await until(() => link.status().state === "connected")
    /* The relay dies: the link notices, waits the first rung, dials again
       once a relay is back on the same door. */
    const port = relay.port
    await relay.stop()
    running.splice(running.indexOf(relay), 1)
    await until(() => link.status().state === "failed")
    expect(clock.waits()).toEqual([HOME_LINK_LADDER_MS[0]])
    relay = startRelay({ hostname: "127.0.0.1", port, publicUrl: "https://relay.test" })
    running.push(relay)
    clock.fire()
    await until(() => link.status().state === "connected")
    link.disconnect()
    expect(link.status().state).toBe("off")
    expect(link.status().url).toBeNull()
    await until(() => relay.connectedHomes().length === 0)
  })

  test("stopping a generation joins a late sealed answer and its socket", async () => {
    const relay = relayOn()
    const key = await mintSealKey(crypto.subtle)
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
    const link = createHomeLink({
      scope: fixtureScope(),
      relayUrl: `ws://127.0.0.1:${relay.port}/hosts`,
      identity,
      sealKey: key,
      answer: async () => {
        requested.resolve()
        return headers.promise
      },
    })
    running.push(link)
    link.connect()
    await until(() => link.status().state === "connected")
    const socket = new WebSocket(`ws://127.0.0.1:${relay.port}/h/${HOME}/pipe`) as unknown as SealSocket
    const line = await openSealedLine({
      socket,
      fingerprint: await sealFingerprint(crypto.subtle, key.publicJwk),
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

describe("the live code on the link", () => {
  test("the greeting carries the stored code; a change or a clearing is told at once", () => {
    const fake = relaySocket()
    const link = createHomeLink({
      scope: fixtureScope(),
      relayUrl: "wss://relay.test/hosts",
      identity,
      answer: async () => new Response(null, { status: 404 }),
      dial: () => fake.socket,
    })
    link.connect()
    fake.emit("open")
    expect(JSON.parse(String(fake.sent[0]))).toEqual({
      t: "auth",
      hostId: HOME,
      secret: "0".repeat(64),
    })
    /* Stored before the greeting: nothing rides a connecting socket. */
    link.setCode("d1".repeat(32), 1_000)
    expect(fake.sent).toHaveLength(1)
    fake.emit("message", { data: JSON.stringify({ t: "hello", origin: "https://relay.test/h/x", base: "/h/x" }) })
    expect(JSON.parse(String(fake.sent[1]))).toEqual({ t: "code", digest: "d1".repeat(32), expiresAt: 1_000 })
    /* A new code is told the moment it exists; a cleared one clears. */
    link.setCode("d2".repeat(32), 2_000)
    expect(JSON.parse(String(fake.sent[2]))).toEqual({ t: "code", digest: "d2".repeat(32), expiresAt: 2_000 })
    link.setCode(null)
    expect(JSON.parse(String(fake.sent[3]))).toEqual({ t: "code", digest: null })
    void link.stop()
  })
})
