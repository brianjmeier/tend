import { ageOf } from "../../kit/src/age"
import { STATE_WORD } from "../../kit/src/primitives"
import type { TendBoardMachinePin, TendBoardSession, TendBoardSnapshot, TendBoardStation } from "../../protocol/src/client"
import type { GardenBoard, Proposer } from "../../protocol/src/garden-board"
import { HOME_GARDEN_ID, HOME_MACHINE, nestTendies, type WireHomeGarden } from "../../protocol/src/garden-tree"
import { listedSessions } from "../../protocol/src/listed-sessions"
import { isRecord } from "../../protocol/src/wire-vocabulary"
import { own } from "../../protocol/src/garden-starter-boards"
import { SHAPES, sourceKey, type BoardEdit, type Region, type Template } from "../../protocol/src/garden-template"
import {
  tabKey,
  type Ask,
  type Board,
  type Choice,
  type FloatingTendy,
  type Layout,
  type Moves,
  type Palette,
  type ProposalView,
  type RunningItem,
  type Scarf,
  type SourceView,
  type Sources,
  type Tab,
  type Talk,
  type TendyHeaderView,
  type TendyRowView,
  type TendyState,
} from "./views"

export type GardenSession = TendBoardSession & { readonly board: GardenBoard }

export type GardenStation = Omit<TendBoardStation, "sessions"> & { readonly childRoles: readonly string[]; readonly sessions: readonly GardenSession[] }

export type GardenSnapshot = {
  readonly homeGarden: WireHomeGarden
  readonly stations: readonly GardenStation[]
  readonly machinePins: readonly TendBoardMachinePin[]
}

const isGardenStation = (station: TendBoardStation): station is GardenStation =>
  station.childRoles !== undefined && station.sessions.every((session) => session.board !== undefined)

export const gardenSnapshotOf = (snapshot: TendBoardSnapshot): GardenSnapshot | null => {
  const { homeGarden, stations } = snapshot
  if (homeGarden === undefined || !stations.every(isGardenStation)) return null
  return { homeGarden, stations, machinePins: snapshot.machinePins ?? [] }
}

export type Tendy = { readonly session: GardenSession; readonly station: GardenStation; readonly parent: string }

export type Garden = {
  readonly tendies: readonly Tendy[]
  readonly tendy: (id: string) => Tendy | undefined
  readonly nameOf: (garden: string) => string | undefined
  readonly placeOf: (tendy: Tendy) => string
  readonly childrenOf: (garden: string) => readonly Tendy[]
  readonly rolesOffered: (garden: string) => readonly Choice[]
}

const homeMachineFirst = (left: string, right: string): number => {
  if (left === right) return 0
  if (left === HOME_MACHINE) return -1
  if (right === HOME_MACHINE) return 1
  return left.localeCompare(right)
}

const HOME_NAME = "Home"

const choiceOf = (station: TendBoardStation): Choice => ({ value: station.id, label: station.title })

