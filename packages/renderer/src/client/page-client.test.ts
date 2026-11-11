
import "../../test-support/test-dom"

import { describe, expect, test } from "bun:test"

import { TEND_BUILD_ID, TEND_BUILD_VERSION } from "../../../protocol/src/wire-vocabulary"
import { buildSkewSentence, sameBuild, sameVersion } from "../../../protocol/src/build-version"
import { StationHeldElsewhere } from "../../../protocol/src/station-refusals"
import { isIdentityRevisionMoved, type IdentityRevisionMoved } from "../../../tend/src/identity-revision"
import { isTransientFailure } from "../../../protocol/src/connection-state"
import type { TendGatewayStatus } from "../../../protocol/src/client"
import {
  BUSY_RETRY_MS,
  REOPEN_HEAL_MS,
  REOPEN_LADDER_MS,
  createPageTendClient,
  DEVICE_UNPAIRED_CODE,
  DeviceUnpairedError,
  OUTDATED_SENTENCE,
  SESSION_EXPIRED_CODE,
  SESSION_PROOF_OUTDATED_CODE,
} from "./page-client"
import type { FetchLike } from "../shell/pairing"
import { installPhoneConnection } from "./phone-connection"
import { manualTimers, type ManualTimers } from "../shell/manual-timers.test-support"
import { randomLeaseId } from "./page-attachments"
import { createDeviceCredentialPort, createMemoryKeyVault, createSessionPort, type StoredDevice } from "../shell/device-credential"
import { gatewayBusyBody, GATEWAY_BUSY_SENTENCE, GATEWAY_BUSY_STATUS, SESSION_PROOF_STALE_CODE, SESSION_PROOF_STALE_STATUS, sessionProofMessage } from "../../../protocol/src/phone-gateway-wire"

interface Call {
  readonly path: string
  readonly method: string
  readonly headers: Record<string, string>
  readonly credentials?: string
  readonly body?: string
}

const ndjson = (lines: readonly object[]): ReadableStream<Uint8Array> =>
  new ReadableStream({
    start(controller) {
      const encoder = new TextEncoder()
      for (const line of lines) {
        controller.enqueue(encoder.encode(`${JSON.stringify(line)}\n`))
      }
    },
  })

const ndjsonEnded = (lines: readonly object[]): ReadableStream<Uint8Array> =>
  new ReadableStream({
    start(controller) {
      const encoder = new TextEncoder()
      for (const line of lines) {
        controller.enqueue(encoder.encode(`${JSON.stringify(line)}\n`))
      }
      controller.close()
    },
  })

const envelope = (sequence: number) => ({
  protocolVersion: 1,
  daemonInstanceId: "d-1",
  streamId: "s-1",
  sequence,
})

const boardLines = () => [
  { ...envelope(0), type: "hello", buildId: TEND_BUILD_ID },
  { ...envelope(1), type: "status", status: "ready" },
  {
    ...envelope(2),
    type: "snapshot",
    snapshot: { revision: 1, homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] }, tendy: { kind: "none" as const } }, gardens: [], stations: [], machinePins: [] },
  },
]

test("stopping a page client joins its board stream and fences late renewal and callbacks", async () => {
  const clock = manualTimers({ startsAt: 0 })
  let cancelled = false
  const stream = new ReadableStream<Uint8Array>({ cancel: () => { cancelled = true } })
  const calls: string[] = []
  const client = createPageTendClient({ buildRule: sameBuild,
    isolatedViews: null, timers: clock.timers, now: clock.now, leaseId: () => "lease",
    fetch: async path => { calls.push(path); return new Response(stream) },
    report: () => {},
  })
  let notifications = 0
  client.subscribe(() => { notifications += 1 })
  await client.start()
  await Promise.resolve()
  await client.stop()
  expect(cancelled).toBe(true)
  expect(clock.pending()).toEqual([])
  expect(notifications).toBe(0)
  await client.retry()
  await client.start()
  expect(calls).toEqual(["/v1/board/stream"])
})

test("stopping during session renewal aborts and joins the opening without a later stream or timer", async () => {
  const clock = manualTimers({ startsAt: 0 })
  let cancelled = false
  const calls: string[] = []
  const client = createPageTendClient({ buildRule: sameBuild, isolatedViews: null, timers: clock.timers, now: clock.now, leaseId: () => "lease",
    fetch: async path => { calls.push(path); return new Response("{}") },
    session: { open: signal => new Promise(resolve => signal!.addEventListener("abort", () => { cancelled = true; resolve({ kind: "unreachable" }) }, { once: true })) },
  })
  const starting = client.start()
  await client.stop()
  await starting
  expect(cancelled).toBe(true)
  expect(calls).toEqual([])
  expect(clock.pending()).toEqual([])
  expect(client.getState().status).toBe("connecting")
})

const fakeFetch = (
  answer: (call: Call) => Response | Promise<Response>,
): { fetch: FetchLike; calls: Call[] } => {
  const calls: Call[] = []
  return {
    calls,
    fetch: async (path, init) => {
      const call: Call = {
        path,
        method: init?.method ?? "GET",
        headers: (init?.headers as Record<string, string> | undefined) ?? {},
        ...(init?.credentials === undefined ? {} : { credentials: init.credentials }),
        ...(typeof init?.body === "string" ? { body: init.body } : {}),
      }
      calls.push(call)
      return answer(call)
    },
  }
}

const sessionPort = () => {
  const port = {
    opened: 0,
    open: async () => {
      port.opened += 1
      return { kind: "opened" as const, expiresAt: 3_600_000 }
    },
  }
  return port
}

const sessionExpired = () =>
  new Response(
    JSON.stringify({ error: { code: SESSION_EXPIRED_CODE, message: "This session has ended." } }),
    { status: 401, headers: { "content-type": "application/json" } },
  )

const unpaired = () =>
  new Response(
    JSON.stringify({
      error: { code: DEVICE_UNPAIRED_CODE, message: "This device is not paired with Tend." },
    }),
    { status: 401, headers: { "content-type": "application/json" } },
  )

const gatewayStatus: TendGatewayStatus = {
  enabled: true,
  listening: true,
  port: 7420,
  address: "192.168.0.217",
  addresses: [{ kind: "lan", address: "192.168.0.217" }],
  away: null,
  devices: [],
  code: null,
  fingerprint: null,
  lines: [],
  relayUrl: null,
}

const answerEverything = (call: Call): Response => {
  if (call.path === "/v1/board/stream") return new Response(ndjson(boardLines()))
  if (call.path.endsWith("/conversation/stream")) return new Response(ndjson([]))
  if (call.path.startsWith("/v1/views/")) return new Response("export {}")
  if (call.path.startsWith("/v1/rpc/gateway.")) return Response.json(gatewayStatus)
  return new Response("{}", { status: 200 })
}

let leases = 0
const timed = (clock: ManualTimers = manualTimers({ startsAt: 0 })) => ({ timers: clock.timers, now: clock.now, leaseId: () => `lease-${++leases}` })

const settle = () => new Promise<void>((resolve) => setImmediate(resolve))

const until = async (condition: () => boolean) => {
  for (let attempt = 0; attempt < 1000 && !condition(); attempt++) await Bun.sleep(1)
  expect(condition()).toBe(true)
}

