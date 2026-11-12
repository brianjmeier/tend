
import type { BoardHolder } from "../../../boards/src/board-holder"
import { ICONS, STATE_WORD, type IconName, type LifeState } from "../../../kit/src/index"
import type {
  TendBoardStation,
  TendBoardMachinePin,
  TendBoardSession,
  TendStationAction,
} from "../../../protocol/src/client"
import type { StationPresentation } from "../../../protocol/src/presentation"
import { ownerSessionIdOf } from "../stations/owned-station"
import type { ViewFailureReport } from "../stations/view-failures"
import { ageOf, childrenIndexOf } from "../sessions/subagents"
import { listedSessions, listedStations } from "../../../protocol/src/listed-sessions"
import { applyCardOrder } from "./card-order"
import { deskTab, pageTab, rowTargetTab, sessionDeskTab } from "./tab-id"
import { isMachineAway } from "./machine-reach"

export const SIDEBAR_ROW_BUDGET = 6
export const PHONE_SIDEBAR_ROW_BUDGET = 4

export type SidebarRowState = LifeState | "idle"

export type SidebarRowModel = {
  readonly tab: string
  readonly name: string
  readonly subtitle?: string
  readonly state: SidebarRowState
  readonly age?: string
  readonly title?: string
  readonly sessionId?: string
  readonly glyph?: "shapes" | "external"
  readonly children?: readonly SidebarRowModel[]
}

export type SidebarGroupModel = {
  readonly id: string
  readonly label: string
  readonly rows: readonly SidebarRowModel[]
}

export type MachineReachModel = {
  readonly machine: string | null
  readonly frame: NonNullable<TendBoardStation["frame"]>
}

export type SidebarSectionModel = {
  readonly stationId: string
  readonly title: string
  readonly icon: IconName
  readonly machine?: string
  readonly count: number
  readonly needsYou: number
  readonly rows: readonly SidebarRowModel[]
  readonly groups?: readonly SidebarGroupModel[]
  readonly hidden: number
  readonly add: boolean
  readonly frame: TendBoardStation["frame"]
  readonly reach: MachineReachModel | null
  readonly checksOffSince: string | null
  readonly cue?: { readonly state: "broken"; readonly word: string; readonly sentence: string }
  readonly open: boolean
  readonly expanded: boolean
}

export { sessionState } from "../sessions/session-state"
import { sessionState } from "../sessions/session-state"

export const stateWord = (state: SidebarRowState): string => STATE_WORD[state]

const STATE_RANK: Readonly<Record<SidebarRowState, number>> = {
  needs: 0,
  working: 1,
  stopping: 1,
  settled: 1,
  queued: 1,
  returned: 1,
  broken: 1,
  lost: 1,
  resting: 2,
  gone: 2,
  idle: 2,
}

const rankOf = (row: SidebarRowModel): number => {
  const hasSession = (row.children ?? []).some((child) => child.sessionId !== undefined)
  return hasSession ? Math.min(STATE_RANK[row.state], STATE_RANK.working) : STATE_RANK[row.state]
}

export const stationIcon = (station: Pick<TendBoardStation, "id" | "title" | "icon" | "presentation">): IconName => {
  if (station.presentation?.icon !== undefined) return station.presentation.icon
  if (station.icon !== undefined && Object.hasOwn(ICONS, station.icon)) return station.icon as IconName
  return "leaf"
}

export type InsideChild = {
  readonly sessionId: string | null
  readonly session?: TendBoardSession
}

export const insideOf = (
  station: Pick<TendBoardStation, "presentation" | "sessions">,
  parentSessionId: string,
): readonly InsideChild[] => {
  const tree = childrenIndexOf(station.presentation, station.sessions)
  const known = new Set(station.sessions.map((session) => session.id))
  const seated: InsideChild[] = station.sessions.flatMap((session) => {
    const child = tree.get(session.id)
    return child !== undefined && child.live && child.parent === parentSessionId && child.parent !== session.id && known.has(child.parent)
      ? [{ sessionId: session.id, session }]
      : []
  })
  const waiting: InsideChild[] = (station.presentation?.relatedSessions ?? []).flatMap((related) =>
    related.parent === parentSessionId && related.live && related.parent !== related.sessionId && (related.sessionId === null || !known.has(related.sessionId))
      ? [{ sessionId: related.sessionId }]
      : [],
  )
  return [...seated, ...waiting]
}

