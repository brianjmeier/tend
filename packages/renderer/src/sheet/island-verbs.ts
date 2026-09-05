/**
 * What the selection island offers (h4): the base group for any selection
 * — 'N selected' · swatches · S M L · B · Duplicate · Delete — and, for one
 * box, the link verbs by its state: unlinked → Link… (and Delegate… when it
 * has words); linked and standing → Open beside · Relink · Unlink; linked
 * to a session that left → Unlink only, its click a plain select. Arrows,
 * lines, text and paths never link. Pure: shapes and a 'gone' oracle in,
 * a verb list out — the island only prints it.
 */

import type { BoardShape } from "../../../boards/src/board-geometry"
import { isBoxKind } from "../../../boards/src/board-geometry"

export type IslandVerb =
  | "delegate"
  | "link"
  | "open-beside"
  | "relink"
  | "unlink"
  | "duplicate"
  | "delete"

export type IslandModel = {
  /** 'N selected'. */
  readonly count: number
  /** The one box the link verbs act on, when there is exactly one. */
  readonly box: BoardShape | undefined
  readonly verbs: readonly IslandVerb[]
}

const hasWords = (shape: BoardShape): boolean =>
  "text" in shape && typeof shape.text === "string" && shape.text.trim().length > 0

export const islandModelOf = (
  selected: readonly BoardShape[],
  gone: (sessionId: string) => boolean,
): IslandModel => {
  const only = selected.length === 1 ? selected[0] : undefined
  const box = only !== undefined && isBoxKind(only.kind) ? only : undefined
  const verbs: IslandVerb[] = []
  if (box !== undefined) {
    if (box.link === undefined) {
      if (hasWords(box)) verbs.push("delegate")
      verbs.push("link")
    } else if (gone(box.link.session)) {
      verbs.push("unlink")
    } else {
      verbs.push("open-beside", "relink", "unlink")
    }
  }
  verbs.push("duplicate", "delete")
  return { count: selected.length, box, verbs }
}

/** The island's words for its verbs (drawn: 'Delegate…', 'Link…', 'Open
 *  beside', 'Relink', 'Unlink', 'Duplicate', 'Delete'). */
export const ISLAND_WORD: Readonly<Record<IslandVerb, string>> = {
  delegate: "Delegate…",
  link: "Link…",
  "open-beside": "Open beside",
  relink: "Relink",
  unlink: "Unlink",
  duplicate: "Duplicate",
  delete: "Delete",
}
