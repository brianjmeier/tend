import { describe, expect, test } from "bun:test"

import { decodeChunk, encodeChunk } from "../../packages/protocol/src/frames"
import { SEALED_FRAME_PAYLOAD_BOUND } from "../../packages/protocol/src/request-limits"
import { realClock } from "../../packages/protocol/src/timers"
import { testClock, type TestClock } from "../../packages/protocol/src/test-clock"
import { TEND_BUILD_ID } from "../../packages/protocol/src/wire-vocabulary"
import {
  claimMessage,
  encodeRouteControl,
  mintRelayKey,
  routeIdOf,
  signClaim,
  ROUTE_CLAIM_GRACE_MS,
  ROUTE_CLAIM_TIMEOUT_CODE,
  ROUTE_ENDPOINT_AWAY_CODE,
  ROUTE_MALFORMED_CODE,
  ROUTE_PIPE_BACKLOG_CODE,
  ROUTE_PIPES_FULL_CODE,
  ROUTE_PIPE_BACKLOG_BOUND,
  ROUTE_UNADMITTED_PIPES,
  ROUTE_UNADMITTED_BYTES_BOUND,
  ROUTE_PIPES_PER_ROUTE,
  encodePipeAck,
  ROUTE_PING_INTERVAL_MS,
  ROUTE_PONG_GRACE_MS,
  ROUTE_REFUSED_CODE,
  ROUTE_REPLACED_CODE,
  type RelayKey,
  type RouteClaim,
  type RouteControl,
} from "../../packages/protocol/src/route-relay-wire"
import {
  createRouteRelayCore,
  relayBuildOf,
  stampRelayBuild,
  type EndpointSession,
  type RouteRelayCoreOptions,
  type RouteSocket,
  type RouteSocketFacts,
} from "./route-relay-core"
import { endpointAddressOf, startRelay } from "./relay"

const subtle = crypto.subtle

type Core = ReturnType<typeof createRouteRelayCore>

type FakeSocket = RouteSocket & {
  readonly sent: Array<string | Uint8Array>
  readonly closes: Array<{ code: number; reason: string }>
  pinged(): number
}

const fakeSocket = (): FakeSocket => {
  const sent: Array<string | Uint8Array> = []
  const closes: Array<{ code: number; reason: string }> = []
  let pings = 0
  const socket: FakeSocket = {
    sent,
    closes,
    pinged: () => pings,
    send: (data) => {
      sent.push(data)
    },
    close: (code, reason) => {
      closes.push({ code, reason })
    },
    ping: () => {
      pings += 1
    },
  }
  return socket
}

const counterRandom = (): ((count: number) => Uint8Array) => {
  let counter = 0
  return (count) => {
    counter += 1
    return Uint8Array.from({ length: count }, (_, index) => (counter * 97 + index * 13) & 0xff)
  }
}

const coreWith = (clock: TestClock, remember: RouteRelayCoreOptions["remember"]): Core =>
  createRouteRelayCore({
    clock,
    random: counterRandom(),
    subtle,
    build: "0.0.1-test+route-relay",
    remember,
    report: () => {},
  })

const coreFor = (clock: TestClock): Core => coreWith(clock, () => {})

const recordingCore = (clock: TestClock, facts: RouteSocketFacts[]): Core =>
  coreWith(clock, (_socket, recorded) => {
    facts.push(recorded)
  })

type RememberedFact = { readonly socket: RouteSocket; readonly facts: RouteSocketFacts }

const factsCore = (clock: TestClock, remembered: RememberedFact[]): Core =>
  coreWith(clock, (socket, facts) => {
    remembered.push({ socket, facts })
  })

const lastFactFor = (remembered: readonly RememberedFact[], socket: RouteSocket): RouteSocketFacts | undefined => {
  for (let index = remembered.length - 1; index >= 0; index -= 1) {
    const entry = remembered[index]
    if (entry !== undefined && entry.socket === socket) return entry.facts
  }
  return undefined
}

const endpointFactOf = (facts: readonly RouteSocketFacts[]) => {
  for (let index = facts.length - 1; index >= 0; index -= 1) {
    const fact = facts[index]
    if (fact !== undefined && fact.role === "endpoint" && fact.phase === "claimed") return fact
  }
  throw new Error("no claimed endpoint fact was recorded")
}

const routeOfKey = (key: RelayKey): Promise<string> => routeIdOf(subtle, key.publicJwk)

const controls = (socket: FakeSocket): RouteControl[] =>
  socket.sent
    .filter((frame): frame is string => typeof frame === "string")
    .map((frame) => JSON.parse(frame) as RouteControl)

const challengeNonce = (socket: FakeSocket): string => {
  const first = socket.sent[0]
  if (typeof first !== "string") throw new Error("the endpoint did not receive a challenge")
  const control = JSON.parse(first) as RouteControl
  if (control.t !== "challenge") throw new Error("the endpoint's first frame was not a challenge")
  return control.nonce
}

const RELAY_HOST = "relay.test"
const RELAY_ORIGIN = "https://relay.test"

const claimTextFor = async (key: RelayKey, host: string, route: string, nonce: string): Promise<string> =>
  encodeRouteControl(await signClaim(subtle, key, host, nonce, route))

const claimText = async (key: RelayKey, route: string, nonce: string): Promise<string> =>
  claimTextFor(key, RELAY_HOST, route, nonce)

const lastPipeOpenId = (socket: FakeSocket): number => {
  for (let index = socket.sent.length - 1; index >= 0; index -= 1) {
    const frame = socket.sent[index]
    if (typeof frame === "string") {
      const control = JSON.parse(frame) as RouteControl
      if (control.t === "pipe-open") return control.id
    }
  }
  throw new Error("no pipe-open arrived at the endpoint")
}

const beginEndpointAt = (core: Core, route: string, host: string): { socket: FakeSocket; session: EndpointSession } => {
  const socket = fakeSocket()
  const session = core.endpointOpened(socket, route, { origin: RELAY_ORIGIN, host })
  return { socket, session }
}

const beginEndpoint = (core: Core, route: string): { socket: FakeSocket; session: EndpointSession } =>
  beginEndpointAt(core, route, RELAY_HOST)

