/** The Bun relay, in process, through the shared suite. */
import { afterEach, describe, expect, test } from "bun:test"

import { decodeChunk, encodeChunk, type RelayControl } from "./frames"
import {
  createRelayCore,
  type HomeSession,
  type RelayCore,
  type RelayCoreOptions,
} from "./relay-core"
import { startRelay, type Relay } from "./relay"
import { HOME_A, HOME_B, runRelaySuite } from "./relay-suite"

const running: Relay[] = []
afterEach(async () => {
  for (const relay of running.splice(0)) await relay.stop()
})

describe("frames", () => {
  test("a chunk carries its request id ahead of the bytes", () => {
    const frame = encodeChunk(7, new TextEncoder().encode("hi"))
    expect(frame.byteLength).toBe(6)
    expect(decodeChunk(frame)).toEqual({ id: 7, data: new TextEncoder().encode("hi") })
    expect(decodeChunk(new Uint8Array(2))).toBeUndefined()
  })
})

type RelayCoreWorld = {
  core: RelayCore
  session: HomeSession
  sent: Array<RelayControl | Uint8Array>
  closed: Array<{ code?: number; reason?: string }>
}

const relayCoreWorld = async (options: RelayCoreOptions = {}): Promise<RelayCoreWorld> => {
  const sent: Array<RelayControl | Uint8Array> = []
  const closed: Array<{ code?: number; reason?: string }> = []
  const core = createRelayCore({ publicUrl: "https://relay.test", ...options })
  const session = core.homeOpened({
    send: (data) => {
      sent.push(typeof data === "string" ? JSON.parse(data) as RelayControl : data)
    },
    close: (code, reason) => closed.push({ code, reason }),
  })
  await session.control(JSON.stringify({
    t: "auth",
    hostId: HOME_A,
    secret: "a-secret-long-enough",
  }))
  return { core, session, sent, closed }
}

const carriedRequest = (core: RelayCore, ticket?: string): Promise<Response> => {
  const request = new Request(`https://relay.test/h/${HOME_A}/v1/health`, {
    headers: { "sec-fetch-site": "same-origin" },
  })
  const route = core.routeOf(request)
  if (route === undefined) throw new Error("expected a relay route")
  return core.carry(request, route, "192.0.2.1", ticket)
}

