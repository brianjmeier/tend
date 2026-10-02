/** Mermaid mindmap's editable subset. A mindmap is one rooted tree; source
 * indentation selects the nearest earlier node at a shallower column. This
 * reader refuses semantic features the board cannot round-trip instead of
 * silently flattening them into labels. */
import type { BoardOp, BoardPatchInput, BoardReadBoard } from "../../../tend/src/handle"
import { BOARD_MAX_ID_CHARS, BOARD_MAX_OPS_PER_PATCH, BOARD_MAX_SHAPES } from "../../../boards/src/board-geometry"
import { MERMAID_HEADER_KEYWORDS } from "../../../boards/src/board-mermaid"
import { boardShapeBounds } from "../../../boards/src/board-layout"
import {
  BOARD_BOX_TEXT_INSET_PX, BOARD_LABEL_CHAR_PX, BOARD_TEXT_LINE_OF,
  BOARD_TEXT_SIZE_PX, boardTextColumns, fitBoxToText, textShapeLines,
} from "../../../boards/src/board-text"
import { layeredLayout } from "./layered-layout"
import { identifier, type Destination, type Extent, type Point } from "./mermaid-flowchart"
import { vacantExtent } from "./drawing-guards"
import { occupiedBy } from "./occupied-space"

type Shape = Extract<BoardOp, { op: "add" }>["shape"]
type NodeShape = Extract<Shape, { kind: "rect" | "ellipse" | "diamond" }> | Extract<Shape, { kind: "text" }>
export type MindmapNode = {
  /** Source order, also the stable parent index in this parse. */
  text: string
  explicitId?: string
  parent?: number
  kind: NodeShape["kind"]
  /** Explicit ID, or the full path of labels from the root. */
  key: string
}
export type Mindmap = { nodes: MindmapNode[]; unsaid: string[] }
export type MindmapInput = { destination: Destination; board: BoardReadBoard; namespace: string; origin: Point }

const refuse = (reason: string): never => { throw new Error(`Mindmap: ${reason}`) }
const MAX_SOURCE = 32_768
const MAX_NODES = 80
const MAX_LABEL = 120
const ID = "[A-Za-z0-9_]+(?:-[A-Za-z0-9_]+)*"
const SQUARE = new RegExp(`^(${ID})\\[([^\\[\\]]+)\\]$`)
const CIRCLE = new RegExp(`^(${ID})\\(\\(([^()]+)\\)\\)$`)
const ROUNDED = new RegExp(`^(${ID})\\(([^()]+)\\)$`)
const CONTROL = /[\x00-\x1f\x7f]/

/** The one identity rule shared by insert and eventual read-back/revision. */
export function mindmapNodeKey(explicitId: string | undefined, labelsFromRoot: readonly string[]): string {
  return explicitId === undefined ? `path:${JSON.stringify(labelsFromRoot)}` : `id:${explicitId}`
}

/** Explicit Mermaid IDs stay readable in the native ID so read-back can
 * recover them. A stable hash keeps bare-label paths within Board's limit;
 * those paths can be reconstructed from the text nodes and bound lines. */
export function mindmapShapeId(namespace: string, key: string): string {
  if (key.startsWith("id:")) return `${namespace}:node:i:${key.slice(3)}`
  let value = 0xcbf29ce484222325n
  for (const byte of new TextEncoder().encode(key)) {
    value ^= BigInt(byte)
    value = BigInt.asUintN(64, value * 0x100000001b3n)
  }
  return `${namespace}:node:p:${value.toString(16).padStart(16, "0")}`
}

