import { describe, expect, test } from "bun:test"

import { decodeGardens, gardenIsKnown, HOME_GARDEN_ID, type WireGarden } from "./garden-tree"

const refuse = (detail: string): never => {
  throw new Error(detail)
}

const garden = (id: string, parent: WireGarden["parent"]): WireGarden => ({
  id,
  name: `The ${id} garden`,
  parent,
  machine: "local",
  createdAt: "2026-11-11T10:00:00.000Z",
})

describe("a garden tree on the wire", () => {
  test("decodes gardens that grow in Home or in a garden listed before them", () => {
    const tree = [garden("g-a", { kind: "home" }), garden("g-b", { kind: "garden", id: "g-a" })]
    expect(decodeGardens(structuredClone(tree), "gardens", refuse)).toEqual(tree)
  })

  test.each([
    ["not a list", {}, "gardens must be an array"],
    ["an extra key", [{ ...garden("g-a", { kind: "home" }), colour: "green" }], "gardens[0]"],
    ["a garden named Home's id", [garden(HOME_GARDEN_ID, { kind: "home" })], `gardens[0].id must not be "${HOME_GARDEN_ID}"`],
    ["a repeated id", [garden("g-a", { kind: "home" }), garden("g-a", { kind: "home" })], 'gardens[1].id repeats "g-a"'],
    ["an empty name", [{ ...garden("g-a", { kind: "home" }), name: "" }], "gardens[0].name"],
    ["a parent listed after it", [garden("g-b", { kind: "garden", id: "g-a" }), garden("g-a", { kind: "home" })], 'gardens[0].parent names "g-a", which no garden before it is'],
    ["a parent kind it does not know", [{ ...garden("g-a", { kind: "home" }), parent: { kind: "station" } }], "gardens[0].parent.kind"],
    ["a date that is not one", [{ ...garden("g-a", { kind: "home" }), createdAt: "yesterday" }], "gardens[0].createdAt must be a date"],
  ])("refuses %s", (_, value, words) => {
    expect(() => decodeGardens(value, "gardens", refuse)).toThrow(words)
  })

  test("Home is always known, a planted garden by its id, anything else is not", () => {
    const tree = [garden("g-a", { kind: "home" })]
    expect(gardenIsKnown(tree, HOME_GARDEN_ID)).toBe(true)
    expect(gardenIsKnown(tree, "g-a")).toBe(true)
    expect(gardenIsKnown(tree, "g-gone")).toBe(false)
  })
})
