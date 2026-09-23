/* The flowchart helper's layout (BD-24): a layered drawing of a directed
   graph. Pure over plain nodes and edges; it knows nothing of boards, labels
   or Mermaid, so it can be swapped whole.

   Ranking is the standard one: a depth-first search, in source order, marks
   the edges that close a cycle; every source (a node with no other incoming
   edge) is on rank 0; every other node is one rank past the furthest of the
   nodes it is reached from. Nodes joined by no edge, directly or through
   others, are separate components, each laid out as its own block. */

export type LayerEdge = { from: string; to: string }

/** Each node's rank, and the indices of the edges that close a cycle. A
 *  self-loop closes one on its own node. */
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
  /* Longest path over the forward edges, in topological order. */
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

/** The graph's connected components, each in source order, ordered by
 *  their first node. */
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
