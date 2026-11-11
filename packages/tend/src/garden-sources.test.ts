import { describe, expect, test } from "bun:test"

import { defineStation, local, STATION_FIELDS, type Terminal } from "./index"

const fakeTerminal = (): Terminal => ({
  id: "fake",
  spawn: () => ({ result: Promise.resolve("fake-1"), retire: async () => {} }),
  alive: async () => true,
  kill: async () => {},
  attach: () => ({ argv: ["fake", "attach"] }),
})

const station = (sources: unknown) =>
  defineStation({ starterBoard: "blank", childRoles: [], id: "pulls", title: "Pulls", machine: local({ terminal: fakeTerminal() }), sources: sources as never })

describe("a station registering board sources", () => {
  test("is heard: a source names a shape from the fixed list and the parameters it takes", () => {
    expect(STATION_FIELDS).toContain("sources")
    expect(station({ open: { shape: "list", params: ["repo"] }, overview: { shape: "drawing", params: [] } }).sources)
      .toEqual({ open: { shape: "list", params: ["repo"] }, overview: { shape: "drawing", params: [] } })
  })

  test.each([
    ["not an object", [], "sources must be an object"],
    ["a name that is not a word", { "open pulls": { shape: "list", params: [] } }, 'sources: "open pulls" is not a name'],
    ["a shape outside the list", { open: { shape: "table", params: [] } }, 'sources.open.shape must be one of: tendy, gardens, asks, tendies, list, running, drawing, conversation.'],
    ["a field a source does not take", { open: { shape: "list", params: [], colour: "red" } }, 'sources.open has "colour"'],
    ["a parameter named twice", { open: { shape: "list", params: ["repo", "repo"] } }, 'sources.open.params names "repo" twice'],
  ])("is refused for %s", (_, sources, words) => {
    expect(() => station(sources)).toThrow(words)
  })
})
