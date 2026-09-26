import type { BoardOp, BoardPatchInput, BoardReadBoard } from "../../../tend/src/handle"
import { BOARD_MAX_ID_CHARS, BOARD_MAX_OPS_PER_PATCH, BOARD_MAX_SHAPES } from "../../../boards/src/board-geometry"
import { boardShapeBounds } from "../../../boards/src/board-layout"
import {
  BOARD_BOX_TEXT_INSET_PX, BOARD_LABEL_CHAR_PX, boardTextColumns, fitBoxToText,
} from "../../../boards/src/board-text"
import { blocking, occupiedBy, type Obstacle } from "./occupied-space"
import { readFlowchart, type Direction, type Graph } from "./mermaid-reader"
import { layeredLayout, rankNodes } from "./layered-layout"

export type Shape = Extract<BoardOp, { op: "add" }>["shape"]
type Arrow = Extract<Shape, { kind: "arrow" }>
type Line = Extract<Shape, { kind: "line" }>
type FlowShape = Box | Arrow | Line
export type Box = Extract<Shape, { kind: "rect" | "ellipse" | "diamond" }>
export type { Direction, Edge, Graph, Node } from "./mermaid-reader"
export type Point = { x: number; y: number }
export type Extent = { x: number; y: number; w: number; h: number }
export type Destination = { board: string } & (
  | { context: string; session?: never }
  | { session: string; context?: never }
)

export type FlowchartInput = {
  destination: Destination
  /** Full current destination read; use revision 0 and [] only for a new board. */
  board: BoardReadBoard
  /** Caller-owned insertion identity. Collisions refuse, never overwrite. */
  namespace: string
  origin: { x: number; y: number }
}

const refuse = (detail: string): never => { throw new Error(`Flowchart: ${detail}`) }
const isFinitePlace = (...values: number[]): boolean => values.every(Number.isFinite)
/** A namespace: a letter, then up to 23 letters, digits or underscores. */
export const identifier = /^[A-Za-z][A-Za-z0-9_]{0,23}$/

/** The smallest box a node is drawn in (BD-25). */
const BOX_MIN = { w: 96, h: 44 } as const
/** A rectangular flowchart label wraps before one long sentence widens the
 *  whole rank. Curved and diamond outlines keep their extra horizontal room. */
const BOX_MAX_WIDTH = 200
/** Space between ranks, and between neighbours in a rank (BD-25). */
export const RANK_GAP = 56
export const NODE_GAP = 48
/** Space between disconnected parts of one diagram: twice a neighbour's, so
 *  each reads as its own block. */
export const COMPONENT_GAP = 2 * NODE_GAP
/** How far new geometry steps past an obstacle it would land on. */
export const BOX_GAP = 70
/** How far a self-cycle reaches out of its box: half the tighter gap, so
 *  it never reaches a neighbour's. */
const LOOP_REACH = Math.min(RANK_GAP, NODE_GAP) / 2
/** The width a label's one line needs, over its text's: a diamond's and an
 *  ellipse's middle row is narrower than the box around it. */
const ROOM: Record<Box["kind"], number> = { rect: 1, ellipse: 1.2, diamond: 1.5 }

/** Whether ranks run down the page (TD, BT) rather than across it (LR, RL). */
export const isVertical = (direction: Direction): boolean => direction === "TD" || direction === "BT"

/** Move only new geometry forward until it clears everything on the board:
 *  boxes, notes, file cards, ink and arrow routes (BD-31), and the blocks
 *  already placed. */
export function vacantExtent<T extends Extent>(desired: T, occupied: readonly Obstacle[], direction: Direction): T {
  const placed = { ...desired }
  for (let attempt = 0; attempt <= occupied.length; attempt++) {
    if (!isFinitePlace(placed.x, placed.y, placed.x + placed.w, placed.y + placed.h)) refuse("layout coordinates overflow.")
    const collisions = blocking(placed, occupied)
    if (collisions.length === 0) return placed
    // Each step passes at least one obstacle; later steps cannot hit it again.
    // It stops on a whole unit, so ink's half stroke leaves no fractions.
    if (isVertical(direction)) placed.y = Math.ceil(Math.max(...collisions.map(other => other.y + other.h + BOX_GAP)))
    else placed.x = Math.ceil(Math.max(...collisions.map(other => other.x + other.w + BOX_GAP)))
  }
  return refuse("no finite collision-free placement.")
}


/** A node's own box (BD-25): as wide as its label on one line up to the
 *  flowchart cap, with the room its outline needs; at least the minimum.
 *  `fitBoxToText` then wraps and grows it, including for one unbreakable word,
 *  so the daemon's re-fit leaves it as drawn. */
function sizeOf(node: Graph["nodes"][number]): { w: number; h: number } {
  const line = Math.max(...node.text.split("\n").map(part => boardTextColumns(part))) * BOARD_LABEL_CHAR_PX
  const label = Math.min(line, BOX_MAX_WIDTH - 2 * BOARD_BOX_TEXT_INSET_PX)
  const w = Math.max(BOX_MIN.w, Math.ceil(label * ROOM[node.kind]) + 2 * BOARD_BOX_TEXT_INSET_PX)
  const fitted = fitBoxToText({ id: node.id, kind: node.kind, x: 0, y: 0, w, h: BOX_MIN.h, text: node.text })
  return { w: fitted.w, h: fitted.h }
}

