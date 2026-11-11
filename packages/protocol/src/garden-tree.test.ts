import { describe, expect, test } from "bun:test"

import { decodeGardens, decodeHomeGarden, gardenIsKnown, HOME_GARDEN_ID, type WireGarden } from "./garden-tree"

const refuse = (detail: string): never => {
  throw new Error(detail)
}

const garden = (id: string, parent: WireGarden["parent"]): WireGarden => ({
  id,
  name: `The ${id} garden`,
  parent,
  machine: "local",
  createdAt: "2026-11-11T10:00:00.000Z",
  board: { template: { id: "garden", regions: [] }, proposals: [] },
  roles: ["workers"],
})

const tendies = { id: "tendies", title: "Tendies", area: { column: 1, row: 1, columns: 6, rows: 2 }, component: "tendies", source: { name: "garden.tendies", params: {} } }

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
    ["a role named twice", [{ ...garden("g-a", { kind: "home" }), roles: ["workers", "workers"] }], 'gardens[0].roles repeats "workers"'],
    ["a region whose component is not one", [{ ...garden("g-a", { kind: "home" }), board: { template: { id: "garden", regions: [{ ...tendies, component: "sidebar" }] }, proposals: [] } }], "gardens[0].board.template.regions[0].component is unknown"],
    ["a proposal whose edit is not one", [{ ...garden("g-a", { kind: "home" }), board: { template: { id: "garden", regions: [] }, proposals: [{ id: "p-1", edit: { kind: "paint" }, by: { kind: "person" }, at: "2026-11-11T10:00:00.000Z" }] } }], "gardens[0].board.proposals[0].edit.kind is unknown"],
  ])("refuses %s", (_, value, words) => {
    expect(() => decodeGardens(value, "gardens", refuse)).toThrow(words)
  })

  test("decodes a board's template and the proposals made to it, whoever proposed them", () => {
    const board = {
      template: { id: "garden", regions: [tendies] },
      proposals: [
        { id: "p-1", edit: { kind: "move", region: "tendies", area: { column: 1, row: 3, columns: 6, rows: 2 } }, by: { kind: "person" }, at: "2026-11-11T10:00:00.000Z" },
        { id: "p-2", edit: { kind: "add", region: { ...tendies, id: "more" } }, by: { kind: "tendy", sessionId: "sess-a" }, at: "2026-11-11T10:01:00.000Z" },
        { id: "p-3", edit: { kind: "remove", region: "more" }, by: { kind: "person" }, at: "2026-11-11T10:02:00.000Z" },
      ],
    }
    const tree = [{ ...garden("g-a", { kind: "home" }), board }]
    expect(decodeGardens(structuredClone(tree), "gardens", refuse)).toEqual(tree as unknown as WireGarden[])
    expect(decodeHomeGarden({ board }, "homeGarden", refuse)).toEqual({ board } as never)
  })

  test("Home is always known, a planted garden by its id, anything else is not", () => {
    const tree = [garden("g-a", { kind: "home" })]
    expect(gardenIsKnown(tree, HOME_GARDEN_ID)).toBe(true)
    expect(gardenIsKnown(tree, "g-a")).toBe(true)
    expect(gardenIsKnown(tree, "g-gone")).toBe(false)
  })
})
