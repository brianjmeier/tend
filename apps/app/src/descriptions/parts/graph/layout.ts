import dagre, { type EdgeLabel, type GraphLabel, type NodeLabel } from "@dagrejs/dagre"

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

const SPACE = { nodes: 28, ranks: 56, edges: 16, band: 8, gutter: 12, pad: 12, track: 8 } as const

type Axes = {
  readonly along: (point: Point) => number
  readonly across: (point: Point) => number
  readonly length: (size: Size) => number
  readonly breadth: (size: Size) => number
  readonly at: (along: number, across: number) => Point
  readonly box: (along: number, across: number, length: number, breadth: number) => Box
}

const AXES: Record<Direction, Axes> = {
  across: { along: (point) => point.x, across: (point) => point.y, length: (size) => size.width, breadth: (size) => size.height, at: (x, y) => ({ x, y }), box: (x, y, width, height) => ({ x, y, width, height }) },
  down: { along: (point) => point.y, across: (point) => point.x, length: (size) => size.height, breadth: (size) => size.width, at: (y, x) => ({ x, y }), box: (y, x, height, width) => ({ x, y, width, height }) },
}

const edgeKey = (index: number): string => `edge ${index}`

type Placed = { readonly whole: GraphLabel; readonly node: (id: string) => NodeLabel; readonly edge: (index: number) => EdgeLabel }

const nameOf = (index: number): string => `node ${index}`

const placed = (given: ToLay, ranks: number, worded: boolean): Placed => {
  const names = new Map(given.nodes.map((node, index) => [node.id, nameOf(index)]))
  const named = (id: string): string => names.get(id)!
  const graph = new dagre.graphlib.Graph<GraphLabel, NodeLabel, EdgeLabel>({ multigraph: true })
  graph.setGraph({ rankdir: given.direction === "across" ? "LR" : "TB", nodesep: SPACE.nodes, ranksep: ranks, edgesep: SPACE.edges, marginx: SPACE.band, marginy: SPACE.band })
  given.nodes.forEach((node, index) => graph.setNode(nameOf(index), { width: node.width, height: node.height }))
  given.edges.forEach((edge, index) => graph.setEdge(named(edge.from), named(edge.to), worded ? { width: edge.label.width, height: edge.label.height, labelpos: "c" } : { width: 0, height: 0 }, edgeKey(index)))
  dagre.layout(graph)
  return { whole: graph.graph(), node: (id) => graph.node(named(id)), edge: (index) => graph.edge({ v: named(given.edges[index]!.from), w: named(given.edges[index]!.to), name: edgeKey(index) }) }
}

const centreOf = (box: Box): Point => ({ x: box.x + box.width / 2, y: box.y + box.height / 2 })

const centred = (label: { readonly x?: number; readonly y?: number; readonly width: number; readonly height: number }): Box => ({ x: (label.x ?? 0) - label.width / 2, y: (label.y ?? 0) - label.height / 2, width: label.width, height: label.height })

const same = (one: number, other: number): boolean => Math.abs(one - other) < 0.01

const distinct = (given: readonly Point[]): readonly Point[] => {
  const points = given.filter((point, index) => index === 0 || !same(point.x, given[index - 1]!.x) || !same(point.y, given[index - 1]!.y))
  return points.filter((point, index) => {
    const [before, after] = [points[index - 1], points[index + 1]]
    if (before === undefined || after === undefined) return true
    return !((same(before.x, point.x) && same(point.x, after.x)) || (same(before.y, point.y) && same(point.y, after.y)))
  })
}

