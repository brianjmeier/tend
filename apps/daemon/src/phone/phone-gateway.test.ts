import { isHomeId, mintInstallationId } from "../../../../packages/protocol/src/home-id"
import { realClock } from "../runtime/timers"
import { testRandom } from "../test-support/ids"
import { testIds } from "../test-support/ids"
import { testClock } from "../../../../packages/protocol/src/test-clock"
import { afterAll as removeTemporaryDirectoriesAfterAll } from "bun:test"
import { rm as removeTemporaryDirectory } from "node:fs/promises"

const createdTemporaryDirectories: string[] = []
const mkdtemp = async (prefix: string): Promise<string> => {
  const directory = await createTemporaryDirectory(prefix)
  createdTemporaryDirectories.push(directory)
  return directory
}

import { afterEach } from "bun:test"
import { createDaemonRuntime } from "../runtime/daemon-runtime"
import { describe, expect, test } from "bun:test"
import { mkdtemp as createTemporaryDirectory, readFile, rm, stat, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"

import type { LinkSocket } from "./relay-link"
import { mintSealKey, sealFingerprint } from "./seal"
import { openSealedLine } from "./seal-client"
import { SEAL_ADMISSION_DEADLINE_MS, SEAL_SILENT_CODE, SEALED_DOOR_LIMITS } from "./sealed-door"
import { sealedSocketPair } from "../test-support/sealed-sockets"
import { mintRelayKey, routeIdOf } from "../../../../packages/protocol/src/route-relay-wire"
import { gatewayBusyBody, GATEWAY_BUSY_STATUS, pairingProofMessage, SESSION_PROOF_STALE_CODE, SESSION_REFUSED_CODE, sessionProofMessage, type LineAudience } from "../../../../packages/protocol/src/phone-gateway-wire"

import {
  createPhoneGateway,
  gatewayDocumentAt,
  createLivePairingCode,
  DEFAULT_GATEWAY_PORT,
  decodeGatewayDocument,
  decodeRelayUrl,
  discoverGatewayAddresses,
  encodeGatewayDocument,
  explicitBindAddress,
  grantSnapshotOf,
  type GatewayDocument,
  type ArmListen,
  type ArmRoutes,
  LAST_SEEN_WRITE_INTERVAL_MS,
  mintPairingCode,
  normalizePairingCode,
  PAIRING_CODE_ALPHABET,
  PAIRING_CODE_MAX_ATTEMPTS,
  PAIRING_CODE_TTL_MS,
  parseGatewayDocument,
} from "./phone-gateway"
import { dialWebSocket } from "./relay-link"

const fixedRandom = (fill: number) => (bytes: number) =>
  new Uint8Array(bytes).fill(fill)

const countingSubtle = (): { subtle: SubtleCrypto; generateKeys: () => number } => {
  let generateKeys = 0
  const base = crypto.subtle
  const subtle = new Proxy(base, {
    get: (target, property, receiver) => {
      if (property === "generateKey") {
        return (...args: Parameters<typeof base.generateKey>) => {
          generateKeys += 1
          return base.generateKey(...args)
        }
      }
      const value = Reflect.get(target, property, receiver)
      return typeof value === "function" ? value.bind(target) : value
    },
  })
  return { subtle, generateKeys: () => generateKeys }
}

const TEST_SEAL = await mintSealKey(crypto.subtle)
const TEST_RELAY_KEY = await mintRelayKey(crypto.subtle)

const TEST_JWK: JsonWebKey = {
  kty: "EC",
  crv: "P-256",
  x: "f83OJ3D2xF4rHf4f4xQx8anQ2hQZrSG7Vg1wA1pM4uE",
  y: "x_FEzRu9KQ4Tqj6lCfYFNqcQEFXqQ-PeYnDYdx5KkqA",
}

const deviceKey = async () => {
  const pair = await crypto.subtle.generateKey(
    { name: "ECDSA", namedCurve: "P-256" },
    false,
    ["sign", "verify"],
  )
  const exported = await crypto.subtle.exportKey("jwk", pair.publicKey)
  const publicKey: JsonWebKey = { kty: "EC", crv: "P-256", x: exported.x, y: exported.y }
  const sign = async (nonce: string, deviceId: string, ts: number, audience: LineAudience) => ({
    kind: "signature",
    version: 2,
    nonce,
    ts,
    route: audience.route,
    fingerprint: audience.fingerprint,
    signature: Buffer.from(
      await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, pair.privateKey, new TextEncoder().encode(sessionProofMessage(nonce, deviceId, ts, audience))),
    ).toString("base64url"),
  })
  return { publicKey, sign }
}

const openSession = async (
  gateway: Awaited<ReturnType<typeof createPhoneGateway>>,
  deviceId: string,
  key: Awaited<ReturnType<typeof deviceKey>>,
  at = 0,
): Promise<string> => {
  const fingerprint = gateway.status().fingerprint!
  const nonceAnswer = await gateway.answerFromAway(new Request("http://home/v1/session/nonce"))
  const { nonce } = (await nonceAnswer.json()) as { nonce: string }
  const opened = await gateway.answerFromAway(
    new Request("http://home/v1/session", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ deviceId, proof: await key.sign(nonce, deviceId, at, { route: "home", fingerprint }) }),
    }),
  )
  expect(opened.status).toBe(200)
  return opened.headers.get("set-cookie")?.split(";")[0] ?? ""
}

describe("codes", () => {
  test("a pairing code is XXXX-XXXX over the unambiguous alphabet", () => {
    const code = mintPairingCode(testRandom(0))
    expect(code).toMatch(/^[A-Z2-9]{4}-[A-Z2-9]{4}$/)
    for (const letter of code.replace("-", "")) {
      expect(PAIRING_CODE_ALPHABET).toContain(letter)
    }
    expect(PAIRING_CODE_ALPHABET).not.toMatch(/[01OIL]/)
  })

  test("bytes past the rejection line are skipped, never folded", () => {
    let calls = 0
    const random = (bytes: number) =>
      calls++ === 0 ? new Uint8Array(bytes).fill(255) : new Uint8Array(bytes).fill(3)
    expect(mintPairingCode(random)).toBe("DDDD-DDDD")
  })

  test("a typed code is read case-folded, without its dash or spaces", () => {
    expect(normalizePairingCode(" 7kq4 - m2xd ")).toBe("7KQ4M2XD")
  })
})

describe("the pairing desk", () => {
  test("a minted code pairs once, then is gone", () => {
    const desk = createLivePairingCode({ now: () => 1_000, random: fixedRandom(3) })
    expect(desk.current()).toBeNull()
    const { code, expiresAt } = desk.mint()
    expect(code).toBe("DDDD-DDDD")
    expect(expiresAt).toBe(new Date(1_000 + PAIRING_CODE_TTL_MS).toISOString())
    expect(desk.attempt("dddd dddd")).toBe("paired")
    expect(desk.current()).toBeNull()
    expect(desk.attempt("DDDD-DDDD")).toBe("refused")
  })

  test("five wrong guesses burn the desk until a new code is minted", () => {
    const desk = createLivePairingCode({ now: testClock({ startsAt: 0 }).now, random: fixedRandom(3) })
    desk.mint()
    for (let guess = 1; guess < PAIRING_CODE_MAX_ATTEMPTS; guess += 1) {
      expect(desk.attempt("AAAA-AAAA")).toBe("refused")
    }
    expect(desk.attempt("AAAA-AAAA")).toBe("burnt")
    expect(desk.current()).toBeNull()
    expect(desk.attempt("DDDD-DDDD")).toBe("burnt")
    desk.mint()
    expect(desk.attempt("DDDD-DDDD")).toBe("paired")
  })

  test("a code dies at ten minutes", () => {
    let clock = 0
    const desk = createLivePairingCode({ now: () => clock, random: fixedRandom(3) })
    desk.mint()
    clock = PAIRING_CODE_TTL_MS - 1
    expect(desk.current()).not.toBeNull()
    clock = PAIRING_CODE_TTL_MS
    expect(desk.current()).toBeNull()
    expect(desk.attempt("DDDD-DDDD")).toBe("refused")
  })
})

describe("the document", () => {
  test("encodes the validated phone grants as one canonical private snapshot", () => {
    const publicKey = {
      kty: "EC",
      crv: "P-256",
      x: "f83OJ3D2xF4rHf4f4xQx8anQ2hQZrSG7Vg1wA1pM4uE",
      y: "x_FEzRu9KQ4Tqj6lCfYFNqcQEFXqQ-PeYnDYdx5KkqA",
    }
    const decoded = decodeGatewayDocument({
      enabled: true,
      port: 7420,
      devices: [{
        id: "phone-key",
        name: "Brian's phone",
        credential: { kind: "publicKey", jwk: publicKey },
        pairedAt: "2026-09-01T00:00:00.000Z",
        privateKey: "must-not-cross",
      }],
      home: { id: "a".repeat(26) },
      untrusted: "must-not-cross",
    })

    const encoded = encodeGatewayDocument(decoded)
    expect(encoded.endsWith("\n")).toBe(true)
    expect(JSON.parse(encoded)).toEqual(decoded)
    expect(encoded).not.toContain("must-not-cross")
    expect(encodeGatewayDocument(parseGatewayDocument(encoded))).toBe(encoded)
  })

  test("a document that is not one refuses to load; within one, a bad device is dropped", () => {
    expect(() => parseGatewayDocument("not json")).toThrow(/gateway.json/)
    expect(() => parseGatewayDocument("[]")).toThrow(/gateway.json/)
    expect(() => decodeGatewayDocument(null)).toThrow(/gateway.json/)
    const decoded = decodeGatewayDocument({
      enabled: true,
      port: 70000,
      devices: [
        { id: "a", name: "phone", credential: { kind: "publicKey", jwk: TEST_JWK }, pairedAt: "2026-08-29T00:00:00.000Z" },
        { id: "b", name: "bad", credential: { kind: "publicKey", jwk: { kty: "RSA" } }, pairedAt: "2026-08-29T00:00:00.000Z" },
        { id: "", name: "bad", credential: { kind: "publicKey", jwk: TEST_JWK }, pairedAt: "2026-08-29T00:00:00.000Z" },
        "junk",
      ],
    })
    expect(decoded.enabled).toBe(true)
    expect(decoded.port).toBe(DEFAULT_GATEWAY_PORT)
    expect(decoded.devices.map((device) => device.id)).toEqual(["a"])
    expect(decodeGatewayDocument({ enabled: true, port: 7420, devices: [], grantRevision: 7 }).grantRevision).toBe(7)
    expect(() => decodeGatewayDocument({ enabled: true, port: 7420, devices: [], grantRevision: -1 })).toThrow(/grant revision/)
    expect(() => parseGatewayDocument(JSON.stringify({ enabled: true, port: 7420, devices: [], grantRevision: -1 }))).toThrow(/grant revision/)
  })

  test("an unreadable gateway.json refuses to boot loudly and is left as it was, never re-minted", async () => {
    const directory = await mkdtemp(join(tmpdir(), "tend-gateway-unreadable-"))
    try {
      await writeFile(join(directory, "gateway.json"), "{ truncated")
      const file = gatewayDocumentAt(directory)
      await expect(file.load()).rejects.toThrow(/gateway.json/)
      await expect(createPhoneGateway({ subtle: crypto.subtle, lan: "on", now: testClock({ startsAt: 0 }).now, random: testRandom(0), randomId: testIds(0), timers: testClock({ startsAt: 0 }).timers, scope: fixtureScope(), placement: "relay-only", document: file }))
        .rejects.toThrow(/gateway.json/)
      expect(await readFile(join(directory, "gateway.json"), "utf8")).toBe("{ truncated")
    } finally {
      await rm(directory, { recursive: true, force: true })
    }
  })

  test("a saved grant revision that is present but malformed refuses load instead of restarting the count", async () => {
    const directory = await mkdtemp(join(tmpdir(), "tend-gateway-revision-"))
    try {
      await writeFile(join(directory, "gateway.json"), JSON.stringify({ enabled: true, port: 7420, devices: [], grantRevision: -1 }))
      await expect(gatewayDocumentAt(directory).load()).rejects.toThrow(/grant revision/)
    } finally {
      await rm(directory, { recursive: true, force: true })
    }
  })

  test("the store writes 0600, whole, and reads back what it wrote", async () => {
    const directory = await mkdtemp(join(tmpdir(), "tend-gateway-"))
    const store = gatewayDocumentAt(directory)
    expect(await store.load()).toEqual({ enabled: false, port: DEFAULT_GATEWAY_PORT, devices: [] })
    await store.save({ enabled: true, port: 7421, devices: [] })
    const mode = (await stat(join(directory, "gateway.json"))).mode & 0o777
    expect(mode).toBe(0o600)
    expect(await store.load()).toEqual({ enabled: true, port: 7421, devices: [] })
  })

  test("an existing gateway.json with a home secret loads and never writes the secret back", async () => {
    const directory = await mkdtemp(join(tmpdir(), "tend-gateway-secret-"))
    const homeId = "a".repeat(26)
    await writeFile(join(directory, "gateway.json"), JSON.stringify({
      enabled: false,
      port: DEFAULT_GATEWAY_PORT,
      devices: [],
      home: { id: homeId, secret: "s".repeat(64) },
      seal: TEST_SEAL,
    }))
    const gateway = await createPhoneGateway({ subtle: crypto.subtle, lan: "on", now: testClock({ startsAt: 0 }).now, random: testRandom(0), randomId: testIds(0), timers: testClock({ startsAt: 0 }).timers,
      scope: fixtureScope(),
      document: gatewayDocumentAt(directory),
      addresses: () => [{ kind: "lan", address: "192.168.0.217" }],
      listen: fakeSockets().listen,
    })
    expect(gateway.home()).toEqual({ id: homeId })
    await gateway.open(fakeRoutes())
    await gateway.setEnabled(true)
    await gateway.stop()
    const saved = await readFile(join(directory, "gateway.json"), "utf8")
    expect(saved).not.toContain("secret")
    expect(JSON.parse(saved).home).toEqual({ id: homeId })
  })
})

