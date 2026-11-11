import type { IconName, LabelPart } from "../../../kit/src/index"
import type { GardenSnapshot, Tab } from "../../../gardens/src/index"
import { HOME_GARDEN_ID } from "../../../protocol/src/garden-tree"
import { compareMatches, labelParts, searchScorer } from "../shell/search-match"

export type GardenPaletteRun = { readonly kind: "open"; readonly tab: Tab } | { readonly kind: "new-tendy"; readonly garden: string }

export type GardenPaletteEntry = {
  readonly id: string
  readonly icon: IconName
  readonly label: string
  readonly labelParts?: readonly LabelPart[]
  readonly sub: string
  readonly run: GardenPaletteRun
}

export type GardenPaletteSection = { readonly label: string; readonly rows: readonly GardenPaletteEntry[] }

export const gardenName = (snapshot: GardenSnapshot, garden: string): string => snapshot.gardens.find((each) => each.id === garden)?.name ?? "Home"

export const gardenPaletteSections = (query: string, snapshot: GardenSnapshot, garden: string): readonly GardenPaletteSection[] => {
  const score = searchScorer(query)
  const held = new Map(snapshot.stations.flatMap((station) => station.sessions.filter((session) => session.unlisted !== true).map((session) => [session.id, station.title] as const)))
  const parentName = (parent: GardenSnapshot["gardens"][number]["parent"]): string => (parent.kind === "home" ? "Home" : gardenName(snapshot, parent.id))
  const actions: readonly GardenPaletteEntry[] = [{ id: "new-tendy", icon: "plus", label: "New Tendy", sub: `in ${gardenName(snapshot, garden)}`, run: { kind: "new-tendy", garden } }]
  const listed: readonly GardenPaletteEntry[] = snapshot.gardens.flatMap((each): readonly GardenPaletteEntry[] => {
    const role = held.get(each.id)
    if (role === undefined) return []
    return [{ id: `tendy-${each.id}`, icon: "leaf", label: each.name, sub: `${role} · in ${parentName(each.parent)}`, run: { kind: "open", tab: { kind: "tendy", id: each.id, name: each.name } } }]
  })
  const tendies: readonly GardenPaletteEntry[] = [
    { id: HOME_GARDEN_ID, icon: "home", label: "Home", sub: `${listed.length} ${listed.length === 1 ? "Tendy" : "Tendies"}`, run: { kind: "open", tab: { kind: "home" } } },
    ...listed,
  ]
  const found = (rows: readonly GardenPaletteEntry[]): readonly GardenPaletteEntry[] =>
    rows
      .flatMap((row) => {
        const match = score(row.label, row.sub)
        return match === null ? [] : [{ row, match }]
      })
      .sort((a, b) => compareMatches(a.match, b.match))
      .map(({ row, match }) => (match.ranges.length === 0 ? row : { ...row, labelParts: labelParts(row.label, match.ranges) }))
  return [
    { label: "Actions", rows: found(actions) },
    { label: "Tendies", rows: found(tendies) },
  ].filter((section) => section.rows.length > 0)
}
