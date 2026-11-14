import { describe, expect, test } from "bun:test"

import { gardensInside, nextSlot, type Garden } from "./gardens"
import { GardenId } from "./ids"

const garden = (id: string, slot: number, within: string | null): Garden => ({
  id: GardenId.spelled(id),
  name: id,
  goal: null,
  endCondition: null,
  endMet: null,
  roles: [],
  slot,
  machine: "",
  notes: [],
  plan: null,
  safety: "reviewing",
  template: null,
  within: within === null ? null : GardenId.spelled(within),
})

describe("gardens", () => {
  test("a new garden takes the lowest slot from one that no garden holds", () => {
    expect(nextSlot([])).toBe(1)
    expect(nextSlot([garden("home", 0, null), garden("a", 1, "home"), garden("b", 3, "home")])).toBe(2)
  })

  test("the gardens inside one are every garden grown in it, nearest first, never the garden itself", () => {
    const gardens = [garden("home", 0, null), garden("a", 1, "home"), garden("b", 2, "a"), garden("c", 3, "home"), garden("loop", 4, "loop")]
    expect(gardensInside(gardens, GardenId.spelled("home")).map((each) => each.id)).toEqual(["a", "c", "b"] as GardenId[])
    expect(gardensInside(gardens, GardenId.spelled("loop"))).toEqual([])
  })
})
