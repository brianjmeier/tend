import { describe, expect, test } from "bun:test"

import type { BoardShape } from "../../../boards/src/board-geometry"
import { islandModelOf } from "./island-verbs"

type Box = Extract<BoardShape, { kind: "rect" | "ellipse" | "diamond" }>
const rect = (extra: Partial<Box> = {}): BoardShape => ({
  id: "r1",
  kind: "rect",
  x: 0,
  y: 0,
  w: 100,
  h: 60,
  ...extra,
})
const text: BoardShape = { id: "t1", kind: "text", x: 0, y: 0, text: "note" }
const arrow: BoardShape = { id: "a1", kind: "arrow", from: { x: 0, y: 0 }, to: { x: 10, y: 10 } }
const never = () => false

describe("the island's verbs", () => {
  test("an unlinked box offers Link…; with words, Delegate… first", () => {
    expect(islandModelOf([rect()], never).verbs).toEqual(["link", "duplicate", "delete"])
    expect(islandModelOf([rect({ text: "who handles the signal?" })], never).verbs).toEqual([
      "delegate",
      "link",
      "duplicate",
      "delete",
    ])
    expect(islandModelOf([rect({ text: "   " })], never).verbs).toEqual(["link", "duplicate", "delete"])
  })

  test("a linked box offers Open beside · Relink · Unlink; a gone one only Unlink", () => {
    const linked = rect({ link: { session: "c-rank" } })
    expect(islandModelOf([linked], never).verbs).toEqual(["open-beside", "relink", "unlink", "duplicate", "delete"])
    expect(islandModelOf([linked], (id) => id === "c-rank").verbs).toEqual(["unlink", "duplicate", "delete"])
  })

  test("arrows, lines, text and paths never link; a multi-selection has the base verbs and Group", () => {
    expect(islandModelOf([text], never).verbs).toEqual(["duplicate", "delete"])
    expect(islandModelOf([arrow], never).verbs).toEqual(["duplicate", "delete"])
    const model = islandModelOf([rect({ text: "a" }), rect({ id: "r2" })], never)
    expect(model.verbs).toEqual(["group", "duplicate", "delete"])
    expect(model.count).toBe(2)
    expect(model.box).toBeUndefined()
  })

  test("shapes not yet one group offer Group; any shape in a group offers Ungroup (BD-22)", () => {
    expect(islandModelOf([rect(), text], never).verbs).toEqual(["group", "duplicate", "delete"])
    const g1 = [rect({ group: "g1" }), { ...text, group: "g1" }]
    expect(islandModelOf(g1, never).verbs).toEqual(["ungroup", "duplicate", "delete"])
    expect(islandModelOf([...g1, arrow], never).verbs).toEqual(["group", "ungroup", "duplicate", "delete"])
    expect(islandModelOf([rect({ group: "g1" })], never).verbs).toEqual(["link", "ungroup", "duplicate", "delete"])
  })
})