const retainedKeyWorld = async (code = DEVICE_UNPAIRED_CODE) => {
  const clock = manualTimers({ startsAt: 0, settle })
  let stored: StoredDevice | null = null
  const credential = createDeviceCredentialPort({ subtle: crypto.subtle, vault: createMemoryKeyVault(),
    store: { read: () => stored, write: device => { stored = device } }, now: clock.now })
  const enrolment = await credential.enrol()
  const audience = { route: "home", fingerprint: "a".repeat(32) }
  const device = await enrolment.remember("retained-device", { fingerprint: audience.fingerprint })
  const key = await crypto.subtle.importKey("jwk", enrolment.publicKey!, { name: "ECDSA", namedCurve: "P-256" }, false, ["verify"])
  const world = { online: true, cookie: false, revoked: false, refused: false, denyCookie: false, busyPath: null as string | null,
    firstBoardEnds: false, nonceCalls: 0, proofs: 0, verified: 0, staleProofs: 0, holdProof: undefined as Promise<void> | undefined }
  let nonce = "", boards = 0
  const transport = fakeFetch(async call => {
    if (!world.online) return new Response("offline", { status: 503 })
    if (world.busyPath !== null && call.path === world.busyPath && call.path.startsWith("/v1/session")) {
      return new Response(gatewayBusyBody(), { status: GATEWAY_BUSY_STATUS, headers: { "content-type": "application/json" } })
    }
    if (call.path === "/v1/session/nonce") {
      nonce = (++world.nonceCalls).toString(16).padStart(32, "0")
      return Response.json({ nonce }, { headers: { "tend-line-audience": `home.${audience.fingerprint}` } })
    }
    if (call.path === "/v1/session") {
      world.proofs += 1
      if (world.holdProof) await world.holdProof
      const value = JSON.parse(call.body!), proof = value.proof
      if (world.revoked) return unpaired()
      if (world.refused) return Response.json({ error: { code: "session-refused" } }, { status: 403 })
      if (world.staleProofs > 0) {
        world.staleProofs -= 1
        return Response.json({ error: { code: SESSION_PROOF_STALE_CODE } }, { status: SESSION_PROOF_STALE_STATUS })
      }
      const valid = value.deviceId === device.deviceId && proof.nonce === nonce && proof.route === audience.route &&
        proof.fingerprint === audience.fingerprint && await crypto.subtle.verify({ name: "ECDSA", hash: "SHA-256" }, key,
          new Uint8Array(Buffer.from(proof.signature, "base64url")),
          new TextEncoder().encode(sessionProofMessage(proof.nonce, value.deviceId, proof.ts, audience)))
      expect(valid).toBe(true)
      world.verified += 1
      world.cookie = true
      return Response.json({ deviceId: device.deviceId, expiresAt: new Date(clock.now() + 3_600_000).toISOString() })
    }
    if (!world.cookie || world.denyCookie) return Response.json({ error: { code } }, { status: 401 })
    if (world.busyPath !== null && call.path === world.busyPath) {
      return new Response(gatewayBusyBody(), { status: GATEWAY_BUSY_STATUS, headers: { "content-type": "application/json" } })
    }
    if (call.path === "/v1/board/stream" && ++boards === 1 && world.firstBoardEnds) return new Response(ndjsonEnded(boardLines()))
    if (call.path === "/v1/attachments/open") return new Response(ndjson([]))
    return answerEverything(call)
  })
  const session = createSessionPort({ fetch: transport.fetch, credential, device })
  const client = createPageTendClient({ buildRule: sameBuild, isolatedViews: null, session, fetch: transport.fetch, ...timed(clock), report: () => {} })
  return { world, clock, client, credential, device, calls: transport.calls }
}

test("a cold unavailable home returns through a fresh proof of the same retained key", async () => {
  const { world, clock, client, credential, device } = await retainedKeyWorld()
  world.online = false
  try {
    await client.start(); await until(() => rungs(clock).length === 1)
    expect(world.proofs).toBe(0)
    world.online = true
    await clock.next()
    await until(() => client.getState().status === "ready" || client.getState().status === "unavailable")
    expect(client.getState().status).toBe("ready")
    expect(world.verified).toBe(1)
    expect(credential.remembered()).toEqual(device)
  } finally { await client.stop() }
})

for (const code of [DEVICE_UNPAIRED_CODE, SESSION_EXPIRED_CODE]) {
  for (const operation of ["board", "rpc", "chat", "view", "attachment", "heartbeat"] as const) {
    test(`${operation} re-proves a retained key once after protected ${code}`, async () => {
      const { world, clock, client, credential, device, calls } = await retainedKeyWorld(code)
      world.firstBoardEnds = operation === "board"
      const path = { board: "/v1/board/stream", rpc: "/v1/rpc/sessions.archive", chat: "/v1/sessions/s-1/conversation/stream",
        view: "/v1/views/prs/abc", attachment: "/v1/attachments/open", heartbeat: "/v1/session/heartbeat" }[operation]
      try {
        await client.start(); await until(() => client.getState().status === "ready")
        const before = calls.filter(call => call.path === path).length
        world.cookie = false
        if (operation === "board") await clock.next()
        else if (operation === "rpc") await client.rpc("sessions.archive", { id: "s-1" })
        else if (operation === "chat") client.chat.subscribe("s-1", { onLine() {}, onClosed() {} })
        else if (operation === "view") await client.fetchViewBundle("/v1/views/prs/abc")
        else if (operation === "attachment") await client.attachment.attach({ attachmentId: "term", rows: 24, cols: 80, onEvent() {} })
        else await client.heartbeat()
        await until(() => calls.filter(call => call.path === path).length >= before + 2)
        expect(calls.filter(call => call.path === path)).toHaveLength(before + 2)
        expect(world.proofs).toBe(2)
        expect(world.verified).toBe(2)
        expect(credential.remembered()).toEqual(device)
        expect(client.getState().status).toBe("ready")
      } finally { await client.stop() }
    })
  }
}

test("repeated protected refusal after a successful proof is bounded and cannot forget the key", async () => {
  const { world, clock, client, credential, device, calls } = await retainedKeyWorld()
  world.denyCookie = true
  try {
    await client.start()
    await until(() => calls.filter(call => call.path === "/v1/board/stream").length === 2)
    await until(() => rungs(clock).length === 1)
    expect(calls.filter(call => call.path === "/v1/board/stream")).toHaveLength(2)
    expect(world.proofs).toBe(2)
    expect(client.getState()).not.toMatchObject({ issue: { code: DEVICE_UNPAIRED_CODE } })
    expect(rungs(clock)).toEqual([REOPEN_LADDER_MS[0]])
    expect(credential.remembered()).toEqual(device)
  } finally { await client.stop() }
})

test("a session answering 403 session-refused reports the unpaired issue once and stops renewing", async () => {
  const { world, clock, client, calls } = await retainedKeyWorld()
  world.refused = true
  const reported: string[] = []
  client.subscribe(() => {
    const state = client.getState()
    if (state.status === "unavailable") reported.push(state.issue.code)
  })
  try {
    await client.start()
    await until(() => client.getState().status === "unavailable")
    expect(client.getState()).toMatchObject({ status: "unavailable", issue: { code: DEVICE_UNPAIRED_CODE } })
    expect(world.proofs).toBe(1)
    expect(calls.filter(call => call.path === "/v1/board/stream")).toEqual([])
    expect(reported).toEqual([DEVICE_UNPAIRED_CODE])
    await clock.next()
    await settle()
    expect(world.proofs).toBe(1)
    expect(calls.filter(call => call.path === "/v1/board/stream")).toEqual([])
    expect(reported).toEqual([DEVICE_UNPAIRED_CODE])
  } finally { await client.stop() }
})

test("a stale proof is proven again from a fresh nonce on the busy ladder and never forgets the key", async () => {
  const { world, clock, client, credential, device } = await retainedKeyWorld()
  world.staleProofs = 1
  try {
    const started = client.start()
    await until(() => world.proofs === 1)
    await until(() => busyPasses(clock).length === 1)
    expect(busyPasses(clock)).toEqual([BUSY_RETRY_MS[0]!])
    await clock.advance(BUSY_RETRY_MS[0]!)
    await started
    await until(() => client.getState().status === "ready")
    expect(world.nonceCalls).toBe(2)
    expect(world.proofs).toBe(2)
    expect(world.verified).toBe(1)
    expect(credential.remembered()).toEqual(device)
    expect(client.getState()).not.toMatchObject({ issue: { code: DEVICE_UNPAIRED_CODE } })
  } finally { await client.stop() }
})

