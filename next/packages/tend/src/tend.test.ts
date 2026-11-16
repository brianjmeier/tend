import { describe, expect, test } from "bun:test"

import { parsePlace, PLACES, placeWords, type Tend } from "./tend"

describe("a start's place", () => {
  test("reads inside and beside, and nothing else", () => {
    expect([...PLACES, "Inside", "below", ""].map(parsePlace)).toEqual(["inside", "beside", null, null, null])
  })

  test("words for a place that is neither name both", () => {
    expect(placeWords("below")).toBe('a start\'s place is inside or beside, not "below": inside starts the Tendy in your own garden, beside starts it next to you in the garden you stand in')
  })

  test("a start and a start under a key name their place: without one they do not compile", () => {
    const unplaced = (tend: Tend) => [
      // @ts-expect-error
      tend.start("planner", "Plan the week."),
      // @ts-expect-error
      tend.startOnce("week", "planner", "Plan the week."),
      // @ts-expect-error
      tend.start("planner", "Plan the week.", "below"),
    ]
    expect(typeof unplaced).toBe("function")
  })
})

describe("a Tend", () => {
  test("takes a role for its caller alone: takeRole names a role and no Tendy", () => {
    const another = (tend: Tend) =>
      // @ts-expect-error
      tend.takeRole("fixer", "t-other")
    expect(typeof another).toBe("function")
  })

  test("leaves a result for its caller alone: leaveResult names an outcome and words and no Tendy", () => {
    const another = (tend: Tend) =>
      // @ts-expect-error
      tend.leaveResult("approved", "fine", "t-other")
    expect(typeof another).toBe("function")
  })

  test("hands no work to a role: there is no handOff to call", () => {
    const handing = (tend: Tend) =>
      // @ts-expect-error
      tend.handOff("reviewer", { title: "Review the shelf", brief: "Read it.", report: null })
    expect(typeof handing).toBe("function")
  })
})
