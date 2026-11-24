import { expect, test } from "bun:test"

import { PHONE_CALLS } from "../../protocol/src/phone"
import { TendyId } from "../../protocol/src/index"
import { actOffered, DONE_ON_THE_MAC, EVERY_CALL, offeredBy, OFFERS, refusalShown, type Offer } from "./offered"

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

test("an act is let through only when what it needs is offered; opening, answering and jumping always are", () => {
  const phone = offeredBy((name) => PHONE_CALLS.has(name))
  const tendy = TendyId.spelled("t-moss")
  const acts = [
    { kind: "open", subject: { kind: "tendy", tendy } },
    { kind: "answer", ask: "a-1", replies: [] },
    { kind: "jump", tendy },
    { kind: "spawn", parent: tendy },
    { kind: "rename", tendy },
    { kind: "archive", tendy },
    { kind: "dropWaiting", waiting: "w-1" },
    { kind: "lock", tendy },
  ] as const
  expect([acts.map((act) => actOffered(act, phone)), acts.every((act) => actOffered(act, offeredBy(EVERY_CALL)))]).toEqual([[true, true, true, false, false, false, false, false], true])
})

test("a refusal from the phone's door reads as one plain sentence; any other refusal keeps its words", () => {
  expect([refusalShown("unauthorized", "palette.history is not one a phone may call"), refusalShown("unauthorized", "the credential is not the app's"), refusalShown("invalid", "is not one a phone may call")]).toEqual([DONE_ON_THE_MAC, "the credential is not the app's", "is not one a phone may call"])
})