const busyPasses = (clock: { pending: () => number[] }): number[] =>
  clock.pending().filter((ms) => (BUSY_RETRY_MS as readonly number[]).includes(ms))

describe("a door that answers busy", () => {
  test("a request refused busy is asked again when the pass fires 250 ms later, and the caller receives the answer, never the busy sentence", async () => {
    const { world, clock, client, credential, device, calls } = await retainedKeyWorld()
    try {
      await client.start()
      await until(() => client.connected())
      const before = rungs(clock).filter((ms) => !BUSY_RETRY_MS.includes(ms))
      world.busyPath = "/v1/rpc/sessions.archive"
      const asked = client.rpc("sessions.archive", { id: "s-1" })
      await until(() => busyPasses(clock).length === 1)
      expect(busyPasses(clock)).toEqual([BUSY_RETRY_MS[0]!])
      world.busyPath = null
      await clock.advance(BUSY_RETRY_MS[0]!)
      expect(await asked).toEqual({})
      expect(calls.filter((call) => call.path === "/v1/rpc/sessions.archive")).toHaveLength(2)
      expect(credential.remembered()).toEqual(device)
      expect(rungs(clock).filter((ms) => !BUSY_RETRY_MS.includes(ms))).toEqual(before)
      expect(client.connected()).toBe(true)
    } finally { await client.stop() }
  })

  test("busy refusals that arrive together share one retry pass on the injected clock, not one timer each", async () => {
    const { world, clock, client, calls } = await retainedKeyWorld()
    try {
      await client.start()
      await until(() => client.connected())
      world.busyPath = "/v1/rpc/sessions.archive"
      const asks = [client.rpc("sessions.archive", { id: "a" }), client.rpc("sessions.archive", { id: "b" }), client.rpc("sessions.archive", { id: "c" })]
      await until(() => calls.filter((call) => call.path === "/v1/rpc/sessions.archive").length === 3)
      await settle()
      expect(busyPasses(clock)).toEqual([BUSY_RETRY_MS[0]!])
      world.busyPath = null
      await clock.advance(BUSY_RETRY_MS[0]!)
      expect(await Promise.all(asks)).toEqual([{}, {}, {}])
      expect(calls.filter((call) => call.path === "/v1/rpc/sessions.archive")).toHaveLength(6)
    } finally { await client.stop() }
  })

  test("a request keeps its own place on the 250 ms, 1 s, 4 s ladder: a newly refused one never joins a later rung's pass", async () => {
    const { world, clock, client, calls } = await retainedKeyWorld()
    try {
      await client.start()
      await until(() => client.connected())
      world.busyPath = "/v1/rpc/sessions.archive"
      const first = client.rpc("sessions.archive", { id: "a" })
      await until(() => busyPasses(clock).length === 1)
      await clock.advance(BUSY_RETRY_MS[0]!)
      await until(() => busyPasses(clock).includes(BUSY_RETRY_MS[1]!))
      const second = client.rpc("sessions.archive", { id: "b" })
      await until(() => busyPasses(clock).length === 2)
      expect(busyPasses(clock).sort((left, right) => left - right)).toEqual([BUSY_RETRY_MS[0]!, BUSY_RETRY_MS[1]!])
      world.busyPath = null
      await clock.advance(BUSY_RETRY_MS[0]!)
      expect(await second).toEqual({})
      expect(calls.filter((call) => call.path === "/v1/rpc/sessions.archive")).toHaveLength(4)
      await clock.advance(BUSY_RETRY_MS[1]!)
      expect(await first).toEqual({})
    } finally { await client.stop() }
  })

  test("a door still busy after three passes 250 ms, 1 s and 4 s apart fails the request as transient with the daemon's sentence, and never costs the key or moves the reconnect ladder", async () => {
    const { world, clock, client, credential, device, calls } = await retainedKeyWorld()
    try {
      await client.start()
      await until(() => client.connected())
      const before = rungs(clock)
      world.busyPath = "/v1/rpc/sessions.archive"
      const refused = client.rpc("sessions.archive", { id: "s-1" }).catch((error: unknown) => error)
      for (const delay of BUSY_RETRY_MS) {
        await until(() => busyPasses(clock).length === 1)
        expect(busyPasses(clock)).toEqual([delay])
        await clock.advance(delay)
      }
      const failure = await refused
      expect(isTransientFailure(failure)).toBe(true)
      expect(failure).toMatchObject({ message: GATEWAY_BUSY_SENTENCE })
      expect(calls.filter((call) => call.path === "/v1/rpc/sessions.archive")).toHaveLength(1 + BUSY_RETRY_MS.length)
      expect(credential.remembered()).toEqual(device)
      expect(client.getState()).not.toMatchObject({ issue: { code: DEVICE_UNPAIRED_CODE } })
      expect(rungs(clock)).toEqual(before)
      expect(client.connected()).toBe(true)
    } finally { await client.stop() }
  })

  test("a board stream refused busy opens on the retry pass without moving the reconnect ladder", async () => {
    const { world, clock, client, calls } = await retainedKeyWorld()
    world.busyPath = "/v1/board/stream"
    try {
      await client.start()
      await until(() => busyPasses(clock).length === 1)
      world.busyPath = null
      await clock.advance(BUSY_RETRY_MS[0]!)
      await until(() => client.connected())
      expect(calls.filter((call) => call.path === "/v1/board/stream")).toHaveLength(2)
      expect(rungs(clock).filter((ms) => REOPEN_LADDER_MS.includes(ms))).toEqual([])
    } finally { await client.stop() }
  })

  for (const path of ["/v1/session/nonce", "/v1/session"]) {
    test(`a fresh key proof refused busy at ${path} is asked again on the retry pass, and the device renews without reading as disconnected`, async () => {
      const { world, clock, client, credential, device } = await retainedKeyWorld()
      const states: string[] = []
      try {
        await client.start()
        await until(() => client.connected())
        client.subscribe(() => { states.push(client.getState().status) })
        world.cookie = false
        world.busyPath = path
        const asked = client.rpc("sessions.archive", { id: "s-1" })
        await until(() => busyPasses(clock).length === 1)
        expect(busyPasses(clock)).toEqual([BUSY_RETRY_MS[0]!])
        world.busyPath = null
        await clock.advance(BUSY_RETRY_MS[0]!)
        await asked
        expect(world.verified).toBe(2)
        expect(client.connected()).toBe(true)
        expect(states.filter((status) => status !== "ready")).toEqual([])
        expect(credential.remembered()).toEqual(device)
      } finally { await client.stop() }
    })
  }

  test("stopping the client ends a request waiting on a busy pass and leaves no timer behind", async () => {
    const { world, clock, client, calls } = await retainedKeyWorld()
    await client.start()
    await until(() => client.connected())
    world.busyPath = "/v1/rpc/sessions.archive"
    const refused = client.rpc("sessions.archive", { id: "s-1" }).catch((error: unknown) => error)
    await until(() => busyPasses(clock).length === 1)
    await client.stop()
    expect(await refused).toBeInstanceOf(Error)
    expect(busyPasses(clock)).toEqual([])
    expect(calls.filter((call) => call.path === "/v1/rpc/sessions.archive")).toHaveLength(1)
  })
})

test("concurrent protected refusals share one fresh key proof", async () => {
  const { world, client } = await retainedKeyWorld()
  const held = Promise.withResolvers<void>()
  try {
    await client.start(); await until(() => client.connected())
    world.cookie = false; world.holdProof = held.promise
    const reads = Promise.all([client.rpc("sessions.archive", { id: "s-1" }), client.heartbeat(), client.fetchViewBundle("/v1/views/prs/abc")])
    await until(() => world.proofs === 2)
    await settle()
    expect(world.nonceCalls).toBe(2)
    held.resolve(); await reads
    expect(world.proofs).toBe(2)
    expect(world.verified).toBe(2)
  } finally { held.resolve(); await client.stop() }
})

