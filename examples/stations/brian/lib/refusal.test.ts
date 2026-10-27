import { expect, test } from "bun:test"

import { Refusal } from "./refusal"

test("a station's refusal, and any refusal built on it, is named Refusal so the daemon logs it as an answer", () => {
  class NothingOwed extends Refusal {}
  expect(new Refusal("nothing is owed")).toMatchObject({ name: "Refusal", message: "nothing is owed" })
  expect(new NothingOwed("nothing is owed")).toMatchObject({ name: "Refusal", message: "nothing is owed" })
})
