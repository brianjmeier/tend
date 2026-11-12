import type { IconName, LabelPart } from "../../../kit/src/index"
import { tendiesWords, type Act, type Garden } from "../../../gardens/src/index"
import { HOME_GARDEN_ID } from "../../../protocol/src/garden-tree"
import type { PaletteHistory } from "../../../protocol/src/palette-history"
import { archivedRow, rankedSections, type PaletteArchivedSession } from "../shell/palette-index"
import { exactIdentity } from "../shell/search-match"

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

export const gardenPaletteSections = (rawQuery: string, { garden, at, history, archived, now }: GardenPaletteWorld): readonly GardenPaletteSection[] =>
  rankedSections<GardenPaletteEntry>(rawQuery, history, now, (query) => {
    const isNamed = exactIdentity(query)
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
      const row = archivedRow(session)
      return { ...row, run: { kind: "restore", tendy: session.id, name: row.label } }
    })
    const named = [home, ...listed, ...shelved].some((row) => isNamed(row.identity))
    const keepNamed = (rows: readonly GardenPaletteEntry[]): readonly GardenPaletteEntry[] => (named ? rows.filter((row) => isNamed(row.identity)) : rows)
    const tendies = keepNamed([home, ...listed])
    return {
      leading: [],
      recent: tendies,
      actions: [{ label: "Actions", rows: actions, limit: actions.length }],
      rest: [{ label: "Tendies", rows: tendies, limit: tendies.length }],
      archived: keepNamed(shelved),
    }
  })
