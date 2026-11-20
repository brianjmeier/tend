import type { GridArea } from "../../../../packages/protocol/src/index"
import type { Board, BoardRegion } from "../../../../packages/view/src/index"

const TREE = "gardens"

const sameRows = (a: GridArea, b: GridArea): boolean => a.row === b.row && a.rows === b.rows

const takenBy = (kept: BoardRegion, tree: GridArea): GridArea | null => {
  const area = kept.region.area
  if (!sameRows(area, tree)) return null
  if (area.column === tree.column + tree.columns) return { ...area, column: tree.column, columns: area.columns + tree.columns }
  if (area.column + area.columns === tree.column) return { ...area, columns: area.columns + tree.columns }
  return null
}

const givenAway = (regions: readonly BoardRegion[], tree: GridArea): readonly BoardRegion[] => {
  const taker = regions.findIndex((each) => takenBy(each, tree) !== null)
  if (taker === -1) return regions
  return regions.map((each, at) => (at === taker ? { ...each, region: { ...each.region, area: takenBy(each, tree)! } } : each))
}

export const withoutTree = (board: Board): Board => {
  const gone = board.regions.filter((each) => each.region.component === TREE)
  if (gone.length === 0) return board
  const kept = board.regions.filter((each) => each.region.component !== TREE)
  return { ...board, regions: gone.reduce<readonly BoardRegion[]>((held, tree) => givenAway(held, tree.region.area), kept) }
}