describe("addresses", () => {
  test("the overlay address comes first; loopback and link-local never", () => {
    expect(
      discoverGatewayAddresses({
        lo0: [{ family: "IPv4", internal: true, address: "127.0.0.1" }],
        en0: [
          { family: "IPv6", internal: false, address: "fe80::1" },
          { family: "IPv4", internal: false, address: "192.168.0.217" },
        ],
        awdl0: [{ family: "IPv4", internal: false, address: "169.254.10.2" }],
        utun4: [{ family: 4, internal: false, address: "100.101.102.103" }],
      }),
    ).toEqual([
      { kind: "tailscale", address: "100.101.102.103" },
      { kind: "lan", address: "192.168.0.217" },
    ])
    expect(discoverGatewayAddresses({})).toEqual([])
  })
})

describe("an explicit bind", () => {
  test("names one address, never the wildcard", async () => {
    expect(explicitBindAddress(undefined)).toBeUndefined()
    expect(explicitBindAddress("  ")).toBeUndefined()
    expect(explicitBindAddress(" 127.0.0.1 ")).toBe("127.0.0.1")
    expect(() => explicitBindAddress("0.0.0.0")).toThrow(/never every address/)
    const directory = await mkdtemp(join(tmpdir(), "tend-gateway-"))
    const sockets = fakeSockets()
    const bound = await createPhoneGateway({ subtle: crypto.subtle, lan: "on", now: testClock({ startsAt: 0 }).now, random: testRandom(0), randomId: testIds(0), timers: testClock({ startsAt: 0 }).timers,
    scope: fixtureScope(),
      document: gatewayDocumentAt(directory),
      addresses: () => [{ kind: "lan", address: "192.168.0.217" }],
      bind: "127.0.0.1",
      listen: sockets.listen,
    })
    await bound.open(fakeRoutes())
    await bound.setEnabled(true)
    expect(sockets.calls).toEqual([{ hostname: "127.0.0.1", port: 7420 }])
    await bound.stop()
  })
})

const fakeSockets = () => {
  const calls: Array<{ hostname: string; port: number } | "stop"> = []
  let refuse = false
  const listen: ArmListen = (binding) => {
    calls.push({ hostname: binding.hostname, port: binding.port })
    if (refuse) throw new Error("EADDRINUSE")
    return {
      port: binding.port === 0 ? 49152 : binding.port,
      stop: async () => {
        calls.push("stop")
      },
    }
  }
  return { calls, listen, refuseNext: () => (refuse = true) }
}

const fakeRoutes = (): ArmRoutes => ({
  wire: async () => new Response("wired"),
  health: () => Response.json({ status: "ready" }),
})

test("a machine swaps its live verifier after a committed grant revision and removes a revoked key", async () => {
  const document = { enabled: false, port: DEFAULT_GATEWAY_PORT, devices: [], seal: TEST_SEAL }
  let saves = 0
  const machine = await createPhoneGateway({ subtle: crypto.subtle, lan: "on", timers: realClock, now: realClock.now, random: bytes => crypto.getRandomValues(new Uint8Array(bytes)), randomId: () => crypto.randomUUID(),
    scope: fixtureScope(), machineRoute: "a".repeat(26),
    document: { load: async () => document, save: async () => { saves += 1 } },
  })
  const bootSaves = saves
  const grant = { id: "device-a", name: "Alice", pairedAt: "2026-09-24T00:00:00.000Z",
    jwk: { kty: "EC" as const, crv: "P-256" as const, x: "x".repeat(43), y: "y".repeat(43) } }
  machine.replaceMachineGrantVerifier({ version: 1, machineId: "brian@dev.internal", installationId: "a".repeat(26), revision: 1, grants: [grant] })
  expect(machine.status().devices.map(device => device.id)).toEqual(["device-a"])
  machine.replaceMachineGrantVerifier({ version: 1, machineId: "brian@dev.internal", installationId: "a".repeat(26), revision: 2, grants: [] })
  expect(machine.status().devices).toEqual([])
  expect(saves).toBe(bootSaves)
  await machine.stop()
  const home = await createPhoneGateway({ subtle: crypto.subtle, lan: "on", timers: realClock, now: realClock.now, random: bytes => crypto.getRandomValues(new Uint8Array(bytes)), randomId: () => crypto.randomUUID(),  scope: fixtureScope(), document: { load: async () => document, save: async () => {} } })
  expect(() => home.replaceMachineGrantVerifier({ version: 1, machineId: "brian@dev.internal", installationId: "a".repeat(26), revision: 1, grants: [grant] })).toThrow(/Only a machine/)
  await home.stop()
})

test("the first boot past the cutover drops every pre-cutover phone grant", async () => {
  const directory = await mkdtemp(join(tmpdir(), "tend-gateway-cutover-"))
  const home = { id: "b".repeat(26), secret: "e".repeat(64) }
  const preCutover = {
    enabled: true,
    port: DEFAULT_GATEWAY_PORT,
    devices: [
      { id: "phone-a", name: "Phone A", credential: { kind: "publicKey", jwk: TEST_JWK }, pairedAt: "2026-09-24T00:00:00.000Z" },
      { id: "phone-b", name: "Phone B", credential: { kind: "secret", digest: "0".repeat(64) }, pairedAt: "2026-09-24T00:00:00.000Z" },
    ],
    grantRevision: 4,
    home,
    seal: TEST_SEAL,
    relayUrl: "wss://tend-relay.tend-relay.workers.dev/hosts",
  }
  await writeFile(join(directory, "gateway.json"), JSON.stringify(preCutover))
  const changes: number[] = []
  const first = await createPhoneGateway({ subtle: crypto.subtle, lan: "on", now: testClock({ startsAt: 0 }).now, random: testRandom(0), randomId: testIds(0), timers: testClock({ startsAt: 0 }).timers,
    scope: fixtureScope(), placement: "relay-only",
    document: gatewayDocumentAt(directory),
    grantConvergence: { prepare: async () => {},
      status: doc => ({ revision: doc.grantRevision ?? 0, machines: [] }),
      changed: () => { changes.push(1) },
    },
  })
  expect(first.status().devices).toEqual([])
  expect(first.status().fingerprint).toBe(await sealFingerprint(crypto.subtle, TEST_SEAL.publicJwk))
  expect(changes).toEqual([1])
  const savedText = await readFile(join(directory, "gateway.json"), "utf8")
  const dropped = JSON.parse(savedText) as GatewayDocument
  expect(dropped.devices).toEqual([])
  expect(dropped.grantRevision).toBe(5)
  expect(dropped.relayKey).toBeDefined()
  expect(dropped.seal).toEqual(JSON.parse(JSON.stringify(TEST_SEAL)))
  expect(dropped.home).toEqual({ id: "b".repeat(26) })
  expect(Object.hasOwn(dropped, "relayUrl")).toBe(false)
  expect(first.status().relayUrl).toBeNull()
  expect(savedText).not.toContain("secret")
  expect(savedText).not.toContain("tend-relay.tend-relay")
  await first.stop()

  const second = await createPhoneGateway({ subtle: crypto.subtle, lan: "on", now: testClock({ startsAt: 0 }).now, random: testRandom(0), randomId: testIds(0), timers: testClock({ startsAt: 0 }).timers,
    scope: fixtureScope(),
    document: gatewayDocumentAt(directory),
    addresses: () => [{ kind: "lan", address: "192.168.0.217" }],
    listen: fakeSockets().listen,
  })
  await second.open(fakeRoutes())
  await second.setEnabled(true)
  const paired = await second.pair(second.status().code!.code, "New phone", TEST_JWK)
  expect(paired.kind).toBe("paired")
  if (paired.kind !== "paired") throw new Error("unreachable")
  await second.stop()
  const afterPairing = JSON.parse(await readFile(join(directory, "gateway.json"), "utf8")) as GatewayDocument
  expect(afterPairing.grantRevision).toBe(6)
  expect(afterPairing.devices.map((device) => device.id)).toEqual([paired.deviceId])

  const third = await createPhoneGateway({ subtle: crypto.subtle, lan: "on", now: testClock({ startsAt: 0 }).now, random: testRandom(0), randomId: testIds(0), timers: testClock({ startsAt: 0 }).timers,
    scope: fixtureScope(), placement: "relay-only",
    document: gatewayDocumentAt(directory),
  })
  expect(third.status().devices.map((device) => device.id)).toEqual([paired.deviceId])
  expect(JSON.parse(await readFile(join(directory, "gateway.json"), "utf8")).grantRevision).toBe(6)
  await third.stop()
})

test("a machine gateway never drops grants at boot", async () => {
  let saves = 0
  const machine = await createPhoneGateway({ subtle: crypto.subtle, lan: "on", now: testClock({ startsAt: 0 }).now, random: testRandom(0), randomId: testIds(0), timers: testClock({ startsAt: 0 }).timers,
    scope: fixtureScope(), placement: "relay-only", machineRoute: "a".repeat(26),
    document: {
      load: async () => ({
        enabled: false,
        port: DEFAULT_GATEWAY_PORT,
        devices: [{ id: "phone-a", name: "Phone A", credential: { kind: "publicKey", jwk: TEST_JWK }, pairedAt: "2026-09-24T00:00:00.000Z" }],
        seal: TEST_SEAL,
      }),
      save: async () => { saves += 1 },
    },
  })
  expect(machine.status().devices.map((device) => device.id)).toEqual(["phone-a"])
  expect(saves).toBe(0)
  await machine.stop()
})

test("a daemon line answers no page", async () => {
  const gateway = await createPhoneGateway({ subtle: crypto.subtle, lan: "on", now: testClock({ startsAt: 0 }).now, random: testRandom(0), randomId: testIds(0), timers: testClock({ startsAt: 0 }).timers,
    scope: fixtureScope(),
    document: { load: async () => ({ enabled: false, port: DEFAULT_GATEWAY_PORT, devices: [] }), save: async () => {} },
  })
  await gateway.open(fakeRoutes())
  for (const path of ["/", "/index.html", "/assets/app-1.js"]) {
    const response = await gateway.answerFromAway(new Request(`http://home${path}`))
    expect(response.status).toBe(404)
    expect(await response.text()).toBe("")
  }
  await gateway.stop()
})

test("the gateway mints its keys through the crypto it is given", async () => {
  const directory = await mkdtemp(join(tmpdir(), "tend-gateway-crypto-"))
  const first = countingSubtle()
  const gateway = await createPhoneGateway({ subtle: first.subtle, lan: "on", now: testClock({ startsAt: 0 }).now, random: testRandom(0), randomId: testIds(0), timers: testClock({ startsAt: 0 }).timers,
    scope: fixtureScope(),
    document: gatewayDocumentAt(directory),
  })
  expect(first.generateKeys()).toBe(2)
  await gateway.stop()

  const second = countingSubtle()
  const again = await createPhoneGateway({ subtle: second.subtle, lan: "on", now: testClock({ startsAt: 0 }).now, random: testRandom(0), randomId: testIds(0), timers: testClock({ startsAt: 0 }).timers,
    scope: fixtureScope(),
    document: gatewayDocumentAt(directory),
  })
  expect(second.generateKeys()).toBe(0)
  await again.stop()
})

