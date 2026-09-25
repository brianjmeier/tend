/**
 * D038 as amended by LD-10a: a phone keeps ONE device key, and every session
 * proof it signs names its audience — the route (the home, or a machine's
 * route id) and that route's seal fingerprint, both taken from the door that
 * pinned the line. Each gateway opens a session only for a proof naming its
 * own route and its own seal, so a proof made for one route opens no other,
 * not even through a nonce one gateway relays from another. A proof from
 * before the audience existed (version 1) is refused as outdated everywhere,
 * and the phone keeps its key. A device secret names no audience, so it
 * opens the home's doors and no machine's.
 *
 * What this suite does NOT prove, and why D038's gate stays closed: every
 * route's page shares one browser origin and the one key in it, and each
 * gateway serves that page's scripts. The page here is the honest app. A
 * machine that serves its own script instead can sign for any route, and
 * the proof it makes is a genuine proof for that route (see D038's
 * amendment in docs/decisions.md).
 *
 * Everything is real except the one edge the native shell owns: a relay,
 * three gateways (the home and machines A and B, each with its own seal
 * key), their sealed lines, the page's credential and session port over
 * real WebCrypto. The door in front of each line is played here the way
 * `native/tend-shell/src/connection/proxy.rs` plays it: every answer is
 * stamped with the audience of the line that carried it, and whatever the
 * gateway said about its audience is dropped.
 */

import { afterAll, beforeAll, expect, test } from "bun:test"

import { startRelay, type Relay } from "../../../apps/relay/relay"
import { createMemoryHomeFenceStore } from "../../../apps/relay/home-fence"
import { createMemoryMachineFenceRegistry } from "../../../apps/relay/machine-fence"
import { sha256Hex } from "../../../packages/protocol/src/frames"
import { createDaemonRuntime, type DaemonRuntime } from "../../../apps/daemon/src/runtime/daemon-runtime"
import { createPhoneGateway, type GatewayDocument, type PhoneGateway } from "../../../apps/daemon/src/phone/phone-gateway"
import { createMachineLink } from "../../../apps/daemon/src/phone/relay-link"
import { digestSecret } from "../../../apps/daemon/src/phone/device-sessions"
import { openSealedLine, type SealedLine, type SealSocket } from "../../../apps/daemon/src/phone/seal-client"
import {
  createDeviceCredentialPort,
  createMemoryKeyVault,
  createSessionPort,
  type DeviceStore,
  type StoredDevice,
} from "../../../packages/renderer/src/shell/device-credential"
import type { FetchLike } from "../../../packages/renderer/src/shell/pairing"

/* The door's word and the gateway's refusal, spelled out rather than
   imported: this suite is the contract they are held to. */
const AUDIENCE_HEADER = "tend-line-audience"
const OUTDATED_CODE = "session-proof-outdated"

const INSTALLATION = "abcdefghijklmnopqrstuvwxyz"
const ROUTE_A = "cdefghijklmnopqrstuvwxyzab"
const ROUTE_B = "defghijklmnopqrstuvwxyzabc"
const PHONE = "phone-1"
/* A LAN browser's phone: plain http has no WebCrypto, so it holds a secret. */
const LAN_PHONE = "lan-phone"
const LAN_SECRET = "5".repeat(48)

type Route = {
  readonly name: "home" | "A" | "B"
  readonly gateway: PhoneGateway
  /** What the door stamps: `<route>.<seal fingerprint>`. */
  readonly stamp: string
  readonly audience: { readonly route: string; readonly fingerprint: string }
  readonly line: SealedLine
}

const memoryStore = (): DeviceStore => {
  let held: StoredDevice | null = null
  return { read: () => held, write: (device) => { held = device } }
}

const vault = createMemoryKeyVault()
const credential = createDeviceCredentialPort({ subtle: crypto.subtle, vault, store: memoryStore() })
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

/** The routes behind every door: they answer as the phone the door resolved. */
const routesNamed = (name: string) => ({
  health: () => Response.json({ status: "ready" }),
  wire: async (_request: Request, pathname: string, phone: { readonly deviceId: string }) =>
    Response.json({ route: name, pathname, deviceId: phone.deviceId }),
})

