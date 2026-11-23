import { describe, expect, test } from "bun:test"

import { own, type Template } from "../../../../packages/protocol/src/index"
import { homeBoard, SAMPLE_SCENE } from "../../test-support/boards"
import { withoutTree } from "./tree"
import { startingBoard } from "../../../../packages/protocol/test-support/garden-boards"

const areas = (template: Template) => withoutTree(homeBoard(SAMPLE_SCENE, template)).regions.map(({ region }) => [region.id, region.area.column, region.area.columns])

describe("the board with the gardens tree hidden", () => {
  test("drops the tree and gives its columns to the region beside it on the same rows", () => {
    expect(areas(startingBoard("home").template)).toEqual([["asks", 1, 12]])
  })

  test("a region on its left takes the room when nothing is on its right; a region on other rows keeps its place", () => {
    const template: Template = {
      id: "home",
      regions: [
        { id: "asks", title: null, area: { column: 1, row: 1, columns: 8, rows: 1 }, component: "needs-you", source: own("garden.asks") },
        { id: "gardens", title: null, area: { column: 9, row: 1, columns: 4, rows: 1 }, component: "gardens", source: own("garden.tendies") },
        { id: "running", title: null, area: { column: 1, row: 2, columns: 6, rows: 1 }, component: "always-running", source: own("garden.running") },
      ],
    }
    expect(areas(template)).toEqual([
      ["asks", 1, 12],
      ["running", 1, 6],
    ])
  })

  test("a board without the tree is the same board", () => {
    const board = homeBoard(SAMPLE_SCENE, startingBoard("garden").template)
    expect(withoutTree(board)).toBe(board)
  })
})
