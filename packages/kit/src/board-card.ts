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

/** What a desk puts on the drag. ONE card either way: a file, and — when
 *  what was picked up was a selection — the lines of it and the revision
 *  the file read as when they were taken. */
export type CarriedCard = {
  readonly source: { readonly machine: string; readonly root: string; readonly path: string }
  readonly range?: { readonly from: number; readonly to: number }
  /** The sha256 of the file's bytes when those lines were read: a fact to
   *  compare, never an address to fetch. Only beside a range. */
  readonly revision?: string
}

/** The box a dropped card gets, in board units. A card naming a whole file
 *  is given room for its head and no more — which is what keeps it the
 *  simpler card — and one pointing at lines has room for the source line
 *  beneath. Either is resizable; the card says as much as it has room for. */
export const CARD_DROP_BOX = {
  file: { w: 210, h: 40 },
  range: { w: 250, h: 72 },
} as const

/** Which box a card lands in: the one thing a `dragover` needs to know. */
export const cardDropKind = (card: CarriedCard): "file" | "range" => (card.range === undefined ? "file" : "range")

/** A `dragover` may read the drag's TYPES but not its data, which is what
 *  lets a board draw the right footprint before the release: which box the
 *  card wants rides in a second type of its own. */
export const cardKindType = (kind: "file" | "range"): string => `${BOARD_CARD_DRAG_TYPE};kind=${kind}`

/** Write a card onto a drag, both types. */
export const carryCard = (transfer: DataTransfer, card: CarriedCard): void => {
  transfer.setData(BOARD_CARD_DRAG_TYPE, JSON.stringify(card))
  transfer.setData(cardKindType(cardDropKind(card)), "")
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
  const where = { machine: source.machine, root: source.root, path: source.path }
  if (held.range === undefined) {
    /* A revision speaks for lines, so it cannot arrive without them. */
    return held.revision === undefined ? { source: where } : undefined
  }
  const range = held.range as Record<string, unknown>
  const lines = (at: unknown): at is number => typeof at === "number" && Number.isSafeInteger(at) && at >= 1
  if (!lines(range.from) || !lines(range.to) || range.to < range.from) return undefined
  return {
    source: where,
    range: { from: range.from, to: range.to },
    ...(named(held.revision) ? { revision: held.revision } : {}),
  }
}