describe("the host", () => {
  const host = async (options: { document?: object; now?: () => number } = {}) => {
    const directory = await mkdtemp(join(tmpdir(), "tend-gateway-"))
    if (options.document !== undefined) {
      await writeFile(join(directory, "gateway.json"), JSON.stringify(options.document))
    }
    const sockets = fakeSockets()
    const reports: string[] = []
    const created = await createPhoneGateway({ subtle: crypto.subtle, lan: "on", now: testClock({ startsAt: 0 }).now, randomId: testIds(0), timers: testClock({ startsAt: 0 }).timers,
    scope: fixtureScope(),
      document: gatewayDocumentAt(directory),
      addresses: () => [{ kind: "lan", address: "192.168.0.217" }],
      ...(options.now === undefined ? {} : { now: options.now }),
      random: fixedRandom(3),
      report: (message) => reports.push(message),
      listen: sockets.listen,
    })
    return { directory, host: created, sockets, reports }
  }
  const bothDoors = (port: number) => [
    { hostname: "192.168.0.217", port },
    { hostname: "127.0.0.1", port },
  ]

  test("off by default: no code, nothing bound", async () => {
    const { host: gateway, sockets } = await host()
    await gateway.open(fakeRoutes())
    expect(sockets.calls).toEqual([])
    expect(gateway.status()).toEqual({
      enabled: false,
      listening: false,
      port: DEFAULT_GATEWAY_PORT,
      address: "192.168.0.217",
      addresses: [{ kind: "lan", address: "192.168.0.217" }],
      away: null,
      devices: [],
      code: null,
      fingerprint: expect.stringMatching(/^[a-z2-7]{32}$/),
      lines: [],
      relayUrl: null,
    })
    expect(() => gateway.mintCode()).toThrow("Turn the phone gateway on first.")
  })

  test("enabling binds the preferred address and loopback beside it, and persists; disabling unbinds", async () => {
    const { directory, host: gateway, sockets } = await host()
    await gateway.open(fakeRoutes())
    const on = await gateway.setEnabled(true)
    expect(sockets.calls).toEqual(bothDoors(DEFAULT_GATEWAY_PORT))
    expect(on.listening).toBe(true)
    expect(on.code).toEqual({
      code: "DDDD-DDDD",
      expiresAt: expect.any(String),
      url: null,
    })
    expect(JSON.parse(await readFile(join(directory, "gateway.json"), "utf8")).enabled).toBe(true)
    const off = await gateway.setEnabled(false)
    expect(sockets.calls.slice(-2)).toEqual(["stop", "stop"])
    expect(JSON.parse(await readFile(join(directory, "gateway.json"), "utf8")).enabled).toBe(false)
  })

  test("with the LAN line off, enabling opens no listener and names only the relay line", async () => {
    const directory = await mkdtemp(join(tmpdir(), "tend-gateway-"))
    const sockets = fakeSockets()
    const created = await createPhoneGateway({ subtle: crypto.subtle, now: testClock({ startsAt: 0 }).now, randomId: testIds(0), timers: testClock({ startsAt: 0 }).timers,
      scope: fixtureScope(),
      document: gatewayDocumentAt(directory),
      addresses: () => [{ kind: "lan", address: "192.168.0.217" }],
      random: fixedRandom(3),
      lan: "off",
      listen: sockets.listen,
    })
    await created.open(fakeRoutes())
    await created.setEnabled(true)
    expect(sockets.calls).toEqual([])
    const status = created.status()
    expect(status.listening).toBe(false)
    expect(status.lines.filter((line) => line.kind === "lan" || line.kind === "ipv6")).toEqual([])
    await created.stop()
  })

  test("before the daemon's routes are handed over, the switch persists and nothing binds", async () => {
    const { host: gateway, sockets } = await host()
    const on = await gateway.setEnabled(true)
    expect(on.enabled).toBe(true)
    expect(on.listening).toBe(false)
    expect(sockets.calls).toEqual([])
    await gateway.open(fakeRoutes())
    expect(sockets.calls).toEqual(bothDoors(DEFAULT_GATEWAY_PORT))
    expect(gateway.status().listening).toBe(true)
  })

  test("a port that refuses leaves the document off and speaks", async () => {
    const { directory, host: gateway, sockets } = await host()
    await gateway.open(fakeRoutes())
    sockets.refuseNext()
    await expect(gateway.setEnabled(true)).rejects.toThrow(
      /could not listen on 192\.168\.0\.217:7420 — EADDRINUSE/,
    )
    expect(gateway.status().enabled).toBe(false)
    expect(JSON.parse(await readFile(join(directory, "gateway.json"), "utf8")).enabled).toBe(false)
  })

  test("a document that says enabled binds at boot, and a refused port is not fatal", async () => {
    const { host: gateway, sockets } = await host({ document: { enabled: true, port: 0 } })
    await gateway.open(fakeRoutes())
    expect(sockets.calls).toEqual([
      { hostname: "192.168.0.217", port: 0 },
      { hostname: "127.0.0.1", port: 49152 },
    ])
    expect(gateway.status().port).toBe(49152)

    const refused = await host({ document: { enabled: true, port: 7420 } })
    refused.sockets.refuseNext()
    await refused.host.open(fakeRoutes())
    expect(refused.host.status()).toMatchObject({ enabled: true, listening: false })
    expect(refused.reports).toEqual([
      "[tend] The phone gateway could not listen on 192.168.0.217:7420:",
    ])
  })

  test("retrying an already-enabled gateway reconnects its away link after boot bind failure", async () => {
    const calls: string[] = []
    let refuse = true
    const sockets = fakeSockets()
    const relay = fakeRelay(calls)
    const gateway = await createPhoneGateway({ subtle: crypto.subtle, lan: "on", now: testClock({ startsAt: 0 }).now, random: testRandom(0), randomId: testIds(0), timers: testClock({ startsAt: 0 }).timers,
    scope: fixtureScope(),
      document: {
        load: async () => ({
          enabled: true,
          port: DEFAULT_GATEWAY_PORT,
          devices: [],
          home: { id: "abcdefghijklmnopqrstuvwxyz" },
          seal: TEST_SEAL,
        }),
        save: async () => {},
      },
      addresses: () => [{ kind: "lan", address: "192.168.0.217" }],
      listen: (binding) => {
        if (refuse) {
          refuse = false
          throw new Error("EADDRINUSE")
        }
        return sockets.listen(binding)
      },
      relay: { onRelayConnected: () => {}, timers: testClock({ startsAt: 0 }).timers, log: { info: () => {} }, url: "wss://relay.test", dial: relay.dial },
      report: () => {},
    })
    await gateway.open(fakeRoutes())
    expect(gateway.status().listening).toBe(false)
    await gateway.setEnabled(true)
    await linked(calls)
    expect(calls).toEqual([`dial wss://relay.test/r/${relay.routeOf()}/endpoint`, "claim"])
    await gateway.stop()
  })

  test("stop waits for an admitted enable before tearing its listener down", async () => {
    let saveStarted!: () => void
    const saving = new Promise<void>((resolve) => { saveStarted = resolve })
    let releaseSave!: () => void
    const saveRelease = new Promise<void>((resolve) => { releaseSave = resolve })
    const sockets = fakeSockets()
    const gateway = await createPhoneGateway({ subtle: crypto.subtle, lan: "on", now: testClock({ startsAt: 0 }).now, random: testRandom(0), randomId: testIds(0), timers: testClock({ startsAt: 0 }).timers,
    scope: fixtureScope(),
      document: {
        load: async () => ({
          enabled: false,
          port: DEFAULT_GATEWAY_PORT,
          devices: [],
          home: { id: "abcdefghijklmnopqrstuvwxyz" },
          seal: TEST_SEAL,
          relayKey: TEST_RELAY_KEY,
        }),
        save: async () => {
          saveStarted()
          await saveRelease
        },
      },
      addresses: () => [{ kind: "lan", address: "192.168.0.217" }],
      listen: sockets.listen,
    })
    await gateway.open(fakeRoutes())
    const enabling = gateway.setEnabled(true)
    await saving
    const stopping = gateway.stop()
    releaseSave()
    await Promise.all([enabling, stopping])
    expect(gateway.status().listening).toBe(false)
    expect(sockets.calls.slice(-2)).toEqual(["stop", "stop"])
    await expect(gateway.setEnabled(true)).rejects.toThrow(/stopped/)
  })

  test("the door answers the daemon's routes as the phone the door resolved", async () => {
    const { host: gateway } = await host({ document: { enabled: true, port: 0 } })
    const seen: unknown[] = []
    await gateway.open({
      wire: async (_request, pathname, phone) => {
        seen.push({ pathname, phone })
        return Response.json({ ok: true })
      },
      health: () => Response.json({ status: "ready" }),
    })
    gateway.mintCode()
    const key = await deviceKey()
    const paired = await gateway.pair("DDDD-DDDD", "Brian's phone", key.publicKey)
    if (paired.kind !== "paired") throw new Error("expected a pairing")
    const cookie = await openSession(gateway, paired.deviceId, key)
    const answer = await gateway.answerFromAway(
      new Request("http://home/v1/rpc/tools", {
        method: "POST",
        headers: { cookie, "content-type": "application/json" },
        body: "{}",
      }),
    )
    expect(answer.status).toBe(200)
    expect(seen).toEqual([{ pathname: "/v1/rpc/tools", phone: { deviceId: paired.deviceId, name: "Brian's phone" } }])
    const stranger = await gateway.answerFromAway(new Request("http://home/v1/rpc/tools", { method: "POST" }))
    expect(stranger.status).toBe(401)
    await gateway.stop()
  })

  test("the code, the pair, the device, the revoke", async () => {
    let clock = 1_000
    const { directory, host: gateway } = await host({ now: () => clock })
    await gateway.open(fakeRoutes())
    await gateway.setEnabled(true)
    const minted = gateway.mintCode()
    expect(minted.code).toEqual({
      code: "DDDD-DDDD",
      expiresAt: new Date(1_000 + PAIRING_CODE_TTL_MS).toISOString(),
      url: null,
    })
    expect(await gateway.pair("AAAA-AAAA", "Brian's phone", TEST_JWK)).toEqual({ kind: "refused" })
    const key = await deviceKey()
    const paired = await gateway.pair("dddd-dddd", "Brian's phone", key.publicKey)
    expect(paired.kind).toBe("paired")
    if (paired.kind !== "paired") throw new Error("unreachable")
    expect(paired.deviceId).toBe(testIds(0)())
    expect(gateway.status().code).toBeNull()
    expect(gateway.status().devices).toEqual([
      { id: paired.deviceId, name: "Brian's phone", pairedAt: new Date(1_000).toISOString(), connected: false },
    ])
    const onDisk = await readFile(join(directory, "gateway.json"), "utf8")
    const stored = JSON.parse(onDisk) as { devices: Array<{ credential: { kind: string; jwk: JsonWebKey } }> }
    expect(JSON.parse(onDisk).grantRevision).toBe(2)
    expect(stored.devices[0]?.credential).toEqual({ kind: "publicKey", jwk: key.publicKey })
    expect(onDisk).toContain(String(key.publicKey.x))

    clock = 5_000
    await gateway.touch(paired.deviceId)
    expect(gateway.status().devices[0]!.lastSeenAt).toBe(new Date(5_000).toISOString())
    clock = 5_000 + LAST_SEEN_WRITE_INTERVAL_MS - 1
    await gateway.touch(paired.deviceId)
    expect(gateway.status().devices[0]!.lastSeenAt).toBe(new Date(5_000).toISOString())
    clock = 5_000 + LAST_SEEN_WRITE_INTERVAL_MS
    await gateway.touch(paired.deviceId)
    expect(gateway.status().devices[0]!.lastSeenAt).toBe(new Date(clock).toISOString())
    expect(JSON.parse(await readFile(join(directory, "gateway.json"), "utf8")).grantRevision).toBe(2)

    const fingerprint = gateway.status().fingerprint!
    const nonce = ((await (await gateway.answerFromAway(new Request("http://home/v1/session/nonce"))).json()) as { nonce: string }).nonce
    const opened = await gateway.answerFromAway(new Request("http://home/v1/session", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        deviceId: paired.deviceId,
        proof: await key.sign(nonce, paired.deviceId, clock, { route: "home", fingerprint }),
      }),
    }))
    expect(opened.status).toBe(200)
    expect(opened.headers.get("set-cookie")).toContain("Path=/v1;")
    expect(opened.headers.get("set-cookie")).not.toContain("/h/")
    expect(gateway.status().devices[0]?.connected).toBe(false)
    const cookie = opened.headers.get("set-cookie")?.split(";")[0]
    const heartbeat = await gateway.answerFromAway(new Request("http://home/v1/session/heartbeat", {
      method: "POST",
      headers: { cookie: cookie ?? "" },
    }))
    expect(heartbeat.status).toBe(204)
    expect(gateway.status().devices[0]?.connected).toBe(true)

    await expect(gateway.revoke("nope")).rejects.toThrow("No paired phone carries that id.")
    const revoked = await gateway.revoke(paired.deviceId)
    expect(revoked.devices).toEqual([])
    await gateway.stop()
    expect(JSON.parse(await readFile(join(directory, "gateway.json"), "utf8")).devices).toEqual([])
    expect(JSON.parse(await readFile(join(directory, "gateway.json"), "utf8")).grantRevision).toBe(3)
  })

  test("pairing without a P-256 key is refused on every door and spends no code", async () => {
    const { host: gateway } = await host({ document: { enabled: true, port: 0 } })
    await gateway.open(fakeRoutes())
    await gateway.setEnabled(true)
    const code = gateway.mintCode().code!.code
    const refused = await gateway.answerFromAway(new Request("http://home/v1/pair", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ code, name: "Keyless phone" }),
    }))
    expect(refused.status).toBe(403)
    expect(await refused.json()).toEqual({
      error: { code: "pair-refused", message: "A secure phone connection requires a P-256 public key." },
    })
    expect(gateway.status().code?.code).toBe(code)
    const key = await deviceKey()
    const paired = await gateway.pair(code, "Keyed phone", key.publicKey)
    expect(paired.kind).toBe("paired")
    await gateway.stop()
  })

  test("a saved secret device is dropped when the document loads", async () => {
    const { host: gateway } = await host({ document: {
      enabled: true,
      port: 7420,
      devices: [
        { id: "legacy-token", name: "Old token phone", tokenDigest: "f".repeat(64), pairedAt: "2026-09-01T00:00:00.000Z" },
        { id: "legacy-secret", name: "Old secret phone", credential: { kind: "secret", digest: "a".repeat(64) }, pairedAt: "2026-09-01T00:00:00.000Z" },
        { id: "keyed", name: "Keyed phone", credential: { kind: "publicKey", jwk: TEST_JWK }, pairedAt: "2026-09-01T00:00:00.000Z" },
      ],
      relayKey: TEST_RELAY_KEY,
    } })
    expect(gateway.status().devices.map((device) => device.id)).toEqual(["keyed"])
    await gateway.stop()
  })

  test("a Bearer device token opens nothing", async () => {
    const { host: gateway } = await host({ document: { enabled: true, port: 0 } })
    await gateway.open(fakeRoutes())
    const answer = await gateway.answerFromAway(new Request("http://home/v1/board/stream", {
      headers: { authorization: `Bearer ${"a".repeat(48)}` },
    }))
    expect(answer.status).toBe(401)
    expect(await answer.json()).toEqual({
      error: { code: "device-unpaired", message: "This phone is not paired with Tend." },
    })
    await gateway.stop()
  })
})