export const insideChildrenOf = (
  station: Pick<TendBoardStation, "presentation" | "sessions">,
  parentSessionId: string,
): readonly TendBoardSession[] =>
  insideOf(station, parentSessionId).flatMap((child) => (child.session === undefined ? [] : [child.session]))

export const primaryActionOf = (station: Pick<TendBoardStation, "actions">): TendStationAction | undefined =>
  station.actions?.find((action) => action.primary === true)

export const addVerbOf = (station: Pick<TendBoardStation, "id" | "title" | "icon" | "actions">): string => {
  const primary = primaryActionOf(station)
  if (primary !== undefined) return primary.title
  return "New session…"
}


export const sidebarSections = ({
  stations,
  machinePins,
  folded,
  expanded,
  activeTab,
  isInWindow,
  budget,
  order,
  now,
  viewFailures,
}: {
  readonly stations: readonly TendBoardStation[]
  readonly machinePins: ReadonlyMap<string, TendBoardMachinePin>
  readonly folded: ReadonlySet<string>
  readonly expanded: ReadonlySet<string>
  readonly activeTab: string | null
  readonly isInWindow: (holder: BoardHolder) => boolean
  readonly budget: number
  readonly order: readonly string[]
  readonly now: number
  readonly viewFailures: ReadonlyMap<string, ViewFailureReport>
}): readonly SidebarSectionModel[] => {
  const held = new Map(stations.map((station) => [station.id, station.sessions.length - listedSessions(station.sessions).length]))
  const listed = listedStations(stations)
  const homes = listed.filter((station) => ownerSessionIdOf(station) === undefined).map((station) => homeOf(station, now, isInWindow, listed))
  const landings = landingsOf(homes, now)
  const drawnElsewhere = new Set(landings.keys())
  const placed = new Set(homes.flatMap((home) => home.authoredRows.flatMap((row) => (row.stationId === undefined ? [] : [row.stationId]))))
  const ownedOf = ownedRowsOf(listed, placed)
  const arrivalsOf = (tab: string): readonly SidebarRowModel[] =>
    [...landings.values()]
      .filter((landing) => landing.tab === tab)
      .map((landing) => landing.home.nestedRowOf(landing.session, drawnElsewhere, arrivalsOf))
  const sections = homes
    .map((home) => sectionOf(home, { folded, expanded, activeTab, budget, machinePins, viewFailures, arrivalsOf, drawnElsewhere, ownedOf }))
    .map((section) => ({ ...section, count: section.count + (held.get(section.stationId) ?? 0) }))
  return oneReachPerMachine(applyCardOrder(sections, (section) => section.stationId, order))
}

const oneReachPerMachine = (sections: readonly SidebarSectionModel[]): readonly SidebarSectionModel[] => {
  const told = new Set<string | null>()
  return sections.map((section) => {
    if (section.frame === null || !isMachineAway(section)) return section
    const machine = section.machine ?? null
    const first = !told.has(machine)
    told.add(machine)
    return { ...section, frame: null, reach: first ? { machine, frame: section.frame } : null }
  })
}


type OwnedOf = ReadonlyMap<string, readonly SidebarRowModel[]>

const OWNED_STATE_ORDER: readonly LifeState[] = ["needs", "broken", "lost", "working", "queued", "settled", "returned", "resting", "gone"]

export const ownedStateOf = (station: Pick<TendBoardStation, "sessions">): SidebarRowState => {
  const states = new Set(station.sessions.map(sessionState))
  return OWNED_STATE_ORDER.find((state) => states.has(state)) ?? "idle"
}

export const ownedRowOf = (station: Pick<TendBoardStation, "id" | "title" | "sessions">): SidebarRowModel => {
  const state = ownedStateOf(station)
  return { tab: pageTab(station.id), name: `${stateWord(state)} · ${station.title}`, state }
}

