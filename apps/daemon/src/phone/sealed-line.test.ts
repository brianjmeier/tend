import { createDaemonRuntime } from "../runtime/daemon-runtime"
/**
 * A sealed line end to end: the phone's client (seal-client.ts) against the
 * home's door (sealed-door.ts) — first over a pair of fake sockets, then
 * through the real relay into a real home link, with a tap on the relay's
 * socket proving the relay carried nothing it could read.
 */
import { afterEach, describe, expect, test } from "bun:test"

import { startRelay, type Relay } from "../../../relay/relay"
import { createHomeLink, type HomeLink, type LinkSocket } from "./home-link"
import { LineClosed, openSealedLine, type SealSocket } from "./seal-client"
import { mintSealKey, sealFingerprint } from "./seal"
import { openSealedDoor, SEAL_BROKEN_CODE, SEAL_REFUSED_CODE } from "./sealed-door"

const running: Array<{ stop(): Promise<void> | void }> = []
afterEach(async () => {
  for (const item of running.splice(0)) await item.stop()
})

const runtimes: ReturnType<typeof createDaemonRuntime>[] = []
afterEach(async () => { for (const runtime of runtimes.splice(0)) await runtime.dispose() })
const fixtureScope = () => { const runtime = createDaemonRuntime(); runtimes.push(runtime); return runtime.scope("services") }

const subtle = crypto.subtle
const text = (value: string) => new TextEncoder().encode(value)

/** Two sockets wired to each other in process, delivering in order. */
const socketPair = () => {
  type Side = {
    listeners: Record<string, Array<(event?: unknown) => void>>
    socket: SealSocket & { readyState: number }
    sent: Uint8Array[]
  }
  const make = (): Side => {
    const listeners: Record<string, Array<(event?: unknown) => void>> = {}
    const side: Side = {
      listeners,
      sent: [],
      socket: {
        binaryType: "arraybuffer",
        readyState: 1,
        send: (data) => {
          side.sent.push(data)
          const other = side === a ? b : a
          queueMicrotask(() => {
            if (other.socket.readyState !== 1) return
            for (const listener of other.listeners.message ?? []) listener({ data: data.slice() })
          })
        },
        close: (code = 1000, reason = "") => {
          for (const each of [a, b]) {
            if (each.socket.readyState !== 1) continue
            each.socket.readyState = 3
            queueMicrotask(() => {
              for (const listener of each.listeners.close ?? []) listener({ code, reason })
            })
          }
        },
        addEventListener: (type, listener) => {
          ;(listeners[type] ??= []).push(listener as (event?: unknown) => void)
        },
      },
    }
    return side
  }
  const a = make()
  const b = make()
  return { phone: a, home: b }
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
      },
    })
    return new Response(stream, { headers: { "content-type": "application/x-ndjson" } })
  }
  if (url.pathname === "/v1/nothing") return new Response(null, { status: 204 })
  return new Response("not here", { status: 404 })
}
let cancelled = 0

