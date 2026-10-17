import { testClock } from "../../../protocol/src/test-clock"
import { describe, expect, test } from "bun:test"

import {
  createDeviceCredentialPort,
  createMemoryKeyVault,
  createSessionPort,
  createStorageDeviceStore,
  DEVICE_STORE_KEY,
  type StoredDevice,
} from "./device-credential"
import { sessionProofMessage, type LineAudience } from "../../../protocol/src/phone-gateway-wire"

const HOME: LineAudience = { route: "home", fingerprint: "abcdefghijklmnopqrstuvwxyz234567" }
const MACHINE: LineAudience = { route: "cdefghijklmnopqrstuvwxyzab", fingerprint: "bcdefghijklmnopqrstuvwxyz234567a" }

const memoryStorage = (): Storage => {
  const map = new Map<string, string>()
  return {
    get length() {
      return map.size
    },
    clear: () => map.clear(),
    getItem: (key) => map.get(key) ?? null,
    key: (index) => [...map.keys()][index] ?? null,
    removeItem: (key) => {
      map.delete(key)
    },
    setItem: (key, value) => {
      map.set(key, value)
    },
  }
}

const fakeSubtle = () => {
  const signed: string[] = []
  const privateKey = { type: "private" } as CryptoKey
  const publicKey = { type: "public" } as CryptoKey
  const subtle = {
    generateKey: async () => ({ privateKey, publicKey }),
    exportKey: async () => ({ kty: "EC", crv: "P-256", x: "X", y: "Y", ext: true }),
    sign: async (_algorithm: unknown, key: CryptoKey, data: BufferSource) => {
      expect(key).toBe(privateKey)
      const message = new TextDecoder().decode(data as Uint8Array)
      signed.push(message)
      return new TextEncoder().encode(message).buffer as ArrayBuffer
    },
  } as unknown as SubtleCrypto
  return { subtle, signed }
}

describe("the device credential", () => {
  test("the home's fingerprint is remembered beside the device, and read back only whole", async () => {
    const storage = memoryStorage()
    const store = createStorageDeviceStore(storage)
    const { subtle } = fakeSubtle()
    const port = createDeviceCredentialPort({ subtle, vault: createMemoryKeyVault(), store, now: testClock({ startsAt: 0 }).now })
    const fingerprint = "abcdefghijklmnopqrstuvwxyz234567"
    const device = await (await port.enrol()).remember("dev-9", { fingerprint })
    expect(device.home).toEqual({ fingerprint })
    expect(port.remembered()).toEqual(device)
    storage.setItem(DEVICE_STORE_KEY, JSON.stringify({ deviceId: "old", credential: { kind: "key" } }))
    expect(port.remembered()).toEqual({ deviceId: "old" })
    storage.setItem(DEVICE_STORE_KEY, JSON.stringify({ deviceId: "odd", credential: { kind: "key" }, home: { fingerprint: "nope" } }))
    expect(port.remembered()).toEqual({ deviceId: "odd" })
  })

  test("a saved secret device reads as no device", () => {
    const storage = memoryStorage()
    const store = createStorageDeviceStore(storage)
    storage.setItem(DEVICE_STORE_KEY, JSON.stringify({ deviceId: "d", token: "t".repeat(48) }))
    expect(store.read()).toBeNull()
    storage.setItem(DEVICE_STORE_KEY, JSON.stringify({ deviceId: "d", credential: { kind: "secret", token: "t".repeat(48) } }))
    expect(store.read()).toBeNull()
  })

  test("https: a keypair is enrolled, its public half sent, the private half signs the proof", async () => {
    const { subtle, signed } = fakeSubtle()
    const vault = createMemoryKeyVault()
    const store = createStorageDeviceStore(memoryStorage())
    const port = createDeviceCredentialPort({ subtle, vault, store, now: testClock({ startsAt: 1_700 }).now })
    const enrolment = await port.enrol()
    expect(enrolment.publicKey).toEqual({ kty: "EC", crv: "P-256", x: "X", y: "Y" })
    const device = await enrolment.remember("dev-2", { fingerprint: "a".repeat(32) })
    expect(device).toEqual({ deviceId: "dev-2", home: { fingerprint: "a".repeat(32) } })
    expect(await vault.load("dev-2")).not.toBeNull()
    const proof = await port.prove(device, { nonce: "nonce-1", audience: HOME })
    const forMachine = await port.prove(device, { nonce: "nonce-2", audience: MACHINE })
    expect(signed).toEqual([
      sessionProofMessage("nonce-1", "dev-2", 1_700, HOME),
      sessionProofMessage("nonce-2", "dev-2", 1_700, MACHINE),
    ])
    expect(proof).toMatchObject({ kind: "signature", version: 2, nonce: "nonce-1", ts: 1_700, route: "home", fingerprint: HOME.fingerprint })
    expect(forMachine).toMatchObject({ kind: "signature", version: 2, nonce: "nonce-2", route: MACHINE.route, fingerprint: MACHINE.fingerprint })
    if (proof?.kind === "signature") expect(proof.signature).toMatch(/^[A-Za-z0-9_-]+$/)
    expect(signed).toHaveLength(2)
    await port.forget()
    expect(await vault.load("dev-2")).toBeNull()
    expect(await port.prove(device, { nonce: "nonce-3", audience: HOME })).toBeNull()
  })
})