for (const operation of ["rpc", "view", "attachment", "heartbeat", "chat"] as const) {
  test(`stopping a held ${operation} renewal joins it and cannot replay the request`, async () => {
    const { world, client, calls, credential, device } = await retainedKeyWorld()
    const held = Promise.withResolvers<void>()
    const path = { rpc: "/v1/rpc/sessions.archive", view: "/v1/views/prs/abc", attachment: "/v1/attachments/open",
      heartbeat: "/v1/session/heartbeat", chat: "/v1/sessions/s-1/conversation/stream" }[operation]
    let pending: Promise<unknown> = Promise.resolve(), closed = false
    try {
      await client.start(); await until(() => client.connected())
      world.cookie = false; world.holdProof = held.promise
      if (operation === "rpc") pending = client.rpc("sessions.archive", { id: "s-1" })
      else if (operation === "view") pending = client.fetchViewBundle("/v1/views/prs/abc")
      else if (operation === "attachment") pending = client.attachment.attach({ attachmentId: "term", rows: 24, cols: 80, onEvent() {} })
      else if (operation === "heartbeat") pending = client.heartbeat()
      else client.chat.subscribe("s-1", { onLine() {}, onClosed: () => { closed = true } })
      const settled = pending.catch(() => {})
      await until(() => world.proofs === 2)
      let joined = false
      const stopping = client.stop().then(() => { joined = true })
      await settle(); expect(joined).toBe(false)
      held.resolve(); await Promise.all([stopping, settled])
      expect(calls.filter(call => call.path === path)).toHaveLength(1)
      expect(closed).toBe(false)
      expect(credential.remembered()).toEqual(device)
    } finally { held.resolve(); await client.stop() }
  })
}

test("a caller abort while key renewal is held prevents its RPC replay", async () => {
  const { world, client, calls } = await retainedKeyWorld()
  const held = Promise.withResolvers<void>(), abort = new AbortController()
  try {
    await client.start(); await until(() => client.connected())
    world.cookie = false; world.holdProof = held.promise
    const operation = client.rpc("sessions.archive", { id: "s-1" }, abort.signal).catch(error => error)
    await until(() => world.proofs === 2)
    abort.abort(); held.resolve()
    expect(await operation).toBeInstanceOf(DOMException)
    expect(calls.filter(call => call.path === "/v1/rpc/sessions.archive")).toHaveLength(1)
  } finally { held.resolve(); await client.stop() }
})

test("a cancelled chat cannot reopen after a shared key renewal finishes", async () => {
  const { world, client, calls } = await retainedKeyWorld()
  const held = Promise.withResolvers<void>()
  let closed = false
  try {
    await client.start(); await until(() => client.connected())
    world.cookie = false; world.holdProof = held.promise
    const cancel = client.chat.subscribe("s-1", { onLine() {}, onClosed: () => { closed = true } })
    await until(() => world.proofs === 2)
    cancel(); held.resolve(); await until(() => world.verified === 2); await settle()
    expect(calls.filter(call => call.path === "/v1/sessions/s-1/conversation/stream")).toHaveLength(1)
    expect(closed).toBe(false)
  } finally { held.resolve(); await client.stop() }
})

test("an old held board 401 cannot prove or clobber a newer ready stream", async () => {
  const clock = manualTimers({ startsAt: 0, settle })
  let oldBody!: ReadableStreamDefaultController<Uint8Array>, boards = 0, proofs = 0
  const transport = fakeFetch(call => {
    if (call.path !== "/v1/board/stream") return answerEverything(call)
    if (++boards === 1) return new Response(new ReadableStream({ start(controller) { oldBody = controller } }), { status: 401 })
    return new Response(ndjson(boardLines()))
  })
  const client = createPageTendClient({ buildRule: sameBuild, isolatedViews: null, ...timed(clock), fetch: transport.fetch,
    session: { open: async () => ++proofs <= 2 ? { kind: "opened" as const, expiresAt: 3_600_000 } : { kind: "refused" as const } } })
  try {
    await client.start(); await until(() => boards === 1); await settle()
    await client.retry(); await until(() => client.connected())
    expect(proofs).toBe(2)
    oldBody.enqueue(new TextEncoder().encode(JSON.stringify({ error: { code: DEVICE_UNPAIRED_CODE } }))); oldBody.close()
    await settle(); await settle()
    expect(proofs).toBe(2)
    expect(client.getState().status).toBe("ready")
    expect(client.connected()).toBe(true)
  } finally { await client.stop() }
})

test("the chat client names a target program on the existing agentInfo read", async () => {
  const transport = fakeFetch(answerEverything)
  const client = createPageTendClient({ buildRule: sameBuild, isolatedViews: null, ...timed(), fetch: transport.fetch })
  await client.chat.agentInfo?.("sess-one", "opencode")
  const read = transport.calls.find(call => call.path === "/v1/rpc/sessions.agentInfo")
  expect(read?.body === undefined ? undefined : JSON.parse(read.body)).toEqual({ id: "sess-one", program: "opencode" })
})

test("leaving a chat cancels its in-flight catalog request through the HTTP client", async () => {
  let signal: AbortSignal | null | undefined
  const ready = Promise.withResolvers<void>()
  const transport = fakeFetch(answerEverything)
  const client = createPageTendClient({ buildRule: sameBuild, isolatedViews: null, ...timed(), fetch: (input, init) => {
    if (String(input).endsWith("/v1/rpc/sessions.agentInfo")) {
      signal = init?.signal
      ready.resolve()
      return new Promise<Response>((_resolve, reject) => {
        signal?.addEventListener("abort", () => reject(signal?.reason), { once: true })
      })
    }
    return transport.fetch(input, init)
  } })
  const read = new AbortController()
  const pending = client.chat.agentInfo!("sess-one", "opencode", read.signal)
  void pending.catch(() => {})
  await ready.promise
  read.abort()
  expect(signal?.aborted).toBe(true)
  await expect(pending).rejects.toThrow()
})

test("a phone terminal streams daemon output and sends input, size and detach under one private lease", async () => {
  let cancelled = false
  const transport = fakeFetch(call => call.path === "/v1/attachments/open"
    ? new Response(new ReadableStream({
        start(controller) { controller.enqueue(new TextEncoder().encode('{"kind":"chunk","bytes":[104,105]}\n')) },
        cancel() { cancelled = true },
      }))
    : Response.json({}))
  const client = createPageTendClient({ buildRule: sameBuild, isolatedViews: null, ...timed(), fetch: transport.fetch })
  const events: unknown[] = []
  await client.attachment.attach({ attachmentId: "remote-session", rows: 24, cols: 80, onEvent: event => events.push(event) })
  await settle()
  expect(events).toEqual([{ kind: "chunk", bytes: [104, 105] }])
  await client.attachment.write("remote-session", [3, 9, 27])
  await client.attachment.resize("remote-session", 30, 100)
  await client.attachment.detach("remote-session")
  expect(cancelled).toBe(true)
  expect(transport.calls.map(call => call.path)).toEqual([
    "/v1/attachments/open", "/v1/attachments/write", "/v1/attachments/resize", "/v1/attachments/close",
  ])
  const bodies = transport.calls.map(call => JSON.parse(call.body!))
  expect(bodies[0]).toMatchObject({ sessionId: "remote-session", rows: 24, cols: 80 })
  expect(bodies[0].id).not.toBe("remote-session")
  expect(bodies.every(body => body.id === bodies[0].id)).toBe(true)
  expect(transport.calls.every(call => call.credentials === "include")).toBe(true)
})

test("a lease id is 32 hex characters, without randomUUID (the plain-HTTP LAN path)", () => {
  expect(randomLeaseId()).toMatch(/^[a-f0-9]{32}$/)
  expect(randomLeaseId()).not.toBe(randomLeaseId())
})