const fakeRelay = (calls: string[]) => {
  let route = ""
  const dial = (url: string): LinkSocket => {
    calls.push(`dial ${url}`)
    route = new URL(url).pathname.split("/")[2] ?? ""
    const listeners: Record<string, Array<(event: never) => void>> = {}
    const emit = (type: string, event?: unknown) => {
      for (const listener of listeners[type] ?? []) (listener as (event: unknown) => void)(event)
    }
    return {
      binaryType: "arraybuffer",
      readyState: 1,
      send: (data) => {
        const control = JSON.parse(String(data)) as { t: string }
        if (control.t === "claim") {
          calls.push("claim")
          queueMicrotask(() =>
            emit("message", { data: JSON.stringify({ t: "hello", origin: "https://relay.test", base: `/r/${route}`, version: "0.0.1-test+gateway", doors: ["pipe"] }) }),
          )
        }
      },
      close: (code) => {
        calls.push(`close ${code}`)
        emit("close", { code: code ?? 1000, reason: "" })
      },
      addEventListener: (type: string, listener: (event: never) => void) => {
        ;(listeners[type] ??= []).push(listener)
        if (type === "message") queueMicrotask(() => {
          emit("message", { data: JSON.stringify({ t: "challenge", nonce: "a".repeat(43) }) })
        })
      },
    } as LinkSocket
  }
  return { dial, routeOf: () => route }
}

const settled = () => new Promise((resolve) => setTimeout(resolve, 0))
const linked = async (calls: readonly unknown[]) => {
  await until(() => calls.filter(call => call === "claim").length === calls.filter(call => String(call).startsWith("dial ")).length)
  await settled()
}
const until = async (condition: () => boolean) => {
  while (!condition()) await Bun.sleep(5)
  expect(condition()).toBe(true)
}

