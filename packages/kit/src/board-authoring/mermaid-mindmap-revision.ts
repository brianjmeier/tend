import type { BoardOp, BoardPatchInput, BoardReadBoard } from "../../../tend/src/handle"
import { BOARD_MAX_OPS_PER_PATCH, BOARD_MAX_SHAPES, type BoardShape } from "../../../boards/src/board-geometry"
import { boardShapeBounds } from "../../../boards/src/board-layout"
import { lineHeadsOf } from "../../../boards/src/board-line-ends"
import { identifier, type Destination } from "./mermaid-flowchart"
import { vacantExtent } from "./drawing-guards"
import { mermaidMindmap, mindmapShapeId, readMindmap } from "./mermaid-mindmap"
import { occupiedBy } from "./occupied-space"

type FullBoard = Extract<BoardReadBoard, { shapes: unknown }>
type NodeShape = Extract<BoardShape, { kind: "rect" | "ellipse" | "diamond" | "text" }>
type Line = Extract<BoardShape, { kind: "line" }>
type Drawing = { nodes: Map<string, NodeShape>; lines: Map<string, Line>; parent: Map<string, string>; root: string }
export type MindmapRevisionInput = { destination: Destination; board: BoardReadBoard; namespace: string }
export type MindmapRevisionSummary = { added: number; removed: number; changed: number; kept: number }

const refuse = (detail: string): never => { throw new Error(`Mindmap: ${detail}`) }
const finite = (...numbers: number[]) => numbers.every(Number.isFinite)
const median = (values: number[]): number => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)]!
const textOf = (shape: NodeShape): string => shape.text ?? ""
const topOf = (shape: NodeShape): { x: number; y: number } => {
  const bounds = boardShapeBounds(shape)
  if (bounds === undefined) return refuse(`${shape.id} has no visible bounds; change it with board.patch.`)
  return { x: bounds.x0, y: bounds.y0 }
}
const owns = (id: string, namespace: string) => id.startsWith(`${namespace}:`)

/** Read exactly the shape vocabulary the converter writes. Any foreign
 * anchor, extra stroke, broken tree or unspellable hand edit refuses. */
function drawingOf(board: FullBoard, namespace: string): Drawing {
  const nodes = new Map<string, NodeShape>(), lines = new Map<string, Line>(), parent = new Map<string, string>()
  const nodePrefix = `${namespace}:node:`, edgePrefix = `${namespace}:edge:`
  for (const shape of board.shapes) {
    if (!owns(shape.id, namespace)) continue
    if (shape.id.startsWith(nodePrefix)) {
      const key = shape.id.slice(nodePrefix.length)
      const explicit = key.startsWith("i:") && (shape.kind === "rect" || shape.kind === "ellipse") &&
        /^[A-Za-z0-9_]+(?:-[A-Za-z0-9_]+)*$/.test(key.slice(2))
      const path = /^p:[a-f0-9]{16}$/.test(key) && shape.kind === "text"
      if (!explicit && !path) refuse(`${shape.id} is not a native mindmap node; change it with board.patch.`)
      if (nodes.has(shape.id)) refuse(`${shape.id} repeats a mindmap node; change it with board.patch.`)
      nodes.set(shape.id, shape as NodeShape)
    } else if (shape.id.startsWith(edgePrefix) && /^(?:i:[A-Za-z0-9_]+(?:-[A-Za-z0-9_]+)*|p:[a-f0-9]{16})$/.test(shape.id.slice(edgePrefix.length)) && shape.kind === "line") {
      lines.set(shape.id, shape)
    } else refuse(`${shape.id} is not a native mindmap shape; change it with board.patch.`)
  }
  if (nodes.size === 0) refuse(`nothing is drawn under ${namespace}; insert a mindmap first.`)
  for (const line of lines.values()) {
    const from = typeof line.from === "string" ? line.from : undefined
    const to = typeof line.to === "string" ? line.to : undefined
    if (from === undefined || to === undefined || !nodes.has(from) || !nodes.has(to))
      refuse(`${line.id} is rewired to a foreign shape or point; change it with board.patch.`)
    const child = to!
    if (line.id !== `${edgePrefix}${child.slice(nodePrefix.length)}`)
      refuse(`${line.id} does not carry its child key; change it with board.patch.`)
    if (from === child || parent.has(child)) refuse(`${line.id} creates a cycle or second parent; change it with board.patch.`)
    parent.set(child, from!)
  }
  const roots = [...nodes.keys()].filter(id => !parent.has(id))
  if (roots.length !== 1 || lines.size !== nodes.size - 1) refuse("native mindmap is not one rooted tree; change its lines with board.patch.")
  const root = roots[0]!
  const seen = new Set<string>(), queue = [root]
  while (queue.length > 0) {
    const id = queue.pop()!
    if (seen.has(id)) refuse("native mindmap has a cycle; change its lines with board.patch.")
    seen.add(id)
    for (const [child, ancestor] of parent) if (ancestor === id) queue.push(child)
  }
  if (seen.size !== nodes.size) refuse("native mindmap has a disconnected branch; change its lines with board.patch.")
  return { nodes, lines, parent, root }
}

