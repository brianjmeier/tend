/**
 * Pairing's pure half: the code as it is typed, the fragment as a QR
 * leaves it, the credential in storage, and the exchange's four outcomes.
 */

import { describe, expect, test } from "bun:test"

import {
  createStorageDeviceStore,
  DEVICE_STORE_KEY,
  deviceNameGuess,
  formatPairingCode,
  sealFingerprintFromHash,
  isCompletePairingCode,
  pairingCodeFromHash,
  pairWithCode,
  REFUSED_SENTENCE,
  UNREACHABLE_SENTENCE,
} from "./pairing"

describe("the code as it is typed", () => {
  test("uppercases, keeps the alphabet only, dashes after four, stops at eight", () => {
    expect(formatPairingCode("7kq4")).toBe("7KQ4")
    expect(formatPairingCode("7kq4m")).toBe("7KQ4-M")
    expect(formatPairingCode("7KQ4-M2XD")).toBe("7KQ4-M2XD")
    expect(formatPairingCode("7kq4 m2xd extra")).toBe("7KQ4-M2XD")
    /* 0, O, 1, I, L are not in the alphabet — they drop, not confuse. */
    expect(formatPairingCode("0O1IL7KQ4")).toBe("7KQ4")
    expect(formatPairingCode("")).toBe("")
  })

  test("is complete only as XXXX-XXXX", () => {
    expect(isCompletePairingCode("7KQ4-M2XD")).toBe(true)
    expect(isCompletePairingCode("7KQ4-M2X")).toBe(false)
    expect(isCompletePairingCode("7kq4-m2xd")).toBe(false)
    /* The desk never mints 0/O/1/I/L; the field refuses them the same way. */
    expect(isCompletePairingCode("ILO0-1234")).toBe(false)
  })
})

describe("the fragment", () => {
  test("reads #pair=<code> back as a formatted code", () => {
    expect(pairingCodeFromHash("#pair=7KQ4-M2XD")).toBe("7KQ4-M2XD")
    expect(pairingCodeFromHash("#pair=7kq4m2xd")).toBe("7KQ4-M2XD")
    expect(pairingCodeFromHash("#pair=%E0%A4%A")).toBeNull()
    expect(pairingCodeFromHash("#pair=7KQ4%2DM2XD")).toBe("7KQ4-M2XD")
  })

  test("is null without a whole code", () => {
    expect(pairingCodeFromHash("")).toBeNull()
    expect(pairingCodeFromHash("#other")).toBeNull()
    expect(pairingCodeFromHash("#pair=7KQ4")).toBeNull()
  })

  test("carries the seal's fingerprint beside the code, and only a whole one", () => {
    const key = "abcdefghijklmnopqrstuvwxyz234567"
    expect(pairingCodeFromHash(`#pair=7KQ4-M2XD&key=${key}`)).toBe("7KQ4-M2XD")
    expect(sealFingerprintFromHash(`#pair=7KQ4-M2XD&key=${key}`)).toBe(key)
    expect(sealFingerprintFromHash(`#key=${key}`)).toBe(key)
    expect(sealFingerprintFromHash("#pair=7KQ4-M2XD")).toBeNull()
    expect(sealFingerprintFromHash("#pair=7KQ4-M2XD&key=short")).toBeNull()
    expect(sealFingerprintFromHash(`#pair=7KQ4-M2XD&key=${key}0`)).toBeNull()
  })
})

test("the device name is a short guess from the user agent", () => {
  expect(deviceNameGuess("Mozilla/5.0 (Linux; Android 14; Pixel 8)")).toBe(
    "Android device",
  )
  expect(deviceNameGuess("Mozilla/5.0 (iPhone; CPU iPhone OS 17_0)")).toBe("iPhone")
  expect(deviceNameGuess("Mozilla/5.0 (Macintosh; Intel Mac OS X)")).toBe(
    "Mac browser",
  )
  expect(deviceNameGuess("curl/8.0")).toBe("Device")
  /* iPadOS Safari and WKWebView both claim to be a Macintosh. */
  expect(deviceNameGuess("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)", 5)).toBe("iPad")
  expect(deviceNameGuess("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)", 0)).toBe(
    "Mac browser",
  )
})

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

