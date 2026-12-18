import { expect, test } from "bun:test"

import { addRegion } from "./garden-template"
import { BOARD_CALL_REGIONS, BOARD_COMPONENTS, CALL_KINDS, CALL_REGIONS, callKindsOf, callPlaceOf, CORE_SOURCES, own, shippedBoard } from "./garden-starter-boards"

const CATALOGUE = { sources: CORE_SOURCES, components: {} }

const kindsIn = (id: string): readonly string[] => callKindsOf(BOARD_CALL_REGIONS.find((region) => region.id === id)!.source)

test("each kind of call stands in its own region or in the one that needs you: a look in To look at, the rest in Needs you", () => {
  expect([BOARD_CALL_REGIONS.map((region) => [region.id, region.title, region.component]), kindsIn("asks"), kindsIn("looks")]).toEqual([
    [
      ["asks", "Needs you", "needs-you"],
      ["looks", "To look at", "needs-you"],
    ],
    ["answer", "secret", "signIn", "trouble"],
    ["look"],
  ])
  expect(CALL_KINDS.every((kind) => BOARD_CALL_REGIONS.some((region) => callKindsOf(region.source).includes(kind)))).toBe(true)
  expect(CALL_REGIONS.look.kind).toBe("own")
})

test("every starter board that shows calls shows each kind once, from the one table", () => {
  const boards = Object.values(BOARD_COMPONENTS).filter((regions) => regions.some((region) => region.component === "needs-you"))
  boards.forEach((regions) => expect(regions.filter((region) => region.component === "needs-you")).toEqual([...BOARD_CALL_REGIONS]))
  expect(boards.length).toBe(5)
})

test("a call region is a source a board takes, and the source kept from before kinds shows every kind", () => {
  expect(BOARD_CALL_REGIONS.map((region) => addRegion(shippedBoard("blank").template, region, CATALOGUE).kind)).toEqual(["template", "template"])
  expect([callKindsOf(own("garden.asks")), callKindsOf({ name: "garden.calls", params: { kinds: "look nonsense" } })]).toEqual([CALL_KINDS, ["look"]])
})

test("a region of one kind with a region of its own reads as that region, and any other as Needs you", () => {
  expect([callPlaceOf(["look"]).none, callPlaceOf(["answer"]).none, callPlaceOf(["look", "answer"]).none, callPlaceOf([]).none]).toEqual(["Nothing to look at.", "Nothing waits on you.", "Nothing waits on you.", "Nothing waits on you."])
})
