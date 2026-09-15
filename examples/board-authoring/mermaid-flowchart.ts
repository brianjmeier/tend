import type { BoardOp, BoardPatchInput, BoardReadBoard } from "tend"

type Shape = Extract<BoardOp, { op: "add" }>["shape"]
type Node = { id: string; text: string; kind: "rect" | "ellipse" | "diamond" }
type Edge = { from: string; to: string; text?: string }
type Destination = { board: string } & (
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
const identifier = /^[A-Za-z][A-Za-z0-9_]{0,23}$/
const label = (raw: string): string => {
  const text = raw.startsWith('"') && raw.endsWith('"') ? raw.slice(1, -1) : raw
  if (text.trim().length === 0 || text.length > 120 || /[\[\]{}()<>|;"\\\x00-\x1f]/.test(text)) {
    return refuse("labels must contain 1–120 plain characters, without markup or syntax delimiters.")
  }
  return text
}

type Graph = { direction: "TD" | "LR"; nodes: Node[]; edges: Edge[] }

/** One source may hold several diagrams: every `flowchart` header starts a new one. */
function parse(source: string): Graph[] {
  if (source.length > 32_768) refuse("source exceeds 32,768 characters.")
  const statements = source.split(/[\r\n;]+/).map(line => line.trim()).filter(Boolean)
  const blocks: { direction: "TD" | "LR"; statements: string[] }[] = []
  for (const statement of statements) {
    const header = /^flowchart (TD|LR)$/.exec(statement)
    if (header !== null) blocks.push({ direction: header[1] as "TD" | "LR", statements: [] })
    else if (blocks.length === 0) return refuse("start with flowchart TD or flowchart LR.")
    else blocks[blocks.length - 1]!.statements.push(statement)
  }
  if (blocks.length === 0) return refuse("start with flowchart TD or flowchart LR.")
  let totalNodes = 0
  let totalEdges = 0
  return blocks.map(block => {
    const nodes = new Map<string, Node>()
    const edges: Edge[] = []
    const reference = (token: string): string => {
      const match = /^([A-Za-z][A-Za-z0-9_]{0,23})(?:\[(.*)\]|\{(.*)\}|\((.*)\))?$/.exec(token.trim())
      if (match === null) return refuse(`unsupported node syntax: ${token}`)
      const id = match[1]!
      const raw = match[2] ?? match[3] ?? match[4]
      if (raw !== undefined) {
        const node: Node = { id, text: label(raw), kind: match[2] !== undefined ? "rect" : match[3] !== undefined ? "diamond" : "ellipse" }
        const previous = nodes.get(id)
        if (previous !== undefined && (previous.text !== node.text || previous.kind !== node.kind)) {
          refuse(`conflicting declaration for ${id}.`)
        }
        if (previous === undefined && ++totalNodes > 80) refuse("at most 80 nodes are supported.")
        nodes.set(id, node)
      }
      return id
    }
    for (const statement of block.statements) {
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
          text = label(target.slice(1, end))
          target = target.slice(end + 1).trim()
        }
        const to = reference(target)
        if (edges.some(edge => edge.from === from && edge.to === to)) refuse("duplicate directed edges are unsupported.")
        edges.push({ from, to, ...(text === undefined ? {} : { text }) })
        if (++totalEdges > 120) refuse("at most 120 edges are supported.")
      } else refuse("write one directed edge per statement; chains are unsupported.")
    }
    if (nodes.size === 0) refuse("declare at least one labeled node.")
    for (const edge of edges) {
      if (!nodes.has(edge.from) || !nodes.has(edge.to)) refuse("every edge endpoint needs a labeled declaration.")
    }
    return { direction: block.direction, nodes: [...nodes.values()], edges }
  })
}

