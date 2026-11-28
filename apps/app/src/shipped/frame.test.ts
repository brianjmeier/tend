import { expect, test } from "bun:test"

import { problemsIn } from "../../../../packages/kit/src/check"
import { PHONE_CALLS } from "../../../../packages/protocol/src/phone"
import { EVERY_CALL, offeredBy } from "../../../../packages/view/src/offered"
import { frameFor } from "./frame"

const ON_THE_MAC = offeredBy(EVERY_CALL)

const THROUGH_THE_RELAY = offeredBy((name) => PHONE_CALLS.has(name))

test("Tend's own frame is a description the kit draws whole, whatever the client may do", () => {
  expect([problemsIn(frameFor(ON_THE_MAC)), problemsIn(frameFor(THROUGH_THE_RELAY))]).toEqual([[], []])
})

test("the frame offers Start a Tendy only to a client that may start one", () => {
  expect([frameFor(ON_THE_MAC).includes('Tendy("on", "on", ['), frameFor(THROUGH_THE_RELAY).includes('Tendy("on", "off", [')]).toEqual([true, true])
})

test("the frame offers the theme only to a client that keeps one", () => {
  expect([frameFor(ON_THE_MAC).includes("Theme()"), frameFor(THROUGH_THE_RELAY).includes("Theme()")]).toEqual([true, false])
})

test("the frame names Jump once", () => {
  expect([frameFor(ON_THE_MAC).match(/Jump\(/g)?.length, frameFor(THROUGH_THE_RELAY).match(/Jump\(/g)?.length]).toEqual([1, 1])
})
