import { expect, test } from "bun:test"

import { LINE_REQUEST_BYTES_BOUND, linePieces, pairingLinkOf, readLineAsk, readLineTold, readPairingLink, readPairingUrl, type PairingLink, mayNotCall, refusedAtTheDoor, PHONE_NOT_PAIRED, PHONE_REVOKED, PHONE_UNPAIRED } from "./phone"
import { decodePlain, SEAL_FRAME_BOUND } from "./seal"

const LINK: PairingLink = { relay: "https://relay.example", route: "abcdefghijklmnopqrstuvwxyz", code: "ABCD2345", seal: "abcdefghijklmnopqrstuvwxyz234567" }

test("a pairing link is a tend link that reads back to what it carries, including when a non-special scheme puts //pair in the pathname", () => {
  const link = pairingLinkOf(LINK)
  const searchParams = new URL(link).searchParams
  const opaque = readPairingUrl({ protocol: "tend:", host: "", pathname: "//pair", searchParams })
  const trailingSlash = readPairingUrl({ protocol: "tend:", host: "", pathname: "//pair/", searchParams })
  const wrongOpaque = readPairingUrl({ protocol: "tend:", host: "", pathname: "//other", searchParams })
  const extraPath = readPairingUrl({ protocol: "tend:", host: "pair", pathname: "/extra", searchParams })
  expect([link.startsWith("tend://pair?"), readPairingLink(link), opaque, trailingSlash, wrongOpaque, extraPath]).toEqual([true, LINK, LINK, LINK, null, null])
})

test("a link with another scheme, a relay with a path, a short route, a code of the wrong letters or a seal that is not a fingerprint reads as none", () => {
  const spoiled = [
    pairingLinkOf(LINK).replace("tend:", "https:"),
    pairingLinkOf({ ...LINK, relay: "https://relay.example/path" }),
    pairingLinkOf({ ...LINK, route: "abc" }),
    pairingLinkOf({ ...LINK, code: "abcd2345" }),
    pairingLinkOf({ ...LINK, seal: "x" }),
  ]
  expect(spoiled.map(readPairingLink)).toEqual([null, null, null, null, null])
})

test("a request names its bytes within the bound, and a pairing carries a P-256 key; anything else is not a line's ask", () => {
  const key = { kty: "EC", crv: "P-256", x: "a".repeat(43), y: "b".repeat(43) }
  expect([
    readLineAsk(JSON.stringify({ kind: "request", id: 1, method: "POST", path: "/v1/rpc/tendies.list", bytes: 2 }))?.kind,
    readLineAsk(JSON.stringify({ kind: "request", id: 1, method: "POST", path: "/v1/rpc/tendies.list", bytes: LINE_REQUEST_BYTES_BOUND + 1 })),
    readLineAsk(JSON.stringify({ kind: "request", id: 1, method: "DELETE", path: "/v1/health", bytes: 0 })),
    readLineAsk(JSON.stringify({ kind: "pair", code: "ABCD2345", key, name: "iPad", signature: "c2ln" }))?.kind,
    readLineAsk(JSON.stringify({ kind: "pair", code: "ABCD2345", key: { ...key, crv: "P-384" }, name: "iPad", signature: "c2ln" })),
    readLineAsk("not json"),
    readLineTold(JSON.stringify({ kind: "challenge", nonce: "n".repeat(43) }))?.kind,
  ]).toEqual(["request", null, null, "pair", null, null, "challenge"])
})

test("bytes larger than a sealed frame go in pieces that each fit one, and join back whole", () => {
  const bytes = new Uint8Array(3 * 1024 * 1024 + 7).map((_, at) => at % 251)
  const pieces = linePieces(9, bytes)
  const read = pieces.map((piece) => decodePlain(piece))
  const joined = new Uint8Array(read.reduce((total, one) => total + (one?.kind === "chunk" ? one.data.length : 0), 0))
  read.reduce((at, one) => {
    if (one?.kind !== "chunk") return at
    joined.set(one.data, at)
    return at + one.data.length
  }, 0)
  expect([pieces.length, pieces.every((piece) => piece.length <= SEAL_FRAME_BOUND), read.every((one) => one?.kind === "chunk" && one.id === 9), Bun.deepEquals(joined, bytes)]).toEqual([4, true, true, true])
})

test("the door's refusal of a call a phone may not make is one sentence, made and recognised in one place", () => {
  expect([mayNotCall("palette.history"), refusedAtTheDoor(mayNotCall("palette.history")), refusedAtTheDoor(mayNotCall("")), refusedAtTheDoor("palette.history is not one a phone may call."), refusedAtTheDoor("the credential is not the app's")]).toEqual(["palette.history is not one a phone may call", true, false, false, false])
})

test("what a phone is told of its pairing says nothing of lines, proofs, seals, daemons or pipes", () => {
  expect([PHONE_UNPAIRED, PHONE_REVOKED, PHONE_NOT_PAIRED].filter((said) => /line|prov|seal|daemon|pipe/i.test(said))).toEqual([])
})