/** Ranks and lanes for one diagram, from one origin, plus the box extent it occupies. */
function layout(graph: Graph, origin: { x: number; y: number }, prefix: string, reserve: (id: string) => string): {
  shapes: Shape[]; extent: { x: number; y: number; w: number; h: number }
} {
  const nodeId = (id: string) => `${prefix}:node:${id}`
  // Breadth-first ranks terminate on cycles. Disconnected components start after
  // the preceding component; siblings share a rank and occupy separate lanes.
  const rank = new Map<string, number>()
  const incoming = new Set(graph.edges.map(edge => edge.to))
  const seeds = [...graph.nodes.filter(node => !incoming.has(node.id)), ...graph.nodes]
  let nextRank = 0
  for (const seed of seeds) {
    if (rank.has(seed.id)) continue
    rank.set(seed.id, nextRank)
    const queue = [seed.id]
    for (let index = 0; index < queue.length; index++) {
      const from = queue[index]!
      const level = rank.get(from)!
      nextRank = Math.max(nextRank, level + 1)
      for (const edge of graph.edges) {
        if (edge.from !== from || rank.has(edge.to)) continue
        rank.set(edge.to, level + 1)
        queue.push(edge.to)
      }
    }
  }
  const width = Math.max(160, ...graph.nodes.map(node => node.text.length * 9 + 40))
  const height = 90
  const gap = 70
  const lanes = new Map<number, number>()
  let right = origin.x + width
  let bottom = origin.y + height
  const shapes: Shape[] = graph.nodes.map(node => {
    const level = rank.get(node.id)!
    const lane = lanes.get(level) ?? 0
    lanes.set(level, lane + 1)
    const x = origin.x + (graph.direction === "TD" ? lane : level) * (width + gap)
    const y = origin.y + (graph.direction === "TD" ? level : lane) * (height + gap)
    if (![x, y, x + width, y + height].every(Number.isFinite)) refuse("layout coordinates overflow.")
    right = Math.max(right, x + width)
    bottom = Math.max(bottom, y + height)
    return { id: reserve(nodeId(node.id)), kind: node.kind, text: node.text, x, y, w: width, h: height }
  })
  for (const [index, edge] of graph.edges.entries()) {
    const node = shapes.find(shape => shape.id === nodeId(edge.from))!
    const loop = edge.from === edge.to && "w" in node ? [
      { x: node.x + node.w + gap, y: node.y + node.h / 2 },
      { x: node.x + node.w + gap, y: node.y - gap / 2 },
      { x: node.x + node.w / 2, y: node.y - gap / 2 },
    ] : undefined
    if (loop?.some(point => !Number.isFinite(point.x) || !Number.isFinite(point.y))) refuse("layout coordinates overflow.")
    shapes.push({ id: reserve(`${prefix}:edge:${index}`), kind: "arrow",
      from: nodeId(edge.from), to: nodeId(edge.to), route: loop === undefined ? "auto" : "hand",
      ...(loop === undefined ? {} : { points: loop }),
      ...(edge.text === undefined ? {} : { text: edge.text }),
    })
  }
  return { shapes, extent: { x: origin.x, y: origin.y, w: right - origin.x, h: bottom - origin.y } }
}

/** Blocks after the first follow the one before them: below a TD diagram, right of an LR one. */
const BLOCK_GAP = 120

/** Convert the README's strict subset completely before returning any add operations. */
export function mermaidFlowchart(source: string, input: FlowchartInput): {
  basedOnRevision: number; patch: BoardPatchInput; extent: { x: number; y: number; w: number; h: number }
} {
  if (!("shapes" in input.board)) return refuse("a full board read is required.")
  if (!Number.isSafeInteger(input.board.revision) || input.board.revision < 0) refuse("invalid board revision.")
  const { destination, namespace, origin } = input
  const owner = "context" in destination ? destination.context : destination.session
  if ((destination.context !== undefined) === (destination.session !== undefined) ||
    typeof owner !== "string" || owner.length === 0 ||
    typeof destination.board !== "string" || destination.board.length === 0 || destination.board.length > 64) {
    refuse("select exactly one context or session and a board ID of 1–64 characters.")
  }
  if (!identifier.test(namespace)) refuse("namespace must be a letter followed by up to 23 letters, digits or underscores.")
  if (![origin.x, origin.y].every(Number.isFinite)) refuse("origin must be finite.")
  const graphs = parse(source)
  const total = graphs.reduce((sum, graph) => sum + graph.nodes.length + graph.edges.length, 0)
  if (input.board.shapes.length + total > 500) refuse("destination would exceed 500 shapes.")
  const ids = new Set(input.board.shapes.map(shape => shape.id))
  const reserve = (id: string) => {
    if (ids.has(id)) refuse(`shape ID collision: ${id}. Choose another namespace.`)
    ids.add(id)
    return id
  }
  /* One diagram keeps the plain namespace; several are told apart by their index. */
  const prefix = (index: number) => graphs.length === 1 ? namespace : `${namespace}:${index}`
  const shapes: Shape[] = []
  let at = { x: origin.x, y: origin.y }
  let bounds = { x: origin.x, y: origin.y, right: origin.x, bottom: origin.y }
  for (const [index, graph] of graphs.entries()) {
    const placed = layout(graph, at, prefix(index), reserve)
    shapes.push(...placed.shapes)
    bounds = {
      x: Math.min(bounds.x, placed.extent.x), y: Math.min(bounds.y, placed.extent.y),
      right: Math.max(bounds.right, placed.extent.x + placed.extent.w),
      bottom: Math.max(bounds.bottom, placed.extent.y + placed.extent.h),
    }
    at = graph.direction === "TD"
      ? { x: at.x, y: placed.extent.y + placed.extent.h + BLOCK_GAP }
      : { x: placed.extent.x + placed.extent.w + BLOCK_GAP, y: at.y }
    if (![at.x, at.y].every(Number.isFinite)) refuse("layout coordinates overflow.")
  }
  return {
    basedOnRevision: input.board.revision,
    patch: { ...destination, ops: shapes.map(shape => ({ op: "add", shape })) },
    extent: { x: bounds.x, y: bounds.y, w: bounds.right - bounds.x, h: bounds.bottom - bounds.y },
  }
}