const ownedRowsOf = (stations: readonly TendBoardStation[], placed: ReadonlySet<string>): OwnedOf => {
  const byOwner = new Map<string, SidebarRowModel[]>()
  for (const station of stations) {
    const owner = ownerSessionIdOf(station)
    if (owner === undefined || placed.has(station.id)) continue
    byOwner.set(owner, [...(byOwner.get(owner) ?? []), ownedRowOf(station)])
  }
  return byOwner
}

const withOwned = (rows: readonly SidebarRowModel[], ownedOf: OwnedOf): readonly SidebarRowModel[] => {
  if (ownedOf.size === 0) return rows
  return rows.map((row) => {
    const children = [...withOwned(row.children ?? [], ownedOf), ...(row.sessionId === undefined ? [] : ownedOf.get(row.sessionId) ?? [])]
    return children.length === 0 ? row : { ...row, children }
  })
}


const genericFacts = (row: SidebarRowModel): Pick<SidebarRowModel, "age" | "title" | "glyph"> => ({
  ...(row.age === undefined ? {} : { age: row.age }),
  ...(row.title === undefined ? {} : { title: row.title }),
  ...(row.glyph === undefined ? {} : { glyph: row.glyph }),
})

type AuthoredRow = SidebarRowModel & {
  readonly id: string
  readonly parent?: string
  readonly stationId?: string
  readonly foreign: boolean
}

type Home = {
  readonly station: TendBoardStation
  readonly navigation: StationPresentation["navigation"]
  readonly rowOf: (session: TendBoardSession) => SidebarRowModel
  readonly isChild: (session: TendBoardSession) => boolean
  readonly authoredRows: readonly AuthoredRow[]
  readonly authoredParent: (row: AuthoredRow) => string | undefined
  readonly isTop: (row: AuthoredRow) => boolean
  readonly nestedRowOf: (session: TendBoardSession, drawnElsewhere: ReadonlySet<string>, arrivalsOf: ArrivalsOf) => SidebarRowModel
  readonly nestAuthored: (row: AuthoredRow, drawnElsewhere: ReadonlySet<string>, arrivalsOf: ArrivalsOf) => SidebarRowModel
}

type ArrivalsOf = (tab: string) => readonly SidebarRowModel[]

const RESTING_LEAVES_AFTER = 24 * 60 * 60 * 1000

const lastActivityOf = (session: TendBoardSession): string | undefined => session.lastActiveAt ?? session.createdAt

const isStale = (session: TendBoardSession, now: number): boolean => {
  const last = lastActivityOf(session)
  return sessionState(session) === "resting" && last !== undefined && now - Date.parse(last) > RESTING_LEAVES_AFTER
}