const routed = (axes: Axes, boxes: readonly Box[], from: Box, to: Box, inner: readonly Point[]): readonly Point[] => {
  const half = (box: Box): number => axes.length(box) / 2
  const rank = (along: number): number => Math.max(0, ...boxes.filter((box) => Math.abs(axes.along(centreOf(box)) - along) < 0.5).map(half))
  const start = centreOf(from)
  const end = centreOf(to)
  const chain = [start, ...inner, end]
  const sign = (from: number, to: number): number => Math.sign(to - from)
  const out = sign(axes.along(start), axes.along(chain[1]!))
  const into = sign(axes.along(chain.at(-2)!), axes.along(end))
  const crossing = inner.flatMap((point, index) => {
    const way = sign(axes.along(chain[index]!), axes.along(chain[index + 2]!))
    const reach = rank(axes.along(point))
    return reach === 0 || way === 0 ? [point] : [axes.at(axes.along(point) - way * reach, axes.across(point)), axes.at(axes.along(point) + way * reach, axes.across(point))]
  })
  return distinct([
    axes.at(axes.along(start) + out * half(from), axes.across(start)),
    axes.at(axes.along(start) + out * rank(axes.along(start)), axes.across(start)),
    ...crossing,
    axes.at(axes.along(end) - into * rank(axes.along(end)), axes.across(end)),
    axes.at(axes.along(end) - into * half(to), axes.across(end)),
  ])
}

const plain = (given: ToLay): Laid => {
  const graph = placed(given, SPACE.ranks, true)
  const whole = graph.whole
  const nodes = given.nodes.map((node) => ({ id: node.id, ...centred(graph.node(node.id)) }))
  const edges = given.edges.map((edge, index) => {
    const label = graph.edge(index)
    const points = routed(AXES[given.direction], nodes, nodes.find((node) => node.id === edge.from)!, nodes.find((node) => node.id === edge.to)!, (label.points ?? []).slice(1, -1))
    return { points, label: edge.label.width === 0 ? null : { x: label.x ?? 0, y: label.y ?? 0 } }
  })
  return { width: whole.width ?? 0, height: whole.height ?? 0, nodes, edges, bands: [] }
}

type Leg = { readonly index: number; readonly from: string; readonly to: string; readonly forward: boolean; readonly near: boolean; readonly gaps: readonly number[]; readonly corridor: number }

type End = { readonly leg: Leg; readonly id: string; readonly side: number; readonly toward: number }

const spread = (from: number, to: number, count: number, at: number): number => from + ((to - from) * (at + 1)) / (count + 1)

const ranked = <T,>(items: readonly T[], keyOf: (item: T) => number): ReadonlyMap<T, readonly [number, number]> => {
  const groups = new Map<number, readonly T[]>()
  items.forEach((item) => groups.set(keyOf(item), [...(groups.get(keyOf(item)) ?? []), item]))
  return new Map([...groups.values()].flatMap((group) => group.map((item, at) => [item, [at, group.length] as const] as const)))
}

const sum = (values: readonly number[]): number => values.reduce((total, one) => total + one, 0)

