import { MACHINE_UPLOAD_CHUNK_BYTES } from "../../../../packages/protocol/src/request-limits"
import { testClock } from "../../../../packages/protocol/src/test-clock"
import { realClock } from "../../../../packages/protocol/src/timers"
import { createDaemonRuntime } from "../runtime/daemon-runtime"
import { ANSWER_SEND_CEILING_BYTES } from "../transport/answer-frames"
import { afterEach, describe, expect, test } from "bun:test"

import { startRelay, type Relay } from "../../../relay/relay"
import { mintRelayKey, routeIdOf } from "../../../../packages/protocol/src/route-relay-wire"
import { GATEWAY_BUSY_CODE, GATEWAY_BUSY_SENTENCE, GATEWAY_BUSY_STATUS, gatewayBusyBody } from "../../../../packages/protocol/src/phone-gateway-wire"
import { LineClosed, openSealedLine, type SealSocket } from "./seal-client"
import { mintSealKey, phoneHello, PLAIN_CHUNK_HEADER_BYTES, sealFingerprint } from "./seal"
import { openSealedDoor, SEAL_BROKEN_CODE, SEALED_DOOR_LIMITS, SEAL_ADMISSION_DEADLINE_MS, SEAL_OPEN_DEADLINE_MS, SEAL_OVERLOADED_CODE, SEAL_REFUSED_CODE, SEAL_SILENT_CODE, type SealedDoorLimits } from "./sealed-door"
import { sealedSocketPair } from "../test-support/sealed-sockets"
import { BUSY_RETRY_MS, createPageTendClient } from "../../../../packages/renderer/src/client/page-client"
import { sameBuild } from "../../../../packages/protocol/src/build-version"
import { dialWebSocket, type LinkSocket, type RelayLink } from "./relay-link"
import { homeLink } from "../test-support/route-links"

const running: Array<{ stop(): Promise<void> | void }> = []
afterEach(async () => {
  for (const item of running.splice(0)) await item.stop()
  onCancel = undefined
})

const runtimes: ReturnType<typeof createDaemonRuntime>[] = []
afterEach(async () => { for (const runtime of runtimes.splice(0)) await runtime.dispose() })
const fixtureScope = () => { const runtime = createDaemonRuntime(); runtimes.push(runtime); return runtime.scope("services") }

const subtle = crypto.subtle
const text = (value: string) => new TextEncoder().encode(value)

const phonePipe = (port: number, route: string, fingerprint: string) =>
  openSealedLine({ timers: testClock({ startsAt: 0 }).timers, socket: new WebSocket(`ws://127.0.0.1:${port}/r/${route}/pipe`) as unknown as SealSocket, fingerprint })

const mintedRoute = async () => {
  const key = await mintRelayKey(subtle)
  return { key, route: await routeIdOf(subtle, key.publicJwk) }
}

const connected = async (link: RelayLink) => {
  while (link.status().state !== "connected") await Bun.sleep(10)
}

const answerLikeTheArm = async (request: Request): Promise<Response> => {
  const url = new URL(request.url)
  if (url.pathname === "/v1/health") {
    return Response.json({ ok: true, seen: Object.fromEntries(request.headers) })
  }
  if (url.pathname === "/v1/echo") {
    return new Response(await request.text(), { headers: { "content-type": "text/plain" } })
  }
  if (url.pathname === "/v1/stream") {
    let n = 0
    const stream = new ReadableStream<Uint8Array>({
      pull(controller) {
        n += 1
        controller.enqueue(text(`{"n":${n}}\n`))
        if (n === 3) controller.close()
      },
    })
    return new Response(stream, { headers: { "content-type": "application/x-ndjson" } })
  }
  if (url.pathname === "/v1/forever") {
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(text("first\n"))
      },
      cancel() {
        cancelled += 1
        onCancel?.()
      },
    })
    return new Response(stream, { headers: { "content-type": "application/x-ndjson" } })
  }
  if (url.pathname === "/v1/nothing") return new Response(null, { status: 204 })
  return new Response("not here", { status: 404 })
}
let cancelled = 0
let onCancel: (() => void) | undefined

const homeDoor = (pair: ReturnType<typeof sealedSocketPair>, key: Awaited<ReturnType<typeof mintSealKey>>) => {
  const door = openSealedDoor({ subtle: crypto.subtle, admitted: () => {}, limits: SEALED_DOOR_LIMITS, timers: testClock({ startsAt: 0 }).timers, now: testClock({ startsAt: 0 }).now, scope: fixtureScope(),
    key,
    answer: answerLikeTheArm,
    send: (bytes) => {
      if (pair.home.socket.readyState !== 1) return false
      pair.home.socket.send(bytes)
      return true
    },
    close: (code, reason) => pair.home.socket.close(code, reason),
    headers: { "x-forwarded-host": "relay.test" },
  })
  pair.home.socket.addEventListener("message", (event) => door.receive(new Uint8Array(event.data as ArrayBuffer)))
  pair.home.socket.addEventListener("close", () => door.close())
  return door
}

