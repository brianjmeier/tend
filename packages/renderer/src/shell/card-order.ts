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
 * `board-preferences.ts`'s business; how a drop changes it is `reorderedKeys`;
 * what a region stands in before anyone has dragged anything — and what
 * happens to it when a session arrives, leaves, wakes or rests — is
 * `rememberedCardOrder`.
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
 * The standing a region's cards keep, resolved from what was remembered
 * and what the daemon is serving now.
 *
 * Two rules, and the second one is the whole point. A card the memory
 * already names keeps its slot for as long as it is on the board: waking or
 * going to rest restyles a card, it never moves one, because a card that
 * jumped the moment its agent stopped would leave the person hunting for
 * where it went. A card the memory has never seen is placed by tier —
 * alive, it joins the end of the leading run of living cards; resting, it
 * lands at the back. A region met for the first time is that same rule read
 * over the whole draw: the living first, the resting after, each in the
 * order the daemon listed them.
 *
 * So the tiers are only ever the default. Dragging overwrites this order
 * (`reorderedKeys` is how), and once it has, the drag stands — nothing here
 * ever sorts a remembered card back into its tier.
 *
 * Pure, and idempotent: handing the answer back as the memory answers the
 * same list, which is what lets a caller write it through to storage
 * without the writing ever becoming its own reason to write again.
 */
export const rememberedCardOrder = (
  sessions: readonly { readonly id: string; readonly alive: boolean }[],
  remembered: readonly string[] | undefined,
): readonly string[] => {
  const resting = new Map(
    sessions.map((session) => [session.id, !session.alive]),
  )
  const standing: string[] = []
  const placed = new Set<string>()
  /* What was remembered, minus whatever has left the board — and minus a
     repeat, since a document written by another hand is still just text. */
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