const homeDoor = (pair: ReturnType<typeof socketPair>, key: Awaited<ReturnType<typeof mintSealKey>>) => {
  const door = openSealedDoor({ scope: fixtureScope(),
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
    const pair = socketPair()
    const door = homeDoor(pair, key)
    const line = await openSealedLine({
      socket: pair.phone.socket,
      fingerprint: await sealFingerprint(subtle, key.publicJwk),
    })
    expect(door.sealed).toBe(true)

    const health = await line.fetch("/v1/health", { headers: { Cookie: "tend_session=abc", "x-forwarded-host": "forged" } })
    expect(health.status).toBe(200)
    const seen = (await health.json()) as { ok: boolean; seen: Record<string, string> }
    expect(seen.ok).toBe(true)
    expect(seen.seen.cookie).toBe("tend_session=abc")
    /* The door says where the phone came from; the phone cannot. */
    expect(seen.seen["x-forwarded-host"]).toBe("relay.test")

    const echo = await line.fetch("/v1/echo", { method: "POST", body: "a body, sealed" })
    expect(await echo.text()).toBe("a body, sealed")

    const stream = await line.fetch("/v1/stream")
    expect(stream.headers.get("content-type")).toBe("application/x-ndjson")
    expect(await stream.text()).toBe('{"n":1}\n{"n":2}\n{"n":3}\n')

    const nothing = await line.fetch("/v1/nothing")
    expect(nothing.status).toBe(204)
    expect(nothing.body).toBeNull()

    /* What crossed the sockets carried none of it. */
    const crossed = [...pair.phone.sent, ...pair.home.sent].map((bytes) => new TextDecoder().decode(bytes)).join("")
    expect(crossed).not.toContain("tend_session")
    expect(crossed).not.toContain("a body, sealed")
    expect(crossed).not.toContain('"n":1')
    line.close()
    expect((await line.closed).code).toBe(1000)
  })

  test("cancelling an answer's body tells the home to stop; the line stays open for the next request", async () => {
    const key = await mintSealKey(subtle)
    const pair = socketPair()
    homeDoor(pair, key)
    const line = await openSealedLine({ socket: pair.phone.socket, fingerprint: await sealFingerprint(subtle, key.publicJwk) })
    const before = cancelled
    const forever = await line.fetch("/v1/forever")
    const reader = forever.body!.getReader()
    expect(new TextDecoder().decode((await reader.read()).value)).toBe("first\n")
    await reader.cancel()
    const deadline = Date.now() + 2_000
    while (cancelled === before && Date.now() < deadline) await Bun.sleep(10)
    expect(cancelled).toBe(before + 1)
    expect((await line.fetch("/v1/health")).status).toBe(200)
  })

  test("a phone holding another home's fingerprint is refused at the door, and told so", async () => {
    const key = await mintSealKey(subtle)
    const other = await mintSealKey(subtle)
    const pair = socketPair()
    const door = homeDoor(pair, key)
    await expect(
      openSealedLine({ socket: pair.phone.socket, fingerprint: await sealFingerprint(subtle, other.publicJwk) }),
    ).rejects.toThrow(LineClosed)
    expect(door.sealed).toBe(false)
    expect(pair.home.socket.readyState).toBe(3)
  })

  test("a frame the seal will not open ends the line with the broken code and fails what was in flight", async () => {
    const key = await mintSealKey(subtle)
    const pair = socketPair()
    homeDoor(pair, key)
    const line = await openSealedLine({ socket: pair.phone.socket, fingerprint: await sealFingerprint(subtle, key.publicJwk) })
    const forever = await line.fetch("/v1/forever")
    const reader = forever.body!.getReader()
    await reader.read()
    /* Something that is not the phone's next frame. */
    pair.phone.socket.send(new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17]))
    const end = await line.closed
    expect(end.code).toBe(SEAL_BROKEN_CODE)
    await expect(reader.read()).rejects.toThrow(LineClosed)
    await expect(line.fetch("/v1/health")).rejects.toThrow(LineClosed)
  })

  test("a home without the phone's welcome in time gives up", async () => {
    const key = await mintSealKey(subtle)
    const pair = socketPair()
    /* No door on the other side: nobody answers the hello. */
    await expect(
      openSealedLine({
        socket: pair.phone.socket,
        fingerprint: await sealFingerprint(subtle, key.publicJwk),
        handshakeTimeoutMs: 50,
      }),
    ).rejects.toThrow("did not answer the hello in time")
  })
})