describe("a sealed line over a pair of sockets", () => {
  test("fetch through the seal answers like the arm: a head, a body, a stream, a nothing", async () => {
    const key = await mintSealKey(subtle)
    const pair = sealedSocketPair()
    const door = homeDoor(pair, key)
    const line = await openSealedLine({ timers: testClock({ startsAt: 0 }).timers,
      socket: pair.phone.socket,
      fingerprint: await sealFingerprint(subtle, key.publicJwk),
    })
    expect(door.sealed).toBe(true)

    const health = await line.fetch("/v1/health", { headers: { Cookie: "tend_session=abc", "x-forwarded-host": "forged" } })
    expect(health.status).toBe(200)
    const seen = (await health.json()) as { ok: boolean; seen: Record<string, string> }
    expect(seen.ok).toBe(true)
    expect(seen.seen.cookie).toBe("tend_session=abc")
    expect(seen.seen["x-forwarded-host"]).toBe("relay.test")

    const echo = await line.fetch("/v1/echo", { method: "POST", body: "a body, sealed" })
    expect(await echo.text()).toBe("a body, sealed")

    const stream = await line.fetch("/v1/stream")
    expect(stream.headers.get("content-type")).toBe("application/x-ndjson")
    expect(await stream.text()).toBe('{"n":1}\n{"n":2}\n{"n":3}\n')

    const nothing = await line.fetch("/v1/nothing")
    expect(nothing.status).toBe(204)
    expect(nothing.body).toBeNull()

    const crossed = [...pair.phone.sent, ...pair.home.sent].map((bytes) => new TextDecoder().decode(bytes)).join("")
    expect(crossed).not.toContain("tend_session")
    expect(crossed).not.toContain("a body, sealed")
    expect(crossed).not.toContain('"n":1')
    line.close()
    expect((await line.closed).code).toBe(1000)
  })

  test("cancelling an answer's body tells the home to stop; the line stays open for the next request", async () => {
    const key = await mintSealKey(subtle)
    const pair = sealedSocketPair()
    homeDoor(pair, key)
    const line = await openSealedLine({ timers: testClock({ startsAt: 0 }).timers, socket: pair.phone.socket, fingerprint: await sealFingerprint(subtle, key.publicJwk) })
    const before = cancelled
    const bodyCancelled = Promise.withResolvers<void>()
    onCancel = () => bodyCancelled.resolve()
    const forever = await line.fetch("/v1/forever")
    const reader = forever.body!.getReader()
    expect(new TextDecoder().decode((await reader.read()).value)).toBe("first\n")
    await reader.cancel()
    await bodyCancelled.promise
    onCancel = undefined
    expect(cancelled).toBe(before + 1)
    expect((await line.fetch("/v1/health")).status).toBe(200)
  })

  test("a phone holding another home's fingerprint is refused at the door, and told so", async () => {
    const key = await mintSealKey(subtle)
    const other = await mintSealKey(subtle)
    const pair = sealedSocketPair()
    const door = homeDoor(pair, key)
    await expect(
      openSealedLine({ timers: testClock({ startsAt: 0 }).timers, socket: pair.phone.socket, fingerprint: await sealFingerprint(subtle, other.publicJwk) }),
    ).rejects.toThrow(LineClosed)
    expect(door.sealed).toBe(false)
    expect(pair.home.socket.readyState).toBe(3)
  })

  test("a frame the seal will not open ends the line with the broken code and fails what was in flight", async () => {
    const key = await mintSealKey(subtle)
    const pair = sealedSocketPair()
    homeDoor(pair, key)
    const line = await openSealedLine({ timers: testClock({ startsAt: 0 }).timers, socket: pair.phone.socket, fingerprint: await sealFingerprint(subtle, key.publicJwk) })
    const forever = await line.fetch("/v1/forever")
    const reader = forever.body!.getReader()
    await reader.read()
    pair.phone.socket.send(new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17]))
    const end = await line.closed
    expect(end.code).toBe(SEAL_BROKEN_CODE)
    await expect(reader.read()).rejects.toThrow(LineClosed)
    await expect(line.fetch("/v1/health")).rejects.toThrow(LineClosed)
  })

  test("a home without the phone's welcome in time gives up", async () => {
    const key = await mintSealKey(subtle)
    const pair = sealedSocketPair()
    const clock = testClock({ startsAt: 0 })
    const opening = openSealedLine({
      timers: clock,
      socket: pair.phone.socket,
      fingerprint: await sealFingerprint(subtle, key.publicJwk),
      handshakeTimeoutMs: 50,
    })
    const refused = opening.catch(error => error)
    await clock.whenPending(pending => pending.includes(50))
    await clock.advance(50)
    expect(await refused).toBeInstanceOf(Error)
    expect(await refused).toMatchObject({ message: expect.stringContaining("did not answer the hello in time") })
  })
})

describe("the door's ceiling sees its own seal chain", () => {
  test("an answer pauses on frames taken in but not yet sealed, not only on the socket's own count", async () => {
    const key = await mintSealKey(subtle)
    const pair = sealedSocketPair()
    let release: (() => void) | undefined
    const held = new Promise<void>((resolve) => {
      release = resolve
    })
    let holding = false
    const bound = subtle as unknown as Record<string, (...args: unknown[]) => unknown>
    const slowSubtle = Object.assign(
      Object.fromEntries(
        ["deriveBits", "digest", "exportKey", "generateKey", "importKey", "decrypt"].map((name) => [
          name,
          (...args: unknown[]) => bound[name]!.apply(subtle, args),
        ]),
      ),
      {
        encrypt: async (...args: Parameters<SubtleCrypto["encrypt"]>) => {
          if (holding) await held
          return subtle.encrypt(...args)
        },
      },
    ) as unknown as SubtleCrypto
    const chunk = new Uint8Array(1024 * 1024).fill(7)
    let pulled = 0
    let paused: (() => void) | undefined
    const firstPause = new Promise<void>((resolve) => {
      paused = resolve
    })
    let released = false
    const polls: Array<() => void> = []
    const timers = {
      setTimeout: (callback: () => void, delayMs: number) => {
        if (delayMs === SEAL_OPEN_DEADLINE_MS || delayMs === SEAL_ADMISSION_DEADLINE_MS) return callback
        if (released) setTimeout(callback, 0)
        else {
          polls.push(callback)
          paused?.()
        }
        return callback
      },
      clearTimeout: (handle: unknown) => {
        const at = polls.indexOf(handle as () => void)
        if (at !== -1) polls.splice(at, 1)
      },
    }
    const door = openSealedDoor({ admitted: () => {}, limits: SEALED_DOOR_LIMITS, now: testClock({ startsAt: 0 }).now, scope: fixtureScope(),
      key,
      subtle: slowSubtle,
      timers,
      answer: async (_request, admit) => {
        admit()
        return new Response(
          new ReadableStream<Uint8Array>({
            pull(controller) {
              if (pulled === 16) return controller.close()
              pulled += 1
              controller.enqueue(chunk)
            },
          }),
        )
      },
      send: (bytes) => {
        pair.home.socket.send(bytes)
        return true
      },
      close: (code, reason) => pair.home.socket.close(code, reason),
      buffered: () => 0,
    })
    pair.home.socket.addEventListener("message", (event) => door.receive(new Uint8Array(event.data as ArrayBuffer)))
    const line = await openSealedLine({ timers: testClock({ startsAt: 0 }).timers,
      socket: pair.phone.socket,
      fingerprint: await sealFingerprint(subtle, key.publicJwk),
    })
    expect(door.sealed).toBe(true)
    holding = true

    const answer = line.fetch("/v1/bulk")
    await firstPause
    expect(pulled).toBeLessThanOrEqual(6)

    holding = false
    released = true
    release?.()
    for (const poll of polls.splice(0)) poll()
    const body = new Uint8Array(await (await answer).arrayBuffer())
    expect(pulled).toBe(16)
    expect(body.byteLength).toBe(16 * chunk.byteLength)
    line.close()
  })
})