/** The layered layout (BD-26, `layered-layout.ts`) of boxes each sized to
 *  their own label (BD-25): ranks run down a TD diagram, up a BT one, across
 *  an LR one and backwards across an RL one; the boxes of a rank share one
 *  height; each parent sits centred over its children. */
export function layoutBoxes(graph: Graph, origin: Point, nodeId: (id: string) => string, reserve: (id: string) => string): Map<string, Box> {
  const ids = graph.nodes.map(node => node.id)
  const sizes = new Map(graph.nodes.map(node => [node.id, sizeOf(node)]))
  const { rank } = rankNodes(ids, graph.edges)
  const height = new Map<number, number>()
  for (const [id, size] of sizes) height.set(rank.get(id)!, Math.max(height.get(rank.get(id)!) ?? 0, size.h))
  for (const [id, size] of sizes) size.h = height.get(rank.get(id)!)!
  const { at } = layeredLayout({
    ids, edges: graph.edges, size: id => sizes.get(id)!,
    vertical: isVertical(graph.direction), reversed: graph.direction === "BT" || graph.direction === "RL",
    gaps: { rank: RANK_GAP, node: NODE_GAP, component: COMPONENT_GAP },
  })
  return new Map(graph.nodes.map(node => {
    const { w, h } = sizes.get(node.id)!
    const x = origin.x + at.get(node.id)!.x
    const y = origin.y + at.get(node.id)!.y
    if (!isFinitePlace(x, y, x + w, y + h)) refuse("layout coordinates overflow.")
    return [node.id, { id: reserve(nodeId(node.id)), kind: node.kind, text: node.text, x, y, w, h }]
  }))
}

export const selfLoopPoints = (box: Box): Point[] => [
  { x: box.x + box.w + LOOP_REACH, y: box.y + box.h / 2 },
  { x: box.x + box.w + LOOP_REACH, y: box.y - LOOP_REACH },
  { x: box.x + box.w / 2, y: box.y - LOOP_REACH },
]

/** Arrows and lines bind to the box IDs; only a self-cycle carries
 *  hand-placed points, to stay visible. */
function layoutArrows(
  graph: Graph, boxes: Map<string, Box>, prefix: string,
  nodeId: (id: string) => string, reserve: (id: string) => string,
): { shapes: (Arrow | Line)[]; bends: Point[] } {
  const bends: Point[] = []
  const shapes = graph.edges.map((edge, index): Arrow | Line => {
    if (edge.line) {
      return {
        id: reserve(`${prefix}:edge:${index}`), kind: "line", from: nodeId(edge.from), to: nodeId(edge.to),
        ...(edge.text === undefined ? {} : { text: edge.text }),
      }
    }
    const isSelfLoop = edge.from === edge.to
    const points = isSelfLoop ? selfLoopPoints(boxes.get(edge.from)!) : []
    if (!isFinitePlace(...points.flatMap(point => [point.x, point.y]))) refuse("layout coordinates overflow.")
    bends.push(...points)
    return {
      id: reserve(`${prefix}:edge:${index}`), kind: "arrow",
      from: nodeId(edge.from), to: nodeId(edge.to), route: isSelfLoop ? "hand" : "auto",
      ...(isSelfLoop ? { points } : {}),
      ...(edge.text === undefined ? {} : { text: edge.text }),
    }
  })
  return { shapes, bends }
}

/** Everything drawn, bends included: a self-cycle reaches above and right of
 *  its box. A box's reach is the boards package's own bounds. */
const extentOf = (boxes: Box[], bends: Point[]): Extent => {
  const bounds = boxes.flatMap(box => boardShapeBounds(box) ?? [])
  const xs = [...bounds.flatMap(box => [box.x0, box.x1]), ...bends.map(bend => bend.x)]
  const ys = [...bounds.flatMap(box => [box.y0, box.y1]), ...bends.map(bend => bend.y)]
  const x = Math.min(...xs)
  const y = Math.min(...ys)
  return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y }
}

/** One diagram, from one origin, plus the box extent it occupies. */
function layoutDiagram(graph: Graph, origin: Point, prefix: string, reserve: (id: string) => string): {
  shapes: FlowShape[]; extent: Extent
} {
  const nodeId = (id: string) => `${prefix}:node:${id}`
  const boxes = layoutBoxes(graph, origin, nodeId, reserve)
  const arrows = layoutArrows(graph, boxes, prefix, nodeId, reserve)
  return { shapes: [...boxes.values(), ...arrows.shapes], extent: extentOf([...boxes.values()], arrows.bends) }
}

export const BLOCK_GAP = 120

/** Blocks after the first follow the one before them: below a TD or BT
 *  diagram, right of an LR or RL one.
 *  Stacked by the block's extent, not through `relativePlacement`: that
 *  anchors on one shape's id, and a block is no shape — reuse would need a
 *  synthetic anchor, more code rather than less (WB-07's fourth item, kept). */
