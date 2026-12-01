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
  const thickness = stacks.map((lane) => 2 * SPACE.pad + Math.max(0, ...lane.map((stack) => sum(stack.map(axes.breadth)) + SPACE.nodes * Math.max(0, stack.length - 1))))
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
    return { points: distinct(points), label: given.edges[leg.index]!.label.width === 0 ? null : axes.at((from + to) / 2, (axes.across(start) + bend) / 2) }
  })
  const bands = given.lanes.map((lane, at) => ({ name: lane.name, ...axes.box(0, bandStart[at]!, length, thickness[at]!), label: axes.at(SPACE.band, bandStart[at]! + SPACE.band) }))
  const whole = axes.box(0, 0, length, breadth)
  return { width: whole.width, height: whole.height, nodes: given.nodes.map((node) => ({ id: node.id, ...boxes.get(node.id)! })), edges, bands }
}

type Kind = "upper" | "near" | "lower"

type Run = { readonly edge: number; readonly gap: number; readonly kind: Kind; readonly worded: boolean }

type Way = { readonly edge: number; readonly from: number; readonly to: number; readonly near: boolean; readonly runs: readonly Run[] }

type Side = { readonly node: number; readonly bottom: boolean }

type Port = { readonly way: Way; readonly side: Side; readonly order: number }

const KINDS: readonly Kind[] = ["upper", "near", "lower"]

const slotOf = (run: Run, given: ToLay): number => (run.worded ? given.edges[run.edge]!.label.height + 4 : SPACE.track)

const waysOf = (given: ToLay, order: readonly ToLay["nodes"][number][]): readonly Way[] => {
  const place = (id: string): number => order.findIndex((node) => node.id === id)
  return given.edges.map((edge, index) => {
    const [from, to] = [place(edge.from), place(edge.to)]
    const near = Math.abs(to - from) === 1 && order[from]!.lane === order[to]!.lane
    const worded = edge.label.width > 0
    if (near) return { edge: index, from, to, near, runs: [{ edge: index, gap: Math.min(from, to), kind: "near", worded }] }
    if (to > from) return { edge: index, from, to, near, runs: [{ edge: index, gap: from, kind: "upper", worded }, { edge: index, gap: to - 1, kind: "lower", worded: false }] }
    return { edge: index, from, to, near, runs: [{ edge: index, gap: from - 1, kind: "lower", worded }, { edge: index, gap: to, kind: "upper", worded: false }] }
  })
}

const sidesOf = (way: Way): readonly [Side, Side] => {
  const down = way.to > way.from
  return [
    { node: way.from, bottom: down },
    { node: way.to, bottom: !down },
  ]
}

const orderOf = (way: Way): number => {
  if (way.near) return 1
  return way.to > way.from ? 2 : 0
}

