import { expect, test } from "bun:test"

import { fakeWorld, FAKE_START } from "../../world/src/fake"
import { decodeWith } from "./decode"
import { SayId, TendyId } from "./ids"
import { openTicket, pushKey, sealTicket } from "./notifications"
import { PROCEDURES } from "./procedures"

test("a push opens only the asking Tendy on the intended pairing, even with several questions open", async () => {
  const { world } = fakeWorld(FAKE_START)
  const { crypto } = world
  const { secret } = await crypto.mint("sign")
  const key = await pushKey(crypto, secret, "phone")
  const other = await pushKey(crypto, secret, "another")
  const moss = TendyId.spelled("t-moss")
  const ticket = await sealTicket(world, key, moss)
  expect(ticket).toHaveLength(208)
  expect(ticket).not.toEqual(await sealTicket(world, key, moss))
  expect(await sealTicket(world, key, TendyId.spelled("long".repeat(32)))).toHaveLength(ticket.length)
  expect(await openTicket(crypto, key, ticket)).toBe(moss)
  expect(await openTicket(crypto, other, ticket)).toBeNull()
  expect(await openTicket(crypto, key, ticket.slice(1))).toBeNull()
  expect(await openTicket(crypto, key, (ticket[0] === "a" ? "b" : "a") + ticket.slice(1))).toBeNull()
})

test("the sealed line accepts a bounded share and a token only for its own device", () => {
  const share = { id: SayId.spelled("abc"), text: " https://example.org " }
  const push = { kind: "apns", token: "01".repeat(32), key: "A".repeat(43) }
  expect(decodeWith(PROCEDURES["shares.receive"].input, share)).toEqual({ kind: "decoded", value: share })
  for (const text of [" ", "a".repeat(32769)]) expect(decodeWith(PROCEDURES["shares.receive"].input, { ...share, text }).kind).toBe("refused")
  expect(decodeWith(PROCEDURES["phone.push"].input, push).kind).toBe("decoded")
  for (const wrong of [{ device: "someone" }, { token: "bad" }, { kind: "unknown" }, { key: "not-a-key" }]) {
    expect(decodeWith(PROCEDURES["phone.push"].input, { ...push, ...wrong }).kind).toBe("refused")
  }
})
