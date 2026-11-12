import type { IconName, LabelPart } from "../../../kit/src/index"
import { tendiesWords, type Act, type Garden } from "../../../gardens/src/index"
import { HOME_GARDEN_ID } from "../../../protocol/src/garden-tree"
import type { PaletteHistory } from "../../../protocol/src/palette-history"
import { ACTIONS_ONLY, ARCHIVED_ROWS, compareRanked, rankerOf, RECENT_ROWS, type PaletteArchivedSession } from "../shell/palette-index"
import { exactIdentity, labelParts, searchScorer } from "../shell/search-match"

export type GardenPaletteRun = Extract<Act, { readonly kind: "open" | "new-tendy" }> | { readonly kind: "restore"; readonly tendy: string; readonly name: string }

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
  readonly garden: Garden
  readonly at: string
  readonly history: PaletteHistory
  readonly archived: readonly PaletteArchivedSession[]
  readonly now: number
}

const hereOf = (garden: Garden, at: string): { readonly id: string; readonly name: string } => {
  const name = garden.nameOf(at)
  return name === undefined ? { id: HOME_GARDEN_ID, name: "Home" } : { id: at, name }
}

export const gardenPaletteSections = (rawQuery: string, { garden, at, history, archived, now }: GardenPaletteWorld): readonly GardenPaletteSection[] => {
  const trimmed = rawQuery.trim()
  const actionsOnly = trimmed.startsWith(ACTIONS_ONLY)
  const query = actionsOnly ? trimmed.slice(ACTIONS_ONLY.length).trim() : trimmed
  const score = searchScorer(query)
  const isNamed = exactIdentity(query)
  const rank = rankerOf(history, now, query)
  const here = hereOf(garden, at)
  const actions: readonly GardenPaletteEntry[] = [
    { id: "new-tendy", icon: "plus", label: "New Tendy", sub: `in ${here.name}`, identity: [], keywords: [], run: { kind: "new-tendy", garden: here.id } },
    { id: "archive", icon: "archive", label: "Archive", sub: "Restore or delete what was archived", identity: [], keywords: [], run: { kind: "open", tab: { kind: "archive" } } },
  ]
  const listed: readonly GardenPaletteEntry[] = garden.tendies.map((tendy) => {
    const { id, displayName: name, callsign } = tendy.session
    return { id: `tendy-${id}`, icon: "leaf", label: name, sub: `${tendy.station.title} · in ${garden.placeOf(tendy)}`, identity: [name, callsign, id], keywords: [callsign], run: { kind: "open", tab: { kind: "tendy", id, name } } }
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
