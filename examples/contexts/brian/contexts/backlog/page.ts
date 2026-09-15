// page.ts — the rows filed onto the plates by status, ordered as ruled, sub-issues nested under a parent on the same plate. Imports view (types), lib/lanes/tree. Nothing here reaches node: safe in a view bundle.

import { countOf as countOfTree, flatten as flattenTree, forestOf, type Node as TreeNode } from "./lib/lanes/tree"
import type { Plate, Row } from "./view"
import { PRIORITIES } from "./sources/contract"

export { PLATE_OF_STATUS } from "./view"

export const PLATES: Plate[] = ["now", "next", "later", "notNow"]

export type Node = TreeNode<Row>
export type Page = Record<Plate, Node[]>

const band = (row: Row) => PRIORITIES.indexOf(row.priority)
const isInReview = (row: Row) => row.status === "inReview"

// Inside Now, In review sits above In progress — closer to the top is closer to done; then priority bands, Urgent first; inside a band, the longest unchanged first. Every other plate: bands, then age.
const nowOrder = (a: Row, b: Row) => Number(isInReview(b)) - Number(isInReview(a)) || band(a) - band(b) || b.ageHours - a.ageHours
const plateOrder = (a: Row, b: Row) => band(a) - band(b) || b.ageHours - a.ageHours
const ORDER: Readonly<Record<Plate, (a: Row, b: Row) => number>> = { now: nowOrder, next: plateOrder, later: plateOrder, notNow: plateOrder }

// A row stands on its own status plate; it nests under its parent only when both share the plate, else it is a root of its own that names its parent.
export const pageOf = (rows: Row[]): Page =>
  Object.fromEntries(PLATES.map((plate) => {
    const standing = rows.filter((row) => row.plate === plate).sort(ORDER[plate])
    return [plate, forestOf(standing, { keyOf: (row) => row.id, parentOf: (row) => row.parent })]
  })) as Page

export const flatten = (nodes: readonly Node[]): Row[] => flattenTree(nodes)

/** The plate's rows, nested ones included: every row here sits on this plate. */
export const countOf = (nodes: readonly Node[]) => countOfTree(nodes)
