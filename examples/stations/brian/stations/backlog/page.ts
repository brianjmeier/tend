
import { countOf as countOfTree, flatten as flattenTree, forestOf, type Node as TreeNode } from "./lib/lanes/tree"
import type { Plate, Row } from "./view"
import { PRIORITIES, type Status } from "./sources/contract"

export const PLATE_OF_STATUS: Readonly<Record<Status, Plate>> = { triage: "later", backlog: "later", prioritized: "next", inProgress: "now", inReview: "now", done: "now" }

export const PLATES: Plate[] = ["now", "next", "later", "notNow"]

export type Node = TreeNode<Row>
export type Page = Record<Plate, Node[]>

const band = (row: Row) => PRIORITIES.indexOf(row.priority)
const isInReview = (row: Row) => row.status === "inReview"

const nowOrder = (a: Row, b: Row) => Number(isInReview(b)) - Number(isInReview(a)) || band(a) - band(b) || b.ageHours - a.ageHours
const plateOrder = (a: Row, b: Row) => band(a) - band(b) || b.ageHours - a.ageHours
const ORDER: Readonly<Record<Plate, (a: Row, b: Row) => number>> = { now: nowOrder, next: plateOrder, later: plateOrder, notNow: plateOrder }

export const pageOf = (rows: Row[]): Page =>
  Object.fromEntries(PLATES.map((plate) => {
    const standing = rows.filter((row) => row.plate === plate).sort(ORDER[plate])
    return [plate, forestOf(standing, { keyOf: (row) => row.id, parentOf: (row) => row.parent })]
  })) as Page

export const flatten = (nodes: readonly Node[]): Row[] => flattenTree(nodes)

export const countOf = (nodes: readonly Node[], holds?: (row: Row) => boolean) => countOfTree(nodes, holds)
