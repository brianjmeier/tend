export type Tree = {
  readonly parentOf: (id: string) => string | undefined
  readonly roleOf: (id: string) => string | undefined
  readonly archived: (id: string) => boolean
}

export const growsFrom = (parentOf: (id: string) => string | undefined, id: string, ancestor: string): boolean => {
  const seen = new Set<string>()
  let cursor: string | undefined = id
  while (cursor !== undefined && !seen.has(cursor)) {
    if (cursor === ancestor) return true
    seen.add(cursor)
    cursor = parentOf(cursor)
  }
  return false
}

export const holds = (tree: Tree, role: string, tendy: string): boolean => tree.roleOf(tendy) === role

type Planted = { readonly id: string; readonly parentId?: string; readonly role: string }

export const treeOf = (tendies: readonly Planted[], archived: (id: string) => boolean): Tree => {
  const byId = new Map<string, Planted>()
  tendies.forEach((tendy) => {
    if (!byId.has(tendy.id)) byId.set(tendy.id, tendy)
  })
  return {
    parentOf: (id) => byId.get(id)?.parentId,
    roleOf: (id) => byId.get(id)?.role,
    archived,
  }
}