function nextBlockOrigin(at: Point, direction: Direction, extent: Extent): Point {
  const next = isVertical(direction)
    ? { x: at.x, y: extent.y + extent.h + BLOCK_GAP }
    : { x: extent.x + extent.w + BLOCK_GAP, y: at.y }
  if (!isFinitePlace(next.x, next.y)) refuse("layout coordinates overflow.")
  return next
}

const cover = (bounds: Extent, extent: Extent): Extent => {
  const x = Math.min(bounds.x, extent.x)
  const y = Math.min(bounds.y, extent.y)
  return {
    x, y,
    w: Math.max(bounds.x + bounds.w, extent.x + extent.w) - x,
    h: Math.max(bounds.y + bounds.h, extent.y + extent.h) - y,
  }
}

export const reserverOver = (taken: readonly string[]): ((id: string) => string) => {
  const ids = new Set(taken)
  return (id: string) => {
    if (id.length > BOARD_MAX_ID_CHARS) refuse(`the shape ID ${id} runs past ${BOARD_MAX_ID_CHARS} characters; use a shorter namespace or node ID.`)
    if (ids.has(id)) refuse(`shape ID collision: ${id}. Choose another namespace.`)
    ids.add(id)
    return id
  }
}

/** Every diagram laid out from one origin, each block following the one before it. */
function stackDiagrams(graphs: Graph[], namespace: string, origin: Point, reserve: (id: string) => string, occupied: Obstacle[]): {
  shapes: Shape[]; extent: Extent; origin: Point
} {
  let firstOrigin = origin
  const shapes: Shape[] = []
  let at: Point = { x: origin.x, y: origin.y }
  let bounds: Extent = { x: origin.x, y: origin.y, w: 0, h: 0 }
  for (const [index, graph] of graphs.entries()) {
    const placed = layoutDiagram(graph, at, `${namespace}:${index}`, reserve)
    const clear = vacantExtent(placed.extent, occupied, graph.direction)
    const dx = clear.x - placed.extent.x
    const dy = clear.y - placed.extent.y
    for (const shape of placed.shapes) {
      if (shape.kind === "arrow") {
        shapes.push({ ...shape, ...(shape.points === undefined ? {} : {
          points: shape.points.map(point => ({ x: point.x + dx, y: point.y + dy })),
        }) })
      } else if (shape.kind === "line") shapes.push(shape)
      else shapes.push({ ...shape, x: shape.x + dx, y: shape.y + dy })
    }
    placed.extent = clear
    occupied.push(clear)
    at = { x: at.x + dx, y: at.y + dy }
    if (index === 0) firstOrigin = at
    bounds = index === 0 ? placed.extent : cover(bounds, placed.extent)
    at = nextBlockOrigin(at, graph.direction, placed.extent)
  }
  return { shapes, extent: bounds, origin: firstOrigin }
}

export function checkDestination(destination: Destination): void {
  const owner = "context" in destination ? destination.context : destination.session
  if ((destination.context !== undefined) === (destination.session !== undefined) ||
    typeof owner !== "string" || owner.length === 0 ||
    typeof destination.board !== "string" || destination.board.length === 0 || destination.board.length > BOARD_MAX_ID_CHARS) {
    refuse(`select exactly one context or session and a board ID of 1–${BOARD_MAX_ID_CHARS} characters.`)
  }
}

/** Convert the whole source before returning any add operations, with what
 *  the source said that the drawing does not show. */
export function mermaidFlowchart(source: string, input: FlowchartInput): {
  basedOnRevision: number; patch: BoardPatchInput; extent: Extent; origin: Point; unsaid: string[]
} {
  if (!("shapes" in input.board)) return refuse("a full board read is required.")
  if (!Number.isSafeInteger(input.board.revision) || input.board.revision < 0) refuse("invalid board revision.")
  const { destination, namespace, origin } = input
  checkDestination(destination)
  if (!identifier.test(namespace)) refuse("namespace must be a letter followed by up to 23 letters, digits or underscores.")
  if (!isFinitePlace(origin.x, origin.y)) refuse("origin must be finite.")

  const { graphs, unsaid } = readFlowchart(source)
  const drawn = graphs.reduce((sum, graph) => sum + graph.nodes.length + graph.edges.length, 0)
  if (drawn > BOARD_MAX_OPS_PER_PATCH) refuse(`insertion would exceed ${BOARD_MAX_OPS_PER_PATCH} operations in one patch.`)
  if (input.board.shapes.length + drawn > BOARD_MAX_SHAPES) refuse(`destination would exceed ${BOARD_MAX_SHAPES} shapes.`)
  const reserve = reserverOver(input.board.shapes.map(shape => shape.id))
  const stacked = stackDiagrams(graphs, namespace, origin, reserve, occupiedBy(input.board.shapes))
  return {
    basedOnRevision: input.board.revision,
    patch: { ...destination, ops: stacked.shapes.map(shape => ({ op: "add", shape })) },
    extent: stacked.extent,
    origin: stacked.origin,
    unsaid,
  }
}
