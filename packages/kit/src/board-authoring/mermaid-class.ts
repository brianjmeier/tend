import type { BoardOp, BoardPatchInput } from "../../../tend/src/handle"
import { BOARD_MAX_ID_CHARS, BOARD_MAX_OPS_PER_PATCH, BOARD_MAX_SHAPES } from "../../../boards/src/board-geometry"
import { boardShapeBounds } from "../../../boards/src/board-layout"
import { BOARD_BOX_TEXT_INSET_PX, BOARD_LABEL_CHAR_PX, boardTextColumns, fitBoxToText } from "../../../boards/src/board-text"
import { occupiedBy } from "./occupied-space"
import { layeredLayout, rankNodes } from "./layered-layout"
import {
  BLOCK_GAP, identifier, isVertical, selfLoopPoints, vacantExtent,
  type Extent, type FlowchartInput, type Point,
} from "./mermaid-flowchart"
import { readClassDiagram, type ClassGraph } from "./mermaid-class-reader"

type Shape = Extract<BoardOp, { op: "add" }>["shape"]
type Box = Extract<Shape, { kind: "rect" | "ellipse" | "diamond" }> & { kind: "rect" }
type Arrow = Extract<Shape, { kind: "arrow" }>

const refuse = (detail: string): never => { throw new Error(`Class diagram: ${detail}`) }
const finite = (...values: number[]): boolean => values.every(Number.isFinite)
const RANK_GAP = 56
const NODE_GAP = 48
const COMPONENT_GAP = NODE_GAP * 2
const MIN_W = 96
const MIN_H = 44

/** Two independent FNV-1a lanes keep pair keys compact enough for Board IDs.
 * The ordered pair and its occurrence, rather than source offset, identifies a
 * relation through unrelated insertions. */
export function classRelationKey(from: string, to: string, occurrence: number): string {
  const pair = `${from.length}:${from}${to.length}:${to}`
  let a = 0x811c9dc5, b = 0x9e3779b9
  for (let at = 0; at < pair.length; at++) {
    const code = pair.charCodeAt(at)
    a = Math.imul(a ^ code, 0x01000193)
    b = Math.imul(b ^ code, 0x85ebca6b)
  }
  return `${(a >>> 0).toString(16).padStart(8, "0")}${(b >>> 0).toString(16).padStart(8, "0")}:${occurrence}`
}

const reserveOver = (taken: readonly string[]): ((id: string) => string) => {
  const ids = new Set(taken)
  return id => {
    if (id.length > BOARD_MAX_ID_CHARS) refuse(`shape ID ${id} runs past ${BOARD_MAX_ID_CHARS} characters; use a shorter namespace or class name.`)
    if (ids.has(id)) refuse(`shape ID collision: ${id}. Choose another namespace.`)
    ids.add(id)
    return id
  }
}

/** Members are records rather than prose: size each class for its longest
 * authored line, then let the board's own fit helper determine its height. */
const sizeOf = (node: ClassGraph["nodes"][number]): { w: number; h: number } => {
  const longest = Math.max(...node.text.split("\n").map(boardTextColumns))
  const w = Math.max(MIN_W, Math.ceil(longest * BOARD_LABEL_CHAR_PX + BOARD_BOX_TEXT_INSET_PX * 2))
  const fitted = fitBoxToText({ id: node.id, kind: "rect", x: 0, y: 0, w, h: MIN_H, text: node.text })
  return { w: fitted.w, h: fitted.h }
}

const extentOf = (boxes: readonly Box[], bends: readonly Point[]): Extent => {
  const bounds = boxes.flatMap(box => boardShapeBounds(box) ?? [])
  const xs = [...bounds.flatMap(box => [box.x0, box.x1]), ...bends.map(point => point.x)]
  const ys = [...bounds.flatMap(box => [box.y0, box.y1]), ...bends.map(point => point.y)]
  const x = Math.min(...xs), y = Math.min(...ys)
  return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y }
}