const homeOf = (
  station: TendBoardStation,
  clock: number,
  isInWindow: (holder: BoardHolder) => boolean,
  everyStation: readonly TendBoardStation[],
): Home => {
    const navigation = station.presentation?.navigation
    const tree = childrenIndexOf(station.presentation, station.sessions)
    const known = new Set(station.sessions.map((session) => session.id))
    const glyphOf = (session: TendBoardSession): "external" | "shapes" => (isInWindow({ session: session.id }) ? "external" : "shapes")
    const rowOf = (session: TendBoardSession): SidebarRowModel => ({
      tab: sessionDeskTab(station.id, session.id),
      name: session.displayName.length > 0 ? session.displayName : session.id,
      ...(session.subtitle === undefined ? {} : { subtitle: session.subtitle }),
      state: sessionState(session),
      sessionId: session.id,
      ...(lastActivityOf(session) === undefined ? {} : { age: ageOf(lastActivityOf(session), clock) }),
      title: [
        session.callsign,
        ...(session.createdAt === undefined ? [] : [`since ${ageOf(session.createdAt, clock)}`]),
        ...(session.createdAt === undefined || session.lastActiveAt === undefined ? [] : [`active ${ageOf(session.lastActiveAt, clock)} ago`]),
      ].join(" · "),
      ...(session.conversation?.boards !== undefined && Object.keys(session.conversation.boards).length > 0
        ? { glyph: glyphOf(session) }
        : {}),
    })
    const isChild = (session: TendBoardSession): boolean => {
      const parent = tree.get(session.id)?.parent
      return parent !== undefined && parent !== session.id && known.has(parent)
    }
    const placedStationOf = (id: string | undefined): TendBoardStation | undefined =>
      id === undefined ? undefined : everyStation.find((candidate) => candidate.id === id && ownerSessionIdOf(candidate) !== undefined)
    const authoredRows: AuthoredRow[] = (navigation?.rows ?? []).map((row) => {
      const sessionId = "session" in row.target ? row.target.session : row.sessionId
      const represented = sessionId === undefined ? undefined : station.sessions.find((session) => session.id === sessionId)
      const targetSession = "session" in row.target ? represented : undefined
      const placedStation = placedStationOf(row.stationId)
      const generic = represented === undefined ? {} : genericFacts(rowOf(represented))
      return {
      ...generic,
      id: row.id,
      tab: rowTargetTab(station.id, row.target),
      name: row.title,
      ...(row.subtitle !== undefined
        ? { subtitle: row.subtitle }
        : targetSession?.subtitle === undefined ? {} : { subtitle: targetSession.subtitle }),
      state: placedStation === undefined ? row.state ?? "settled" : ownedStateOf(placedStation),
      ...(sessionId === undefined ? {} : { sessionId }),
      ...(row.parent === undefined ? {} : { parent: row.parent }),
      ...(row.stationId === undefined ? {} : { stationId: row.stationId }),
      foreign: "station" in row.target && row.target.station !== station.id,
      }
    })
    const authoredIds = new Set(authoredRows.flatMap(row => row.sessionId === undefined ? [] : [row.sessionId]))
    const rowIds = new Set(authoredRows.map((row) => row.id))
    const placedParentOf = (row: AuthoredRow): string | undefined => (row.parent !== undefined && rowIds.has(row.parent) && row.parent !== row.id ? row.parent : undefined)
    const authoredParent = (row: AuthoredRow): string | undefined => {
      if (row.sessionId === undefined || placedParentOf(row) !== undefined) return undefined
      const parent = tree.get(row.sessionId)?.parent
      if (parent === undefined || !authoredIds.has(parent)) return undefined
      const seen = new Set([row.sessionId])
      let ancestor: string | undefined = parent
      while (ancestor !== undefined && authoredIds.has(ancestor)) {
        if (seen.has(ancestor)) return undefined
        seen.add(ancestor)
        ancestor = tree.get(ancestor)?.parent
      }
      return parent
    }
    const isTop = (row: AuthoredRow): boolean => placedParentOf(row) === undefined && authoredParent(row) === undefined
    const isDrawnElsewhere = (row: SidebarRowModel, drawnElsewhere: ReadonlySet<string>): boolean =>
      row.sessionId !== undefined && drawnElsewhere.has(row.sessionId)
    const authorIndex = new Map(authoredRows.map((row, index) => [row, index]))
    const nestedByRow = new Map<string, AuthoredRow[]>()
    const nestedBySession = new Map<string, AuthoredRow[]>()
    const nest = (into: Map<string, AuthoredRow[]>, key: string, child: AuthoredRow) => into.set(key, [...(into.get(key) ?? []), child])
    for (const child of authoredRows) {
      const placed = placedParentOf(child)
      if (placed !== undefined) {
        nest(nestedByRow, placed, child)
        continue
      }
      const parent = authoredParent(child)
      if (parent !== undefined && tree.get(child.sessionId!)?.live === true) nest(nestedBySession, parent, child)
    }
    const nestedUnder = (row: AuthoredRow): AuthoredRow[] =>
      [...(nestedByRow.get(row.id) ?? []), ...(row.sessionId === undefined ? [] : nestedBySession.get(row.sessionId) ?? [])]
        .sort((a, b) => authorIndex.get(a)! - authorIndex.get(b)!)
    const nestAuthored = (
      row: AuthoredRow,
      drawnElsewhere: ReadonlySet<string>,
      arrivalsOf: ArrivalsOf,
    ): SidebarRowModel => {
      const own = nestedUnder(row)
        .filter((child) => !isDrawnElsewhere(child, drawnElsewhere))
        .map((child) => nestAuthored(child, drawnElsewhere, arrivalsOf))
      const unnamed = row.sessionId === undefined
        ? []
        : insideChildrenOf(station, row.sessionId)
            .filter((child) => !authoredIds.has(child.id) && !drawnElsewhere.has(child.id) && !isStale(child, clock))
            .map(rowOf)
      const children = [...own, ...unnamed, ...arrivalsOf(row.tab)]
      const { id: _id, parent: _parent, stationId: _stationId, foreign: _foreign, ...model } = row
      return children.length ? { ...model, children } : model
    }
    const genericRowOf = (session: TendBoardSession, drawnElsewhere: ReadonlySet<string>): SidebarRowModel => {
      const children = insideChildrenOf(station, session.id)
        .filter((child) => !drawnElsewhere.has(child.id) && !isStale(child, clock))
        .map(rowOf)
      return children.length === 0 ? rowOf(session) : { ...rowOf(session), children }
    }
    const nestedRowOf = (session: TendBoardSession, drawnElsewhere: ReadonlySet<string>, arrivalsOf: ArrivalsOf): SidebarRowModel => {
      const authored = authoredRows.find((row) => row.sessionId === session.id)
      return authored === undefined ? genericRowOf(session, drawnElsewhere) : nestAuthored(authored, drawnElsewhere, arrivalsOf)
    }
    return { station, navigation, rowOf, isChild, authoredRows, authoredParent, isTop, nestedRowOf, nestAuthored }
}


