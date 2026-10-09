import { afterEach, describe, expect, test } from "bun:test"
import { Database } from "bun:sqlite"
import { homeIdFromSecret } from "../../packages/protocol/src/home-id"
import { chmod, mkdtemp, readFile, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"

import { decodeChunk, encodeChunk, sha256Hex, type RelayControl } from "../../packages/protocol/src/frames"
import type { Timers } from "../../packages/protocol/src/timers"
import {
  createMemoryHomeFenceStore,
  type HomeFenceStore,
} from "./home-fence"
import { openSqliteHomeFenceStore } from "./home-fence-sqlite"
import {
  createMemoryMachineFenceRegistry,
  type MachineFenceAuthority,
} from "./machine-fence"
import { openSqliteMachineFenceRegistry } from "./machine-fence-sqlite"
import {
  createRelayCore,
  relayBuildOf,
  stampRelayBuild,
  RELAY_AUTH_GRACE_MS,
  RELAY_AUTH_OPERATION_MS,
  RELAY_AUTH_OPERATIONS_MAX,
  RELAY_PING_INTERVAL_MS,
  RELAY_PONG_GRACE_MS,
  type HomeSession,
  type HomeSocket,
  type PendingAuthentication,
  type RelayCore,
  type RelayCoreOptions,
} from "./relay-core"
import { testClock, type TestClock } from "../../packages/protocol/src/test-clock"
import { RELAY_STOP_BOUND_MS, RELAY_STOP_GOODBYE_MS, startRelay as startBunRelay, type Relay, type RelayOptions } from "./relay"
import { TEND_BUILD_ID } from "../../packages/protocol/src/wire-vocabulary"
import {
  HOME_A,
  HOME_B,
  INSTALLATION_A,
  MACHINE_A,
  MACHINE_B,
  runRelaySuite,
} from "./relay-suite"

const BUILD = "0.0.1-test+bun-core"
const clocks = new WeakMap<Relay, TestClock>()
const privateHomeStores = new WeakMap<Relay, HomeFenceStore>()
const startRelay = (options: RelayOptions = {}, clock = testClock({ startsAt: Date.now() })): Relay => {
  const relay = startBunRelay({ build: BUILD, now: clock.now, timers: clock.timers, wait: clock.wait, ...options })
  clocks.set(relay, clock)
  if (options.homeFences !== undefined) privateHomeStores.set(relay, options.homeFences)
  return relay
}
const clockOf = (relay: Relay): TestClock => {
  const clock = clocks.get(relay)
  if (clock === undefined) throw new Error("This relay was not started on a test clock.")
  return clock
}
const closeOf = (socket: WebSocket): Promise<{ code: number; reason: string }> =>
  new Promise((resolve) => {
    socket.addEventListener("close", (event) => resolve({ code: event.code, reason: event.reason }))
  })
const stopRelay = async (relay: Relay): Promise<void> => {
  const stopping = relay.stop()
  const clock = clocks.get(relay)
  if (clock !== undefined) await clock.advance(RELAY_STOP_GOODBYE_MS + RELAY_STOP_BOUND_MS)
  await stopping
}

const running: Relay[] = []
const openedFenceStores: Array<{ close(): void }> = []
const temporaryDirectories: string[] = []
afterEach(async () => {
  for (const relay of running.splice(0)) await stopRelay(relay)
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
  const core = createRelayCore({ publicUrl: "https://relay.test", build: BUILD, ...options })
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

const openCorePipe = (core: RelayCore) => {
  const route = core.routeOf(new Request(`https://relay.test/h/${HOME_A}/pipe`))
  if (route === undefined) throw new Error("expected a sealed pipe route")
  const closed: Array<{ code?: number; reason?: string }> = []
  const opened = core.pipeOpened({ send: () => {}, close: (code, reason) => closed.push({ code, reason }) }, route)
  return { opened, closed }
}



const machineCoreWorld = async () => {
  const registry = createMemoryMachineFenceRegistry()
  await registry.enroll({
    installationId: INSTALLATION_A,
    machineRouteId: MACHINE_A,
    generation: 0,
    secretDigest: await sha256Hex("machine-a-secret-long-enough"),
  })
  const sent: Array<RelayControl | Uint8Array> = []
  const core = createRelayCore({ publicUrl: "https://relay.test", build: BUILD, homeFences: createMemoryHomeFenceStore(), machineFences: registry, machineEnrollment: registry })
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

    const sealed = new Uint8Array([0x9f, 0x00, 0x7b])
    opened.frame(sealed)
    const carried = world.sent.at(-1)
    expect(carried).toBeInstanceOf(Uint8Array)
    expect(decodeChunk(carried as Uint8Array)).toEqual({ id: opened.id, data: sealed })

    await world.session.control(JSON.stringify({
      t: "pipe-close",
      id: opened.id,
      code: 4403,
      reason: "this door has no key",
    } satisfies RelayControl))
    expect(closed).toEqual([{ code: 4403, reason: "this door has no key" }])
    world.core.stop()
  })

  test("two installations with the same machine route keep secrets and sealed bytes separate", async () => {
    const registry = createMemoryMachineFenceRegistry()
    const installations = [INSTALLATION_A, HOME_B] as const
    const secrets = ["first-machine-secret-long-enough", "second-machine-secret-long-enough"] as const
    for (let index = 0; index < installations.length; index++) {
      await registry.enroll({
        installationId: installations[index], machineRouteId: MACHINE_A, generation: 0,
        secretDigest: await sha256Hex(secrets[index]),
      })
    }
    const core = createRelayCore({ publicUrl: "https://relay.test", homeFences: createMemoryHomeFenceStore(), machineFences: registry, machineEnrollment: registry })
    const sent: Array<Array<RelayControl | Uint8Array>> = [[], []]
    for (let index = 0; index < installations.length; index++) {
      const socket = core.homeOpened({
        send: data => sent[index].push(typeof data === "string" ? JSON.parse(data) as RelayControl : data),
        close: () => {},
      })
      await socket.control(JSON.stringify({
        t: "machine-auth", installationId: installations[index], machineRouteId: MACHINE_A,
        generation: 0, secret: secrets[index],
      } satisfies RelayControl))
      expect(sent[index].some(frame => !(frame instanceof Uint8Array) && frame.t === "hello")).toBe(true)
    }
    const wronglyBound = core.homeOpened({ send: data => sent[0].push(JSON.parse(String(data)) as RelayControl), close: () => {} })
    await wronglyBound.control(JSON.stringify({
      t: "machine-auth", installationId: HOME_B, machineRouteId: MACHINE_A,
      generation: 0, secret: secrets[0],
    } satisfies RelayControl))
    expect(sent[0].at(-1)).toMatchObject({ t: "refused" })

    for (let index = 0; index < installations.length; index++) {
      const route = core.routeOf(new Request(`https://relay.test/i/${installations[index]}/m/${MACHINE_A}/pipe`))
      if (route === undefined) throw new Error("expected an installation-scoped machine route")
      const opened = core.pipeOpened({ send: () => {}, close: () => {} }, route)
      if ("refused" in opened) throw new Error(opened.reason)
      expect(opened.key).toBe(`machine:${installations[index]}:${MACHINE_A}`)
      const peer = 1 - index
      const peerCount = sent[peer].length
      const payload = new Uint8Array([index + 1, 0x7f])
      opened.frame(payload)
      expect(decodeChunk(sent[index].at(-1) as Uint8Array)).toEqual({ id: opened.id, data: payload })
      expect(sent[peer]).toHaveLength(peerCount)
    }
    core.stop()
  })
})

describe("relay liveness", () => {
  test("an authenticated endpoint receives an acknowledgement for its exact probe", async () => {
    const world = await relayCoreWorld()
    await world.session.control(JSON.stringify({ t: "ping", nonce: 17 } satisfies RelayControl))
    expect(world.sent.at(-1)).toEqual({ t: "pong", nonce: 17 })
    world.core.stop()
  })

  test("a subdomain browser route gets app guidance without reaching its home", async () => {
    const relay = startRelay({
      hostname: "127.0.0.1",
      port: 0,
      domain: "relay.test",
    })
    running.push(relay)
    const home = await dialHome(relay, "subdomain-secret-long-enough")
    const response = await fetch(`${relay.url}/v1/health`, {
      headers: { host: `${HOME_A}.relay.test`, accept: "text/html" },
    })
    expect(response.status).toBe(200)
    expect(await response.text()).toContain("Install the Tend app")
    const pong = nextControl(home.socket, ["pong"])
    home.socket.send(JSON.stringify({ t: "ping", nonce: 23 } satisfies RelayControl))
    expect(await pong).toEqual({ t: "pong", nonce: 23 })
    expect(home.socket.readyState).toBe(WebSocket.OPEN)
  })
})

