import dagre, { type EdgeLabel, type Graph as Laying, type GraphLabel, type NodeLabel } from "@dagrejs/dagre"

export type Direction = "across" | "down"

export type Point = { readonly x: number; readonly y: number }

export type Size = { readonly width: number; readonly height: number }

export type Box = Point & Size

export type ToLay = {
  readonly direction: Direction
  readonly nodes: readonly (Size & { readonly id: string; readonly lane: string | null })[]
  readonly edges: readonly { readonly from: string; readonly to: string; readonly label: Size }[]
  readonly lanes: readonly (Size & { readonly name: string })[]
}

export type Band = Box & { readonly name: string; readonly label: Point }

export type Laid = Size & {
  readonly nodes: readonly (Box & { readonly id: string })[]
  readonly edges: readonly { readonly points: readonly Point[]; readonly label: Point | null }[]
  readonly bands: readonly Band[]
}

const SPACE = { nodes: 28, ranks: 56, edges: 16, band: 8, gutter: 12 } as const

const laneKey = (name: string): string => `lane ${name}`

const edgeKey = (index: number): string => `edge ${index}`

const placed = (given: ToLay): Laying<GraphLabel, NodeLabel, EdgeLabel> => {
  const graph = new dagre.graphlib.Graph<GraphLabel, NodeLabel, EdgeLabel>({ compound: given.lanes.length > 0, multigraph: true })
  graph.setGraph({ rankdir: given.direction === "across" ? "LR" : "TB", nodesep: SPACE.nodes, ranksep: SPACE.ranks, edgesep: SPACE.edges, marginx: SPACE.band, marginy: SPACE.band })
  given.lanes.forEach((lane) => graph.setNode(laneKey(lane.name), { width: 0, height: 0 }))
  given.nodes.forEach((node) => {
    graph.setNode(node.id, { width: node.width, height: node.height })
    if (node.lane !== null) graph.setParent(node.id, laneKey(node.lane))
  })
  given.edges.forEach((edge, index) => graph.setEdge(edge.from, edge.to, { width: edge.label.width, height: edge.label.height, labelpos: "c" }, edgeKey(index)))
  dagre.layout(graph)
  return graph
}

const headRoom = (given: ToLay): Point => {
  if (given.lanes.length === 0) return { x: 0, y: 0 }
  const widest = Math.max(...given.lanes.map((lane) => lane.width))
  const tallest = Math.max(...given.lanes.map((lane) => lane.height))
  return given.direction === "across" ? { x: SPACE.band + widest + SPACE.gutter, y: 0 } : { x: 0, y: SPACE.band + tallest + SPACE.gutter }
}

const centred = (label: { readonly x?: number; readonly y?: number; readonly width: number; readonly height: number }, by: Point): Box => ({ x: (label.x ?? 0) - label.width / 2 + by.x, y: (label.y ?? 0) - label.height / 2 + by.y, width: label.width, height: label.height })

type Axes = { readonly along: (point: Point) => number; readonly across: (point: Point) => number; readonly half: (box: Box) => number; readonly at: (along: number, across: number) => Point }

const AXES: Record<Direction, Axes> = {
  across: { along: (point) => point.x, across: (point) => point.y, half: (box) => box.width / 2, at: (x, y) => ({ x, y }) },
  down: { along: (point) => point.y, across: (point) => point.x, half: (box) => box.height / 2, at: (y, x) => ({ x, y }) },
}

const centreOf = (box: Box): Point => ({ x: box.x + box.width / 2, y: box.y + box.height / 2 })

const routed = (axes: Axes, boxes: readonly Box[], from: Box, to: Box, inner: readonly Point[]): readonly Point[] => {
  const rank = (along: number): number => Math.max(0, ...boxes.filter((box) => Math.abs(axes.along(centreOf(box)) - along) < 0.5).map(axes.half))
  const start = centreOf(from)
  const end = centreOf(to)
  const chain = [start, ...inner, end]
  const sign = (from: number, to: number): number => Math.sign(to - from)
  const out = sign(axes.along(start), axes.along(chain[1]!))
  const into = sign(axes.along(chain.at(-2)!), axes.along(end))
  const crossing = inner.flatMap((point, index) => {
    const way = sign(axes.along(chain[index]!), axes.along(chain[index + 2]!))
    const half = rank(axes.along(point))
    return half === 0 || way === 0 ? [point] : [axes.at(axes.along(point) - way * half, axes.across(point)), axes.at(axes.along(point) + way * half, axes.across(point))]
  })
  return [
    axes.at(axes.along(start) + out * axes.half(from), axes.across(start)),
    axes.at(axes.along(start) + out * rank(axes.along(start)), axes.across(start)),
    ...crossing,
    axes.at(axes.along(end) - into * rank(axes.along(end)), axes.across(end)),
    axes.at(axes.along(end) - into * axes.half(to), axes.across(end)),
  ]
}

export const laidOut = (given: ToLay): Laid => {
  const graph = placed(given)
  const by = headRoom(given)
  const whole = graph.graph()
  const width = (whole.width ?? 0) + by.x
  const height = (whole.height ?? 0) + by.y
  const nodes = given.nodes.map((node) => ({ id: node.id, ...centred(graph.node(node.id), by) }))
  const edges = given.edges.map((edge, index) => {
    const label = graph.edge({ v: edge.from, w: edge.to, name: edgeKey(index) })
    const inner = (label.points ?? []).slice(1, -1).map((point) => ({ x: point.x + by.x, y: point.y + by.y }))
    const points = routed(AXES[given.direction], nodes, nodes.find((node) => node.id === edge.from)!, nodes.find((node) => node.id === edge.to)!, inner)
    return { points, label: edge.label.width === 0 ? null : { x: (label.x ?? 0) + by.x, y: (label.y ?? 0) + by.y } }
  })
  const bands = given.lanes.map((lane) => {
    const cluster = centred(graph.node(laneKey(lane.name)), by)
    return given.direction === "across"
      ? { name: lane.name, x: 0, y: cluster.y, width, height: cluster.height, label: { x: SPACE.band, y: cluster.y + SPACE.band } }
      : { name: lane.name, x: cluster.x, y: 0, width: cluster.width, height, label: { x: cluster.x + SPACE.band, y: SPACE.band } }
  })
  return { width, height, nodes, edges, bands }
}
