
import { PRIORITIES, type Priority } from "./sources/contract"

export type Banded = { readonly id: string; readonly priority: Priority }

const TOP: Priority = PRIORITIES[0] as Priority

export const bandOfDrop = (places: readonly Banded[], before: string | null, own: Priority): Priority | null => {
  if (places.length === 0) return null
  const at = before === null ? places.length : places.findIndex((row) => row.id === before)
  const above = at <= 0 ? undefined : places[at - 1]
  const band = above === undefined ? TOP : above.priority
  return band === own ? null : band
}

export type Direction = "up" | "down"

export const stepOf = (priority: Priority, direction: Direction): Priority | null => {
  const at = PRIORITIES.indexOf(priority)
  const next = PRIORITIES[direction === "up" ? at - 1 : at + 1]
  return next ?? null
}