describe("the home link on the host", () => {
  test("a selected remote home mints its own identity on first boot", async () => {
    const directory = await mkdtemp(join(tmpdir(), "tend-gateway-relay-only-"))
    const store = gatewayDocumentAt(directory)
    const gateway = await createPhoneGateway({ subtle: crypto.subtle, lan: "on", now: testClock({ startsAt: 0 }).now, random: testRandom(0), randomId: testIds(0), timers: testClock({ startsAt: 0 }).timers,
    scope: fixtureScope(),
      placement: "relay-only",
      relay: { onRelayConnected: () => {}, timers: testClock({ startsAt: 0 }).timers, log: { info: () => {} }, url: "wss://relay.test/hosts", dial: dialWebSocket },
      document: store,
    })
    const identity = gateway.home()
    expect(isHomeId(identity.id)).toBe(true)
    expect((await store.load()).home).toEqual(identity)
    await gateway.stop()
  })

  test("a machine-carried phone door uses public grants without owning a home secret", async () => {
    const keys = await crypto.subtle.generateKey(
      { name: "ECDSA", namedCurve: "P-256" },
      false,
      ["sign", "verify"],
    )
    const publicKey = await crypto.subtle.exportKey("jwk", keys.publicKey)
    let saves = 0
    const gateway = await createPhoneGateway({ subtle: crypto.subtle, lan: "on", now: testClock({ startsAt: 0 }).now, random: testRandom(0), randomId: testIds(0), timers: testClock({ startsAt: 0 }).timers,
    scope: fixtureScope(),
      placement: "relay-only",
      machineRoute: "b".repeat(26),
      document: {
        load: async () => ({
          enabled: true,
          port: DEFAULT_GATEWAY_PORT,
          devices: [{
            id: "phone-key",
            name: "Brian's phone",
            credential: { kind: "publicKey", jwk: publicKey },
            pairedAt: "2026-09-01T00:00:00.000Z",
          }],
        }),
        save: async () => {
          saves += 1
        },
      },
    })

    expect(() => gateway.home()).toThrow(
      "This phone gateway does not own a home identity.",
    )
    await gateway.open(fakeRoutes())
    expect(
      (
        await gateway.answerFromAway(
          new Request("http://home/v1/session/nonce", {
            headers: {
              "sec-fetch-site": "same-origin",
              "x-forwarded-host": "relay.test",
              "x-forwarded-proto": "https",
            },
          }),
        )
      ).status,
    ).toBe(200)
    expect(saves).toBe(1)
    expect(gateway.status().fingerprint).toMatch(/^[a-z2-7]{32}$/)
    expect(gateway.status().code).toBeNull()
    expect(() => gateway.mintCode()).toThrow(/machine.*pairing authority/i)
    await expect(gateway.pair("AAAA-AAAA", "Unexpected phone", TEST_JWK)).rejects.toThrow(/machine.*pairing authority/i)
    for (const headers of [new Headers(), new Headers({ "x-forwarded-host": "relay.test", "x-forwarded-proto": "https" })]) {
      const pairing = await gateway.answerFromAway(new Request("http://home/v1/pair", {
        method: "POST", headers,
      }))
      expect(pairing.status).toBe(404)
    }
    await gateway.stop()
  })

  test("an identity is minted at first read and kept; the QR carries the away link or nothing", async () => {
    const directory = await mkdtemp(join(tmpdir(), "tend-gateway-home-"))
    const first = await createPhoneGateway({ subtle: crypto.subtle, lan: "on", now: testClock({ startsAt: 0 }).now, random: testRandom(0), randomId: testIds(0), timers: testClock({ startsAt: 0 }).timers,
    scope: fixtureScope(),
      document: gatewayDocumentAt(directory),
      addresses: () => [{ kind: "lan", address: "192.168.0.217" }],
    })
    const identity = first.home()
    expect(identity.id).toMatch(/^h2-[a-z2-7]{51}[aq]$/)
    expect(identity.id).toBe(await mintInstallationId(testRandom(0)))
    expect(isHomeId(identity.id)).toBe(true)
    await first.stop()
    const calls: string[] = []
    const relay = fakeRelay(calls)
    const again = await createPhoneGateway({ subtle: crypto.subtle, lan: "on", now: testClock({ startsAt: 0 }).now, randomId: testIds(0), timers: testClock({ startsAt: 0 }).timers,
    scope: fixtureScope(),
      document: gatewayDocumentAt(directory),
      addresses: () => [{ kind: "lan", address: "192.168.0.217" }],
      random: fixedRandom(3),
      listen: fakeSockets().listen,
      relay: { onRelayConnected: () => {}, timers: testClock({ startsAt: 0 }).timers, log: { info: () => {} }, url: "wss://relay.test", dial: relay.dial },
    })
    expect(again.home()).toEqual(identity)
    await again.open(fakeRoutes())
    expect(calls).toEqual([])
    const on = await again.setEnabled(true)
    await linked(calls)
    expect(calls).toEqual([`dial wss://relay.test/r/${relay.routeOf()}/endpoint`, "claim"])
    expect(again.status().away?.state).toBe("connected")
    expect(on.code?.code).toBe("DDDD-DDDD")
    const fingerprint = again.status().fingerprint
    expect(fingerprint).toMatch(/^[a-z2-7]{32}$/)
    expect(again.status().code?.url).toBe(`https://relay.test/r/${relay.routeOf()}/#pair=DDDD-DDDD&key=${fingerprint}`)
    expect(again.status().lines).toContainEqual({ kind: "relay", url: `wss://relay.test/r/${relay.routeOf()}/pipe` })
    /* A shared relay no longer receives even a low-entropy code digest:
       only the installed computer and its displayed QR hold the code. */
    again.mintCode()
    const off = await again.setEnabled(false)
    expect(calls.at(-1)).toBe("close 1000")
    expect(off.away?.state).toBe("off")
    expect(off.code).toBeNull()
    await again.stop()
  })

  test("relay-only placement answers through the outbound link without opening a listener", async () => {
    const relayCalls: string[] = []
    const reports: string[] = []
    let listenerCalls = 0
    let addressDiscoveryCalls = 0
    const identity = {
      id: "abcdefghijklmnopqrstuvwxyz",
    }
    const relay = fakeRelay(relayCalls)
    const gateway = await createPhoneGateway({ subtle: crypto.subtle, lan: "on", now: testClock({ startsAt: 0 }).now, randomId: testIds(0), timers: testClock({ startsAt: 0 }).timers,
    scope: fixtureScope(),
      placement: "relay-only",
      document: {
        load: async () => ({
          enabled: true,
          port: DEFAULT_GATEWAY_PORT,
          devices: [],
          home: identity,
        }),
        save: async () => {},
      },
      addresses: () => {
        addressDiscoveryCalls += 1
        return [{ kind: "lan", address: "192.168.0.217" }]
      },
      listen: () => {
        listenerCalls += 1
        throw new Error("relay-only tried to listen")
      },
      relay: { onRelayConnected: () => {}, timers: testClock({ startsAt: 0 }).timers,
        log: { info: () => {} },
        url: "wss://relay.test",
        dial: relay.dial,
      },
      random: fixedRandom(3),
      report: (message) => reports.push(message),
    })

    await gateway.open({
      wire: async () => new Response("wired"),
      health: () => Response.json({ status: "ready", machineId: "brian@dev.internal" }),
    })
    await linked(relayCalls)
    const paired = gateway.mintCode()
    await linked(relayCalls)

    expect(listenerCalls).toBe(0)
    expect(addressDiscoveryCalls).toBe(0)
    expect(reports).toEqual([])
    expect(relayCalls.slice(0, 2)).toEqual([
      `dial wss://relay.test/r/${relay.routeOf()}/endpoint`,
      "claim",
    ])
    expect(paired).toMatchObject({
      enabled: true,
      listening: false,
      address: null,
      addresses: [],
      away: { state: "connected" },
      code: {
        code: "DDDD-DDDD",
        url: expect.stringMatching(
          new RegExp(`^https://relay\\.test/r/${relay.routeOf()}/#pair=DDDD-DDDD&key=[a-z2-7]{32}$`),
        ),
      },
    })
    const health = await gateway.answerFromAway(
      new Request("https://relay.test/v1/health"),
    )
    expect(await health.json()).toEqual({
      status: "ready",
      machineId: "brian@dev.internal",
    })
    await gateway.stop()
    expect(relayCalls.at(-1)).toBe("close 1001")
  })

  test("another relay is one field: dialed at once, kept in the document, null brings the default back", async () => {
    const directory = await mkdtemp(join(tmpdir(), "tend-gateway-relay-"))
    const calls: string[] = []
    const relay = fakeRelay(calls)
    const gateway = await createPhoneGateway({ subtle: crypto.subtle, lan: "on", now: testClock({ startsAt: 0 }).now, random: testRandom(0), randomId: testIds(0), timers: testClock({ startsAt: 0 }).timers,
    scope: fixtureScope(),
      document: gatewayDocumentAt(directory),
      addresses: () => [{ kind: "lan", address: "192.168.0.217" }],
      listen: fakeSockets().listen,
      relay: { onRelayConnected: () => {}, timers: testClock({ startsAt: 0 }).timers, log: { info: () => {} }, url: "wss://relay.test/hosts", dial: relay.dial },
    })
    await gateway.open(fakeRoutes())
    await gateway.setEnabled(true)
    await linked(calls)
    expect(calls).toEqual([`dial wss://relay.test/r/${relay.routeOf()}/endpoint`, "claim"])
    expect(gateway.status().relayUrl).toBeNull()
    await expect(gateway.setRelayUrl("https://not-a-socket.example")).rejects.toThrow("A relay is a WebSocket origin — wss://host.")
    await expect(gateway.setRelayUrl("wss://mine.example/other")).rejects.toThrow("A relay is a WebSocket origin — wss://host.")
    const mine = await gateway.setRelayUrl("wss://mine.example/hosts ")
    await linked(calls)
    expect(mine.relayUrl).toBe("wss://mine.example")
    expect(mine.away?.relay).toBe("wss://mine.example")
    expect(calls.slice(2)).toEqual(["close 1001", `dial wss://mine.example/r/${relay.routeOf()}/endpoint`, "claim"])
    expect(JSON.parse(await readFile(join(directory, "gateway.json"), "utf8")).relayUrl).toBe("wss://mine.example")
    await gateway.stop()
    const again = await createPhoneGateway({ subtle: crypto.subtle, lan: "on", now: testClock({ startsAt: 0 }).now, random: testRandom(0), randomId: testIds(0), timers: testClock({ startsAt: 0 }).timers,
    scope: fixtureScope(),
      document: gatewayDocumentAt(directory),
      addresses: () => [{ kind: "lan", address: "192.168.0.217" }],
      listen: fakeSockets().listen,
      relay: { onRelayConnected: () => {}, timers: testClock({ startsAt: 0 }).timers, log: { info: () => {} }, url: "wss://relay.test/hosts", dial: fakeRelay(calls).dial },
    })
    await again.open(fakeRoutes())
    await linked(calls)
    expect(calls.at(-2)).toBe(`dial wss://mine.example/r/${relay.routeOf()}/endpoint`)
    const back = await again.setRelayUrl(null)
    await linked(calls)
    expect(back.relayUrl).toBeNull()
    expect(back.away?.relay).toBe("wss://relay.test/hosts")
    expect(JSON.parse(await readFile(join(directory, "gateway.json"), "utf8")).relayUrl).toBeUndefined()
    await again.stop()
  })

  test("a gateway document naming the retired Worker has no relay choice", async () => {
    const directory = await mkdtemp(join(tmpdir(), "tend-gateway-retired-"))
    await writeFile(join(directory, "gateway.json"), JSON.stringify({
      enabled: false,
      port: DEFAULT_GATEWAY_PORT,
      devices: [],
      relayUrl: "wss://tend-relay.tend-relay.workers.dev/hosts",
    }))
    const gateway = await createPhoneGateway({ subtle: crypto.subtle, lan: "on", now: testClock({ startsAt: 0 }).now, random: testRandom(0), randomId: testIds(0), timers: testClock({ startsAt: 0 }).timers,
    scope: fixtureScope(), placement: "relay-only",
      document: gatewayDocumentAt(directory),
    })
    expect(gateway.status().relayUrl).toBeNull()
    await gateway.stop()
    expect(decodeRelayUrl("ws://relay.example")).toBeUndefined()
  })

  test("a new key unpairs every phone, mints a fresh code, and redials with the new fingerprint", async () => {
    const directory = await mkdtemp(join(tmpdir(), "tend-gateway-rekey-"))
    const calls: string[] = []
    const relay = fakeRelay(calls)
    const gateway = await createPhoneGateway({ subtle: crypto.subtle, lan: "on", now: testClock({ startsAt: 0 }).now, random: testRandom(0), randomId: testIds(0), timers: testClock({ startsAt: 0 }).timers,
    scope: fixtureScope(),
      document: gatewayDocumentAt(directory),
      addresses: () => [{ kind: "lan", address: "192.168.0.217" }],
      listen: fakeSockets().listen,
      relay: { onRelayConnected: () => {}, timers: testClock({ startsAt: 0 }).timers, log: { info: () => {} }, url: "wss://relay.test/hosts", dial: relay.dial },
    })
    await gateway.open(fakeRoutes())
    const on = await gateway.setEnabled(true)
    await linked(calls)
    const route = relay.routeOf()
    const paired = await gateway.pair(on.code!.code, "Brian's phone", TEST_JWK)
    expect(paired.kind).toBe("paired")
    expect(gateway.status().devices).toHaveLength(1)
    const before = gateway.status()
    const answered = await gateway.rekey()
    expect(answered.devices).toEqual([])
    await linked(calls)
    const after = gateway.status()
    expect(after.fingerprint).toMatch(/^[a-z2-7]{32}$/)
    expect(after.fingerprint).not.toBe(before.fingerprint)
    expect(after.devices).toEqual([])
    expect(after.code?.code).not.toBe(before.code?.code)
    expect(after.code?.url ?? "").toContain(`&key=${after.fingerprint}`)
    expect(after.code?.url ?? "").toContain(`/r/${route}/#pair=`)
    expect(after.away?.relayBuild).toBe("0.0.1-test+gateway")
    expect(calls.slice(-3)).toEqual(["close 1001", `dial wss://relay.test/r/${route}/endpoint`, "claim"])
    const saved = JSON.parse(await readFile(join(directory, "gateway.json"), "utf8"))
    expect(saved.devices).toEqual([])
    expect(saved.grantRevision).toBe(3)
    expect(saved.seal.publicJwk).not.toEqual(JSON.parse(JSON.stringify(TEST_SEAL.publicJwk)))
    expect(await routeIdOf(crypto.subtle, saved.relayKey.publicJwk)).toBe(route)
    await gateway.stop()
  })

  test("a home mints one relay key, keeps it across restarts and rekeys, and names its route in the QR", async () => {
    const directory = await mkdtemp(join(tmpdir(), "tend-gateway-relay-key-"))
    const calls: string[] = []
    const relay = fakeRelay(calls)
    const first = await createPhoneGateway({ subtle: crypto.subtle, lan: "on", now: testClock({ startsAt: 0 }).now, random: testRandom(0), randomId: testIds(0), timers: testClock({ startsAt: 0 }).timers,
    scope: fixtureScope(),
      document: gatewayDocumentAt(directory),
      addresses: () => [{ kind: "lan", address: "192.168.0.217" }],
      listen: fakeSockets().listen,
      relay: { onRelayConnected: () => {}, timers: testClock({ startsAt: 0 }).timers, log: { info: () => {} }, url: "wss://relay.test", dial: relay.dial },
    })
    await first.open(fakeRoutes())
    await first.setEnabled(true)
    await until(() => first.status().away?.state === "connected")
    const route = relay.routeOf()
    expect(route).toMatch(/^[a-z2-7]{26}$/)
    expect(first.status().code?.url ?? "").toContain(`https://relay.test/r/${route}/#pair=`)
    const stored = JSON.parse(await readFile(join(directory, "gateway.json"), "utf8"))
    expect(stored.relayKey).toBeDefined()
    expect(await routeIdOf(crypto.subtle, stored.relayKey.publicJwk)).toBe(route)
    await first.stop()

    const second = await createPhoneGateway({ subtle: crypto.subtle, lan: "on", now: testClock({ startsAt: 0 }).now, random: testRandom(0), randomId: testIds(0), timers: testClock({ startsAt: 0 }).timers,
    scope: fixtureScope(),
      document: gatewayDocumentAt(directory),
      addresses: () => [{ kind: "lan", address: "192.168.0.217" }],
      listen: fakeSockets().listen,
      relay: { onRelayConnected: () => {}, timers: testClock({ startsAt: 0 }).timers, log: { info: () => {} }, url: "wss://relay.test", dial: relay.dial },
    })
    await second.open(fakeRoutes())
    await second.setEnabled(true)
    await until(() => second.status().away?.state === "connected")
    expect(relay.routeOf()).toBe(route)
    expect(second.status().code?.url ?? "").toContain(`/r/${route}/#pair=`)
    const beforeRekey = JSON.parse(await readFile(join(directory, "gateway.json"), "utf8"))
    await second.rekey()
    await until(() => second.status().away?.state === "connected")
    expect(second.status().code?.url ?? "").toContain(`/r/${route}/#pair=`)
    const afterRekey = JSON.parse(await readFile(join(directory, "gateway.json"), "utf8"))
    expect(afterRekey.relayKey).toEqual(beforeRekey.relayKey)
    expect(afterRekey.seal).not.toEqual(beforeRekey.seal)
    await second.stop()
  })
})

describe("the doors", () => {
  test("a device's door is remembered: home, then away, written at once on a change", async () => {
    const directory = await mkdtemp(join(tmpdir(), "tend-gateway-doors-"))
    const sockets = fakeSockets()
    const gateway = await createPhoneGateway({ subtle: crypto.subtle, lan: "on", now: testClock({ startsAt: 0 }).now, randomId: testIds(0), timers: testClock({ startsAt: 0 }).timers,
    scope: fixtureScope(),
      document: gatewayDocumentAt(directory),
      addresses: () => [{ kind: "lan", address: "192.168.0.217" }],
      random: fixedRandom(3),
      listen: sockets.listen,
    })
    await gateway.open(fakeRoutes())
    expect(sockets.calls).toEqual([])
    await gateway.setEnabled(true)
    expect(sockets.calls).toEqual([
      { hostname: "192.168.0.217", port: DEFAULT_GATEWAY_PORT },
      { hostname: "127.0.0.1", port: DEFAULT_GATEWAY_PORT },
    ])
    const paired = await gateway.pair("DDDD-DDDD", "Brian's phone", TEST_JWK)
    if (paired.kind !== "paired") throw new Error("expected a pairing")
    await gateway.touch(paired.deviceId, "home")
    expect(gateway.status().devices[0]?.lastSeenVia).toBe("home")
    await gateway.touch(paired.deviceId, "home")
    await gateway.touch(paired.deviceId, "away")
    expect(gateway.status().devices[0]?.lastSeenVia).toBe("away")
    await gateway.stop()
  })
})


test("a failed gateway change stays unpublished and retry must save again", async () => {
  let saves = 0
  const gateway = await createPhoneGateway({ subtle: crypto.subtle, lan: "on", now: testClock({ startsAt: 0 }).now, random: testRandom(0), randomId: testIds(0), timers: testClock({ startsAt: 0 }).timers,
    scope: fixtureScope(),
    document: {
      load: async () => ({ enabled: false, port: DEFAULT_GATEWAY_PORT, devices: [],
        home: { id: "a".repeat(26) }, seal: TEST_SEAL, relayKey: TEST_RELAY_KEY }),
      save: async () => {
        saves += 1
        if (saves === 1) throw new Error("disk refused")
      },
    },
  })
  await expect(gateway.setRelayUrl("wss://relay.example/hosts")).rejects.toThrow("disk refused")
  expect(gateway.status().relayUrl).toBeNull()
  await gateway.setRelayUrl("wss://relay.example/hosts")
  expect(saves).toBe(2)
  expect(gateway.status().relayUrl).toBe("wss://relay.example")
  await gateway.stop()
})

const runtimes: ReturnType<typeof createDaemonRuntime>[] = []
afterEach(async () => { for (const runtime of runtimes.splice(0)) await runtime.dispose() })
const fixtureScope = () => { const runtime = createDaemonRuntime(); runtimes.push(runtime); return runtime.scope("services") }

