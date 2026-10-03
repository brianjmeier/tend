
export const applyCardOrder = <Row>(
  rows: readonly Row[],
  keyOf: (row: Row) => string | undefined,
  order: readonly string[] | undefined,
): readonly Row[] => {
  if (order === undefined || order.length === 0) return rows
  const slots = rows.flatMap((row, index) =>
    keyOf(row) === undefined ? [] : [index],
  )
  if (slots.length < 2) return rows
  const rank = new Map(order.map((key, index) => [key, index]))
  const ranked = slots.map((slot) => ({
    slot,
    rank: rank.get(keyOf(rows[slot]) ?? "") ?? Number.POSITIVE_INFINITY,
  }))
  const sorted = [...ranked].sort((left, right) =>
    left.rank === right.rank ? left.slot - right.slot : left.rank - right.rank,
  )
  if (sorted.every((entry, position) => entry.slot === slots[position])) {
    return rows
  }
  const next = [...rows]
  slots.forEach((slot, position) => {
    next[slot] = rows[sorted[position].slot]
  })
  return next
}

export const rememberedCardOrder = (
  sessions: readonly { readonly id: string; readonly alive: boolean }[],
  remembered: readonly string[] | undefined,
): readonly string[] => {
  const resting = new Map(
    sessions.map((session) => [session.id, !session.alive]),
  )
  const standing: string[] = []
  const placed = new Set<string>()
  for (const id of remembered ?? []) {
    if (!resting.has(id) || placed.has(id)) continue
    placed.add(id)
    standing.push(id)
  }
  for (const session of sessions) {
    if (placed.has(session.id)) continue
    placed.add(session.id)
    const firstResting = session.alive
      ? standing.findIndex((id) => resting.get(id) === true)
      : -1
    standing.splice(
      firstResting < 0 ? standing.length : firstResting,
      0,
      session.id,
    )
  }
  return standing
}

export const reorderedKeys = (
  keys: readonly string[],
  draggedKey: string,
  targetKey: string,
): readonly string[] | null => {
  const from = keys.indexOf(draggedKey)
  const to = keys.indexOf(targetKey)
  if (from < 0 || to < 0 || from === to) return null
  const next = [...keys]
  next.splice(from, 1)
  next.splice(to, 0, draggedKey)
  return next
}
