import { testRandom } from "../../../apps/daemon/src/test-support/ids"
import { testIds } from "../../../apps/daemon/src/test-support/ids"
import { testClock } from "../../../packages/protocol/src/test-clock"
import { realClock } from "../../../packages/protocol/src/timers"

import { afterAll, beforeAll, expect, test } from "bun:test"

import { startRelay, type Relay } from "../../../apps/relay/relay"
import { routeIdOf, mintRelayKey } from "../../../packages/protocol/src/route-relay-wire"
import { createDaemonRuntime, type DaemonRuntime } from "../../../apps/daemon/src/runtime/daemon-runtime"
import { createPhoneGateway, type GatewayDocument, type PhoneGateway } from "../../../apps/daemon/src/phone/phone-gateway"
import { createRouteLink } from "../../../apps/daemon/src/phone/relay-link"
import { openSealedLine, type SealedLine, type SealSocket } from "../../../apps/daemon/src/phone/seal-client"
import {
  createDeviceCredentialPort,
  createMemoryKeyVault,
  createSessionPort,
  type DeviceStore,
  type StoredDevice,
} from "../../../packages/renderer/src/shell/device-credential"
import type { FetchLike } from "../../../packages/renderer/src/shell/pairing"
import { dialWebSocket } from "../../../apps/daemon/src/phone/relay-link"

const AUDIENCE_HEADER = "tend-line-audience"
const OUTDATED_CODE = "session-proof-outdated"

const INSTALLATION = "abcdefghijklmnopqrstuvwxyz"
const PHONE = "phone-1"
const clock = testClock({ startsAt: Date.parse("2026-09-24T00:00:00.000Z") })

type Route = {
  readonly name: "home" | "A" | "B"
  readonly gateway: PhoneGateway
  readonly stamp: string
  readonly audience: { readonly route: string; readonly fingerprint: string }
  readonly line: SealedLine
}

const memoryStore = (): DeviceStore => {
  let held: StoredDevice | null = null
  return { read: () => held, write: (device) => { held = device } }
}

const vault = createMemoryKeyVault()
const credential = createDeviceCredentialPort({ subtle: crypto.subtle, vault, store: memoryStore(), now: clock.now })
let device: StoredDevice
let relay: Relay
let runtime: DaemonRuntime
const lines: SealedLine[] = []
let home: Route
let machineA: Route
let machineB: Route

const eventually = async (ready: () => boolean): Promise<void> => {
  while (!ready()) {
    await Bun.sleep(10)
  }
}

const routesNamed = (name: string) => ({
  health: () => Response.json({ status: "ready" }),
  wire: async (_request: Request, pathname: string, phone: { readonly deviceId: string }) =>
    Response.json({ route: name, pathname, deviceId: phone.deviceId }),
})

const doorOver = (line: SealedLine, stamp: string): FetchLike => async (path, init) => {
  const carried = await line.fetch(path, {
    method: init?.method ?? "GET",
    headers: Object.fromEntries(new Headers(init?.headers)),
    ...(typeof init?.body === "string" ? { body: init.body } : {}),
  })
  const headers = new Headers(carried.headers)
  headers.set(AUDIENCE_HEADER, stamp)
  return new Response(carried.body, { status: carried.status, headers })
}

const nonceFrom = async (line: SealedLine): Promise<string> => {
  const answer = await line.fetch("/v1/session/nonce")
  expect(answer.status).toBe(200)
  return ((await answer.json()) as { nonce: string }).nonce
}

const offer = (line: SealedLine, proof: unknown) =>
  line.fetch("/v1/session", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ deviceId: PHONE, proof }),
  })

const codeOf = async (answer: Response): Promise<string | undefined> =>
  ((await answer.json()) as { error?: { code?: string } }).error?.code

beforeAll(async () => {
  runtime = createDaemonRuntime()
  const enrolment = await credential.enrol()
  device = await enrolment.remember(PHONE, { fingerprint: "a".repeat(32) })
  const grant = {
    id: PHONE,
    name: "The phone",
    credential: { kind: "publicKey" as const, jwk: enrolment.publicKey! },
    pairedAt: new Date(clock.now()).toISOString(),
  }
  relay = startRelay({ hostname: "127.0.0.1", port: 0, clock: realClock, random: (count) => crypto.getRandomValues(new Uint8Array(count)), subtle: crypto.subtle, build: "test", publicUrl: null, wait: Bun.sleep, report: () => {} })
  const relayUrl = `ws://127.0.0.1:${relay.port}/hosts`

  const start = async (name: Route["name"]): Promise<Route> => {
    const scope = runtime.scope("services")
    const isHome = name === "home"
    const relayKey = isHome ? await mintRelayKey(crypto.subtle) : undefined
    const machineKey = isHome ? undefined : await mintRelayKey(crypto.subtle)
    const route = isHome
      ? await routeIdOf(crypto.subtle, relayKey!.publicJwk)
      : await routeIdOf(crypto.subtle, machineKey!.publicJwk)
    let document: GatewayDocument = {
      enabled: true,
      port: 7420,
      devices: [grant],
      ...(isHome ? { home: { id: INSTALLATION }, relayKey } : {}),
    }
    const gateway = await createPhoneGateway({ subtle: crypto.subtle, lan: "on", now: clock.now, random: testRandom(0), randomId: testIds(0), timers: clock.timers,
      scope,
      placement: "relay-only",
      document: { load: async () => document, save: async (next) => { document = next } },
      ...(isHome ? { relay: { onRelayConnected: () => {}, timers: clock.timers, log: { info: () => {} }, url: relayUrl, dial: dialWebSocket } } : { machineRoute: route }),
    })
    await gateway.open(routesNamed(name))
    if (isHome) {
      await eventually(() => gateway.status().away?.state === "connected")
    } else {
      const link = createRouteLink({ dial: dialWebSocket, log: { info: () => {} },  subtle: crypto.subtle, timers: clock.timers, now: clock.now,
        scope,
        relayUrl,
        key: machineKey!,
        route,
        endpointKind: "machine",
        onRelayConnected: () => {},
        openSealedPipe: gateway.openSealedPipe,
      })
      link.connect()
      await eventually(() => link.status().state === "connected")
    }
    const fingerprint = gateway.status().fingerprint!
    const line = await openSealedLine({ timers: clock.timers,
      socket: new WebSocket(`ws://127.0.0.1:${relay.port}/r/${route}/pipe`) as unknown as SealSocket,
      fingerprint,
      handshakeTimeoutMs: 2_000,
    })
    lines.push(line)
    const audience = { route: isHome ? "home" : route, fingerprint }
    return { name, gateway, line, audience, stamp: `${audience.route}.${fingerprint}` }
  }
  home = await start("home")
  machineA = await start("A")
  machineB = await start("B")
})