describe("a sealed line through the relay", () => {
  const relayOn = () => {
    const relay: Relay = startRelay({ hostname: "127.0.0.1", port: 0, clock: realClock, random: (count) => crypto.getRandomValues(new Uint8Array(count)), subtle: crypto.subtle, build: "test", publicUrl: null, wait: Bun.sleep, report: () => {} })
    running.push(relay)
    return relay
  }

  test("the phone reaches the home; the relay's socket carries only ciphertext; the arm hears the away door", async () => {
    const relay = relayOn()
    const sealKey = await mintSealKey(subtle)
    const { key, route } = await mintedRoute()
    const crossed: string[] = []
    const seenByArm: Array<Record<string, string>> = []
    const link: RelayLink = homeLink({ log: { info: () => {} },  subtle: crypto.subtle, timers: testClock({ startsAt: 0 }).timers, now: testClock({ startsAt: 0 }).now,
    scope: fixtureScope(),
      relayUrl: `ws://127.0.0.1:${relay.port}`,
      key,
      route,
      sealKey,
      answer: async (request) => {
        seenByArm.push(Object.fromEntries(request.headers))
        return answerLikeTheArm(request)
      },
      dial: (url) => {
        const socket = new WebSocket(url) as unknown as LinkSocket
        const tapped: LinkSocket = {
          get binaryType() { return socket.binaryType },
          set binaryType(value: string) { socket.binaryType = value },
          get readyState() { return socket.readyState },
          get bufferedAmount() { return socket.bufferedAmount },
          send: (data) => {
            crossed.push(typeof data === "string" ? data : new TextDecoder().decode(data))
            socket.send(data)
          },
          close: (code, reason) => socket.close(code, reason),
          addEventListener: ((type: string, listener: (event: unknown) => void) => {
            if (type === "message") {
              socket.addEventListener("message", (event) => {
                crossed.push(
                  typeof event.data === "string" ? event.data : new TextDecoder().decode(new Uint8Array(event.data as ArrayBuffer)),
                )
                listener(event)
              })
              return
            }
            socket.addEventListener(type as "open", listener as () => void)
          }) as LinkSocket["addEventListener"],
        }
        return tapped
      },
    })
    running.push(link)
    link.connect()
    await connected(link)

    const line = await phonePipe(relay.port, route, await sealFingerprint(subtle, sealKey.publicJwk))
    expect(link.pipes).toBe(1)
    const health = await line.fetch("/v1/health", { headers: { cookie: "tend_session=deadbeef" } })
    expect(health.status).toBe(200)
    expect(((await health.json()) as { ok: boolean }).ok).toBe(true)
    const stream = await line.fetch("/v1/stream")
    expect(await stream.text()).toBe('{"n":1}\n{"n":2}\n{"n":3}\n')
    const echo = await line.fetch("/v1/echo", { method: "POST", body: "the secret plan" })
    expect(await echo.text()).toBe("the secret plan")

    expect(seenByArm[0]?.["x-forwarded-host"]).toBe(`127.0.0.1:${relay.port}`)
    expect(seenByArm[0]?.["x-forwarded-proto"]).toBe("https")
    expect(seenByArm[0]?.cookie).toBe("tend_session=deadbeef")

    const everything = crossed.join("\n")
    expect(everything).toContain('"pipe-open"')
    expect(everything).not.toContain("tend_session")
    expect(everything).not.toContain("deadbeef")
    expect(everything).not.toContain("the secret plan")
    expect(everything).not.toContain('"n":1')
    expect(everything).not.toContain("/v1/health")

    line.close()
    while (link.pipes !== 0) await Bun.sleep(10)
    expect(link.pipes).toBe(0)
  })

  test("a carried door answers busy over its slots and the phone's line carries on", async () => {
    const relay = relayOn()
    const sealKey = await mintSealKey(subtle)
    const { key, route } = await mintedRoute()
    const held = Promise.withResolvers<void>()
    const heldBody = () => new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(text("held"))
        void held.promise.then(() => {
          try { controller.close() } catch {
          }
        })
      },
    })
    const link: RelayLink = homeLink({ dial: dialWebSocket, log: { info: () => {} },  subtle: crypto.subtle, timers: testClock({ startsAt: 0 }).timers, now: testClock({ startsAt: 0 }).now,
    scope: fixtureScope(),
      relayUrl: `ws://127.0.0.1:${relay.port}`,
      key,
      route,
      sealKey,
      answer: async (request) => new URL(request.url).pathname === "/v1/held"
        ? new Response(heldBody())
        : answerLikeTheArm(request),
    })
    running.push(link)
    link.connect()
    await connected(link)

    const line = await phonePipe(relay.port, route, await sealFingerprint(subtle, sealKey.publicJwk))
    const first = await line.fetch("/v1/held")
    for (let i = 1; i < SEALED_DOOR_LIMITS.requestsInFlight; i += 1) await line.fetch("/v1/held")
    const refused = await line.fetch("/v1/health")
    expect(refused.status).toBe(GATEWAY_BUSY_STATUS)
    expect(await refused.json()).toEqual(JSON.parse(gatewayBusyBody()))
    held.resolve()
    expect(new TextDecoder().decode(new Uint8Array(await first.arrayBuffer()))).toBe("held")
    expect((await line.fetch("/v1/health")).status).toBe(200)
    line.close()
  })

  test("when the link drops, the phone's line ends as home-away; a wrong fingerprint is refused with the seal's code", async () => {
    const relay = relayOn()
    const sealKey = await mintSealKey(subtle)
    const { key, route } = await mintedRoute()
    const link = homeLink({ dial: dialWebSocket, log: { info: () => {} },  subtle: crypto.subtle, timers: testClock({ startsAt: 0 }).timers, now: testClock({ startsAt: 0 }).now,
    scope: fixtureScope(),
      relayUrl: `ws://127.0.0.1:${relay.port}`,
      key,
      route,
      sealKey,
      answer: answerLikeTheArm,
    })
    running.push(link)
    link.connect()
    await connected(link)

    const other = await mintSealKey(subtle)
    const refused = await phonePipe(relay.port, route, await sealFingerprint(subtle, other.publicJwk)).catch(
      (error: unknown) => error,
    )
    expect(refused).toBeInstanceOf(LineClosed)
    expect((refused as LineClosed).code).toBe(SEAL_REFUSED_CODE)

    const line = await phonePipe(relay.port, route, await sealFingerprint(subtle, sealKey.publicJwk))
    const forever = await line.fetch("/v1/forever")
    const reader = forever.body!.getReader()
    await reader.read()
    link.disconnect()
    expect((await line.closed).code).toBe(4502)
    await expect(reader.read()).rejects.toThrow(LineClosed)
  })
})

