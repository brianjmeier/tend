/**
 * What a desk hands a board when a card is dragged onto it (DK-04).
 *
 * The gesture crosses a seam: a desk knows what was picked up — a file, or
 * a range of one — and the board's canvas knows the camera, so it is the
 * one that decides where the card lands. This module is the contract
 * between them, and it lives in the kit because both halves read it: the
 * authored desk that writes the drag, and the renderer's canvas that
 * takes it.
 */

/** The drag's own type. A card is carried on a private type so that
 *  dropping anything else on a board — a file from the desktop, a link, a
 *  selection from another app — is never mistaken for one. */
export const BOARD_CARD_DRAG_TYPE = "application/x-tend-card"

/** What a desk puts on the drag. */
export type CarriedCard =
  | {
      readonly kind: "file"
      readonly source: { readonly machine: string; readonly root: string; readonly path: string }
    }
  | {
      readonly kind: "evidence"
      readonly source: {
        readonly machine: string
        readonly root: string
        readonly path: string
        readonly revision: string
      }
      readonly range: { readonly from: number; readonly to: number }
      readonly retained: string
    }

/** The box a dropped card gets, in board units: a file card is a tab, an
 *  evidence card has a head and room for its source line beneath. */
export const CARD_DROP_BOX = {
  file: { w: 210, h: 40 },
  evidence: { w: 250, h: 72 },
} as const

/** A `dragover` may read the drag's TYPES but not its data, which is what
 *  lets a board draw the right footprint before the release: the kind rides
 *  in a second type of its own. */
export const cardKindType = (kind: CarriedCard["kind"]): string => `${BOARD_CARD_DRAG_TYPE};kind=${kind}`

/** Write a card onto a drag, both types. */
export const carryCard = (transfer: DataTransfer, card: CarriedCard): void => {
  transfer.setData(BOARD_CARD_DRAG_TYPE, JSON.stringify(card))
  transfer.setData(cardKindType(card.kind), "")
}

/** Read a carried card off a drag, or `undefined` for anything else. A drop
 *  is other people's data: a malformed one is refused, never guessed at. */
export const carriedCardOf = (raw: string | undefined | null): CarriedCard | undefined => {
  if (raw === undefined || raw === null || raw === "") return undefined
  let value: unknown
  try {
    value = JSON.parse(raw)
  } catch {
    return undefined
  }
  if (typeof value !== "object" || value === null) return undefined
  const held = value as Record<string, unknown>
  const source = held.source as Record<string, unknown> | undefined
  const named = (at: unknown): at is string => typeof at === "string" && at.length > 0
  if (source === undefined || !named(source.machine) || !named(source.root) || !named(source.path)) return undefined
  if (held.kind === "file") {
    return { kind: "file", source: { machine: source.machine, root: source.root, path: source.path } }
  }
  if (held.kind !== "evidence") return undefined
  const range = held.range as Record<string, unknown> | undefined
  const lines = (at: unknown): at is number => typeof at === "number" && Number.isSafeInteger(at) && at >= 1
  if (range === undefined || !lines(range.from) || !lines(range.to) || range.to < range.from) return undefined
  if (!named(source.revision) || !named(held.retained)) return undefined
  return {
    kind: "evidence",
    source: { machine: source.machine, root: source.root, path: source.path, revision: source.revision },
    range: { from: range.from, to: range.to },
    retained: held.retained,
  }
}