test("terminal sizes reach the daemon in order during keyboard and orientation changes", async () => {
  let finishFirst!: (response: Response) => void
  const firstResponse = new Promise<Response>(resolve => { finishFirst = resolve })
  const sizes: number[] = []
  const transport = fakeFetch(call => {
    if (call.path.endsWith("/open")) return new Response(ndjson([]))
    if (call.path.endsWith("/resize")) {
      sizes.push(JSON.parse(call.body!).rows)
      if (sizes.length === 1) return firstResponse
    }
    return new Response(null, { status: 204 })
  })
  const client = createPageTendClient({ buildRule: sameBuild, isolatedViews: null, ...timed(), fetch: transport.fetch })
  await client.attachment.attach({ attachmentId: "phone-shell", rows: 24, cols: 80, onEvent() {} })
  const first = client.attachment.resize("phone-shell", 12, 80)
  const next = client.attachment.resize("phone-shell", 20, 100)
  try {
    await settle()
    expect(sizes).toEqual([12])
    finishFirst(new Response(null, { status: 204 }))
    await Promise.all([first, next])
    expect(sizes).toEqual([12, 20])
  } finally {
    finishFirst(new Response(null, { status: 204 }))
    await Promise.all([first, next])
    await client.attachment.detach("phone-shell")
  }
})

const rungs = (clock: { pending: () => number[] }): number[] =>
  clock.pending().filter((ms) => ms <= REOPEN_HEAL_MS)

describe("the session", () => {
  test("machine view source is data for the isolated frame and never the parent loader", async () => {
    const { fetch, calls } = fakeFetch(answerEverything)
    const client = createPageTendClient({ buildRule: sameBuild, ...timed(), fetch, isolatedViews: { frameUrl: "/isolated-view.html", postFrame: () => {} } })
    await expect(client.fetchViewBundle("/v1/views/workers/abc")).rejects.toThrow("isolated frame")
    expect(calls).toEqual([])
    expect(await client.isolatedViews?.fetchBundle("/v1/views/workers/abc")).toBe("export {}")
    expect(calls.map(call => call.path)).toEqual(["/v1/views/workers/abc"])
  })

  test("is proven before the first request and its cookie rides every route", async () => {
    const { fetch, calls } = fakeFetch(answerEverything)
    const session = sessionPort()
    const client = createPageTendClient({ buildRule: sameBuild, isolatedViews: null, ...timed(), session, fetch })

    await client.start()
    await client.rpc("sessions.archive", { id: "s-1" })
    await client.fetchViewBundle("/v1/views/prs/abc")
    client.chat.subscribe("s-1", { onLine: () => {}, onClosed: () => {} })
    await client.gateway.status()
    await settle()

    expect(calls.map((call) => call.path)).toEqual([
      "/v1/board/stream",
      "/v1/rpc/sessions.archive",
      "/v1/views/prs/abc",
      "/v1/sessions/s-1/conversation/stream",
      "/v1/rpc/gateway.status",
    ])
    expect(session.opened).toBe(1)
    for (const call of calls) {
      expect(call.credentials).toBe("include")
      expect(call.headers.authorization).toBeUndefined()
    }
    expect(client.getState().status).toBe("ready")
  })

  test("the live harness's client proves nothing", async () => {
    const { fetch, calls } = fakeFetch(answerEverything)
    const client = createPageTendClient({ buildRule: sameBuild, isolatedViews: null, ...timed(), fetch })
    await client.start()
    await client.rpc("sessions.archive", { id: "s-1" })
    expect(calls.map((call) => call.path)).toEqual(["/v1/board/stream", "/v1/rpc/sessions.archive"])
    expect(calls[1]?.headers.authorization).toBeUndefined()
  })

  test("an ended session is proven again once, quietly, and the call answered", async () => {
    let refusals = 1
    const { fetch, calls } = fakeFetch((call) => {
      if (call.path === "/v1/rpc/sessions.archive" && refusals > 0) {
        refusals -= 1
        return sessionExpired()
      }
      return answerEverything(call)
    })
    const session = sessionPort()
    const client = createPageTendClient({ buildRule: sameBuild, isolatedViews: null, ...timed(), session, fetch })
    await client.start()
    await client.rpc("sessions.archive", { id: "s-1" })
    expect(calls.filter((call) => call.path === "/v1/rpc/sessions.archive")).toHaveLength(2)
    expect(session.opened).toBe(2)
    expect(client.getState().status).toBe("ready")
  })

  test("an ended session renews once before fetching a view bundle again", async () => {
    let bundles = 0
    const { fetch, calls } = fakeFetch((call) => {
      if (call.path === "/v1/views/prs/abc") {
        bundles += 1
        return bundles === 1 ? sessionExpired() : new Response("export const ready = true")
      }
      return answerEverything(call)
    })
    const session = sessionPort()
    const client = createPageTendClient({ buildRule: sameBuild, isolatedViews: null, ...timed(), session, fetch })

    await expect(client.fetchViewBundle("/v1/views/prs/abc")).resolves.toBe(
      "export const ready = true",
    )
    expect(session.opened).toBe(1)
    expect(calls.filter((call) => call.path === "/v1/views/prs/abc")).toHaveLength(2)
  })

  test("a session the daemon will not renew for an unknown device unpairs the client", async () => {
    const { fetch } = fakeFetch((call) =>
      call.path === "/v1/board/stream" ? sessionExpired() : answerEverything(call),
    )
    const session = { open: async () => ({ kind: "unpaired" as const }) }
    const client = createPageTendClient({ buildRule: sameBuild, isolatedViews: null, ...timed(), session, fetch })
    await client.start()
    await settle()
    const state = client.getState()
    expect(state.status).toBe("unavailable")
    if (state.status === "unavailable") expect(state.issue.code).toBe(DEVICE_UNPAIRED_CODE)
  })

  test("the rpc's own headers still ride beside it", async () => {
    const { fetch, calls } = fakeFetch(answerEverything)
    const client = createPageTendClient({ buildRule: sameBuild, isolatedViews: null, ...timed(), session: sessionPort(), fetch })
    await client.rpc("sessions.send", { id: "s-1", body: "hello", delivery: "queue" })
    expect(calls[0]?.headers["content-type"]).toBe("application/json")
    expect(calls[0]?.body).toBe(JSON.stringify({ id: "s-1", body: "hello", delivery: "queue" }))
  })
})