test("a sealed upload carries one whole piece of a file", async () => {
  const key = await mintSealKey(subtle)
  const pair = sealedSocketPair()
  let received = 0
  const door = openSealedDoor({ subtle: crypto.subtle, admitted: () => {}, limits: SEALED_DOOR_LIMITS, timers: testClock({ startsAt: 0 }).timers, now: testClock({ startsAt: 0 }).now, scope: fixtureScope(),
    key,
    answer: async request => {
      received = (await request.arrayBuffer()).byteLength
      return new Response(null, { status: 204 })
    },
    send: bytes => { pair.home.socket.send(bytes); return true },
    close: (code, reason) => pair.home.socket.close(code, reason),
  })
  pair.home.socket.addEventListener("message", event => door.receive(new Uint8Array(event.data as ArrayBuffer)))
  const line = await openSealedLine({ timers: testClock({ startsAt: 0 }).timers, socket: pair.phone.socket, fingerprint: await sealFingerprint(subtle, key.publicJwk) })
  try {
    const body = JSON.stringify({ machine: "local", upload: "u-1", offset: 0, data: Buffer.alloc(MACHINE_UPLOAD_CHUNK_BYTES).toString("base64") })
    const response = await line.fetch("/v1/rpc/machines.upload.append", { method: "POST", body })
    expect(response.status).toBe(204)
    expect(received).toBe(Buffer.byteLength(body))
  } finally {
    line.close()
    door.close()
  }
})

test("a failed sealed response head cancels an idle upstream stream", async () => {
  const key = await mintSealKey(subtle)
  const pair = sealedSocketPair()
  let cancellations = 0
  let sends = 0
  const upstream = new ReadableStream<Uint8Array>({ cancel() { cancellations++ } })
  const door = openSealedDoor({ subtle: crypto.subtle, admitted: () => {}, limits: SEALED_DOOR_LIMITS, timers: testClock({ startsAt: 0 }).timers, now: testClock({ startsAt: 0 }).now, scope: fixtureScope(),
    key, answer: async () => new Response(upstream),
    send: bytes => {
      if (++sends > 1) return false
      pair.home.socket.send(bytes)
      return true
    },
    close: (code, reason) => pair.home.socket.close(code, reason),
  })
  pair.home.socket.addEventListener("message", event => door.receive(new Uint8Array(event.data as ArrayBuffer)))
  const line = await openSealedLine({ timers: testClock({ startsAt: 0 }).timers, socket: pair.phone.socket, fingerprint: await sealFingerprint(subtle, key.publicJwk) })
  const fetch = line.fetch("/v1/board/stream").catch(() => undefined)
  try {
    for (let i = 0; i < 100 && sends < 2; i++) await new Promise(resolve => setTimeout(resolve, 1))
    expect(sends).toBeGreaterThan(1)
    await new Promise(resolve => setTimeout(resolve, 0))
    expect(cancellations).toBe(1)
    expect(upstream.locked).toBe(false)
  } finally {
    line.close()
    door.close()
    await fetch
  }
})

