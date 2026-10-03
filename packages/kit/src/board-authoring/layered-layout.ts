
export type LayerEdge = { from: string; to: string }

export function rankNodes(ids: readonly string[], edges: readonly LayerEdge[]): { rank: Map<string, number>; back: Set<number> } {
  const outgoing = new Map<string, number[]>(ids.map(id => [id, []]))
  edges.forEach((edge, index) => outgoing.get(edge.from)!.push(index))
  const back = new Set<number>()
  const state = new Map<string, "open" | "done">()
  for (const root of ids) {
    if (state.has(root)) continue
    const stack: { id: string; next: number }[] = [{ id: root, next: 0 }]
    state.set(root, "open")
    while (stack.length > 0) {
      const top = stack[stack.length - 1]!
      const out = outgoing.get(top.id)!
      if (top.next >= out.length) { state.set(top.id, "done"); stack.pop(); continue }
      const index = out[top.next++]!
      const to = edges[index]!.to
      if (state.get(to) === "open") back.add(index)
      else if (!state.has(to)) { state.set(to, "open"); stack.push({ id: to, next: 0 }) }
    }
  }
  const incoming = new Map<string, number>(ids.map(id => [id, 0]))
  edges.forEach((edge, index) => { if (!back.has(index)) incoming.set(edge.to, incoming.get(edge.to)! + 1) })
  const rank = new Map<string, number>(ids.map(id => [id, 0]))
  const ready = ids.filter(id => incoming.get(id) === 0)
  for (let at = 0; at < ready.length; at++) {
    const from = ready[at]!
    for (const index of outgoing.get(from)!) {
      if (back.has(index)) continue
      const to = edges[index]!.to
      rank.set(to, Math.max(rank.get(to)!, rank.get(from)! + 1))
      const left = incoming.get(to)! - 1
      incoming.set(to, left)
      if (left === 0) ready.push(to)
    }
  }
  return { rank, back }
}

export function componentsOf(ids: readonly string[], edges: readonly LayerEdge[]): string[][] {
  const parent = new Map(ids.map(id => [id, id]))
  const find = (id: string): string => {
    let at = id
    while (parent.get(at) !== at) at = parent.get(at)!
    return at
  }
  for (const edge of edges) {
    const a = find(edge.from), b = find(edge.to)
    if (a !== b) parent.set(b, a)
  }
  const groups = new Map<string, string[]>()
  for (const id of ids) {
    const group = groups.get(find(id))
    if (group === undefined) groups.set(find(id), [id])
    else group.push(id)
  }
  return [...groups.values()]
}


export const ORDER_SWEEPS = 8
export const COORDINATE_PASSES = 4

export type LayeredInput = {
  ids: readonly string[]
  edges: readonly LayerEdge[]
  size: (id: string) => { w: number; h: number }
  vertical: boolean
  reversed: boolean
  gaps: { rank: number; node: number; component: number }
}

export type LayeredLayout = {
  at: Map<string, { x: number; y: number }>
  rank: Map<string, number>
  iterations: { orderSweeps: number; coordinatePasses: number }[]
}

type Slot = { id: string; dummy: boolean; size: number }

function crossingsBetween(upper: readonly string[], lower: readonly string[], down: ReadonlyMap<string, readonly string[]>): number {
  const where = new Map(lower.map((id, index) => [id, index]))
  const pairs = upper.flatMap((id, index) => (down.get(id) ?? []).map(to => [index, where.get(to)!] as const))
  let crossings = 0
  for (let a = 0; a < pairs.length; a++) {
    for (let b = a + 1; b < pairs.length; b++) {
      const [ua, la] = pairs[a]!, [ub, lb] = pairs[b]!
      if ((ua - ub) * (la - lb) < 0) crossings++
    }
  }
  return crossings
}

type Pull = { node: number; dummy: number }

function settle(targets: readonly number[], pulls: readonly Pull[], separations: readonly number[]): number[] {
  const offset = [0]
  for (const separation of separations) offset.push(offset[offset.length - 1]! + separation)
  type Block = { node: number; nodeSum: number; dummy: number; dummySum: number; count: number }
  const mean = (block: Block) => block.node > 0 ? block.nodeSum / block.node : block.dummySum / block.dummy
  const blocks: Block[] = []
  targets.forEach((target, index) => {
    const { node, dummy } = pulls[index]!
    const at = target - offset[index]!
    blocks.push({ node, nodeSum: node * at, dummy, dummySum: dummy * at, count: 1 })
    while (blocks.length > 1 && mean(blocks[blocks.length - 2]!) > mean(blocks[blocks.length - 1]!)) {
      const last = blocks.pop()!, before = blocks.pop()!
      blocks.push({
        node: before.node + last.node, nodeSum: before.nodeSum + last.nodeSum,
        dummy: before.dummy + last.dummy, dummySum: before.dummySum + last.dummySum,
        count: before.count + last.count,
      })
    }
  })
  return blocks.flatMap(block => Array.from({ length: block.count }, () => mean(block))).map((y, index) => y + offset[index]!)
}

