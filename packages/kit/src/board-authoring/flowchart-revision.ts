import { lineHeadsOf } from "../../../boards/src/board-line-ends"
import type { BoardOp, BoardPatchInput, BoardReadBoard } from "../../../tend/src/handle"
import { boardLinkWords, BOARD_MAX_OPS_PER_PATCH, BOARD_MAX_SHAPES, isBoxKind } from "../../../boards/src/board-geometry"
import {
  BLOCK_GAP, identifier, layoutBoxes, selfLoopPoints,
} from "./mermaid-flowchart"
import { checkDestination, reserverOver, vacantExtent } from "./drawing-guards"
import type { Box, Destination, Point, Shape } from "./mermaid-flowchart"
import { nodeIdentifier, readFlowchart, spellEdge, spellLabel, type Direction, type Graph } from "./mermaid-reader"
import { occupiedBy, type Obstacle } from "./occupied-space"


type Arrow = Extract<Shape, { kind: "arrow" | "line" }>
type FullBoard = Extract<BoardReadBoard, { shapes: unknown }>
type Drawn = { nodes: Map<string, Box>; arrows: Map<string, Arrow> }
type Drawing = Map<number, Drawn>

export type RevisionInput = {
  destination: Destination
  board: BoardReadBoard
  namespace: string
}

export type RevisionSummary = { added: number; removed: number; changed: number; kept: number }

const refuse = (detail: string): never => { throw new Error(`Flowchart: ${detail}`) }
const median = (values: number[]): number => {
  const sorted = [...values].sort((a, b) => a - b)
  return sorted[Math.floor(sorted.length / 2)]!
}

function drawingOf(board: FullBoard, namespace: string): Drawing {
  const drawing: Drawing = new Map()
  const diagramAt = (index: number): Drawn => {
    const found = drawing.get(index) ?? { nodes: new Map(), arrows: new Map() }
    drawing.set(index, found)
    return found
  }
  const isBox = (shape: Shape): shape is Box => isBoxKind(shape.kind)
  const pending: { index: number; arrow: Arrow }[] = []
  const owned = (board.shapes as Shape[]).filter(shape => shape.id.startsWith(`${namespace}:`))
  for (const shape of owned) {
    const match = /^[^:]+:(\d+):(node|edge):(.+)$/.exec(shape.id)
    const isNode = match !== null && match[2] === "node" && nodeIdentifier.test(match[3]!) && isBox(shape)
    const isEdge = match !== null && match[2] === "edge" && /^\d+$/.test(match[3]!) && (shape.kind === "arrow" || shape.kind === "line")
    if (!isNode && !isEdge) refuse(`${shape.id} is not a flowchart shape; change it with board.patch.`)
    const index = Number(match![1])
    if (isNode) diagramAt(index).nodes.set(match![3]!, shape as Box)
    else pending.push({ index, arrow: shape as Arrow })
  }
  for (const { index, arrow } of pending) {
    const local = (anchor: Arrow["from"]): string | null => {
      const prefix = `${namespace}:${index}:node:`
      const isOwn = typeof anchor === "string" && anchor.startsWith(prefix) && diagramAt(index).nodes.has(anchor.slice(prefix.length))
      return isOwn ? anchor.slice(prefix.length) : null
    }
    const from = local(arrow.from)
    const to = local(arrow.to)
    if (from === null || to === null) refuse(`${arrow.id} does not join two nodes of its diagram; change it with board.patch.`)
    const pair = spellEdge({ from: from!, to: to!, ...(arrow.kind === "line" ? { line: true as const } : {}) })
    if (diagramAt(index).arrows.has(pair)) refuse(`${arrow.id} repeats the edge ${pair}; remove one with board.patch.`)
    diagramAt(index).arrows.set(pair, arrow)
  }
  if (drawing.size === 0) refuse(`nothing is drawn under ${namespace}; insert a flowchart first.`)
  return drawing
}

const centre = (box: Box): Point => ({ x: box.x + box.w / 2, y: box.y + box.h / 2 })

function directionOf(drawn: Drawn): Direction {
  let right = 0, left = 0, down = 0, up = 0
  for (const arrow of drawn.arrows.values()) {
    const from = centre(drawn.nodes.get((arrow.from as string).split(":node:")[1]!)!)
    const to = centre(drawn.nodes.get((arrow.to as string).split(":node:")[1]!)!)
    const dx = to.x - from.x, dy = to.y - from.y
    if (Math.abs(dx) > Math.abs(dy)) { if (dx > 0) right++; else left++ }
    else if (dy > 0) down++
    else if (dy < 0) up++
  }
  let across = right + left
  let along = down + up
  if (across === 0 && along === 0) {
    const boxes = [...drawn.nodes.values()]
    const xs = boxes.map(box => box.x)
    const ys = boxes.map(box => box.y)
    across = Math.max(...xs) - Math.min(...xs)
    along = Math.max(...ys) - Math.min(...ys)
  }
  if (across > along) return left > right ? "RL" : "LR"
  return up > down ? "BT" : "TD"
}

