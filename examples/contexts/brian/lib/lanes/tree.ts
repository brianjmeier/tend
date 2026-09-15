// tree.ts — rows nested under the row they belong to: a stacked PR under its base, a sub-issue under its parent. Imports nothing; safe in a view bundle.

export type Node<R> = { row: R; children: Node<R>[] }

export type Kinship<R, K> = { keyOf: (row: R) => K; parentOf: (row: R) => K | null }

/** Every row whose parent is not among the rows is a root; the rest nest under theirs, in the rows' own order. */
export const forestOf = <R, K>(rows: readonly R[], { keyOf, parentOf }: Kinship<R, K>): Node<R>[] => {
  const known = new Set(rows.map(keyOf))
  const isRoot = (row: R) => {
    const parent = parentOf(row)
    return parent === null || !known.has(parent)
  }
  const treeOf = (row: R): Node<R> => ({ row, children: rows.filter((child) => parentOf(child) === keyOf(row)).map(treeOf) })
  return rows.filter(isRoot).map(treeOf)
}

export const members = <R>(node: Node<R>): R[] => [node.row, ...node.children.flatMap(members)]

/** The rows in reading order: each root, then its children under it. */
export const flatten = <R>(nodes: readonly Node<R>[]): R[] => nodes.flatMap(members)

/** How many rows of the forest answer to the question — a plate counts its own rows, a nested one filed elsewhere is inside the folder, not here. */
export const countOf = <R>(nodes: readonly Node<R>[], holds: (row: R) => boolean = () => true) => flatten(nodes).filter(holds).length