test("gateway stop joins accepted late headers and held body cancellation", async () => {
  const gateway = await createPhoneGateway({ subtle: crypto.subtle, lan: "on", now: testClock({ startsAt: 0 }).now, randomId: testIds(0), timers: testClock({ startsAt: 0 }).timers,
    scope: fixtureScope(), random: fixedRandom(3), listen: fakeSockets().listen,
    document: { load: async () => ({ enabled: true, port: 0, devices: [], home: { id: "abcdefghijklmnopqrstuvwxyz" }, seal: TEST_SEAL }), save: async () => {} },
  })
  const headers = Promise.withResolvers<Response>()
  const admitted = Promise.withResolvers<void>()
  const cancelled = Promise.withResolvers<void>()
  const cancel = Promise.withResolvers<void>()
  const body = new ReadableStream<Uint8Array>({ cancel() { cancelled.resolve(); return cancel.promise } })
  await gateway.open({ health: () => Response.json({}), wire: () => { admitted.resolve(); return headers.promise } })
  gateway.mintCode()
  const key = await deviceKey()
  const paired = await gateway.pair("DDDD-DDDD", "phone", key.publicKey)
  if (paired.kind !== "paired") throw new Error("expected pairing")
  const cookie = await openSession(gateway, paired.deviceId, key)
  const answering = gateway.answerFromAway(new Request("http://home/v1/board/stream", { headers: { cookie } }))
  await admitted.promise
  let stopped = false
  const stopping = gateway.stop().then(() => { stopped = true })
  await Bun.sleep(0)
  const beforeHeaders = stopped
  headers.resolve(new Response(body, { headers: { "content-type": "application/x-ndjson" } }))
  const cancellation = answering.then(response => response.body?.cancel())
  await cancelled.promise
  await Bun.sleep(0)
  const beforeCancel = stopped
  cancel.resolve()
  await Promise.all([cancellation, stopping])
  expect(beforeHeaders).toBe(false)
  expect(beforeCancel).toBe(false)
  expect(body.locked).toBe(false)
  expect((await gateway.answerFromAway(new Request("http://home/v1/health"))).status).toBe(503)
})

test("gateway retirement drains the second listener when the first cleanup fails", async () => {
  const runtime = createDaemonRuntime()
  const second = Promise.withResolvers<void>()
  const failure = new Error("first listener close failed")
  let listened = 0
  let closes = 0
  const gateway = await createPhoneGateway({ subtle: crypto.subtle, lan: "on", now: testClock({ startsAt: 0 }).now, random: testRandom(0), randomId: testIds(0), timers: testClock({ startsAt: 0 }).timers,
    scope: runtime.scope("services"),
    addresses: () => [{ kind: "lan", address: "192.168.0.217" }],
    document: { load: async () => ({ enabled: true, port: 0, devices: [], home: { id: "abcdefghijklmnopqrstuvwxyz" }, seal: TEST_SEAL }), save: async () => {} },
    listen: () => {
      const index = listened++
      return { port: 49152, stop: async () => { closes++; if (index === 0) throw failure; await second.promise } }
    },
  })
  await gateway.open(fakeRoutes())
  let stopped = false
  const stopping = gateway.stop().catch(error => { stopped = true; return error })
  await Bun.sleep(0)
  const beforeSibling = stopped
  second.resolve()
  const error = await stopping
  await runtime.dispose().catch(() => undefined)
  expect(beforeSibling).toBe(false)
  expect(closes).toBe(2)
  expect(error).toBeInstanceOf(AggregateError)
  const errors = (error: unknown): unknown[] => error instanceof AggregateError ? error.errors.flatMap(errors) : [error]
  expect(errors(error)).toContain(failure)
})

test("gateway stop cancels and unlocks an admitted unfinished request body", async () => {
  const gateway = await createPhoneGateway({ subtle: crypto.subtle, lan: "on", now: testClock({ startsAt: 0 }).now, random: testRandom(0), randomId: testIds(0), timers: testClock({ startsAt: 0 }).timers,
    scope: fixtureScope(), listen: fakeSockets().listen,
    document: { load: async () => ({ enabled: true, port: 0, devices: [], home: { id: "abcdefghijklmnopqrstuvwxyz" }, seal: TEST_SEAL }), save: async () => {} },
  })
  await gateway.open(fakeRoutes())
  const read = Promise.withResolvers<void>()
  let controller!: ReadableStreamDefaultController<Uint8Array>
  let cancelled = false
  const body = new ReadableStream<Uint8Array>({ start(value) { controller = value }, pull() { read.resolve() }, cancel() { cancelled = true } })
  const request = new Request("http://home/v1/rpc/tools", { method: "POST", body, headers: { "content-type": "application/json" } })
  const answering = gateway.answerFromAway(request)
  await read.promise
  const stopping = gateway.stop()
  await Bun.sleep(0)
  const cancelledByStop = cancelled
  if (!cancelled) controller.close()
  await Promise.all([answering, stopping])
  expect(cancelledByStop).toBe(true)
  expect(body.locked).toBe(false)
})

test("machine pipes refuse before open and after disable; disabling drains admitted carriers", async () => {
  const gateway = await createPhoneGateway({ subtle: crypto.subtle, lan: "on", now: testClock({ startsAt: 0 }).now, random: testRandom(0), randomId: testIds(0), timers: testClock({ startsAt: 0 }).timers, scope: fixtureScope(), placement: "relay-only", document: { load: async () => ({ enabled: true, port: 7420, devices: [], seal: TEST_SEAL }), save: async () => {} } })
  let closes = 0
  const carrier = { send: () => true, close: () => { closes++ }, admitted: () => {}, buffered: () => 0 }
  gateway.openSealedPipe(carrier)
  expect(closes).toBe(1)
  await gateway.open(fakeRoutes())
  const door = gateway.openSealedPipe(carrier)
  expect(closes).toBe(1)
  await gateway.setEnabled(false)
  expect(closes).toBe(2)
  gateway.openSealedPipe(carrier)
  expect(closes).toBe(3)
  await door.close()
  await gateway.stop()
})

test("a machine's sealed door carries its slots and answers busy over them", async () => {
  const gateway = await createPhoneGateway({ subtle: crypto.subtle, lan: "on", now: testClock({ startsAt: 0 }).now, random: testRandom(0), randomId: testIds(0), timers: testClock({ startsAt: 0 }).timers, scope: fixtureScope(), placement: "relay-only", document: { load: async () => ({ enabled: true, port: 7420, devices: [], seal: TEST_SEAL }), save: async () => {} } })
  const held = Promise.withResolvers<void>()
  const heldBody = () => new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(new TextEncoder().encode("held"))
      void held.promise.then(() => {
        try { controller.close() } catch {
        }
      })
    },
  })
  await gateway.open({ health: () => new Response(heldBody()), wire: async () => new Response("wired") })
  const pair = sealedSocketPair()
  const door = gateway.openSealedPipe({ send: (bytes) => {
    if (pair.home.socket.readyState !== 1) return false
    pair.home.socket.send(bytes)
    return true
  }, close: (code, reason) => pair.home.socket.close(code, reason), admitted: () => {}, buffered: () => 0 })
  pair.home.socket.addEventListener("message", (event) => door.receive(new Uint8Array(event.data as ArrayBuffer)))
  const line = await openSealedLine({ timers: testClock({ startsAt: 0 }).timers, socket: pair.phone.socket, fingerprint: await sealFingerprint(crypto.subtle, TEST_SEAL.publicJwk) })
  const first = await line.fetch("/v1/health")
  for (let i = 1; i < SEALED_DOOR_LIMITS.requestsInFlight; i += 1) await line.fetch("/v1/health")
  const refused = await line.fetch("/v1/health")
  expect(refused.status).toBe(GATEWAY_BUSY_STATUS)
  expect(await refused.json()).toEqual(JSON.parse(gatewayBusyBody()))
  held.resolve()
  expect(new TextDecoder().decode(new Uint8Array(await first.arrayBuffer()))).toBe("held")
  expect((await line.fetch("/v1/health")).status).toBe(200)
  line.close()
  await door.close()
  await gateway.stop()
})

test("a sealed pipe is admitted by an opened device session or a session cookie, never by health, a nonce or a refused proof", async () => {
  const clock = testClock({ startsAt: 0 })
  const route = "b".repeat(26)
  const key = await deviceKey()
  const gateway = await createPhoneGateway({ subtle: crypto.subtle, lan: "on", now: clock.now, random: testRandom(0), randomId: testIds(0), timers: clock.timers, scope: fixtureScope(), placement: "relay-only", machineRoute: route,
    document: { load: async () => ({ enabled: true, port: 7420, seal: TEST_SEAL, devices: [{ id: "phone", name: "Brian's phone", credential: { kind: "publicKey", jwk: key.publicKey }, pairedAt: "2026-09-01T00:00:00.000Z" }] }), save: async () => {} } })
  await gateway.open(fakeRoutes())
  const fingerprint = await sealFingerprint(crypto.subtle, TEST_SEAL.publicJwk)
  const pipe = async () => {
    const pair = sealedSocketPair()
    const seen = { admitted: 0, closes: [] as number[] }
    const door = gateway.openSealedPipe({ send: (bytes) => { pair.home.socket.send(bytes); return true }, close: (code) => { seen.closes.push(code) }, admitted: () => { seen.admitted += 1 }, buffered: () => 0 })
    pair.home.socket.addEventListener("message", (event) => door.receive(new Uint8Array(event.data as ArrayBuffer)))
    const line = await openSealedLine({ timers: clock.timers, socket: pair.phone.socket, fingerprint })
    return { line, seen }
  }
  const sessionBody = async (line: Awaited<ReturnType<typeof pipe>>["line"], audience: LineAudience) => {
    const { nonce } = await (await line.fetch("/v1/session/nonce")).json() as { nonce: string }
    return JSON.stringify({ deviceId: "phone", proof: await key.sign(nonce, "phone", 0, audience) })
  }

  const opened = await pipe()
  const refused = await opened.line.fetch("/v1/session", { method: "POST", headers: { "content-type": "application/json" }, body: await sessionBody(opened.line, { route: "c".repeat(26), fingerprint }) })
  expect(refused.status).toBe(403)
  expect(opened.seen.admitted).toBe(0)
  const session = await opened.line.fetch("/v1/session", { method: "POST", headers: { "content-type": "application/json" }, body: await sessionBody(opened.line, { route, fingerprint }) })
  expect(session.status).toBe(200)
  expect(opened.seen.admitted).toBe(1)
  const cookie = session.headers.get("set-cookie")!.split(";")[0]!

  const carried = await pipe()
  expect((await carried.line.fetch("/v1/health")).status).toBe(200)
  expect(carried.seen.admitted).toBe(0)
  expect((await carried.line.fetch("/v1/session/heartbeat", { method: "POST", headers: { cookie } })).status).toBe(204)
  expect(carried.seen.admitted).toBe(1)

  const idle = await pipe()
  expect((await idle.line.fetch("/v1/health")).status).toBe(200)
  await clock.advance(SEAL_ADMISSION_DEADLINE_MS)
  expect([opened.seen, carried.seen, idle.seen]).toEqual([{ admitted: 1, closes: [] }, { admitted: 1, closes: [] }, { admitted: 0, closes: [SEAL_SILENT_CODE] }])
  for (const { line } of [opened, carried]) line.close()
  await gateway.stop()
})

test("a throwing carrier close cannot leave the old key published after durable rekey", async () => {
  let saved: Parameters<NonNullable<Parameters<typeof createPhoneGateway>[0]["document"]>["save"]>[0] | undefined
  const gateway = await createPhoneGateway({ subtle: crypto.subtle, lan: "on", now: testClock({ startsAt: 0 }).now, random: testRandom(0), randomId: testIds(0), timers: testClock({ startsAt: 0 }).timers, scope: fixtureScope(), placement: "relay-only", document: { load: async () => ({ enabled: true, port: 7420, devices: [], seal: TEST_SEAL }), save: async value => { saved = value } } })
  await gateway.open(fakeRoutes())
  const before = gateway.status().fingerprint
  const door = gateway.openSealedPipe({ send: () => true, close: () => { throw new Error("carrier close failed") }, admitted: () => {}, buffered: () => 0 })
  await expect(gateway.rekey()).rejects.toThrow("gateway pipes")
  expect(saved?.seal).toBeDefined()
  expect(gateway.status().fingerprint).toBe(await sealFingerprint(crypto.subtle, saved!.seal!.publicJwk))
  expect(gateway.status().fingerprint).not.toBe(before)
  await door.close()
  await gateway.stop()
})