const openEndpoint = async (core: Core, route: string, key: RelayKey) => {
  const endpoint = beginEndpoint(core, route)
  await endpoint.session.text(await claimText(key, route, challengeNonce(endpoint.socket)))
  return endpoint
}

test("two independently created installations on one relay reach only their own routes", async () => {
  const clock = testClock({ startsAt: 0 })
  const core = coreFor(clock)
  const aHome = await mintRelayKey(subtle)
  const aMachine = await mintRelayKey(subtle)
  const bHome = await mintRelayKey(subtle)
  const bMachine = await mintRelayKey(subtle)
  const aHomeRoute = await routeOfKey(aHome)
  const aMachineRoute = await routeOfKey(aMachine)
  const bHomeRoute = await routeOfKey(bHome)
  const bMachineRoute = await routeOfKey(bMachine)
  const aHomeEnd = await openEndpoint(core, aHomeRoute, aHome)
  const aMachineEnd = await openEndpoint(core, aMachineRoute, aMachine)
  const bHomeEnd = await openEndpoint(core, bHomeRoute, bHome)
  const bMachineEnd = await openEndpoint(core, bMachineRoute, bMachine)

  expect([...core.liveRoutes()].sort()).toEqual([aHomeRoute, aMachineRoute, bHomeRoute, bMachineRoute].sort())

  const payload = new Uint8Array([0x9f, 0x11, 0x22])
  const pipe = core.pipeOpened(fakeSocket(), aMachineRoute)
  if ("refused" in pipe) throw new Error("the machine pipe was refused")
  const id = lastPipeOpenId(aMachineEnd.socket)
  pipe.bytes(payload)
  const carried = aMachineEnd.socket.sent.at(-1)
  expect(carried).toBeInstanceOf(Uint8Array)
  expect(decodeChunk(carried as Uint8Array)).toEqual({ id, data: payload })
  expect(aHomeEnd.socket.sent.some((frame) => frame instanceof Uint8Array)).toBe(false)
  expect(bHomeEnd.socket.sent.some((frame) => frame instanceof Uint8Array)).toBe(false)
  expect(bMachineEnd.socket.sent.some((frame) => frame instanceof Uint8Array)).toBe(false)
})

test("a claim by a key that does not own the route is refused", async () => {
  const clock = testClock({ startsAt: 0 })
  const core = coreFor(clock)
  const aMachine = await mintRelayKey(subtle)
  const bMachine = await mintRelayKey(subtle)
  const aMachineRoute = await routeOfKey(aMachine)
  const live = await openEndpoint(core, aMachineRoute, aMachine)

  const attacker = beginEndpoint(core, aMachineRoute)
  await attacker.session.text(await claimText(bMachine, aMachineRoute, challengeNonce(attacker.socket)))

  expect(attacker.socket.closes.map((close) => close.code)).toEqual([ROUTE_REFUSED_CODE])
  expect(controls(attacker.socket).some((control) => control.t === "refused")).toBe(true)
  expect(live.socket.closes).toEqual([])
  expect(core.liveRoutes()).toEqual([aMachineRoute])
})

