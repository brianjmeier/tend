import { expect, test } from "bun:test"

import {
  ROUTE_CONTROL_FRAME_BOUND,
  claimMessage,
  decodeRelayKey,
  encodeRouteControl,
  isRouteId,
  isRouteNonce,
  mintRelayKey,
  parseRouteControl,
  parseRoutePath,
  routeBase,
  routeIdOf,
  routePath,
  signClaim,
  verifyClaim,
  type RouteClaim,
  type RouteControl,
  encodePipeAck,
  parsePipeAck,
  ROUTE_PIPE_BACKLOG_BOUND,
} from "./route-relay-wire"

const subtle = crypto.subtle
const HOST = "relay.example"
const NONCE = "a".repeat(43)
const OTHER_NONCE = "b".repeat(43)

test("a route id is 26 base32 letters, stable for a key and different for another key", async () => {
  const first = await mintRelayKey(subtle)
  const second = await mintRelayKey(subtle)
  const id = await routeIdOf(subtle, first.publicJwk)
  expect(id).toMatch(/^[a-z2-7]{26}$/)
  expect(isRouteId(id)).toBe(true)
  expect(await routeIdOf(subtle, first.publicJwk)).toBe(id)
  expect(await routeIdOf(subtle, second.publicJwk)).not.toBe(id)
  expect(isRouteId("A".repeat(26))).toBe(false)
  expect(isRouteId("a".repeat(25))).toBe(false)
  expect(isRouteId(26)).toBe(false)
})

test("a claim message names the relay's host", () => {
  expect(claimMessage("relay.example", NONCE, "a".repeat(26))).toBe(`tend-route-claim/2.relay.example.${NONCE}.${"a".repeat(26)}`)
})

test("a claim is signed and verified only over a 43-character base64url nonce", async () => {
  expect(isRouteNonce(NONCE)).toBe(true)
  expect(isRouteNonce("a".repeat(42))).toBe(false)
  expect(isRouteNonce("a".repeat(44))).toBe(false)
  for (const bad of [".", "=", "+", "/"]) {
    expect(isRouteNonce(`a${bad}${"a".repeat(41)}`)).toBe(false)
  }
  const key = await mintRelayKey(subtle)
  const route = await routeIdOf(subtle, key.publicJwk)
  const dotted = `a.${"a".repeat(41)}`
  await expect(signClaim(subtle, key, HOST, dotted, route)).rejects.toThrow()
  const claim = await signClaim(subtle, key, HOST, NONCE, route)
  expect(await verifyClaim(subtle, HOST, route, dotted, claim)).toBe(false)
})

test("a claim signed for one relay is refused by another", async () => {
  const key = await mintRelayKey(subtle)
  const route = await routeIdOf(subtle, key.publicJwk)
  const claim = await signClaim(subtle, key, "relay-a.example", NONCE, route)
  expect(await verifyClaim(subtle, "relay-a.example", route, NONCE, claim)).toBe(true)
  expect(await verifyClaim(subtle, "relay-b.example", route, NONCE, claim)).toBe(false)
})

test("a claim signed by the route's own key verifies", async () => {
  const key = await mintRelayKey(subtle)
  const route = await routeIdOf(subtle, key.publicJwk)
  const claim = await signClaim(subtle, key, HOST, NONCE, route)
  expect(claim.t).toBe("claim")
  expect(claim.publicKey).toEqual({ kty: "EC", crv: "P-256", x: key.publicJwk.x!, y: key.publicJwk.y! })
  expect(claim.publicKey).not.toHaveProperty("d")
  expect(await verifyClaim(subtle, HOST, route, NONCE, claim)).toBe(true)
})