const labelOf = (shape: NodeShape, namespace: string): string => {
  const text = textOf(shape)
  const prefix = `${namespace}:node:i:`
  if (shape.kind === "text") return text
  const id = shape.id.slice(prefix.length)
  return shape.kind === "ellipse" ? `${id}((${text}))` : `${id}[${text}]`
}
const lane = (shape: NodeShape): number => {
  const bounds = boardShapeBounds(shape)!
  return (bounds.y0 + bounds.y1) / 2
}

/** Canonical source follows the drawing's parent lines and visible vertical
 * sibling order. It never reads a hidden source copy. */
export function mindmapSource(board: BoardReadBoard, namespace: string): { source: string; unsaid: string[] } {
  if (!("shapes" in board)) return refuse("a full board read is required.")
  if (!identifier.test(namespace)) refuse("namespace must be a letter followed by up to 23 letters, digits or underscores.")
  const drawn = drawingOf(board, namespace)
  const lines = ["mindmap"], unsaid: string[] = []
  const walk = (id: string, depth: number) => {
    const shape = drawn.nodes.get(id)!
    lines.push(`${"  ".repeat(depth + 1)}${labelOf(shape, namespace)}`)
    if (shape.color !== undefined) unsaid.push(`${id} is ${shape.color}`)
    if (shape.link !== undefined) unsaid.push(`${id} is linked to session ${shape.link.session}`)
    const children = [...drawn.parent].filter(([, p]) => p === id).map(([child]) => child)
      .sort((a, b) => lane(drawn.nodes.get(a)!) - lane(drawn.nodes.get(b)!) || a.localeCompare(b))
    for (const child of children) walk(child, depth + 1)
  }
  walk(drawn.root, 0)
  const source = lines.join("\n")
  const parsed = (() => {
    try { return readMindmap(source) }
    catch (error) { return refuse(`a native label cannot be written as Mermaid: ${error instanceof Error ? error.message : String(error)} Change it with board.patch.`) }
  })()
  for (const node of parsed.nodes) {
    const id = mindmapShapeId(namespace, node.key)
    if (!drawn.nodes.has(id)) refuse(`the label path or explicit ID of ${id} no longer matches its native identity; change it with board.patch.`)
  }
  for (const shape of drawn.lines.values()) {
    const heads = lineHeadsOf(shape)
    if (heads.from !== "none" || heads.to !== "none") unsaid.push(`${shape.id} has hand-edited ends ${heads.from} → ${heads.to}`)
    if (shape.dash) unsaid.push(`${shape.id} is dashed`)
    if (shape.color !== undefined) unsaid.push(`${shape.id} is ${shape.color}`)
    if (shape.link !== undefined) unsaid.push(`${shape.id} is linked to session ${shape.link.session}`)
  }
  return { source, unsaid }
}

/** Diff a new whole source against the native drawing, retaining surviving
 * shapes' hand positions, colours, links and line identities. */