test("a cross-tenant claim is refused", async () => {
  const clock = testClock({ startsAt: 0 })
  const core = coreFor(clock)
  const aMachine = await mintRelayKey(subtle)
  const bMachine = await mintRelayKey(subtle)
  const aMachineRoute = await routeOfKey(aMachine)
  const attacker = beginEndpoint(core, aMachineRoute)
  const nonce = challengeNonce(attacker.socket)

  const signing = await subtle.importKey("jwk", bMachine.privateJwk, { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"])
  const message = new TextEncoder().encode(claimMessage(RELAY_HOST, nonce, aMachineRoute))
  const signature = new Uint8Array(await subtle.sign({ name: "ECDSA", hash: "SHA-256" }, signing, message))
  const claim: RouteClaim = {
    t: "claim",
    publicKey: { kty: "EC", crv: "P-256", x: aMachine.publicJwk.x!, y: aMachine.publicJwk.y! },
    signature: Buffer.from(signature).toString("base64url"),
  }
  await attacker.session.text(encodeRouteControl(claim))

  expect(attacker.socket.closes.map((close) => close.code)).toEqual([ROUTE_REFUSED_CODE])
  expect(core.liveRoutes()).toEqual([])
})

test("a claim relayed from another relay is refused", async () => {
  const clock = testClock({ startsAt: 0 })
  const core = coreFor(clock)
  const machine = await mintRelayKey(subtle)
  const route = await routeOfKey(machine)

  const relayed = beginEndpointAt(core, route, "relay-a.example")
  await relayed.session.text(await claimTextFor(machine, "relay-b.example", route, challengeNonce(relayed.socket)))
  expect(relayed.socket.closes.map((close) => close.code)).toEqual([ROUTE_REFUSED_CODE])
  expect(controls(relayed.socket).some((control) => control.t === "refused")).toBe(true)

  const own = beginEndpointAt(core, route, "relay-a.example")
  await own.session.text(await claimTextFor(machine, "relay-a.example", route, challengeNonce(own.socket)))
  expect(controls(own.socket).some((control) => control.t === "hello")).toBe(true)
  expect(core.liveRoutes()).toEqual([route])
})

test("a replayed claim is refused", async () => {
  const clock = testClock({ startsAt: 0 })
  const core = coreFor(clock)
  const machine = await mintRelayKey(subtle)
  const route = await routeOfKey(machine)
  const first = beginEndpoint(core, route)
  const captured = await claimText(machine, route, challengeNonce(first.socket))
  await first.session.text(captured)
  expect(first.socket.closes).toEqual([])

  const second = beginEndpoint(core, route)
  await second.session.text(captured)

  expect(second.socket.closes.map((close) => close.code)).toEqual([ROUTE_REFUSED_CODE])
  expect(core.liveRoutes()).toEqual([route])
  expect(first.socket.closes).toEqual([])
})

test("the endpoint door's transitions are exact", async () => {
  const clock = testClock({ startsAt: 0 })
  const core = coreFor(clock)
  const machine = await mintRelayKey(subtle)
  const route = await routeOfKey(machine)

  const greeting = beginEndpoint(core, route)
  expect(greeting.socket.sent).toHaveLength(1)
  expect(controls(greeting.socket)[0]).toEqual({ t: "challenge", nonce: expect.any(String) })
  greeting.session.closed()

  const beforeHello = beginEndpoint(core, route)
  await beforeHello.session.text(encodeRouteControl({ t: "pipe-close", id: 1, code: 1000, reason: "too soon" }))
  expect(beforeHello.socket.closes.map((close) => close.code)).toEqual([ROUTE_MALFORMED_CODE])

  const twice = beginEndpoint(core, route)
  const twiceNonce = challengeNonce(twice.socket)
  await twice.session.text(await claimText(machine, route, twiceNonce))
  expect(controls(twice.socket).some((control) => control.t === "hello")).toBe(true)
  await twice.session.text(await claimText(machine, route, twiceNonce))
  expect(twice.socket.closes.map((close) => close.code)).toEqual([ROUTE_MALFORMED_CODE])

  const timedOut = beginEndpoint(core, route)
  await clock.advance(ROUTE_CLAIM_GRACE_MS)
  expect(timedOut.socket.closes.map((close) => close.code)).toEqual([ROUTE_CLAIM_TIMEOUT_CODE])
  expect(controls(timedOut.socket).some((control) => control.t === "refused")).toBe(false)

  const older = await openEndpoint(core, route, machine)
  const phone = fakeSocket()
  const pipe = core.pipeOpened(phone, route)
  if ("refused" in pipe) throw new Error("the first pipe was refused")
  const newer = await openEndpoint(core, route, machine)
  expect(older.socket.closes.map((close) => close.code)).toEqual([ROUTE_REPLACED_CODE])
  expect(controls(older.socket).some((control) => control.t === "refused")).toBe(true)
  expect(phone.closes.map((close) => close.code)).toEqual([ROUTE_ENDPOINT_AWAY_CODE])
  expect(core.liveRoutes()).toEqual([route])
  expect(newer.socket.closes).toEqual([])
})

test("nothing the relay receives or keeps names an installation or links two machines", async () => {
  const clock = testClock({ startsAt: 0 })
  const core = coreFor(clock)
  const installationA = "installation-a-7f3a"
  const installationB = "installation-b-9c1e"
  const aHome = await mintRelayKey(subtle)
  const aMachine = await mintRelayKey(subtle)
  const bHome = await mintRelayKey(subtle)
  const bMachine = await mintRelayKey(subtle)
  const aHomeRoute = await routeOfKey(aHome)
  const aMachineRoute = await routeOfKey(aMachine)
  const bHomeRoute = await routeOfKey(bHome)
  const bMachineRoute = await routeOfKey(bMachine)
  const records: string[] = []
  const record = (value: string): void => {
    records.push(value)
  }
  const sendText = async (session: EndpointSession, message: string): Promise<void> => {
    record(message)
    await session.text(message)
  }
  const sendBytes = (session: { bytes(message: Uint8Array): void }, message: Uint8Array): void => {
    record(new TextDecoder().decode(message))
    session.bytes(message)
  }
  const openRecorded = async (route: string, key: RelayKey) => {
    const url = `https://relay.test/r/${route}/endpoint`
    record(url)
    const socket = fakeSocket()
    const session = core.endpointOpened(socket, route, { origin: RELAY_ORIGIN, host: RELAY_HOST })
    await sendText(session, await claimText(key, route, challengeNonce(socket)))
    return { socket, session }
  }

  const aHomeEnd = await openRecorded(aHomeRoute, aHome)
  const aMachineEnd = await openRecorded(aMachineRoute, aMachine)
  await openRecorded(bHomeRoute, bHome)
  const bMachineEnd = await openRecorded(bMachineRoute, bMachine)
  expect(bMachineEnd.socket.closes).toEqual([])

  const phone = fakeSocket()
  const pipe = core.pipeOpened(phone, aMachineRoute)
  if ("refused" in pipe) throw new Error("the machine pipe was refused")
  sendBytes(pipe, new Uint8Array([1, 2, 3, 4]))

  for (const route of core.liveRoutes()) record(route)
  expect([...core.liveRoutes()].sort()).toEqual([aHomeRoute, aMachineRoute, bHomeRoute, bMachineRoute].sort())

  aHomeEnd.session.closed()
  expect([...core.liveRoutes()].sort()).toEqual([aMachineRoute, bHomeRoute, bMachineRoute].sort())
  expect(phone.closes).toEqual([])
  expect(aMachineEnd.socket.sent.at(-1)).toBeInstanceOf(Uint8Array)

  for (const entry of records) {
    expect(entry.includes(installationA)).toBe(false)
    expect(entry.includes(installationB)).toBe(false)
  }
})

test("a fresh relay knows no route until its key holder claims again", async () => {
  const clock = testClock({ startsAt: 0 })
  const machine = await mintRelayKey(subtle)
  const route = await routeOfKey(machine)
  const first = coreFor(clock)
  await openEndpoint(first, route, machine)
  first.stop()

  const second = coreFor(clock)
  const refused = second.pipeOpened(fakeSocket(), route)
  expect("refused" in refused).toBe(true)
  if ("refused" in refused) expect(refused.refused).toBe(ROUTE_ENDPOINT_AWAY_CODE)
  expect(second.liveRoutes()).toEqual([])

  const endpoint = await openEndpoint(second, route, machine)
  expect(second.liveRoutes()).toEqual([route])
  const phone = fakeSocket()
  const pipe = second.pipeOpened(phone, route)
  if ("refused" in pipe) throw new Error("the pipe was refused after the claim")
  const id = lastPipeOpenId(endpoint.socket)
  pipe.bytes(new Uint8Array([7]))
  expect(decodeChunk(endpoint.socket.sent.at(-1) as Uint8Array)).toEqual({ id, data: new Uint8Array([7]) })
})

test("pipes are bounded", async () => {
  const clock = testClock({ startsAt: 0 })
  const core = coreFor(clock)
  const machine = await mintRelayKey(subtle)
  const route = await routeOfKey(machine)
  const endpoint = await openEndpoint(core, route, machine)

  for (let index = 0; index < 32; index += 1) {
    const opened = core.pipeOpened(fakeSocket(), route)
    expect("refused" in opened).toBe(false)
    await endpoint.session.text(encodeRouteControl({ t: "pipe-admitted", id: lastPipeOpenId(endpoint.socket) }))
  }
  const overflow = core.pipeOpened(fakeSocket(), route)
  expect("refused" in overflow).toBe(true)
  if ("refused" in overflow) expect(overflow.refused).toBe(ROUTE_PIPES_FULL_CODE)
})

test("at most ROUTE_UNADMITTED_PIPES pipes wait to be admitted: a newer one makes the oldest give way, and an admitted pipe never does", async () => {
  const core = coreFor(testClock({ startsAt: 0 }))
  const machine = await mintRelayKey(subtle)
  const route = await routeOfKey(machine)
  const endpoint = await openEndpoint(core, route, machine)
  const real = fakeSocket()
  if ("refused" in core.pipeOpened(real, route)) throw new Error("the real phone was refused")
  await endpoint.session.text(encodeRouteControl({ t: "pipe-admitted", id: lastPipeOpenId(endpoint.socket) }))

  const silent = Array.from({ length: ROUTE_UNADMITTED_PIPES }, () => fakeSocket())
  for (const socket of silent) expect("refused" in core.pipeOpened(socket, route)).toBe(false)
  const firstSilentId = lastPipeOpenId(endpoint.socket) - ROUTE_UNADMITTED_PIPES + 1
  expect(silent.flatMap((socket) => socket.closes)).toEqual([])

  const another = fakeSocket()
  expect("refused" in core.pipeOpened(another, route)).toBe(false)
  expect(silent[0]!.closes).toEqual([{ code: ROUTE_PIPES_FULL_CODE, reason: "a newer pipe is waiting to be admitted" }])
  expect(controls(endpoint.socket).some((control) => control.t === "pipe-close" && control.id === firstSilentId)).toBe(true)
  expect(real.closes).toEqual([])
  expect(another.closes).toEqual([])
})

test("thirty-two pipes that sealed but never opened a device session cannot lock a real phone out", async () => {
  const core = coreFor(testClock({ startsAt: 0 }))
  const machine = await mintRelayKey(subtle)
  const route = await routeOfKey(machine)
  const endpoint = await openEndpoint(core, route, machine)
  const flood = Array.from({ length: ROUTE_PIPES_PER_ROUTE }, () => fakeSocket())
  for (const socket of flood) expect("refused" in core.pipeOpened(socket, route)).toBe(false)
  const phone = fakeSocket()
  expect("refused" in core.pipeOpened(phone, route)).toBe(false)
  await endpoint.session.text(encodeRouteControl({ t: "pipe-admitted", id: lastPipeOpenId(endpoint.socket) }))
  for (const socket of Array.from({ length: ROUTE_PIPES_PER_ROUTE }, () => fakeSocket())) expect("refused" in core.pipeOpened(socket, route)).toBe(false)
  expect(phone.closes).toEqual([])
})

const MIB = 1024 * 1024
const piecesOf = (total: number): Uint8Array[] => {
  const pieces: Uint8Array[] = []
  for (let left = total; left > 0; left -= MIB) pieces.push(new Uint8Array(Math.min(MIB, left)))
  return pieces
}

test("a pipe's backlog toward the phone is counted by the relay, and the phone's acknowledgements make room and reach the endpoint", async () => {
  const core = coreFor(testClock({ startsAt: 0 }))
  const machine = await mintRelayKey(subtle)
  const route = await routeOfKey(machine)
  const endpoint = await openEndpoint(core, route, machine)
  const phone = fakeSocket()
  const pipe = core.pipeOpened(phone, route)
  if ("refused" in pipe) throw new Error("the pipe was refused")
  const id = lastPipeOpenId(endpoint.socket)

  for (const piece of piecesOf(ROUTE_PIPE_BACKLOG_BOUND)) endpoint.session.bytes(encodeChunk(id, piece))
  expect(phone.closes).toEqual([])
  pipe.text(encodePipeAck(MIB))
  expect(controls(endpoint.socket).at(-1)).toEqual({ t: "pipe-ack", id, bytes: MIB })
  endpoint.session.bytes(encodeChunk(id, new Uint8Array(MIB)))
  expect(phone.closes).toEqual([])
  endpoint.session.bytes(encodeChunk(id, new Uint8Array(1)))
  expect(phone.closes.map((close) => close.code)).toEqual([ROUTE_PIPE_BACKLOG_CODE])
  expect(controls(endpoint.socket).at(-1)).toEqual({ t: "pipe-close", id, code: 1000, reason: "the phone stopped reading" })
})

test("a pipe's backlog toward the endpoint is counted by the relay, and the endpoint's acknowledgements make room", async () => {
  const core = coreFor(testClock({ startsAt: 0 }))
  const machine = await mintRelayKey(subtle)
  const route = await routeOfKey(machine)
  const endpoint = await openEndpoint(core, route, machine)
  const phone = fakeSocket()
  const pipe = core.pipeOpened(phone, route)
  if ("refused" in pipe) throw new Error("the pipe was refused")
  const id = lastPipeOpenId(endpoint.socket)
  await endpoint.session.text(encodeRouteControl({ t: "pipe-admitted", id }))

  for (const piece of piecesOf(ROUTE_PIPE_BACKLOG_BOUND)) pipe.bytes(piece)
  expect(phone.closes).toEqual([])
  await endpoint.session.text(encodeRouteControl({ t: "pipe-ack", id, bytes: MIB }))
  pipe.bytes(new Uint8Array(MIB))
  expect(phone.closes).toEqual([])
  pipe.bytes(new Uint8Array(1))
  expect(phone.closes.map((close) => close.code)).toEqual([ROUTE_PIPE_BACKLOG_CODE])
  expect(controls(endpoint.socket).at(-1)).toEqual({ t: "pipe-close", id, code: 1000, reason: "the endpoint stopped reading" })
})

test("a phone's text on a pipe is only ever an acknowledgement", async () => {
  const core = coreFor(testClock({ startsAt: 0 }))
  const machine = await mintRelayKey(subtle)
  const route = await routeOfKey(machine)
  await openEndpoint(core, route, machine)
  const phone = fakeSocket()
  const pipe = core.pipeOpened(phone, route)
  if ("refused" in pipe) throw new Error("the pipe was refused")
  pipe.text("hello")
  expect(phone.closes.map((close) => close.code)).toEqual([ROUTE_MALFORMED_CODE])
})

test("an endpoint restored after hibernation keeps its pipes and its claim state", async () => {
  const clock = testClock({ startsAt: 0 })
  const facts: RouteSocketFacts[] = []
  const live = recordingCore(clock, facts)
  const machine = await mintRelayKey(subtle)
  const route = await routeOfKey(machine)
  const endpoint = await openEndpoint(live, route, machine)
  const phone = fakeSocket()
  const pipe = live.pipeOpened(phone, route)
  if ("refused" in pipe) throw new Error("the machine pipe was refused")
  const id = lastPipeOpenId(endpoint.socket)

  const claimed = endpointFactOf(facts)
  expect(claimed.nextPipeId).toBe(id + 1)

  const restoredClock = testClock({ startsAt: 0 })
  const restored = coreFor(restoredClock)
  const session = restored.restoreEndpoint(endpoint.socket, claimed)
  const restoredPipe = restored.restorePipe(phone, { role: "pipe", route, generation: claimed.generation, id, admitted: true })
  if ("refused" in restoredPipe) throw new Error("the restored pipe was refused")
  expect(restored.liveRoutes()).toEqual([route])

  await session.text(encodeRouteControl({ t: "ping", nonce: 4 }))
  expect(controls(endpoint.socket).at(-1)).toEqual({ t: "pong", nonce: 4 })

  session.bytes(encodeChunk(id, new Uint8Array([0x2a])))
  expect(phone.sent.at(-1)).toEqual(new Uint8Array([0x2a]))

  restoredPipe.bytes(new Uint8Array([7]))
  const carried = endpoint.socket.sent.at(-1)
  if (!(carried instanceof Uint8Array)) throw new Error("the endpoint did not receive the phone's bytes")
  expect(decodeChunk(carried)).toEqual({ id, data: new Uint8Array([7]) })

  restoredPipe.closed()
  expect(controls(endpoint.socket).at(-1)).toEqual({ t: "pipe-close", id, code: 1000, reason: "the phone left" })

  const reopened = restored.pipeOpened(fakeSocket(), route)
  expect("refused" in reopened).toBe(false)
  expect(restored.liveRoutes()).toEqual([route])

  const pendingFacts: RouteSocketFacts[] = []
  const pendingSource = recordingCore(testClock({ startsAt: 0 }), pendingFacts)
  const otherRoute = await routeOfKey(await mintRelayKey(subtle))
  const pending = beginEndpoint(pendingSource, otherRoute)
  const challenged = pendingFacts[0]
  if (challenged === undefined || challenged.role !== "endpoint" || challenged.phase !== "challenged") {
    throw new Error("no challenged endpoint fact was recorded")
  }
  const lateClock = testClock({ startsAt: challenged.deadline + 1 })
  coreFor(lateClock).restoreEndpoint(pending.socket, challenged)
  await lateClock.advance(0)
  expect(pending.socket.closes.map((close) => close.code)).toEqual([ROUTE_CLAIM_TIMEOUT_CODE])

  const hostFacts: RouteSocketFacts[] = []
  const hostSource = recordingCore(testClock({ startsAt: 0 }), hostFacts)
  const hostKey = await mintRelayKey(subtle)
  const hostRoute = await routeOfKey(hostKey)
  const dialled = beginEndpointAt(hostSource, hostRoute, "relay-a.example")
  const recorded = hostFacts[0]
  if (recorded === undefined || recorded.role !== "endpoint" || recorded.phase !== "challenged") {
    throw new Error("no challenged endpoint fact was recorded")
  }
  expect(recorded.host).toBe("relay-a.example")
  const restoredCore = coreFor(testClock({ startsAt: 0 }))
  const restoredSession = restoredCore.restoreEndpoint(dialled.socket, recorded)
  await restoredSession.text(await claimTextFor(hostKey, "relay-a.example", hostRoute, recorded.nonce))
  expect(controls(dialled.socket).some((control) => control.t === "hello")).toBe(true)
  expect(restoredCore.liveRoutes()).toEqual([hostRoute])
})

test("a replaced or silent endpoint is remembered as retired", async () => {
  const clock = testClock({ startsAt: 0 })
  const remembered: RememberedFact[] = []
  const core = factsCore(clock, remembered)
  const machine = await mintRelayKey(subtle)
  const route = await routeOfKey(machine)

  const replaced = await openEndpoint(core, route, machine)
  const replacement = await openEndpoint(core, route, machine)
  expect(lastFactFor(remembered, replaced.socket)).toEqual({ role: "retired" })

  await clock.advance(ROUTE_PONG_GRACE_MS + 1)
  core.sweep()
  expect(lastFactFor(remembered, replacement.socket)).toEqual({ role: "retired" })
})

test("a ping is answered once", async () => {
  const clock = testClock({ startsAt: 0 })
  const core = coreFor(clock)
  const machine = await mintRelayKey(subtle)
  const route = await routeOfKey(machine)
  const endpoint = await openEndpoint(core, route, machine)

  await endpoint.session.text(encodeRouteControl({ t: "ping", nonce: 9 }))

  expect(controls(endpoint.socket).filter((control) => control.t === "pong")).toEqual([{ t: "pong", nonce: 9 }])
})

test("a socket that dies before hello is let go: the failure is reported, never thrown, and its route is dropped", async () => {
  const clock = testClock({ startsAt: 0 })
  const core = coreFor(clock)
  const machine = await mintRelayKey(subtle)
  const route = await routeOfKey(machine)

  const socket = fakeSocket()
  let isGone = false
  const dyingSocket: RouteSocket = {
    send: (data) => {
      if (isGone) throw new Error("the socket is gone")
      socket.send(data)
    },
    close: (code, reason) => socket.close(code, reason),
    ping: () => socket.ping?.(),
  }
  const session = core.endpointOpened(dyingSocket, route, { origin: RELAY_ORIGIN, host: RELAY_HOST })
  const nonce = challengeNonce(socket)
  isGone = true

  await session.text(await claimText(machine, route, nonce))

  expect(core.liveRoutes()).toEqual([])
  expect(socket.closes.map((close) => close.code)).toEqual([1001])
})

test("a restored pipe whose endpoint is gone is refused", () => {
  const clock = testClock({ startsAt: 0 })
  const route = "b".repeat(26)

  const refused = coreFor(clock).restorePipe(fakeSocket(), { role: "pipe", route, generation: "first", id: 3, admitted: true })

  expect("refused" in refused).toBe(true)
  if ("refused" in refused) {
    expect(refused.refused).toBe(ROUTE_ENDPOINT_AWAY_CODE)
    expect(refused.reason).toBe("no endpoint holds this route")
  }
})

test("a restored pipe whose id is taken or not yet issued is refused", () => {
  const clock = testClock({ startsAt: 0 })
  const core = coreFor(clock)
  const route = "c".repeat(26)
  const endpointSocket = fakeSocket()
  const session = core.restoreEndpoint(endpointSocket, { role: "endpoint", route, phase: "claimed", generation: "first", nextPipeId: 3, heardAt: 0 })

  const socketA = fakeSocket()
  const free = core.restorePipe(socketA, { role: "pipe", route, generation: "first", id: 1, admitted: true })
  expect("refused" in free).toBe(false)
  if ("refused" in free) throw new Error("the free pipe was refused")

  const stolen = core.restorePipe(fakeSocket(), { role: "pipe", route, generation: "first", id: 1, admitted: true })
  expect("refused" in stolen).toBe(true)
  if ("refused" in stolen) {
    expect(stolen.refused).toBe(ROUTE_ENDPOINT_AWAY_CODE)
    expect(stolen.reason).toBe("that pipe is not this route's")
  }

  const payload = new Uint8Array([0x2a])
  session.bytes(encodeChunk(1, payload))
  expect(socketA.sent.at(-1)).toEqual(payload)

  for (const id of [3, 7]) {
    const notYet = core.restorePipe(fakeSocket(), { role: "pipe", route, generation: "first", id, admitted: true })
    expect("refused" in notYet).toBe(true)
    if ("refused" in notYet) {
      expect(notYet.refused).toBe(ROUTE_ENDPOINT_AWAY_CODE)
      expect(notYet.reason).toBe("that pipe is not this route's")
    }
  }

  const opened = core.pipeOpened(fakeSocket(), route)
  expect("refused" in opened).toBe(false)
  expect(lastPipeOpenId(endpointSocket)).toBe(3)
})

const opened = (socket: WebSocket): Promise<void> =>
  new Promise((resolve, reject) => {
    socket.addEventListener("open", () => resolve())
    socket.addEventListener("error", () => reject(new Error("the socket failed to open")))
  })

const closedCode = (socket: WebSocket): Promise<number> =>
  new Promise((resolve, reject) => {
    const onClose = (event: CloseEvent) => {
      cleanup()
      resolve(event.code)
    }
    const onError = () => {
      cleanup()
      reject(new Error("the socket errored before it closed"))
    }
    const cleanup = () => {
      socket.removeEventListener("close", onClose)
      socket.removeEventListener("error", onError)
    }
    socket.addEventListener("close", onClose)
    socket.addEventListener("error", onError)
  })

const nextControl = (socket: WebSocket, types: readonly string[], timeoutMs = 2_000): Promise<Record<string, unknown>> =>
  new Promise((resolve, reject) => {
    const onMessage = (event: MessageEvent) => {
      if (typeof event.data !== "string") return
      const control = JSON.parse(event.data) as Record<string, unknown>
      if (typeof control.t !== "string" || !types.includes(control.t)) return
      cleanup()
      resolve(control)
    }
    const onClose = (event: CloseEvent) => {
      cleanup()
      reject(new Error(`closed ${event.code}`))
    }
    const cleanup = () => {
      clearTimeout(timer)
      socket.removeEventListener("message", onMessage)
      socket.removeEventListener("close", onClose)
    }
    const timer = setTimeout(() => {
      cleanup()
      reject(new Error(`no ${types.join("/")} frame arrived`))
    }, timeoutMs)
    socket.addEventListener("message", onMessage)
    socket.addEventListener("close", onClose)
  })

const bytesOf = (data: unknown): Uint8Array => {
  if (data instanceof Uint8Array) return new Uint8Array(data)
  if (data instanceof ArrayBuffer) return new Uint8Array(data)
  if (ArrayBuffer.isView(data)) return new Uint8Array(data.buffer, data.byteOffset, data.byteLength)
  throw new Error("the frame was not binary")
}

const nextBinary = (socket: WebSocket, timeoutMs = 2_000): Promise<Uint8Array> =>
  new Promise((resolve, reject) => {
    const onMessage = (event: MessageEvent) => {
      if (typeof event.data === "string") return
      cleanup()
      resolve(bytesOf(event.data))
    }
    const onClose = (event: CloseEvent) => {
      cleanup()
      reject(new Error(`closed ${event.code}`))
    }
    const cleanup = () => {
      clearTimeout(timer)
      socket.removeEventListener("message", onMessage)
      socket.removeEventListener("close", onClose)
    }
    const timer = setTimeout(() => {
      cleanup()
      reject(new Error("no binary frame arrived"))
    }, timeoutMs)
    socket.addEventListener("message", onMessage)
    socket.addEventListener("close", onClose)
  })

test("over the Bun relay, a real endpoint and phone exchange bytes through /r/", async () => {
  const relay = startRelay(routeRelayOptions())
  const key = await mintRelayKey(subtle)
  const route = await routeOfKey(key)
  try {
    const endpoint = new WebSocket(`ws://127.0.0.1:${relay.port}/r/${route}/endpoint`)
    const challenge = await nextControl(endpoint, ["challenge"])
    endpoint.send(encodeRouteControl(await signClaim(subtle, key, `127.0.0.1:${relay.port}`, challenge.nonce as string, route)))
    await nextControl(endpoint, ["hello"])

    const pendingPipeOpen = nextControl(endpoint, ["pipe-open"])
    const phone = new WebSocket(`ws://127.0.0.1:${relay.port}/r/${route}/pipe`)
    await opened(phone)
    const pipeOpen = await pendingPipeOpen
    const id = pipeOpen.id as number

    const fromPhone = new Uint8Array([11, 22, 33])
    phone.send(fromPhone)
    expect(decodeChunk(await nextBinary(endpoint))).toEqual({ id, data: fromPhone })

    const fromEndpoint = new Uint8Array([44, 55])
    endpoint.send(encodeChunk(id, fromEndpoint))
    expect(await nextBinary(phone)).toEqual(fromEndpoint)

    phone.close()
    endpoint.close()
  } finally {
    await relay.stop()
  }
})

const routeRelayOptions = () => ({
  hostname: "127.0.0.1",
  port: 0,
  clock: realClock,
  random: (count: number) => crypto.getRandomValues(new Uint8Array(count)),
  subtle,
  build: "test",
  publicUrl: null,
  wait: Bun.sleep,
  report: () => {},
})

test("the Bun relay answers only route doors and health", async () => {
  const relay = startRelay(routeRelayOptions())
  const home = "a".repeat(26)
  const machine = "b".repeat(26)
  try {
    for (const path of ["/hosts", `/h/${home}/pipe`, `/i/${home}/m/${machine}/pipe`, "/_tend/v1/machine-enroll"]) {
      expect((await fetch(`${relay.url}${path}`)).status).toBe(404)
    }
    expect(await (await fetch(`${relay.url}/health`)).json()).toEqual({ relay: "tend", routes: 0 })
    expect(await (await fetch(`${relay.url}/`)).json()).toEqual({ relay: "tend", routes: 0 })
  } finally {
    await relay.stop()
  }
})

test("a relay with a public URL binds claims to its host, whatever Host says", async () => {
  const relay = startRelay({ ...routeRelayOptions(), publicUrl: "https://relay.example" })
  const key = await mintRelayKey(subtle)
  const route = await routeOfKey(key)
  try {
    const refused = new WebSocket(`ws://127.0.0.1:${relay.port}/r/${route}/endpoint`)
    const refusedChallenge = await nextControl(refused, ["challenge"])
    refused.send(
      encodeRouteControl(await signClaim(subtle, key, `127.0.0.1:${relay.port}`, refusedChallenge.nonce as string, route)),
    )
    expect(await closedCode(refused)).toBe(ROUTE_REFUSED_CODE)

    const accepted = new WebSocket(`ws://127.0.0.1:${relay.port}/r/${route}/endpoint`)
    const acceptedChallenge = await nextControl(accepted, ["challenge"])
    accepted.send(encodeRouteControl(await signClaim(subtle, key, "relay.example", acceptedChallenge.nonce as string, route)))
    expect((await nextControl(accepted, ["hello"])).t).toBe("hello")
    accepted.close()
  } finally {
    await relay.stop()
  }
})

test("a relay without a public URL binds claims to the Host it was dialled at", async () => {
  const relay = startRelay(routeRelayOptions())
  const key = await mintRelayKey(subtle)
  const route = await routeOfKey(key)
  try {
    const endpoint = new WebSocket(`ws://127.0.0.1:${relay.port}/r/${route}/endpoint`)
    const challenge = await nextControl(endpoint, ["challenge"])
    endpoint.send(encodeRouteControl(await signClaim(subtle, key, `127.0.0.1:${relay.port}`, challenge.nonce as string, route)))
    expect((await nextControl(endpoint, ["hello"])).t).toBe("hello")
    endpoint.close()
  } finally {
    await relay.stop()
  }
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
})

test("an endpoint restored after a nap keeps the silence it had before it, so a dead one is swept on the first wake", async () => {
  const clock = testClock({ startsAt: 0 })
  const remembered: RememberedFact[] = []
  const live = factsCore(clock, remembered)
  const machine = await mintRelayKey(subtle)
  const route = await routeOfKey(machine)
  const endpoint = await openEndpoint(live, route, machine)
  await clock.advance(10_000)
  await endpoint.session.text(encodeRouteControl({ t: "ping", nonce: 1 }))
  const heard = lastFactFor(remembered, endpoint.socket)
  if (heard === undefined || heard.role !== "endpoint" || heard.phase !== "claimed") throw new Error("no claimed fact was remembered")
  expect(heard.heardAt).toBe(10_000)

  const woken = testClock({ startsAt: 10_000 + ROUTE_PONG_GRACE_MS + 1 })
  const restored = coreFor(woken)
  restored.restoreEndpoint(endpoint.socket, heard)
  restored.sweep()
  expect(endpoint.socket.closes.map((close) => close.code)).toEqual([4408])
  expect(restored.liveRoutes()).toEqual([])

  const fresh = fakeSocket()
  const kept = coreFor(testClock({ startsAt: 10_000 + ROUTE_PONG_GRACE_MS - 1 }))
  kept.restoreEndpoint(fresh, { ...heard, nextPipeId: 1, heardAt: 10_000 })
  kept.sweep()
  expect(fresh.closes).toEqual([])
  expect(kept.liveRoutes()).toEqual([route])
})

test("a route's waiting pipes share one budget toward the endpoint: one large first frame passes, a second pipe past the budget is dropped", async () => {
  const core = coreFor(testClock({ startsAt: 0 }))
  const machine = await mintRelayKey(subtle)
  const route = await routeOfKey(machine)
  const endpoint = await openEndpoint(core, route, machine)

  const first = fakeSocket()
  const firstPipe = core.pipeOpened(first, route)
  if ("refused" in firstPipe) throw new Error("the first pipe was refused")
  const firstId = lastPipeOpenId(endpoint.socket)
  firstPipe.bytes(new Uint8Array(SEALED_FRAME_PAYLOAD_BOUND))
  expect(first.closes).toEqual([])

  const second = fakeSocket()
  const secondPipe = core.pipeOpened(second, route)
  if ("refused" in secondPipe) throw new Error("the second pipe was refused")
  const secondId = lastPipeOpenId(endpoint.socket)
  secondPipe.bytes(new Uint8Array(ROUTE_UNADMITTED_BYTES_BOUND - SEALED_FRAME_PAYLOAD_BOUND + 1))
  expect(second.closes.map((close) => close.code)).toEqual([ROUTE_PIPE_BACKLOG_CODE])
  expect(controls(endpoint.socket).at(-1)).toEqual({
    t: "pipe-close",
    id: secondId,
    code: 1000,
    reason: "the route's waiting pipes carry too much",
  })
  expect(first.closes).toEqual([])

  await endpoint.session.text(encodeRouteControl({ t: "pipe-admitted", id: firstId }))
  const third = fakeSocket()
  const thirdPipe = core.pipeOpened(third, route)
  if ("refused" in thirdPipe) throw new Error("the third pipe was refused")
  thirdPipe.bytes(new Uint8Array(SEALED_FRAME_PAYLOAD_BOUND))
  expect(third.closes).toEqual([])
})

test("an endpoint's pipe-close reaches the phone with a code and reason a WebSocket can carry", async () => {
  const core = coreFor(testClock({ startsAt: 0 }))
  const machine = await mintRelayKey(subtle)
  const route = await routeOfKey(machine)
  const endpoint = await openEndpoint(core, route, machine)
  const phone = fakeSocket()
  core.pipeOpened(phone, route)
  const id = lastPipeOpenId(endpoint.socket)

  await endpoint.session.text(encodeRouteControl({ t: "pipe-close", id, code: 1005, reason: "é".repeat(100) }))

  expect(phone.closes).toEqual([{ code: 1000, reason: "é".repeat(61) }])
})

test("a pipe whose close fails stays held, so the phone leaving still reaches the endpoint", async () => {
  const core = coreFor(testClock({ startsAt: 0 }))
  const machine = await mintRelayKey(subtle)
  const route = await routeOfKey(machine)
  const endpoint = await openEndpoint(core, route, machine)
  const stubborn: RouteSocket = {
    send: () => {},
    close: () => {
      throw new Error("the socket is gone")
    },
    ping: () => {},
  }
  const pipe = core.pipeOpened(stubborn, route)
  if ("refused" in pipe) throw new Error("the pipe was refused")
  const id = lastPipeOpenId(endpoint.socket)

  await endpoint.session.text(encodeRouteControl({ t: "pipe-close", id, code: 4000, reason: "done" }))
  pipe.closed()

  expect(controls(endpoint.socket).at(-1)).toEqual({ t: "pipe-close", id, code: 1000, reason: "the phone left" })
})

test("a socket the relay lets go is remembered as retired before it is closed", async () => {
  const clock = testClock({ startsAt: 0 })
  const remembered: RememberedFact[] = []
  const core = factsCore(clock, remembered)
  const machine = await mintRelayKey(subtle)
  const route = await routeOfKey(machine)
  const factsAtClose: Array<RouteSocketFacts | undefined> = []
  const watched = (): FakeSocket => {
    const socket = fakeSocket()
    const close = socket.close
    socket.close = (code, reason) => {
      factsAtClose.push(lastFactFor(remembered, socket))
      close(code, reason)
    }
    return socket
  }

  const replacedSocket = watched()
  const replaced = core.endpointOpened(replacedSocket, route, { origin: RELAY_ORIGIN, host: RELAY_HOST })
  await replaced.text(await claimText(machine, route, challengeNonce(replacedSocket)))
  const phone = watched()
  core.pipeOpened(phone, route)
  await openEndpoint(core, route, machine)

  expect(replacedSocket.closes.map((close) => close.code)).toEqual([ROUTE_REPLACED_CODE])
  expect(phone.closes.map((close) => close.code)).toEqual([ROUTE_ENDPOINT_AWAY_CODE])
  expect(factsAtClose).toEqual([{ role: "retired" }, { role: "retired" }])
})

test("a restored pipe from an earlier claim of its route is refused", async () => {
  const clock = testClock({ startsAt: 0 })
  const remembered: RememberedFact[] = []
  const core = factsCore(clock, remembered)
  const machine = await mintRelayKey(subtle)
  const route = await routeOfKey(machine)
  const earlier = await openEndpoint(core, route, machine)
  const phone = fakeSocket()
  core.pipeOpened(phone, route)
  const earlierPipe = lastFactFor(remembered, phone)
  if (earlierPipe === undefined || earlierPipe.role !== "pipe") throw new Error("no pipe fact was remembered")
  const later = await openEndpoint(core, route, machine)
  core.pipeOpened(fakeSocket(), route)
  const laterFacts = lastFactFor(remembered, later.socket)
  if (laterFacts === undefined || laterFacts.role !== "endpoint") throw new Error("no endpoint fact was remembered")
  expect(lastFactFor(remembered, earlier.socket)).toEqual({ role: "retired" })

  const woken = coreFor(testClock({ startsAt: 0 }))
  woken.restoreEndpoint(later.socket, laterFacts)
  const refused = woken.restorePipe(fakeSocket(), earlierPipe)

  expect(refused).toEqual({ refused: ROUTE_ENDPOINT_AWAY_CODE, reason: "that pipe is not this route's" })
})

test("the core sweeps on its own clock: a silent endpoint is let go with no adapter loop", async () => {
  const clock = testClock({ startsAt: 0 })
  const core = coreFor(clock)
  const machine = await mintRelayKey(subtle)
  const route = await routeOfKey(machine)
  const endpoint = await openEndpoint(core, route, machine)

  await clock.advance(ROUTE_PONG_GRACE_MS + ROUTE_PING_INTERVAL_MS)

  expect(endpoint.socket.pinged()).toBeGreaterThan(0)
  expect(endpoint.socket.closes.map((close) => close.code)).toEqual([4408])
  expect(core.liveRoutes()).toEqual([])
  expect(clock.armed()).toBe(0)
})

test("a challenged endpoint the Bun relay restores claims and says hello at the address it was first dialled at", async () => {
  const facts: RouteSocketFacts[] = []
  const source = recordingCore(testClock({ startsAt: 0 }), facts)
  const key = await mintRelayKey(subtle)
  const route = await routeOfKey(key)
  const dialled = new Request(`http://10.0.0.5:7430/r/${route}/endpoint`, {
    headers: { host: "relay-b.example", "x-forwarded-proto": "https", "x-forwarded-host": "relay-b.example" },
  })
  const socket = fakeSocket()
  source.endpointOpened(socket, route, endpointAddressOf(dialled, null))
  const challenged = facts[0]
  if (challenged === undefined || challenged.role !== "endpoint" || challenged.phase !== "challenged") {
    throw new Error("no challenged endpoint fact was recorded")
  }

  const restored = coreFor(testClock({ startsAt: 0 }))
  const session = restored.restoreEndpoint(socket, challenged)
  await session.text(await claimTextFor(key, "relay-b.example", route, challenged.nonce))

  expect(controls(socket).at(-1)).toMatchObject({ t: "hello", origin: "https://relay-b.example", base: `/r/${route}` })
  expect(restored.liveRoutes()).toEqual([route])
})