describe("what the relay says it is", () => {
  test("the build is the deploy's stamp on this tree's version, or the version alone", () => {
    expect(relayBuildOf(undefined)).toBe(TEND_BUILD_ID)
    expect(relayBuildOf("  ")).toBe(TEND_BUILD_ID)
    expect(relayBuildOf(" 1a2b3c4 ")).toBe(`${TEND_BUILD_ID}+1a2b3c4`)
    expect(relayBuildOf("2026-09-16.rc-1")).toBe(`${TEND_BUILD_ID}+2026-09-16.rc-1`)
    for (const malformed of ["a b", "sha+1", "x".repeat(33), "ünicode"]) {
      expect(() => relayBuildOf(malformed)).toThrow(/TEND_RELAY_BUILD must be SemVer build metadata/)
    }
  })

  test("a deploy's stamp joins a digested build after its digest, and the whole id stays within 64", () => {
    expect(stampRelayBuild("0.0.1-alpha.86+ab12cd34ef56", "fc89ef849")).toBe("0.0.1-alpha.86+ab12cd34ef56.fc89ef849")
    expect(stampRelayBuild("0.0.1-alpha.86", "fc89ef849")).toBe("0.0.1-alpha.86+fc89ef849")
    expect(stampRelayBuild("0.0.1-alpha.86+ab12cd34ef56", undefined)).toBe("0.0.1-alpha.86+ab12cd34ef56")
    const long = "0.0.1-release-candidate.86+ab12cd34ef56"
    expect(stampRelayBuild(long, "x".repeat(24))).toHaveLength(64)
    expect(() => stampRelayBuild(long, "x".repeat(25))).toThrow(/at most 24/)
    expect(() => stampRelayBuild("0.0.1-alpha.86+ab12cd34ef56", "x".repeat(33))).toThrow(/at most 32/)
  })

  test("a deploy's stamp is dot-separated identifiers, none of them empty", () => {
    for (const stamp of ["a..b", ".a", "a.", "."]) {
      expect(() => stampRelayBuild("0.0.1-alpha.86+ab12cd34ef56", stamp)).toThrow(/TEND_RELAY_BUILD must be SemVer build metadata/)
    }
    expect(stampRelayBuild("0.0.1-alpha.86+ab12cd34ef56", "fc89.ef-849")).toBe("0.0.1-alpha.86+ab12cd34ef56.fc89.ef-849")
  })

  test("a build id that leaves no room for a stamp refuses one by saying so", () => {
    const full = `0.0.1+${"a".repeat(57)}`
    expect(() => stampRelayBuild(full, "x")).toThrow(`${full} is ${full.length} characters, so a relay stamp would carry it past 64`)
    expect(stampRelayBuild(full, undefined)).toBe(full)
  })

  test("a core says the build it was given, and a core given none says the tree's version", async () => {
    const stamped = await relayCoreWorld({ build: "0.0.1-test+stamped" })
    expect(stamped.sent[0]).toMatchObject({ t: "hello", version: "0.0.1-test+stamped" })
    stamped.core.stop()
    const unstamped = await relayCoreWorld({ build: undefined })
    expect(unstamped.sent[0]).toMatchObject({ t: "hello", version: TEND_BUILD_ID })
    unstamped.core.stop()
  })

  test("the machine door is named only where a machine can both enroll and authenticate", async () => {
    const registry = createMemoryMachineFenceRegistry()
    const doorsOf = async (options: RelayCoreOptions) => {
      const world = await relayCoreWorld(options)
      const greeted = world.sent[0] as Extract<RelayControl, { t: "hello" }>
      world.core.stop()
      return greeted.doors
    }
    expect(await doorsOf({})).toEqual(["hosts", "pipe"])
    expect(await doorsOf({ machineFences: registry })).toEqual(["hosts", "pipe"])
    expect(await doorsOf({ machineEnrollment: registry })).toEqual(["hosts", "pipe"])
    expect(await doorsOf({ machineFences: registry, machineEnrollment: registry })).toEqual(["hosts", "pipe"])
    expect(await doorsOf({ homeFences: createMemoryHomeFenceStore([{ homeId: HOME_A, generation: 0, secretDigest: await sha256Hex("a-secret-long-enough") }]), machineFences: registry, machineEnrollment: registry })).toEqual(["hosts", "pipe", "machine"])
  })

  test("a pre-enrolled machine cannot authenticate while its home authority is absent", async () => {
    const registry = createMemoryMachineFenceRegistry()
    await registry.enroll({
      installationId: INSTALLATION_A,
      machineRouteId: MACHINE_A,
      generation: 0,
      secretDigest: await sha256Hex("machine-a-secret-long-enough"),
    })
    const core = createRelayCore({ machineFences: registry, machineEnrollment: registry })
    const sent: RelayControl[] = []
    const closed: Array<{ code?: number; reason?: string }> = []
    const session = core.homeOpened({
      send: data => { if (typeof data === "string") sent.push(JSON.parse(data) as RelayControl) },
      close: (code, reason) => closed.push({ code, reason }),
    })
    await session.control(JSON.stringify({
      t: "machine-auth", installationId: INSTALLATION_A, machineRouteId: MACHINE_A,
      generation: 0, secret: "machine-a-secret-long-enough",
    } satisfies RelayControl))
    expect(session.authenticated).toBe(false)
    expect(sent.at(-1)).toMatchObject({ t: "refused" })
    expect(closed.at(-1)?.code).toBe(4403)
    const restored = core.adoptMachine({
      send: () => {},
      close: (code, reason) => closed.push({ code, reason }),
    }, {
      installationId: INSTALLATION_A, machineRouteId: MACHINE_A,
      generation: 0, secretDigest: await sha256Hex("machine-a-secret-long-enough"),
    })
    expect(restored).toBeUndefined()
    expect(closed.at(-1)).toEqual({ code: 4403, reason: "machine home authority unavailable" })
    core.stop()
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
        version: BUILD,
        doors: ["hosts", "pipe"],
      })
      accepted.core.stop()
    }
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


  test("a socket closed during fence authentication never becomes a live home", async () => {
    const entered = deferred<void>()
    const release = deferred<void>()
    const homeFences: HomeFenceStore = {
      lookup: async homeId => ({ homeId, generation: 0, secretDigest: "0".repeat(64) }),
      authenticateOrRegister: async (candidate) => {
        entered.resolve()
        await release.promise
        return { kind: "accepted", fence: candidate }
      },
      rotate: async () => ({ kind: "refused" }),
    }
    const sent: RelayControl[] = []
    const core = createRelayCore({
      publicUrl: "https://relay.test", build: BUILD,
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
    expect(openCorePipe(core).opened).toEqual({ refused: 4502, reason: "home-away" })
    core.stop()
  })

  test("concurrent same-secret authentication replaces the superseded live socket", async () => {
    const bothEntered = deferred<void>()
    const releases = [deferred<void>(), deferred<void>()]
    let calls = 0
    const homeFences: HomeFenceStore = {
      lookup: async homeId => ({ homeId, generation: 0, secretDigest: "0".repeat(64) }),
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
    const core = createRelayCore({ publicUrl: "https://relay.test", build: BUILD, homeFences })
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
    const pipe = openCorePipe(core)
    expect("refused" in pipe.opened).toBe(false)
    expect(sent[0].filter((control) => control.t === "pipe-open")).toEqual([])
    expect(sent[1].filter((control) => control.t === "pipe-open")).toHaveLength(1)
    core.stop()
  })

  test("a fence authority failure terminates authentication without a live route", async () => {
    let attempts = 0
    const sent: RelayControl[] = []
    const closed: Array<{ code?: number; reason?: string }> = []
    const core = createRelayCore({
      publicUrl: "https://relay.test", build: BUILD,
      homeFences: {
        lookup: async homeId => ({ homeId, generation: 0, secretDigest: "0".repeat(64) }),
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
    expect(openCorePipe(core).opened).toEqual({ refused: 4502, reason: "home-away" })

    await expect(authenticate()).resolves.toBeUndefined()
    expect(attempts).toBe(1)
    expect(sent).toHaveLength(1)
    expect(closed).toHaveLength(1)
    core.stop()
  })

  test("rotation removes routing and closes sealed pipes before authority settles", async () => {
    const rotationEntered = deferred<void>()
    const releaseRotation = deferred<void>()
    const homeFences: HomeFenceStore = {
      lookup: async homeId => ({ homeId, generation: 0, secretDigest: "0".repeat(64) }),
      authenticateOrRegister: async (candidate) => ({ kind: "accepted", fence: candidate }),
      rotate: async (_current, successor) => {
        rotationEntered.resolve()
        await releaseRotation.promise
        return { kind: "accepted", fence: successor }
      },
    }
    const world = await relayCoreWorld({ homeFences })
    world.sent.length = 0
    const pipe = openCorePipe(world.core)
    expect("refused" in pipe.opened).toBe(false)

    const rotating = world.session.control(JSON.stringify({
      t: "rotate",
      generation: 1,
      secret: "successor-secret-long-enough",
    } satisfies RelayControl))
    await rotationEntered.promise
    expect(world.core.connectedHomes()).toEqual([])
    expect(pipe.closed).toEqual([{ code: 4502, reason: "home-away" }])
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
        lookup: async homeId => ({ homeId, generation: 0, secretDigest: "0".repeat(64) }),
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
    expect(openCorePipe(world.core).opened).toEqual({ refused: 4502, reason: "home-away" })
    world.core.stop()
  })

  test("a commit-ambiguous rotation error retires old routing but preserves its successor", async () => {
    const authority = createMemoryHomeFenceStore()
    const homeFences: HomeFenceStore = {
      lookup: async homeId => ({ homeId, generation: 0, secretDigest: "0".repeat(64) }),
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
      version: BUILD,
      doors: ["hosts", "pipe"],
    }])

    const pipe = openCorePipe(world.core)
    expect("refused" in pipe.opened).toBe(false)
    expect(successorSent.some((control) => !(control instanceof Uint8Array) && control.t === "pipe-open")).toBe(true)
    world.core.stop()
  })

  test("a lost rotated receipt still closes the predecessor after the durable commit", async () => {
    const authority = createMemoryHomeFenceStore()
    await authority.authenticateOrRegister({ homeId: HOME_A, generation: 0, secretDigest: await sha256Hex("standing-secret-long-enough") })
    const sent: RelayControl[] = []
    const closed: Array<{ code?: number; reason?: string }> = []
    const core = createRelayCore({ publicUrl: "https://relay.test", build: BUILD, homeFences: authority })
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
      version: BUILD,
      doors: ["hosts", "pipe"],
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
  _answer?: string,
): Promise<DialedEndpoint> => {
  const socket = new WebSocket(`ws://127.0.0.1:${relay.port}/hosts`)
  return new Promise((resolve, reject) => {
    let settled = false
    const finish = (outcome: () => void) => {
      if (settled) return
      settled = true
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

/** Explicit trusted fixture import for legacy lifecycle tests. This is not
 * done by dialHome or by any public authentication/request path. */
const importLegacyFixtureOwner = async (relay: Relay, secret: string) => {
  const store = privateHomeStores.get(relay)
  if (store === undefined) throw new Error("Expected an owned fixture registry")
  if (await store.lookup(HOME_A) !== undefined) return
  expect(await store.authenticateOrRegister({ homeId: HOME_A, generation: 0, secretDigest: await sha256Hex(secret) })).toMatchObject({ kind: "accepted" })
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

const expectSealedPipe = async (
  relay: Relay,
  endpoint: WebSocket,
  path = `/h/${HOME_A}/pipe`,
): Promise<void> => {
  const opened = nextControl(endpoint, ["pipe-open"])
  const socket = new WebSocket(`ws://127.0.0.1:${relay.port}${path}`)
  await new Promise<void>((resolve, reject) => {
    socket.addEventListener("open", () => resolve())
    socket.addEventListener("error", () => reject(new Error("sealed pipe did not open")))
  })
  expect((await opened).t).toBe("pipe-open")
  socket.close()
}

const expectSealedPipeAway = async (relay: Relay, path = `/h/${HOME_A}/pipe`) => {
  const socket = new WebSocket(`ws://127.0.0.1:${relay.port}${path}`)
  const closed = new Promise<CloseEvent>((resolve) => socket.addEventListener("close", resolve))
  await new Promise<void>((resolve) => socket.addEventListener("open", () => resolve()))
  expect((await closed).code).toBe(4502)
}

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
  })
}

describe("relay ownership fence", () => {
  test("an unfenced relay does not retain anonymous claims after departure", async () => {
    const relay = startRelay({ hostname: "127.0.0.1", port: 0 })
    running.push(relay)

    const first = await dialHome(relay, "first-secret-long-enough")
    first.socket.close()
    while (relay.connectedHomes().length > 0) await Bun.sleep(25)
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
    await expectSealedPipe(relay, legacy.socket)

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

    const reclaimed = await dialHome(relay, "another-legacy-secret", "legacy A reclaimed")
    await expectSealedPipe(relay, reclaimed.socket)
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

    const actualSecret = "01".repeat(32), birth = await homeIdFromSecret(actualSecret)
    const claims = await Promise.allSettled([
      dialEndpoint(relays[0]!, { t: "auth", hostId: birth, secret: actualSecret }),
      dialEndpoint(relays[1]!, { t: "auth", hostId: birth, secret: "02".repeat(32) }),
    ])

    expect(claims.filter((claim) => claim.status === "fulfilled")).toHaveLength(1)
    const rejected = claims.filter((claim) => claim.status === "rejected")
    expect(rejected).toHaveLength(1)
    expect(String(rejected[0]!.reason)).toMatch(/secret does not own that id|another home holds that id/)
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

    const legacy = await dialHome(relay, "legacy-owner-long-enough", "legacy owner")
    await expectSealedPipe(relay, legacy.socket)
  })

  test("only a registered generation-zero owner can rotate to generation one", async () => {
    const relay = startRelay({
      hostname: "127.0.0.1",
      port: 0,
      publicUrl: "https://relay.test", build: BUILD,
      homeFences: createMemoryHomeFenceStore(),
    })
    running.push(relay)
    const successorSecret = "successor-secret-long-enough"

    await expect(dialHome(relay, successorSecret, undefined, 1)).rejects.toThrow(
      /home ownership proof required/,
    )
    expect(relay.connectedHomes()).toEqual([])

    await importLegacyFixtureOwner(relay, "standing-secret-long-enough")
    const standing = await dialHome(relay, "standing-secret-long-enough", "standing owner")
    await expectSealedPipe(relay, standing.socket)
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
      version: BUILD,
      doors: ["hosts", "pipe"],
    })
    await expectSealedPipe(relay, successor.socket)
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
      await importLegacyFixtureOwner(firstRelay, standingSecret)
    const standing = await dialHome(firstRelay, standingSecret)
      const outcome = nextControl(standing.socket, ["rotated", "refused"], 2_000)
      const retired = nextClose(standing.socket)

      standing.socket.send(JSON.stringify(rotation))
      expect(await outcome).toEqual({ t: "refused", reason: "home rotation refused" })
      expect((await retired).code).toBe(4403)
      expect(firstRelay.connectedHomes()).toEqual([])
    }

    await stopRelay(firstRelay)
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

    const returned = await dialHome(secondRelay, standingSecret, "standing owner remains")
    await expectSealedPipe(secondRelay, returned.socket)
  })

  test("an old authentication completing during rotation never becomes routable", async () => {
    const authority = createMemoryHomeFenceStore()
    const staleAuthenticationEntered = deferred<void>()
    const releaseStaleAuthentication = deferred<void>()
    const rotationEntered = deferred<void>()
    const releaseRotation = deferred<void>()
    let authentications = 0
    const homeFences: HomeFenceStore = {
      lookup: async homeId => ({ homeId, generation: 0, secretDigest: "0".repeat(64) }),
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
      publicUrl: "https://relay.test", build: BUILD,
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
    await expectSealedPipeAway(relay)

    releaseRotation.resolve()
    expect(await rotated).toEqual({ t: "rotated", generation: 1 })
    await retired
    expect(relay.connectedHomes()).toEqual([])

    const successor = await dialHome(relay, successorSecret, "successor owner", 1)
    await expectSealedPipe(relay, successor.socket)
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
      publicUrl: "https://relay.test", build: BUILD,
      homeFences: firstStore,
    })
    running.push(firstRelay)
    await importLegacyFixtureOwner(firstRelay, "first-secret-long-enough")
    const firstHome = await dialHome(firstRelay, "first-secret-long-enough", "before restart")
    expect(firstHome.greeting).toEqual({
      t: "hello",
      origin: `https://relay.test/h/${HOME_A}`,
      base: `/h/${HOME_A}`,
      version: BUILD,
      doors: ["hosts", "pipe"],
    })
    await expectSealedPipe(firstRelay, firstHome.socket)

    await stopRelay(firstRelay)
    running.splice(running.indexOf(firstRelay), 1)
    firstStore.close()
    openedFenceStores.splice(openedFenceStores.indexOf(firstStore), 1)

    const secondStore = openSqliteHomeFenceStore(registryPath)
    openedFenceStores.push(secondStore)
    const secondRelay = startRelay({
      hostname: "127.0.0.1",
      port: 0,
      publicUrl: "https://relay.test", build: BUILD,
      homeFences: secondStore,
    })
    running.push(secondRelay)
    await expect(dialHome(secondRelay, "second-secret-long-enough", "impostor")).rejects.toThrow(
      /another home holds that id/,
    )
    expect(secondRelay.connectedHomes()).toEqual([])

    const returned = await dialHome(secondRelay, "first-secret-long-enough", "after restart")
    expect(returned.greeting).toEqual(firstHome.greeting)
    await expectSealedPipe(secondRelay, returned.socket)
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
      publicUrl: "https://relay.test", build: BUILD,
      homeFences: firstStore,
    })
    running.push(firstRelay)
    await importLegacyFixtureOwner(firstRelay, standingSecret)
    const standing = await dialHome(firstRelay, standingSecret, "before rotation")
    await expectSealedPipe(firstRelay, standing.socket)
    const retired = nextClose(standing.socket)
    standing.socket.send(JSON.stringify({
      t: "rotate",
      generation: 1,
      secret: successorSecret,
    } satisfies RelayControl))
    await retired
    expect(firstRelay.connectedHomes()).toEqual([])

    await stopRelay(firstRelay)
    running.splice(running.indexOf(firstRelay), 1)
    firstStore.close()
    openedFenceStores.splice(openedFenceStores.indexOf(firstStore), 1)

    const secondStore = openSqliteHomeFenceStore(registryPath)
    openedFenceStores.push(secondStore)
    const secondRelay = startRelay({
      hostname: "127.0.0.1",
      port: 0,
      publicUrl: "https://relay.test", build: BUILD,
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
      version: BUILD,
      doors: ["hosts", "pipe"],
    })
    await expectSealedPipe(secondRelay, successor.socket)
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
      publicUrl: "https://relay.test", build: BUILD,
      homeFences: firstStore,
    })
    running.push(firstRelay)
    expect((await refuseHome(firstRelay, secrets[1], 1)).control.reason).toBe(
      "home ownership proof required",
    )

    await importLegacyFixtureOwner(firstRelay, secrets[0])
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

    await stopRelay(firstRelay)
    running.splice(running.indexOf(firstRelay), 1)
    firstStore.close()
    openedFenceStores.splice(openedFenceStores.indexOf(firstStore), 1)

    const secondStore = openSqliteHomeFenceStore(registryPath)
    openedFenceStores.push(secondStore)
    const secondRelay = startRelay({
      hostname: "127.0.0.1",
      port: 0,
      publicUrl: "https://relay.test", build: BUILD,
      homeFences: secondStore,
    })
    running.push(secondRelay)
    const generationOne = await dialHome(secondRelay, secrets[1], "generation one", 1)
    expect(generationOne.greeting).toEqual(generationZero.greeting)
    await expectSealedPipe(secondRelay, generationOne.socket)
    const secondRotation = nextControl(generationOne.socket, ["rotated", "refused"], 2_000)
    const secondRetirement = nextClose(generationOne.socket)
    generationOne.socket.send(JSON.stringify({
      t: "rotate",
      generation: 2,
      secret: secrets[2],
    } satisfies RelayControl))
    expect(await secondRotation).toEqual({ t: "rotated", generation: 2 })
    expect((await secondRetirement).code).toBe(4001)

    await stopRelay(secondRelay)
    running.splice(running.indexOf(secondRelay), 1)
    secondStore.close()
    openedFenceStores.splice(openedFenceStores.indexOf(secondStore), 1)

    const thirdStore = openSqliteHomeFenceStore(registryPath)
    openedFenceStores.push(thirdStore)
    const thirdRelay = startRelay({
      hostname: "127.0.0.1",
      port: 0,
      publicUrl: "https://relay.test", build: BUILD,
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
    await expectSealedPipe(thirdRelay, generationTwo.socket)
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

    const actualSecret = "01".repeat(32), birth = await homeIdFromSecret(actualSecret)
    const claims = await Promise.allSettled([
      dialEndpoint(relays[0]!, { t: "auth", hostId: birth, secret: actualSecret }),
      dialEndpoint(relays[1]!, { t: "auth", hostId: birth, secret: "02".repeat(32) }),
    ])
    expect(claims.filter((claim) => claim.status === "fulfilled")).toHaveLength(1)
    const rejected = claims.filter((claim) => claim.status === "rejected")
    expect(rejected).toHaveLength(1)
    expect(String(rejected[0]!.reason)).toMatch(/secret does not own that id|another home holds that id/)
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
      publicUrl: "https://relay.test", build: BUILD,
      homeFences,
    }))
    running.push(...relays)
    const standingSecret = "standing-secret-long-enough"
    const successorSecrets = [
      "first-successor-secret-long-enough",
      "second-successor-secret-long-enough",
    ] as const
    await importLegacyFixtureOwner(relays[0]!, standingSecret)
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
      await stopRelay(relay)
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
      publicUrl: "https://relay.test", build: BUILD,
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
      version: BUILD,
      doors: ["hosts", "pipe"],
    })
    await expectSealedPipe(restartedRelay, successor.socket)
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

describe("relay keepalive on its clock", () => {
  test("a socket that opens and says nothing holds the grace, and authenticating clears it", async () => {
    const relay = startRelay({ hostname: "127.0.0.1", port: 0, publicUrl: "https://relay.test", allowedHomes: [HOME_A] })
    running.push(relay)
    const clock = clockOf(relay)
    expect(clock.pending()).toEqual([RELAY_PING_INTERVAL_MS])

    const silent = new WebSocket(`ws://127.0.0.1:${relay.port}/hosts`)
    const closed = closeOf(silent)
    await new Promise<void>((resolve) => silent.addEventListener("open", () => resolve()))
    expect(clock.pending()).toEqual([RELAY_AUTH_GRACE_MS, RELAY_PING_INTERVAL_MS])

    const home = await dialHome(relay, "a-secret-long-enough")
    expect(clock.pending()).toEqual([RELAY_AUTH_GRACE_MS, RELAY_PING_INTERVAL_MS])

    await clock.advance(RELAY_AUTH_GRACE_MS)
    expect(await closed).toEqual({ code: 4401, reason: "auth first" })
    expect(clock.pending()).toEqual([RELAY_PING_INTERVAL_MS - RELAY_AUTH_GRACE_MS])
    expect(relay.connectedHomes()).toEqual([HOME_A])
    home.socket.close()
  })

  test("the sweep drops a home that fell silent, and a sweep that throws does not end the sweeps", async () => {
    const clock = testClock({ startsAt: Date.now() })
    let ahead = 0
    const reports: string[] = []
    const relay = startRelay({
      hostname: "127.0.0.1",
      port: 0,
      publicUrl: "https://relay.test",
      allowedHomes: [HOME_A],
      now: () => clock.now() + ahead,
      report: (message) => {
        reports.push(message)
        if (reports.length === 1) throw new Error("the log is gone")
      },
    }, clock)
    running.push(relay)
    const home = await dialHome(relay, "a-secret-long-enough")
    const closed = closeOf(home.socket)

    ahead = RELAY_PONG_GRACE_MS + 1
    await expect(clock.advance(RELAY_PING_INTERVAL_MS)).rejects.toThrow("the log is gone")
    expect(reports).toHaveLength(1)
    expect(clock.pending()).toEqual([RELAY_PING_INTERVAL_MS])
    expect(relay.connectedHomes()).toEqual([HOME_A])

    await clock.advance(RELAY_PING_INTERVAL_MS)
    expect(reports).toHaveLength(2)
    expect(await closed).toEqual({ code: 4408, reason: "silent" })
    expect(relay.connectedHomes()).toEqual([])
    await expectSealedPipeAway(relay)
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
    const entered = deferred<void>()
    const release = deferred<void>()
    const decided = deferred<void>()
    const delayedAuthority = {
      authenticateExisting: async (
        candidate: Parameters<typeof registry.authenticateExisting>[0],
      ) => {
        entered.resolve()
        await release.promise
        try {
          return await registry.authenticateExisting(candidate)
        } finally {
          decided.resolve()
        }
      },
      rotate: registry.rotate,
    }
    const reports: string[] = []
    const relay = startRelay({
      hostname: "127.0.0.1",
      port: 0,
      publicUrl: "https://relay.test", build: BUILD,
      homeFences: createMemoryHomeFenceStore(),
      machineFences: delayedAuthority,
      authOperationMs: 10,
      report: (message) => reports.push(message),
    })
    running.push(relay)

    const socket = new WebSocket(`ws://127.0.0.1:${relay.port}/hosts`)
    const controls: RelayControl[] = []
    socket.addEventListener("message", (event) => {
      if (typeof event.data !== "string") return
      const control = JSON.parse(event.data) as RelayControl
      controls.push(control)
    })
    const closed = closeOf(socket)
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

    await entered.promise
    await clockOf(relay).advance(10)
    expect(await closed).toEqual({ code: 4409, reason: "machine authentication timed out" })
    expect(reports).toContain("[tend relay] machine authentication timed out")
    release.resolve()
    await decided.promise
    expect(controls.some((control) => control.t === "hello")).toBe(false)
    await expectSealedPipeAway(
      relay,
      `/i/${INSTALLATION_A}/m/${MACHINE_A}/pipe`,
    )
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
      publicUrl: "https://relay.test", build: BUILD,
      homeFences: createMemoryHomeFenceStore(),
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
      version: BUILD,
      doors: ["hosts", "pipe"],
    }])
    core.stop()
  })
})

