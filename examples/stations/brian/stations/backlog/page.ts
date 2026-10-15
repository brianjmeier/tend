
import { inboxOf, type Attention, type Inbox, type Project, type ProjectIndex } from "./lib/inbox"
import { countOf as countOfTree, flatten as flattenTree, forestOf, type Node as TreeNode } from "./lib/lanes/tree"
import type { Plate, Row } from "./view"
import { PLATE_ORDER, PLATES, perPlate } from "./view-presentation"
import type { Status } from "./sources/contract"

export const PLATE_OF_STATUS: Readonly<Record<Status, Plate>> = { triage: "later", backlog: "later", prioritized: "next", inProgress: "now", inReview: "now", done: "now" }

export type Node = TreeNode<Row>

export const attentionOf = (row: Pick<Row, "state">): Attention => {
  if (row.state === "needs" || row.state === "broken") return "needs"
  return row.state === "working" ? "running" : "idle"
}

const isReady = (row: Row) => row.press === "start" && row.state === "resting"

const readyFirst = (plate: Plate) => (a: Node, b: Node) => Number(isReady(b.row)) - Number(isReady(a.row)) || PLATE_ORDER[plate](a.row, b.row)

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
  ({ membersOf: nodesUnder, attentionOf: (node: Node) => attentionOf(node.row), ticketOf: (node: Node) => node.row.id, within, leadsPage: () => false, index })

/** A plate files its trees as an inbox: what needs Brian, then what runs, then
 *  the rest. Rows arrive with their project resolved; `projects` is only the
 *  order the cells take. */
export const pageOf = (rows: Row[], projects: readonly Project[] = []) => {
  const index = indexOf(rows, projects)
  return perPlate((plate): Inbox<Node> => {
    const standing = rows.filter((row) => row.plate === plate).sort(PLATE_ORDER[plate])
    const trees = forestOf(standing, { keyOf: (row) => row.id, parentOf: (row) => row.parent })
    return inboxOf(trees, filing(index, readyFirst(plate)))
  })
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
