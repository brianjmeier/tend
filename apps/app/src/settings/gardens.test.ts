import { describe, expect, test } from "bun:test"

import { fixture } from "../../../../packages/view/src/fake"
import { gardensOf } from "./gardens"

describe("the gardens the settings page has a section for", () => {
  test("are every Tendy under Home, depth first, and never a helper", () => {
    expect(gardensOf(fixture()).map((garden) => garden.name)).toEqual(["Moss", "Linden", "Rowan", "Maple", "Willow", "Thistle", "Fern", "Poppy"])
  })
})
