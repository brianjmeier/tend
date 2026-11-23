import { expect, test } from "bun:test"

import { DEVICE_NAME_WORDS, pairingLinkOf } from "../../protocol/src/phone"
import { WIRE_MARK } from "../../protocol/src/wire"
import { FAKE_START, fakeWorld } from "../../world/src/fake"
import { RELAY, ROUTE } from "../test-support/relay-scene"
import { forgetPairing, keepPairing, keptPairing, linkRead, memoryKeep, pairFrom, PAIRING_LINK_MAX_BYTES, type Pairing } from "./pairing"

const OURS = { wire: WIRE_MARK, version: "0.1.1" }

const pairingOf = async (): Promise<Pairing> => {
  const fake = fakeWorld(FAKE_START)
  return { relay: RELAY, route: ROUTE, seal: "abcdefghijklmnopqrstuvwxyz234567", key: await fake.world.crypto.mint("sign"), device: "d-1", name: "iPhone" }
}

test("a pairing is kept and read back whole, and forgetting it is one call", async () => {
  const keep = memoryKeep()
  const pairing = await pairingOf()
  const before = keptPairing(keep)
  keepPairing(keep, pairing)
  const kept = keptPairing(keep)
  forgetPairing(keep)
  expect([before, kept, keptPairing(keep), keep.text()]).toEqual([null, pairing, null, null])
})

test("what is kept and does not read as a pairing is no pairing", () => {
  const keep = memoryKeep()
  keep.write("{\"relay\":1}")
  const spoiled = keptPairing(keep)
  keep.write("not json")
  expect([spoiled, keptPairing(keep)]).toEqual([null, null])
})

test("a link that is not a pairing link, and a name a phone may not have, are refused before anything is dialled", async () => {
  const fake = fakeWorld(FAKE_START)
  const reach = { lines: fake.lines, crypto: fake.world.crypto, clock: fake.clock }
  const link = pairingLinkOf({ relay: RELAY, route: ROUTE, code: "ABCD2345", seal: "abcdefghijklmnopqrstuvwxyz234567" })
  const keep = memoryKeep()
  const outcomes = [await pairFrom("https://example.com/pair", "iPhone", reach, OURS, keep, () => {}), await pairFrom(link, "iPhone‮", reach, OURS, keep, () => {})]
  expect([outcomes, fake.lines.dialed(), keep.text()]).toEqual([[{ kind: "not-a-link" }, { kind: "name", why: DEVICE_NAME_WORDS }], [], null])
})

test("a relay that is not there is said as down, and nothing is kept", async () => {
  const fake = fakeWorld(FAKE_START)
  const keep = memoryKeep()
  const link = pairingLinkOf({ relay: RELAY, route: ROUTE, code: "ABCD2345", seal: "abcdefghijklmnopqrstuvwxyz234567" })
  const outcome = await pairFrom(link, "iPhone", { lines: fake.lines, crypto: fake.world.crypto, clock: fake.clock }, OURS, keep, () => {})
  expect([outcome, keep.text()]).toEqual([{ kind: "down", down: { kind: "no-relay", why: "nothing answers wss://relay.test/r/abcdefghijklmnopqrstuvwxyz/pipe" } }, null])
})

test("a link longer than any pairing link is refused before it is read, and nothing is dialled", async () => {
  const fake = fakeWorld(FAKE_START)
  const keep = memoryKeep()
  const link = pairingLinkOf({ relay: RELAY, route: ROUTE, code: "ABCD2345", seal: "abcdefghijklmnopqrstuvwxyz234567" })
  const padded = `${link}&pad=${"a".repeat(PAIRING_LINK_MAX_BYTES - link.length - "&pad=".length)}`
  const over = `${padded}a`
  const outcome = await pairFrom(over, "iPhone", { lines: fake.lines, crypto: fake.world.crypto, clock: fake.clock }, OURS, keep, () => {})
  expect([new TextEncoder().encode(padded).length, linkRead(padded).kind, linkRead(over), outcome, fake.lines.dialed(), keep.text()]).toEqual([PAIRING_LINK_MAX_BYTES, "link", { kind: "too-long", bytes: PAIRING_LINK_MAX_BYTES + 1 }, { kind: "too-long", bytes: PAIRING_LINK_MAX_BYTES + 1 }, [], null])
})

test("a relay the link gives as http or https is dialled as ws or wss, and nothing else is asked of the network", async () => {
  const fake = fakeWorld(FAKE_START)
  const reach = { lines: fake.lines, crypto: fake.world.crypto, clock: fake.clock }
  const seal = "abcdefghijklmnopqrstuvwxyz234567"
  await pairFrom(pairingLinkOf({ relay: "http://127.0.0.1:8787", route: ROUTE, code: "ABCD2345", seal }), "iPhone", reach, OURS, memoryKeep(), () => {})
  await pairFrom(pairingLinkOf({ relay: RELAY, route: ROUTE, code: "ABCD2345", seal }), "iPhone", reach, OURS, memoryKeep(), () => {})
  expect([fake.lines.dialed(), fake.http.sent()]).toEqual([[`ws://127.0.0.1:8787/r/${ROUTE}/pipe`, `wss://relay.test/r/${ROUTE}/pipe`], []])
})