describe("a 401 from the network arm", () => {
  test("on the board stream becomes the device-unpaired state, no retry implied", async () => {
    const { fetch } = fakeFetch(unpaired)
    const client = createPageTendClient({ buildRule: sameBuild, isolatedViews: null, ...timed(), fetch })
    await client.start()
    await settle()
    const state = client.getState()
    expect(state.status).toBe("unavailable")
    if (state.status === "unavailable") {
      expect(state.issue.code).toBe(DEVICE_UNPAIRED_CODE)
      expect(state.issue.message).toBe("This device is not paired with Tend.")
    }
  })

  test("a stream that closes after a revoke lands on device-unpaired without a Retry", async () => {
    let streams = 0
    const { fetch, calls } = fakeFetch((call) => {
      if (call.path !== "/v1/board/stream") return answerEverything(call)
      streams += 1
      return streams === 1 ? new Response(ndjsonEnded(boardLines())) : unpaired()
    })
    const clock = manualTimers({ startsAt: 0, settle })
    let proofs = 0
    const client = createPageTendClient({ buildRule: sameBuild, isolatedViews: null,
      session: { open: async () => ++proofs === 1 ? { kind: "opened" as const, expiresAt: 3_600_000 } : { kind: "unpaired" as const } },
      fetch, ...timed(clock) })
    await client.start()
    await settle()
    expect(client.getState().status).toBe("ready")
    expect(rungs(clock)).toEqual([REOPEN_LADDER_MS[0]])
    await clock.next()
    const state = client.getState()
    expect(state.status).toBe("unavailable")
    if (state.status === "unavailable") {
      expect(state.issue.code).toBe(DEVICE_UNPAIRED_CODE)
    }
    expect(calls.filter((call) => call.path === "/v1/board/stream")).toHaveLength(2)
    expect(rungs(clock)).toEqual([])
  })

  test("a stream that keeps closing climbs the ladder, then reports daemon-unavailable once", async () => {
    const { fetch, calls } = fakeFetch((call) =>
      call.path === "/v1/board/stream"
        ? new Response(ndjsonEnded(boardLines()))
        : answerEverything(call),
    )
    const clock = manualTimers({ startsAt: 0, settle })
    const client = createPageTendClient({ buildRule: sameBuild, isolatedViews: null, session: sessionPort(), fetch, ...timed(clock) })
    const reported: string[] = []
    client.subscribe(() => {
      const state = client.getState()
      if (state.status === "unavailable") reported.push(state.issue.code)
    })
    await client.start()
    await settle()
    const waits: number[] = []
    for (let step = 0; step < REOPEN_LADDER_MS.length; step += 1) {
      const [wait] = rungs(clock)
      if (wait !== undefined) waits.push(wait)
      await clock.next()
    }
    expect(waits).toEqual([...REOPEN_LADDER_MS])
    const state = client.getState()
    expect(state.status).toBe("unavailable")
    if (state.status === "unavailable") {
      expect(state.issue).toEqual({
        code: "daemon-unavailable",
        message: "Tend could not be reached. Reconnecting…",
      })
      expect(state.snapshot).toEqual({
        revision: 1,
        homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] }, tendy: { kind: "none" as const } }, gardens: [],
        stations: [],
        machinePins: [],
      })
    }
    await expect(client.rpc("sessions.archive", { id: "stale-session" })).rejects.toThrow(
      "Tend is reconnecting.",
    )
    expect(
      calls.some((call) => call.path === "/v1/rpc/sessions.archive"),
    ).toBe(false)
    expect(reported).toEqual(["daemon-unavailable"])
    expect(calls.filter((call) => call.path === "/v1/board/stream")).toHaveLength(
      1 + REOPEN_LADDER_MS.length,
    )
    expect(rungs(clock)).toEqual([REOPEN_LADDER_MS.at(-1)!])
    await clock.next()
    expect(calls.filter((call) => call.path === "/v1/board/stream")).toHaveLength(
      2 + REOPEN_LADDER_MS.length,
    )
    expect(reported).toEqual(["daemon-unavailable"])
  })

  test("an unreachable renewal climbs the stream ladder without unpairing the device", async () => {
    const { fetch } = fakeFetch((call) =>
      call.path === "/v1/board/stream" ? sessionExpired() : answerEverything(call),
    )
    const clock = manualTimers({ startsAt: 0, settle })
    const client = createPageTendClient({ buildRule: sameBuild, isolatedViews: null,
      session: { open: async () => ({ kind: "unreachable" as const }) },
      fetch,
      ...timed(clock),
    })

    await client.start()
    await settle()
    for (let step = 0; step < REOPEN_LADDER_MS.length; step += 1) await clock.next()

    const state = client.getState()
    expect(state.status).toBe("unavailable")
    if (state.status === "unavailable") {
      expect(state.issue.code).toBe("daemon-unavailable")
      expect(state.issue.code).not.toBe(DEVICE_UNPAIRED_CODE)
    }
  })

  test("the ladder rides through a five-second daemon gap", async () => {
    let streams = 0
    const { fetch, calls } = fakeFetch((call) => {
      if (call.path !== "/v1/board/stream") return answerEverything(call)
      streams += 1
      if (streams === 1) return new Response(ndjsonEnded(boardLines()))
      if (streams <= 4) throw new TypeError("Failed to fetch")
      return new Response(ndjson(boardLines()))
    })
    const clock = manualTimers({ startsAt: 0, settle })
    const client = createPageTendClient({ buildRule: sameBuild, isolatedViews: null, session: sessionPort(), fetch, ...timed(clock) })
    const reported: string[] = []
    client.subscribe(() => {
      const state = client.getState()
      if (state.status === "unavailable") reported.push(state.issue.code)
    })
    await client.start()
    await settle()
    for (let step = 0; step < 4; step += 1) await clock.next()
    expect(client.getState().status).toBe("ready")
    expect(reported).toEqual([])
    expect(calls.filter((call) => call.path === "/v1/board/stream")).toHaveLength(5)
    expect(rungs(clock)).toEqual([REOPEN_HEAL_MS])
  })

  test("on an rpc rejects as DeviceUnpairedError", async () => {
    const { fetch } = fakeFetch(unpaired)
    const client = createPageTendClient({ buildRule: sameBuild, isolatedViews: null, ...timed(), fetch })
    await expect(client.rpc("sessions.archive", { id: "s-1" })).rejects.toBeInstanceOf(
      DeviceUnpairedError,
    )
  })

  test("with any other body stays a plain daemon-unavailable refusal", async () => {
    const { fetch } = fakeFetch(
      () => new Response("nope", { status: 401 }),
    )
    const clock = manualTimers({ startsAt: 0, settle })
    const client = createPageTendClient({ buildRule: sameBuild, isolatedViews: null, session: sessionPort(), fetch, ...timed(clock) })
    await client.start()
    await settle()
    for (let step = 0; step < REOPEN_LADDER_MS.length; step += 1) await clock.next()
    const state = client.getState()
    expect(state.status).toBe("unavailable")
    if (state.status === "unavailable") {
      expect(state.issue.code).toBe("daemon-unavailable")
    }
  })
})

describe("a proof older than the daemon accepts (LD-10a)", () => {
  const outdatedPort = () => {
    const port = { opened: 0, open: async () => { port.opened += 1; return { kind: "outdated" as const } } }
    return port
  }

  test("at start the client stops on session-proof-outdated: no stream, no retry, no second proof", async () => {
    const { fetch, calls } = fakeFetch(answerEverything)
    const clock = manualTimers({ startsAt: 0, settle })
    const session = outdatedPort()
    const client = createPageTendClient({ buildRule: sameBuild, isolatedViews: null, session, fetch, ...timed(clock) })
    await client.start()
    await settle()
    expect(client.getState()).toMatchObject({
      status: "unavailable",
      issue: { code: SESSION_PROOF_OUTDATED_CODE, message: OUTDATED_SENTENCE },
    })
    await client.retry()
    await settle()
    expect(client.getState()).toMatchObject({ status: "unavailable", issue: { code: SESSION_PROOF_OUTDATED_CODE } })
    expect(calls.filter((call) => call.path === "/v1/board/stream")).toEqual([])
    expect(session.opened).toBe(1)
    expect(rungs(clock)).toEqual([])
  })

  test("a live stream whose renewal is outdated stops there, and a later device-unpaired never forgets the device", async () => {
    let expired = false
    const { fetch, calls } = fakeFetch((call) => {
      if (call.path === "/v1/board/stream") return expired ? sessionExpired() : new Response(ndjsonEnded(boardLines()))
      if (call.path.startsWith("/v1/views/")) return unpaired()
      return answerEverything(call)
    })
    const clock = manualTimers({ startsAt: 0, settle })
    let proofs = 0
    const client = createPageTendClient({ buildRule: sameBuild, isolatedViews: null,
      session: { open: async () => (++proofs === 1 ? { kind: "opened" as const, expiresAt: 3_600_000 } : { kind: "outdated" as const }) },
      fetch,
      ...timed(clock),
    })
    await client.start()
    await settle()
    expect(client.getState().status).toBe("ready")
    expired = true
    await clock.next()
    expect(client.getState()).toMatchObject({ status: "unavailable", issue: { code: SESSION_PROOF_OUTDATED_CODE } })
    const streams = calls.filter((call) => call.path === "/v1/board/stream").length
    await expect(client.rpc("sessions.send", { id: "s-1", body: "hello", delivery: "queue" })).rejects.toThrow(OUTDATED_SENTENCE)
    await expect(client.fetchViewBundle("/v1/views/prs/abc")).rejects.toThrow()
    expect(client.getState()).toMatchObject({ status: "unavailable", issue: { code: SESSION_PROOF_OUTDATED_CODE } })
    expect(rungs(clock)).toEqual([])
    expect(calls.filter((call) => call.path === "/v1/board/stream")).toHaveLength(streams)
  })
})