const bracketsOf = { rect: ["[", "]"], diamond: ["{", "}"], ellipse: ["(", ")"] } as const

const spell = (text: string | undefined, id: string): string => {
  const spelled = text === undefined ? undefined : spellLabel(text)
  if (spelled === undefined) {
    return refuse(`the label of ${id} cannot be written in Mermaid; change it with board.patch (a label may not be empty, run past 120 characters or hold a quote).`)
  }
  return spelled
}

export function flowchartSource(board: BoardReadBoard, namespace: string): { source: string; unsaid: string[] } {
  if (!("shapes" in board)) return refuse("a full board read is required.")
  if (!identifier.test(namespace)) refuse("namespace must be a letter followed by up to 23 letters, digits or underscores.")
  const drawing = drawingOf(board, namespace)
  const blocks: string[] = []
  const unsaid: string[] = []
  for (const index of [...drawing.keys()].sort((a, b) => a - b)) {
    const drawn = drawing.get(index)!
    const lines = [`flowchart ${directionOf(drawn)}`]
    for (const [id, box] of drawn.nodes) {
      const [open, close] = bracketsOf[box.kind]
      lines.push(`  ${id}${open}${spell(box.text, box.id)}${close}`)
      if (box.color !== undefined) unsaid.push(`${id} is ${box.color}`)
      if (box.link !== undefined) unsaid.push(`${id} is ${boardLinkWords(box.link)}`)
    }
    for (const arrow of drawn.arrows.values()) {
      const from = (arrow.from as string).split(":node:")[1]!
      const to = (arrow.to as string).split(":node:")[1]!
      const text = arrow.text === undefined ? "" : `|${spell(arrow.text, arrow.id)}|`
      const link = arrow.kind === "line" ? "---" : "-->"
      lines.push(`  ${from} ${link}${text} ${to}`)
      if (arrow.color !== undefined) unsaid.push(`${from} ${link} ${to} is ${arrow.color}`)
      if (arrow.kind === "arrow" && arrow.route === "hand" && from !== to) unsaid.push(`${from} --> ${to} is routed by hand`)
      if (arrow.fromHead !== undefined || arrow.toHead !== undefined) {
        const heads = lineHeadsOf(arrow)
        unsaid.push(`${from} ${link} ${to} has ends ${heads.from} → ${heads.to}`)
      }
      if (arrow.dash === true) unsaid.push(`${from} ${link} ${to} is dashed`)
    }
    blocks.push(lines.join("\n"))
  }
  return { source: blocks.join("\n\n"), unsaid }
}

function reachOf(drawing: Drawing): { x: number; bottom: number } {
  const xs: number[] = []
  const ys: number[] = []
  for (const drawn of drawing.values()) {
    for (const box of drawn.nodes.values()) { xs.push(box.x); ys.push(box.y + box.h) }
    for (const arrow of drawn.arrows.values()) for (const point of (arrow.kind === "arrow" ? arrow.points : undefined) ?? []) ys.push(point.y)
  }
  return { x: Math.min(...xs), bottom: Math.max(...ys) }
}

const NOTHING_DRAWN: Drawn = { nodes: new Map(), arrows: new Map() }

function shiftOf(fresh: Map<string, Box>, old: Drawn, below: Point): Point {
  const staying = [...fresh].filter(([id]) => old.nodes.has(id))
  const boxes = [...old.nodes.values()]
  if (staying.length > 0) {
    return {
      x: median(staying.map(([id, box]) => old.nodes.get(id)!.x - box.x)),
      y: median(staying.map(([id, box]) => old.nodes.get(id)!.y - box.y)),
    }
  }
  if (boxes.length > 0) return { x: Math.min(...boxes.map(box => box.x)), y: Math.min(...boxes.map(box => box.y)) }
  return below
}

type Ops = { removals: BoardOp[]; replacements: BoardOp[]; nodes: BoardOp[]; arrows: BoardOp[] }

const isSameText = (a: string | undefined, b: string | undefined): boolean => (a ?? null) === (b ?? null)
const withText = <T extends object>(shape: T, text: string | undefined): T & { text?: string } =>
  text === undefined ? shape : { ...shape, text }