describe("relay authentication deadlines", () => {
  const manualClock = () => {
    let time = 1_000
    type Scheduled = { callback: () => void; due: number }
    const scheduled: Scheduled[] = []
    const cleared: Scheduled[] = []
    const timers: Timers = {
      setTimeout: (callback, ms) => {
        const entry = { callback, due: time + ms }
        scheduled.push(entry)
        return entry
      },
      clearTimeout: (handle) => {
        const entry = handle as Scheduled
        const index = scheduled.indexOf(entry)
        if (index !== -1) {
          scheduled.splice(index, 1)
          cleared.push(entry)
        }
      },
    }
    return {
      timers,
      now: () => time,
      skipTo: (at: number) => {
        time = at
      },
      advanceTo: (at: number) => {
        for (;;) {
          const due = scheduled
            .filter((entry) => entry.due <= at)
            .sort((left, right) => left.due - right.due)[0]
          if (due === undefined) break
          scheduled.splice(scheduled.indexOf(due), 1)
          time = due.due
          due.callback()
        }
        time = at
      },
      deliverCleared: () => {
        const entries = cleared.splice(0, cleared.length)
        for (const entry of entries) entry.callback()
      },
    }
  }

  const fakeSocket = () => {
    const sent: RelayControl[] = []
    const closed: Array<{ code?: number; reason?: string }> = []
    const socket: HomeSocket = {
      send: (data) => {
        if (typeof data === "string") sent.push(JSON.parse(data) as RelayControl)
      },
      close: (code, reason) => closed.push({ code, reason }),
    }
    return { socket, sent, closed }
  }

  const gatedHomeFences = () => {
    const store = createMemoryHomeFenceStore()
    const gate = Promise.withResolvers<void>()
    let entered = 0
    const authority: HomeFenceStore = {
      lookup: async homeId => ({ homeId, generation: 0, secretDigest: "0".repeat(64) }),
      authenticateOrRegister: async (candidate) => {
        entered += 1
        await gate.promise
        return store.authenticateOrRegister(candidate)
      },
      rotate: (current, successor) => store.rotate(current, successor),
    }
    return { authority, release: () => gate.resolve(), entered: () => entered }
  }

  const holdableHomeFences = () => {
    const store = createMemoryHomeFenceStore()
    let holds = false
    let entered = 0
    const gate = Promise.withResolvers<void>()
    const authority: HomeFenceStore = {
      lookup: async homeId => ({ homeId, generation: 0, secretDigest: "0".repeat(64) }),
      authenticateOrRegister: async (candidate) => {
        entered += 1
        if (holds) await gate.promise
        return store.authenticateOrRegister(candidate)
      },
      rotate: (current, successor) => store.rotate(current, successor),
    }
    return {
      authority,
      entered: () => entered,
      hold: () => { holds = true },
      release: () => gate.resolve(),
    }
  }

  const holdableMachineFences = async () => {
    const registry = createMemoryMachineFenceRegistry()
    await registry.enroll({
      installationId: INSTALLATION_A,
      machineRouteId: MACHINE_A,
      generation: 0,
      secretDigest: await sha256Hex("machine-a-secret-long-enough"),
    })
    let holds = false
    let entered = 0
    const gate = Promise.withResolvers<void>()
    const authority: MachineFenceAuthority = {
      authenticateExisting: async (candidate) => {
        entered += 1
        if (holds) await gate.promise
        return registry.authenticateExisting(candidate)
      },
      rotate: registry.rotate,
    }
    return {
      authority,
      entered: () => entered,
      hold: () => { holds = true },
      release: () => gate.resolve(),
    }
  }

  const rejectingHomeFences = () => {
    const store = createMemoryHomeFenceStore()
    let holds = false
    let entered = 0
    const gate = Promise.withResolvers<void>()
    const authority: HomeFenceStore = {
      lookup: async homeId => ({ homeId, generation: 0, secretDigest: "0".repeat(64) }),
      authenticateOrRegister: async (candidate) => {
        entered += 1
        if (holds) {
          await gate.promise
          throw new Error("private store detail")
        }
        return store.authenticateOrRegister(candidate)
      },
      rotate: (current, successor) => store.rotate(current, successor),
    }
    return {
      authority,
      entered: () => entered,
      hold: () => { holds = true },
      release: () => gate.resolve(),
    }
  }

  const rejectingMachineFences = async () => {
    const registry = createMemoryMachineFenceRegistry()
    await registry.enroll({
      installationId: INSTALLATION_A,
      machineRouteId: MACHINE_A,
      generation: 0,
      secretDigest: await sha256Hex("machine-a-secret-long-enough"),
    })
    let holds = false
    let entered = 0
    const gate = Promise.withResolvers<void>()
    const authority: MachineFenceAuthority = {
      authenticateExisting: async (candidate) => {
        entered += 1
        if (holds) {
          await gate.promise
          throw new Error("private store detail")
        }
        return registry.authenticateExisting(candidate)
      },
      rotate: registry.rotate,
    }
    return {
      authority,
      entered: () => entered,
      hold: () => { holds = true },
      release: () => gate.resolve(),
    }
  }

  const machineAuthentication = (): Extract<RelayControl, { t: "machine-auth" }> => ({
    t: "machine-auth",
    installationId: INSTALLATION_A,
    machineRouteId: MACHINE_A,
    generation: 0,
    secret: "machine-a-secret-long-enough",
  })

  const until = async (condition: () => boolean) => {
    while (!condition()) await Bun.sleep(1)
    expect(condition()).toBe(true)
  }

  const authentication = (hostId: string): RelayControl => ({
    t: "auth",
    hostId,
    secret: "a-secret-long-enough",
  })

  test("a silent socket expires at the grace, and arbitrary bytes never extend it", async () => {
    const clock = manualClock()
    const core = createRelayCore({
      publicUrl: "https://relay.test", build: BUILD,
      timers: clock.timers, now: clock.now,
    })
    const { socket, closed } = fakeSocket()
    const session = core.homeOpened(socket)
    expect(session.pendingAuthentication).toEqual({
      phase: "silent",
      deadline: clock.now() + RELAY_AUTH_GRACE_MS,
    })

    session.chunk(new Uint8Array([1, 2, 3]))
    await session.control("not json")
    await session.control("{")
    expect(session.pendingAuthentication?.deadline).toBe(clock.now() + RELAY_AUTH_GRACE_MS)
    expect(closed).toEqual([])

    clock.advanceTo(clock.now() + RELAY_AUTH_GRACE_MS)
    expect(closed).toEqual([{ code: 4401, reason: "auth first" }])
    expect(session.pendingAuthentication).toBeUndefined()
    expect(session.authenticated).toBe(false)
    core.stop()
  })

  test("the first valid auth replaces the silent budget once, and repeats never extend it", async () => {
    const clock = manualClock()
    const gates = gatedHomeFences()
    const notices: PendingAuthentication[] = []
    const core = createRelayCore({
      publicUrl: "https://relay.test", build: BUILD,
      homeFences: gates.authority,
      timers: clock.timers, now: clock.now,
      onAuthenticationPending: (_socket, pending) => notices.push(pending),
    })
    const { socket, sent, closed } = fakeSocket()
    const session = core.homeOpened(socket)
    expect(notices).toEqual([{ phase: "silent", deadline: clock.now() + RELAY_AUTH_GRACE_MS }])
    const first = session.control(JSON.stringify(authentication(HOME_A)))
    await until(() => gates.entered() === 1)
    const active = session.pendingAuthentication
    if (active === undefined) throw new Error("expected an admitted authentication")
    expect(active.phase).toBe("authenticating")
    expect(active.deadline).toBe(clock.now() + RELAY_AUTH_OPERATION_MS)
    expect(notices).toEqual([
      { phase: "silent", deadline: clock.now() + RELAY_AUTH_GRACE_MS },
      active,
    ])

    void session.control(JSON.stringify(authentication(HOME_A)))
    session.chunk(new Uint8Array([9]))
    void session.control("not json")
    expect(session.pendingAuthentication).toEqual(active)

    clock.advanceTo(active.deadline - 1)
    expect(closed).toEqual([])
    gates.release()
    await first
    await until(() => session.authenticated)
    expect(session.pendingAuthentication).toBeUndefined()
    expect(sent.some((control) => control.t === "hello")).toBe(true)
    core.stop()
  })

  test("a stale silent deadline cannot end an admitted or authenticated socket", async () => {
    const clock = manualClock()
    const gates = gatedHomeFences()
    const core = createRelayCore({
      publicUrl: "https://relay.test", build: BUILD,
      homeFences: gates.authority,
      timers: clock.timers, now: clock.now,
    })
    const { socket, closed } = fakeSocket()
    const session = core.homeOpened(socket)
    const silentDeadline = clock.now() + RELAY_AUTH_GRACE_MS
    clock.advanceTo(silentDeadline - 1)
    const first = session.control(JSON.stringify(authentication(HOME_A)))
    await until(() => gates.entered() === 1)

    session.expireAuthentication(silentDeadline)
    expect(closed).toEqual([])
    clock.advanceTo(silentDeadline)
    expect(closed).toEqual([])

    gates.release()
    await first
    await until(() => session.authenticated)
    session.expireAuthentication(clock.now() + 60_000)
    expect(closed).toEqual([])
    core.stop()
  })

  test("the active deadline closes with a timed-out reason before a late authority can publish", async () => {
    const clock = manualClock()
    const gates = gatedHomeFences()
    const reports: string[] = []
    const core = createRelayCore({
      publicUrl: "https://relay.test", build: BUILD,
      homeFences: gates.authority,
      authOperationMs: 10,
      timers: clock.timers, now: clock.now,
      report: (message) => reports.push(message),
    })
    const { socket, sent, closed } = fakeSocket()
    const session = core.homeOpened(socket)
    const first = session.control(JSON.stringify(authentication(HOME_A)))
    await until(() => gates.entered() === 1)
    const active = session.pendingAuthentication
    if (active === undefined) throw new Error("expected an admitted authentication")

    clock.advanceTo(active.deadline)
    expect(closed).toEqual([{ code: 4409, reason: "home authentication timed out" }])
    expect(reports).toContain("[tend relay] home authentication timed out")
    expect(sent.some((control) => control.t === "hello")).toBe(false)

    gates.release()
    await first
    await Bun.sleep(0)
    expect(session.authenticated).toBe(false)
    expect(sent.some((control) => control.t === "hello")).toBe(false)
    core.stop()
  })

  test("the concurrent authentication cap refuses excess work until operations settle", async () => {
    const clock = manualClock()
    const gates = gatedHomeFences()
    const reports: string[] = []
    const core = createRelayCore({
      publicUrl: "https://relay.test", build: BUILD,
      homeFences: gates.authority,
      timers: clock.timers, now: clock.now,
      report: (message) => reports.push(message),
    })
    const alphabet = "abcdefghijklmnopqrstuvwxyz234567"
    const ids = Array.from({ length: RELAY_AUTH_OPERATIONS_MAX + 1 }, (_, index) => {
      let value = index + 1
      let id = ""
      for (let position = 0; position < 26; position += 1) {
        id = alphabet[value % alphabet.length] + id
        value = Math.floor(value / alphabet.length)
      }
      return id
    })
    const worlds = ids.map((hostId) => {
      const { socket, sent, closed } = fakeSocket()
      const session = core.homeOpened(socket)
      const control = session.control(JSON.stringify(authentication(hostId)))
      return { hostId, session, sent, closed, control }
    })
    await until(() => gates.entered() === RELAY_AUTH_OPERATIONS_MAX)
    const excess = worlds[RELAY_AUTH_OPERATIONS_MAX]
    expect(excess?.closed).toEqual([
      { code: 4430, reason: "too many pending authentications" },
    ])
    expect(excess?.sent.some((control) => control.t === "refused")).toBe(false)
    expect(reports).toContain("[tend relay] too many pending authentications")

    gates.release()
    await Promise.all(worlds.map((world) => world.control))
    expect(worlds.filter((world) => world.session.authenticated).length).toBe(
      RELAY_AUTH_OPERATIONS_MAX,
    )
    expect(core.connectedHomes().length).toBe(RELAY_AUTH_OPERATIONS_MAX)
    core.stop()
  })

  test("an authority that answers after five silent seconds still authenticates inside the active budget", async () => {
    const clock = manualClock()
    const gates = gatedHomeFences()
    const core = createRelayCore({
      publicUrl: "https://relay.test", build: BUILD,
      homeFences: gates.authority,
      timers: clock.timers, now: clock.now,
    })
    const { socket, sent, closed } = fakeSocket()
    const session = core.homeOpened(socket)
    const silentDeadline = clock.now() + RELAY_AUTH_GRACE_MS
    const first = session.control(JSON.stringify(authentication(HOME_A)))
    await until(() => gates.entered() === 1)

    clock.advanceTo(silentDeadline)
    expect(closed).toEqual([])
    gates.release()
    await first
    await until(() => session.authenticated)
    expect(sent.some((control) => control.t === "hello")).toBe(true)
    core.stop()
  })

  test("a reconstructed active socket never replays authority and times out at its original deadline", async () => {
    const clock = manualClock()
    const gates = gatedHomeFences()
    const core = createRelayCore({
      publicUrl: "https://relay.test", build: BUILD,
      homeFences: gates.authority,
      timers: clock.timers, now: clock.now,
      report: () => {},
    })
    const { socket, sent, closed } = fakeSocket()
    const deadline = clock.now() + 7_000
    const session = core.adoptPending(socket, { phase: "authenticating", deadline })
    expect(session.pendingAuthentication).toEqual({ phase: "authenticating", deadline })

    await session.control(JSON.stringify(authentication(HOME_A)))
    expect(gates.entered()).toBe(0)
    expect(session.pendingAuthentication).toEqual({ phase: "authenticating", deadline })
    expect(session.authenticated).toBe(false)

    clock.advanceTo(deadline)
    expect(closed).toEqual([{ code: 4409, reason: "authentication timed out" }])
    expect(sent.some((control) => control.t === "hello")).toBe(false)
    expect(core.connectedHomes()).toEqual([])
    core.stop()
  })

  test("a reconstructed silent socket may admit one authentication at a fresh deadline", async () => {
    const clock = manualClock()
    const gates = gatedHomeFences()
    const core = createRelayCore({
      publicUrl: "https://relay.test", build: BUILD,
      homeFences: gates.authority,
      timers: clock.timers, now: clock.now,
    })
    const { socket, sent } = fakeSocket()
    const session = core.adoptPending(socket, { phase: "silent", deadline: clock.now() + 3_000 })
    const first = session.control(JSON.stringify(authentication(HOME_A)))
    await until(() => gates.entered() === 1)
    expect(session.pendingAuthentication).toEqual({
      phase: "authenticating",
      deadline: clock.now() + RELAY_AUTH_OPERATION_MS,
    })

    gates.release()
    await first
    await until(() => session.authenticated)
    expect(sent.some((control) => control.t === "hello")).toBe(true)
    core.stop()
  })

  test("an overdue silent attachment cannot authenticate while timer delivery is delayed", async () => {
    let time = 1_000
    const timers: Timers = {
      setTimeout: () => 0,
      clearTimeout: () => {},
    }
    const gates = gatedHomeFences()
    const core = createRelayCore({
      publicUrl: "https://relay.test", build: BUILD,
      homeFences: gates.authority,
      timers, now: () => time,
    })
    const { socket, sent, closed } = fakeSocket()
    const session = core.adoptPending(socket, { phase: "silent", deadline: time - 1 })
    time = 1_001

    await session.control(JSON.stringify(authentication(HOME_A)))
    expect(closed).toEqual([{ code: 4401, reason: "auth first" }])
    expect(gates.entered()).toBe(0)
    expect(sent.some((control) => control.t === "hello")).toBe(false)
    core.stop()
  })

  test("a persistence failure on the first pending deadline ends the socket before authority", async () => {
    const clock = manualClock()
    const gates = gatedHomeFences()
    const reports: string[] = []
    const core = createRelayCore({
      publicUrl: "https://relay.test", build: BUILD,
      homeFences: gates.authority,
      timers: clock.timers, now: clock.now,
      report: (message) => reports.push(message),
      onAuthenticationPending: () => {
        throw new Error("silent attachment refused")
      },
    })
    const { socket, sent, closed } = fakeSocket()
    const session = core.homeOpened(socket)
    expect(session.authenticated).toBe(false)
    expect(session.pendingAuthentication).toBeUndefined()
    expect(closed).toEqual([
      { code: 1011, reason: "pending authentication attachment unavailable" },
    ])
    expect(reports.some((message) => message.includes("silent attachment refused"))).toBe(true)

    await session.control(JSON.stringify(authentication(HOME_A)))
    expect(gates.entered()).toBe(0)
    expect(sent.some((control) => control.t === "hello")).toBe(false)
    expect(core.connectedHomes()).toEqual([])
    core.stop()
  })

  test("a persistence failure admitting the active operation ends the socket without publishing", async () => {
    const clock = manualClock()
    const gates = gatedHomeFences()
    const reports: string[] = []
    let persisted = 0
    const core = createRelayCore({
      publicUrl: "https://relay.test", build: BUILD,
      homeFences: gates.authority,
      timers: clock.timers, now: clock.now,
      report: (message) => reports.push(message),
      onAuthenticationPending: () => {
        persisted += 1
        if (persisted > 1) throw new Error("active attachment refused")
      },
    })
    const { socket, sent, closed } = fakeSocket()
    const session = core.homeOpened(socket)

    await session.control(JSON.stringify(authentication(HOME_A)))
    expect(gates.entered()).toBe(0)
    expect(session.authenticated).toBe(false)
    expect(session.pendingAuthentication).toBeUndefined()
    expect(closed).toEqual([
      { code: 1011, reason: "pending authentication attachment unavailable" },
    ])
    expect(sent.some((control) => control.t === "hello")).toBe(false)
    expect(core.connectedHomes()).toEqual([])
    expect(reports.some((message) => message.includes("active attachment refused"))).toBe(true)
    core.stop()
  })

  test("a deferred home authority that answers past the deadline cannot replace the standing endpoint", async () => {
    const clock = manualClock()
    const gates = holdableHomeFences()
    const reports: string[] = []
    const core = createRelayCore({
      publicUrl: "https://relay.test", build: BUILD,
      homeFences: gates.authority,
      timers: clock.timers, now: clock.now,
      report: (message) => reports.push(message),
    })

    const standing = fakeSocket()
    const standingSession = core.homeOpened(standing.socket)
    await standingSession.control(JSON.stringify(authentication(HOME_A)))
    await until(() => standingSession.authenticated)

    gates.hold()
    const dialing = fakeSocket()
    const dialingSession = core.homeOpened(dialing.socket)
    const control = dialingSession.control(JSON.stringify(authentication(HOME_A)))
    await until(() => gates.entered() === 2)
    expect(dialingSession.pendingAuthentication?.phase).toBe("authenticating")
    const active = dialingSession.pendingAuthentication
    if (active === undefined) throw new Error("expected an admitted authentication")

    clock.skipTo(active.deadline + 1)
    gates.release()
    await control

    expect(dialing.closed).toEqual([
      { code: 4409, reason: "home authentication timed out" },
    ])
    expect(reports).toContain("[tend relay] home authentication timed out")
    expect(dialing.sent.some((control) => control.t === "hello")).toBe(false)
    expect(dialingSession.authenticated).toBe(false)
    expect(standing.closed).toEqual([])
    expect(standing.sent.some((control) => control.t === "hello")).toBe(true)
    expect(standingSession.authenticated).toBe(true)
    core.stop()
  })

  test("a deferred home authority answering exactly at the deadline still times out", async () => {
    const clock = manualClock()
    const gates = holdableHomeFences()
    const core = createRelayCore({
      publicUrl: "https://relay.test", build: BUILD,
      homeFences: gates.authority,
      timers: clock.timers, now: clock.now,
      report: () => {},
    })
    const { socket, sent, closed } = fakeSocket()
    const session = core.homeOpened(socket)
    gates.hold()
    const control = session.control(JSON.stringify(authentication(HOME_A)))
    await until(() => gates.entered() === 1)
    const active = session.pendingAuthentication
    if (active === undefined) throw new Error("expected an admitted authentication")

    clock.skipTo(active.deadline)
    gates.release()
    await control

    expect(closed).toEqual([{ code: 4409, reason: "home authentication timed out" }])
    expect(sent.some((control) => control.t === "hello")).toBe(false)
    expect(session.authenticated).toBe(false)
    core.stop()
  })

  test("a deferred home authority answering before the deadline authenticates", async () => {
    const clock = manualClock()
    const gates = holdableHomeFences()
    const core = createRelayCore({
      publicUrl: "https://relay.test", build: BUILD,
      homeFences: gates.authority,
      timers: clock.timers, now: clock.now,
    })
    const { socket, sent, closed } = fakeSocket()
    const session = core.homeOpened(socket)
    gates.hold()
    const control = session.control(JSON.stringify(authentication(HOME_A)))
    await until(() => gates.entered() === 1)
    const active = session.pendingAuthentication
    if (active === undefined) throw new Error("expected an admitted authentication")

    clock.skipTo(active.deadline - 1)
    gates.release()
    await control

    expect(closed).toEqual([])
    expect(sent.some((control) => control.t === "hello")).toBe(true)
    await until(() => session.authenticated)
    core.stop()
  })

  test("a deferred machine authority that answers past the deadline cannot replace the standing endpoint", async () => {
    const clock = manualClock()
    const gates = await holdableMachineFences()
    const reports: string[] = []
    const core = createRelayCore({
      publicUrl: "https://relay.test", build: BUILD,
      homeFences: createMemoryHomeFenceStore(),
      machineFences: gates.authority,
      timers: clock.timers, now: clock.now,
      report: (message) => reports.push(message),
    })

    const standing = fakeSocket()
    const standingSession = core.homeOpened(standing.socket)
    await standingSession.control(JSON.stringify(machineAuthentication()))
    await until(() => standingSession.authenticated)

    gates.hold()
    const dialing = fakeSocket()
    const dialingSession = core.homeOpened(dialing.socket)
    const control = dialingSession.control(JSON.stringify(machineAuthentication()))
    await until(() => gates.entered() === 2)
    expect(dialingSession.pendingAuthentication?.phase).toBe("authenticating")
    const active = dialingSession.pendingAuthentication
    if (active === undefined) throw new Error("expected an admitted authentication")

    clock.skipTo(active.deadline + 1)
    gates.release()
    await control

    expect(dialing.closed).toEqual([
      { code: 4409, reason: "machine authentication timed out" },
    ])
    expect(reports).toContain("[tend relay] machine authentication timed out")
    expect(dialing.sent.some((control) => control.t === "hello")).toBe(false)
    expect(dialingSession.authenticated).toBe(false)
    expect(standing.closed).toEqual([])
    expect(standingSession.authenticated).toBe(true)
    core.stop()
  })

  test("a deferred machine authority answering exactly at the deadline still times out", async () => {
    const clock = manualClock()
    const gates = await holdableMachineFences()
    const core = createRelayCore({
      publicUrl: "https://relay.test", build: BUILD,
      homeFences: createMemoryHomeFenceStore(),
      machineFences: gates.authority,
      timers: clock.timers, now: clock.now,
      report: () => {},
    })
    const { socket, sent, closed } = fakeSocket()
    const session = core.homeOpened(socket)
    gates.hold()
    const control = session.control(JSON.stringify(machineAuthentication()))
    await until(() => gates.entered() === 1)
    const active = session.pendingAuthentication
    if (active === undefined) throw new Error("expected an admitted authentication")

    clock.skipTo(active.deadline)
    gates.release()
    await control

    expect(closed).toEqual([{ code: 4409, reason: "machine authentication timed out" }])
    expect(sent.some((control) => control.t === "hello")).toBe(false)
    expect(session.authenticated).toBe(false)
    core.stop()
  })

  test("a deferred machine authority answering before the deadline authenticates", async () => {
    const clock = manualClock()
    const gates = await holdableMachineFences()
    const core = createRelayCore({
      publicUrl: "https://relay.test", build: BUILD,
      homeFences: createMemoryHomeFenceStore(),
      machineFences: gates.authority,
      timers: clock.timers, now: clock.now,
    })
    const { socket, sent, closed } = fakeSocket()
    const session = core.homeOpened(socket)
    gates.hold()
    const control = session.control(JSON.stringify(machineAuthentication()))
    await until(() => gates.entered() === 1)
    const active = session.pendingAuthentication
    if (active === undefined) throw new Error("expected an admitted authentication")

    clock.skipTo(active.deadline - 1)
    gates.release()
    await control

    expect(closed).toEqual([])
    expect(sent.some((control) => control.t === "hello")).toBe(true)
    await until(() => session.authenticated)
    core.stop()
  })

  test("a withheld timer delivered after an expired authentication closes no successor", async () => {
    const clock = manualClock()
    const gates = holdableHomeFences()
    const core = createRelayCore({
      publicUrl: "https://relay.test", build: BUILD,
      homeFences: gates.authority,
      timers: clock.timers, now: clock.now,
      report: () => {},
    })

    gates.hold()
    const first = fakeSocket()
    const firstSession = core.homeOpened(first.socket)
    const control = firstSession.control(JSON.stringify(authentication(HOME_A)))
    await until(() => gates.entered() === 1)
    const active = firstSession.pendingAuthentication
    if (active === undefined) throw new Error("expected an admitted authentication")

    clock.skipTo(active.deadline + 1)
    gates.release()
    await control
    expect(first.closed).toEqual([{ code: 4409, reason: "home authentication timed out" }])

    clock.deliverCleared()
    expect(first.closed).toEqual([{ code: 4409, reason: "home authentication timed out" }])

    const successor = fakeSocket()
    const successorSession = core.homeOpened(successor.socket)
    await successorSession.control(JSON.stringify(authentication(HOME_A)))
    await until(() => successorSession.authenticated)
    expect(successor.sent.some((control) => control.t === "hello")).toBe(true)

    clock.deliverCleared()
    expect(successor.closed).toEqual([])
    expect(successorSession.authenticated).toBe(true)
    core.stop()
  })

  test("an expired authentication releases its cap slot only when the authority settles", async () => {
    const clock = manualClock()
    const gates = gatedHomeFences()
    const core = createRelayCore({
      publicUrl: "https://relay.test", build: BUILD,
      homeFences: gates.authority,
      timers: clock.timers, now: clock.now,
      report: () => {},
    })
    const alphabet = "abcdefghijklmnopqrstuvwxyz234567"
    const ids = Array.from({ length: RELAY_AUTH_OPERATIONS_MAX }, (_, index) => {
      let value = index + 1
      let id = ""
      for (let position = 0; position < 26; position += 1) {
        id = alphabet[value % alphabet.length] + id
        value = Math.floor(value / alphabet.length)
      }
      return id
    })
    const worlds = ids.map((hostId) => {
      const { socket, sent, closed } = fakeSocket()
      const session = core.homeOpened(socket)
      const control = session.control(JSON.stringify(authentication(hostId)))
      return { session, sent, closed, control }
    })
    await until(() => gates.entered() === RELAY_AUTH_OPERATIONS_MAX)
    const deadline = worlds[0]?.session.pendingAuthentication?.deadline
    if (deadline === undefined) throw new Error("expected an admitted authentication")
    clock.skipTo(deadline + 1)

    const excess = fakeSocket()
    const excessSession = core.homeOpened(excess.socket)
    await excessSession.control(JSON.stringify(authentication(HOME_B)))
    expect(excess.closed).toEqual([
      { code: 4430, reason: "too many pending authentications" },
    ])

    gates.release()
    await Promise.all(worlds.map((world) => world.control))
    expect(worlds.every((world) => world.closed.length === 1 && world.closed[0]?.code === 4409)).toBe(true)

    const late = fakeSocket()
    const lateSession = core.homeOpened(late.socket)
    await lateSession.control(JSON.stringify(authentication(HOME_B)))
    await until(() => lateSession.authenticated)
    expect(late.sent.some((control) => control.t === "hello")).toBe(true)
    core.stop()
  })

  test("a late home authority refusal expires where a before-deadline refusal keeps its reason", async () => {
    const refusalHomeFences = () => {
      const gate = Promise.withResolvers<void>()
      let entered = 0
      const authority: HomeFenceStore = {
      lookup: async homeId => ({ homeId, generation: 0, secretDigest: "0".repeat(64) }),
        authenticateOrRegister: async () => {
          entered += 1
          await gate.promise
          return { kind: "refused" }
        },
        rotate: async () => ({ kind: "refused" }),
      }
      return { authority, entered: () => entered, release: () => gate.resolve() }
    }

    const lateClock = manualClock()
    const lateGates = refusalHomeFences()
    const lateCore = createRelayCore({
      publicUrl: "https://relay.test", build: BUILD,
      homeFences: lateGates.authority,
      timers: lateClock.timers, now: lateClock.now,
      report: () => {},
    })
    const late = fakeSocket()
    const lateSession = lateCore.homeOpened(late.socket)
    const lateControl = lateSession.control(JSON.stringify(authentication(HOME_A)))
    await until(() => lateGates.entered() === 1)
    const lateActive = lateSession.pendingAuthentication
    if (lateActive === undefined) throw new Error("expected an admitted authentication")
    lateClock.skipTo(lateActive.deadline + 1)
    lateGates.release()
    await lateControl
    expect(late.closed).toEqual([{ code: 4409, reason: "home authentication timed out" }])
    expect(late.sent.some((control) => control.t === "refused")).toBe(false)
    lateCore.stop()

    const earlyClock = manualClock()
    const earlyGates = refusalHomeFences()
    const earlyCore = createRelayCore({
      publicUrl: "https://relay.test", build: BUILD,
      homeFences: earlyGates.authority,
      timers: earlyClock.timers, now: earlyClock.now,
      report: () => {},
    })
    const early = fakeSocket()
    const earlySession = earlyCore.homeOpened(early.socket)
    const earlyControl = earlySession.control(JSON.stringify(authentication(HOME_A)))
    await until(() => earlyGates.entered() === 1)
    const earlyActive = earlySession.pendingAuthentication
    if (earlyActive === undefined) throw new Error("expected an admitted authentication")
    earlyClock.skipTo(earlyActive.deadline - 1)
    earlyGates.release()
    await earlyControl
    expect(early.sent).toContainEqual({ t: "refused", reason: "another home holds that id" })
    expect(early.closed).toEqual([{ code: 4403, reason: "another home holds that id" }])
    earlyCore.stop()
  })

  test("a late machine authority refusal expires instead of reporting its refusal", async () => {
    const clock = manualClock()
    const gate = Promise.withResolvers<void>()
    let entered = 0
    const authority: MachineFenceAuthority = {
      authenticateExisting: async () => {
        entered += 1
        await gate.promise
        return { kind: "refused" }
      },
      rotate: async () => ({ kind: "refused" }),
    }
    const core = createRelayCore({
      publicUrl: "https://relay.test", build: BUILD,
      homeFences: createMemoryHomeFenceStore(),
      machineFences: authority,
      timers: clock.timers, now: clock.now,
      report: () => {},
    })
    const { socket, sent, closed } = fakeSocket()
    const session = core.homeOpened(socket)
    const control = session.control(JSON.stringify(machineAuthentication()))
    await until(() => entered === 1)
    const active = session.pendingAuthentication
    if (active === undefined) throw new Error("expected an admitted authentication")
    clock.skipTo(active.deadline + 1)
    gate.resolve()
    await control
    expect(closed).toEqual([{ code: 4409, reason: "machine authentication timed out" }])
    expect(sent.some((control) => control.t === "refused")).toBe(false)
    core.stop()
  })

  test("a late home authority rejection expires at the deadline instead of reporting the authority unavailable", async () => {
    const clock = manualClock()
    const gates = rejectingHomeFences()
    const reports: string[] = []
    const core = createRelayCore({
      publicUrl: "https://relay.test", build: BUILD,
      homeFences: gates.authority,
      timers: clock.timers, now: clock.now,
      report: (message) => reports.push(message),
    })

    const standing = fakeSocket()
    const standingSession = core.homeOpened(standing.socket)
    await standingSession.control(JSON.stringify(authentication(HOME_A)))
    await until(() => standingSession.authenticated)

    gates.hold()
    const dialing = fakeSocket()
    const dialingSession = core.homeOpened(dialing.socket)
    const control = dialingSession.control(JSON.stringify(authentication(HOME_A)))
    await until(() => gates.entered() === 2)
    expect(dialingSession.pendingAuthentication?.phase).toBe("authenticating")
    const active = dialingSession.pendingAuthentication
    if (active === undefined) throw new Error("expected an admitted authentication")

    clock.skipTo(active.deadline + 1)
    gates.release()
    await control

    expect(dialing.closed).toEqual([{ code: 4409, reason: "home authentication timed out" }])
    expect(reports).toContain("[tend relay] home authentication timed out")
    expect(reports).not.toContain("[tend relay] home authentication authority unavailable")
    expect(dialing.sent.some((control) => control.t === "hello")).toBe(false)
    expect(dialingSession.authenticated).toBe(false)
    expect(standing.closed).toEqual([])
    expect(standingSession.authenticated).toBe(true)
    core.stop()
  })

  test("a before-deadline home authority rejection keeps the authority unavailable refusal", async () => {
    const clock = manualClock()
    const gates = rejectingHomeFences()
    const core = createRelayCore({
      publicUrl: "https://relay.test", build: BUILD,
      homeFences: gates.authority,
      timers: clock.timers, now: clock.now,
      report: () => {},
    })
    const { socket, sent, closed } = fakeSocket()
    const session = core.homeOpened(socket)
    gates.hold()
    const control = session.control(JSON.stringify(authentication(HOME_A)))
    await until(() => gates.entered() === 1)
    gates.release()
    await control

    expect(sent).toEqual([{ t: "refused", reason: "home authentication unavailable" }])
    expect(closed).toEqual([{ code: 1011, reason: "home authentication unavailable" }])
    expect(session.authenticated).toBe(false)
    core.stop()
  })

  test("a late machine authority rejection expires at the deadline instead of reporting the authority unavailable", async () => {
    const clock = manualClock()
    const gates = await rejectingMachineFences()
    const reports: string[] = []
    const core = createRelayCore({
      publicUrl: "https://relay.test", build: BUILD,
      homeFences: createMemoryHomeFenceStore(),
      machineFences: gates.authority,
      timers: clock.timers, now: clock.now,
      report: (message) => reports.push(message),
    })

    const standing = fakeSocket()
    const standingSession = core.homeOpened(standing.socket)
    await standingSession.control(JSON.stringify(machineAuthentication()))
    await until(() => standingSession.authenticated)

    gates.hold()
    const dialing = fakeSocket()
    const dialingSession = core.homeOpened(dialing.socket)
    const control = dialingSession.control(JSON.stringify(machineAuthentication()))
    await until(() => gates.entered() === 2)
    expect(dialingSession.pendingAuthentication?.phase).toBe("authenticating")
    const active = dialingSession.pendingAuthentication
    if (active === undefined) throw new Error("expected an admitted authentication")

    clock.skipTo(active.deadline + 1)
    gates.release()
    await control

    expect(dialing.closed).toEqual([{ code: 4409, reason: "machine authentication timed out" }])
    expect(reports).toContain("[tend relay] machine authentication timed out")
    expect(reports).not.toContain("[tend relay] machine authentication authority unavailable")
    expect(dialing.sent.some((control) => control.t === "hello")).toBe(false)
    expect(dialingSession.authenticated).toBe(false)
    expect(standing.closed).toEqual([])
    expect(standingSession.authenticated).toBe(true)
    core.stop()
  })

  test("a before-deadline machine authority rejection keeps the authority unavailable refusal", async () => {
    const clock = manualClock()
    const gates = await rejectingMachineFences()
    const core = createRelayCore({
      publicUrl: "https://relay.test", build: BUILD,
      homeFences: createMemoryHomeFenceStore(),
      machineFences: gates.authority,
      timers: clock.timers, now: clock.now,
      report: () => {},
    })
    const { socket, sent, closed } = fakeSocket()
    const session = core.homeOpened(socket)
    gates.hold()
    const control = session.control(JSON.stringify(machineAuthentication()))
    await until(() => gates.entered() === 1)
    gates.release()
    await control

    expect(sent).toEqual([{ t: "refused", reason: "machine authentication unavailable" }])
    expect(closed).toEqual([{ code: 1011, reason: "machine authentication unavailable" }])
    expect(session.authenticated).toBe(false)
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
      publicUrl: "https://relay.test", build: BUILD,
      homeFences: createMemoryHomeFenceStore(),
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

    await stopRelay(firstRelay)
    running.splice(running.indexOf(firstRelay), 1)
    firstStore.close()
    openedFenceStores.splice(openedFenceStores.indexOf(firstStore), 1)

    const reopenedStore = openSqliteMachineFenceRegistry(registryPath)
    openedFenceStores.push(reopenedStore)
    const secondRelay = startRelay({
      hostname: "127.0.0.1",
      port: 0,
      publicUrl: "https://relay.test", build: BUILD,
      homeFences: createMemoryHomeFenceStore(),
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
      version: BUILD,
      doors: ["hosts", "pipe"],
    })
    await expectSealedPipe(
      secondRelay,
      successor.socket,
      `/i/${INSTALLATION_A}/m/${MACHINE_A}/pipe`,
    )
  })
})

const BUN_SUITE_AUTH_GRACE_MS = 100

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
    homeFences: createMemoryHomeFenceStore([{ homeId: HOME_A, generation: 0, secretDigest: await sha256Hex("a-secret-long-enough") }]),
    machineFences,
    machineEnrollment: machineFences,
    authGraceMs: BUN_SUITE_AUTH_GRACE_MS,
    build: "0.0.1-test+bun-suite",
  })
  running.push(relay)
  const clock = clockOf(relay)
  return {
    url: relay.url,
    wsUrl: `ws://127.0.0.1:${relay.port}`,
    publicUrl: "https://relay.test",
    homes: async () => relay.connectedHomes(),
    now: clock.now,
    clock,
  }
}, {
  departedHomeFence: true,
  machineRoutes: true,
  build: "0.0.1-test+bun-suite",
  doors: ["hosts", "pipe", "machine"],
  authGraceMs: BUN_SUITE_AUTH_GRACE_MS,
})