describe("stream generations", () => {
  test("retry aborts a fetch still waiting for headers", async () => {
    const signals: AbortSignal[] = []
    const client = createPageTendClient({ buildRule: sameBuild, isolatedViews: null,
      ...timed(),
      fetch: async (_path, init) => {
        signals.push(init!.signal!)
        return new Promise<Response>(() => {})
      },
    })
    await client.start()
    await client.retry()
    expect(signals).toHaveLength(2)
    expect(signals[0]!.aborted).toBe(true)
    expect(signals[1]!.aborted).toBe(false)
  })

  test("overlapping resume retries retire the old stream and open only one replacement", async () => {
    let streams = 0
    let cancelled = 0
    const { fetch } = fakeFetch(() => {
      streams += 1
      return new Response(new ReadableStream({
        start(controller) {
          for (const line of boardLines()) controller.enqueue(new TextEncoder().encode(`${JSON.stringify(line)}\n`))
        },
        cancel() { cancelled += 1 },
      }))
    })
    const client = createPageTendClient({ buildRule: sameBuild, isolatedViews: null, fetch, session: sessionPort(), ...timed(manualTimers({ startsAt: 0, settle })) })
    await client.start()
    await settle()
    await Promise.all([client.retry(), client.retry(), client.retry()])
    await settle()
    expect(streams).toBe(2)
    expect(cancelled).toBe(1)
    expect(client.getState().status).toBe("ready")
  })

  test("a truncated board stream reconnects automatically with the last snapshot retained", async () => {
    let streams = 0
    let source!: ReadableStreamDefaultController<Uint8Array>
    const clock = manualTimers({ startsAt: 0, settle })
    const { fetch } = fakeFetch(() => {
      streams += 1
      if (streams > 1) return new Response(ndjson(boardLines()))
      return new Response(new ReadableStream({ start(controller) { source = controller } }))
    })
    const client = createPageTendClient({ buildRule: sameBuild, isolatedViews: null, fetch, session: sessionPort(), ...timed(clock) })
    await client.start()
    for (const line of boardLines()) source.enqueue(new TextEncoder().encode(`${JSON.stringify(line)}\n`))
    await settle()
    source.enqueue(new TextEncoder().encode('{"protocolVersion":1'))
    source.close()
    await settle()
    expect(client.getState().snapshot?.revision).toBe(1)
    await clock.next()
    expect(streams).toBe(2)
    expect(client.getState().status).toBe("ready")
  })

  test("returning to a healthy phone keeps the screen usable while replacement headers are pending", async () => {
    let streams = 0
    let finishOpen!: (response: Response) => void
    const { fetch } = fakeFetch((call) => {
      if (call.path !== "/v1/board/stream") return answerEverything(call)
      streams += 1
      return streams === 1
        ? new Response(ndjson(boardLines()))
        : new Promise<Response>((resolve) => { finishOpen = resolve })
    })
    const clock = manualTimers({ startsAt: 0 })
    const client = createPageTendClient({ buildRule: sameBuild, isolatedViews: null, ...timed(clock), fetch, session: sessionPort() })
    await client.start()
    await settle()
    const states: string[] = []
    const unsubscribe = client.subscribe(() => states.push(client.getState().status))
    const page = new EventTarget() as Document
    Object.defineProperty(page, "visibilityState", { value: "visible" })
    const browser = new EventTarget() as Window
    const stop = installPhoneConnection({
      client, page, browser, heartbeat: async () => {},
      timers: clock.timers,
    })
    try {
      page.dispatchEvent(new Event("visibilitychange"))
      browser.dispatchEvent(new Event("pageshow"))
      browser.dispatchEvent(new Event("online"))
      await settle()
      expect(streams).toBe(2)
      expect(client.getState().status).toBe("ready")
      expect(client.getState().snapshot?.revision).toBe(1)
      expect(states).not.toContain("unavailable")
      finishOpen(new Response(ndjson(boardLines())))
      await settle()
      expect(client.getState().status).toBe("ready")
    } finally { stop(); unsubscribe() }
  })

  test("manual retry from a lost connection keeps the last screen and refuses its verbs", async () => {
    let streams = 0
    const { fetch, calls } = fakeFetch((call) => {
      if (call.path !== "/v1/board/stream") return answerEverything(call)
      streams += 1
      return streams === 1
        ? new Response(ndjsonEnded(boardLines()))
        : new Promise<Response>(() => {})
    })
    const client = createPageTendClient({ buildRule: sameBuild, isolatedViews: null, ...timed(), fetch })

    await client.start()
    await settle()
    expect(client.getState().status).toBe("unavailable")

    await client.retry()
    const retrying = client.getState()
    expect(retrying.status).toBe("unavailable")
    if (retrying.status === "unavailable") {
      expect(retrying.issue.code).toBe("daemon-unavailable")
      expect(retrying.snapshot?.revision).toBe(1)
    }
    await expect(client.rpc("sessions.archive", { id: "stale-session" })).rejects.toThrow(
      "Tend is reconnecting.",
    )
    expect(calls.filter((call) => call.path === "/v1/rpc/sessions.archive")).toHaveLength(0)
  })

  test("a fetch resolved after retry cannot publish its stale snapshot", async () => {
    const pending: Array<(response: Response) => void> = []
    const { fetch } = fakeFetch(
      () => new Promise<Response>((resolve) => pending.push(resolve)),
    )
    const client = createPageTendClient({ buildRule: sameBuild, isolatedViews: null, ...timed(), fetch })

    await client.start()
    expect(pending).toHaveLength(1)
    await client.retry()
    expect(pending).toHaveLength(2)

    pending[0]!(new Response(ndjson(boardLines())))
    await settle()
    expect(client.getState().status).toBe("connecting")
  })
})

describe("the gateway port", () => {
  test("speaks the four socket procedures and hands back the status", async () => {
    const { fetch, calls } = fakeFetch(() => Response.json(gatewayStatus))
    const client = createPageTendClient({ buildRule: sameBuild, isolatedViews: null, ...timed(), session: sessionPort(), fetch })
    expect(await client.gateway.status()).toEqual(gatewayStatus)
    expect(await client.gateway.configure(false)).toEqual(gatewayStatus)
    expect(await client.gateway.pair()).toEqual(gatewayStatus)
    expect(await client.gateway.revoke("dev-1")).toEqual(gatewayStatus)
    expect(calls.map((call) => [call.path, call.body])).toEqual([
      ["/v1/rpc/gateway.status", "{}"],
      ["/v1/rpc/gateway.configure", JSON.stringify({ enabled: false })],
      ["/v1/rpc/devices.pair", "{}"],
      ["/v1/rpc/devices.revoke", JSON.stringify({ id: "dev-1" })],
    ])
  })

  test("refuses a gateway answer outside the shared wire shape", async () => {
    const { fetch } = fakeFetch(() => Response.json({ ...gatewayStatus, extra: true }))
    const client = createPageTendClient({ buildRule: sameBuild, isolatedViews: null, ...timed(), fetch })
    await expect(client.gateway.status()).rejects.toThrow('unknown key "extra"')
  })
})

describe("the page's first appearance", () => {
  test("follows the OS as a preference until told otherwise, and keeps an explicit choice", async () => {
    const { fetch } = fakeFetch(answerEverything)
    const client = createPageTendClient({ buildRule: sameBuild, isolatedViews: null, ...timed(), fetch })
    expect(client.getState().settings?.appearance).toBe("system")
    await client.start()
    await settle()
    expect(client.getState().status).toBe("ready")
    expect(client.getState().settings?.appearance).toBe("system")
    await client.updateSettings({ appearance: "dark", stationsDirectory: "~/.config/tend/stations" })
    expect(client.getState().settings?.appearance).toBe("dark")
  })
})