type Landing = { readonly home: Home; readonly session: TendBoardSession; readonly tab: string }

const targetTabOf = (ref: NonNullable<TendBoardSession["refs"]>[number]): string | undefined =>
  ref.target === undefined ? undefined : deskTab(ref.target.station, ref.target.desk)

const landingTabOf = (session: TendBoardSession, rowsByTab: ReadonlyMap<string, SidebarRowModel>): string | undefined =>
  (session.refs ?? [])
    .map(targetTabOf)
    .find((tab) => tab !== undefined && rowsByTab.has(tab) && rowsByTab.get(tab)!.sessionId !== session.id)

const isLandingCycle = (sessionId: string, landings: ReadonlyMap<string, Landing>, rowsByTab: ReadonlyMap<string, SidebarRowModel>): boolean => {
  const seen = new Set<string>()
  let at: string | undefined = sessionId
  while (at !== undefined && !seen.has(at)) {
    seen.add(at)
    const landing = landings.get(at)
    at = landing === undefined ? undefined : rowsByTab.get(landing.tab)?.sessionId
  }
  return at !== undefined
}

const landingsOf = (homes: readonly Home[], now: number): ReadonlyMap<string, Landing> => {
  const placed = homes.flatMap((home) => home.authoredRows.map((row) => ({ home, row })))
  const rowsByTab = new Map(placed.map(({ row }) => [row.tab, row] as const))
  const rowsGathering = (home: Home): ReadonlyMap<string, SidebarRowModel> =>
    new Map(placed.filter((at) => at.home === home || !at.row.foreign).map(({ row }) => [row.tab, row] as const))
  const tentative = new Map<string, Landing>(
    homes.flatMap((home) => {
      const gathering = rowsGathering(home)
      return home.station.sessions.flatMap((session) => {
        const tab = isStale(session, now) ? undefined : landingTabOf(session, gathering)
        return tab === undefined ? [] : [[session.id, { home, session, tab }] as const]
      })
    }),
  )
  return new Map([...tentative].filter(([sessionId]) => !isLandingCycle(sessionId, tentative, rowsByTab)))
}


export const holdsTab = (row: SidebarRowModel, tab: string): boolean =>
  row.tab === tab || (row.children ?? []).some((child) => holdsTab(child, tab))

export const pathTo = (row: SidebarRowModel, tab: string): SidebarRowModel | undefined => {
  if (row.tab === tab) {
    const { children: _children, ...alone } = row
    return alone
  }
  const below = (row.children ?? []).flatMap((child) => pathTo(child, tab) ?? [])
  return below.length === 0 ? undefined : { ...row, children: below.slice(0, 1) }
}

const needsYouOf = (rows: readonly SidebarRowModel[]): number =>
  rows.reduce((count, row) => count + (row.state === "needs" ? 1 : 0) + needsYouOf(row.children ?? []), 0)