function diffDiagram(graph: Graph, old: Drawn, ops: Ops, summary: RevisionSummary, place: {
  namespace: string; index: number; reserve: (id: string) => string; below: Point; occupied: Obstacle[]
}): { bottom: number } {
  const prefix = `${place.namespace}:${place.index}`
  const nodeId = (id: string) => `${prefix}:node:${id}`
  const fresh = layoutBoxes(graph, { x: 0, y: 0 }, nodeId, place.reserve)
  const shift = shiftOf(fresh, old, place.below)
  const wanted = new Set(graph.edges.map(spellEdge))
  const remove = (id: string) => { ops.removals.push({ op: "remove", id }); summary.removed++ }
  for (const [pair, arrow] of old.arrows) if (!wanted.has(pair)) remove(arrow.id)
  for (const [id, box] of old.nodes) if (!fresh.has(id)) remove(box.id)
  const placed = new Map<string, Box>()
  for (const [id, box] of fresh) {
    const standing = old.nodes.get(id)
    if (standing === undefined) {
      const shape = vacantExtent({ ...box, x: box.x + shift.x, y: box.y + shift.y }, place.occupied, graph.direction, refuse)
      place.occupied.push(shape)
      placed.set(id, shape)
      ops.nodes.push({ op: "add", shape })
      summary.added++
    } else {
      placed.set(id, standing)
      const isSame = standing.kind === box.kind && isSameText(standing.text, box.text)
      if (isSame) summary.kept++
      else { ops.replacements.push({ op: "replace", shape: { ...standing, kind: box.kind, text: box.text } }); summary.changed++ }
    }
  }
  let next = Math.max(-1, ...[...old.arrows.values()].map(arrow => Number(arrow.id.split(":edge:")[1])))
  for (const edge of graph.edges) {
    const standing = old.arrows.get(spellEdge(edge))
    if (standing === undefined) {
      const isSelfLoop = edge.from === edge.to
      const id = place.reserve(`${prefix}:edge:${++next}`)
      ops.arrows.push({ op: "add", shape: edge.line
        ? withText({ id, kind: "line", from: nodeId(edge.from), to: nodeId(edge.to) }, edge.text)
        : withText({
          id, kind: "arrow",
          from: nodeId(edge.from), to: nodeId(edge.to), route: isSelfLoop ? "hand" : "auto",
          ...(isSelfLoop ? { points: selfLoopPoints(placed.get(edge.from)!) } : {}),
        }, edge.text) })
      summary.added++
    } else if (isSameText(standing.text, edge.text)) summary.kept++
    else {
      const { text: _text, ...rest } = standing
      ops.replacements.push({ op: "replace", shape: withText(rest, edge.text) })
      summary.changed++
    }
  }
  return { bottom: Math.max(...[...placed.values()].map(box => box.y + box.h)) }
}

const REVISION_OPERATION_LIMIT = BOARD_MAX_OPS_PER_PATCH

export function reviseFlowchart(source: string, input: RevisionInput): {
  basedOnRevision: number; patch: BoardPatchInput; summary: RevisionSummary; unsaid: string[]
} {
  if (!("shapes" in input.board)) return refuse("a full board read is required.")
  if (!Number.isSafeInteger(input.board.revision) || input.board.revision < 0) refuse("invalid board revision.")
  const { destination, namespace, board } = input
  checkDestination(destination, refuse)
  if (!identifier.test(namespace)) refuse("namespace must be a letter followed by up to 23 letters, digits or underscores.")
  const { graphs, unsaid } = readFlowchart(source)
  const drawing = drawingOf(board, namespace)
  const reach = reachOf(drawing)
  const foreign = board.shapes.filter(shape => !shape.id.startsWith(`${namespace}:`)).map(shape => shape.id)
  const ops: Ops = { removals: [], replacements: [], nodes: [], arrows: [] }
  const summary: RevisionSummary = { added: 0, removed: 0, changed: 0, kept: 0 }
  const existing = [...drawing.keys()].sort((a, b) => a - b)
  const highest = existing[existing.length - 1]!
  const indices = graphs.map((_, position) =>
    position < existing.length ? existing[position]! : highest + position - existing.length + 1)
  const surviving = new Set(graphs.flatMap((graph, position) =>
    graph.nodes.map(node => `${namespace}:${indices[position]}:node:${node.id}`)))
  const occupied = occupiedBy(board.shapes.filter(shape => !shape.id.startsWith(`${namespace}:`) || surviving.has(shape.id)), board.shapes)
  let floor = reach.bottom
  for (const [position, graph] of graphs.entries()) {
    const index = indices[position]!
    const below = { x: reach.x, y: floor + BLOCK_GAP }
    const placed = diffDiagram(graph, drawing.get(index) ?? NOTHING_DRAWN, ops, summary, { namespace, index, reserve: reserverOver(foreign, refuse), below, occupied })
    floor = Math.max(floor, placed.bottom)
  }
  for (const index of existing.slice(graphs.length)) {
    const drawn = drawing.get(index)!
    for (const shape of [...drawn.arrows.values(), ...drawn.nodes.values()]) {
      ops.removals.push({ op: "remove", id: shape.id })
      summary.removed++
    }
  }
  if (board.shapes.length - summary.removed + summary.added > BOARD_MAX_SHAPES) refuse(`destination would exceed ${BOARD_MAX_SHAPES} shapes.`)
  const patchOps = [...ops.removals, ...ops.replacements, ...ops.nodes, ...ops.arrows]
  if (patchOps.length > REVISION_OPERATION_LIMIT) {
    refuse(`${patchOps.length} operations exceed the ${REVISION_OPERATION_LIMIT}-operation revision budget; make a smaller structural revision.`)
  }
  return {
    basedOnRevision: board.revision,
    patch: { ...destination, ops: patchOps },
    summary,
    unsaid,
  }
}
