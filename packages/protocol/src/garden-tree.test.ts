import { describe, expect, test } from "bun:test"

import { adoptionRefusal, decodeGardens, decodeHomeGarden, HOME_GARDEN_ID, nestGardens, parentScopeRefusal, roleRefusal, type GardenNode, type WireGarden } from "./garden-tree"

const refuse = (detail: string): never => {
  throw new Error(detail)
}

const garden = (id: string, parent: WireGarden["parent"]): WireGarden => ({
  id,
  name: `The ${id} garden`,
  parent,
  machine: "local",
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
    ["a name that is not words", [{ ...garden("g-a", { kind: "home" }), name: 7 }], "gardens[0].name"],
    ["a parent listed after it", [garden("g-b", { kind: "garden", id: "g-a" }), garden("g-a", { kind: "home" })], 'gardens[0].parent names "g-a", which no garden before it is'],
    ["a parent kind it does not know", [{ ...garden("g-a", { kind: "home" }), parent: { kind: "station" } }], "gardens[0].parent.kind"],
    ["a machine left empty", [{ ...garden("g-a", { kind: "home" }), machine: "" }], "gardens[0].machine"],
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
        { id: "p-4", edit: { kind: "remove", region: "tendies" }, by: { kind: "role", role: "workers" }, at: "2026-11-11T10:03:00.000Z" },
      ],
    }
    const tree = [{ ...garden("g-a", { kind: "home" }), board }]
    expect(decodeGardens(structuredClone(tree), "gardens", refuse)).toEqual(tree as unknown as WireGarden[])
    expect(decodeHomeGarden({ board, tendy: { kind: "tendy", id: "sess-a" } }, "homeGarden", refuse)).toEqual({ board, tendy: { kind: "tendy", id: "sess-a" } } as never)
    expect(() => decodeHomeGarden({ board }, "homeGarden", refuse)).toThrow("homeGarden")
    expect(() => decodeHomeGarden({ board, tendy: { kind: "tendy" } }, "homeGarden", refuse)).toThrow("homeGarden.tendy is missing \"id\"")
  })

})

const node = (id: string, parentId: string | null): GardenNode => ({ ...garden(id, { kind: "home" }), parentId }) as GardenNode

describe("the tree of Tendies", () => {
  const nested = (nodes: GardenNode[]) => nestGardens(nodes).map(({ id, parent }) => [id, parent.kind === "home" ? "home" : parent.id])

  test("each Tendy grows under the Tendy that started it, parents before children, whatever order they arrive in", () => {
    expect(nested([node("child", "lead"), node("grandchild", "child"), node("lead", null)]))
      .toEqual([["lead", "home"], ["child", "lead"], ["grandchild", "child"]])
  })

  test("a Tendy whose parent is not in the tree is in Home, and so are Tendies caught in a loop", () => {
    expect(nested([node("stray", "unreachable"), node("a", "b"), node("b", "a"), node("self", "self")]))
      .toEqual([["stray", "home"], ["self", "home"], ["a", "home"], ["b", "a"]])
  })
})

describe("who may place a Tendy where", () => {
  const parents: Record<string, string> = { child: "lead", grandchild: "child", reviewer: "lead" }
  const holders: Record<string, string> = { lead: "workers", child: "workers", grandchild: "workers", reviewer: "reviewers" }
  const lookups = { holderOf: (id: string) => holders[id], parentOf: (id: string) => parents[id] }

  test("the person places any Tendy under any parent", () => {
    expect(parentScopeRefusal({ kind: "person" }, lookups, { tendy: "lead", parent: "elsewhere" })).toBeUndefined()
  })

  test("a role places only Tendies it holds, under Tendies it holds or in Home, naming who holds the one it does not", () => {
    const workers = { kind: "role", role: "workers" } as const
    expect(parentScopeRefusal(workers, lookups, { tendy: null, parent: "lead" })).toBeUndefined()
    expect(parentScopeRefusal(workers, lookups, { tendy: "child", parent: HOME_GARDEN_ID })).toBeUndefined()
    expect(parentScopeRefusal(workers, lookups, { tendy: null, parent: "reviewer" }))
      .toBe('The role "workers" places a Tendy only under a Tendy it holds; "reviewer" is not one: it is held by "reviewers".')
    expect(parentScopeRefusal(workers, lookups, { tendy: "reviewer", parent: "lead" }))
      .toBe('The role "workers" places a Tendy only under a Tendy it holds; "reviewer" is not one: it is held by "reviewers".')
    expect(parentScopeRefusal(workers, lookups, { tendy: null, parent: "far-away" }))
      .toBe('The role "workers" places a Tendy only under a Tendy it holds; "far-away" is not one: no role on this machine holds it.')
  })

  test("a Tendy places under itself or inside its own garden, and moves only Tendies inside it", () => {
    const lead = { kind: "tendy", id: "lead" } as const
    expect(parentScopeRefusal(lead, lookups, { tendy: null, parent: "lead" })).toBeUndefined()
    expect(parentScopeRefusal(lead, lookups, { tendy: "grandchild", parent: "reviewer" })).toBeUndefined()
    expect(parentScopeRefusal({ kind: "tendy", id: "child" }, lookups, { tendy: null, parent: "lead" }))
      .toBe('A Tendy places Tendies only inside its own garden; "lead" is not inside the garden of "child".')
    expect(parentScopeRefusal({ kind: "tendy", id: "child" }, lookups, { tendy: "reviewer", parent: "child" }))
      .toBe('A Tendy places Tendies only inside its own garden; "reviewer" is not inside the garden of "child".')
    expect(parentScopeRefusal(lead, lookups, { tendy: "lead", parent: "child" }))
      .toBe('A Tendy places Tendies only inside its own garden; "lead" is not inside the garden of "lead".')
  })

  test("adopting never makes a loop, and a role refuses a child role it does not offer", () => {
    const parentOf = (id: string) => parents[id]
    expect(adoptionRefusal(parentOf, "lead", "lead")).toBe("A Tendy is never its own parent.")
    expect(adoptionRefusal(parentOf, "lead", "grandchild")).toBe('"grandchild" grows inside the garden of "lead"; a Tendy is never adopted from inside its own garden.')
    expect(adoptionRefusal(parentOf, "child", "reviewer")).toBeUndefined()
    expect(roleRefusal("workers", ["workers", "reviewers"], "reviewers")).toBeUndefined()
    expect(roleRefusal("workers", ["workers"], "planners")).toBe('The role "workers" does not offer the role "planners". It offers: workers.')
    expect(roleRefusal("reviewers", [], "planners")).toBe('The role "reviewers" does not offer the role "planners". It offers no roles.')
  })
})