test("home revoke commits before machine convergence is requested and reports pending until ACK", async () => {
  const device = { id: "device-a", name: "Phone", pairedAt: "2026-09-24T00:00:00.000Z",
    credential: { kind: "publicKey" as const, jwk: TEST_JWK } }
  let saved: GatewayDocument = { enabled: false, port: 7420, devices: [device], grantRevision: 1,
    home: { id: "b".repeat(26) }, seal: TEST_SEAL, relayKey: TEST_RELAY_KEY }
  let refuseSave = false, confirmed = false
  const changes: number[] = []
  const gateway = await createPhoneGateway({ subtle: crypto.subtle, lan: "on", timers: realClock, now: realClock.now, random: bytes => crypto.getRandomValues(new Uint8Array(bytes)), randomId: () => crypto.randomUUID(),  scope: fixtureScope(), placement: "relay-only",
    document: { load: async () => saved, save: async next => { if (refuseSave) throw new Error("save uncertain"); saved = next } },
    grantConvergence: {
      prepare: async id => { expect(id).toBe(saved.home!.id) },
      status: doc => ({ revision: doc.grantRevision ?? 0, machines: [{ machineId: "dev@linux", state: confirmed ? "confirmed" : "pending" }] }),
      changed: () => { expect(saved.devices).toEqual([]); changes.push(saved.grantRevision ?? 0) },
    },
  })
  refuseSave = true
  await expect(gateway.revoke(device.id)).rejects.toThrow("save uncertain")
  expect(changes).toEqual([])
  expect(gateway.status().devices.map(item => item.id)).toEqual([device.id])
  // An uncertain document fences further writes; restart with its durable state.
  await gateway.stop()
  refuseSave = false
  const reopened = await createPhoneGateway({ subtle: crypto.subtle, lan: "on", timers: realClock, now: realClock.now, random: bytes => crypto.getRandomValues(new Uint8Array(bytes)), randomId: () => crypto.randomUUID(),  scope: fixtureScope(), placement: "relay-only",
    document: { load: async () => saved, save: async next => { saved = next } },
    grantConvergence: {
      prepare: async () => {},
      status: doc => ({ revision: doc.grantRevision ?? 0, machines: [{ machineId: "dev@linux", state: confirmed ? "confirmed" : "pending" }] }),
      changed: () => { expect(saved.devices).toEqual([]); changes.push(saved.grantRevision ?? 0) },
    },
  })
  const revoked = await reopened.revoke(device.id)
  expect(changes).toEqual([2])
  expect(revoked.grantConvergence).toEqual({ revision: 2, machines: [{ machineId: "dev@linux", state: "pending" }] })
  confirmed = true
  expect(reopened.status().grantConvergence?.machines[0]?.state).toBe("confirmed")
  await reopened.stop()
})

test("enabling and enabled retries wake machine convergence only after durable listener success", async () => {
  let saved: GatewayDocument = { enabled: false, port: 7420, devices: [], grantRevision: 0,
    home: { id: "b".repeat(26) }, seal: TEST_SEAL, relayKey: TEST_RELAY_KEY }
  let refuseSave = false, refuseListen = true
  let changes = 0, listening = 0
  const gateway = await createPhoneGateway({ subtle: crypto.subtle, lan: "on", timers: realClock, now: realClock.now,
    random: fixedRandom(3), randomId: testIds(0), scope: fixtureScope(),
    addresses: () => [{ kind: "lan", address: "192.168.0.217" }],
    document: { load: async () => saved, save: async next => {
      if (refuseSave) throw new Error("save uncertain")
      saved = next
    } },
    listen: binding => {
      if (refuseListen) throw new Error("EADDRINUSE")
      listening++
      return { port: binding.port, stop: async () => { listening-- } }
    },
    grantConvergence: { prepare: async () => {},
      status: doc => ({ revision: doc.grantRevision ?? 0, machines: [] }),
      changed: () => { expect(saved.enabled).toBe(true); expect(listening).toBe(2); changes++ },
    },
  })
  await gateway.open(fakeRoutes())
  await expect(gateway.setEnabled(true)).rejects.toThrow("could not listen")
  expect(saved.enabled).toBe(false)
  expect(changes).toBe(0)
  refuseListen = false
  await gateway.setEnabled(true)
  expect(changes).toBe(1)
  await gateway.setEnabled(true)
  expect(changes).toBe(2)
  await gateway.setEnabled(false)
  expect(changes).toBe(2)
  refuseSave = true
  await expect(gateway.setEnabled(true)).rejects.toThrow("save uncertain")
  expect(changes).toBe(2)
  await gateway.stop()
})

test("pair and rekey publish their committed public-grant revision to active machines", async () => {
  let saved: GatewayDocument = { enabled: true, port: 7420, devices: [], grantRevision: 0,
    home: { id: "b".repeat(26) }, seal: TEST_SEAL, relayKey: TEST_RELAY_KEY }
  const changes: number[] = []
  const gateway = await createPhoneGateway({ subtle: crypto.subtle, lan: "on", timers: realClock, now: realClock.now, randomId: () => crypto.randomUUID(),  scope: fixtureScope(), placement: "relay-only",
    random: fixedRandom(3),
    document: { load: async () => saved, save: async next => { saved = next } },
    grantConvergence: { prepare: async () => {},
      status: doc => ({ revision: doc.grantRevision ?? 0, machines: [{ machineId: "dev@linux", state: "pending" }] }),
      changed: () => { changes.push(saved.grantRevision ?? 0) },
    },
  })
  await gateway.open(fakeRoutes())
  await gateway.setEnabled(true)
  const key = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"])
  const publicKey = await crypto.subtle.exportKey("jwk", key.publicKey)
  const result = await gateway.pair("DDDD-DDDD", "Phone", publicKey)
  expect(result.kind).toBe("paired")
  expect(saved.devices).toHaveLength(1)
  expect(changes).toEqual([0, 1])
  await gateway.rekey()
  expect(saved.devices).toEqual([])
  expect(changes).toEqual([0, 1, 2])
  await gateway.stop()
})

test("a home grant lease holds pairing and revocation through credential and pin publication", async () => {
  const key = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"])
  const publicKey = await crypto.subtle.exportKey("jwk", key.publicKey)
  const old = { id: "old-phone", name: "Old phone", pairedAt: "2026-09-24T00:00:00.000Z",
    credential: { kind: "publicKey" as const, jwk: publicKey } }
  let saved: GatewayDocument = { enabled: true, port: 7420, devices: [old], grantRevision: 1,
    home: { id: "b".repeat(26) }, seal: TEST_SEAL, relayKey: TEST_RELAY_KEY }
  let held = false
  const order: string[] = []
  const gateway = await createPhoneGateway({ subtle: crypto.subtle, lan: "on", timers: realClock, now: realClock.now, randomId: () => crypto.randomUUID(),  scope: fixtureScope(), placement: "relay-only", random: fixedRandom(3),
    document: { load: async () => saved, save: async next => {
      if (held) throw new Error("a grant save crossed the publication lease")
      order.push(`save ${next.grantRevision}`)
      saved = next
    } },
  })
  await gateway.open(fakeRoutes())
  await gateway.setEnabled(true)
  const entered = Promise.withResolvers<void>()
  const release = Promise.withResolvers<void>()
  const publication = gateway.withHomeGrantLease(saved, async () => {
    held = true
    entered.resolve()
    await release.promise
    order.push("pin committed")
    held = false
  })
  await entered.promise
  const pairing = gateway.pair("DDDD-DDDD", "New phone", publicKey)
  const revoking = gateway.revoke(old.id)
  await new Promise<void>(resolve => setImmediate(resolve))
  expect(saved.grantRevision).toBe(1)
  release.resolve()
  await publication
  expect((await pairing).kind).toBe("paired")
  await revoking
  expect(order).toEqual(["pin committed", "save 2", "save 3"])
  expect(saved.devices.map(device => device.name)).toEqual(["New phone"])
  await gateway.stop()
})

test("a grant lease waits for an admitted pair and refuses the now-stale snapshot", async () => {
  let saved: GatewayDocument = { enabled: true, port: 7420, devices: [], grantRevision: 0,
    home: { id: "b".repeat(26) }, seal: TEST_SEAL, relayKey: TEST_RELAY_KEY }
  const saveStarted = Promise.withResolvers<void>()
  const finishSave = Promise.withResolvers<void>()
  const gateway = await createPhoneGateway({ subtle: crypto.subtle, lan: "on", timers: realClock, now: realClock.now, randomId: () => crypto.randomUUID(),  scope: fixtureScope(), placement: "relay-only", random: fixedRandom(3),
    document: { load: async () => saved, save: async next => {
      saveStarted.resolve()
      await finishSave.promise
      saved = next
    } },
  })
  await gateway.open(fakeRoutes())
  await gateway.setEnabled(true)
  const expected = saved
  const pairing = gateway.pair("DDDD-DDDD", "New phone", TEST_JWK)
  await saveStarted.promise
  let published = false
  const publication = gateway.withHomeGrantLease(expected, async () => { published = true })
  finishSave.resolve()
  expect((await pairing).kind).toBe("paired")
  await expect(publication).rejects.toThrow(/phone grants changed/i)
  expect(published).toBe(false)
  /* A file changed outside this gateway is also refused by the fresh read
   * inside the lease, even while the gateway still holds its old document. */
  const committed = saved
  saved = { ...saved, grantRevision: (saved.grantRevision ?? 0) + 1 }
  await expect(gateway.withHomeGrantLease(committed, async () => { published = true })).rejects.toThrow(/phone grants changed/i)
  expect(published).toBe(false)
  await gateway.stop()
})

test("a last-seen write after the grant snapshot leaves the lease open, while a grant, revision or seal change still closes it", async () => {
  const phone = { id: "phone", name: "Phone", pairedAt: "2026-09-24T00:00:00.000Z",
    credential: { kind: "publicKey" as const, jwk: TEST_JWK } }
  let saved: GatewayDocument = { enabled: true, port: 7420, devices: [phone], grantRevision: 1,
    home: { id: "b".repeat(26) }, seal: TEST_SEAL, relayKey: TEST_RELAY_KEY }
  const gateway = await createPhoneGateway({ subtle: crypto.subtle, lan: "on", timers: realClock, now: realClock.now, random: bytes => crypto.getRandomValues(new Uint8Array(bytes)), randomId: () => crypto.randomUUID(),  scope: fixtureScope(), placement: "relay-only",
    document: { load: async () => saved, save: async next => { saved = next } },
  })
  await gateway.open(fakeRoutes())
  const expected = saved
  await gateway.touch(phone.id, "away")
  expect(saved.devices[0]!.lastSeenVia).toBe("away")
  let published = 0
  await gateway.withHomeGrantLease(expected, async () => { published += 1 })
  expect(published).toBe(1)

  const touched = saved
  saved = { ...touched, seal: await mintSealKey(crypto.subtle) }
  await expect(gateway.withHomeGrantLease(touched, async () => { published += 1 })).rejects.toThrow(/phone grants changed/i)
  saved = { ...touched, grantRevision: 2 }
  await expect(gateway.withHomeGrantLease(touched, async () => { published += 1 })).rejects.toThrow(/phone grants changed/i)
  saved = touched
  await gateway.revoke(phone.id)
  await expect(gateway.withHomeGrantLease(touched, async () => { published += 1 })).rejects.toThrow(/phone grants changed/i)
  expect(published).toBe(1)
  await gateway.stop()
})