const banded = (given: ToLay): Laid => {
  const axes = AXES[given.direction]
  const widest = Math.max(0, ...given.edges.map((edge) => axes.length(edge.label)))
  const graph = placed(given, Math.max(SPACE.ranks, widest + 2 * SPACE.gutter), false)
  const head = SPACE.band + Math.max(...given.lanes.map(axes.length)) + SPACE.gutter
  const dagreAt = new Map(given.nodes.map((node) => [node.id, { x: graph.node(node.id).x ?? 0, y: graph.node(node.id).y ?? 0 }]))
  const keyOf = (id: string): number => Math.round(axes.along(dagreAt.get(id)!))
  const keys = [...new Set(given.nodes.map((node) => keyOf(node.id)))].sort((one, other) => one - other)
  const columns = keys.map((key) => {
    const reach = Math.max(...given.nodes.filter((node) => keyOf(node.id) === key).map((node) => axes.length(node) / 2))
    return { from: key + head - reach, to: key + head + reach }
  })
  const columnOf = (id: string): number => keys.indexOf(keyOf(id))
  const laneOf = (id: string): number => given.lanes.findIndex((lane) => lane.name === given.nodes.find((node) => node.id === id)!.lane)
  const stacks = given.lanes.map((lane) => keys.map((key) => given.nodes.filter((node) => node.lane === lane.name && keyOf(node.id) === key).sort((one, other) => axes.across(dagreAt.get(one.id)!) - axes.across(dagreAt.get(other.id)!))))
  const thickness = stacks.map((lane, at) => Math.max(2 * SPACE.band + axes.breadth(given.lanes[at]!), 2 * SPACE.pad + Math.max(0, ...lane.map((stack) => sum(stack.map(axes.breadth)) + SPACE.nodes * Math.max(0, stack.length - 1)))))
  const legs: readonly Leg[] = given.edges.map((edge, index) => {
    const [from, to] = [columnOf(edge.from), columnOf(edge.to)]
    const forward = to > from
    const near = Math.abs(to - from) === 1
    const gaps = forward ? [from, to - 1] : [from - 1, to]
    const [own, other] = [laneOf(edge.from), laneOf(edge.to)]
    const corridor = other > own || (other === own && forward) ? own + 1 : own
    return { index, from: edge.from, to: edge.to, forward, near, gaps: near ? [gaps[0]!] : gaps, corridor }
  })
  const far = legs.filter((leg) => !leg.near)
  const corridorThickness = Array.from({ length: given.lanes.length + 1 }, (_, corridor) => {
    const using = far.filter((leg) => leg.corridor === corridor).length
    const least = corridor === 0 || corridor === given.lanes.length ? 0 : SPACE.gutter
    return Math.max(least, using === 0 ? 0 : SPACE.track * (using + 1))
  })
  const corridorStart = corridorThickness.map((_, corridor) => SPACE.band + sum(corridorThickness.slice(0, corridor)) + sum(thickness.slice(0, corridor)))
  const bandStart = thickness.map((_, lane) => corridorStart[lane]! + corridorThickness[lane]!)
  const breadth = corridorStart.at(-1)! + corridorThickness.at(-1)! + SPACE.band
  const length = axes.length({ width: graph.whole.width ?? 0, height: graph.whole.height ?? 0 }) + head
  const boxes = new Map(
    stacks.flatMap((lane, at) =>
      lane.flatMap((stack) =>
        stack.map((node, place) => {
          const before = sum(stack.slice(0, place).map((one) => axes.breadth(one) + SPACE.nodes))
          const room = thickness[at]! - sum(stack.map(axes.breadth)) - SPACE.nodes * (stack.length - 1)
          return [node.id, axes.box(keyOf(node.id) + head - axes.length(node) / 2, bandStart[at]! + room / 2 + before, axes.length(node), axes.breadth(node))] as const
        }),
      ),
    ),
  )
  const middle = (id: string): number => axes.across(centreOf(boxes.get(id)!))
  const corridorPlace = ranked(far, (leg) => leg.corridor)
  const runOf = (leg: Leg): number => {
    const [at, count] = corridorPlace.get(leg) ?? [0, 1]
    return spread(corridorStart[leg.corridor]!, corridorStart[leg.corridor]! + corridorThickness[leg.corridor]!, count, at)
  }
  const ends: readonly End[] = legs.flatMap((leg) => [
    { leg, id: leg.from, side: leg.forward ? 1 : -1, toward: leg.near ? middle(leg.to) : runOf(leg) },
    { leg, id: leg.to, side: leg.forward ? -1 : 1, toward: leg.near ? middle(leg.from) : runOf(leg) },
  ])
  const sides = ranked(
    [...ends].sort((one, other) => one.toward - other.toward || one.leg.index - other.leg.index),
    (end) => given.nodes.findIndex((node) => node.id === end.id) * 2 + (end.side + 1) / 2,
  )
  const port = (end: End): Point => {
    const box = boxes.get(end.id)!
    const [at, count] = sides.get(end)!
    const along = end.side === 1 ? axes.along(box) + axes.length(box) : axes.along(box)
    return axes.at(along, spread(axes.across(box), axes.across(box) + axes.breadth(box), count, at))
  }
  const uses = legs.flatMap((leg) => leg.gaps.map((gap) => ({ leg, gap })))
  const gapPlace = ranked(uses, (use) => use.gap)
  const gapSpan = (gap: number): readonly [number, number] => [columns[gap]!.to, columns[gap + 1]!.from]
  const track = (leg: Leg, gap: number): number => {
    const [at, count] = gapPlace.get(uses.find((use) => use.leg === leg && use.gap === gap)!)!
    const [from, to] = gapSpan(gap)
    return spread(from, to, count, at)
  }
  const edges = legs.map((leg) => {
    const [out, into] = ends.filter((end) => end.leg === leg)
    const start = port(out!)
    const end = port(into!)
    const first = track(leg, leg.gaps[0]!)
    const last = track(leg, leg.gaps.at(-1)!)
    const bend = leg.near ? axes.across(end) : runOf(leg)
    const points = leg.near
      ? [start, axes.at(first, axes.across(start)), axes.at(first, axes.across(end)), end]
      : [start, axes.at(first, axes.across(start)), axes.at(first, bend), axes.at(last, bend), axes.at(last, axes.across(end)), end]
    const [from, to] = gapSpan(leg.gaps[0]!)
    const words = given.edges[leg.index]!.label
    const half = axes.length(words) / 2
    return { points: distinct(points), label: words.width === 0 ? null : axes.at(Math.min(Math.max(first, from + half), to - half), (axes.across(start) + bend) / 2) }
  })
  const bands = given.lanes.map((lane, at) => ({ name: lane.name, ...axes.box(0, bandStart[at]!, length, thickness[at]!), label: axes.at(SPACE.band, bandStart[at]! + SPACE.band) }))
  const whole = axes.box(0, 0, length, breadth)
  return { width: whole.width, height: whole.height, nodes: given.nodes.map((node) => ({ id: node.id, ...boxes.get(node.id)! })), edges, bands }
}