const stationsOffered = (stations: readonly GardenStation[], tendy: (id: string) => Tendy | undefined, garden: string): readonly GardenStation[] => {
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

export const gardenOf = (snapshot: Pick<GardenSnapshot, "stations">): Garden => {
  const held = snapshot.stations
    .flatMap((station) => listedSessions(station.sessions).map((session) => ({ id: session.id, parentId: session.parentId, session, station })))
    .sort((left, right) => homeMachineFirst(left.session.machine, right.session.machine))
  const tendies: readonly Tendy[] = nestTendies(held).map(({ node: { session, station }, parent }) => ({ session, station, parent: parent ?? HOME_GARDEN_ID }))
  const byId = new Map(tendies.map((each) => [each.session.id, each]))
  const children = grouped(tendies, (each) => [each.parent])
  const tendy = (id: string): Tendy | undefined => byId.get(id)
  const nameOf = (garden: string): string | undefined => (garden === HOME_GARDEN_ID ? HOME_NAME : tendy(garden)?.session.displayName)
  return {
    tendies,
    tendy,
    nameOf,
    placeOf: (each) => nameOf(each.parent) ?? HOME_NAME,
    childrenOf: (garden) => children.get(garden) ?? [],
    rolesOffered: (garden) => stationsOffered(snapshot.stations, tendy, garden).filter((station) => station.agent !== undefined).map(choiceOf),
  }
}

export const tendiesOf = (snapshot: Pick<GardenSnapshot, "stations">) =>
  gardenOf(snapshot).tendies.map(({ session, station, parent }) => ({ id: session.id, parent, machine: session.machine, board: session.board, roles: station.childRoles }))

const ROLE_PALETTES: readonly Palette[] = ["station-1", "station-2", "station-3", "station-4", "station-5", "station-6"]

const paletteOf = (role: string): Palette => ROLE_PALETTES[[...role].reduce((sum, letter) => (sum * 31 + letter.charCodeAt(0)) % 7919, 0) % ROLE_PALETTES.length]!

const scarfOf = (station: TendBoardStation): Scarf => ({ label: station.title, palette: paletteOf(station.id) })

export const tendiesWords = (count: number): string => (count === 1 ? "1 Tendy" : `${count} Tendies`)

const isWords = (words: string | undefined): words is string => words !== undefined && words !== ""

const lineOf = (session: TendBoardSession): string =>
  [session.conversation?.question, session.conversation?.statusLine, session.subtitle].find(isWords) ?? ""

const isAsking = (session: TendBoardSession): boolean => {
  const conversation = session.conversation
  return conversation !== undefined && (conversation.question !== undefined || conversation.ask !== undefined || conversation.asks.waiting > 0)
}

const isWorking = (session: TendBoardSession): boolean => session.conversation?.status === "running" || session.conversation?.status === "compacting"

const stateOf = (session: TendBoardSession): TendyState => {
  if (isAsking(session)) return "needs"
  return isWorking(session) ? "working" : "idle"
}

const LETTERS = ["A", "B", "C", "D", "E", "F"] as const

const layoutOf = (board: GardenBoard): Layout => (board.proposals.length === 0 ? { kind: "locked" } : { kind: "changes", count: board.proposals.length })

const editedRegion = (edit: BoardEdit): string => (edit.kind === "add" ? edit.region.id : edit.region)

const drawnRegions = (regions: readonly Region[], edit: BoardEdit): readonly Region[] => {
  if (edit.kind === "add") return [...regions.filter((region) => region.id !== edit.region.id), edit.region]
  if (edit.kind === "move") return regions.map((region) => (region.id === edit.region ? { ...region, area: edit.area } : region))
  return regions
}

const HOME_CHOICE: Choice = { value: HOME_GARDEN_ID, label: HOME_NAME }

const isFed = (value: unknown): value is SourceView => isRecord(value) && (SHAPES as readonly unknown[]).includes(value.shape) && isRecord(value.view)

const feedsOf = (station: TendBoardStation): readonly (readonly [string, SourceView])[] => {
  const draw = station.draw
  if (!isRecord(draw) || !isRecord(draw.sources)) return []
  return Object.entries(draw.sources).flatMap(([name, fed]) => (isFed(fed) ? [[`${station.id}.${name}`, fed] as const] : []))
}

export const boardsOf = (garden: Garden, snapshot: GardenSnapshot, now: number): ((tab: Tab) => Board | null) => {
  const { tendies, tendy: tendyOf, childrenOf } = garden
  const offering = grouped(tendies, (each) => each.station.childRoles)
  const descendantsOf = (id: string): readonly Tendy[] => childrenOf(id).flatMap((child) => [child, ...descendantsOf(child.session.id)])
  const machineOf = (machine: string): string | null =>
    machine === HOME_MACHINE ? null : snapshot.machinePins.find((pin) => pin.machineId === machine)?.pinned ?? machine
  const homeTendy = snapshot.homeGarden.tendy.kind === "tendy" ? tendyOf(snapshot.homeGarden.tendy.id) : undefined

  const movesOf = (tendy: Tendy): Moves => {
    const parent = tendy.parent
    const inside = new Set([tendy.session.id, ...descendantsOf(tendy.session.id).map((member) => member.session.id)])
    return {
      role: tendy.station.id,
      roles: stationsOffered(snapshot.stations, tendyOf, parent).map(choiceOf),
      parent,
      parents: [
        HOME_CHOICE,
        ...(offering.get(tendy.station.id) ?? []).filter((other) => !inside.has(other.session.id)).map((other) => ({ value: other.session.id, label: other.session.displayName })),
      ],
    }
  }

  const rowOf = (tendy: Tendy): TendyRowView => ({
    id: tendy.session.id,
    name: tendy.session.displayName,
    role: scarfOf(tendy.station),
    line: lineOf(tendy.session),
    age: ageOf(tendy.session.lastActiveAt ?? tendy.session.createdAt, now),
    state: stateOf(tendy.session),
    machine: machineOf(tendy.session.machine),
    moves: movesOf(tendy),
    started: childrenOf(tendy.session.id).map(rowOf),
  })

  const askOf = (tendy: Tendy): readonly Ask[] => {
    const question = tendy.session.conversation?.question
    if (question === undefined) return []
    return [
      {
        id: tendy.session.id,
        who: { id: tendy.session.id, name: tendy.session.displayName, role: scarfOf(tendy.station), garden: garden.placeOf(tendy) },
        at: ageOf(tendy.session.lastActiveAt ?? tendy.session.createdAt, now),
        question,
        options: (tendy.session.conversation?.ask?.options ?? []).slice(0, LETTERS.length).map((option, index) => ({ key: LETTERS[index]!, label: option.label })),
      },
    ]
  }

  const running: readonly RunningItem[] = snapshot.stations.map((station) => ({
    name: station.title,
    line: station.frame?.detail ?? tendiesWords(station.sessions.length),
    tone: station.frame === null ? "plain" : "warn",
  }))

  const proposerOf = (by: Proposer): string => {
    if (by.kind === "person") return "you"
    if (by.kind === "tendy") return tendyOf(by.sessionId)?.session.displayName ?? by.sessionId
    return snapshot.stations.find((station) => station.id === by.role)?.title ?? by.role
  }

  const feeds = new Map(snapshot.stations.flatMap(feedsOf))
  const fedFor = (template: Template): Sources =>
    Object.fromEntries(template.regions.flatMap((region) => {
      const fed = feeds.get(region.source.name)
      return fed === undefined ? [] : [[sourceKey(region.source), fed] as const]
    }))

  const drawnOf = (board: GardenBoard): { readonly template: Template; readonly proposals: readonly ProposalView[] } => ({
    template: { ...board.template, regions: board.proposals.reduce((regions, proposal) => drawnRegions(regions, proposal.edit), board.template.regions) },
    proposals: board.proposals.map((proposal) => ({ id: proposal.id, region: editedRegion(proposal.edit), change: proposal.edit.kind, by: proposerOf(proposal.by) })),
  })

  const surfacesOf = (tendy: Tendy | undefined): readonly (readonly [string, () => SourceView])[] => {
    if (tendy === undefined) return []
    const view = { tendy: tendy.session.id }
    return [
      [sourceKey(own("garden.conversation")), () => ({ shape: "conversation", view })],
      [sourceKey(own("garden.canvas")), () => ({ shape: "canvas", view })],
    ]
  }

  const sourcesOf = (template: Template, id: string, header: TendyHeaderView, members: readonly Tendy[], tendy: Tendy | undefined): Sources => {
    const core = new Map<string, () => SourceView>([
      [sourceKey(own("garden.tendy")), () => ({ shape: "tendy", view: header })],
      [sourceKey(own("garden.tendies")), () => ({ shape: "tendies", view: { tendies: childrenOf(id).map(rowOf) } })],
      [sourceKey(own("garden.asks")), () => ({ shape: "asks", view: { asks: members.flatMap(askOf) } })],
      [sourceKey(own("garden.running")), () => ({ shape: "running", view: { items: running } })],
      ...surfacesOf(tendy),
    ])
    return Object.fromEntries(template.regions.flatMap((region) => {
      const key = sourceKey(region.source)
      const draw = core.get(key)
      return draw === undefined ? [] : [[key, draw()] as const]
    }))
  }

  const floatingOf = (sources: Sources, name: string, palette: Palette, asking: number, talk: Talk): FloatingTendy | null => {
    if (Object.values(sources).some((source) => source.shape === "conversation" || source.shape === "canvas")) return null
    return { name, palette, bubble: asking === 0 ? null : `${asking} ${asking === 1 ? "ask waits" : "asks wait"} on you.`, talk }
  }
  const homeTalk: Talk =
    homeTendy === undefined
      ? { kind: "choose", tendies: tendies.map((each) => ({ value: each.session.id, label: each.session.displayName })) }
      : { kind: "tendy", tendy: homeTendy.session.id }

  const homeBoard = (): Board => {
    const header: TendyHeaderView = {
      garden: HOME_GARDEN_ID,
      name: HOME_NAME,
      palette: "home",
      role: null,
      facts: [tendiesWords(tendies.length)],
      said: homeTendy === undefined ? "" : lineOf(homeTendy.session),
      layout: layoutOf(snapshot.homeGarden.board),
      canStart: garden.rolesOffered(HOME_GARDEN_ID).length > 0,
    }
    const drawn = drawnOf(snapshot.homeGarden.board)
    const sources = { ...fedFor(drawn.template), ...sourcesOf(drawn.template, HOME_GARDEN_ID, header, tendies, homeTendy) }
    return {
      garden: HOME_GARDEN_ID,
      name: HOME_NAME,
      ...drawn,
      sources,
      tendy: floatingOf(sources, homeTendy?.session.displayName ?? HOME_NAME, "home", tendies.filter((tendy) => isAsking(tendy.session)).length, homeTalk),
    }
  }

  const tendyBoard = (tendy: Tendy): Board => {
    const id = tendy.session.id
    const name = tendy.session.displayName
    const machine = machineOf(tendy.session.machine)
    const members = [tendy, ...descendantsOf(id)]
    const started = members.length - 1
    const header: TendyHeaderView = {
      garden: id,
      name,
      palette: paletteOf(tendy.station.id),
      role: tendy.station.title,
      facts: [STATE_WORD[stateOf(tendy.session)], `in ${garden.placeOf(tendy)}`, machine === null ? "" : `on ${machine}`, started === 0 ? "" : tendiesWords(started)].filter(isWords),
      said: lineOf(tendy.session),
      layout: layoutOf(tendy.session.board),
      canStart: garden.rolesOffered(id).length > 0,
    }
    const asking = members.filter((member) => isAsking(member.session)).length
    const drawn = drawnOf(tendy.session.board)
    const sources = { ...fedFor(drawn.template), ...sourcesOf(drawn.template, id, header, members, tendy) }
    return { garden: id, name, ...drawn, sources, tendy: floatingOf(sources, name, header.palette, asking, { kind: "tendy", tendy: id }) }
  }

  const boardOf = (tab: Tab): Board | null => {
    if (tab.kind === "home") return homeBoard()
    if (tab.kind === "archive") return null
    const tendy = tendyOf(tab.id)
    return tendy === undefined ? null : tendyBoard(tendy)
  }

  const built = new Map<string, Board | null>()
  return (tab) => {
    const key = tabKey(tab)
    const held = built.get(key)
    if (held !== undefined) return held
    const board = boardOf(tab)
    built.set(key, board)
    return board
  }
}

export type Answer = { readonly session: string; readonly request: string; readonly value: string }

export const answerOf = (garden: Garden, ask: string, key: string): Answer | null => {
  const session = garden.tendy(ask)?.session
  const pending = session?.conversation?.ask
  const option = pending?.options?.[LETTERS.indexOf(key as (typeof LETTERS)[number])]
  if (session === undefined || pending === undefined || option === undefined) return null
  return { session: session.id, request: pending.requestId, value: option.value }
}
