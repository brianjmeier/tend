/** The Bun relay, in process, through the shared suite. */
import { afterEach, describe, expect, test } from "bun:test"
import { Database } from "bun:sqlite"
import { chmod, mkdtemp, readFile, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"

import { decodeChunk, encodeChunk, sha256Hex, type RelayControl } from "../../packages/protocol/src/frames"
import {
  createMemoryHomeFenceStore,
  type HomeFenceStore,
} from "./home-fence"
import { openSqliteHomeFenceStore } from "./home-fence-sqlite"
import { createMemoryMachineFenceRegistry } from "./machine-fence"
import { openSqliteMachineFenceRegistry } from "./machine-fence-sqlite"
import {
  createRelayCore,
  type HomeSession,
  type RelayCore,
  type RelayCoreOptions,
  RELAY_HEAD_DEADLINE_MS,
  RELAY_PARKED_HEAD_DEADLINE_MS,
  relayHeadDeadlineMs,
} from "./relay-core"
import { startRelay, type Relay } from "./relay"
import {
  HOME_A,
  HOME_B,
  INSTALLATION_A,
  MACHINE_A,
  MACHINE_B,
  runRelaySuite,
} from "./relay-suite"

const running: Relay[] = []
const openedFenceStores: Array<{ close(): void }> = []
const temporaryDirectories: string[] = []
afterEach(async () => {
  for (const relay of running.splice(0)) await relay.stop()
  for (const store of openedFenceStores.splice(0)) store.close()
  for (const directory of temporaryDirectories.splice(0)) {
    await rm(directory, { recursive: true, force: true })
  }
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

const deferred = <T>() => {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((accept) => {
    resolve = accept
  })
  return { promise, resolve }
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

test.each([204, 205, 304])("a bodyless %i releases the relay request before upstream end", async (status) => {
  const { core, session, sent } = await relayCoreWorld()
  try {
    const response = carriedRequest(core, "empty-response")
    await Bun.sleep(0)
    const request = sent.find(frame => !(frame instanceof Uint8Array) && frame.t === "req")
    if (request === undefined || request instanceof Uint8Array || request.t !== "req") throw new Error("missing request")
    await session.control(JSON.stringify({ t: "res", id: request.id, status, headers: {} }))
    const answer = await response
    expect(answer.status).toBe(status)
    expect(answer.body).toBeNull()
    expect(session.home?.pending.size).toBe(0)
    expect(sent).toContainEqual({ t: "abort", id: request.id })
    core.hangUp("empty-response")
    expect(sent.filter(frame => !(frame instanceof Uint8Array) && frame.t === "abort")).toHaveLength(1)
  } finally { core.stop() }
})

/** A machine endpoint, authenticated straight into the core: no socket,
 *  no runtime — the pipe routing a phone reaches it by. */
const machineCoreWorld = async () => {
  const registry = createMemoryMachineFenceRegistry()
  await registry.enroll({
    installationId: INSTALLATION_A,
    machineRouteId: MACHINE_A,
    generation: 0,
    secretDigest: await sha256Hex("machine-a-secret-long-enough"),
  })
  const sent: Array<RelayControl | Uint8Array> = []
  const core = createRelayCore({ publicUrl: "https://relay.test", machineFences: registry })
  const session = core.homeOpened({
    send: (data) => {
      sent.push(typeof data === "string" ? JSON.parse(data) as RelayControl : data)
    },
    close: () => {},
  })
  await session.control(JSON.stringify({
    t: "machine-auth",
    installationId: INSTALLATION_A,
    machineRouteId: MACHINE_A,
    generation: 0,
    secret: "machine-a-secret-long-enough",
  } satisfies RelayControl))
  return { core, session, sent }
}

describe("relay core pipes", () => {
  test("a pipe opens on a machine's route and carries its refusal back to the phone", async () => {
    const world = await machineCoreWorld()
    const request = new Request(
      `https://relay.test/i/${INSTALLATION_A}/m/${MACHINE_A}/pipe`,
      { headers: { "sec-fetch-site": "same-origin" } },
    )
    const route = world.core.routeOf(request)
    if (route === undefined) throw new Error("expected a relay route")
    expect(route.kind).toBe("machine")
    expect(world.core.isPipeRoute(route)).toBe(true)

    const heard: Uint8Array[] = []
    const closed: Array<{ code?: number; reason?: string }> = []
    const opened = world.core.pipeOpened({
      send: (data) => heard.push(data),
      close: (code, reason) => closed.push({ code, reason }),
    }, route)
    if ("refused" in opened) throw new Error(`the pipe was refused: ${opened.reason}`)
    expect(opened.key).toBe(`machine:${INSTALLATION_A}:${MACHINE_A}`)
    expect(world.sent.at(-1)).toEqual({ t: "pipe-open", id: opened.id })

    /* The phone's bytes ride down the machine's socket, unread. */
    const sealed = new Uint8Array([0x9f, 0x00, 0x7b])
    opened.frame(sealed)
    const carried = world.sent.at(-1)
    expect(carried).toBeInstanceOf(Uint8Array)
    expect(decodeChunk(carried as Uint8Array)).toEqual({ id: opened.id, data: sealed })

    /* A machine carries no seal key, so its door refuses the pipe — and the
       relay hands the phone that refusal, not a plain close. */
    await world.session.control(JSON.stringify({
      t: "pipe-close",
      id: opened.id,
      code: 4403,
      reason: "this door has no key",
    } satisfies RelayControl))
    expect(closed).toEqual([{ code: 4403, reason: "this door has no key" }])
    world.core.stop()
  })
})

describe("relay liveness", () => {
  test("an authenticated endpoint receives an acknowledgement for its exact probe", async () => {
    const world = await relayCoreWorld()
    await world.session.control(JSON.stringify({ t: "ping", nonce: 17 } satisfies RelayControl))
    expect(world.sent.at(-1)).toEqual({ t: "pong", nonce: 17 })
    world.core.stop()
  })
})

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

  test("a home that never answers the head is told 504 under the relay's deadline", async () => {
    const scheduled: Array<{ callback: () => void; delayMs: number }> = []
    const timers = {
      setTimeout: (callback: () => void, delayMs: number) => { const entry = { callback, delayMs }; scheduled.push(entry); return entry },
      clearTimeout: (handle: unknown) => { const at = scheduled.indexOf(handle as (typeof scheduled)[number]); if (at !== -1) scheduled.splice(at, 1) },
    }
    const world = await relayCoreWorld({ timers })
    const carrying = carriedRequest(world.core, "phone-slow")
    await Promise.resolve()
    expect(scheduled.map(({ delayMs }) => delayMs)).toEqual([RELAY_HEAD_DEADLINE_MS])
    scheduled[0]!.callback()
    const response = await Promise.race([
      carrying,
      Bun.sleep(100).then(() => { throw new Error("the carried request stayed pending") }),
    ])
    expect(response.status).toBe(504)
    expect(await response.json()).toEqual({
      error: { code: "home-timeout", message: "Tend at home did not answer in time." },
    })
    expect(world.sent).toContainEqual({ t: "abort", id: 1 })
    expect(world.session.home?.pending.size).toBe(0)
    /* A late head from the home finds nothing waiting and drops no one. */
    await world.session.control(JSON.stringify({ t: "res", id: 1, status: 200, headers: {} }))
    expect(world.closed).toEqual([])
    world.core.stop()
  })

  test("the head deadline is thirty seconds, the parked call's own, or sized to an upload's body", () => {
    expect(relayHeadDeadlineMs("GET", "/v1/board/stream")).toBe(RELAY_HEAD_DEADLINE_MS)
    expect(relayHeadDeadlineMs("POST", "/v1/rpc/contexts.load", 512)).toBe(RELAY_HEAD_DEADLINE_MS)
    expect(relayHeadDeadlineMs("POST", "/v1/rpc/sessions.await", 64)).toBe(RELAY_PARKED_HEAD_DEADLINE_MS)
    /* The home forwards an upload to its machine under `uploadDeadlineMs`
       (60 s + 2 s/MiB); the relay waits that plus the hop's thirty. */
    expect(relayHeadDeadlineMs("POST", "/v1/rpc/machines.upload", 16 * 1024 * 1024)).toBe(RELAY_HEAD_DEADLINE_MS + 60_000 + 32_000)
    expect(relayHeadDeadlineMs("POST", "/v1/rpc/machines.upload")).toBe(RELAY_HEAD_DEADLINE_MS + 60_000)
    expect(relayHeadDeadlineMs("GET", "/v1/rpc/machines.upload", 16 * 1024 * 1024)).toBe(RELAY_HEAD_DEADLINE_MS)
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

  test("a socket closed during fence authentication never becomes a live home", async () => {
    const entered = deferred<void>()
    const release = deferred<void>()
    const homeFences: HomeFenceStore = {
      authenticateOrRegister: async (candidate) => {
        entered.resolve()
        await release.promise
        return { kind: "accepted", fence: candidate }
      },
      rotate: async () => ({ kind: "refused" }),
    }
    const sent: RelayControl[] = []
    const core = createRelayCore({
      publicUrl: "https://relay.test",
      homeFences,
    })
    const session = core.homeOpened({
      send: (data) => {
        if (typeof data === "string") sent.push(JSON.parse(data) as RelayControl)
      },
      close: () => {},
    })

    const authenticating = session.control(JSON.stringify({
      t: "auth",
      hostId: HOME_A,
      secret: "a-secret-long-enough",
    } satisfies RelayControl))
    await entered.promise
    session.closed()
    release.resolve()
    await authenticating

    expect(sent).toEqual([])
    expect(core.connectedHomes()).toEqual([])
    expect((await carriedRequest(core)).status).toBe(502)
    core.stop()
  })

  test("concurrent same-secret authentication replaces the superseded live socket", async () => {
    const bothEntered = deferred<void>()
    const releases = [deferred<void>(), deferred<void>()]
    let calls = 0
    const homeFences: HomeFenceStore = {
      authenticateOrRegister: async (candidate) => {
        const call = calls++
        if (calls === 2) bothEntered.resolve()
        await releases[call]!.promise
        return { kind: "accepted", fence: candidate }
      },
      rotate: async () => ({ kind: "refused" }),
    }
    const sent: [RelayControl[], RelayControl[]] = [[], []]
    const closed: [
      Array<{ code?: number; reason?: string }>,
      Array<{ code?: number; reason?: string }>,
    ] = [[], []]
    const core = createRelayCore({ publicUrl: "https://relay.test", homeFences })
    const sessions = ([0, 1] as const).map((index) => core.homeOpened({
      send: (data) => {
        if (typeof data === "string") sent[index].push(JSON.parse(data) as RelayControl)
      },
      close: (code, reason) => closed[index].push({ code, reason }),
    }))
    const auth = sessions.map((session) => session.control(JSON.stringify({
      t: "auth",
      hostId: HOME_A,
      secret: "the-same-secret-long-enough",
    } satisfies RelayControl)))

    await bothEntered.promise
    releases[0].resolve()
    await auth[0]
    releases[1].resolve()
    await auth[1]

    expect(core.connectedHomes()).toEqual([HOME_A])
    expect(closed[0]).toEqual([{ code: 4000, reason: "replaced" }])
    expect(closed[1]).toEqual([])

    sent[0].length = 0
    sent[1].length = 0
    const carrying = carriedRequest(core)
    await Promise.resolve()
    expect(sent[0].filter((control) => control.t === "req")).toEqual([])
    const request = sent[1].find((control) => control.t === "req")
    expect(request?.t).toBe("req")
    if (request?.t !== "req") throw new Error("current home did not receive the phone request")
    await sessions[1]!.control(JSON.stringify({ t: "res", id: request.id, status: 200, headers: {} }))
    await sessions[1]!.control(JSON.stringify({ t: "end", id: request.id }))
    expect((await carrying).status).toBe(200)
    core.stop()
  })

  test("a fence authority failure terminates authentication without a live route", async () => {
    let attempts = 0
    const sent: RelayControl[] = []
    const closed: Array<{ code?: number; reason?: string }> = []
    const core = createRelayCore({
      publicUrl: "https://relay.test",
      homeFences: {
        authenticateOrRegister: async () => {
          attempts += 1
          throw new Error("private store detail")
        },
        rotate: async () => {
          throw new Error("private store detail")
        },
      },
      report: () => {},
    })
    const session = core.homeOpened({
      send: (data) => {
        if (typeof data === "string") sent.push(JSON.parse(data) as RelayControl)
      },
      close: (code, reason) => closed.push({ code, reason }),
    })
    const authenticate = () => session.control(JSON.stringify({
      t: "auth",
      hostId: HOME_A,
      secret: "a-secret-long-enough",
    } satisfies RelayControl))

    await expect(authenticate()).resolves.toBeUndefined()
    expect(sent).toEqual([{ t: "refused", reason: "home authentication unavailable" }])
    expect(closed).toEqual([{ code: 1011, reason: "home authentication unavailable" }])
    expect(core.connectedHomes()).toEqual([])
    expect((await carriedRequest(core)).status).toBe(502)

    await expect(authenticate()).resolves.toBeUndefined()
    expect(attempts).toBe(1)
    expect(sent).toHaveLength(1)
    expect(closed).toHaveLength(1)
    core.stop()
  })

  test("rotation removes routing and fails pending phone work before authority settles", async () => {
    const rotationEntered = deferred<void>()
    const releaseRotation = deferred<void>()
    const homeFences: HomeFenceStore = {
      authenticateOrRegister: async (candidate) => ({ kind: "accepted", fence: candidate }),
      rotate: async (_current, successor) => {
        rotationEntered.resolve()
        await releaseRotation.promise
        return { kind: "accepted", fence: successor }
      },
    }
    const world = await relayCoreWorld({ homeFences })
    world.sent.length = 0
    const carrying = carriedRequest(world.core)
    await Promise.resolve()
    expect(world.sent.some((control) => !(control instanceof Uint8Array) && control.t === "req")).toBe(true)

    const rotating = world.session.control(JSON.stringify({
      t: "rotate",
      generation: 1,
      secret: "successor-secret-long-enough",
    } satisfies RelayControl))
    await rotationEntered.promise
    expect(world.core.connectedHomes()).toEqual([])
    const response = await Promise.race([
      carrying,
      Bun.sleep(100).then(() => { throw new Error("the pending phone request survived transition start") }),
    ])
    expect(response.status).toBe(502)
    expect(await response.json()).toEqual({
      error: { code: "home-away", message: "Tend at home went away mid-answer." },
    })
    expect(world.closed).toEqual([])

    releaseRotation.resolve()
    await rotating
    expect(world.sent.at(-1)).toEqual({ t: "rotated", generation: 1 })
    expect(world.closed).toEqual([{ code: 4001, reason: "rotated" }])
    world.core.stop()
  })

  test("a refused rotation retires the stale predecessor and leaves no route", async () => {
    const world = await relayCoreWorld({
      homeFences: {
        authenticateOrRegister: async (candidate) => ({ kind: "accepted", fence: candidate }),
        rotate: async () => ({ kind: "refused" }),
      },
    })
    world.sent.length = 0

    await world.session.control(JSON.stringify({
      t: "rotate",
      generation: 1,
      secret: "successor-secret-long-enough",
    } satisfies RelayControl))

    expect(world.sent).toEqual([{ t: "refused", reason: "another home holds that id" }])
    expect(world.closed).toEqual([{ code: 4403, reason: "another home holds that id" }])
    expect(world.core.connectedHomes()).toEqual([])
    expect((await carriedRequest(world.core)).status).toBe(502)
    world.core.stop()
  })

  test("a commit-ambiguous rotation error retires old routing but preserves its successor", async () => {
    const authority = createMemoryHomeFenceStore()
    const homeFences: HomeFenceStore = {
      authenticateOrRegister: (candidate) => authority.authenticateOrRegister(candidate),
      rotate: async (current, successor) => {
        const result = await authority.rotate(current, successor)
        if (result.kind === "accepted") throw new Error("the commit receipt was lost")
        return result
      },
    }
    const world = await relayCoreWorld({ homeFences, report: () => {} })
    world.sent.length = 0
    const successorSecret = "successor-secret-long-enough"

    await world.session.control(JSON.stringify({
      t: "rotate",
      generation: 1,
      secret: successorSecret,
    } satisfies RelayControl))
    expect(world.sent).toEqual([{ t: "refused", reason: "home authentication unavailable" }])
    expect(world.closed).toEqual([{ code: 1011, reason: "home authentication unavailable" }])
    expect(world.core.connectedHomes()).toEqual([])

    const successorSent: Array<RelayControl | Uint8Array> = []
    const successor = world.core.homeOpened({
      send: (data) => successorSent.push(
        typeof data === "string" ? JSON.parse(data) as RelayControl : data,
      ),
      close: () => {},
    })
    await successor.control(JSON.stringify({
      t: "auth",
      hostId: HOME_A,
      generation: 1,
      secret: successorSecret,
    } satisfies RelayControl))
    expect(successorSent).toEqual([{
      t: "hello",
      origin: `https://relay.test/h/${HOME_A}`,
      base: `/h/${HOME_A}`,
    }])

    const carrying = carriedRequest(world.core)
    await Promise.resolve()
    const request = successorSent.find(
      (control): control is Extract<RelayControl, { t: "req" }> =>
        !(control instanceof Uint8Array) && control.t === "req",
    )
    expect(request?.t).toBe("req")
    if (request === undefined) throw new Error("successor did not receive the phone request")
    await successor.control(JSON.stringify({ t: "res", id: request.id, status: 200, headers: {} }))
    await successor.control(JSON.stringify({ t: "end", id: request.id }))
    expect((await carrying).status).toBe(200)
    world.core.stop()
  })

  test("a lost rotated receipt still closes the predecessor after the durable commit", async () => {
    const authority = createMemoryHomeFenceStore()
    const sent: RelayControl[] = []
    const closed: Array<{ code?: number; reason?: string }> = []
    const core = createRelayCore({ publicUrl: "https://relay.test", homeFences: authority })
    const predecessor = core.homeOpened({
      send: (data) => {
        if (typeof data !== "string") return
        const control = JSON.parse(data) as RelayControl
        if (control.t === "rotated") throw new Error("the receipt transport was lost")
        sent.push(control)
      },
      close: (code, reason) => closed.push({ code, reason }),
    })
    await predecessor.control(JSON.stringify({
      t: "auth",
      hostId: HOME_A,
      secret: "standing-secret-long-enough",
    } satisfies RelayControl))
    sent.length = 0

    await predecessor.control(JSON.stringify({
      t: "rotate",
      generation: 1,
      secret: "successor-secret-long-enough",
    } satisfies RelayControl))
    expect(sent).toEqual([])
    expect(closed).toEqual([{ code: 4001, reason: "rotated" }])
    expect(core.connectedHomes()).toEqual([])

    const successorSent: RelayControl[] = []
    const successor = core.homeOpened({
      send: (data) => {
        if (typeof data === "string") successorSent.push(JSON.parse(data) as RelayControl)
      },
      close: () => {},
    })
    await successor.control(JSON.stringify({
      t: "auth",
      hostId: HOME_A,
      generation: 1,
      secret: "successor-secret-long-enough",
    } satisfies RelayControl))
    expect(successorSent).toEqual([{
      t: "hello",
      origin: `https://relay.test/h/${HOME_A}`,
      base: `/h/${HOME_A}`,
    }])
    core.stop()
  })
})

type DialedEndpoint = {
  readonly socket: WebSocket
  readonly greeting: Extract<RelayControl, { t: "hello" }>
}

const dialEndpoint = (
  relay: Relay,
  authentication: Extract<RelayControl, { t: "auth" | "machine-auth" }>,
  answer?: string,
): Promise<DialedEndpoint> => {
  const socket = new WebSocket(`ws://127.0.0.1:${relay.port}/hosts`)
  return new Promise((resolve, reject) => {
    let settled = false
    const finish = (outcome: () => void) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      outcome()
    }
    const rejectOnce = (error: Error) => {
      finish(() => reject(error))
    }
    socket.addEventListener("open", () => {
      socket.send(JSON.stringify(authentication))
    })
    socket.addEventListener("message", (event) => {
      if (typeof event.data !== "string") return
      const control = JSON.parse(event.data) as RelayControl
      if (control.t === "hello") finish(() => resolve({ socket, greeting: control }))
      if (control.t === "refused") rejectOnce(new Error(control.reason))
      if (control.t === "req" && answer !== undefined) {
        socket.send(JSON.stringify({ t: "res", id: control.id, status: 200, headers: {} }))
        socket.send(encodeChunk(control.id, new TextEncoder().encode(answer)))
        socket.send(JSON.stringify({ t: "end", id: control.id }))
      }
    })
    socket.addEventListener("close", (event) => {
      rejectOnce(new Error(`closed ${event.code} ${event.reason}`))
    })
    const timer = setTimeout(() => {
      if (settled) return
      rejectOnce(new Error("the relay endpoint did not authenticate"))
      socket.close()
    }, 2_000)
  })
}

const dialHome = (
  relay: Relay,
  secret: string,
  answer?: string,
  generation?: number,
): Promise<DialedEndpoint> => dialEndpoint(relay, {
  t: "auth",
  hostId: HOME_A,
  secret,
  ...(generation === undefined ? {} : { generation }),
}, answer)

const dialMachine = (
  relay: Relay,
  options: {
    readonly installationId: string
    readonly machineRouteId: string
    readonly generation: number
    readonly secret: string
    readonly answer?: string
  },
): Promise<DialedEndpoint> => dialEndpoint(relay, {
  t: "machine-auth",
  installationId: options.installationId,
  machineRouteId: options.machineRouteId,
  generation: options.generation,
  secret: options.secret,
}, options.answer)

const nextControl = (
  socket: WebSocket,
  types: readonly string[],
  timeoutMs = 1_000,
): Promise<Record<string, unknown>> => new Promise((resolve, reject) => {
  const cleanup = () => {
    clearTimeout(timer)
    socket.removeEventListener("message", onMessage)
    socket.removeEventListener("close", onClose)
  }
  const onMessage = (event: MessageEvent) => {
    if (typeof event.data !== "string") return
    const control = JSON.parse(event.data) as Record<string, unknown>
    if (typeof control.t !== "string" || !types.includes(control.t)) return
    cleanup()
    resolve(control)
  }
  const onClose = (event: CloseEvent) => {
    cleanup()
    reject(new Error(`closed ${event.code} ${event.reason}`))
  }
  const timer = setTimeout(() => {
    cleanup()
    reject(new Error(`no ${types.join("/")} control arrived`))
  }, timeoutMs)
  socket.addEventListener("message", onMessage)
  socket.addEventListener("close", onClose)
})

const nextClose = (socket: WebSocket, timeoutMs = 2_000): Promise<CloseEvent> =>
  new Promise((resolve, reject) => {
    const cleanup = () => {
      clearTimeout(timer)
      socket.removeEventListener("close", onClose)
    }
    const onClose = (event: CloseEvent) => {
      cleanup()
      resolve(event)
    }
    const timer = setTimeout(() => {
      cleanup()
      reject(new Error("the home socket stayed open"))
    }, timeoutMs)
    socket.addEventListener("close", onClose)
  })

type RefusedHome = {
  readonly control: Extract<RelayControl, { t: "refused" }>
  readonly close: CloseEvent
}

const refuseHome = (
  relay: Relay,
  secret: string,
  generation?: unknown,
): Promise<RefusedHome> => {
  const socket = new WebSocket(`ws://127.0.0.1:${relay.port}/hosts`)
  return new Promise((resolve, reject) => {
    let refusal: Extract<RelayControl, { t: "refused" }> | undefined
    let settled = false
    const finish = (outcome: () => void) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      outcome()
    }
    socket.addEventListener("open", () => {
      socket.send(JSON.stringify({
        t: "auth",
        hostId: HOME_A,
        secret,
        ...(generation === undefined ? {} : { generation }),
      }))
    })
    socket.addEventListener("message", (event) => {
      if (typeof event.data !== "string") return
      const control = JSON.parse(event.data) as RelayControl
      if (control.t === "refused") refusal = control
      if (control.t === "hello") {
        finish(() => reject(new Error("the refused home received hello")))
        socket.close()
      }
    })
    socket.addEventListener("close", (event) => {
      finish(() => {
        if (refusal === undefined) reject(new Error(`closed ${event.code} without refusal`))
        else resolve({ control: refusal, close: event })
      })
    })
    const timer = setTimeout(() => {
      finish(() => reject(new Error("the refused home stayed open")))
      socket.close()
    }, 2_000)
  })
}

describe("relay ownership fence", () => {
  test("an unfenced relay does not retain anonymous claims after departure", async () => {
    const relay = startRelay({ hostname: "127.0.0.1", port: 0 })
    running.push(relay)

    const first = await dialHome(relay, "first-secret-long-enough")
    first.socket.close()
    const deadline = Date.now() + 3_000
    while (relay.connectedHomes().length > 0 && Date.now() < deadline) await Bun.sleep(25)
    expect(relay.connectedHomes()).toEqual([])

    const next = await dialHome(relay, "second-secret-long-enough")
    expect(next.socket.readyState).toBe(WebSocket.OPEN)
  })

  test("an unfenced relay keeps generationless A and offers no rotation", async () => {
    const relay = startRelay({ hostname: "127.0.0.1", port: 0 })
    running.push(relay)
    expect((await refuseHome(relay, "unsupported-successor", 1)).control.reason).toBe(
      "another home holds that id",
    )
    expect(relay.connectedHomes()).toEqual([])

    const legacy = await dialHome(relay, "legacy-secret-long-enough", "legacy A")
    expect(await (await fetch(`${relay.url}/h/${HOME_A}/`)).text()).toBe("legacy A")

    const response = nextControl(legacy.socket, ["rotated", "refused"])
    const retired = nextClose(legacy.socket)
    legacy.socket.send(JSON.stringify({
      t: "rotate",
      generation: 1,
      secret: "unused-successor-secret",
    } satisfies RelayControl))
    expect(await response).toEqual({ t: "refused", reason: "home rotation refused" })
    await retired
    expect(relay.connectedHomes()).toEqual([])

    await dialHome(relay, "another-legacy-secret", "legacy A reclaimed")
    expect(await (await fetch(`${relay.url}/h/${HOME_A}/`)).text()).toBe("legacy A reclaimed")
  })

  test("two relay instances accept exactly one concurrent first owner", async () => {
    const homeFences = createMemoryHomeFenceStore()
    const relays = [
      startRelay({ hostname: "127.0.0.1", port: 0, homeFences }),
      startRelay({ hostname: "127.0.0.1", port: 0, homeFences }),
    ]
    running.push(...relays)
    expect(
      await Promise.all(relays.map(async (relay) => (await fetch(`${relay.url}/health`)).status)),
    ).toEqual([200, 200])

    const claims = await Promise.allSettled([
      dialHome(relays[0]!, "first-secret-long-enough"),
      dialHome(relays[1]!, "second-secret-long-enough"),
    ])

    expect(claims.filter((claim) => claim.status === "fulfilled")).toHaveLength(1)
    const rejected = claims.filter((claim) => claim.status === "rejected")
    expect(rejected).toHaveLength(1)
    expect(String(rejected[0]!.reason)).toMatch(/another home holds that id/)
    expect(relays.reduce((count, relay) => count + relay.connectedHomes().length, 0)).toBe(1)
  })

  test("malformed authentication generations never create a durable owner", async () => {
    const relay = startRelay({
      hostname: "127.0.0.1",
      port: 0,
      homeFences: createMemoryHomeFenceStore(),
    })
    running.push(relay)
    const malformed: unknown[] = [null, -1, 0.5, Number.MAX_SAFE_INTEGER + 1, "1"]

    for (const generation of malformed) {
      const refused = await refuseHome(relay, "malformed-generation-secret", generation)
      expect(refused.control.reason).toBe("malformed home")
      expect(relay.connectedHomes()).toEqual([])
    }

    await dialHome(relay, "legacy-owner-long-enough", "legacy owner")
    expect(await (await fetch(`${relay.url}/h/${HOME_A}/`)).text()).toBe("legacy owner")
  })

  test("only a registered generation-zero owner can rotate to generation one", async () => {
    const relay = startRelay({
      hostname: "127.0.0.1",
      port: 0,
      publicUrl: "https://relay.test",
      homeFences: createMemoryHomeFenceStore(),
    })
    running.push(relay)
    const successorSecret = "successor-secret-long-enough"

    await expect(dialHome(relay, successorSecret, undefined, 1)).rejects.toThrow(
      /another home holds that id/,
    )
    expect(relay.connectedHomes()).toEqual([])

    const standing = await dialHome(relay, "standing-secret-long-enough", "standing owner")
    expect(await (await fetch(`${relay.url}/h/${HOME_A}/`)).text()).toBe("standing owner")
    const rotated = nextControl(standing.socket, ["rotated", "refused"])
    const retired = nextClose(standing.socket)
    standing.socket.send(JSON.stringify({
      t: "rotate",
      generation: 1,
      secret: successorSecret,
    }))
    expect(await rotated).toEqual({ t: "rotated", generation: 1 })
    expect((await retired).code).toBe(4001)
    expect(relay.connectedHomes()).toEqual([])

    const successor = await dialHome(relay, successorSecret, "successor owner", 1)
    expect(successor.greeting).toEqual({
      t: "hello",
      origin: `https://relay.test/h/${HOME_A}`,
      base: `/h/${HOME_A}`,
    })
    expect(await (await fetch(`${relay.url}/h/${HOME_A}/`)).text()).toBe("successor owner")
    await expect(dialHome(relay, "standing-secret-long-enough")).rejects.toThrow(
      /another home holds that id/,
    )
  })

  test("invalid rotation targets retire their socket without changing the durable owner", async () => {
    const directory = await mkdtemp(join(tmpdir(), "tend-relay-fence-"))
    temporaryDirectories.push(directory)
    const registryPath = join(directory, "fences.sqlite")
    const firstStore = openSqliteHomeFenceStore(registryPath)
    openedFenceStores.push(firstStore)
    const firstRelay = startRelay({
      hostname: "127.0.0.1",
      port: 0,
      homeFences: firstStore,
    })
    running.push(firstRelay)
    const standingSecret = "standing-secret-long-enough"
    const invalidRotations: readonly Record<string, unknown>[] = [
      { t: "rotate", generation: 0, secret: "stale-successor-secret" },
      { t: "rotate", generation: 2, secret: "skipped-successor-secret" },
      { t: "rotate", generation: 1.5, secret: "fractional-successor-secret" },
      { t: "rotate", generation: null, secret: "null-generation-secret" },
      { t: "rotate", generation: 1, secret: null },
      { t: "rotate", generation: 1, secret: "too-short" },
      { t: "rotate", generation: 1, secret: "x".repeat(4097) },
      { t: "rotate", generation: 1, secret: standingSecret },
    ]

    for (const rotation of invalidRotations) {
      const standing = await dialHome(firstRelay, standingSecret)
      const outcome = nextControl(standing.socket, ["rotated", "refused"], 2_000)
      const retired = nextClose(standing.socket)

      standing.socket.send(JSON.stringify(rotation))
      expect(await outcome).toEqual({ t: "refused", reason: "home rotation refused" })
      expect((await retired).code).toBe(4403)
      expect(firstRelay.connectedHomes()).toEqual([])
    }

    await firstRelay.stop()
    running.splice(running.indexOf(firstRelay), 1)
    firstStore.close()
    openedFenceStores.splice(openedFenceStores.indexOf(firstStore), 1)

    const secondStore = openSqliteHomeFenceStore(registryPath)
    openedFenceStores.push(secondStore)
    const secondRelay = startRelay({
      hostname: "127.0.0.1",
      port: 0,
      homeFences: secondStore,
    })
    running.push(secondRelay)
    expect((await refuseHome(secondRelay, "stale-successor-secret", 0)).control.reason).toBe(
      "another home holds that id",
    )
    expect((await refuseHome(secondRelay, "skipped-successor-secret", 2)).control.reason).toBe(
      "another home holds that id",
    )
    expect((await refuseHome(secondRelay, standingSecret, 1)).control.reason).toBe(
      "another home holds that id",
    )

    await dialHome(secondRelay, standingSecret, "standing owner remains")
    expect(await (await fetch(`${secondRelay.url}/h/${HOME_A}/`)).text()).toBe(
      "standing owner remains",
    )
  })

  test("an old authentication completing during rotation never becomes routable", async () => {
    const authority = createMemoryHomeFenceStore()
    const staleAuthenticationEntered = deferred<void>()
    const releaseStaleAuthentication = deferred<void>()
    const rotationEntered = deferred<void>()
    const releaseRotation = deferred<void>()
    let authentications = 0
    const homeFences: HomeFenceStore = {
      authenticateOrRegister: async (candidate) => {
        authentications += 1
        if (authentications !== 2) return authority.authenticateOrRegister(candidate)
        staleAuthenticationEntered.resolve()
        await releaseStaleAuthentication.promise
        return { kind: "accepted", fence: candidate }
      },
      rotate: async (current, successor) => {
        rotationEntered.resolve()
        await releaseRotation.promise
        return authority.rotate(current, successor)
      },
    }
    const relay = startRelay({
      hostname: "127.0.0.1",
      port: 0,
      publicUrl: "https://relay.test",
      homeFences,
    })
    running.push(relay)
    const standingSecret = "standing-secret-long-enough"
    const successorSecret = "successor-secret-long-enough"
    const standing = await dialHome(relay, standingSecret, "standing owner")

    const stale = dialHome(relay, standingSecret, "stale zombie")
    await staleAuthenticationEntered.promise
    const rotated = nextControl(standing.socket, ["rotated", "refused"])
    const retired = nextClose(standing.socket)
    standing.socket.send(JSON.stringify({
      t: "rotate",
      generation: 1,
      secret: successorSecret,
    } satisfies RelayControl))
    await rotationEntered.promise

    releaseStaleAuthentication.resolve()
    await expect(stale).rejects.toThrow(/home ownership changed/)
    expect(relay.connectedHomes()).toEqual([])
    const transitioning = await fetch(`${relay.url}/h/${HOME_A}/`)
    expect(transitioning.status).toBe(502)
    expect(await transitioning.json()).toEqual({
      error: { code: "home-away", message: "Tend at home is not connected." },
    })

    releaseRotation.resolve()
    expect(await rotated).toEqual({ t: "rotated", generation: 1 })
    await retired
    expect(relay.connectedHomes()).toEqual([])

    await dialHome(relay, successorSecret, "successor owner", 1)
    expect(await (await fetch(`${relay.url}/h/${HOME_A}/`)).text()).toBe("successor owner")
  })

  test("a registered owner survives a Bun relay and registry restart", async () => {
    const directory = await mkdtemp(join(tmpdir(), "tend-relay-fence-"))
    temporaryDirectories.push(directory)
    const registryPath = join(directory, "fences.sqlite")

    const firstStore = openSqliteHomeFenceStore(registryPath)
    openedFenceStores.push(firstStore)
    const firstRelay = startRelay({
      hostname: "127.0.0.1",
      port: 0,
      publicUrl: "https://relay.test",
      homeFences: firstStore,
    })
    running.push(firstRelay)
    const firstHome = await dialHome(firstRelay, "first-secret-long-enough", "before restart")
    expect(firstHome.greeting).toEqual({
      t: "hello",
      origin: `https://relay.test/h/${HOME_A}`,
      base: `/h/${HOME_A}`,
    })
    expect(await (await fetch(`${firstRelay.url}/h/${HOME_A}/`)).text()).toBe("before restart")

    await firstRelay.stop()
    running.splice(running.indexOf(firstRelay), 1)
    firstStore.close()
    openedFenceStores.splice(openedFenceStores.indexOf(firstStore), 1)

    const secondStore = openSqliteHomeFenceStore(registryPath)
    openedFenceStores.push(secondStore)
    const secondRelay = startRelay({
      hostname: "127.0.0.1",
      port: 0,
      publicUrl: "https://relay.test",
      homeFences: secondStore,
    })
    running.push(secondRelay)
    await expect(dialHome(secondRelay, "second-secret-long-enough", "impostor")).rejects.toThrow(
      /another home holds that id/,
    )
    expect(secondRelay.connectedHomes()).toEqual([])

    const returned = await dialHome(secondRelay, "first-secret-long-enough", "after restart")
    expect(returned.greeting).toEqual(firstHome.greeting)
    expect(await (await fetch(`${secondRelay.url}/h/${HOME_A}/`)).text()).toBe("after restart")
  })

  test("successor authentication recovers a durable rotation whose receipt was lost", async () => {
    const directory = await mkdtemp(join(tmpdir(), "tend-relay-fence-"))
    temporaryDirectories.push(directory)
    const registryPath = join(directory, "fences.sqlite")
    const standingSecret = "standing-secret-long-enough"
    const successorSecret = "successor-secret-long-enough"

    const firstStore = openSqliteHomeFenceStore(registryPath)
    openedFenceStores.push(firstStore)
    const firstRelay = startRelay({
      hostname: "127.0.0.1",
      port: 0,
      publicUrl: "https://relay.test",
      homeFences: firstStore,
    })
    running.push(firstRelay)
    const standing = await dialHome(firstRelay, standingSecret, "before rotation")
    expect(await (await fetch(`${firstRelay.url}/h/${HOME_A}/`)).text()).toBe("before rotation")
    const retired = nextClose(standing.socket)
    standing.socket.send(JSON.stringify({
      t: "rotate",
      generation: 1,
      secret: successorSecret,
    } satisfies RelayControl))
    await retired
    expect(firstRelay.connectedHomes()).toEqual([])

    await firstRelay.stop()
    running.splice(running.indexOf(firstRelay), 1)
    firstStore.close()
    openedFenceStores.splice(openedFenceStores.indexOf(firstStore), 1)

    const secondStore = openSqliteHomeFenceStore(registryPath)
    openedFenceStores.push(secondStore)
    const secondRelay = startRelay({
      hostname: "127.0.0.1",
      port: 0,
      publicUrl: "https://relay.test",
      homeFences: secondStore,
    })
    running.push(secondRelay)

    const refused = await refuseHome(secondRelay, standingSecret)
    expect(refused.control).toEqual({ t: "refused", reason: "another home holds that id" })
    expect(secondRelay.connectedHomes()).toEqual([])

    const successor = await dialHome(secondRelay, successorSecret, "after rotation", 1)
    expect(successor.greeting).toEqual({
      t: "hello",
      origin: `https://relay.test/h/${HOME_A}`,
      base: `/h/${HOME_A}`,
    })
    expect(await (await fetch(`${secondRelay.url}/h/${HOME_A}/`)).text()).toBe("after rotation")
  })

  test("a restarted generation-one owner can rotate again and only generation two survives", async () => {
    const directory = await mkdtemp(join(tmpdir(), "tend-relay-fence-"))
    temporaryDirectories.push(directory)
    const registryPath = join(directory, "fences.sqlite")
    const secrets = [
      "generation-zero-secret-long-enough",
      "generation-one-secret-long-enough",
      "generation-two-secret-long-enough",
    ] as const

    const firstStore = openSqliteHomeFenceStore(registryPath)
    openedFenceStores.push(firstStore)
    const firstRelay = startRelay({
      hostname: "127.0.0.1",
      port: 0,
      publicUrl: "https://relay.test",
      homeFences: firstStore,
    })
    running.push(firstRelay)
    expect((await refuseHome(firstRelay, secrets[1], 1)).control.reason).toBe(
      "another home holds that id",
    )

    const generationZero = await dialHome(firstRelay, secrets[0])
    const firstRotation = nextControl(generationZero.socket, ["rotated", "refused"], 2_000)
    const firstRetirement = nextClose(generationZero.socket)
    generationZero.socket.send(JSON.stringify({
      t: "rotate",
      generation: 1,
      secret: secrets[1],
    } satisfies RelayControl))
    expect(await firstRotation).toEqual({ t: "rotated", generation: 1 })
    expect((await firstRetirement).code).toBe(4001)

    await firstRelay.stop()
    running.splice(running.indexOf(firstRelay), 1)
    firstStore.close()
    openedFenceStores.splice(openedFenceStores.indexOf(firstStore), 1)

    const secondStore = openSqliteHomeFenceStore(registryPath)
    openedFenceStores.push(secondStore)
    const secondRelay = startRelay({
      hostname: "127.0.0.1",
      port: 0,
      publicUrl: "https://relay.test",
      homeFences: secondStore,
    })
    running.push(secondRelay)
    const generationOne = await dialHome(secondRelay, secrets[1], "generation one", 1)
    expect(generationOne.greeting).toEqual(generationZero.greeting)
    expect(await (await fetch(`${secondRelay.url}/h/${HOME_A}/`)).text()).toBe("generation one")
    const secondRotation = nextControl(generationOne.socket, ["rotated", "refused"], 2_000)
    const secondRetirement = nextClose(generationOne.socket)
    generationOne.socket.send(JSON.stringify({
      t: "rotate",
      generation: 2,
      secret: secrets[2],
    } satisfies RelayControl))
    expect(await secondRotation).toEqual({ t: "rotated", generation: 2 })
    expect((await secondRetirement).code).toBe(4001)

    await secondRelay.stop()
    running.splice(running.indexOf(secondRelay), 1)
    secondStore.close()
    openedFenceStores.splice(openedFenceStores.indexOf(secondStore), 1)

    const thirdStore = openSqliteHomeFenceStore(registryPath)
    openedFenceStores.push(thirdStore)
    const thirdRelay = startRelay({
      hostname: "127.0.0.1",
      port: 0,
      publicUrl: "https://relay.test",
      homeFences: thirdStore,
    })
    running.push(thirdRelay)
    expect((await refuseHome(thirdRelay, secrets[0])).control.reason).toBe(
      "another home holds that id",
    )
    expect((await refuseHome(thirdRelay, secrets[1], 1)).control.reason).toBe(
      "another home holds that id",
    )

    const generationTwo = await dialHome(thirdRelay, secrets[2], "generation two", 2)
    expect(generationTwo.greeting).toEqual(generationZero.greeting)
    expect(await (await fetch(`${thirdRelay.url}/h/${HOME_A}/`)).text()).toBe("generation two")
  })

  test("two Bun relays sharing a registry accept exactly one concurrent first owner", async () => {
    const directory = await mkdtemp(join(tmpdir(), "tend-relay-fence-"))
    temporaryDirectories.push(directory)
    const registryPath = join(directory, "fences.sqlite")
    const stores = [
      openSqliteHomeFenceStore(registryPath),
      openSqliteHomeFenceStore(registryPath),
    ]
    openedFenceStores.push(...stores)
    const relays = stores.map((homeFences) => startRelay({
      hostname: "127.0.0.1",
      port: 0,
      homeFences,
    }))
    running.push(...relays)
    expect(
      await Promise.all(relays.map(async (relay) => (await fetch(`${relay.url}/health`)).status)),
    ).toEqual([200, 200])

    const claims = await Promise.allSettled([
      dialHome(relays[0]!, "first-secret-long-enough"),
      dialHome(relays[1]!, "second-secret-long-enough"),
    ])
    expect(claims.filter((claim) => claim.status === "fulfilled")).toHaveLength(1)
    const rejected = claims.filter((claim) => claim.status === "rejected")
    expect(rejected).toHaveLength(1)
    expect(String(rejected[0]!.reason)).toMatch(/another home holds that id/)
    expect(relays.reduce((count, relay) => count + relay.connectedHomes().length, 0)).toBe(1)
  })

  test("two SQLite-backed relays racing different successors persist one winner", async () => {
    const directory = await mkdtemp(join(tmpdir(), "tend-relay-fence-"))
    temporaryDirectories.push(directory)
    const registryPath = join(directory, "fences.sqlite")
    const stores = [
      openSqliteHomeFenceStore(registryPath),
      openSqliteHomeFenceStore(registryPath),
    ]
    openedFenceStores.push(...stores)
    const relays = stores.map((homeFences) => startRelay({
      hostname: "127.0.0.1",
      port: 0,
      publicUrl: "https://relay.test",
      homeFences,
    }))
    running.push(...relays)
    const standingSecret = "standing-secret-long-enough"
    const successorSecrets = [
      "first-successor-secret-long-enough",
      "second-successor-secret-long-enough",
    ] as const
    const predecessors = await Promise.all(relays.map((relay) => dialHome(relay, standingSecret)))
    const outcomes = predecessors.map((predecessor) => nextControl(
      predecessor.socket,
      ["rotated", "refused"],
      2_000,
    ))
    const retired = predecessors.map((predecessor) => nextClose(predecessor.socket))

    predecessors.forEach((predecessor, index) => {
      predecessor.socket.send(JSON.stringify({
        t: "rotate",
        generation: 1,
        secret: successorSecrets[index]!,
      } satisfies RelayControl))
    })
    const controls = await Promise.all(outcomes)
    expect(controls.map((control) => control.t).sort()).toEqual(["refused", "rotated"])
    await Promise.all(retired)
    expect(relays.flatMap((relay) => relay.connectedHomes())).toEqual([])
    const winner = controls.findIndex((control) => control.t === "rotated")
    const loser = winner === 0 ? 1 : 0

    for (const relay of relays) {
      await relay.stop()
      running.splice(running.indexOf(relay), 1)
    }
    for (const store of stores) {
      store.close()
      openedFenceStores.splice(openedFenceStores.indexOf(store), 1)
    }

    const restartedStore = openSqliteHomeFenceStore(registryPath)
    openedFenceStores.push(restartedStore)
    const restartedRelay = startRelay({
      hostname: "127.0.0.1",
      port: 0,
      publicUrl: "https://relay.test",
      homeFences: restartedStore,
    })
    running.push(restartedRelay)
    expect((await refuseHome(restartedRelay, standingSecret)).control.reason).toBe(
      "another home holds that id",
    )
    expect((await refuseHome(restartedRelay, successorSecrets[loser]!, 1)).control.reason).toBe(
      "another home holds that id",
    )

    const successor = await dialHome(
      restartedRelay,
      successorSecrets[winner]!,
      "durable rotation winner",
      1,
    )
    expect(successor.greeting).toEqual({
      t: "hello",
      origin: `https://relay.test/h/${HOME_A}`,
      base: `/h/${HOME_A}`,
    })
    expect(await (await fetch(`${restartedRelay.url}/h/${HOME_A}/`)).text()).toBe(
      "durable rotation winner",
    )
  })

  test("SQLite accepts an exact committed successor replay and preserves it across reopen", async () => {
    const directory = await mkdtemp(join(tmpdir(), "tend-relay-fence-"))
    temporaryDirectories.push(directory)
    const registryPath = join(directory, "fences.sqlite")
    const current = { homeId: HOME_A, generation: 0, secretDigest: "a".repeat(64) }
    const successor = { homeId: HOME_A, generation: 1, secretDigest: "b".repeat(64) }

    const firstStore = openSqliteHomeFenceStore(registryPath)
    openedFenceStores.push(firstStore)
    expect(await firstStore.authenticateOrRegister(current)).toEqual({
      kind: "accepted",
      fence: current,
    })
    expect(await firstStore.rotate(current, successor)).toEqual({
      kind: "accepted",
      fence: successor,
    })
    firstStore.close()
    openedFenceStores.splice(openedFenceStores.indexOf(firstStore), 1)

    const reopenedStore = openSqliteHomeFenceStore(registryPath)
    openedFenceStores.push(reopenedStore)
    expect(await reopenedStore.rotate(current, successor)).toEqual({
      kind: "accepted",
      fence: successor,
    })
    expect(await reopenedStore.authenticateOrRegister(current)).toEqual({ kind: "refused" })
    expect(await reopenedStore.authenticateOrRegister(successor)).toEqual({
      kind: "accepted",
      fence: successor,
    })
  })

  test("a corrupt existing registry fails closed without being reset", async () => {
    const directory = await mkdtemp(join(tmpdir(), "tend-relay-fence-"))
    temporaryDirectories.push(directory)
    const registryPath = join(directory, "fences.sqlite")
    const corrupt = new TextEncoder().encode("this is not a Tend relay fence registry")
    await writeFile(registryPath, corrupt)
    await chmod(registryPath, 0o600)

    expect(() => openSqliteHomeFenceStore(registryPath)).toThrow()
    expect(new Uint8Array(await readFile(registryPath))).toEqual(corrupt)
  })

  test("a version-one registry with noncanonical write behavior fails closed", async () => {
    const directory = await mkdtemp(join(tmpdir(), "tend-relay-fence-"))
    temporaryDirectories.push(directory)
    const registryPath = join(directory, "fences.sqlite")
    openSqliteHomeFenceStore(registryPath).close()
    const database = new Database(registryPath)
    database.exec(`
      CREATE TRIGGER discard_fence BEFORE INSERT ON home_fences
      BEGIN
        SELECT RAISE(IGNORE);
      END
    `)
    database.close()
    await chmod(registryPath, 0o600)
    const before = new Uint8Array(await readFile(registryPath))

    expect(() => openSqliteHomeFenceStore(registryPath)).toThrow()
    expect(new Uint8Array(await readFile(registryPath))).toEqual(before)
  })

  test("a registry whose owner is missing from its primary-key index fails closed", async () => {
    const directory = await mkdtemp(join(tmpdir(), "tend-relay-fence-"))
    temporaryDirectories.push(directory)
    const registryPath = join(directory, "fences.sqlite")
    const store = openSqliteHomeFenceStore(registryPath)
    expect(await store.authenticateOrRegister({
      homeId: HOME_A,
      generation: 0,
      secretDigest: "a".repeat(64),
    })).toEqual({
      kind: "accepted",
      fence: { homeId: HOME_A, generation: 0, secretDigest: "a".repeat(64) },
    })
    store.close()

    const database = new Database(registryPath, { readonly: true, strict: true })
    const pageSize = database
      .query<{ page_size: number }, []>("PRAGMA page_size")
      .get()?.page_size
    const rootPage = database
      .query<{ rootPage: number }, []>(`
        SELECT rootpage AS rootPage
        FROM sqlite_schema
        WHERE name = 'sqlite_autoindex_home_fences_1'
      `)
      .get()?.rootPage
    database.close()
    expect(pageSize).toBeNumber()
    expect(rootPage).toBeNumber()

    const bytes = new Uint8Array(await readFile(registryPath))
    const pageOffset = (rootPage! - 1) * pageSize!
    expect(bytes[pageOffset]).toBe(0x0a)
    const standingOwner = new TextEncoder().encode(HOME_A)
    const falseOwner = new TextEncoder().encode(HOME_B)
    let ownerOffset = -1
    for (let offset = pageOffset; offset <= pageOffset + pageSize! - standingOwner.length; offset += 1) {
      if (standingOwner.every((byte, index) => bytes[offset + index] === byte)) {
        ownerOffset = offset
        break
      }
    }
    expect(ownerOffset).toBeGreaterThanOrEqual(pageOffset)
    bytes.set(falseOwner, ownerOffset)
    await writeFile(registryPath, bytes)

    const corrupted = new Database(registryPath, { readonly: true, strict: true })
    expect(
      corrupted.query<{ quick_check: string }, []>("PRAGMA quick_check").all(),
    ).toEqual([{ quick_check: "ok" }])
    expect(
      corrupted
        .query<{ integrity_check: string }, []>("PRAGMA integrity_check")
        .all()
        .map((row) => row.integrity_check)
        .join("\n"),
    ).toMatch(/index|missing/i)
    corrupted.close()
    const before = new Uint8Array(await readFile(registryPath))

    expect(() => openSqliteHomeFenceStore(registryPath)).toThrow()
    expect(new Uint8Array(await readFile(registryPath))).toEqual(before)
  })
})

describe("machine relay authentication deadline", () => {
  test("a timed-out authority result cannot publish its machine afterward", async () => {
    const registry = createMemoryMachineFenceRegistry()
    await registry.enroll({
      installationId: INSTALLATION_A,
      machineRouteId: MACHINE_A,
      generation: 0,
      secretDigest: await sha256Hex("machine-a-secret-long-enough"),
    })
    const delayedAuthority = {
      authenticateExisting: async (
        candidate: Parameters<typeof registry.authenticateExisting>[0],
      ) => {
        await Bun.sleep(75)
        return registry.authenticateExisting(candidate)
      },
      rotate: registry.rotate,
    }
    const relay = startRelay({
      hostname: "127.0.0.1",
      port: 0,
      publicUrl: "https://relay.test",
      machineFences: delayedAuthority,
      authGraceMs: 10,
    })
    running.push(relay)

    const socket = new WebSocket(`ws://127.0.0.1:${relay.port}/hosts`)
    const controls: RelayControl[] = []
    socket.addEventListener("message", (event) => {
      if (typeof event.data !== "string") return
      const control = JSON.parse(event.data) as RelayControl
      controls.push(control)
    })
    const closed = new Promise<{ code: number; reason: string }>((resolve) => {
      socket.addEventListener("close", (event) => {
        resolve({ code: event.code, reason: event.reason })
      })
    })
    await new Promise<void>((resolve) => {
      socket.addEventListener("open", () => resolve())
    })
    socket.send(JSON.stringify({
      t: "machine-auth",
      installationId: INSTALLATION_A,
      machineRouteId: MACHINE_A,
      generation: 0,
      secret: "machine-a-secret-long-enough",
    } satisfies RelayControl))

    expect(await Promise.race([
      closed,
      Bun.sleep(500).then(() => {
        throw new Error("machine authentication deadline did not close")
      }),
    ])).toEqual({ code: 4401, reason: "auth first" })
    await Bun.sleep(100)
    expect(controls.some((control) => control.t === "hello")).toBe(false)
    expect((await fetch(
      `${relay.url}/i/${INSTALLATION_A}/m/${MACHINE_A}/v1/health`,
    )).status).toBe(502)
  })

  test("a predecessor authentication completing across rotation never becomes routable", async () => {
    const registry = createMemoryMachineFenceRegistry()
    await registry.enroll({
      installationId: INSTALLATION_A,
      machineRouteId: MACHINE_A,
      generation: 0,
      secretDigest: await sha256Hex("machine-a-secret-long-enough"),
    })
    const staleEntered = deferred<void>()
    const releaseStale = deferred<void>()
    let authentications = 0
    const authority = {
      authenticateExisting: async (
        candidate: Parameters<typeof registry.authenticateExisting>[0],
      ) => {
        authentications += 1
        if (authentications !== 2) {
          return registry.authenticateExisting(candidate)
        }
        staleEntered.resolve()
        await releaseStale.promise
        return { kind: "accepted" as const, fence: candidate }
      },
      rotate: registry.rotate,
    }
    const core = createRelayCore({
      publicUrl: "https://relay.test",
      machineFences: authority,
    })
    const opened = () => {
      const sent: RelayControl[] = []
      const closed: Array<{ code?: number; reason?: string }> = []
      const session = core.homeOpened({
        send: (data) => {
          if (typeof data === "string") sent.push(JSON.parse(data) as RelayControl)
        },
        close: (code, reason) => closed.push({ code, reason }),
      })
      return { session, sent, closed }
    }
    const authentication = (
      generation: number,
      secret: string,
    ): Extract<RelayControl, { t: "machine-auth" }> => ({
      t: "machine-auth",
      installationId: INSTALLATION_A,
      machineRouteId: MACHINE_A,
      generation,
      secret,
    })

    const standing = opened()
    await standing.session.control(JSON.stringify(
      authentication(0, "machine-a-secret-long-enough"),
    ))
    const stale = opened()
    const staleAuthentication = stale.session.control(JSON.stringify(
      authentication(0, "machine-a-secret-long-enough"),
    ))
    await staleEntered.promise

    await standing.session.control(JSON.stringify({
      t: "rotate",
      generation: 1,
      secret: "machine-a-successor-long-enough",
    } satisfies RelayControl))
    expect(standing.sent.at(-1)).toEqual({ t: "rotated", generation: 1 })
    releaseStale.resolve()
    await staleAuthentication
    expect(stale.sent.some((control) => control.t === "hello")).toBe(false)
    expect(stale.sent.at(-1)).toEqual({
      t: "refused",
      reason: "machine ownership changed",
    })
    expect(stale.closed).toEqual([{
      code: 4403,
      reason: "machine ownership changed",
    }])

    const successor = opened()
    await successor.session.control(JSON.stringify(
      authentication(1, "machine-a-successor-long-enough"),
    ))
    expect(successor.sent).toEqual([{
      t: "hello",
      origin: `https://relay.test/i/${INSTALLATION_A}/m/${MACHINE_A}`,
      base: `/i/${INSTALLATION_A}/m/${MACHINE_A}`,
    }])
    core.stop()
  })
})

describe("machine relay durable fence", () => {
  test("a rotated machine owner survives a Bun relay and registry restart", async () => {
    const directory = await mkdtemp(join(tmpdir(), "tend-machine-relay-fence-"))
    temporaryDirectories.push(directory)
    const registryPath = join(directory, "machine-fences.sqlite")
    const firstStore = openSqliteMachineFenceRegistry(registryPath)
    openedFenceStores.push(firstStore)
    await firstStore.enroll({
      installationId: INSTALLATION_A,
      machineRouteId: MACHINE_A,
      generation: 0,
      secretDigest: await sha256Hex("machine-a-secret-long-enough"),
    })
    const firstRelay = startRelay({
      hostname: "127.0.0.1",
      port: 0,
      publicUrl: "https://relay.test",
      machineFences: firstStore,
    })
    running.push(firstRelay)
    const predecessor = await dialMachine(firstRelay, {
      installationId: INSTALLATION_A,
      machineRouteId: MACHINE_A,
      generation: 0,
      secret: "machine-a-secret-long-enough",
    })
    const rotated = nextControl(predecessor.socket, ["rotated", "refused"])
    const retired = nextClose(predecessor.socket)
    predecessor.socket.send(JSON.stringify({
      t: "rotate",
      generation: 1,
      secret: "machine-a-successor-long-enough",
    } satisfies RelayControl))
    expect(await rotated).toEqual({ t: "rotated", generation: 1 })
    expect((await retired).code).toBe(4001)

    await firstRelay.stop()
    running.splice(running.indexOf(firstRelay), 1)
    firstStore.close()
    openedFenceStores.splice(openedFenceStores.indexOf(firstStore), 1)

    const reopenedStore = openSqliteMachineFenceRegistry(registryPath)
    openedFenceStores.push(reopenedStore)
    const secondRelay = startRelay({
      hostname: "127.0.0.1",
      port: 0,
      publicUrl: "https://relay.test",
      machineFences: reopenedStore,
    })
    running.push(secondRelay)
    await expect(dialMachine(secondRelay, {
      installationId: INSTALLATION_A,
      machineRouteId: MACHINE_A,
      generation: 0,
      secret: "machine-a-secret-long-enough",
    })).rejects.toThrow(/another machine holds that route/)
    await expect(dialMachine(secondRelay, {
      installationId: INSTALLATION_A,
      machineRouteId: MACHINE_B,
      generation: 1,
      secret: "machine-a-successor-long-enough",
    })).rejects.toThrow(/another machine holds that route/)
    const successor = await dialMachine(secondRelay, {
      installationId: INSTALLATION_A,
      machineRouteId: MACHINE_A,
      generation: 1,
      secret: "machine-a-successor-long-enough",
      answer: "machine successor after restart",
    })
    expect(successor.greeting).toEqual({
      t: "hello",
      origin: `https://relay.test/i/${INSTALLATION_A}/m/${MACHINE_A}`,
      base: `/i/${INSTALLATION_A}/m/${MACHINE_A}`,
    })
    expect(await (
      await fetch(
        `${secondRelay.url}/i/${INSTALLATION_A}/m/${MACHINE_A}/v1/health`,
        { headers: { "sec-fetch-site": "same-origin" } },
      )
    ).text()).toBe("machine successor after restart")
  })
})

runRelaySuite("bun", async () => {
  const machineFences = createMemoryMachineFenceRegistry()
  await machineFences.enroll({
    installationId: INSTALLATION_A,
    machineRouteId: MACHINE_A,
    generation: 0,
    secretDigest: await sha256Hex("machine-a-secret-long-enough"),
  })
  await machineFences.enroll({
    installationId: INSTALLATION_A,
    machineRouteId: MACHINE_B,
    generation: 0,
    secretDigest: await sha256Hex("machine-b-secret-long-enough"),
  })
  await machineFences.enroll({
    installationId: INSTALLATION_A,
    machineRouteId: HOME_A,
    generation: 0,
    secretDigest: await sha256Hex("machine-c-secret-long-enough"),
  })
  const relay = startRelay({
    hostname: "127.0.0.1",
    port: 0,
    publicUrl: "https://relay.test",
    allowedHomes: [HOME_A, HOME_B],
    homeFences: createMemoryHomeFenceStore(),
    machineFences,
    authGraceMs: 100,
  })
  running.push(relay)
  return {
    url: relay.url,
    wsUrl: `ws://127.0.0.1:${relay.port}`,
    publicUrl: "https://relay.test",
    homes: async () => relay.connectedHomes(),
  }
}, { hangUpObservable: true, departedHomeFence: true, machineRoutes: true })
