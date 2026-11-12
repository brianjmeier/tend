import type { TendBoardMachinePin, TendBoardSession, TendBoardSnapshot, TendBoardStation } from "../../protocol/src/client"
import { HOME_GARDEN_ID, HOME_MACHINE, type WireHomeGarden } from "../../protocol/src/garden-home"
import { nestTendies } from "../../protocol/src/garden-tree"
import { listedSessions } from "../../protocol/src/listed-sessions"

export type Choice = { readonly value: string; readonly label: string }

export type Palette = "station-1" | "station-2" | "station-3" | "station-4" | "station-5" | "station-6" | "home"

export type Tendy = { readonly session: TendBoardSession; readonly station: TendBoardStation; readonly parent: string }

export type Garden = {
  readonly home: WireHomeGarden
  readonly stations: readonly TendBoardStation[]
  readonly pins: readonly TendBoardMachinePin[]
  readonly tendies: readonly Tendy[]
  readonly tendy: (id: string) => Tendy | undefined
  readonly nameOf: (garden: string) => string | undefined
  readonly placeOf: (tendy: Tendy) => string
  readonly childrenOf: (garden: string) => readonly Tendy[]
  readonly offering: (role: string) => readonly Tendy[]
  readonly rolesIn: (garden: string) => readonly Choice[]
  readonly rolesOffered: (garden: string) => readonly Choice[]
}

export const HOME_NAME = "Home"

const homeMachineFirst = (left: string, right: string): number => {
  if (left === right) return 0
  if (left === HOME_MACHINE) return -1
  if (right === HOME_MACHINE) return 1
  return left.localeCompare(right)
}

const choiceOf = (station: TendBoardStation): Choice => ({ value: station.id, label: station.title })

const stationsIn = (stations: readonly TendBoardStation[], tendy: (id: string) => Tendy | undefined, garden: string): readonly TendBoardStation[] => {
  const roles = stations.filter((station) => station.ownerSessionId === undefined)
  if (garden === HOME_GARDEN_ID) return roles
  const offered = tendy(garden)?.station.childRoles ?? []
  return roles.filter((station) => offered.includes(station.id))
}

const grouped = <Key>(tendies: readonly Tendy[], keysOf: (tendy: Tendy) => readonly Key[]): ReadonlyMap<Key, readonly Tendy[]> => {
  const groups = new Map<Key, Tendy[]>()
  tendies.forEach((tendy) =>
    keysOf(tendy).forEach((key) => {
      const group = groups.get(key)
      if (group === undefined) groups.set(key, [tendy])
      else group.push(tendy)
    }),
  )
  return groups
}

export const gardenOf = (snapshot: TendBoardSnapshot): Garden => {
  const { homeGarden, stations } = snapshot
  const held = stations
    .flatMap((station) => listedSessions(station.sessions).map((session) => ({ id: session.id, parentId: session.parentId, session, station })))
    .sort((left, right) => homeMachineFirst(left.session.machine, right.session.machine))
  const tendies: readonly Tendy[] = nestTendies(held).map(({ node: { session, station }, parent }) => ({ session, station, parent: parent ?? HOME_GARDEN_ID }))
  const byId = new Map(tendies.map((each) => [each.session.id, each]))
  const children = grouped(tendies, (each) => [each.parent])
  const offering = grouped(tendies, (each) => each.station.childRoles)
  const tendy = (id: string): Tendy | undefined => byId.get(id)
  const nameOf = (garden: string): string | undefined => (garden === HOME_GARDEN_ID ? HOME_NAME : tendy(garden)?.session.displayName)
  return {
    home: homeGarden,
    stations,
    pins: snapshot.machinePins ?? [],
    tendies,
    tendy,
    nameOf,
    placeOf: (each) => nameOf(each.parent) ?? HOME_NAME,
    childrenOf: (garden) => children.get(garden) ?? [],
    offering: (role) => offering.get(role) ?? [],
    rolesIn: (garden) => stationsIn(stations, tendy, garden).map(choiceOf),
    rolesOffered: (garden) => stationsIn(stations, tendy, garden).filter((station) => station.agent !== undefined).map(choiceOf),
  }
}

const ROLE_PALETTES: readonly Palette[] = ["station-1", "station-2", "station-3", "station-4", "station-5", "station-6"]

export const paletteOf = (role: string): Palette => ROLE_PALETTES[[...role].reduce((sum, letter) => (sum * 31 + letter.charCodeAt(0)) % 7919, 0) % ROLE_PALETTES.length]!

export const tendiesWords = (count: number): string => (count === 1 ? "1 Tendy" : `${count} Tendies`)

export const LETTERS = ["A", "B", "C", "D", "E", "F"] as const

type Answer = { readonly session: string; readonly request: string; readonly value: string }

export const answerOf = (garden: Garden, ask: string, key: string): Answer | null => {
  const session = garden.tendy(ask)?.session
  const pending = session?.conversation?.ask
  const option = pending?.options?.[LETTERS.indexOf(key as (typeof LETTERS)[number])]
  if (session === undefined || pending === undefined || option === undefined) return null
  return { session: session.id, request: pending.requestId, value: option.value }
}