function layoutComponent(component: readonly string[], edges: readonly LayerEdge[], back: ReadonlySet<number>, rank: ReadonlyMap<string, number>,
  laneSize: (id: string) => number, gap: number): { centre: Map<string, number>; iterations: LayeredLayout["iterations"][number] } {
  const inComponent = new Set(component)
  const last = Math.max(...component.map(id => rank.get(id)!))
  const ranks: Slot[][] = Array.from({ length: last + 1 }, () => [])
  for (const id of component) ranks[rank.get(id)!]!.push({ id, dummy: false, size: laneSize(id) })
  const down = new Map<string, string[]>()
  const up = new Map<string, string[]>()
  const link = (from: string, to: string) => {
    down.set(from, [...(down.get(from) ?? []), to])
    up.set(to, [...(up.get(to) ?? []), from])
  }
  const sweep = (isDown: boolean) => {
    const levels = ranks.map((_, level) => level)
    return isDown ? levels.slice(1) : levels.slice(0, -1).reverse()
  }
  edges.forEach((edge, index) => {
    if (edge.from === edge.to || !inComponent.has(edge.from)) return
    const [from, to] = back.has(index) ? [edge.to, edge.from] : [edge.from, edge.to]
    let previous = from
    for (let level = rank.get(from)! + 1; level < rank.get(to)!; level++) {
      const dummy = `\u0000${index}:${level}`
      ranks[level]!.push({ id: dummy, dummy: true, size: 0 })
      link(previous, dummy)
      previous = dummy
    }
    link(previous, to)
  })

  let order = ranks.map(slots => slots.map(slot => slot.id))
  const total = (candidate: string[][]) => candidate.slice(1).reduce((sum, lower, index) => sum + crossingsBetween(candidate[index]!, lower, down), 0)
  let best = order, fewest = total(order), orderSweeps = 0
  while (orderSweeps < ORDER_SWEEPS && fewest > 0) {
    const isDown = orderSweeps % 2 === 0
    order = order.map(slots => [...slots])
    for (const level of sweep(isDown)) {
      const beside = order[isDown ? level - 1 : level + 1]!
      const where = new Map(beside.map((id, index) => [id, index]))
      const neighbours = isDown ? up : down
      const barycenter = new Map(order[level]!.map((id, index) => {
        const around = (neighbours.get(id) ?? []).map(other => where.get(other)!)
        return [id, around.length === 0 ? index : around.reduce((sum, at) => sum + at, 0) / around.length] as const
      }))
      const current = new Map(order[level]!.map((id, index) => [id, index]))
      order[level]!.sort((a, b) => barycenter.get(a)! - barycenter.get(b)! || current.get(a)! - current.get(b)!)
    }
    orderSweeps++
    const crossings = total(order)
    if (crossings < fewest) { best = order; fewest = crossings }
  }
  order = best

  const sizeOf = new Map(ranks.flat().map(slot => [slot.id, slot.size]))
  const isDummy = new Set(ranks.flat().filter(slot => slot.dummy).map(slot => slot.id))
  const separations = order.map(slots => slots.slice(1).map((id, index) => (sizeOf.get(slots[index]!)! + sizeOf.get(id)!) / 2 + gap))
  const centre = new Map<string, number>()
  order.forEach((slots, level) => {
    const packed = settle(slots.map(() => 0), slots.map(() => ({ node: 1, dummy: 0 })), separations[level]!)
    slots.forEach((id, index) => centre.set(id, packed[index]!))
  })
  let coordinatePasses = 0
  for (; coordinatePasses < COORDINATE_PASSES; coordinatePasses++) {
    const isDown = coordinatePasses % 2 === 0
    const neighbours = isDown ? up : down
    for (const level of sweep(isDown)) {
      const slots = order[level]!
      const targets = slots.map(id => {
        const all = neighbours.get(id) ?? []
        const real = isDummy.has(id) ? all : all.filter(other => !isDummy.has(other))
        const around = real.length > 0 ? real : all
        if (around.length === 0) return centre.get(id)!
        const left = Math.min(...around.map(other => centre.get(other)! - sizeOf.get(other)! / 2))
        const right = Math.max(...around.map(other => centre.get(other)! + sizeOf.get(other)! / 2))
        return (left + right) / 2
      })
      const pulls = slots.map((id): Pull => isDummy.has(id) ? { node: 0, dummy: 1 }
        : { node: (neighbours.get(id) ?? []).length === 0 ? 0.25 : 1, dummy: 0 })
      settle(targets, pulls, separations[level]!).forEach((at, index) => centre.set(slots[index]!, at))
    }
  }
  for (const id of isDummy) centre.delete(id)
  return { centre, iterations: { orderSweeps, coordinatePasses } }
}

export function layeredLayout(input: LayeredInput): LayeredLayout {
  const { ids, edges, size, vertical, reversed, gaps } = input
  const { rank, back } = rankNodes(ids, edges)
  const laneSize = (id: string) => vertical ? size(id).w : size(id).h
  const rankSize = (id: string) => vertical ? size(id).h : size(id).w
  const last = Math.max(0, ...rank.values())
  const depth = Array.from({ length: last + 1 }, () => 0)
  for (const id of ids) depth[rank.get(id)!] = Math.max(depth[rank.get(id)!]!, rankSize(id))
  const start: number[] = []
  for (let level = 0, at = 0; level <= last; level++) {
    const ranked = reversed ? last - level : level
    start[ranked] = at
    at += depth[ranked]! + gaps.rank
  }
  const at = new Map<string, { x: number; y: number }>()
  const iterations: LayeredLayout["iterations"] = []
  let lane = 0
  for (const component of componentsOf(ids, edges)) {
    const laid = layoutComponent(component, edges, back, rank, laneSize, gaps.node)
    iterations.push(laid.iterations)
    const lead = Math.min(...component.map(id => laid.centre.get(id)! - laneSize(id) / 2))
    for (const id of component) {
      const across = Math.round(lane + laid.centre.get(id)! - laneSize(id) / 2 - lead)
      const along = Math.round(start[rank.get(id)!]! + (depth[rank.get(id)!]! - rankSize(id)) / 2)
      at.set(id, vertical ? { x: across, y: along } : { x: along, y: across })
    }
    lane += Math.max(...component.map(id => laid.centre.get(id)! + laneSize(id) / 2)) - lead + gaps.component
  }
  return { at, rank, iterations }
}
