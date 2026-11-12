import { describe, expect, test } from "bun:test"

import { decodeHomeGarden, HOME_GARDEN_ID, parentInTree, placementRefusal, type Tree } from "./garden-tree"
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
  const offers: Record<string, string[]> = { workers: ["workers", "reviewers"], reviewers: [] }
  const tree = (archived: readonly string[] = []): Tree => ({
    parentOf: (id) => parents[id],
    holderOf: (id) => (holders[id] === undefined ? undefined : { role: holders[id]!, offers: offers[holders[id]!]! }),
    archived: (id) => archived.includes(id),
  })
  const person = { kind: "person" } as const
  const start = (role: string, parent: string) => ({ tendy: null, role, parent })
  const move = (tendy: string, parent: string) => ({ tendy, role: holders[tendy] ?? null, parent })

  test("the person places any Tendy under any parent its role offers", () => {
    expect(placementRefusal(tree(), person, move("child", "elsewhere"))).toBeUndefined()
    expect(placementRefusal(tree(), person, start("reviewers", "lead"))).toBeUndefined()
  })

  test("a role places only Tendies it holds, under Tendies it holds or in Home, naming who holds the one it does not", () => {
    const workers = { kind: "role", role: "workers" } as const
    expect(placementRefusal(tree(), workers, start("workers", "lead"))).toBeUndefined()
    expect(placementRefusal(tree(), workers, move("child", HOME_GARDEN_ID))).toBeUndefined()
    expect(placementRefusal(tree(), workers, start("workers", "reviewer")))
      .toBe('The role "workers" places a Tendy only under a Tendy it holds; "reviewer" is not one: it is held by "reviewers".')
    expect(placementRefusal(tree(), workers, move("reviewer", HOME_GARDEN_ID)))
      .toBe('The role "workers" places a Tendy only under a Tendy it holds; "reviewer" is not one: it is held by "reviewers".')
    expect(placementRefusal(tree(), workers, start("workers", "far-away")))
      .toBe('The role "workers" places a Tendy only under a Tendy it holds; "far-away" is not one: no role on this machine holds it.')
  })

  test("a fork grows beside its original: whoever asks, it is checked for an archived parent and the role offered, never for reach", () => {
    const fork = { kind: "fork" } as const
    expect(placementRefusal(tree(), fork, start("workers", "reviewer"))).toBe('The role "reviewers" does not offer the role "workers". It offers no roles.')
    expect(placementRefusal(tree(["gone"]), fork, start("workers", "gone"))).toBe('The Tendy "gone" is archived. Restore it first, or start this one under another Tendy.')
    expect(placementRefusal(tree(), fork, start("workers", "lead"))).toBeUndefined()
  })

  test("adopting never makes a loop, and a role refuses a child role it does not offer", () => {
    expect(placementRefusal(tree(), person, move("lead", "lead"))).toBe("A Tendy is never its own parent.")
    expect(placementRefusal(tree(), person, move("lead", "grandchild"))).toBe('"grandchild" grows inside the garden of "lead"; a Tendy is never adopted from inside its own garden.')
    expect(placementRefusal(tree(), person, move("child", "reviewer"))).toBe('The role "reviewers" does not offer the role "workers". It offers no roles.')
    expect(placementRefusal(tree(), person, start("reviewers", "lead"))).toBeUndefined()
    expect(placementRefusal(tree(), person, start("planners", "lead"))).toBe('The role "workers" does not offer the role "planners". It offers: workers, reviewers.')
    expect(placementRefusal(tree(), person, { tendy: "unseen", role: null, parent: "reviewer" })).toBeUndefined()
  })

  test("refusals come in one order: an archived parent, the placer's reach, a loop, then the role offered", () => {
    const workers = { kind: "role", role: "workers" } as const
    expect(placementRefusal(tree(["gone"]), workers, move("child", "gone"))).toBe('The Tendy "gone" is archived. Restore it first, or move this one under another Tendy.')
    expect(placementRefusal(tree(), workers, move("lead", "reviewer")))
      .toBe('The role "workers" places a Tendy only under a Tendy it holds; "reviewer" is not one: it is held by "reviewers".')
    expect(placementRefusal(tree(), person, move("lead", "reviewer"))).toBe('"reviewer" grows inside the garden of "lead"; a Tendy is never adopted from inside its own garden.')
  })
})
