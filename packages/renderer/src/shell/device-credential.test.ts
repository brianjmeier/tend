/**
 * The phone's credential: which kind a page gets, what it sends at
 * pairing, how it proves a session, and what the session port makes of the
 * daemon's answers. A fake `subtle` stands in for WebCrypto.
 */
import { describe, expect, test } from "bun:test"

import {
  createDeviceCredentialPort,
  createMemoryKeyVault,
  createSessionPort,
  createStorageDeviceStore,
  DEVICE_STORE_KEY,
  proofMessage,
  type StoredDevice,
} from "./device-credential"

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

/** A `subtle` that signs by echoing the message — enough to see what the
 *  port asks it to sign and with which key. */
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
    const port = createDeviceCredentialPort({ subtle: undefined, vault: createMemoryKeyVault(), store })
    const fingerprint = "abcdefghijklmnopqrstuvwxyz234567"
    const device = await (await port.enrol()).remember("dev-9", "s".repeat(48), { fingerprint })
    expect(device.home).toEqual({ fingerprint })
    expect(port.remembered()).toEqual(device)
    /* A device remembered before the seal existed has no home to name. */
    storage.setItem(DEVICE_STORE_KEY, JSON.stringify({ deviceId: "old", credential: { kind: "key" } }))
    expect(port.remembered()).toEqual({ deviceId: "old", credential: { kind: "key" } })
    /* A mangled fingerprint is no home at all. */
    storage.setItem(DEVICE_STORE_KEY, JSON.stringify({ deviceId: "odd", credential: { kind: "key" }, home: { fingerprint: "nope" } }))
    expect(port.remembered()).toEqual({ deviceId: "odd", credential: { kind: "key" } })
  })

  test("plain http: no key, the secret the daemon minted is what is kept and proven", async () => {
    const store = createStorageDeviceStore(memoryStorage())
    const port = createDeviceCredentialPort({ subtle: undefined, vault: createMemoryKeyVault(), store })
    expect(port.mode()).toBe("secret")
    const enrolment = await port.enrol()
    expect(enrolment.publicKey).toBeUndefined()
    await expect(enrolment.remember("dev-1", undefined)).rejects.toThrow()
    const device = await enrolment.remember("dev-1", "s".repeat(48))
    expect(port.remembered()).toEqual(device)
    expect(await port.prove(device, "ignored")).toEqual({ kind: "secret", secret: "s".repeat(48) })
    await port.forget()
    expect(port.remembered()).toBeNull()
  })

  test("https: a keypair is enrolled, its public half sent, the private half signs the proof", async () => {
    const { subtle, signed } = fakeSubtle()
    const vault = createMemoryKeyVault()
    const store = createStorageDeviceStore(memoryStorage())
    const port = createDeviceCredentialPort({ subtle, vault, store, now: () => 1_700 })
    expect(port.mode()).toBe("key")
    const enrolment = await port.enrol()
    expect(enrolment.publicKey).toEqual({ kty: "EC", crv: "P-256", x: "X", y: "Y" })
    const device = await enrolment.remember("dev-2", undefined)
    expect(device).toEqual({ deviceId: "dev-2", credential: { kind: "key" } })
    expect(await vault.load("dev-2")).not.toBeNull()
    const proof = await port.prove(device, "nonce-1")
    expect(proof?.kind).toBe("signature")
    expect(signed).toEqual([proofMessage("nonce-1", "dev-2", 1_700)])
    if (proof?.kind === "signature") {
      expect(proof.nonce).toBe("nonce-1")
      expect(proof.ts).toBe(1_700)
      expect(proof.signature).toMatch(/^[A-Za-z0-9_-]+$/)
    }
    await port.forget()
    expect(await vault.load("dev-2")).toBeNull()
    /* A key device whose vault lost the key cannot prove anything. */
    expect(await port.prove(device, "nonce-2")).toBeNull()
  })
})

describe("the session port", () => {
  const secretDevice: StoredDevice = {
    deviceId: "dev-1",
    credential: { kind: "secret", token: "s".repeat(48) },
  }
  const credentialFor = (subtle: SubtleCrypto | undefined) =>
    createDeviceCredentialPort({
      subtle,
      vault: createMemoryKeyVault(),
      store: createStorageDeviceStore(memoryStorage()),
    })

  test("a secret device posts its secret and reads the cookie's life", async () => {
    const calls: Array<{ path: string; body?: unknown }> = []
    const port = createSessionPort({
      fetch: async (path, init) => {
        calls.push({ path, ...(init?.body === undefined ? {} : { body: JSON.parse(init.body as string) }) })
        return Response.json({ deviceId: "dev-1", expiresAt: "2026-08-30T10:00:00.000Z" })
      },
      credential: credentialFor(undefined),
      device: secretDevice,
    })
    expect(await port.open()).toEqual({ kind: "opened", expiresAt: Date.parse("2026-08-30T10:00:00.000Z") })
    expect(calls).toEqual([
      { path: "/v1/session", body: { deviceId: "dev-1", proof: { kind: "secret", secret: "s".repeat(48) } } },
    ])
  })

  test("a key device asks for a nonce first and signs it", async () => {
    const { subtle } = fakeSubtle()
    const credential = credentialFor(subtle)
    const device = await (await credential.enrol()).remember("dev-2", undefined)
    const paths: string[] = []
    const port = createSessionPort({
      fetch: async (path, init) => {
        paths.push(path)
        if (path === "/v1/session/nonce") return Response.json({ nonce: "n-1" })
        const body = JSON.parse(init?.body as string) as { proof: { kind: string; nonce: string } }
        expect(body.proof.kind).toBe("signature")
        expect(body.proof.nonce).toBe("n-1")
        return Response.json({ deviceId: "dev-2", expiresAt: "2026-08-30T10:00:00.000Z" })
      },
      credential,
      device,
    })
    expect((await port.open()).kind).toBe("opened")
    expect(paths).toEqual(["/v1/session/nonce", "/v1/session"])
  })

  test("the daemon's refusals become the port's words", async () => {
    const answering = (status: number) =>
      createSessionPort({
        fetch: async () => new Response("{}", { status }),
        credential: credentialFor(undefined),
        device: secretDevice,
      })
    expect(await answering(401).open()).toEqual({ kind: "unpaired" })
    expect(await answering(403).open()).toEqual({ kind: "refused" })
    expect(await answering(503).open()).toEqual({ kind: "unreachable" })
    const thrown = createSessionPort({
      fetch: async () => {
        throw new TypeError("Failed to fetch")
      },
      credential: credentialFor(undefined),
      device: secretDevice,
    })
    expect(await thrown.open()).toEqual({ kind: "unreachable" })
  })

  test("a malformed successful session answer is unreachable", async () => {
    const port = createSessionPort({
      fetch: async () => Response.json({ deviceId: "dev-1" }),
      credential: credentialFor(undefined),
      device: secretDevice,
    })
    expect(await port.open()).toEqual({ kind: "unreachable" })
  })
})