test("a whole upload piece crosses a real relay's sealed WebSocket", async () => {
  const relay = startRelay({ hostname: "127.0.0.1", port: 0, clock: realClock, random: (count) => crypto.getRandomValues(new Uint8Array(count)), subtle: crypto.subtle, build: "test", publicUrl: null, wait: Bun.sleep, report: () => {} })
  running.push(relay)
  const sealKey = await mintSealKey(subtle)
  const { key, route } = await mintedRoute()
  let received = 0
  const link = homeLink({ dial: dialWebSocket, log: { info: () => {} },  subtle: crypto.subtle, timers: testClock({ startsAt: 0 }).timers, now: testClock({ startsAt: 0 }).now,
    scope: fixtureScope(),
    relayUrl: `ws://127.0.0.1:${relay.port}`, key, route, sealKey,
    answer: async request => { received = (await request.arrayBuffer()).byteLength; return new Response(null, { status: 204 }) },
  })
  running.push(link)
  link.connect()
  await connected(link)
  const line = await phonePipe(relay.port, route, await sealFingerprint(subtle, sealKey.publicJwk))
  try {
    const body = JSON.stringify({ machine: "local", upload: "u-1", offset: 0, data: Buffer.alloc(MACHINE_UPLOAD_CHUNK_BYTES).toString("base64") })
    const response = await line.fetch("/v1/rpc/machines.upload.append", { method: "POST", body })
    expect(response.status).toBe(204)
    expect(received).toBe(Buffer.byteLength(body))
  } finally { line.close() }
})

test('sealed door close joins late answer headers and body cancellation', async () => {
  const key = await mintSealKey(subtle)
  const pair = sealedSocketPair()
  const requested = Promise.withResolvers<void>()
  const headers = Promise.withResolvers<Response>()
  const cancelled = Promise.withResolvers<void>()
  const release = Promise.withResolvers<void>()
  const body = new ReadableStream<Uint8Array>({ cancel() { cancelled.resolve(); return release.promise } })
  const door = openSealedDoor({ subtle: crypto.subtle, admitted: () => {}, limits: SEALED_DOOR_LIMITS, timers: testClock({ startsAt: 0 }).timers, now: testClock({ startsAt: 0 }).now, scope: fixtureScope(),
    key, answer: () => { requested.resolve(); return headers.promise },
    send: bytes => { pair.home.socket.send(bytes); return true },
    close: (code,reason) => pair.home.socket.close(code,reason),
  })
  pair.home.socket.addEventListener('message', event => door.receive(new Uint8Array(event.data as ArrayBuffer)))
  const line = await openSealedLine({ timers: testClock({ startsAt: 0 }).timers,socket:pair.phone.socket,fingerprint:await sealFingerprint(subtle,key.publicJwk)})
  const response = line.fetch('/v1/board/stream').catch(() => undefined)
  await requested.promise
  let closed = false
  const closing = Promise.resolve(door.close()).then(() => { closed = true })
  headers.resolve(new Response(body))
  await cancelled.promise
  await Bun.sleep(0)
  const held = {closed,locked:body.locked}
  release.resolve()
  await closing
  line.close(); await response
  expect(held).toEqual({closed:false,locked:true})
  expect(body.locked).toBe(false)
})