afterAll(async () => {
  for (const line of lines) line.close()
  await runtime?.dispose()
  await relay?.stop()
})

test("three routes, three seals, one phone key", () => {
  const pins = new Set([home, machineA, machineB].map((route) => route.audience.fingerprint))
  expect(pins.size).toBe(3)
})

test("a proof opens only the route it names: the home's and A's are refused by B and by the home, and each opens its own", async () => {
  const routes = [home, machineA, machineB]
  for (const target of routes) {
    for (const named of routes) {
      const nonce = await nonceFrom(target.line)
      const proof = await credential.prove(device, { nonce, audience: named.audience })
      const answer = await offer(target.line, proof)
      if (named === target) {
        expect({ target: target.name, named: named.name, status: answer.status }).toEqual({ target: target.name, named: named.name, status: 200 })
      } else {
        expect({ target: target.name, named: named.name, status: answer.status }).toEqual({ target: target.name, named: named.name, status: 403 })
        expect(await codeOf(answer)).toBe("session-refused")
      }
    }
  }
})

test("a route's name with another route's seal, or another route's name with this seal, opens nothing", async () => {
  const routes = [home, machineA, machineB]
  for (const target of routes) {
    for (const other of routes.filter((route) => route !== target)) {
      for (const audience of [
        { route: target.audience.route, fingerprint: other.audience.fingerprint },
        { route: other.audience.route, fingerprint: target.audience.fingerprint },
      ]) {
        const proof = await credential.prove(device, { nonce: await nonceFrom(target.line), audience })
        const answer = await offer(target.line, proof)
        expect({ target: target.name, audience, status: answer.status }).toEqual({ target: target.name, audience, status: 403 })
        expect(await codeOf(answer)).toBe("session-refused")
      }
    }
  }
})

test("the page's own session port opens each route through the door that pinned it", async () => {
  for (const route of [home, machineA, machineB]) {
    const fetch = doorOver(route.line, route.stamp)
    const opened = await createSessionPort({ fetch, credential, device }).open()
    expect({ route: route.name, kind: opened.kind }).toEqual({ route: route.name, kind: "opened" })
  }
})

test("the honest app on B's line signs for B, so a home nonce B's gateway relays opens nothing at home", async () => {
  const relayedByB: FetchLike = async (path, init) => {
    const toHome = doorOver(home.line, machineB.stamp)
    return toHome(path, init)
  }
  const outcome = await createSessionPort({ fetch: relayedByB, credential, device }).open()
  expect(outcome).toEqual({ kind: "refused" })
})

test("a door too old to name an audience: the page signs nothing, says the app is out of date, and keeps its key", async () => {
  const sent: string[] = []
  const oldDoor: FetchLike = async (path, init) => {
    sent.push(path)
    const carried = await machineA.line.fetch(path, {
      method: init?.method ?? "GET",
      headers: Object.fromEntries(new Headers(init?.headers)),
      ...(typeof init?.body === "string" ? { body: init.body } : {}),
    })
    return new Response(carried.body, { status: carried.status, headers: carried.headers })
  }
  expect(await createSessionPort({ fetch: oldDoor, credential, device }).open()).toEqual({ kind: "outdated" })
  expect(sent).toEqual(["/v1/session/nonce"])
  expect(credential.remembered()).toEqual(device)
  expect(await vault.load(PHONE)).not.toBeNull()
})

test("a version 1 proof is refused as outdated on every route, and the phone keeps its key", async () => {
  const pair = await vault.load(PHONE)
  for (const route of [home, machineA, machineB]) {
    const nonce = await nonceFrom(route.line)
    const ts = clock.now()
    const signature = Buffer.from(
      await crypto.subtle.sign(
        { name: "ECDSA", hash: "SHA-256" },
        pair!.privateKey,
        new TextEncoder().encode(`${nonce}.${PHONE}.${ts}`),
      ),
    ).toString("base64url")
    const answer = await offer(route.line, { kind: "signature", nonce, ts, signature })
    expect({ route: route.name, status: answer.status }).toEqual({ route: route.name, status: 426 })
    expect(await codeOf(answer)).toBe(OUTDATED_CODE)
    const again = await createSessionPort({ fetch: doorOver(route.line, route.stamp), credential, device }).open()
    expect({ route: route.name, kind: again.kind }).toEqual({ route: route.name, kind: "opened" })
  }
  expect(credential.remembered()).toEqual(device)
})
