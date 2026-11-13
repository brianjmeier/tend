import { describe, expect, test } from "bun:test"

import { decodeHomeGarden, HOME_GARDEN_ID } from "./garden-home"
import { holds, placementRefusal, treeOf, type Tree } from "./garden-tree"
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

describe("who may place a Tendy where", () => {
  const parents: Record<string, string> = { child: "lead", grandchild: "child", reviewer: "lead" }
  const holders: Record<string, string> = { lead: "workers", child: "workers", grandchild: "workers", reviewer: "reviewers" }
  const workers = { role: "workers" }
  const reviewers = { role: "reviewers" }
  const planted = [
    { id: "lead", ...workers },
    { id: "child", parentId: "lead", ...workers },
    { id: "reviewer", parentId: "lead", ...reviewers },
    { id: "stray", parentId: "unseen", ...reviewers },
    { id: "ping", parentId: "pong", ...workers },
    { id: "pong", parentId: "ping", ...workers },
  ]
  const tree = treeOf(planted, (id) => id === "gone")

  test("each Tendy's parent is the one saved, even one no Tendy here is, and a saved loop as it stands", () => {
    expect(["lead", "child", "reviewer", "stray", "ping", "pong", "nobody"].map(tree.parentOf)).toEqual([undefined, "lead", "lead", "unseen", "pong", "ping", undefined])
  })

  test("each Tendy is held by its role", () => {
    expect(tree.holderOf("child")).toEqual({ role: "workers" })
    expect(tree.holderOf("reviewer")).toEqual({ role: "reviewers" })
    expect(tree.holderOf("nobody")).toBeUndefined()
    expect([tree.archived("gone"), tree.archived("lead")]).toEqual([true, false])
  })

  test("a saved loop is refused from either side", () => {
    const person = { kind: "person" } as const
    expect(placementRefusal(tree, person, { tendy: "ping", parent: "pong" }))
      .toBe('"pong" grows inside the garden of "ping"; a Tendy is never adopted from inside its own garden.')
    expect(placementRefusal(tree, person, { tendy: "pong", parent: "ping" }))
      .toBe('"ping" grows inside the garden of "pong"; a Tendy is never adopted from inside its own garden.')
  })

  test("a Tendy of any role starts under, and is moved under, a Tendy of any role", () => {
    const person = { kind: "person" } as const
    expect([
      placementRefusal(tree, person, { tendy: null, parent: "reviewer" }),
      placementRefusal(tree, person, { tendy: "lead", parent: "reviewer" }),
      placementRefusal(tree, person, { tendy: "reviewer", parent: "stray" }),
      placementRefusal(tree, { kind: "role", role: "reviewers" }, { tendy: "stray", parent: "reviewer" }),
    ]).toEqual([undefined, '"reviewer" grows inside the garden of "lead"; a Tendy is never adopted from inside its own garden.', undefined, undefined])
  })
})

describe("which role holds a Tendy", () => {
  const tree = treeOf([{ id: "lead", role: "workers" }], () => false)

  test("a role holds the Tendies it holds, and no other role does", () => {
    expect(holds(tree, "workers", "lead")).toBe(true)
    expect(holds(tree, "reviewers", "lead")).toBe(false)
  })

  test("no role holds a Tendy the tree does not know", () => {
    expect(holds(tree, "workers", "unseen")).toBe(false)
  })

  test("of two Tendies sharing an id, the first is the one the tree knows", () => {
    const twice = treeOf([{ id: "lead", role: "workers" }, { id: "lead", parentId: "other", role: "reviewers" }], () => false)
    expect([twice.holderOf("lead"), twice.parentOf("lead")]).toEqual([{ role: "workers" }, undefined])
  })
})