export function reviseMindmap(source: string, input: MindmapRevisionInput): {
  basedOnRevision: number; patch: BoardPatchInput; summary: MindmapRevisionSummary; unchanged: boolean; unsaid: string[]
} {
  const { board, destination, namespace } = input
  if (!("shapes" in board)) return refuse("a full board read is required.")
  if (!Number.isSafeInteger(board.revision) || board.revision < 0) refuse("invalid board revision.")
  if (!identifier.test(namespace)) refuse("namespace must be a letter followed by up to 23 letters, digits or underscores.")
  const current = drawingOf(board, namespace)
  const { unsaid } = mindmapSource(board, namespace)
  const draft = mermaidMindmap(source, { destination, board: { revision: board.revision, shapes: [] }, namespace, origin: { x: 0, y: 0 } })
  const wanted = draft.patch.ops.flatMap(op => op.op === "add" ? [op.shape] : [])
  const wantedNodes = new Map(wanted.filter((shape): shape is NodeShape => shape.kind === "rect" || shape.kind === "ellipse" || shape.kind === "text").map(shape => [shape.id, shape]))
  const wantedLines = wanted.filter((shape): shape is Line => shape.kind === "line")
  const wantedByChild = new Map(wantedLines.map(shape => [shape.to as string, shape]))
  const oldByChild = new Map([...current.lines.values()].map(shape => [shape.to as string, shape]))
  const summary: MindmapRevisionSummary = { added: 0, removed: 0, changed: 0, kept: 0 }
  const edgeRemovals: BoardOp[] = [], nodeRemovals: BoardOp[] = [], nodeChanges: BoardOp[] = [], nodeAdds: BoardOp[] = [], edgeChanges: BoardOp[] = [], edgeAdds: BoardOp[] = []
  for (const [child, line] of oldByChild) if (!wantedByChild.has(child)) { edgeRemovals.push({ op: "remove", id: line.id }); summary.removed++ }
  for (const [id] of current.nodes) if (!wantedNodes.has(id)) { nodeRemovals.push({ op: "remove", id }); summary.removed++ }
  const staying = [...wantedNodes].filter(([id]) => current.nodes.has(id))
  const shift = staying.length > 0 ? {
    x: median(staying.map(([id, shape]) => topOf(current.nodes.get(id)!).x - topOf(shape).x)),
    y: median(staying.map(([id, shape]) => topOf(current.nodes.get(id)!).y - topOf(shape).y)),
  } : topOf(current.nodes.get(current.root)!)
  const surviving = new Set(staying.map(([id]) => id))
  const obstacles = occupiedBy(board.shapes.filter(shape => !owns(shape.id, namespace) || surviving.has(shape.id)), board.shapes)
  for (const [id, shape] of wantedNodes) {
    const old = current.nodes.get(id)
    if (old !== undefined) {
      if (old.kind === shape.kind && textOf(old) === textOf(shape)) summary.kept++
      else {
        const replacement = old.kind === "text" && shape.kind === "text"
          ? { ...old, text: shape.text } : old.kind !== "text" && shape.kind !== "text"
            ? { ...old, kind: shape.kind, text: shape.text }
            : refuse(`${id} changes between bare text and a box; remove and re-add it.`)
        nodeChanges.push({ op: "replace", shape: replacement as NodeShape }); summary.changed++
      }
    } else {
      const desired = { ...shape, x: shape.x + shift.x, y: shape.y + shift.y }
      const bounds = boardShapeBounds(desired)!
      const extent = { x: bounds.x0, y: bounds.y0, w: bounds.x1 - bounds.x0, h: bounds.y1 - bounds.y0 }
      const clear = vacantExtent(extent, obstacles, "TD", refuse)
      const placed = { ...desired, x: desired.x + clear.x - extent.x, y: desired.y + clear.y - extent.y }
      if (!finite(placed.x, placed.y)) refuse("layout coordinates overflow.")
      obstacles.push(clear)
      nodeAdds.push({ op: "add", shape: placed }); summary.added++
    }
  }
  const reserved = new Set(board.shapes.filter(shape => !edgeRemovals.some(op => op.op === "remove" && op.id === shape.id)).map(shape => shape.id))
  for (const [child, desired] of wantedByChild) {
    const old = oldByChild.get(child)
    if (old !== undefined) {
      if (old.from === desired.from) summary.kept++
      else { edgeChanges.push({ op: "replace", shape: { ...old, from: desired.from } }); summary.changed++ }
    } else {
      if (reserved.has(desired.id)) refuse(`shape ID collision: ${desired.id}.`)
      reserved.add(desired.id)
      edgeAdds.push({ op: "add", shape: desired }); summary.added++
    }
  }
  const ops = [...edgeRemovals, ...nodeRemovals, ...nodeChanges, ...nodeAdds, ...edgeChanges, ...edgeAdds]
  if (ops.length > BOARD_MAX_OPS_PER_PATCH) refuse(`revision exceeds ${BOARD_MAX_OPS_PER_PATCH} operations in one patch.`)
  if (board.shapes.length - edgeRemovals.length - nodeRemovals.length + nodeAdds.length + edgeAdds.length > BOARD_MAX_SHAPES)
    refuse(`destination would exceed ${BOARD_MAX_SHAPES} shapes.`)
  return { basedOnRevision: board.revision, patch: { ...destination, ops }, summary, unchanged: ops.length === 0, unsaid }
}