function nodeOf(line: string): Pick<MindmapNode, "text" | "kind" | "explicitId"> {
  if (/::icon\s*\(/i.test(line)) refuse("icon syntax cannot be preserved as editable shapes.")
  if (line.includes(":::") || /^(?:classDef|class)\b/i.test(line)) refuse("class syntax cannot be preserved as editable shapes.")
  if (line.includes("\"`") || line.includes("`\"")) refuse("Markdown string syntax cannot be preserved as editable shapes.")
  if (/<\/?[A-Za-z][^>]*>/.test(line)) refuse("HTML label markup cannot be preserved as editable shapes.")
  if (new RegExp(`^${ID}\\)\\).*\\(\\($`).test(line)) refuse("bang shape has no native match.")
  if (new RegExp(`^${ID}\\).*\\($`).test(line)) refuse("cloud shape has no native match.")
  if (new RegExp(`^${ID}\\{\\{.*\\}\\}$`).test(line)) refuse("hexagon shape has no native match.")
  const circle = CIRCLE.exec(line)
  const match = circle ?? SQUARE.exec(line) ?? ROUNDED.exec(line)
  if (match !== null) {
    const text = match[2]!.trim()
    if (text.length === 0) refuse("empty shaped node label.")
    return { explicitId: match[1]!, text, kind: circle === null ? "rect" : "ellipse" }
  }
  if (new RegExp(`^${ID}[\\[({)]`).test(line) || /^[\[({]/.test(line)) refuse("shape syntax is malformed or unsupported.")
  return { text: line, kind: "text" }
}

/** Read one Mermaid mindmap without drawing. Comments are the sole lossy
 * syntax and are reported in `unsaid`; all other unmatched syntax refuses. */
export function readMindmap(source: string): Mindmap {
  if (source.length === 0 || source.length > MAX_SOURCE) refuse(`source must hold 1–${MAX_SOURCE} characters.`)
  const nodes: MindmapNode[] = [], unsaid: string[] = []
  const ancestors: { indent: number; index: number; labels: string[] }[] = []
  const keys = new Set<string>()
  let header = false
  for (const whole of source.split(/\r?\n|\r/)) {
    const commentAt = whole.indexOf("%%")
    const raw = commentAt < 0 ? whole : whole.slice(0, commentAt)
    const comment = commentAt < 0 ? undefined : whole.slice(commentAt).trim()
    const line = raw.trim()
    if (comment?.startsWith("%%{")) refuse("Mermaid directive configuration cannot be preserved as editable shapes.")
    if (comment !== undefined) unsaid.push(`not drawn: the comment ${comment}`)
    if (line.length === 0) continue
    if (/^---$/.test(line) || /^config\s*:/i.test(line)) refuse("front matter configuration cannot be preserved as editable shapes.")
    if (/^layout\s*:/i.test(line)) refuse("layout configuration cannot be preserved as editable shapes.")
    if (!header) {
      if (line !== "mindmap") refuse(`expected a mindmap header; found ${line.slice(0, 80)}.`)
      header = true
      continue
    }
    if (line === "mindmap") refuse("a second mindmap root/diagram is unsupported.")
    const otherHeader = MERMAID_HEADER_KEYWORDS.find(keyword => keyword !== "mindmap" && keyword.toLowerCase() === line.toLowerCase())
    if (otherHeader !== undefined) refuse(`${otherHeader} is another Mermaid diagram header; insert it separately, or write an explicit mindmap node such as id[${otherHeader}].`)
    const indentText = /^\s*/.exec(raw)![0]
    if (indentText.includes("\t")) refuse("tab indentation is unsupported; use spaces.")
    const indent = indentText.length
    if (CONTROL.test(line)) refuse("node label contains a control character.")
    const parsed = nodeOf(line)
    if (parsed.text.length > MAX_LABEL) refuse(`node label exceeds ${MAX_LABEL} characters.`)
    while (ancestors.length > 0 && ancestors[ancestors.length - 1]!.indent >= indent) ancestors.pop()
    if (nodes.length > 0 && ancestors.length === 0) refuse("a second root is unsupported; indent it below the root.")
    const parent = ancestors.at(-1)
    const labels = [...(parent?.labels ?? []), parsed.text]
    const key = mindmapNodeKey(parsed.explicitId, labels)
    if (keys.has(key)) refuse(`duplicate node key ${key}; give a distinct label path or explicit ID.`)
    keys.add(key)
    const index = nodes.length
    nodes.push({ ...parsed, ...(parent === undefined ? {} : { parent: parent.index }), key })
    if (nodes.length > MAX_NODES) refuse(`mindmap exceeds ${MAX_NODES} nodes.`)
    ancestors.push({ indent, index, labels })
  }
  if (!header) refuse("start with mindmap.")
  if (nodes.length === 0) refuse("mindmap needs a root node.")
  return { nodes, unsaid }
}

const MAX_WIDTH = 200
const MIN_BOX = { w: 96, h: 44 } as const
const RANK_GAP = 56, NODE_GAP = 48
const finite = (...numbers: number[]) => numbers.every(Number.isFinite)

function sizeOf(node: MindmapNode): { w: number; h: number } {
  const labelWidth = boardTextColumns(node.text) * BOARD_LABEL_CHAR_PX
  if (node.kind === "text") {
    const sample: Extract<NodeShape, { kind: "text" }> = { id: "measure", kind: "text", x: 0, y: 0, text: node.text, wrapWidth: MAX_WIDTH }
    const lines = textShapeLines(sample)
    return { w: Math.max(...lines.map(line => boardTextColumns(line))) * BOARD_LABEL_CHAR_PX,
      h: lines.length * BOARD_TEXT_LINE_OF(BOARD_TEXT_SIZE_PX.s) }
  }
  const w = Math.max(MIN_BOX.w, Math.min(MAX_WIDTH, labelWidth + BOARD_BOX_TEXT_INSET_PX * 2))
  const fitted = fitBoxToText({ id: "measure", kind: node.kind, x: 0, y: 0, w, h: MIN_BOX.h, text: node.text })
  return { w: fitted.w, h: fitted.h }
}

/** One whole insertion. Native IDs depend on source identity, not position;
 * later revisions can preserve a hand-moved node while adding its sibling. */
export function mermaidMindmap(source: string, input: MindmapInput): {
  basedOnRevision: number; patch: BoardPatchInput; extent: Extent; origin: Point; unsaid: string[]
} {
  const board = input.board
  if (!("shapes" in board)) return refuse("a full board read is required.")
  if (!Number.isSafeInteger(board.revision) || board.revision < 0) refuse("invalid board revision.")
  if (!identifier.test(input.namespace)) refuse("namespace must be a letter followed by up to 23 letters, digits or underscores.")
  const { destination, origin } = input
  const owner = "station" in destination ? destination.station : destination.session
  if ((destination.station !== undefined) === (destination.session !== undefined) || typeof owner !== "string" || !owner ||
    typeof destination.board !== "string" || !destination.board || destination.board.length > BOARD_MAX_ID_CHARS) {
    refuse("select exactly one station or session and a valid board ID.")
  }
  if (!finite(origin.x, origin.y)) refuse("origin must be finite.")
  const { nodes, unsaid } = readMindmap(source)
  const count = 2 * nodes.length - 1
  if (count > BOARD_MAX_OPS_PER_PATCH) refuse(`insertion would exceed ${BOARD_MAX_OPS_PER_PATCH} operations in one patch.`)
  if (board.shapes.length + count > BOARD_MAX_SHAPES) refuse(`destination would exceed ${BOARD_MAX_SHAPES} shapes.`)
  const existing = new Set(board.shapes.map(shape => shape.id))
  const ids = nodes.map(node => mindmapShapeId(input.namespace, node.key))
  for (const id of ids) {
    if (id.length > BOARD_MAX_ID_CHARS) refuse(`shape ID ${id} exceeds ${BOARD_MAX_ID_CHARS} characters; shorten the namespace or explicit node ID.`)
    if (existing.has(id)) refuse(`shape ID collision: ${id}. Choose another namespace.`)
    existing.add(id)
  }
  const edges = nodes.flatMap((node, index) => node.parent === undefined ? [] : [{ from: ids[node.parent], to: ids[index] }])
  const sizes = new Map(ids.map((id, index) => [id, sizeOf(nodes[index]!)]))
  const { at } = layeredLayout({ ids, edges, size: id => sizes.get(id)!, vertical: false, reversed: false,
    gaps: { rank: RANK_GAP, node: NODE_GAP, component: NODE_GAP * 2 } })
  const nodeShapes: NodeShape[] = nodes.map((node, index) => {
    const top = at.get(ids[index]!)!, size = sizes.get(ids[index]!)!
    const x = origin.x + top.x, y = origin.y + top.y
    if (!finite(x, y, x + size.w, y + size.h)) refuse("layout coordinates overflow.")
    return node.kind === "text"
      ? { id: ids[index]!, kind: "text", text: node.text, x, y: y + size.h / 2, wrapWidth: MAX_WIDTH }
      : { id: ids[index]!, kind: node.kind, text: node.text, x, y, w: size.w, h: size.h }
  })
  const bounds = nodeShapes.map(shape => boardShapeBounds(shape)!)
  const x0 = Math.min(...bounds.map(bound => bound.x0)), y0 = Math.min(...bounds.map(bound => bound.y0))
  const x1 = Math.max(...bounds.map(bound => bound.x1)), y1 = Math.max(...bounds.map(bound => bound.y1))
  const desired = { x: x0, y: y0, w: x1 - x0, h: y1 - y0 }
  const clear = vacantExtent(desired, occupiedBy(board.shapes), "LR", refuse)
  const dx = clear.x - desired.x, dy = clear.y - desired.y
  const placed: NodeShape[] = nodeShapes.map(shape => ({ ...shape, x: shape.x + dx, y: shape.y + dy }))
  const lines: Shape[] = edges.map(edge => {
    const id = `${input.namespace}:edge:${edge.to!.slice(`${input.namespace}:node:`.length)}`
    if (id.length > BOARD_MAX_ID_CHARS || existing.has(id)) refuse(`shape ID collision or length limit: ${id}. Choose another namespace.`)
    existing.add(id)
    return { id, kind: "line", from: edge.from!, to: edge.to! }
  })
  return { basedOnRevision: input.board.revision,
    patch: { ...destination, ops: [...placed, ...lines].map(shape => ({ op: "add", shape })) },
    extent: clear, origin: { x: origin.x + dx, y: origin.y + dy }, unsaid }
}