describe("the door's admission", () => {
  const admittedDoor = (options: {
    pair: ReturnType<typeof sealedSocketPair>
    key: Awaited<ReturnType<typeof mintSealKey>>
    limits: SealedDoorLimits
    answer: (request: Request) => Promise<Response>
    subtle?: SubtleCrypto
  }) => {
    const closed: Array<{ code: number; reason: string }> = []
    const door = openSealedDoor({ admitted: () => {}, timers: testClock({ startsAt: 0 }).timers, now: testClock({ startsAt: 0 }).now, scope: fixtureScope(),
      key: options.key,
      limits: options.limits,
      subtle: options.subtle ?? crypto.subtle,
      answer: options.answer,
      send: (bytes) => {
        if (options.pair.home.socket.readyState !== 1) return false
        options.pair.home.socket.send(bytes)
        return true
      },
      close: (code, reason) => {
        closed.push({ code, reason })
        options.pair.home.socket.close(code, reason)
      },
    })
    options.pair.home.socket.addEventListener("message", (event) => door.receive(new Uint8Array(event.data as ArrayBuffer)))
    return { door, closed }
  }

  const heldAnswers = () => {
    const gate = Promise.withResolvers<void>()
    const answer = async (request: Request): Promise<Response> => {
      if (new URL(request.url).pathname !== "/v1/held") return answerLikeTheArm(request)
      return new Response(new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(text("held"))
          void gate.promise.then(() => {
            try { controller.close() } catch {
            }
          })
        },
      }))
    }
    return { gate, answer }
  }

  const phoneAt = async (pair: ReturnType<typeof sealedSocketPair>, key: Awaited<ReturnType<typeof mintSealKey>>) =>
    openSealedLine({ timers: testClock({ startsAt: 0 }).timers, socket: pair.phone.socket, fingerprint: await sealFingerprint(subtle, key.publicJwk) })

  test("a request over the door's slots answers busy and the seal carries on", async () => {
    const key = await mintSealKey(subtle)
    const pair = sealedSocketPair()
    const { gate, answer } = heldAnswers()
    let answered = 0
    const { door } = admittedDoor({
      pair,
      key,
      limits: { ...SEALED_DOOR_LIMITS, requestsInFlight: 1 },
      answer: async (request) => {
        answered += 1
        return answer(request)
      },
    })
    const line = await phoneAt(pair, key)
    const first = await line.fetch("/v1/held")
    expect(first.status).toBe(200)
    const refused = await line.fetch("/v1/health")
    expect(refused.status).toBe(GATEWAY_BUSY_STATUS)
    expect(await refused.json()).toEqual({ error: { code: GATEWAY_BUSY_CODE, message: GATEWAY_BUSY_SENTENCE } })
    expect(answered).toBe(1)
    expect(door.sealed).toBe(true)
    gate.resolve()
    expect(await first.text()).toBe("held")
    expect((await line.fetch("/v1/health")).status).toBe(200)
    line.close()
  })

  test("two requests inside the door's slots both answer while a third is refused", async () => {
    const key = await mintSealKey(subtle)
    const pair = sealedSocketPair()
    const { gate, answer } = heldAnswers()
    admittedDoor({ pair, key, limits: { ...SEALED_DOOR_LIMITS, requestsInFlight: 2 }, answer })
    const line = await phoneAt(pair, key)
    const first = await line.fetch("/v1/held")
    const second = await line.fetch("/v1/held")
    expect((await line.fetch("/v1/health")).status).toBe(GATEWAY_BUSY_STATUS)
    gate.resolve()
    expect(await first.text()).toBe("held")
    expect(await second.text()).toBe("held")
    expect((await line.fetch("/v1/health")).status).toBe(200)
    line.close()
  })

  test("parked waits holding every slot leave the phone's ordinary request answered by its busy retry once a wait ends, never failed", async () => {
    const key = await mintSealKey(subtle)
    const pair = sealedSocketPair()
    const { gate, answer } = heldAnswers()
    let refusedBusy = 0
    admittedDoor({
      pair,
      key,
      limits: { ...SEALED_DOOR_LIMITS, requestsInFlight: 2 },
      answer: async (request) => new URL(request.url).pathname === "/v1/rpc/sessions.archive" ? Response.json({ archived: true }) : answer(request),
    })
    const line = await phoneAt(pair, key)
    const parked = [await line.fetch("/v1/held"), await line.fetch("/v1/held")]
    const clock = testClock({ startsAt: 0 })
    const client = createPageTendClient({
      buildRule: sameBuild,
      isolatedViews: null,
      fetch: async (path, init) => {
        const response = await line.fetch(path, init as Parameters<typeof line.fetch>[1])
        if (response.status === GATEWAY_BUSY_STATUS) refusedBusy += 1
        return response
      },
      timers: clock.timers,
      now: clock.now,
      leaseId: () => "lease",
      report: () => {},
    })
    const asked = client.rpc("sessions.archive", { id: "s-1" })
    await clock.whenPending((pending) => pending.includes(BUSY_RETRY_MS[0]!))
    expect(refusedBusy).toBe(1)
    gate.resolve()
    expect(await Promise.all(parked.map((response) => response.text()))).toEqual(["held", "held"])
    await clock.advance(BUSY_RETRY_MS[0]!)
    expect(await asked).toEqual({ archived: true })
    expect(refusedBusy).toBe(1)
    await client.stop()
    line.close()
  })

  test("a second frame before the seal opens is refused before any answer runs", async () => {
    const key = await mintSealKey(subtle)
    const pair = sealedSocketPair()
    let answered = 0
    const { door, closed } = admittedDoor({
      pair,
      key,
      limits: { ...SEALED_DOOR_LIMITS, presealFrames: 1 },
      answer: async (request) => {
        answered += 1
        return answerLikeTheArm(request)
      },
    })
    const hello = await phoneHello(subtle, await sealFingerprint(subtle, key.publicJwk))
    door.receive(hello.hello)
    door.receive(hello.hello)
    expect(closed.at(-1)?.code).toBe(SEAL_OVERLOADED_CODE)
    expect(answered).toBe(0)
  })

  test("a body over the door's frame bound crosses in bound-sized frames, every byte", async () => {
    const key = await mintSealKey(subtle)
    const pair = sealedSocketPair()
    const body = new Uint8Array(700).fill(7)
    admittedDoor({
      pair,
      key,
      limits: { ...SEALED_DOOR_LIMITS, frameBytes: 256 },
      answer: async (request) => {
        if (new URL(request.url).pathname !== "/v1/bulk") return answerLikeTheArm(request)
        return new Response(new ReadableStream<Uint8Array>({
          start(controller) {
            controller.enqueue(body)
            controller.close()
          },
        }))
      },
    })
    const line = await phoneAt(pair, key)
    const bulk = await line.fetch("/v1/bulk")
    expect(new Uint8Array(await bulk.arrayBuffer())).toEqual(body)
    expect(pair.home.sent).toHaveLength(6)
    expect((await line.fetch("/v1/health")).status).toBe(200)
    line.close()
  })

  test("a body at the door's frame bound crosses in one frame", async () => {
    const key = await mintSealKey(subtle)
    const pair = sealedSocketPair()
    const body = new Uint8Array(251).fill(9)
    admittedDoor({
      pair,
      key,
      limits: { ...SEALED_DOOR_LIMITS, frameBytes: 256 },
      answer: async (request) => {
        if (new URL(request.url).pathname !== "/v1/bulk") return answerLikeTheArm(request)
        return new Response(new ReadableStream<Uint8Array>({
          start(controller) {
            controller.enqueue(body)
            controller.close()
          },
        }))
      },
    })
    const line = await phoneAt(pair, key)
    const bulk = await line.fetch("/v1/bulk")
    expect(new Uint8Array(await bulk.arrayBuffer())).toEqual(body)
    expect(pair.home.sent).toHaveLength(4)
    expect((await line.fetch("/v1/health")).status).toBe(200)
    line.close()
  })

  test("an answer head over the door's frame bound fails that request alone", async () => {
    const key = await mintSealKey(subtle)
    const pair = sealedSocketPair()
    const { door } = admittedDoor({
      pair,
      key,
      limits: { ...SEALED_DOOR_LIMITS, frameBytes: 256 },
      answer: async (request) => {
        if (new URL(request.url).pathname !== "/v1/huge-head") return answerLikeTheArm(request)
        return new Response("ok", { headers: { "x-big": "y".repeat(600) } })
      },
    })
    const line = await phoneAt(pair, key)
    await expect(line.fetch("/v1/huge-head")).rejects.toThrow("The home aborted the answer.")
    expect(door.sealed).toBe(true)
    expect((await line.fetch("/v1/health")).status).toBe(200)
    line.close()
  })

  test("an answer that throws aborts only its own request", async () => {
    const key = await mintSealKey(subtle)
    const pair = sealedSocketPair()
    admittedDoor({
      pair,
      key,
      limits: SEALED_DOOR_LIMITS,
      answer: async (request) => {
        if (new URL(request.url).pathname !== "/v1/boom") return answerLikeTheArm(request)
        throw new Error("boom")
      },
    })
    const line = await phoneAt(pair, key)
    await expect(line.fetch("/v1/boom")).rejects.toThrow("The home aborted the answer.")
    expect((await line.fetch("/v1/health")).status).toBe(200)
    line.close()
  })

  test("a burst past the door's staged frames is refused before any answer runs", async () => {
    const key = await mintSealKey(subtle)
    const pair = sealedSocketPair()
    let answered = 0
    const gate = Promise.withResolvers<void>()
    let holding = false
    const bound = subtle as unknown as Record<string, (...args: unknown[]) => unknown>
    const slowSubtle = Object.assign(
      Object.fromEntries(
        ["deriveBits", "digest", "exportKey", "generateKey", "importKey", "encrypt"].map((name) => [
          name,
          (...args: unknown[]) => bound[name]!.apply(subtle, args),
        ]),
      ),
      {
        decrypt: async (...args: Parameters<SubtleCrypto["decrypt"]>) => {
          if (holding) await gate.promise
          return subtle.decrypt(...args)
        },
      },
    ) as unknown as SubtleCrypto
    admittedDoor({
      pair,
      key,
      subtle: slowSubtle,
      limits: { ...SEALED_DOOR_LIMITS, stagedFrames: 1 },
      answer: async (request) => {
        answered += 1
        return answerLikeTheArm(request)
      },
    })
    const line = await phoneAt(pair, key)
    holding = true
    const flying = [
      line.fetch("/v1/health").catch(() => undefined),
      line.fetch("/v1/health").catch(() => undefined),
      line.fetch("/v1/health").catch(() => undefined),
    ]
    expect((await line.closed).code).toBe(SEAL_OVERLOADED_CODE)
    expect(answered).toBe(0)
    holding = false
    gate.resolve()
    await Promise.all(flying)
  })

  test("a frame past the door's staged bytes is refused busy before any answer runs, and the line stays up", async () => {
    const key = await mintSealKey(subtle)
    const pair = sealedSocketPair()
    let answered = 0
    admittedDoor({
      pair,
      key,
      limits: { ...SEALED_DOOR_LIMITS, stagedBytes: 256 },
      answer: async (request) => {
        answered += 1
        return answerLikeTheArm(request)
      },
    })
    const line = await phoneAt(pair, key)
    const refused = await line.fetch("/v1/echo", { method: "POST", body: "x".repeat(400) })
    expect(refused.status).toBe(GATEWAY_BUSY_STATUS)
    expect(await refused.json()).toEqual(JSON.parse(gatewayBusyBody()))
    expect(answered).toBe(0)
    expect((await line.fetch("/v1/health")).status).toBe(200)
    line.close()
  })

  test("a second frame past the door's staged bytes while the first is still held closes the line", async () => {
    const key = await mintSealKey(subtle)
    const pair = sealedSocketPair()
    const gate = Promise.withResolvers<void>()
    let holding = false
    const bound = subtle as unknown as Record<string, (...args: unknown[]) => unknown>
    const slowSubtle = Object.assign(
      Object.fromEntries(
        ["deriveBits", "digest", "exportKey", "generateKey", "importKey", "encrypt"].map((name) => [
          name,
          (...args: unknown[]) => bound[name]!.apply(subtle, args),
        ]),
      ),
      {
        decrypt: async (...args: Parameters<SubtleCrypto["decrypt"]>) => {
          if (holding) await gate.promise
          return subtle.decrypt(...args)
        },
      },
    ) as unknown as SubtleCrypto
    let answered = 0
    admittedDoor({
      pair,
      key,
      subtle: slowSubtle,
      limits: { ...SEALED_DOOR_LIMITS, stagedBytes: 256 },
      answer: async (request) => {
        answered += 1
        return answerLikeTheArm(request)
      },
    })
    const line = await phoneAt(pair, key)
    holding = true
    const flying = [
      line.fetch("/v1/echo", { method: "POST", body: "x".repeat(400) }).catch(() => undefined),
      line.fetch("/v1/echo", { method: "POST", body: "y".repeat(400) }).catch(() => undefined),
    ]
    expect((await line.closed).code).toBe(SEAL_OVERLOADED_CODE)
    expect(answered).toBe(0)
    holding = false
    gate.resolve()
    await Promise.all(flying)
  })

  test("a frame past the door's frame bound never reaches an answer", async () => {
    const key = await mintSealKey(subtle)
    const pair = sealedSocketPair()
    let answered = 0
    admittedDoor({
      pair,
      key,
      limits: { ...SEALED_DOOR_LIMITS, frameBytes: 512 },
      answer: async (request) => {
        answered += 1
        return answerLikeTheArm(request)
      },
    })
    const line = await phoneAt(pair, key)
    const flying = line.fetch("/v1/echo", { method: "POST", body: "x".repeat(600) }).catch(() => undefined)
    expect((await line.closed).code).toBe(SEAL_BROKEN_CODE)
    expect(answered).toBe(0)
    await flying
  })

  test("a door refuses limits that cannot admit a frame", async () => {
    const key = await mintSealKey(subtle)
    expect(() => admittedDoor({ pair: sealedSocketPair(), key, limits: { ...SEALED_DOOR_LIMITS, frameBytes: PLAIN_CHUNK_HEADER_BYTES }, answer: answerLikeTheArm }))
      .toThrow("the frame bound must be larger than a frame's header")
  })

  test("the shipped door admits sixteen requests at once, keeping a stalled connection's held answers under three hundred megabytes", () => {
    expect(SEALED_DOOR_LIMITS.requestsInFlight).toBe(16)
    expect(SEALED_DOOR_LIMITS.requestsInFlight * (ANSWER_SEND_CEILING_BYTES + SEALED_DOOR_LIMITS.frameBytes)).toBeLessThan(300 * 1024 * 1024)
  })
})