test("a refused grant lease names which documents drifted, their keys and devices, and never a credential", async () => {
  const phone = { id: "phone", name: "Phone", pairedAt: "2026-09-24T00:00:00.000Z",
    credential: { kind: "publicKey" as const, jwk: TEST_JWK } }
  let saved: GatewayDocument = { enabled: true, port: 7420, devices: [phone], grantRevision: 1,
    home: { id: "b".repeat(26) }, seal: TEST_SEAL, relayKey: TEST_RELAY_KEY }
  const gateway = await createPhoneGateway({ subtle: crypto.subtle, lan: "on", timers: realClock, now: realClock.now, random: bytes => crypto.getRandomValues(new Uint8Array(bytes)), randomId: () => crypto.randomUUID(),  scope: fixtureScope(), placement: "relay-only",
    document: { load: async () => saved, save: async next => { saved = next } },
  })
  await gateway.open(fakeRoutes())
  const expected = saved
  const refusalOf = async (): Promise<string> => {
    let message = ""
    await gateway.withHomeGrantLease(expected, async () => {}).catch((error: Error) => { message = error.message })
    return message
  }
  const freshSeal = await mintSealKey(crypto.subtle)
  const newPhone = { id: "new-phone", name: "New phone", pairedAt: "2026-10-18T02:37:30.000Z",
    credential: { kind: "publicKey" as const, jwk: TEST_JWK } }
  saved = { ...expected, devices: [phone, newPhone], grantRevision: 2, seal: freshSeal }
  const onDisk = await refusalOf()
  expect(onDisk).toMatch(/phone grants changed/i)
  expect(onDisk).toContain("latest differs from expected in devices, grantRevision, seal (added new-phone)")
  expect(onDisk).toContain("document matches expected")

  saved = expected
  await gateway.revoke(phone.id)
  const revoked = await refusalOf()
  expect(revoked).toContain("document differs from expected in devices, grantRevision (removed phone)")
  expect(revoked).toContain("latest differs from expected in devices, grantRevision (removed phone)")

  const secrets = [TEST_JWK.x!, TEST_JWK.y!, ...Object.values(TEST_SEAL).flatMap(value => Object.values(value as object)),
    ...Object.values(freshSeal).flatMap(value => Object.values(value as object)),
    ...Object.values(TEST_RELAY_KEY).flatMap(value => typeof value === "object" && value !== null ? Object.values(value) : [value])]
    .filter((value): value is string => typeof value === "string" && value.length > 8)
  expect(secrets.length).toBeGreaterThan(4)
  for (const secret of secrets) {
    expect(onDisk).not.toContain(secret)
    expect(revoked).not.toContain(secret)
  }
  await gateway.stop()
})

test("a phone request during a held grant lease answers without waiting for it, and its last-seen write lands", async () => {
  const key = await deviceKey()
  const phone = { id: "phone", name: "Phone", pairedAt: "2026-09-24T00:00:00.000Z",
    credential: { kind: "publicKey" as const, jwk: key.publicKey } }
  let saved: GatewayDocument = { enabled: true, port: 7420, devices: [phone], grantRevision: 1,
    home: { id: "b".repeat(26) }, seal: TEST_SEAL, relayKey: TEST_RELAY_KEY }
  const clock = testClock({ startsAt: 0 })
  const gateway = await createPhoneGateway({ subtle: crypto.subtle, lan: "on", timers: clock.timers, now: clock.now, random: bytes => crypto.getRandomValues(new Uint8Array(bytes)), randomId: () => crypto.randomUUID(),  scope: fixtureScope(), placement: "relay-only",
    document: { load: async () => saved, save: async next => { saved = next } },
  })
  await gateway.open(fakeRoutes())
  const cookie = await openSession(gateway, phone.id, key)
  const entered = Promise.withResolvers<void>()
  const release = Promise.withResolvers<void>()
  const publication = gateway.withHomeGrantLease(saved, async () => { entered.resolve(); await release.promise })
  await entered.promise
  const heartbeat = await gateway.answerFromAway(new Request("http://home/v1/session/heartbeat", { method: "POST", headers: { cookie } }))
  expect(heartbeat.status).toBe(204)
  expect(saved.devices[0]!.lastSeenAt).toBe(new Date(0).toISOString())
  release.resolve()
  await publication
  await gateway.stop()
})

test("rekey and disable wait for the grant lease while a last-seen write lands under it, and a rejected publication releases it", async () => {
  const old = { id: "old-phone", name: "Old phone", pairedAt: "2026-09-24T00:00:00.000Z",
    credential: { kind: "publicKey" as const, jwk: TEST_JWK } }
  let saved: GatewayDocument = { enabled: true, port: 7420, devices: [old], grantRevision: 1,
    home: { id: "b".repeat(26) }, seal: TEST_SEAL, relayKey: TEST_RELAY_KEY }
  let held = false
  const saves: GatewayDocument[] = []
  const gateway = await createPhoneGateway({ subtle: crypto.subtle, lan: "on", timers: realClock, now: realClock.now, random: bytes => crypto.getRandomValues(new Uint8Array(bytes)), randomId: () => crypto.randomUUID(),  scope: fixtureScope(), placement: "relay-only",
    document: { load: async () => saved, save: async next => {
      if (held && grantSnapshotOf(next) !== grantSnapshotOf(saved)) throw new Error("a grant save crossed the publication lease")
      saves.push(next)
      saved = next
    } },
  })
  await gateway.open(fakeRoutes())
  const entered = Promise.withResolvers<void>()
  const release = Promise.withResolvers<void>()
  const publication = gateway.withHomeGrantLease(saved, async () => {
    held = true
    entered.resolve()
    await release.promise
    held = false
    throw new Error("pin publication failed")
  })
  await entered.promise
  const rekeying = gateway.rekey()
  const disabling = gateway.setEnabled(false)
  await gateway.touch(old.id, "away")
  await new Promise<void>(resolve => setImmediate(resolve))
  expect(saves.map(next => next.devices[0]?.lastSeenVia)).toEqual(["away"])
  release.resolve()
  await expect(publication).rejects.toThrow("pin publication failed")
  await Promise.all([rekeying, disabling])
  expect(saves.map(next => next.grantRevision)).toEqual([1, 2, 2])
  expect(saved).toMatchObject({ enabled: false, devices: [], grantRevision: 2 })
  await gateway.stop()
})

test("only an enabled home can lease grants, and shutdown joins an admitted publication", async () => {
  let saved: GatewayDocument = { enabled: false, port: 7420, devices: [], grantRevision: 0,
    home: { id: "b".repeat(26) }, seal: TEST_SEAL }
  const gateway = await createPhoneGateway({ subtle: crypto.subtle, lan: "on", timers: realClock, now: realClock.now, random: bytes => crypto.getRandomValues(new Uint8Array(bytes)), randomId: () => crypto.randomUUID(),  scope: fixtureScope(), placement: "relay-only",
    document: { load: async () => saved, save: async next => { saved = next } },
  })
  await expect(gateway.withHomeGrantLease(saved, async () => {})).rejects.toThrow(/phone grants changed/i)
  await gateway.setEnabled(true)
  const entered = Promise.withResolvers<void>()
  let cancelled = false
  const publication = gateway.withHomeGrantLease(saved, async signal => {
    entered.resolve()
    await new Promise<void>(resolve => {
      if (signal.aborted) { cancelled = true; resolve(); return }
      signal.addEventListener("abort", () => { cancelled = true; resolve() }, { once: true })
    })
  })
  await entered.promise
  await gateway.stop()
  await expect(publication).rejects.toThrow(/stopped/)
  expect(cancelled).toBe(true)
  await expect(gateway.withHomeGrantLease(saved, async () => {})).rejects.toThrow(/stopped/)

  const machine = await createPhoneGateway({ subtle: crypto.subtle, lan: "on", timers: realClock, now: realClock.now, random: bytes => crypto.getRandomValues(new Uint8Array(bytes)), randomId: () => crypto.randomUUID(),  scope: fixtureScope(), placement: "relay-only", machineRoute: "a".repeat(26),
    document: { load: async () => saved, save: async () => {} },
  })
  await expect(machine.withHomeGrantLease(saved, async () => {})).rejects.toThrow(/not home phone grant authority/)
  await machine.stop()
})

removeTemporaryDirectoriesAfterAll(async () => {
  await Promise.all(createdTemporaryDirectories.splice(0).map((directory) => removeTemporaryDirectory(directory, { recursive: true, force: true })))
})

test("a nonce minted before a restart answers stale, not refused, so the phone keeps its trust and asks again", async () => {
  const clock = testClock({ startsAt: Date.UTC(2026, 9, 15) })
  const pair = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"])
  const exported = await crypto.subtle.exportKey("jwk", pair.publicKey)
  const jwk = { kty: "EC" as const, crv: "P-256" as const, x: exported.x!, y: exported.y! }
  let saved: GatewayDocument = {
    enabled: true, port: 0, seal: await mintSealKey(crypto.subtle), relayKey: await mintRelayKey(crypto.subtle),
    home: { id: await mintInstallationId(testRandom(1)) },
    devices: [{ id: "device-a", name: "phone", pairedAt: "2026-10-05T00:00:00.000Z", credential: { kind: "publicKey", jwk } }],
  }
  const open = async () => {
    const runtime = createDaemonRuntime()
    const gateway = await createPhoneGateway({ subtle: crypto.subtle, lan: "on",
      scope: runtime.scope("services"), timers: clock.timers, now: clock.now,
      random: testRandom(2), randomId: testIds(0), placement: "relay-only",
      document: { load: async () => saved, save: async next => { saved = next } },
    })
    await gateway.open({ wire: async () => Response.json({ ok: true }), health: () => Response.json({ status: "ready" }) })
    return { gateway, runtime }
  }
  const headers = { "sec-fetch-site": "same-origin", "content-type": "application/json", "x-forwarded-host": "relay.test", "x-forwarded-proto": "https" }
  const nonceOf = async (gateway: Awaited<ReturnType<typeof open>>["gateway"]) =>
    (await (await gateway.answerFromAway(new Request("http://home/v1/session/nonce", { headers }))).json() as { nonce: string }).nonce
  const prove = async (gateway: Awaited<ReturnType<typeof open>>["gateway"], nonce: string, key: CryptoKey) => {
    const ts = clock.now(), fingerprint = gateway.status().fingerprint!
    const signature = Buffer.from(await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, key, new TextEncoder().encode(sessionProofMessage(nonce, "device-a", ts, { route: "home", fingerprint })))).toString("base64url")
    return gateway.answerFromAway(new Request("http://home/v1/session", { method: "POST", headers, body: JSON.stringify({ deviceId: "device-a", proof: { kind: "signature", version: 2, nonce, ts, route: "home", fingerprint, signature } }) }))
  }
  const codeOf = async (response: Response) => (await response.json() as { error: { code: string } }).error.code
  let held = await open()
  try {
    const before = await nonceOf(held.gateway)
    await held.gateway.stop(); await held.runtime.dispose()
    held = await open()
    const stale = await prove(held.gateway, before, pair.privateKey)
    expect(stale.status).toBe(409)
    expect(await codeOf(stale)).toBe(SESSION_PROOF_STALE_CODE)
    expect((await prove(held.gateway, await nonceOf(held.gateway), pair.privateKey)).status).toBe(200)
    const stranger = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"])
    const forged = await prove(held.gateway, await nonceOf(held.gateway), stranger.privateKey)
    expect(forged.status).toBe(403)
    expect(await codeOf(forged)).toBe(SESSION_REFUSED_CODE)
  } finally { await held.gateway.stop(); await held.runtime.dispose() }
})

test("a sealed pipe that pairs a phone is admitted, so a slow first session is not cut by the admission deadline", async () => {
  const clock = testClock({ startsAt: 0 })
  const gateway = await createPhoneGateway({ subtle: crypto.subtle, lan: "on", now: clock.now, random: testRandom(0), randomId: testIds(0), timers: clock.timers, scope: fixtureScope(), listen: fakeSockets().listen,
    document: { load: async () => ({ enabled: true, port: 0, devices: [], home: { id: "abcdefghijklmnopqrstuvwxyz" }, seal: TEST_SEAL, relayKey: TEST_RELAY_KEY }), save: async () => {} } })
  await gateway.open(fakeRoutes())
  const minted = gateway.mintCode()
  const code = minted.code!.code
  const fingerprint = await sealFingerprint(crypto.subtle, TEST_SEAL.publicJwk)
  const phone = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"])
  const exported = await crypto.subtle.exportKey("jwk", phone.publicKey)
  const proof = Buffer.from(await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, phone.privateKey, new TextEncoder().encode(pairingProofMessage(code, fingerprint)))).toString("base64url")
  const pair = sealedSocketPair()
  const seen = { admitted: 0, closes: [] as number[] }
  const door = gateway.openSealedPipe({ send: (bytes) => { pair.home.socket.send(bytes); return true }, close: (closed) => { seen.closes.push(closed) }, admitted: () => { seen.admitted += 1 }, buffered: () => 0 })
  pair.home.socket.addEventListener("message", (event) => door.receive(new Uint8Array(event.data as ArrayBuffer)))
  const line = await openSealedLine({ timers: clock.timers, socket: pair.phone.socket, fingerprint })
  const paired = await line.fetch("/v1/pair", { method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ code, name: "phone", publicKey: { kty: "EC", crv: "P-256", x: exported.x, y: exported.y }, proof }) })
  expect(paired.status).toBe(200)
  expect(seen.admitted).toBe(1)
  await clock.advance(SEAL_ADMISSION_DEADLINE_MS)
  expect(seen.closes).toEqual([])
  line.close()
  await gateway.stop()
})
