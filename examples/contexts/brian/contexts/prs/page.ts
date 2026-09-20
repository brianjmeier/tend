// page.ts — the rows filed onto the five plates, stacks nested, in reading order. Imports view, lib/lanes/tree.

import { countOf as countOfTree, flatten as flattenTree, forestOf, members, type Node as TreeNode } from "./lib/lanes/tree"
import type { LaterGroup, Plate, Row } from "./view"

export const PLATES: Plate[] = ["needsYou", "working", "landed", "yours", "yourDrafts", "volunteers", "later", "muted"]
export const LATER_ORDER: LaterGroup[] = ["waiting", "with-author", "drafts", "muted"]

export type Node = TreeNode<Row>
export type Page = Record<Plate, Node[]>

const urgency = (plate: Plate) => PLATES.indexOf(plate)

// A stack goes whole to the most urgent plate any member sits on, the root first, children under their base.
const plateOf = (node: Node): Plate => members(node).map((row) => row.plate).sort((a, b) => urgency(a) - urgency(b))[0]!

// A stack with a review to post or a question to answer first, then others' asks before my own, each longest wait first.
const hasAsk = (node: Node) => members(node).some((row) => row.draft !== null || row.question !== null)
const needsYouOrder = (nodes: Node[]) =>
  [...nodes].sort((a, b) => Number(!hasAsk(a)) - Number(!hasAsk(b)) || Number(a.row.isMine) - Number(b.row.isMine) || b.row.waitingHours - a.row.waitingHours)

// A root on the Later plate may itself sit on Muted, filed here for a child under Later: it ranks with the author's.
const laterRank = (row: Row) => LATER_ORDER.indexOf(row.laterGroup ?? "with-author")
const laterOrder = (nodes: Node[]) => [...nodes].sort((a, b) => laterRank(a.row) - laterRank(b.row))

// A muted PR or a draft of mine keeps to its plate: its edge to a base on another plate is cut, while a base on the same plate keeps the stack whole.
const isIsolated = (row: Row) => row.plate === "muted" || row.plate === "yourDrafts"
const isCut = (row: Row, base: Row) => row.plate !== base.plate && (isIsolated(row) || isIsolated(base))

export const pageOf = (rows: Row[]): Page => {
  const byNumber = new Map(rows.map((row) => [row.number, row]))
  const standing = rows.map((row) => {
    const base = row.parent === null ? undefined : byNumber.get(row.parent)
    return base === undefined || isCut(row, base) ? { ...row, parent: null } : row
  })
  const trees = forestOf(standing, { keyOf: (row) => row.number, parentOf: (row) => row.parent })
  const page = Object.fromEntries(PLATES.map((plate) => [plate, trees.filter((tree) => plateOf(tree) === plate)])) as Page
  return { ...page, needsYou: needsYouOrder(page.needsYou), later: laterOrder(page.later) }
}

export const flatten = (nodes: readonly Node[]): Row[] => flattenTree(nodes)

// The plate's count is its own rows: a stack member filed under another plate is inside the folder, not counted here.
export const countOf = (nodes: readonly Node[], plate: Plate) => countOfTree(nodes, (row) => row.plate === plate)

export const laterCountsOf = (nodes: readonly Node[]): { group: LaterGroup; count: number }[] =>
  LATER_ORDER.flatMap((group) => {
    const count = countOfTree(nodes, (row) => row.laterGroup === group)
    return count === 0 ? [] : [{ group, count }]
  })
