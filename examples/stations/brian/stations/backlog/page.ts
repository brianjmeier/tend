
import { inboxOf, type Attention, type Inbox, type Project, type ProjectIndex } from "./lib/inbox"
import { countOf as countOfTree, flatten as flattenTree, forestOf, type Node as TreeNode } from "./lib/lanes/tree"
import type { Plate, Row } from "./view"
import { PRIORITIES, type Status } from "./sources/contract"

export const PLATE_OF_STATUS: Readonly<Record<Status, Plate>> = { triage: "later", backlog: "later", prioritized: "next", inProgress: "now", inReview: "now", done: "now" }

export const PLATES: Plate[] = ["now", "next", "later", "notNow"]

export type Node = TreeNode<Row>
/** A plate files its trees as an inbox: what needs Brian, then what runs, then the rest. */
export type Page = Record<Plate, Inbox<Node>>

export const attentionOf = (row: Pick<Row, "state">): Attention => {
  if (row.state === "needs" || row.state === "broken") return "needs"
  return row.state === "working" ? "running" : "idle"
}

const band = (row: Row) => PRIORITIES.indexOf(row.priority)
const isInReview = (row: Row) => row.status === "inReview"
const isReady = (row: Row) => row.press === "start" && row.state === "resting"

const nowOrder = (a: Row, b: Row) => Number(isInReview(b)) - Number(isInReview(a)) || band(a) - band(b) || b.ageHours - a.ageHours
const plateOrder = (a: Row, b: Row) => band(a) - band(b) || b.ageHours - a.ageHours
const ORDER: Readonly<Record<Plate, (a: Row, b: Row) => number>> = { now: nowOrder, next: plateOrder, later: plateOrder, notNow: plateOrder }

const readyFirst = (plate: Plate) => (a: Node, b: Node) => Number(isReady(b.row)) - Number(isReady(a.row)) || ORDER[plate](a.row, b.row)

/** The known projects any row names, in their order: what a draw carries. */
export const projectsOf = (rows: readonly Row[], known: readonly Project[]): Project[] => {
  const named = new Set(rows.flatMap((row) => (row.project === null ? [] : [row.project.id])))
  return known.filter((project) => named.has(project.id))
}

const indexOf = (rows: readonly Row[], projects: readonly Project[]): ProjectIndex => {
  const keyed = new Map(rows.flatMap((row) => (row.project === null ? [] : [[row.id, row.project] as const])))
  return { prefixes: [], projects, projectOf: (key) => keyed.get(key) ?? null }
}

const nodesUnder = (node: Node): Node[] => [node, ...node.children.flatMap(nodesUnder)]

const filing = (index: ProjectIndex, within: (a: Node, b: Node) => number) =>
  ({ membersOf: nodesUnder, attentionOf: (node: Node) => attentionOf(node.row), ticketOf: (node: Node) => node.row.id, within, index })

/** Rows arrive with their project resolved; `projects` is only the order
 *  the cells take. */
export const pageOf = (rows: Row[], projects: readonly Project[] = []): Page => {
  const index = indexOf(rows, projects)
  return Object.fromEntries(PLATES.map((plate) => {
    const standing = rows.filter((row) => row.plate === plate).sort(ORDER[plate])
    const trees = forestOf(standing, { keyOf: (row) => row.id, parentOf: (row) => row.parent })
    return [plate, inboxOf(trees, filing(index, readyFirst(plate)))]
  })) as Page
}

export const nodesOf = (inbox: Inbox<Node>): Node[] => inbox.flat.map((filed) => filed.item)

/** Every plate's trees as one inbox, plates in order: what the sidebar files. */
export const inboxOfPage = (rows: Row[], projects: readonly Project[] = []): Inbox<Node> => {
  const page = pageOf(rows, projects)
  const trees = PLATES.flatMap((plate) => nodesOf(page[plate]))
  const place = new Map(trees.map((node, at) => [node, at]))
  return inboxOf(trees, filing(indexOf(rows, projects), (a, b) => place.get(a)! - place.get(b)!))
}

export const flatten = (nodes: readonly Node[]): Row[] => flattenTree(nodes)

export const countOf = (nodes: readonly Node[], holds?: (row: Row) => boolean) => countOfTree(nodes, holds)