export const laidOut = (given: ToLay): Laid => {
  return given.lanes.length === 0 ? plain(given) : banded(given)
}

const topsOf = (nodes: readonly Size[], first: number): readonly number[] => nodes.reduce<readonly number[]>((at, node, index) => [...at, index === 0 ? first : at[index - 1]! + nodes[index - 1]!.height + SPACE.nodes], [])

const bottomOf = (nodes: readonly Size[], tops: readonly number[], empty: number): number => (nodes.length === 0 ? empty : tops.at(-1)! + nodes.at(-1)!.height)

type Stack = { readonly at: number; readonly bands: readonly Band[]; readonly boxes: ReadonlyMap<string, Box> }

export const columned = (given: ToLay): Laid => {
  const column = Math.max(0, ...given.nodes.map((node) => node.width), ...given.lanes.map((lane) => lane.width))
  const inset = given.lanes.length === 0 ? SPACE.band : SPACE.band + SPACE.pad
  const width = column + 2 * inset
  const boxesOf = (nodes: readonly ToLay["nodes"][number][], tops: readonly number[]): readonly (readonly [string, Box])[] => nodes.map((node, index) => [node.id, { x: inset + (column - node.width) / 2, y: tops[index]!, width: node.width, height: node.height }] as const)
  const laid = (stack: Stack, height: number): Laid => ({ width, height, nodes: given.nodes.map((node) => ({ id: node.id, ...stack.boxes.get(node.id)! })), edges: [], bands: stack.bands })
  if (given.lanes.length === 0) {
    const tops = topsOf(given.nodes, SPACE.band)
    return laid({ at: 0, bands: [], boxes: new Map(boxesOf(given.nodes, tops)) }, bottomOf(given.nodes, tops, 0) + SPACE.band)
  }
  const graph = placed({ ...given, direction: "down" }, SPACE.ranks, false)
  const workAt = (id: string): number => graph.node(id).y ?? 0
  const stack = given.lanes.reduce<Stack>(
    (was, lane) => {
      const nodes = given.nodes.filter((node) => node.lane === lane.name).sort((one, other) => workAt(one.id) - workAt(other.id))
      const first = was.at + SPACE.band + lane.height + SPACE.pad
      const tops = topsOf(nodes, first)
      const end = bottomOf(nodes, tops, first) + SPACE.pad
      return {
        at: end + 2 * SPACE.band,
        bands: [...was.bands, { name: lane.name, x: 0, y: was.at, width, height: end - was.at, label: { x: inset, y: was.at + SPACE.band } }],
        boxes: new Map([...was.boxes, ...boxesOf(nodes, tops)]),
      }
    },
    { at: SPACE.band, bands: [], boxes: new Map() },
  )
  return laid(stack, stack.at - SPACE.band)
}