describe("the session port", () => {
  test("aborting an opening cancels its nonce request and never sends a later proof", async () => {
    const clock = testClock({ startsAt: 0 }), store = createStorageDeviceStore(memoryStorage())
    const credential = createDeviceCredentialPort({ subtle: fakeSubtle().subtle, vault: createMemoryKeyVault(), store, now: clock.now })
    const device = await (await credential.enrol()).remember("dev", { fingerprint: "a".repeat(32) })
    const abort = new AbortController()
    let cancelled = false
    const paths: string[] = []
    const session = createSessionPort({ device, credential, fetch: async (path, init) => {
      paths.push(path)
      await new Promise<void>((_resolve, reject) => init?.signal?.addEventListener("abort", () => { cancelled = true; reject(init.signal!.reason) }, { once: true }))
      return Response.json({ nonce: "stale" })
    } })
    const opening = session.open(abort.signal)
    abort.abort()
    expect(await opening).toEqual({ kind: "unreachable" })
    expect(cancelled).toBe(true)
    expect(paths).toEqual(["/v1/session/nonce"])
  })
  const credentialFor = (subtle: SubtleCrypto) =>
    createDeviceCredentialPort({
      subtle,
      vault: createMemoryKeyVault(),
      store: createStorageDeviceStore(memoryStorage()),
      now: testClock({ startsAt: 0 }).now,
    })
  const enrolledKey = async () => {
    const credential = credentialFor(fakeSubtle().subtle)
    return { credential, device: await (await credential.enrol()).remember("dev-key", { fingerprint: "a".repeat(32) }) }
  }
  const nonceAnswer = () =>
    Response.json({ nonce: "n-1" }, { headers: { "tend-line-audience": `home.${HOME.fingerprint}` } })

  test("a key device asks for a nonce and signs it for the audience its door names", async () => {
    const { subtle, signed } = fakeSubtle()
    const credential = credentialFor(subtle)
    const device = await (await credential.enrol()).remember("dev-2", { fingerprint: "a".repeat(32) })
    const paths: string[] = []
    const proofs: unknown[] = []
    const port = createSessionPort({
      fetch: async (path, init) => {
        paths.push(path)
        if (path === "/v1/session/nonce") {
          return Response.json({ nonce: "n-1" }, { headers: { "tend-line-audience": `${MACHINE.route}.${MACHINE.fingerprint}` } })
        }
        proofs.push((JSON.parse(init?.body as string) as { proof: unknown }).proof)
        return Response.json({ deviceId: "dev-2", expiresAt: "2026-08-30T10:00:00.000Z" })
      },
      credential,
      device,
    })
    expect((await port.open()).kind).toBe("opened")
    expect(paths).toEqual(["/v1/session/nonce", "/v1/session"])
    expect(proofs).toEqual([expect.objectContaining({ kind: "signature", version: 2, nonce: "n-1", route: MACHINE.route, fingerprint: MACHINE.fingerprint })])
    expect(signed[0]).toStartWith("tend-session/2.n-1.dev-2.")
    expect(signed[0]).toEndWith(`.${MACHINE.route}.${MACHINE.fingerprint}`)
  })

  test("a door that names no audience is an out-of-date Tend app on this phone: nothing is signed or sent, and the key stays", async () => {
    const { subtle, signed } = fakeSubtle()
    const credential = credentialFor(subtle)
    const device = await (await credential.enrol()).remember("dev-2", { fingerprint: "a".repeat(32) })
    for (const audience of [undefined, "home", `home.${HOME.fingerprint}.extra`]) {
      const paths: string[] = []
      const port = createSessionPort({
        fetch: async (path) => {
          paths.push(path)
          return Response.json({ nonce: "n-1" }, audience === undefined ? {} : { headers: { "tend-line-audience": audience } })
        },
        credential,
        device,
      })
      expect(await port.open()).toEqual({ kind: "outdated" })
      expect(paths).toEqual(["/v1/session/nonce"])
    }
    expect(signed).toEqual([])
    expect(credential.remembered()).toEqual(device)
  })

  test("the daemon's refusals become the port's words", async () => {
    const { credential, device } = await enrolledKey()
    const answering = (status: number) =>
      createSessionPort({
        fetch: async (path) => path === "/v1/session/nonce" ? nonceAnswer() : new Response("{}", { status }),
        credential,
        device,
      })
    expect(await answering(401).open()).toEqual({ kind: "unreachable" })
    expect(await answering(403).open()).toEqual({ kind: "refused" })
    expect(await answering(503).open()).toEqual({ kind: "unreachable" })
    for (const status of [426, 403, 400]) {
      const outdated = createSessionPort({
        fetch: async (path) => path === "/v1/session/nonce" ? nonceAnswer() : Response.json({ error: { code: "session-proof-outdated", message: "Update Tend." } }, { status }),
        credential,
        device,
      })
      expect(await outdated.open()).toEqual({ kind: "outdated" })
    }
    const thrown = createSessionPort({
      fetch: async () => {
        throw new TypeError("Failed to fetch")
      },
      credential,
      device,
    })
    expect(await thrown.open()).toEqual({ kind: "unreachable" })
  })

  test("only an explicit unknown-device verdict from session opening is authoritative", async () => {
    const { credential, device } = await enrolledKey()
    for (const [status, code, kind] of [[401, "device-unpaired", "unpaired"], [403, "device-unpaired", "refused"],
      [401, "session-expired", "unreachable"], [403, "session-refused", "refused"], [409, "session-proof-stale", "stale"],
      [403, "session-proof-stale", "refused"]] as const) {
      const port = createSessionPort({ fetch: async (path) => path === "/v1/session/nonce" ? nonceAnswer() : Response.json({ error: { code } }, { status }),
        credential, device })
      expect(await port.open()).toEqual({ kind })
    }
  })

  test("a missing local private key cannot authorize automatic forgetting", async () => {
    const { subtle } = fakeSubtle()
    const credential = credentialFor(subtle)
    const device: StoredDevice = { deviceId: "missing-key" }
    const paths: string[] = []
    const port = createSessionPort({ fetch: async path => {
      paths.push(path)
      return Response.json({ nonce: "n-1" }, { headers: { "tend-line-audience": `home.${HOME.fingerprint}` } })
    }, credential, device })
    expect(await port.open()).toEqual({ kind: "unavailable" })
    expect(paths).toEqual(["/v1/session/nonce"])
  })

  test("a missing local key opens as unavailable, and a 403 from HOME as refused", async () => {
    const { credential, device } = await enrolledKey()
    const answers = (credentialWithKey: ReturnType<typeof credentialFor>) => createSessionPort({
      fetch: async path => path === "/v1/session/nonce"
        ? nonceAnswer()
        : Response.json({ error: { code: "session-refused" } }, { status: 403 }),
      credential: credentialWithKey,
      device,
    })
    expect(await answers(credentialFor(fakeSubtle().subtle)).open()).toEqual({ kind: "unavailable" })
    expect(await answers(credential).open()).toEqual({ kind: "refused" })
  })

  test("a malformed successful session answer is unreachable", async () => {
    const { credential, device } = await enrolledKey()
    const port = createSessionPort({
      fetch: async (path) => path === "/v1/session/nonce" ? nonceAnswer() : Response.json({ deviceId: "dev-key" }),
      credential,
      device,
    })
    expect(await port.open()).toEqual({ kind: "unreachable" })
  })
})