test("transcript reads negotiate the object codec and retain typed stale-cursor refusals", async () => {
  const { encodeStreamObject, STREAM_OBJECT_CONTENT_TYPE } = await import("../../../protocol/src/stream-objects")
  const value = { epoch: 1, revision: 2, items: [{ role: "user", content: "bounded content ".repeat(8000) }] }
  let body = ""
  for await (const chunk of encodeStreamObject(value, { transferId: () => "renderer-transfer" })) body += new TextDecoder().decode(chunk)
  const transport = fakeFetch(call => {
    if (call.path === "/v1/rpc/sessions.transcript") {
      expect(call.headers.accept).toBe(`application/json, ${STREAM_OBJECT_CONTENT_TYPE}`)
      if (JSON.parse(call.body!).cursor === "stale") return new Response(JSON.stringify({ error: { code: "stale-cursor", message: "Timeline changed." } }), { status: 400 })
      return new Response(body, { headers: { "content-type": STREAM_OBJECT_CONTENT_TYPE } })
    }
    throw new Error(`Unexpected request ${call.path}`)
  })
  const client = createPageTendClient({ buildRule: sameBuild, isolatedViews: null, ...timed(), fetch: transport.fetch })
  expect(await client.chat.transcript("s")).toEqual(value)
  await expect(client.chat.transcript("s", { read: "older", cursor: "stale" })).rejects.toMatchObject({ code: "stale-cursor", message: "Timeline changed." })
})

test("a skew names both builds and which side to update", () => {
  expect(buildSkewSentence("0.0.1-alpha.111+aaaaaaaaaaaa", "0.0.1-alpha.112+bbbbbbbbbbbb")).toBe(
    "This app runs Tend 0.0.1-alpha.111+aaaaaaaaaaaa; the Tend it reached runs 0.0.1-alpha.112+bbbbbbbbbbbb. Update this app, then open it again.")
  expect(buildSkewSentence("0.0.1-alpha.112+aaaaaaaaaaaa", "0.0.1-alpha.111+bbbbbbbbbbbb")).toBe(
    "This app runs Tend 0.0.1-alpha.112+aaaaaaaaaaaa; the Tend it reached runs 0.0.1-alpha.111+bbbbbbbbbbbb. Update Tend there, then open this app again.")
  expect(buildSkewSentence("0.0.1-alpha.112+aaaaaaaaaaaa", "0.0.1-alpha.112+bbbbbbbbbbbb")).toBe(
    "This app runs Tend 0.0.1-alpha.112+aaaaaaaaaaaa; the Tend it reached runs 0.0.1-alpha.112+bbbbbbbbbbbb. Install the same Tend build on both, then open this app again.")
})

describe("a daemon built from other sources of this version", () => {
  const rebuilt = `${TEND_BUILD_VERSION}+ffffffffffff`
  const rebuiltLines = () => [{ ...envelope(0), type: "hello", buildId: rebuilt }, ...boardLines().slice(1)]

  test("is skew to the desktop, whose renderer ships in the daemon's bundle", async () => {
    const { fetch } = fakeFetch(call => call.path === "/v1/board/stream" ? new Response(ndjson(rebuiltLines())) : answerEverything(call))
    const client = createPageTendClient({ isolatedViews: null, buildRule: sameBuild, ...timed(), fetch })
    try {
      await client.start()
      await until(() => client.getState().status === "unavailable")
      expect(client.getState()).toMatchObject({ issue: { code: "daemon-build-skew", message: buildSkewSentence(TEND_BUILD_ID, rebuilt) } })
    } finally { await client.stop() }
  })

  test("is the same Tend to the phone, whose renderer the shell embedded with its own stamp", async () => {
    const { fetch } = fakeFetch(call => call.path === "/v1/board/stream" ? new Response(ndjson(rebuiltLines())) : answerEverything(call))
    const client = createPageTendClient({ isolatedViews: null, buildRule: sameVersion, ...timed(), fetch })
    try {
      await client.start()
      await until(() => client.getState().status === "ready")
      expect(client.connected()).toBe(true)
    } finally { await client.stop() }
  })
})

test("a station held on another machine rejects with the host named", async () => {
  const sentence = '"alpha" is loaded on dev-box. Unload it there (Settings › Machines › Release) before loading it here.'
  const { fetch } = fakeFetch(call => call.path === "/v1/rpc/stations.load"
    ? new Response(JSON.stringify({ error: { code: "station-held-elsewhere", message: sentence } }), { status: 400 })
    : Response.json({}))
  const client = createPageTendClient({ buildRule: sameBuild, isolatedViews: null, ...timed(), fetch })
  const refusal = await client.loadStation({
    requestId: "load-1",
    source: { machine: "local", directory: "/tmp/alpha" },
    destinationName: "alpha",
    operation: { kind: "create" },
  }).then(() => undefined, error => error)
  expect(refusal).toBeInstanceOf(StationHeldElsewhere)
  expect((refusal as StationHeldElsewhere).host).toBe("dev-box")
  expect((refusal as StationHeldElsewhere).message).toBe(sentence)
})

test("a rename another rename moved past rejects with the identity that stands", async () => {
  const current = { identityRevision: 3, displayName: "Theirs", subtitle: null, refs: [{ kind: "pr", id: "#7" }] }
  const { fetch } = fakeFetch(call => call.path === "/v1/rpc/sessions.rename"
    ? new Response(JSON.stringify({ error: { code: "identity-revision-moved", message: "moved", moved: { sessionId: "s1", expected: 2, current } } }), { status: 400 })
    : Response.json({}))
  const client = createPageTendClient({ buildRule: sameBuild, isolatedViews: null, ...timed(), fetch })
  const refusal = await client.sessions.rename("s1", { displayName: "Mine", expectedIdentityRevision: 2 }).then(() => undefined, error => error)
  expect(isIdentityRevisionMoved(refusal)).toBe(true)
  expect((refusal as IdentityRevisionMoved).current).toEqual(current)
})

test("a machine away is transient: its coded refusal, a 500 and a fetch that never arrived; a plain refusal is not", async () => {
  const away = 'The machine "dev-brian" is unreachable.'
  const answers: Record<string, () => Response> = {
    "/v1/rpc/sessions.rename": () => new Response(JSON.stringify({ error: { code: "machine-unavailable", message: away } }), { status: 400 }),
    "/v1/rpc/sessions.move": () => new Response(JSON.stringify({ error: { message: away } }), { status: 500 }),
    "/v1/rpc/sessions.revive": () => new Response(null, { status: 500 }),
    "/v1/rpc/sessions.archive": () => new Response(JSON.stringify({ error: { message: "That name is taken." } }), { status: 400 }),
  }
  const { fetch } = fakeFetch(call => {
    if (call.path === "/v1/rpc/sessions.delete") throw new TypeError("Load failed")
    return answers[call.path]?.() ?? Response.json({})
  })
  const client = createPageTendClient({ buildRule: sameBuild, isolatedViews: null, ...timed(), fetch })
  const failureOf = (work: Promise<unknown>) => work.then(() => undefined, (error: unknown) => error)
  const renamed = await failureOf(client.rpc("sessions.rename", { id: "s", displayName: "x" }))
  expect(isTransientFailure(renamed)).toBe(true)
  expect((renamed as Error).message).toBe(away)
  expect(isTransientFailure(await failureOf(client.rpc("sessions.move", { id: "s", stationId: "station" })))).toBe(true)
  expect(isTransientFailure(await failureOf(client.rpc("sessions.revive", { id: "s", then: "continue" })))).toBe(true)
  expect(isTransientFailure(await failureOf(client.rpc("sessions.delete", { id: "s" })))).toBe(true)
  const archived = await failureOf(client.rpc("sessions.archive", { id: "s" }))
  expect(isTransientFailure(archived)).toBe(false)
  expect((archived as Error).message).toBe("That name is taken.")
})
