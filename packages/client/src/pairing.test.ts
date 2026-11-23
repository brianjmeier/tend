import { expect, test } from "bun:test"

import { DEVICE_NAME_WORDS, pairingLinkOf } from "../../protocol/src/phone"
import { WIRE_MARK } from "../../protocol/src/wire"
import { FAKE_START, fakeWorld } from "../../world/src/fake"
import { RELAY, ROUTE } from "../test-support/relay-scene"
import { forgetPairing, keepPairing, keptPairing, memoryKeep, pairFrom, type Pairing } from "./pairing"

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
