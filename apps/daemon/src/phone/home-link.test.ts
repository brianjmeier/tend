/**
 * The home link through the real relay, in process: dial, greet, answer a
 * phone's request from the arm's door, stream, abort, redial.
 */
import { afterEach, describe, expect, test } from "bun:test"

import { decodeChunk, type RelayControl } from "../../../../packages/protocol/src/frames"
import { createDaemonRuntime } from "../runtime/daemon-runtime"
import type { Timers } from "../runtime/timers"
import { startRelay, type Relay } from "../../../relay/relay"
import {
  createHomeLink,
  HOME_LINK_LADDER_MS,
  HOME_LINK_SEND_CEILING_BYTES,
  HOME_LINK_SEND_STALL_MS,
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
    advance: (ms: number) => {
      time += ms
      const ready = pending.filter((entry) => entry.due <= time)
      for (const entry of ready) pending.splice(pending.indexOf(entry), 1)
      for (const entry of ready) entry.callback()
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
  test("dials, is greeted, and answers a phone from the arm's door — streams included", async () => {
    const relay = relayOn()
    const seen: Request[] = []
    const link = createHomeLink({
      scope: fixtureScope(),
      relayUrl: `ws://127.0.0.1:${relay.port}/hosts`,
      identity,
      answer: async (request) => {
        seen.push(request)
        if (new URL(request.url).pathname === "/v1/board/stream") {
          const encoder = new TextEncoder()
          return new Response(
            new ReadableStream<Uint8Array>({
              start(controller) {
                controller.enqueue(encoder.encode('{"type":"hello"}\n'))
                controller.enqueue(encoder.encode('{"type":"snapshot"}\n'))
                controller.close()
              },
            }),
            { headers: { "content-type": "application/x-ndjson" } },
          )
        }
        return Response.json(
          { echoed: await request.json() },
          { headers: { "set-cookie": "tend_session=abc; Path=/h/x/v1; HttpOnly" } },
        )
      },
    })
    running.push(link)
    expect(link.status().state).toBe("off")
    link.connect()
    await until(() => link.status().state === "connected")
    expect(link.status().url).toBe(`https://relay.test/h/${HOME}`)
    expect(link.status().since).toEqual(expect.any(String))

    const answered = await fetch(`${relay.url}/h/${HOME}/v1/rpc/tools`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "sec-fetch-site": "same-origin",
        cookie: "tend_session=abc",
      },
      body: JSON.stringify({ a: 1 }),
    })
    expect(answered.status).toBe(200)
    expect(await answered.json()).toEqual({ echoed: { a: 1 } })
    expect(answered.headers.get("set-cookie")).toContain("tend_session=abc")
    expect(seen[0]?.headers.get("x-forwarded-proto")).toBe("https")
    expect(seen[0]?.headers.get("x-tend-base")).toBe(`/h/${HOME}`)
    expect(seen[0]?.headers.get("cookie")).toBe("tend_session=abc")

    const stream = await fetch(`${relay.url}/h/${HOME}/v1/board/stream`, {
      headers: { "sec-fetch-site": "same-origin" },
    })
    expect(stream.headers.get("content-type")).toBe("application/x-ndjson")
    expect(await stream.text()).toBe('{"type":"hello"}\n{"type":"snapshot"}\n')
  })

  test("a phone that hangs up cancels the answer at home; a relay that goes away is redialed on the ladder", async () => {
    let relay = relayOn()
    const clock = manualTimers()
    let cancelled = false
    const link = createHomeLink({
      scope: fixtureScope(),
      relayUrl: `ws://127.0.0.1:${relay.port}/hosts`,
      identity,
      timers: clock.timers,
      answer: async () =>
        new Response(
          new ReadableStream<Uint8Array>({
            start(controller) {
              controller.enqueue(new TextEncoder().encode("first\n"))
            },
            cancel() {
              cancelled = true
            },
          }),
          { headers: { "content-type": "application/x-ndjson" } },
        ),
    })
    running.push(link)
    link.connect()
    await until(() => link.status().state === "connected")
    const controller = new AbortController()
    const response = await fetch(`${relay.url}/h/${HOME}/v1/board/stream`, {
      headers: { "sec-fetch-site": "same-origin" },
      signal: controller.signal,
    })
    const reader = response.body!.getReader()
    expect(new TextDecoder().decode((await reader.read()).value)).toBe("first\n")
    controller.abort()
    await reader.cancel().catch(() => {})
    await until(() => cancelled)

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

  test("an older request settling cannot erase a reused id's cancellation", async () => {
    const relay = relaySocket()
    let releaseOld!: () => void
    const oldRelease = new Promise<void>((resolve) => { releaseOld = resolve })
    let secondStarted!: () => void
    const second = new Promise<void>((resolve) => { secondStarted = resolve })
    let calls = 0
    let secondCancelled = false
    const link = createHomeLink({
      scope: fixtureScope(),
      identity,
      dial: () => relay.socket,
      answer: async () => {
        calls += 1
        if (calls === 1) {
          await oldRelease
          return new Response(null, { status: 204 })
        }
        secondStarted()
        return new Response(new ReadableStream<Uint8Array>({
          cancel() { secondCancelled = true },
        }))
      },
    })
    running.push(link)
    link.connect()
    relay.emit("open")
    relay.emit("message", { data: JSON.stringify({ t: "hello", origin: "https://relay.test/h/home", base: "/h/home" }) })
    const request = { t: "req", id: 1, method: "GET", path: "/v1/board/stream", headers: {} }
    relay.emit("message", { data: JSON.stringify(request) })
    relay.emit("message", { data: JSON.stringify(request) })
    await second
    releaseOld()
    await Bun.sleep(0)
    relay.emit("message", { data: JSON.stringify({ t: "abort", id: 1 }) })
    await Bun.sleep(0)
    expect(secondCancelled).toBe(true)
  })

  test("a relayed request beyond the gateway body bound is answered 413 without reaching the arm", async () => {
    const relay = relaySocket()
    let answered = false
    const link = createHomeLink({
      scope: fixtureScope(),
      identity,
      dial: () => relay.socket,
      answer: async () => {
        answered = true
        return new Response(null, { status: 204 })
      },
    })
    running.push(link)
    link.connect()
    relay.emit("open")
    relay.emit("message", { data: JSON.stringify({ t: "hello", origin: "https://relay.test/h/home", base: "/h/home" }) })
    relay.emit("message", {
      data: JSON.stringify({
        t: "req",
        id: 7,
        method: "POST",
        path: "/v1/rpc/tools",
        headers: { "content-type": "application/json" },
        body: Buffer.alloc(64 * 1024 + 1).toString("base64"),
      }),
    })
    await until(() => relay.sent.some((frame) => typeof frame === "string" && frame.includes('"t":"end"')))
    expect(answered).toBe(false)
    const controls = relay.sent
      .filter((frame): frame is string => typeof frame === "string")
      .map((frame) => JSON.parse(frame) as RelayControl)
    expect(controls).toContainEqual({
      t: "res",
      id: 7,
      status: 413,
      headers: { "cache-control": "no-store", "content-type": "application/json" },
    })
    expect(controls).toContainEqual({ t: "end", id: 7 })
  })

  test("an answer stalled above the socket buffer ceiling is aborted without closing the link", async () => {
    const clock = manualTimers()
    const relay = relaySocket(() => HOME_LINK_SEND_CEILING_BYTES + 1)
    const link = createHomeLink({
      scope: fixtureScope(),
      identity,
      dial: () => relay.socket,
      timers: clock.timers,
      now: clock.now,
      answer: async () => new Response("blocked"),
    })
    running.push(link)
    link.connect()
    relay.emit("open")
    relay.emit("message", { data: JSON.stringify({ t: "hello", origin: "https://relay.test/h/home", base: "/h/home" }) })
    relay.emit("message", {
      data: JSON.stringify({ t: "req", id: 8, method: "GET", path: "/v1/health", headers: {} }),
    })
    await until(() => clock.waits().some((wait) => wait < HOME_LINK_SEND_STALL_MS))
    clock.advance(HOME_LINK_SEND_STALL_MS)
    await until(() => relay.sent.some((frame) => typeof frame === "string" && frame.includes('"t":"abort"')))

    const controls = relay.sent
      .filter((frame): frame is string => typeof frame === "string")
      .map((frame) => JSON.parse(frame) as RelayControl)
    expect(controls).toContainEqual({ t: "abort", id: 8 })
    expect(controls).not.toContainEqual({ t: "end", id: 8 })
    expect(relay.sent.some((frame) => frame instanceof Uint8Array)).toBe(false)
    expect(link.status().state).toBe("connected")
  })

  test("an answer resumes and sends its whole body after the socket buffer drains", async () => {
    const clock = manualTimers()
    let bufferedAmount = HOME_LINK_SEND_CEILING_BYTES + 1
    const relay = relaySocket(() => bufferedAmount)
    const link = createHomeLink({
      scope: fixtureScope(),
      identity,
      dial: () => relay.socket,
      timers: clock.timers,
      now: clock.now,
      answer: async () => new Response("drained"),
    })
    running.push(link)
    link.connect()
    relay.emit("open")
    relay.emit("message", { data: JSON.stringify({ t: "hello", origin: "https://relay.test/h/home", base: "/h/home" }) })
    relay.emit("message", {
      data: JSON.stringify({ t: "req", id: 9, method: "GET", path: "/v1/health", headers: {} }),
    })
    await until(() => clock.waits().some((wait) => wait < HOME_LINK_SEND_STALL_MS))
    bufferedAmount = 0
    clock.fire()
    await until(() => relay.sent.some((frame) => typeof frame === "string" && frame.includes('"t":"end"')))

    const chunks = relay.sent
      .filter((frame): frame is Uint8Array => frame instanceof Uint8Array)
      .map((frame) => decodeChunk(frame))
    expect(chunks).toEqual([{ id: 9, data: new TextEncoder().encode("drained") }])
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

test("the HTTP relay carries upload JSON above the ordinary request limit", async () => {
  const relay = relayOn()
  let received = 0
  const link = createHomeLink({
      scope: fixtureScope(),
    relayUrl: `ws://127.0.0.1:${relay.port}/hosts`, identity,
    answer: async request => { received = (await request.arrayBuffer()).byteLength; return new Response(null, { status: 204 }) },
  })
  running.push(link)
  link.connect()
  await until(() => link.status().state === "connected")
  const body = JSON.stringify({ machine: "local", name: "sample.pdf", base64: Buffer.alloc(10 * 1024 * 1024).toString("base64") })
  const response = await fetch(`${relay.url}/h/${HOME}/v1/rpc/machines.upload`, {
    method: "POST", headers: { "sec-fetch-site": "same-origin", "content-type": "application/json" }, body,
  })
  expect(response.status).toBe(204)
  expect(received).toBe(Buffer.byteLength(body))
})


test("relay stop joins a retired generation's late body and the live socket close", async () => {
  const clock = manualTimers()
  const old = relaySocket()
  const live = relaySocket()
  const headers = Promise.withResolvers<Response>()
  const cancelled = Promise.withResolvers<void>()
  const cancellation = Promise.withResolvers<void>()
  const closeRequested = Promise.withResolvers<void>()
  const body = new ReadableStream<Uint8Array>({ cancel() { cancelled.resolve(); return cancellation.promise } })
  let dials = 0
  const link = createHomeLink({
    scope: fixtureScope(), identity, timers: clock.timers,
    dial: () => ++dials === 1 ? old.socket : { ...live.socket, close() { closeRequested.resolve() } },
    answer: async request => new URL(request.url).pathname === "/held" ? headers.promise : new Response("fresh"),
  })
  link.connect()
  old.emit("message", { data: JSON.stringify({ t: "req", id: 1, method: "GET", path: "/held", headers: {} }) })
  old.emit("close", { code: 1006, reason: "lost" })
  clock.fire()
  live.emit("message", { data: JSON.stringify({ t: "req", id: 1, method: "GET", path: "/fresh", headers: {} }) })
  await until(() => live.sent.some(frame => typeof frame === "string" && frame.includes('"t":"end"')))
  let stopped = false
  const stopping = link.stop().then(() => { stopped = true })
  await closeRequested.promise
  await Bun.sleep(0)
  const beforeHeaders = stopped
  headers.resolve(new Response(body))
  await cancelled.promise
  await Bun.sleep(0)
  const beforeCancel = { stopped, locked: body.locked }
  cancellation.resolve()
  await Bun.sleep(0)
  const beforeSocketClose = stopped
  live.emit("close", { code: 1001, reason: "stopped" })
  await stopping
  link.connect()
  expect(beforeHeaders).toBe(false)
  expect(beforeCancel).toEqual({ stopped: false, locked: true })
  expect(beforeSocketClose).toBe(false)
  expect(body.locked).toBe(false)
  expect(old.sent).toEqual([])
  expect(dials).toBe(2)
  expect(clock.waits()).toEqual([])
})