describe("the device store", () => {
  test("round-trips the device and forgets on null", () => {
    const storage = memoryStorage()
    const store = createStorageDeviceStore(storage)
    expect(store.read()).toBeNull()
    const secret = { deviceId: "dev-1", credential: { kind: "secret" as const, token: "t".repeat(48) } }
    store.write(secret)
    expect(JSON.parse(storage.getItem(DEVICE_STORE_KEY)!)).toEqual(secret)
    expect(store.read()).toEqual(secret)
    const key = { deviceId: "dev-2", credential: { kind: "key" as const } }
    store.write(key)
    expect(store.read()).toEqual(key)
    store.write(null)
    expect(storage.getItem(DEVICE_STORE_KEY)).toBeNull()
  })

  test("reads the shape before sessions as a secret, and a malformed entry as nothing", () => {
    const storage = memoryStorage()
    storage.setItem(DEVICE_STORE_KEY, JSON.stringify({ token: "t".repeat(48), deviceId: "dev-1" }))
    expect(createStorageDeviceStore(storage).read()).toEqual({
      deviceId: "dev-1",
      credential: { kind: "secret", token: "t".repeat(48) },
    })
    storage.setItem(DEVICE_STORE_KEY, "{not json")
    expect(createStorageDeviceStore(storage).read()).toBeNull()
    storage.setItem(DEVICE_STORE_KEY, JSON.stringify({ token: 1 }))
    expect(createStorageDeviceStore(storage).read()).toBeNull()
    storage.setItem(DEVICE_STORE_KEY, JSON.stringify({ deviceId: "d", credential: { kind: "other" } }))
    expect(createStorageDeviceStore(storage).read()).toBeNull()
  })
})

describe("the exchange", () => {
  const answering =
    (response: () => Response) =>
    async (path: string, init?: RequestInit): Promise<Response> => {
      expect(path).toBe("/v1/pair")
      expect(init?.method).toBe("POST")
      expect(JSON.parse(init?.body as string)).toEqual({
        code: "7KQ4-M2XD",
        name: "Android phone",
      })
      return response()
    }

  test("a 200 with a secret pairs a page that offered no key", async () => {
    const outcome = await pairWithCode({
      fetch: answering(() =>
        Response.json({ token: "t".repeat(48), deviceId: "dev-1" }),
      ),
      code: "7KQ4-M2XD",
      name: "Android phone",
    })
    expect(outcome).toEqual({
      kind: "paired",
      device: { token: "t".repeat(48), deviceId: "dev-1" },
    })
  })

  test("a page that offered a key sends it and gets no secret back", async () => {
    const publicKey = { kty: "EC", crv: "P-256", x: "x", y: "y" }
    const outcome = await pairWithCode({
      fetch: async (path, init) => {
        expect(path).toBe("/v1/pair")
        expect(JSON.parse(init?.body as string)).toEqual({
          code: "7KQ4-M2XD",
          name: "iPad",
          publicKey,
        })
        return Response.json({ deviceId: "dev-9" })
      },
      code: "7KQ4-M2XD",
      name: "iPad",
      publicKey,
    })
    expect(outcome).toEqual({ kind: "paired", device: { deviceId: "dev-9" } })
    /* A secret coming back to a key-holding page is not a Tend answering. */
    const odd = await pairWithCode({
      fetch: async () => Response.json({ deviceId: "dev-9", token: "t".repeat(48) }),
      code: "7KQ4-M2XD",
      name: "iPad",
      publicKey,
    })
    expect(odd.kind).toBe("unreachable")
  })

  test("a 403 or a 429 is the refusal sentence", async () => {
    for (const status of [403, 429]) {
      const outcome = await pairWithCode({
        fetch: answering(() =>
          Response.json({ error: { code: "pair-refused", message: "no" } }, { status }),
        ),
        code: "7KQ4-M2XD",
        name: "Android phone",
      })
      expect(outcome).toEqual({ kind: "refused", message: REFUSED_SENTENCE })
    }
  })

  test("anything else — a 404 socket, a thrown fetch, a 200 without a token — is not answering", async () => {
    const cases: (() => Response)[] = [
      () => new Response(null, { status: 404 }),
      () => Response.json({ hello: true }),
    ]
    for (const response of cases) {
      const outcome = await pairWithCode({
        fetch: answering(response),
        code: "7KQ4-M2XD",
        name: "Android phone",
      })
      expect(outcome).toEqual({ kind: "unreachable", message: UNREACHABLE_SENTENCE })
    }
    const thrown = await pairWithCode({
      fetch: () => Promise.reject(new TypeError("Failed to fetch")),
      code: "7KQ4-M2XD",
      name: "Android phone",
    })
    expect(thrown).toEqual({ kind: "unreachable", message: UNREACHABLE_SENTENCE })
  })
})