/** The native door's half, over one pinned line. */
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
  device = await enrolment.remember(PHONE, undefined)
  const grant = {
    id: PHONE,
    name: "The phone",
    credential: { kind: "publicKey" as const, jwk: enrolment.publicKey! },
    pairedAt: "2026-09-24T00:00:00.000Z",
  }
  const lanGrant = {
    id: LAN_PHONE,
    name: "The LAN phone",
    credential: { kind: "secret" as const, digest: digestSecret(LAN_SECRET) },
    pairedAt: "2026-09-24T00:00:00.000Z",
  }
  const fences = createMemoryMachineFenceRegistry()
  const secrets: Record<string, string> = { [ROUTE_A]: "2".repeat(64), [ROUTE_B]: "3".repeat(64) }
  for (const [route, secret] of Object.entries(secrets)) {
    await fences.enroll({ installationId: INSTALLATION, machineRouteId: route, generation: 0, secretDigest: await sha256Hex(secret) })
  }
  /* A shared relay serves machine doors only with durable home ownership
     and machine enrollment fences. Without either, the current relay
     correctly refuses machine-auth before this audience proof can start. */
  relay = startRelay({ hostname: "127.0.0.1", port: 0,
    homeFences: createMemoryHomeFenceStore(), machineFences: fences, machineEnrollment: fences })
  const relayUrl = `ws://127.0.0.1:${relay.port}/hosts`

  const start = async (name: Route["name"], route?: string): Promise<Route> => {
    const scope = runtime.scope("services")
    let document: GatewayDocument = {
      enabled: true,
      port: 7420,
      devices: [grant, lanGrant],
      ...(route === undefined ? { home: { id: INSTALLATION, secret: "e".repeat(64) } } : {}),
    }
    const gateway = await createPhoneGateway({
      scope,
      placement: "relay-only",
      document: { load: async () => document, save: async (next) => { document = next } },
      ...(route === undefined ? { relay: { url: relayUrl } } : { machineRoute: route }),
    })
    await gateway.open(routesNamed(name))
    if (route === undefined) {
      await eventually(() => gateway.status().away?.state === "connected")
    } else {
      const link = createMachineLink({
        scope,
        relayUrl,
        identity: { installationId: INSTALLATION, machineRouteId: route, generation: 0, secret: secrets[route]! },
        answer: gateway.answerFromAway,
        openSealedPipe: gateway.openSealedPipe,
      })
      link.connect()
      await eventually(() => link.status().state === "connected")
    }
    const fingerprint = gateway.status().fingerprint!
    const path = route === undefined ? `h/${INSTALLATION}` : `i/${INSTALLATION}/m/${route}`
    const line = await openSealedLine({
      socket: new WebSocket(`ws://127.0.0.1:${relay.port}/${path}/pipe`) as unknown as SealSocket,
      fingerprint,
      handshakeTimeoutMs: 2_000,
    })
    lines.push(line)
    const audience = { route: route ?? "home", fingerprint }
    return { name, gateway, line, audience, stamp: `${audience.route}.${fingerprint}` }
  }
  home = await start("home")
  machineA = await start("A", ROUTE_A)
  machineB = await start("B", ROUTE_B)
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
  /* The page is the app's own code; only B's answers are hostile: B hands
     the page a nonce it fetched from the home over its own line, then
     carries the proof home. The door names B, so the proof names B, and the
     home will not open it. This holds only while the code that signs is
     not B's own — a script B serves signs whatever audience it likes. */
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
    const ts = Date.now()
    const signature = Buffer.from(
      await crypto.subtle.sign(
        { name: "ECDSA", hash: "SHA-256" },
        pair!.privateKey,
        new TextEncoder().encode(`${nonce}.${PHONE}.${ts}`),
      ),
    ).toString("base64url")
    const answer = await offer(route.line, { kind: "signature", nonce, ts, signature })
    /* 426, not 401 or 403: a page from before the audience reads it as a
       dropped line, never as an unpaired device, so it forgets nothing. */
    expect({ route: route.name, status: answer.status }).toEqual({ route: route.name, status: 426 })
    expect(await codeOf(answer)).toBe(OUTDATED_CODE)
    const again = await createSessionPort({ fetch: doorOver(route.line, route.stamp), credential, device }).open()
    expect({ route: route.name, kind: again.kind }).toEqual({ route: route.name, kind: "opened" })
  }
  expect(credential.remembered()).toEqual(device)
})

test("a device secret opens the home's route and no machine's, as a proof or as a bearer", async () => {
  for (const route of [home, machineA, machineB]) {
    const session = await route.line.fetch("/v1/session", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ deviceId: LAN_PHONE, proof: { kind: "secret", secret: LAN_SECRET } }),
    })
    const bearer = await route.line.fetch("/v1/rpc/anything", { headers: { authorization: `Bearer ${LAN_SECRET}` } })
    if (route === home) {
      expect({ route: route.name, session: session.status, bearer: bearer.status }).toEqual({ route: "home", session: 200, bearer: 200 })
      expect(await bearer.json()).toMatchObject({ route: "home", deviceId: LAN_PHONE })
    } else {
      expect({ route: route.name, session: session.status, bearer: bearer.status }).toEqual({ route: route.name, session: 403, bearer: 401 })
      expect(await codeOf(session)).toBe("session-refused")
      expect(await codeOf(bearer)).toBe("device-unpaired")
    }
  }
})
