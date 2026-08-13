/**
 * The order this person dragged their cards into, as a sort.
 *
 * One rule, read twice: a region's whole session list, where every row is a
 * card the order may move, and a drawn section, where only the rows standing
 * for a session may move — an object row the context drew keeps the place
 * the context gave it. Both are the same permutation over the slots the
 * order is allowed to touch, so both are this one function.
 *
 * Pure: no storage, no DOM, no clock. Where the order is remembered is
 * `canvas-preferences.ts`'s business; how a drop changes it is `reorderedKeys`.
 *
 * `orderSessionRows` in `tend-ui.tsx` is the same rule spelled a second time,
 * deliberately: the kit is copied whole into a context that owns it (§9), so
 * it may only reach for public `tend/ui` exports. The two are pinned to each
 * other by the tests, not by an import.
 */

/**
 * The rows with the order applied: the ones it names stand first, in the
 * order it names them, and the ones it does not follow after them in the
 * order they were drawn — a new session appears after a card the person put
 * somewhere on purpose rather than displacing it.
 *
 * `keyOf` answers `undefined` for a row the order may not move: that row
 * keeps its exact slot and the movable ones permute among the slots they
 * already occupy. The very same array comes back when the order changes
 * nothing, so a caller may compare by identity.
 */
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
  /* Ranked once, by key, rather than searched per comparison. */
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

/**
 * Where a dragged card lands: it takes the card it was dropped on out of
 * its slot and stands there, everything else keeping its order. `null`
 * when the drop changes nothing.
 */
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
