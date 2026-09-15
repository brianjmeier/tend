// priority.ts — the band arithmetic a drop and ⌘↑ / ⌘↓ share: rows sit in priority bands top-down (Urgent first); a drop takes the band it lands in, between two bands the upper one; a step is one band. Imports sources/contract. Safe in a view bundle.

import { PRIORITIES, type Priority } from "./sources/contract"

export { PRIORITIES }

/** A row as a band reads it: what it is, and where it stands. */
export type Banded = { readonly id: string; readonly priority: Priority }

const TOP: Priority = PRIORITIES[0] as Priority

/**
 * The band a drop lands in: the band of the row above the insertion point,
 * the top band at index 0. `places` is the plate's rows in drawn order
 * without the carried row; `before` is the row the drop lands above, null
 * for the end. An empty plate has no band to land in (null: the status
 * moves, the priority stays), and the row's own band is a no-op (null).
 */
export const bandOfDrop = (places: readonly Banded[], before: string | null, own: Priority): Priority | null => {
  if (places.length === 0) return null
  const at = before === null ? places.length : places.findIndex((row) => row.id === before)
  const above = at <= 0 ? undefined : places[at - 1]
  const band = above === undefined ? TOP : above.priority
  return band === own ? null : band
}

export type Direction = "up" | "down"

/** One band up (towards Urgent) or down (towards None); null at the end. */
export const stepOf = (priority: Priority, direction: Direction): Priority | null => {
  const at = PRIORITIES.indexOf(priority)
  const next = PRIORITIES[direction === "up" ? at - 1 : at + 1]
  return next ?? null
}