describe("a pipe that never seals", () => {
  test("is closed once SEAL_OPEN_DEADLINE_MS passes without a hello, and a sealed one is not", async () => {
    const key = await mintSealKey(subtle)
    const clock = testClock({ startsAt: 0 })
    const closes: Array<{ code: number; reason: string }> = []
    openSealedDoor({ subtle: crypto.subtle, admitted: () => {}, limits: SEALED_DOOR_LIMITS, timers: clock.timers, now: clock.now, scope: fixtureScope(), key,
      answer: answerLikeTheArm, send: () => true, close: (code, reason) => { closes.push({ code, reason }) } })
    await clock.advance(SEAL_OPEN_DEADLINE_MS - 1)
    expect(closes).toEqual([])
    await clock.advance(1)
    expect(closes).toEqual([{ code: SEAL_SILENT_CODE, reason: "the pipe did not seal in time" }])

    const pair = sealedSocketPair()
    const sealedClock = testClock({ startsAt: 0 })
    const sealedCloses: number[] = []
    const door = openSealedDoor({ subtle: crypto.subtle, admitted: () => {}, limits: SEALED_DOOR_LIMITS, timers: sealedClock.timers, now: sealedClock.now, scope: fixtureScope(), key,
      answer: answerLikeTheArm,
      send: (bytes) => { pair.home.socket.send(bytes); return true },
      close: (code) => { sealedCloses.push(code) } })
    pair.home.socket.addEventListener("message", (event) => door.receive(new Uint8Array(event.data as ArrayBuffer)))
    const line = await openSealedLine({ timers: sealedClock.timers, socket: pair.phone.socket, fingerprint: await sealFingerprint(subtle, key.publicJwk) })
    await sealedClock.advance(SEAL_OPEN_DEADLINE_MS * 2)
    expect(sealedCloses).toEqual([])
    line.close()
  })
})

