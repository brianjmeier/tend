import { expect, test } from "bun:test"

import { FAKE_START, fakeWorld } from "../../world/src/fake"
import { base32Of, base64UrlOf, decodeKeyPair, fromBase32, fromBase64Url } from "./keys"

test("base32 is lower-case letters and 2 to 7, and reads back to its bytes", () => {
  const bytes = Uint8Array.from({ length: 20 }, (_, at) => at * 13)
  const spelled = base32Of(bytes)
  expect(spelled).toMatch(/^[a-z2-7]{32}$/)
  expect(fromBase32(spelled)).toEqual(bytes)
  expect(base32Of(new TextEncoder().encode("f"))).toBe("my")
  expect(fromBase32("MY")).toBeNull()
  expect(fromBase32("m1")).toBeNull()
})

test("base64url has no padding, and only its own letters read back", () => {
  const bytes = Uint8Array.from([0xfb, 0xff, 0xfe, 0x01])
  expect(base64UrlOf(bytes)).toBe("-__-AQ")
  expect(fromBase64Url("-__-AQ")).toEqual(bytes)
  for (const text of ["-__-AQ==", "+//+AQ", "not base64!!", "A"]) expect(fromBase64Url(text)).toBeNull()
})

test("a key pair reads back from what was stored, and a pair that is not one does not", async () => {
  const { crypto } = fakeWorld(FAKE_START).world
  const key = await crypto.mint("sign")
  const other = await crypto.mint("sign")
  expect(decodeKeyPair(JSON.parse(JSON.stringify(key)))).toEqual(key)
  expect(decodeKeyPair({ privateJwk: key.privateJwk, publicJwk: other.publicJwk })).toBeNull()
  expect(decodeKeyPair({ privateJwk: key.publicJwk, publicJwk: key.publicJwk })).toBeNull()
  expect(decodeKeyPair({ privateJwk: key.privateJwk, publicJwk: key.privateJwk })).toBeNull()
  expect(decodeKeyPair({ privateJwk: { ...key.privateJwk, kty: "RSA" }, publicJwk: key.publicJwk })).toBeNull()
  expect(decodeKeyPair({ privateJwk: key.privateJwk })).toBeNull()
  expect(decodeKeyPair(null)).toBeNull()
  expect(decodeKeyPair({})).toBeNull()
})
