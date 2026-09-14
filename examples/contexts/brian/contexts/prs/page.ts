// page.ts — the rows filed onto the five plates, stacks nested, in reading order. Imports view.

import type { LaterGroup, Plate, Row } from "./view"

export const PLATES: Plate[] = ["needsYou", "working", "yours", "yourDrafts", "volunteers", "later", "muted"]
export const LATER_ORDER: LaterGroup[] = ["waiting", "with-author", "drafts", "muted"]

export type Node = { row: Row; children: Node[] }
export type Page = Record<Plate, Node[]>

const urgency = (plate: Plate) => PLATES.indexOf(plate)

// A stack goes whole to the most urgent plate any member sits on, the root first, children under their base.
const rootOf = (row: Row, byNumber: Map<number, Row>): Row => {
  const parent = row.parent === null ? undefined : byNumber.get(row.parent)
  return parent === undefined ? row : rootOf(parent, byNumber)
}

const treeOf = (row: Row, rows: Row[]): Node => ({ row, children: rows.filter((child) => child.parent === row.number).map((child) => treeOf(child, rows)) })

const members = (node: Node): Row[] => [node.row, ...node.children.flatMap(members)]

const plateOf = (node: Node): Plate => members(node).map((row) => row.plate).sort((a, b) => urgency(a) - urgency(b))[0]!

// Others' asks before my own, each longest wait first.
const needsYouOrder = (nodes: Node[]) =>
  [...nodes].sort((a, b) => Number(!members(a).some((r) => r.draft !== null || r.question !== null)) - Number(!members(b).some((r) => r.draft !== null || r.question !== null)) || Number(a.row.isMine) - Number(b.row.isMine) || b.row.waitingHours - a.row.waitingHours)

const laterOrder = (nodes: Node[]) =>
  [...nodes].sort((a, b) => LATER_ORDER.indexOf(a.row.laterGroup ?? "with-author") - LATER_ORDER.indexOf(b.row.laterGroup ?? "with-author"))

export const pageOf = (rows: Row[]): Page => {
  const isolated = new Set(rows.filter((row) => row.plate === "muted" || row.plate === "yourDrafts").map((row) => row.number))
  rows = rows.map((row) => isolated.has(row.number) || (row.parent !== null && isolated.has(row.parent)) ? { ...row, parent: null } : row)
  const byNumber = new Map(rows.map((row) => [row.number, row]))
  const roots = rows.filter((row) => rootOf(row, byNumber) === row)
  const trees = roots.map((root) => treeOf(root, rows))
  const page = Object.fromEntries(PLATES.map((plate) => [plate, trees.filter((tree) => plateOf(tree) === plate)])) as Page
  return { ...page, needsYou: needsYouOrder(page.needsYou), later: laterOrder(page.later) }
}

export const flatten = (nodes: readonly Node[]): Row[] => nodes.flatMap(members)

// The plate's count is its own rows: a stack member filed under another plate is inside the folder, not counted here.
export const countOf = (nodes: readonly Node[], plate: Plate) => flatten(nodes).filter((row) => row.plate === plate).length

export const laterCountsOf = (nodes: readonly Node[]): { group: LaterGroup; count: number }[] =>
  LATER_ORDER.flatMap((group) => {
    const count = flatten(nodes).filter((row) => row.laterGroup === group).length
    return count === 0 ? [] : [{ group, count }]
  })