describe("a sealed pipe that never opens a device session", () => {
  test("is closed once SEAL_ADMISSION_DEADLINE_MS passes after its seal, and one whose answer admits a device is told admitted once and kept", async () => {
    const key = await mintSealKey(subtle)
    const run = async (admits: boolean) => {
      const pair = sealedSocketPair()
      const clock = testClock({ startsAt: 0 })
      const closes: number[] = []
      let admitted = 0
      const door = openSealedDoor({ subtle: crypto.subtle, limits: SEALED_DOOR_LIMITS, timers: clock.timers, now: clock.now, scope: fixtureScope(), key,
        answer: async (request, admit) => { if (admits) admit(); return answerLikeTheArm(request) },
        send: (bytes) => { pair.home.socket.send(bytes); return true },
        close: (code) => { closes.push(code) },
        admitted: () => { admitted += 1 } })
      pair.home.socket.addEventListener("message", (event) => door.receive(new Uint8Array(event.data as ArrayBuffer)))
      const line = await openSealedLine({ timers: clock.timers, socket: pair.phone.socket, fingerprint: await sealFingerprint(subtle, key.publicJwk) })
      await line.fetch("/v1/health")
      await line.fetch("/v1/health")
      await clock.advance(SEAL_ADMISSION_DEADLINE_MS)
      line.close()
      return { closes, admitted }
    }
    expect(await run(false)).toEqual({ closes: [SEAL_SILENT_CODE], admitted: 0 })
    expect(await run(true)).toEqual({ closes: [], admitted: 1 })
  })

  test("counts only idle time against SEAL_ADMISSION_DEADLINE_MS: a slow pairing request is never cut, and the wait starts again once it is answered", async () => {
    const key = await mintSealKey(subtle)
    const pair = sealedSocketPair()
    const clock = testClock({ startsAt: 0 })
    const closes: number[] = []
    let release!: () => void
    const held = new Promise<void>((resolve) => { release = resolve })
    let started!: () => void
    const reached = new Promise<void>((resolve) => { started = resolve })
    const door = openSealedDoor({ subtle: crypto.subtle, limits: SEALED_DOOR_LIMITS, timers: clock.timers, now: clock.now, scope: fixtureScope(), key,
      answer: async (request) => { started(); await held; return answerLikeTheArm(request) },
      send: (bytes) => { pair.home.socket.send(bytes); return true },
      close: (code) => { closes.push(code) },
      admitted: () => {} })
    pair.home.socket.addEventListener("message", (event) => door.receive(new Uint8Array(event.data as ArrayBuffer)))
    const line = await openSealedLine({ timers: clock.timers, socket: pair.phone.socket, fingerprint: await sealFingerprint(subtle, key.publicJwk) })
    await clock.advance(SEAL_ADMISSION_DEADLINE_MS - 5_000)
    const answered = line.fetch("/v1/pair", { method: "POST" })
    await reached
    await clock.advance(SEAL_ADMISSION_DEADLINE_MS * 2)
    expect(closes).toEqual([])
    release()
    await answered
    await clock.advance(SEAL_ADMISSION_DEADLINE_MS - 1)
    expect(closes).toEqual([])
    await clock.advance(1)
    expect(closes).toEqual([SEAL_SILENT_CODE])
    line.close()
  })
})