test("a claim is refused for another route, another nonce, a key that does not hash to the route, a public key carrying d, and a malformed signature", async () => {
  const key = await mintRelayKey(subtle)
  const other = await mintRelayKey(subtle)
  const route = await routeIdOf(subtle, key.publicJwk)
  const otherRoute = await routeIdOf(subtle, other.publicJwk)
  const claim = await signClaim(subtle, key, HOST, NONCE, route)
  expect(await verifyClaim(subtle, HOST, otherRoute, NONCE, claim)).toBe(false)
  expect(await verifyClaim(subtle, HOST, route, OTHER_NONCE, claim)).toBe(false)
  const foreign = await signClaim(subtle, other, HOST, NONCE, otherRoute)
  expect(await verifyClaim(subtle, HOST, route, NONCE, foreign)).toBe(false)
  const carrying = { ...claim, publicKey: { ...claim.publicKey, d: "AA" } } as unknown as RouteClaim
  expect(await verifyClaim(subtle, HOST, route, NONCE, carrying)).toBe(false)
  for (const signature of ["not base64!!", "", "AAAA", "=", claim.signature.slice(0, -2)]) {
    expect(await verifyClaim(subtle, HOST, route, NONCE, { ...claim, signature })).toBe(false)
  }
  for (const host of ["", "/", "relay.example/other"]) {
    expect(await verifyClaim(subtle, host, route, NONCE, claim)).toBe(false)
  }
})

test("route paths parse only in their exact forms", () => {
  const route = "a".repeat(26)
  expect(routePath(route, "endpoint")).toBe(`/r/${route}/endpoint`)
  expect(routePath(route, "pipe")).toBe(`/r/${route}/pipe`)
  expect(routeBase(route)).toBe(`/r/${route}`)
  expect(parseRoutePath(`/r/${route}/endpoint`)).toEqual({ route, door: "endpoint" })
  expect(parseRoutePath(`/r/${route}/pipe`)).toEqual({ route, door: "pipe" })
  expect(parseRoutePath(`/r/${route}/`)).toEqual({ door: "page", route })
  expect(parseRoutePath(`/r/${route}`)).toEqual({ door: "page", route })
  const refused = [
    `/r/${"a".repeat(25)}/pipe`,
    `/r/${route}/pipe/`,
    `/h/${route}/pipe`,
    `/i/x/m/${route}/pipe`,
    `/r/${route}/other`,
    `/r/${route}/pipe/extra`,
    `/r/${route.toUpperCase()}/pipe`,
    `/r/${route}/Endpoint`,
  ]
  for (const path of refused) expect(parseRoutePath(path)).toBeUndefined()
})

test("route controls parse only in their exact shapes", async () => {
  const key = await mintRelayKey(subtle)
  const route = await routeIdOf(subtle, key.publicJwk)
  const claim = await signClaim(subtle, key, HOST, NONCE, route)
  const accepted: RouteControl[] = [
    { t: "challenge", nonce: NONCE },
    claim,
    { t: "hello", origin: "https://relay.example", base: `/r/${route}`, version: "1.2.3", doors: ["pipe"] },
    { t: "ping", nonce: 3 },
    { t: "pong", nonce: 3 },
    { t: "pipe-open", id: 7 },
    { t: "pipe-close", id: 7, code: 1000, reason: "done" },
    { t: "refused", reason: "no room" },
  ]
  for (const control of accepted) {
    expect(parseRouteControl(encodeRouteControl(control))).toEqual(control)
    expect(parseRouteControl(JSON.stringify({ ...control, extra: 1 }))).toBeUndefined()
  }
  const refused = [
    { t: "ping", nonce: 1.5 },
    { t: "pong", nonce: Number.MAX_SAFE_INTEGER + 1 },
    { t: "pipe-open", id: -1 },
    { t: "pipe-open", id: 2 ** 32 },
    { t: "pipe-close", id: 1, code: 999, reason: "x" },
    { t: "pipe-close", id: 1, code: 5000, reason: "x" },
    { t: "hello", origin: "o", base: "b", version: "v", doors: ["pipe", "pipe"] },
    { t: "hello", origin: "o", base: "b", version: "v", doors: ["hosts"] },
    { t: "challenge", nonce: "n".repeat(4097) },
    { t: "refused", reason: "r".repeat(4097) },
    { t: "claim", publicKey: claim.publicKey, signature: "s", extra: 1 },
    { t: "claim", publicKey: { ...claim.publicKey, d: "AA" }, signature: "s" },
    { t: "unknown" },
  ]
  for (const control of refused) expect(parseRouteControl(JSON.stringify(control))).toBeUndefined()
  expect(parseRouteControl("not json")).toBeUndefined()
  expect(parseRouteControl("x".repeat(ROUTE_CONTROL_FRAME_BOUND + 1))).toBeUndefined()
})

