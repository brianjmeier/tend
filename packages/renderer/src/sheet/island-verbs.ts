
import type { BoardShape, BoardTarget } from "../../../boards/src/board-geometry"
import { isBoxKind } from "../../../boards/src/board-geometry"
import { isOneGroup } from "../boards/groups"

export type IslandVerb =
  | "delegate"
  | "go"
  | "open-window"
  | "link"
  | "open-beside"
  | "relink"
  | "unlink"
  | "group"
  | "ungroup"
  | "duplicate"
  | "delete"

export type IslandModel = {
  readonly count: number
  readonly box: BoardShape | undefined
  readonly verbs: readonly IslandVerb[]
}

const hasWords = (shape: BoardShape): boolean =>
  "text" in shape && typeof shape.text === "string" && shape.text.trim().length > 0

export const islandModelOf = (
  selected: readonly BoardShape[],
  gone: (sessionId: string) => boolean,
  stale: (to: BoardTarget) => boolean,
): IslandModel => {
  const only = selected.length === 1 ? selected[0] : undefined
  const box = only !== undefined && isBoxKind(only.kind) ? only : undefined
  const verbs: IslandVerb[] = []
  if (box !== undefined) {
    if (box.link === undefined) {
      if (hasWords(box)) verbs.push("delegate")
      verbs.push("link")
    } else if (box.link.to !== undefined) {
      if (stale(box.link.to)) verbs.push("unlink")
      else verbs.push("go", ...(box.link.to.session === undefined ? [] : ["open-window" as const]), "relink", "unlink")
    } else if (gone(box.link.session)) {
      verbs.push("unlink")
    } else {
      verbs.push("open-beside", "relink", "unlink")
    }
  }
  if (selected.length > 1 && !isOneGroup(selected)) verbs.push("group")
  if (selected.some((shape) => shape.group !== undefined)) verbs.push("ungroup")
  verbs.push("duplicate", "delete")
  return { count: selected.length, box, verbs }
}

export const ISLAND_WORD: Readonly<Record<IslandVerb, string>> = {
  delegate: "Delegate…",
  go: "Go",
  "open-window": "Open in window",
  link: "Link…",
  "open-beside": "Open beside",
  relink: "Relink",
  unlink: "Unlink",
  group: "Group",
  ungroup: "Ungroup",
  duplicate: "Duplicate",
  delete: "Delete",
}