describe("relay core refusals", () => {
  test("a non-empty allowed-homes pin refuses strangers while included, empty, and absent pins accept", async () => {
    const refused = await relayCoreWorld({ allowedHomes: [HOME_B] })
    expect(refused.core.connectedHomes()).toEqual([])
    expect(refused.sent).toContainEqual({ t: "refused", reason: "home not allowed" })
    expect(refused.closed).toContainEqual({ code: 4403, reason: "home not allowed" })
    refused.core.stop()

    for (const allowedHomes of [[HOME_A], [], undefined] as const) {
      const accepted = await relayCoreWorld(
        allowedHomes === undefined ? {} : { allowedHomes },
      )
      expect(accepted.core.connectedHomes()).toEqual([HOME_A])
      expect(accepted.sent).toContainEqual({
        t: "hello",
        origin: `https://relay.test/h/${HOME_A}`,
        base: `/h/${HOME_A}`,
      })
      accepted.core.stop()
    }
  })

  test("hanging up before the response head settles the carried request", async () => {
    const world = await relayCoreWorld()
    const carrying = carriedRequest(world.core, "phone-1")
    await Promise.resolve()
    world.core.hangUp("phone-1")
    const response = await Promise.race([
      carrying,
      Bun.sleep(100).then(() => { throw new Error("the carried request stayed pending") }),
    ])
    expect(response.status).toBe(502)
    expect(await response.json()).toEqual({
      error: { code: "home-away", message: "Tend at home went away mid-answer." },
    })
    expect(world.sent).toContainEqual({ t: "abort", id: 1 })
    world.core.stop()
  })

  test("a malformed response head drops its home and settles the phone", async () => {
    const world = await relayCoreWorld()
    const carrying = carriedRequest(world.core, "phone-2")
    await world.session.control(JSON.stringify({ t: "res", id: 1, status: 200, headers: null }))
    const response = await carrying
    expect(response.status).toBe(502)
    expect(world.core.connectedHomes()).toEqual([])
    expect(world.closed).toContainEqual({ code: 4400, reason: "malformed home frame" })
    world.core.stop()
  })

  test("an oversized unauthenticated control and an absurd secret are refused", async () => {
    const oversized = await relayCoreWorld().then(({ core }) => {
      core.stop()
      const closed: number[] = []
      const session = core.homeOpened({
        send: () => {},
        close: (code) => { if (code !== undefined) closed.push(code) },
      })
      return { session, closed }
    })
    await oversized.session.control("x".repeat(64 * 1024 + 1))
    expect(oversized.closed).toEqual([4400])

    const secret = await relayCoreWorld().then(({ core }) => {
      core.stop()
      const closed: number[] = []
      const session = core.homeOpened({
        send: () => {},
        close: (code) => { if (code !== undefined) closed.push(code) },
      })
      return { session, closed }
    })
    await secret.session.control(JSON.stringify({
      t: "auth",
      hostId: "abcdefghijklmnopqrstuvwxyz",
      secret: "x".repeat(4097),
    }))
    expect(secret.closed).toEqual([4400])
  })

  test("a home cannot escalate service-worker scope through response headers", async () => {
    const world = await relayCoreWorld()
    const carrying = carriedRequest(world.core)
    await world.session.control(JSON.stringify({
      t: "res",
      id: 1,
      status: 200,
      headers: {
        "content-type": "text/plain",
        "service-worker-allowed": "/",
        "clear-site-data": '"cookies"',
      },
    }))
    await world.session.control(JSON.stringify({ t: "end", id: 1 }))
    const response = await carrying
    expect(response.headers.get("content-type")).toBe("text/plain")
    expect(response.headers.get("service-worker-allowed")).toBeNull()
    expect(response.headers.get("clear-site-data")).toBeNull()
    world.core.stop()
  })

  test("a home reconnecting during a slow upload refuses the stale request", async () => {
    const world = await relayCoreWorld()
    let finishBody!: () => void
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        finishBody = () => {
          controller.enqueue(new TextEncoder().encode("{}"))
          controller.close()
        }
      },
    })
    const request = new Request(`https://relay.test/h/${HOME_A}/v1/rpc/tools`, {
      method: "POST",
      headers: { "content-type": "application/json", "sec-fetch-site": "same-origin" },
      body,
    })
    const route = world.core.routeOf(request)
    if (route === undefined) throw new Error("expected a relay route")
    const carrying = world.core.carry(request, route, "192.0.2.1")
    await Promise.resolve()

    const replacement = world.core.homeOpened({ send: () => {}, close: () => {} })
    await replacement.control(JSON.stringify({
      t: "auth",
      hostId: HOME_A,
      secret: "a-secret-long-enough",
    }))
    finishBody()

    try {
      const response = await Promise.race([
        carrying,
        Bun.sleep(100).then(() => { throw new Error("the stale request stayed pending") }),
      ])
      expect(response.status).toBe(502)
      expect(await response.json()).toEqual({
        error: { code: "home-away", message: "Tend at home reconnected mid-request." },
      })
    } finally {
      world.core.stop()
    }
  })
})

runRelaySuite("bun", () => {
  const relay = startRelay({
    hostname: "127.0.0.1",
    port: 0,
    publicUrl: "https://relay.test",
    allowedHomes: [HOME_A, HOME_B],
  })
  running.push(relay)
  return {
    url: relay.url,
    wsUrl: `ws://127.0.0.1:${relay.port}`,
    publicUrl: "https://relay.test",
    homes: async () => relay.connectedHomes(),
  }
})
