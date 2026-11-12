import type { IconName, LabelPart } from "../../../kit/src/index"
import { tendiesWords, type GardenSnapshot, type Tab } from "../../../gardens/src/index"
import { HOME_GARDEN_ID } from "../../../protocol/src/garden-tree"
import type { PaletteHistory } from "../../../protocol/src/palette-history"
import { ACTIONS_ONLY, ARCHIVED_ROWS, compareRanked, rankerOf, RECENT_ROWS, type PaletteArchivedSession } from "../shell/palette-index"
import { exactIdentity, labelParts, searchScorer } from "../shell/search-match"

export type GardenPaletteRun =
  | { readonly kind: "open"; readonly tab: Tab }
  | { readonly kind: "new-tendy"; readonly garden: string }
  | { readonly kind: "restore"; readonly tendy: string; readonly name: string }

export type GardenPaletteEntry = {
  readonly id: string
  readonly icon: IconName
  readonly label: string
  readonly labelParts?: readonly LabelPart[]
  readonly sub: string
  readonly identity: readonly string[]
  readonly keywords: readonly string[]
  readonly run: GardenPaletteRun
}

export type GardenPaletteSection = { readonly label: string; readonly rows: readonly GardenPaletteEntry[] }

export type GardenPaletteWorld = {
  readonly snapshot: GardenSnapshot
  readonly garden: string
  readonly history: PaletteHistory
  readonly archived: readonly PaletteArchivedSession[]
  readonly now: number
}

export const gardenName = (snapshot: GardenSnapshot, garden: string): string => snapshot.gardens.find((each) => each.id === garden)?.name ?? "Home"

export const gardenPaletteSections = (rawQuery: string, { snapshot, garden, history, archived, now }: GardenPaletteWorld): readonly GardenPaletteSection[] => {
  const trimmed = rawQuery.trim()
  const actionsOnly = trimmed.startsWith(ACTIONS_ONLY)
  const query = actionsOnly ? trimmed.slice(ACTIONS_ONLY.length).trim() : trimmed
  const score = searchScorer(query)
  const isNamed = exactIdentity(query)
  const rank = rankerOf(history, now, query)
  const held = new Map(snapshot.stations.flatMap((station) => station.sessions.filter((session) => session.unlisted !== true).map((session) => [session.id, { role: station.title, callsign: session.callsign }] as const)))
  const parentName = (parent: GardenSnapshot["gardens"][number]["parent"]): string => (parent.kind === "home" ? "Home" : gardenName(snapshot, parent.id))
  const actions: readonly GardenPaletteEntry[] = [
    { id: "new-tendy", icon: "plus", label: "New Tendy", sub: `in ${gardenName(snapshot, garden)}`, identity: [], keywords: [], run: { kind: "new-tendy", garden } },
    { id: "archive", icon: "archive", label: "Archive", sub: "Restore or delete what was archived", identity: [], keywords: [], run: { kind: "open", tab: { kind: "archive" } } },
  ]
  const listed: readonly GardenPaletteEntry[] = snapshot.gardens.flatMap((each): readonly GardenPaletteEntry[] => {
    const tendy = held.get(each.id)
    if (tendy === undefined) return []
    return [{ id: `tendy-${each.id}`, icon: "leaf", label: each.name, sub: `${tendy.role} · in ${parentName(each.parent)}`, identity: [each.name, tendy.callsign, each.id], keywords: [tendy.callsign], run: { kind: "open", tab: { kind: "tendy", id: each.id, name: each.name } } }]
  })
  const home: GardenPaletteEntry = { id: HOME_GARDEN_ID, icon: "home", label: "Home", sub: tendiesWords(listed.length), identity: ["Home"], keywords: [], run: { kind: "open", tab: { kind: "home" } } }
  const shelved: readonly GardenPaletteEntry[] = archived.map((session) => {
    const label = session.displayName.length > 0 ? session.displayName : session.callsign
    return {
      id: `archived-${session.id}`,
      icon: "archive",
      label,
      sub: "Archived · restore and open",
      identity: [label, session.callsign, session.id],
      keywords: [session.callsign, session.id, ...(session.subtitle === undefined ? [] : [session.subtitle])],
      run: { kind: "restore", tendy: session.id, name: label },
    }
  })
  const named = [home, ...listed, ...shelved].some((row) => isNamed(row.identity))
  const keepNamed = (rows: readonly GardenPaletteEntry[]): readonly GardenPaletteEntry[] => (named ? rows.filter((row) => isNamed(row.identity)) : rows)
  const tendies = keepNamed([home, ...listed])
  const byId = new Map(tendies.map((row) => [row.id, row]))
  const recent = query.length > 0 ? [] : history.rows.flatMap((use) => byId.get(use.row) ?? []).slice(0, RECENT_ROWS)
  const drawnAbove = new Set(recent.map((row) => row.id))
  const section = (label: string, rows: readonly GardenPaletteEntry[], limit: number) => {
    const ranked = rows
      .flatMap((row) => {
        const match = score(row.label, row.sub, row.keywords)
        return match === null ? [] : [{ row, ranked: rank(row.id, match) }]
      })
      .sort((a, b) => compareRanked(a.ranked, b.ranked))
      .slice(0, limit)
    return {
      label,
      rows: ranked.map(({ row, ranked: { match } }) => (match.ranges.length === 0 ? row : { ...row, labelParts: labelParts(row.label, match.ranges) })),
      best: ranked[0]?.ranked,
    }
  }
  const actionRows = section("Actions", actions, actions.length)
  const searched = actionsOnly
    ? [actionRows]
    : [
        actionRows,
        section("Tendies", tendies.filter((row) => !drawnAbove.has(row.id)), tendies.length),
        section("Archived", query.length === 0 ? [] : keepNamed(shelved), ARCHIVED_ROWS),
      ]
  const bestFirst = query.length === 0 ? searched : [...searched].sort((a, b) => (a.best === undefined || b.best === undefined ? 0 : compareRanked(a.best, b.best)))
  return [{ label: "Recent", rows: recent }, ...bestFirst.map(({ label, rows }) => ({ label, rows }))].filter((each) => each.rows.length > 0)
}
