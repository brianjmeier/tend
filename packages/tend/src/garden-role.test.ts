import { describe, expect, test } from "bun:test"

import { defineStation, local, STATION_FIELDS, type Terminal } from "./index"

const fakeTerminal = (): Terminal => ({
  id: "fake",
  spawn: () => ({ result: Promise.resolve("fake-1"), retire: async () => {} }),
  alive: async () => true,
  kill: async () => {},
  attach: () => ({ argv: ["fake", "attach"] }),
})

const station = (role: Record<string, unknown>) =>
  defineStation({ id: "reviewers", title: "Reviewers", machine: local({ terminal: fakeTerminal() }), ...role } as never)

describe("a station's role", () => {
  test("is heard: the board its Tendies start with", () => {
    expect(STATION_FIELDS).toContain("starterBoard")
    expect(station({ starterBoard: "garden" })).toMatchObject({ starterBoard: "garden" })
    expect(station({ starterBoard: "blank" })).toMatchObject({ starterBoard: "blank" })
  })

  test.each([
    ["no starter board", {}, "starterBoard is required: the board a Tendy in this role starts with, one of home, garden, blank."],
    ["a starter board Tend does not ship", { starterBoard: "fancy" }, "starterBoard is required"],
  ])("is refused for %s", (_, role, words) => {
    expect(() => station(role)).toThrow(words)
  })
})
