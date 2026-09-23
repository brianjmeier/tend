import type { BoardOp, BoardPatchInput, BoardReadBoard } from "../../../tend/src/handle"
import { BOARD_MAX_ID_CHARS, BOARD_MAX_SHAPES, isBoxKind } from "../../../boards/src/board-geometry"
import { boardShapeBounds } from "../../../boards/src/board-layout"
import { fitBoxToText } from "../../../boards/src/board-text"

export type Shape = Extract<BoardOp, { op: "add" }>["shape"]
type Arrow = Extract<Shape, { kind: "arrow" }>
type FlowShape = Box | Arrow
export type Box = Extract<Shape, { kind: "rect" | "ellipse" | "diamond" }>
export type Direction = "TD" | "LR"
export type Point = { x: number; y: number }
export type Extent = { x: number; y: number; w: number; h: number }
export type Node = { id: string; text: string; kind: "rect" | "ellipse" | "diamond" }
export type Edge = { from: string; to: string; text?: string }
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
export const identifier = /^[A-Za-z][A-Za-z0-9_]{0,23}$/
/** What a label may say: 1–120 plain characters, no markup and no syntax delimiter. */
export const isPlainLabel = (text: string): boolean =>
  text.trim().length > 0 && text.length <= 120 && !/[\[\]{}()<>|;"\\\x00-\x1f]/.test(text)
const label = (raw: string, within: string): string => {
  const text = raw.startsWith('"') && raw.endsWith('"') ? raw.slice(1, -1) : raw
  if (!isPlainLabel(text)) {
    return refuse(`labels must contain 1–120 plain characters, without markup or syntax delimiters, in "${within}".`)
  }
  return text
}

export type Graph = { direction: Direction; nodes: Node[]; edges: Edge[] }
type Section = { direction: Direction; statements: string[] }
type Budget = { nodes: number; edges: number }

/** One source may hold several diagrams: every `flowchart` header starts a new one. */
function sections(source: string): Section[] {
  if (source.length > 32_768) refuse("source exceeds 32,768 characters.")
  const found: Section[] = []
  for (const statement of source.split(/[\r\n;]+/).map(line => line.trim()).filter(Boolean)) {
    const header = /^flowchart (TD|LR)$/.exec(statement)
    const isBadHeader = header === null && /^flowchart(\s+\S+)?$/.test(statement)
    if (header !== null) found.push({ direction: header[1] as Direction, statements: [] })
    else if (isBadHeader || found.length === 0) return refuse("start with flowchart TD or flowchart LR.")
    else found[found.length - 1]!.statements.push(statement)
  }
  if (found.length === 0) return refuse("start with flowchart TD or flowchart LR.")
  return found
}

const brackets = [
  { group: 2, kind: "rect" },
  { group: 3, kind: "diamond" },
  { group: 4, kind: "ellipse" },
] as const

/** One diagram's statements; the budget spans the whole source, so the totals are its totals. */
function parseSection(section: Section, budget: Budget): Graph {
  const nodes = new Map<string, Node>()
  const edges: Edge[] = []
  const directed = new Set<string>()
  const reference = (token: string): string => {
    const match = /^([A-Za-z][A-Za-z0-9_]{0,23})(?:\[(.*)\]|\{(.*)\}|\((.*)\))?$/.exec(token.trim())
    if (match === null) return refuse(`unsupported node syntax: ${token}`)
    const id = match[1]!
    const bracket = brackets.find(candidate => match[candidate.group] !== undefined) ?? null
    if (bracket === null) return id
    const node: Node = { id, text: label(match[bracket.group]!, token.trim()), kind: bracket.kind }
    const previous = nodes.get(id) ?? null
    if (previous !== null && (previous.text !== node.text || previous.kind !== node.kind)) {
      refuse(`conflicting declaration for ${id}.`)
    }
    if (previous === null && ++budget.nodes > 80) refuse("at most 80 nodes are supported.")
    nodes.set(id, node)
    return id
  }
  for (const statement of section.statements) {
    const parts = statement.split("-->")
    if (parts.length === 1) {
      const id = reference(statement)
      if (!nodes.has(id)) refuse(`declare a label for ${id}.`)
    } else if (parts.length === 2) {
      const from = reference(parts[0]!)
      let target = parts[1]!.trim()
      let text: string | undefined
      if (target.startsWith("|")) {
        const end = target.indexOf("|", 1)
        if (end < 0) refuse("unclosed edge label.")
        text = label(target.slice(1, end), statement)
        target = target.slice(end + 1).trim()
      }
      const to = reference(target)
      const pair = `${from}->${to}`
      if (directed.has(pair)) refuse("duplicate directed edges are unsupported.")
      directed.add(pair)
      edges.push({ from, to, ...(text === undefined ? {} : { text }) })
      if (++budget.edges > 120) refuse("at most 120 edges are supported.")
    } else refuse("write one directed edge per statement; chains are unsupported.")
  }
  if (nodes.size === 0) refuse("declare at least one labeled node.")
  for (const edge of edges) {
    if (!nodes.has(edge.from) || !nodes.has(edge.to)) refuse("every edge endpoint needs a labeled declaration.")
  }
  return { direction: section.direction, nodes: [...nodes.values()], edges }
}

/** Breadth-first ranks, which terminate on cycles; a component starts after the one before it. */
function ranksOf(graph: Graph): Map<string, number> {
  const successors = new Map<string, string[]>()
  for (const edge of graph.edges) successors.set(edge.from, [...(successors.get(edge.from) ?? []), edge.to])
  const rank = new Map<string, number>()
  let depth = 0
  const spread = (seed: string) => {
    rank.set(seed, depth)
    const queue = [seed]
    for (let index = 0; index < queue.length; index++) {
      const from = queue[index]!
      const level = rank.get(from)!
      depth = Math.max(depth, level + 1)
      for (const to of successors.get(from) ?? []) {
        const isUnranked = !rank.has(to)
        if (isUnranked) {
          rank.set(to, level + 1)
          queue.push(to)
        }
      }
    }
  }
  const incoming = new Set(graph.edges.map(edge => edge.to))
  const roots = graph.nodes.filter(node => !incoming.has(node.id))
  for (const node of [...roots, ...graph.nodes]) {
    const isRanked = rank.has(node.id)
    if (!isRanked) spread(node.id)
  }
  return rank
}

/** The smallest box a node is drawn in; a label that does not fit grows it
 *  by the board's own rule (`fitBoxToText`), never by a metric of its own. */
const BOX_MIN = { w: 160, h: 90 } as const
export const BOX_GAP = 70

/** Move only new geometry forward until it clears every box on the board.
 * Only boxes are avoided today: free text, file cards and ink are BD-31's. */
export function vacantExtent<T extends Extent>(desired: T, occupied: readonly Extent[], direction: Direction): T {
  const placed = { ...desired }
  for (let attempt = 0; attempt <= occupied.length; attempt++) {
    if (!isFinitePlace(placed.x, placed.y, placed.x + placed.w, placed.y + placed.h)) refuse("layout coordinates overflow.")
    const collisions = occupied.filter(other =>
      placed.x < other.x + other.w && other.x < placed.x + placed.w &&
      placed.y < other.y + other.h && other.y < placed.y + placed.h)
    if (collisions.length === 0) return placed
    // Each step passes at least one obstacle; later steps cannot hit it again.
    if (direction === "TD") placed.y = Math.max(...collisions.map(other => other.y + other.h + BOX_GAP))
    else placed.x = Math.max(...collisions.map(other => other.x + other.w + BOX_GAP))
  }
  return refuse("no finite collision-free placement.")
}

export const boxBounds = (shapes: readonly Shape[]): Box[] => shapes.filter((shape): shape is Box => isBoxKind(shape.kind))

/** One cell for every node of a diagram: the minimum box, grown until each
 *  label fits it as the daemon fits a box at patch time — so the daemon's
 *  re-fit leaves every box as drawn, and the grid stays even. */
function cellOf(graph: Graph): { w: number; h: number } {
  return graph.nodes.reduce<{ w: number; h: number }>((cell, node) => {
    const fitted = fitBoxToText({ id: node.id, kind: node.kind, x: 0, y: 0, ...BOX_MIN, text: node.text })
    return { w: Math.max(cell.w, fitted.w), h: Math.max(cell.h, fitted.h) }
  }, { ...BOX_MIN })
}

/** Siblings share a rank and occupy separate lanes; ranks run down a TD diagram and across an LR one. */
export function layoutBoxes(graph: Graph, origin: Point, nodeId: (id: string) => string, reserve: (id: string) => string): Map<string, Box> {
  const rank = ranksOf(graph)
  const cell = cellOf(graph)
  const isDown = graph.direction === "TD"
  const lanes = new Map<number, number>()
  const placed = new Map<string, Box>()
  for (const node of graph.nodes) {
    const level = rank.get(node.id)!
    const lane = lanes.get(level) ?? 0
    lanes.set(level, lane + 1)
    const x = origin.x + (isDown ? lane : level) * (cell.w + BOX_GAP)
    const y = origin.y + (isDown ? level : lane) * (cell.h + BOX_GAP)
    if (!isFinitePlace(x, y, x + cell.w, y + cell.h)) refuse("layout coordinates overflow.")
    placed.set(node.id, { id: reserve(nodeId(node.id)), kind: node.kind, text: node.text, x, y, w: cell.w, h: cell.h })
  }
  return placed
}

export const selfLoopPoints = (box: Box): Point[] => [
  { x: box.x + box.w + BOX_GAP, y: box.y + box.h / 2 },
  { x: box.x + box.w + BOX_GAP, y: box.y - BOX_GAP / 2 },
  { x: box.x + box.w / 2, y: box.y - BOX_GAP / 2 },
]

/** Arrows bind to the box IDs; only a self-cycle carries hand-placed points, to stay visible. */
function layoutArrows(
  graph: Graph, boxes: Map<string, Box>, prefix: string,
  nodeId: (id: string) => string, reserve: (id: string) => string,
): { shapes: Arrow[]; bends: Point[] } {
  const bends: Point[] = []
  const shapes = graph.edges.map((edge, index): Arrow => {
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

/** Blocks after the first follow the one before them: below a TD diagram, right of an LR one.
 *  Stacked by the block's extent, not through `relativePlacement`: that
 *  anchors on one shape's id, and a block is no shape — reuse would need a
 *  synthetic anchor, more code rather than less (WB-07's fourth item, kept). */
function nextBlockOrigin(at: Point, direction: Direction, extent: Extent): Point {
  const next = direction === "TD"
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
    if (ids.has(id)) refuse(`shape ID collision: ${id}. Choose another namespace.`)
    ids.add(id)
    return id
  }
}

/** Every diagram laid out from one origin, each block following the one before it. */
function stackDiagrams(graphs: Graph[], namespace: string, origin: Point, reserve: (id: string) => string, occupied: Extent[]): {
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
      } else shapes.push({ ...shape, x: shape.x + dx, y: shape.y + dy })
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

/** Every diagram in the source, or a refusal; the budget is the source's total. */
export function parseFlowchart(source: string): Graph[] {
  const budget: Budget = { nodes: 0, edges: 0 }
  return sections(source).map(section => parseSection(section, budget))
}

export function checkDestination(destination: Destination): void {
  const owner = "context" in destination ? destination.context : destination.session
  if ((destination.context !== undefined) === (destination.session !== undefined) ||
    typeof owner !== "string" || owner.length === 0 ||
    typeof destination.board !== "string" || destination.board.length === 0 || destination.board.length > BOARD_MAX_ID_CHARS) {
    refuse(`select exactly one context or session and a board ID of 1–${BOARD_MAX_ID_CHARS} characters.`)
  }
}

/** Convert the README's strict subset completely before returning any add operations. */
export function mermaidFlowchart(source: string, input: FlowchartInput): {
  basedOnRevision: number; patch: BoardPatchInput; extent: Extent; origin: Point
} {
  if (!("shapes" in input.board)) return refuse("a full board read is required.")
  if (!Number.isSafeInteger(input.board.revision) || input.board.revision < 0) refuse("invalid board revision.")
  const { destination, namespace, origin } = input
  checkDestination(destination)
  if (!identifier.test(namespace)) refuse("namespace must be a letter followed by up to 23 letters, digits or underscores.")
  if (!isFinitePlace(origin.x, origin.y)) refuse("origin must be finite.")

  const graphs = parseFlowchart(source)
  const drawn = graphs.reduce((sum, graph) => sum + graph.nodes.length + graph.edges.length, 0)
  if (input.board.shapes.length + drawn > BOARD_MAX_SHAPES) refuse(`destination would exceed ${BOARD_MAX_SHAPES} shapes.`)
  const reserve = reserverOver(input.board.shapes.map(shape => shape.id))
  const stacked = stackDiagrams(graphs, namespace, origin, reserve, boxBounds(input.board.shapes))
  return {
    basedOnRevision: input.board.revision,
    patch: { ...destination, ops: stacked.shapes.map(shape => ({ op: "add", shape })) },
    extent: stacked.extent,
    origin: stacked.origin,
  }
}