function diagram(graph: ClassGraph, prefix: string, origin: Point, reserve: (id: string) => string): { shapes: (Box | Arrow)[]; extent: Extent } {
  const ids = graph.nodes.map(node => node.id)
  const sizes = new Map(graph.nodes.map(node => [node.id, sizeOf(node)]))
  const { rank } = rankNodes(ids, graph.edges)
  const rankHeight = new Map<number, number>()
  for (const [id, size] of sizes) rankHeight.set(rank.get(id)!, Math.max(rankHeight.get(rank.get(id)!) ?? 0, size.h))
  for (const [id, size] of sizes) size.h = rankHeight.get(rank.get(id)!)!
  const { at } = layeredLayout({
    ids, edges: graph.edges, size: id => sizes.get(id)!,
    vertical: isVertical(graph.direction), reversed: graph.direction === "BT" || graph.direction === "RL",
    gaps: { rank: RANK_GAP, node: NODE_GAP, component: COMPONENT_GAP },
  })
  // Geometry alone cannot distinguish BT from TB (or RL from LR) when a
  // cycle's edge votes cancel or classes are disconnected. The direction is
  // native shape identity, not a sidecar source snapshot.
  const direction = graph.direction === "TD" ? "TB" : graph.direction
  const nodeId = (id: string) => `${prefix}:class:${direction}:${id}`
  const boxes = new Map(graph.nodes.map(node => {
    const size = sizes.get(node.id)!
    const position = at.get(node.id)!
    const x = origin.x + position.x, y = origin.y + position.y
    if (!finite(x, y, x + size.w, y + size.h)) refuse("layout coordinates overflow.")
    const box: Box = { id: reserve(nodeId(node.id)), kind: "rect", x, y, w: size.w, h: size.h, text: node.text }
    return [node.id, box]
  }))
  const occurrence = new Map<string, number>()
  const bends: Point[] = []
  const arrows: Arrow[] = graph.edges.map(edge => {
    const pair = `${edge.from.length}:${edge.from}${edge.to.length}:${edge.to}`
    const count = occurrence.get(pair) ?? 0
    occurrence.set(pair, count + 1)
    const self = edge.from === edge.to
    const points = self ? selfLoopPoints(boxes.get(edge.from)!) : []
    if (!finite(...points.flatMap(point => [point.x, point.y]))) refuse("layout coordinates overflow.")
    bends.push(...points)
    return {
      id: reserve(`${prefix}:relation:${classRelationKey(edge.from, edge.to, count)}`),
      kind: "arrow", from: nodeId(edge.from), to: nodeId(edge.to),
      fromHead: edge.fromHead, toHead: edge.toHead,
      ...(edge.dash ? { dash: true as const } : {}),
      route: self ? "hand" : "auto",
      ...(self ? { points } : {}),
      ...(edge.text === undefined ? {} : { text: edge.text }),
    }
  })
  return { shapes: [...boxes.values(), ...arrows], extent: extentOf([...boxes.values()], bends) }
}

/** Native class diagram insertion, with a source-wide refusal before a patch
 * can be returned. The layout shares ranks, text fitting and collision search
 * with the flowchart converter; no application action is changed here. */
export function mermaidClass(source: string, input: FlowchartInput): {
  basedOnRevision: number; patch: BoardPatchInput; extent: Extent; origin: Point; unsaid: string[]
} {
  const board = input.board
  if (!("shapes" in board)) return refuse("a full board read is required.")
  if (!Number.isSafeInteger(board.revision) || board.revision < 0) return refuse("invalid board revision.")
  const { destination, namespace, origin } = input
  const owner = "context" in destination ? destination.context : destination.session
  if ((destination.context !== undefined) === (destination.session !== undefined) || typeof owner !== "string" || owner.length === 0 ||
    typeof destination.board !== "string" || destination.board.length === 0 || destination.board.length > BOARD_MAX_ID_CHARS) {
    refuse(`select exactly one context or session and a board ID of 1–${BOARD_MAX_ID_CHARS} characters.`)
  }
  if (!identifier.test(namespace)) refuse("namespace must be a letter followed by up to 23 letters, digits or underscores.")
  if (!finite(origin.x, origin.y)) refuse("origin must be finite.")
  const { graphs, unsaid } = readClassDiagram(source)
  const drawn = graphs.reduce((sum, graph) => sum + graph.nodes.length + graph.edges.length, 0)
  if (drawn > BOARD_MAX_OPS_PER_PATCH) refuse(`insertion would exceed ${BOARD_MAX_OPS_PER_PATCH} operations in one patch.`)
  if (board.shapes.length + drawn > BOARD_MAX_SHAPES) refuse(`destination would exceed ${BOARD_MAX_SHAPES} shapes.`)
  const reserve = reserveOver(board.shapes.map(shape => shape.id))
  const occupied = occupiedBy(board.shapes)
  const shapes: Shape[] = []
  let at = { ...origin }
  let firstOrigin = { ...origin }
  let extent: Extent | undefined
  for (const [index, graph] of graphs.entries()) {
    const laid = diagram(graph, `${namespace}:${index}`, at, reserve)
    const clear = vacantExtent(laid.extent, occupied, graph.direction)
    const dx = clear.x - laid.extent.x, dy = clear.y - laid.extent.y
    for (const shape of laid.shapes) {
      if (shape.kind === "rect") shapes.push({ ...shape, x: shape.x + dx, y: shape.y + dy })
      else shapes.push({ ...shape, ...(shape.points === undefined ? {} : { points: shape.points.map(point => ({ x: point.x + dx, y: point.y + dy })) }) })
    }
    occupied.push(clear)
    at = { x: at.x + dx, y: at.y + dy }
    if (index === 0) firstOrigin = at
    if (extent === undefined) extent = clear
    else {
      const x = Math.min(extent.x, clear.x), y = Math.min(extent.y, clear.y)
      extent = { x, y, w: Math.max(extent.x + extent.w, clear.x + clear.w) - x, h: Math.max(extent.y + extent.h, clear.y + clear.h) - y }
    }
    at = isVertical(graph.direction)
      ? { x: at.x, y: clear.y + clear.h + BLOCK_GAP }
      : { x: clear.x + clear.w + BLOCK_GAP, y: at.y }
    if (!finite(at.x, at.y)) refuse("layout coordinates overflow.")
  }
  return {
    basedOnRevision: board.revision,
    patch: { ...destination, ops: shapes.map(shape => ({ op: "add", shape })) },
    extent: extent!, origin: firstOrigin, unsaid,
  }
}
