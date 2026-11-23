import { expect, test } from "bun:test"

import { PHONE_CALLS } from "../../protocol/src/phone"
import { EVERY_CALL, offeredBy, OFFERS, type Offer } from "./offered"

const offers = Object.keys(OFFERS) as Offer[]

test("a client that may make every call is offered everything", () => {
  expect(offers.filter((offer) => !offeredBy(EVERY_CALL)[offer])).toEqual([])
})

test("through the phone's door nothing beyond reading, sending and answering asks is offered", () => {
  const offered = offeredBy((name) => PHONE_CALLS.has(name))
  expect(offers.filter((offer) => offered[offer])).toEqual([])
})

test("an offer is made only when every call it needs may be made", () => {
  const offered = offeredBy((name) => name === "palette.history")
  const remembered = offeredBy((name) => name === "palette.history" || name === "palette.record")
  expect([offered.rememberJumps, remembered.rememberJumps, offers.filter((offer) => remembered[offer])]).toEqual([false, true, ["rememberJumps"]])
})
