
export type Node<R> = { row: R; children: Node<R>[] }

export type Kinship<R, K> = { keyOf: (row: R) => K; parentOf: (row: R) => K | null }

export const forestOf = <R, K>(rows: readonly R[], { keyOf, parentOf }: Kinship<R, K>): Node<R>[] => {
  const known = new Set(rows.map(keyOf))
  const childrenByParent = new Map<K | null, R[]>()
  rows.forEach((row) => {
    const siblings = childrenByParent.get(parentOf(row))
    if (siblings === undefined) childrenByParent.set(parentOf(row), [row])
    else siblings.push(row)
  })
  const placed = new Set<R>()
  const isRoot = (row: R) => {
    const parent = parentOf(row)
    return parent === null || !known.has(parent)
  }
  const treeOf = (row: R): Node<R> => {
    placed.add(row)
    const children = (childrenByParent.get(keyOf(row)) ?? []).flatMap((child) => (placed.has(child) ? [] : [treeOf(child)]))
    return { row, children }
  }
  const roots = rows.filter(isRoot).map(treeOf)
  const inCycles = rows.flatMap((row) => (placed.has(row) ? [] : [treeOf(row)]))
  return [...roots, ...inCycles]
}

export const members = <R>(node: Node<R>): R[] => [node.row, ...node.children.flatMap(members)]

export const flatten = <R>(nodes: readonly Node<R>[]): R[] => nodes.flatMap(members)

export const countOf = <R>(nodes: readonly Node<R>[], holds: (row: R) => boolean = () => true) => flatten(nodes).filter(holds).length
