import { describe, expect, test } from "bun:test"

import { fixture } from "../../../../packages/view/src/fake"
import { gardensOf } from "./gardens"

describe("the gardens the settings page has a section for", () => {
  test("are every Tendy under Home, depth first, and never a helper", () => {
    expect(gardensOf(fixture()).map((garden) => garden.name)).toEqual(["Moss", "Linden", "Rowan", "Maple", "Willow", "Thistle", "Fern", "Poppy"])
  })

  test("each names the machine it is on as the strip does: Home's machine, or a linked machine by its bare name", () => {
    expect(new Map(gardensOf(fixture()).map((garden) => [garden.name, garden.machine]))).toEqual(
      new Map([["Moss", "Home's machine"], ["Linden", "Home's machine"], ["Rowan", "Home's machine"], ["Maple", "Home's machine"], ["Willow", "Home's machine"], ["Thistle", "Home's machine"], ["Fern", "Home's machine"], ["Poppy", "devbox"]]),
    )
  })
})
