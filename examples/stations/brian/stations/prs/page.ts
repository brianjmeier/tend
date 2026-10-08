import { inboxOf, type Attention, type Inbox, type Project, type ProjectIndex } from "./lib/inbox"
import { flatten as flattenTree, forestOf, members, type Node as TreeNode } from "./lib/lanes/tree"
import type { LaterGroup, Plate, Row } from "./view"

export const PLATES: Plate[] = ["needsYou", "working", "landed", "yours", "yourDrafts", "volunteers", "later", "muted"]
export const LATER_ORDER: LaterGroup[] = ["waiting", "with-author", "drafts", "muted"]

export type Node = TreeNode<Row>
export type Page = Inbox<Node>

export const attentionOf = (row: Row): Attention => {
  if (row.plate === "needsYou" || row.press === "autoMerge") return "needs"
  if (row.plate === "working" || row.isLanding) return "running"
  return "idle"
}

const urgency = (plate: Plate) => PLATES.indexOf(plate)

const plateOf = (node: Node): Plate => members(node).map((row) => row.plate).sort((a, b) => urgency(a) - urgency(b))[0]!

const hasAsk = (node: Node) => members(node).some((row) => row.draft !== null || row.question !== null)
const needsYouOrder = (a: Node, b: Node) =>
  Number(!hasAsk(a)) - Number(!hasAsk(b)) || Number(a.row.isMine) - Number(b.row.isMine) || b.row.waitingHours - a.row.waitingHours

const laterRank = (row: Row) => LATER_ORDER.indexOf(row.laterGroup ?? "with-author")

const within = (a: Node, b: Node): number => {
  const plate = plateOf(a)
  if (plate !== plateOf(b)) return urgency(plate) - urgency(plateOf(b))
  if (plate === "needsYou") return needsYouOrder(a, b)
  return plate === "later" ? laterRank(a.row) - laterRank(b.row) : 0
}

const nodesUnder = (node: Node): Node[] => [node, ...node.children.flatMap(nodesUnder)]

const isIsolated = (row: Row) => row.plate === "muted" || row.plate === "yourDrafts"
const isCut = (row: Row, base: Row) => row.plate !== base.plate && (isIsolated(row) || isIsolated(base))

/** The index's projects any row names, in the index's order: what a draw
 *  carries instead of the whole index. */
export const projectsOf = (rows: readonly Row[], index: ProjectIndex): Project[] => {
  const named = new Set(rows.flatMap((row) => row.project === null ? [] : [row.project.id]))
  return index.projects.filter((project) => named.has(project.id))
}

const indexOf = (rows: readonly Row[], projects: readonly Project[]): ProjectIndex => {
  const keyed = new Map(rows.flatMap((row) => row.ticket === null || row.project === null ? [] : [[row.ticket, row.project] as const]))
  return { prefixes: [], projects, projectOf: (key) => keyed.get(key) ?? null }
}

/** Rows arrive with their project resolved; `projects` is only the order
 *  the cells take, Backlog's. */
export const pageOf = (rows: Row[], projects: readonly Project[] = []): Page => {
  const byNumber = new Map(rows.map((row) => [row.number, row]))
  const standing = rows.map((row) => {
    const base = row.parent === null ? undefined : byNumber.get(row.parent)
    return base === undefined || isCut(row, base) ? { ...row, parent: null } : row
  })
  const trees = forestOf(standing, { keyOf: (row) => row.number, parentOf: (row) => row.parent })
  return inboxOf(trees, { membersOf: nodesUnder, attentionOf: (node) => attentionOf(node.row), ticketOf: (node) => node.row.ticket, within, index: indexOf(standing, projects) })
}

export const nodesOf = (page: Page, attention: Attention): Node[] =>
  page.tiers.filter((tier) => tier.attention === attention).flatMap((tier) => tier.cells.flatMap((cell) => cell.rows.map((filed) => filed.item)))

export const flatten = (nodes: readonly Node[]): Row[] => flattenTree(nodes)

export const rowsOfPage = (page: Page): Row[] => flatten(page.flat.map((filed) => filed.item))
