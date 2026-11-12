import { describe, expect, test } from "bun:test"

import { adoptionRefusal, decodeHomeGarden, HOME_GARDEN_ID, parentInTree, parentScopeRefusal, roleRefusal } from "./garden-tree"
import { decodeGardenBoard } from "./garden-board"

const refuse = (detail: string): never => {
  throw new Error(detail)
}

const tendies = { id: "tendies", title: "Tendies", area: { column: 1, row: 1, columns: 6, rows: 2 }, component: "tendies", source: { name: "garden.tendies", params: {} } }

describe("a garden's board on the wire", () => {
  test("decodes a board's template and the proposals made to it, whoever proposed them, and Home's board beside Home's Tendy", () => {
    const board = {
      template: { id: "garden", regions: [tendies] },
      proposals: [
        { id: "p-1", edit: { kind: "move", region: "tendies", area: { column: 1, row: 3, columns: 6, rows: 2 } }, by: { kind: "person" }, at: "2026-11-11T10:00:00.000Z" },
        { id: "p-2", edit: { kind: "add", region: { ...tendies, id: "more" } }, by: { kind: "tendy", sessionId: "sess-a" }, at: "2026-11-11T10:01:00.000Z" },
        { id: "p-3", edit: { kind: "remove", region: "more" }, by: { kind: "person" }, at: "2026-11-11T10:02:00.000Z" },
        { id: "p-4", edit: { kind: "remove", region: "tendies" }, by: { kind: "role", role: "workers" }, at: "2026-11-11T10:03:00.000Z" },
      ],
    }
    expect(decodeGardenBoard(structuredClone(board), "board", refuse)).toEqual(board as never)
    expect(decodeHomeGarden({ board, tendy: { kind: "tendy", id: "sess-a" } }, "homeGarden", refuse)).toEqual({ board, tendy: { kind: "tendy", id: "sess-a" } } as never)
    expect(() => decodeHomeGarden({ board }, "homeGarden", refuse)).toThrow("homeGarden")
    expect(() => decodeHomeGarden({ board, tendy: { kind: "tendy" } }, "homeGarden", refuse)).toThrow("homeGarden.tendy is missing \"id\"")
  })
})

describe("the tree a merged view checks an adoption against", () => {
  test("a Tendy's parent is the Tendy that started it, unless that one is missing or the chain loops back", () => {
    const parentOf = parentInTree([{ id: "lead" }, { id: "child", parentId: "lead" }, { id: "stray", parentId: "unreachable" }, { id: "a", parentId: "b" }, { id: "b", parentId: "a" }, { id: "self", parentId: "self" }])
    expect(["lead", "child", "stray", "a", "b", "self", "unknown"].map(parentOf)).toEqual([undefined, "lead", undefined, undefined, "a", undefined, undefined])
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
