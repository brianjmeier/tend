/** The Bun relay, in process, through the shared suite. */
import { afterEach, describe, expect, test } from "bun:test"
import { Database } from "bun:sqlite"
import { chmod, mkdtemp, readFile, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"

import { decodeChunk, encodeChunk, type RelayControl } from "./frames"
import {
  createMemoryHomeFenceStore,
  type HomeFenceStore,
} from "./home-fence"
import { openSqliteHomeFenceStore } from "./home-fence-sqlite"
import {
  createRelayCore,
  type HomeSession,
  type RelayCore,
  type RelayCoreOptions,
} from "./relay-core"
import { startRelay, type Relay } from "./relay"
import { HOME_A, HOME_B, runRelaySuite } from "./relay-suite"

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

  test("a socket closed during fence authentication never becomes a live home", async () => {
    const entered = deferred<void>()
    const release = deferred<void>()
    const homeFences: HomeFenceStore = {
      authenticateOrRegister: async (candidate) => {
        entered.resolve()
        await release.promise
        return { kind: "accepted", fence: candidate }
      },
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
})

type DialedHome = {
  readonly socket: WebSocket
  readonly greeting: Extract<RelayControl, { t: "hello" }>
}

const dialHome = (relay: Relay, secret: string, answer?: string): Promise<DialedHome> => {
  const socket = new WebSocket(`ws://127.0.0.1:${relay.port}/hosts`)
  return new Promise((resolve, reject) => {
    socket.addEventListener("open", () => {
      socket.send(JSON.stringify({ t: "auth", hostId: HOME_A, secret } satisfies RelayControl))
    })
    socket.addEventListener("message", (event) => {
      if (typeof event.data !== "string") return
      const control = JSON.parse(event.data) as RelayControl
      if (control.t === "hello") resolve({ socket, greeting: control })
      if (control.t === "refused") reject(new Error(control.reason))
      if (control.t === "req" && answer !== undefined) {
        socket.send(JSON.stringify({ t: "res", id: control.id, status: 200, headers: {} }))
        socket.send(encodeChunk(control.id, new TextEncoder().encode(answer)))
        socket.send(JSON.stringify({ t: "end", id: control.id }))
      }
    })
    socket.addEventListener("close", (event) => reject(new Error(`closed ${event.code} ${event.reason}`)))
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

runRelaySuite("bun", () => {
  const relay = startRelay({
    hostname: "127.0.0.1",
    port: 0,
    publicUrl: "https://relay.test",
    allowedHomes: [HOME_A, HOME_B],
    homeFences: createMemoryHomeFenceStore(),
  })
  running.push(relay)
  return {
    url: relay.url,
    wsUrl: `ws://127.0.0.1:${relay.port}`,
    publicUrl: "https://relay.test",
    homes: async () => relay.connectedHomes(),
  }
}, { hangUpObservable: true, departedHomeFence: true })