const sectionOf = (
  home: Home,
  {
    folded,
    expanded,
    activeTab,
    budget,
    machinePins,
    viewFailures,
    arrivalsOf,
    drawnElsewhere,
    ownedOf,
  }: {
    readonly folded: ReadonlySet<string>
    readonly expanded: ReadonlySet<string>
    readonly activeTab: string | null
    readonly budget: number
    readonly machinePins: ReadonlyMap<string, TendBoardMachinePin>
    readonly viewFailures: ReadonlyMap<string, ViewFailureReport>
    readonly arrivalsOf: ArrivalsOf
    readonly drawnElsewhere: ReadonlySet<string>
    readonly ownedOf: OwnedOf
  },
): SidebarSectionModel => {
    const { station, navigation, authoredRows, isTop, isChild, nestAuthored } = home
    const isDrawnHere = (session: TendBoardSession): boolean => !drawnElsewhere.has(session.id)
    const isRowDrawnHere = (row: SidebarRowModel): boolean => row.sessionId === undefined || !drawnElsewhere.has(row.sessionId)
    const rows: readonly SidebarRowModel[] = withOwned(
      navigation === undefined
        ? station.sessions
            .filter((session) => !isChild(session))
            .filter(isDrawnHere)
            .map((session) => home.nestedRowOf(session, drawnElsewhere, arrivalsOf))
        : authoredRows
            .filter(isTop)
            .filter(isRowDrawnHere)
            .map((row) => nestAuthored(row, drawnElsewhere, arrivalsOf)),
      ownedOf,
    )
    const ordered = [...rows].sort((a, b) => rankOf(a) - rankOf(b))
    const isExpanded = expanded.has(station.id)
    const isOpen = !folded.has(station.id) && rows.length > 0
    const capped = isExpanded ? ordered : ordered.slice(0, budget)
    const holding = ordered.find((row) => activeTab !== null && holdsTab(row, activeTab))
    const kept = isOpen ? capped : []
    const path = holding === undefined || activeTab === null ? undefined : pathTo(holding, activeTab)
    const shown = holding === undefined || path === undefined || kept.includes(holding) ? kept : [...kept, path]
    const grouping = station.presentation?.grouping
    const groups: SidebarGroupModel[] | undefined =
      grouping === undefined
        ? undefined
        : (() => {
            const where = new Map<string, string>()
            for (const group of grouping) {
              for (const id of group.sessions) if (!where.has(id)) where.set(id, group.id)
            }
            const held = new Map(grouping.map((group) => [group.id, [] as SidebarRowModel[]]))
            const loose: SidebarRowModel[] = []
            for (const row of shown) {
              const group = row.sessionId === undefined ? undefined : where.get(row.sessionId)
              if (group === undefined) loose.push(row)
              else held.get(group)!.push(row)
            }
            return [
              ...grouping.flatMap((group) =>
                held.get(group.id)!.length === 0 ? [] : [{ id: group.id, label: group.label, rows: held.get(group.id)! }],
              ),
              ...(loose.length === 0 ? [] : [{ id: "", label: "", rows: loose }]),
            ]
          })()
    const pin = machinePins.get(station.id)
    return {
      stationId: station.id,
      title: station.title,
      icon: stationIcon(station),
      ...(pin === undefined ? {} : { machine: pin.pinned }),
      count: rows.length,
      needsYou: station.presentation?.count ?? needsYouOf(ordered),
      rows: shown,
      ...(groups === undefined ? {} : { groups }),
      hidden: isOpen ? ordered.length - shown.length : 0,
      add: primaryActionOf(station) !== undefined,
      frame: station.frame,
      reach: null,
      checksOffSince: station.checker?.offSince ?? null,
      ...cueOf(station, viewFailures.get(station.id)),
      open: isOpen,
      expanded: isExpanded,
    }
}

const cueOf = (
  station: Pick<TendBoardStation, "view">,
  failure: ViewFailureReport | undefined,
): Pick<SidebarSectionModel, "cue"> =>
  failure === undefined || station.view?.href !== failure.href
    ? {}
    : { cue: { state: "broken", word: failure.word, sentence: failure.sentence } }