test("a fixed public point hashes to its known route id", async () => {
  const publicJwk: JsonWebKey = {
    kty: "EC",
    crv: "P-256",
    x: "2KHUwJeiQzvCXvkDY6pu1weHaBZiVJnbuLJWCCIzBCY",
    y: "lYE5FpTpIDJlz6zRNONfPysAT7N7DOKTYQnVLNRoGpw",
  }
  expect(await routeIdOf(subtle, publicJwk)).toBe("aujn3t7wcvk7zz5nk6u2tg4svk")
})

test("a claim's signature is 64 bytes once base64url-decoded", async () => {
  const key = await mintRelayKey(subtle)
  const route = await routeIdOf(subtle, key.publicJwk)
  const claim = await signClaim(subtle, key, HOST, NONCE, route)
  expect(Buffer.from(claim.signature, "base64url").byteLength).toBe(64)
})

test("a claim keeping its valid signature but another key's point is refused", async () => {
  const key = await mintRelayKey(subtle)
  const other = await mintRelayKey(subtle)
  const route = await routeIdOf(subtle, key.publicJwk)
  const claim = await signClaim(subtle, key, HOST, NONCE, route)
  const swapped: RouteClaim = {
    ...claim,
    publicKey: { kty: "EC", crv: "P-256", x: other.publicJwk.x!, y: other.publicJwk.y! },
  }
  expect(await verifyClaim(subtle, HOST, route, NONCE, swapped)).toBe(false)
})

test("a signature carrying = padding is refused", async () => {
  const key = await mintRelayKey(subtle)
  const route = await routeIdOf(subtle, key.publicJwk)
  const claim = await signClaim(subtle, key, HOST, NONCE, route)
  expect(await verifyClaim(subtle, HOST, route, NONCE, { ...claim, signature: `${claim.signature}=` })).toBe(false)
})

test("a relay key round-trips through its decoder and a mismatched pair is refused", async () => {
  const key = await mintRelayKey(subtle)
  const other = await mintRelayKey(subtle)
  expect(decodeRelayKey(key)).toEqual(key)
  expect(decodeRelayKey(JSON.parse(JSON.stringify(key)))).toEqual(key)
  expect(decodeRelayKey({ privateJwk: key.privateJwk, publicJwk: other.publicJwk })).toBeUndefined()
  expect(decodeRelayKey({ privateJwk: key.publicJwk, publicJwk: key.publicJwk })).toBeUndefined()
  expect(decodeRelayKey({ privateJwk: key.privateJwk, publicJwk: { ...key.publicJwk, d: "AA" } })).toBeUndefined()
  expect(decodeRelayKey({ privateJwk: { ...key.privateJwk, kty: "RSA" }, publicJwk: key.publicJwk })).toBeUndefined()
  expect(decodeRelayKey({ privateJwk: key.privateJwk })).toBeUndefined()
  expect(decodeRelayKey(null)).toBeUndefined()
  expect(decodeRelayKey({})).toBeUndefined()
})

test("a pipe acknowledgement is one positive count within the backlog bound, in either key order", () => {
  expect(parsePipeAck(encodePipeAck(65_620))).toBe(65_620)
  expect(parsePipeAck('{"bytes":65620,"t":"ack"}')).toBe(65_620)
  for (const text of ['{"t":"ack","bytes":0}', `{"t":"ack","bytes":${ROUTE_PIPE_BACKLOG_BOUND + 1}}`, '{"t":"ack","bytes":1,"id":2}', '{"t":"nak","bytes":1}', "ack", '{"t":"ack","bytes":1.5}']) {
    expect(parsePipeAck(text)).toBeUndefined()
  }
  expect(parseRouteControl(encodeRouteControl({ t: "pipe-ack", id: 3, bytes: 10 }))).toEqual({ t: "pipe-ack", id: 3, bytes: 10 })
  expect(parseRouteControl('{"t":"pipe-ack","id":3,"bytes":0}')).toBeUndefined()
})
