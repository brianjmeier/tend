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
  test("is heard: the board its Tendies start with and the roles they may start", () => {
    expect(STATION_FIELDS).toEqual(expect.arrayContaining(["starterBoard", "childRoles"]))
    expect(station({ starterBoard: "garden", childRoles: ["reviewers", "workers"] })).toMatchObject({ starterBoard: "garden", childRoles: ["reviewers", "workers"] })
    expect(station({ starterBoard: "blank", childRoles: [] })).toMatchObject({ starterBoard: "blank", childRoles: [] })
  })

  test.each([
    ["no starter board", { childRoles: [] }, "starterBoard is required: the board a Tendy in this role starts with, one of home, garden, blank."],
    ["a starter board Tend does not ship", { starterBoard: "fancy", childRoles: [] }, "starterBoard is required"],
    ["no child roles", { starterBoard: "blank" }, "childRoles is required: the station ids a Tendy in this role may start Tendies in, [] when it stands alone."],
    ["a child role that is not a station id", { starterBoard: "blank", childRoles: ["two words"] }, "childRoles is required"],
    ["a child role named twice", { starterBoard: "blank", childRoles: ["workers", "workers"] }, 'childRoles names "workers" twice.'],
  ])("is refused for %s", (_, role, words) => {
    expect(() => station(role)).toThrow(words)
  })
})