const stacked = (given: ToLay): Laid => {
  const graph = placed({ ...given, direction: "down" }, SPACE.ranks, false)
  const dagreAt = (id: string): Point => ({ x: graph.node(id).x ?? 0, y: graph.node(id).y ?? 0 })
  const order = given.lanes.flatMap((lane) => given.nodes.filter((node) => node.lane === lane.name).sort((one, other) => dagreAt(one.id).y - dagreAt(other.id).y || dagreAt(one.id).x - dagreAt(other.id).x))
  const ways = waysOf(given, order)
  const runs = ways.flatMap((way) => way.runs)
  const lefts = ways.filter((way) => !way.near && way.to < way.from)
  const rights = ways.filter((way) => !way.near && way.to > way.from)
  const gutterOf = (count: number): number => Math.max(SPACE.gutter, SPACE.track * (count + 1))
  const column = Math.max(...order.map((node) => node.width), ...given.lanes.map((lane) => lane.width))
  const columnAt = SPACE.band + gutterOf(lefts.length)
  const width = columnAt + column + gutterOf(rights.length) + SPACE.band
  const laneAt = (index: number): string => order[index]!.lane ?? ""
  const runAt = new Map<Run, number>()
  const tops: number[] = []
  const bandStarts: number[] = []
  const labelsAt: number[] = []
  const bandEnds: number[] = []
  const lay = (at: number, kinds: readonly Kind[], gap: number): number =>
    runs
      .filter((run) => run.gap === gap && kinds.includes(run.kind))
      .sort((one, other) => KINDS.indexOf(one.kind) - KINDS.indexOf(other.kind) || one.edge - other.edge)
      .reduce((y, run) => {
        runAt.set(run, y + slotOf(run, given) / 2)
        return y + slotOf(run, given)
      }, at)
  const opened = (at: number, lane: number): number => {
    bandStarts.push(at)
    labelsAt.push(at + SPACE.band)
    return at + SPACE.band + given.lanes[lane]!.height + SPACE.pad
  }
  const laneIndex = (index: number): number => given.lanes.findIndex((lane) => lane.name === laneAt(index))
  const topOf = (index: number): number => {
    if (index === 0) return opened(SPACE.band, 0)
    const after = tops[index - 1]! + order[index - 1]!.height
    if (laneAt(index) === laneAt(index - 1)) return Math.max(after + SPACE.nodes, lay(after + SPACE.pad, KINDS, index - 1) + SPACE.pad)
    bandEnds.push(after + SPACE.pad)
    const corridor = lay(after + SPACE.pad + SPACE.band, ["upper"], index - 1)
    return lay(opened(corridor + SPACE.band, laneIndex(index)), ["lower"], index - 1) + SPACE.pad
  }
  order.forEach((_, index) => tops.push(topOf(index)))
  const last = tops.at(-1)! + order.at(-1)!.height + SPACE.pad
  bandEnds.push(last)
  const boxes = new Map(order.map((node, index) => [node.id, { x: columnAt + (column - node.width) / 2, y: tops[index]!, width: node.width, height: node.height }] as const))
  const boxAt = (index: number): Box => boxes.get(order[index]!.id)!
  const ports: readonly Port[] = ways.flatMap((way) => sidesOf(way).map((side) => ({ way, side, order: orderOf(way) })))
  const portOf = (way: Way, side: Side): Point => {
    const sharing = ports.filter((port) => port.side.node === side.node && port.side.bottom === side.bottom).sort((one, other) => one.order - other.order || one.way.edge - other.way.edge)
    const at = sharing.findIndex((port) => port.way === way)
    const box = boxAt(side.node)
    return { x: spread(box.x, box.x + box.width, sharing.length, at), y: side.bottom ? box.y + box.height : box.y }
  }
  const trackOf = (way: Way): number => {
    const leftAt = lefts.indexOf(way)
    if (leftAt >= 0) return spread(SPACE.band, columnAt, lefts.length, lefts.length - 1 - leftAt)
    return spread(columnAt + column, width - SPACE.band, rights.length, rights.indexOf(way))
  }
  const edges = ways.map((way) => {
    const [out, into] = sidesOf(way)
    const start = portOf(way, out)
    const end = portOf(way, into)
    const first = runAt.get(way.runs[0]!)!
    const track = way.near ? end.x : trackOf(way)
    const points = way.near ? [start, { x: start.x, y: first }, { x: end.x, y: first }, end] : [start, { x: start.x, y: first }, { x: track, y: first }, { x: track, y: runAt.get(way.runs[1]!)! }, { x: end.x, y: runAt.get(way.runs[1]!)! }, end]
    const words = given.edges[way.edge]!.label
    const middle = Math.min(width - words.width / 2, Math.max(words.width / 2, (start.x + track) / 2))
    return { points: distinct(points), label: words.width === 0 ? null : { x: middle, y: first } }
  })
  const bands = given.lanes.map((lane, at) => ({ name: lane.name, x: 0, y: bandStarts[at]!, width, height: bandEnds[at]! - bandStarts[at]!, label: { x: columnAt, y: labelsAt[at]! } }))
  return { width, height: last + SPACE.band, nodes: given.nodes.map((node) => ({ id: node.id, ...boxes.get(node.id)! })), edges, bands }
}

export const laidOut = (given: ToLay): Laid => {
  if (given.lanes.length === 0) return plain(given)
  return given.direction === "down" ? stacked(given) : banded(given)
}

export const columned = (given: ToLay): Laid => {
  if (given.lanes.length > 0) return stacked(given)
  const graph = placed({ ...given, direction: "down" }, SPACE.ranks, false)
  const dagreAt = (id: string): Point => ({ x: graph.node(id).x ?? 0, y: graph.node(id).y ?? 0 })
  const order = [...given.nodes].sort((one, other) => dagreAt(one.id).y - dagreAt(other.id).y || dagreAt(one.id).x - dagreAt(other.id).x)
  const column = Math.max(0, ...order.map((node) => node.width))
  const tops = order.reduce<readonly number[]>((at, node, index) => [...at, index === 0 ? SPACE.band : at[index - 1]! + order[index - 1]!.height + SPACE.nodes], [])
  const boxes = new Map(order.map((node, index) => [node.id, { x: SPACE.band + (column - node.width) / 2, y: tops[index]!, width: node.width, height: node.height }] as const))
  const last = order.length === 0 ? 0 : tops.at(-1)! + order.at(-1)!.height
  return { width: column + 2 * SPACE.band, height: last + SPACE.band, nodes: given.nodes.map((node) => ({ id: node.id, ...boxes.get(node.id)! })), edges: [], bands: [] }
}