describe("the door's ceiling sees its own seal chain", () => {
  test("an answer pauses on frames taken in but not yet sealed, not only on the socket's own count", async () => {
    const key = await mintSealKey(subtle)
    const pair = socketPair()
    /* Sealing is held after the handshake: every chunk the answerer hands
       over sits in the chain, invisible to the transport's count. */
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
    /* The answerer's only timer is its capacity poll: the first one it
       schedules is the proof it paused, and none fires until the seal is let go. */
    let paused: (() => void) | undefined
    const firstPause = new Promise<void>((resolve) => {
      paused = resolve
    })
    let released = false
    const polls: Array<() => void> = []
    const timers = {
      setTimeout: (callback: () => void) => {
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
    const door = openSealedDoor({ scope: fixtureScope(),
      key,
      subtle: slowSubtle,
      timers,
      answer: async () =>
        new Response(
          new ReadableStream<Uint8Array>({
            pull(controller) {
              if (pulled === 16) return controller.close()
              pulled += 1
              controller.enqueue(chunk)
            },
          }),
        ),
      send: (bytes) => {
        pair.home.socket.send(bytes)
        return true
      },
      close: (code, reason) => pair.home.socket.close(code, reason),
      /* A transport that never holds anything: only the chain can slow this down. */
      buffered: () => 0,
    })
    pair.home.socket.addEventListener("message", (event) => door.receive(new Uint8Array(event.data as ArrayBuffer)))
    const line = await openSealedLine({
      socket: pair.phone.socket,
      fingerprint: await sealFingerprint(subtle, key.publicJwk),
    })
    expect(door.sealed).toBe(true)
    holding = true

    const answer = line.fetch("/v1/bulk")
    await firstPause
    /* The 4 MiB ceiling admits five chunks into the chain plus the one read ahead;
       a blind ceiling would never pause and would pull all sixteen. */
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
    const relay: Relay = startRelay({ hostname: "127.0.0.1", port: 0, publicUrl: "https://relay.test" })
    running.push(relay)
    return relay
  }
  const HOME = "abcdefghijklmnopqrstuvwxyz"

  test("the phone reaches the home; the relay's socket carries only ciphertext; the arm hears the away door", async () => {
    const relay = relayOn()
    const key = await mintSealKey(subtle)
    /* Every byte across the relay's socket, both ways — what the relay sees. */
    const crossed: string[] = []
    const seenByArm: Array<Record<string, string>> = []
    const link: HomeLink = createHomeLink({
    scope: fixtureScope(),
      relayUrl: `ws://127.0.0.1:${relay.port}/hosts`,
      identity: { id: HOME, secret: "0".repeat(64) },
      sealKey: key,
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
    const deadline = Date.now() + 3_000
    while (link.status().state !== "connected" && Date.now() < deadline) await Bun.sleep(10)
    expect(link.status().state).toBe("connected")

    const socket = new WebSocket(`ws://127.0.0.1:${relay.port}/h/${HOME}/pipe`) as unknown as SealSocket
    const line = await openSealedLine({ socket, fingerprint: await sealFingerprint(subtle, key.publicJwk) })
    expect(link.pipes).toBe(1)
    const health = await line.fetch("/v1/health", { headers: { cookie: "tend_session=deadbeef" } })
    expect(health.status).toBe(200)
    expect(((await health.json()) as { ok: boolean }).ok).toBe(true)
    const stream = await line.fetch("/v1/stream")
    expect(await stream.text()).toBe('{"n":1}\n{"n":2}\n{"n":3}\n')
    const echo = await line.fetch("/v1/echo", { method: "POST", body: "the secret plan" })
    expect(await echo.text()).toBe("the secret plan")

    /* The arm heard the phone as coming through the away door, from the
       relay's public host — said by the door, not the phone. */
    expect(seenByArm[0]?.["x-forwarded-host"]).toBe("relay.test")
    expect(seenByArm[0]?.["x-forwarded-proto"]).toBe("https")
    expect(seenByArm[0]?.cookie).toBe("tend_session=deadbeef")

    /* The relay saw the pipe open and the frames — and not one word. */
    const everything = crossed.join("\n")
    expect(everything).toContain('"pipe-open"')
    expect(everything).not.toContain("tend_session")
    expect(everything).not.toContain("deadbeef")
    expect(everything).not.toContain("the secret plan")
    expect(everything).not.toContain('"n":1')
    expect(everything).not.toContain("/v1/health")

    line.close()
    const gone = Date.now() + 2_000
    while (link.pipes !== 0 && Date.now() < gone) await Bun.sleep(10)
    expect(link.pipes).toBe(0)
  })

  test("a link without a seal key closes a phone's pipe unopened", async () => {
    const relay = relayOn()
    const link = createHomeLink({
    scope: fixtureScope(),
      relayUrl: `ws://127.0.0.1:${relay.port}/hosts`,
      identity: { id: HOME, secret: "0".repeat(64) },
      answer: answerLikeTheArm,
    })
    running.push(link)
    link.connect()
    const deadline = Date.now() + 3_000
    while (link.status().state !== "connected" && Date.now() < deadline) await Bun.sleep(10)
    const socket = new WebSocket(`ws://127.0.0.1:${relay.port}/h/${HOME}/pipe`) as unknown as SealSocket
    const key = await mintSealKey(subtle)
    const refused = await openSealedLine({
      socket,
      fingerprint: await sealFingerprint(subtle, key.publicJwk),
    }).catch((error: unknown) => error)
    expect(refused).toBeInstanceOf(LineClosed)
    /* The phone hears the refusal itself, not a plain close: this door has
       no key, so the pipe never opens. */
    expect((refused as LineClosed).code).toBe(SEAL_REFUSED_CODE)
    expect((refused as LineClosed).message).toContain("this door has no key")
  })

  test("when the link drops, the phone's line ends as home-away; a wrong fingerprint is refused with the seal's code", async () => {
    const relay = relayOn()
    const key = await mintSealKey(subtle)
    const link = createHomeLink({
    scope: fixtureScope(),
      relayUrl: `ws://127.0.0.1:${relay.port}/hosts`,
      identity: { id: HOME, secret: "0".repeat(64) },
      sealKey: key,
      answer: answerLikeTheArm,
    })
    running.push(link)
    link.connect()
    const deadline = Date.now() + 3_000
    while (link.status().state !== "connected" && Date.now() < deadline) await Bun.sleep(10)

    const other = await mintSealKey(subtle)
    const wrong = new WebSocket(`ws://127.0.0.1:${relay.port}/h/${HOME}/pipe`) as unknown as SealSocket
    const refused = await openSealedLine({ socket: wrong, fingerprint: await sealFingerprint(subtle, other.publicJwk) }).catch(
      (error: unknown) => error,
    )
    expect(refused).toBeInstanceOf(LineClosed)
    expect((refused as LineClosed).code).toBe(SEAL_REFUSED_CODE)

    const socket = new WebSocket(`ws://127.0.0.1:${relay.port}/h/${HOME}/pipe`) as unknown as SealSocket
    const line = await openSealedLine({ socket, fingerprint: await sealFingerprint(subtle, key.publicJwk) })
    const forever = await line.fetch("/v1/forever")
    const reader = forever.body!.getReader()
    await reader.read()
    link.disconnect()
    expect((await line.closed).code).toBe(4502)
    await expect(reader.read()).rejects.toThrow(LineClosed)
  })
})

test("a sealed upload carries the largest supported attachment", async () => {
  const key = await mintSealKey(subtle)
  const pair = socketPair()
  let received = 0
  const door = openSealedDoor({ scope: fixtureScope(),
    key,
    answer: async request => {
      received = (await request.arrayBuffer()).byteLength
      return new Response(null, { status: 204 })
    },
    send: bytes => { pair.home.socket.send(bytes); return true },
    close: (code, reason) => pair.home.socket.close(code, reason),
  })
  pair.home.socket.addEventListener("message", event => door.receive(new Uint8Array(event.data as ArrayBuffer)))
  const line = await openSealedLine({ socket: pair.phone.socket, fingerprint: await sealFingerprint(subtle, key.publicJwk) })
  try {
    const body = JSON.stringify({ machine: "local", name: "sample.pdf", mimeType: "application/pdf", base64: Buffer.alloc(10 * 1024 * 1024).toString("base64") })
    const response = await line.fetch("/v1/rpc/machines.upload", { method: "POST", body })
    expect(response.status).toBe(204)
    expect(received).toBe(Buffer.byteLength(body))
  } finally {
    line.close()
    door.close()
  }
})

test("a failed sealed response head cancels an idle upstream stream", async () => {
  const key = await mintSealKey(subtle)
  const pair = socketPair()
  let cancellations = 0
  let sends = 0
  const upstream = new ReadableStream<Uint8Array>({ cancel() { cancellations++ } })
  const door = openSealedDoor({ scope: fixtureScope(),
    key, answer: async () => new Response(upstream),
    send: bytes => {
      if (++sends > 1) return false
      pair.home.socket.send(bytes)
      return true
    },
    close: (code, reason) => pair.home.socket.close(code, reason),
  })
  pair.home.socket.addEventListener("message", event => door.receive(new Uint8Array(event.data as ArrayBuffer)))
  const line = await openSealedLine({ socket: pair.phone.socket, fingerprint: await sealFingerprint(subtle, key.publicJwk) })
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

test("a maximum attachment crosses a real relay's sealed WebSocket", async () => {
  const HOME = "a".repeat(26)
  const relay = startRelay({ hostname: "127.0.0.1", port: 0, publicUrl: "https://relay.test" })
  running.push(relay)
  const key = await mintSealKey(subtle)
  let received = 0
  const link = createHomeLink({
    scope: fixtureScope(),
    relayUrl: `ws://127.0.0.1:${relay.port}/hosts`, identity: { id: HOME, secret: "0".repeat(64) }, sealKey: key,
    answer: async request => { received = (await request.arrayBuffer()).byteLength; return new Response(null, { status: 204 }) },
  })
  running.push(link)
  link.connect()
  const deadline = Date.now() + 3000
  while (link.status().state !== "connected" && Date.now() < deadline) await Bun.sleep(10)
  expect(link.status().state).toBe("connected")
  const socket = new WebSocket(`ws://127.0.0.1:${relay.port}/h/${HOME}/pipe`) as unknown as SealSocket
  const line = await openSealedLine({ socket, fingerprint: await sealFingerprint(subtle, key.publicJwk) })
  try {
    const body = JSON.stringify({ machine: "local", name: "sample.pdf", base64: Buffer.alloc(10 * 1024 * 1024).toString("base64") })
    const response = await line.fetch("/v1/rpc/machines.upload", { method: "POST", body })
    expect(response.status).toBe(204)
    expect(received).toBe(Buffer.byteLength(body))
  } finally { line.close() }
})

test('sealed door close joins late answer headers and body cancellation', async () => {
  const key = await mintSealKey(subtle)
  const pair = socketPair()
  const requested = Promise.withResolvers<void>()
  const headers = Promise.withResolvers<Response>()
  const cancelled = Promise.withResolvers<void>()
  const release = Promise.withResolvers<void>()
  const body = new ReadableStream<Uint8Array>({ cancel() { cancelled.resolve(); return release.promise } })
  const door = openSealedDoor({ scope: fixtureScope(),
    key, answer: () => { requested.resolve(); return headers.promise },
    send: bytes => { pair.home.socket.send(bytes); return true },
    close: (code,reason) => pair.home.socket.close(code,reason),
  })
  pair.home.socket.addEventListener('message', event => door.receive(new Uint8Array(event.data as ArrayBuffer)))
  const line = await openSealedLine({socket:pair.phone.socket,fingerprint:await sealFingerprint(subtle,key.publicJwk)})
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
