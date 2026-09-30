/**
 * The sidebar, read off the snapshot (h2): one section per station —
 * chevron · icon · name · machine · count · + — and rows that are
 * sessions or the navigation rows their authored view supplies.
 * Pure: a snapshot and this person's folds go in, sections come out.
 *
 * Rows order needs you, then live, then resting — a row with a session
 * drawn under it counts as live — and ties keep the author's order. A
 * section shows up to `budget` top-level rows and counts the rest as
 * '+ N more'.
 *
 * A session on a subject (its `refs`) is drawn under that subject's row
 * when an authored navigation row on the board stands for it — the first
 * such ref in author order — and leaves its home section; a session whose
 * refs land nowhere stays home. Drawn once, everywhere.
 *
 * A station a session owns (`ownerSessionId`) is no section: it nests
 * under its owner's row, wherever that row is drawn, as `word · title` in
 * document order — `idle` while it holds no sessions — and folds with the
 * row. An owner the snapshot no longer holds draws nothing of it. An
 * author may place an owned station's row itself (`stationId` on an
 * authored row): placed once, it is not drawn again, and the placed row
 * wears the station's state.
 *
 * An authored row nests where its author says (`parent`, a row id); a
 * session row without one nests where the roster's tree puts it.
 */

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
import { applyCardOrder } from "./card-order"
import { deskTab, pageTab, sessionDeskTab } from "./tab-id"

export const SIDEBAR_ROW_BUDGET = 6
/** h2: 'up to 6 top-level rows on desktop, 4 on phone' (M2, ledger 243). */
export const PHONE_SIDEBAR_ROW_BUDGET = 4

/** A row's dot: a session's life, or `idle` on a session-owned station's
 *  row while it holds no sessions. */
export type SidebarRowState = LifeState | "idle"

export type SidebarRowModel = {
  /** The tab the row opens. */
  readonly tab: string
  readonly name: string
  readonly subtitle?: string
  readonly state: SidebarRowState
  /** '5h' · '41m' — the session's age off the wire (ledger 18 a); empty
   *  for an authored row and for a record without its clock. */
  readonly age?: string
  /** The clocks, for the row's tooltip. */
  readonly title?: string
  /** The represented session, including authored desks that declare one. */
  readonly sessionId?: string
  /** shapes while the session has a board; external while it is detached. */
  readonly glyph?: "shapes" | "external"
  /** Background workers under this session, folded as indented rows (h2). */
  readonly children?: readonly SidebarRowModel[]
}

/** A station's own grouping of its rows, as the column draws it: the
 *  headers a section folds its rows under. Empty groups are not drawn —
 *  the column is narrow, and a header with nothing under it is noise. */
export type SidebarGroupModel = {
  readonly id: string
  readonly label: string
  readonly rows: readonly SidebarRowModel[]
}

export type SidebarSectionModel = {
  readonly stationId: string
  readonly title: string
  readonly icon: IconName
  readonly machine?: string
  readonly count: number
  /** How many rows under this section — its own and the ones that landed
   *  here from other stations, nested children included — need the
   *  person: the author's word where a station publishes rows, the
   *  session's state where it publishes none — unless the station says
   *  its own number (`presentation.count`), which stands instead. */
  readonly needsYou: number
  readonly rows: readonly SidebarRowModel[]
  /** The rows filed under the station's own groups, when it publishes
   *  them (`presentation.grouping`). The flat `rows` above stay the
   *  section's order and its budget; these are the same rows, grouped. */
  readonly groups?: readonly SidebarGroupModel[]
  /** Top-level rows past the budget, folded behind '+ N more'. */
  readonly hidden: number
  /** Only a declared primary action provides a +. */
  readonly add: boolean
  readonly pending: boolean
  readonly frame: TendBoardStation["frame"]
  /** The navigation cue (UX-09, TDA-01): the station's view failed in the
   *  renderer — the dot beside the count, the sentence as its tooltip. */
  readonly cue?: { readonly state: "broken"; readonly word: string; readonly sentence: string }
  readonly open: boolean
  readonly expanded: boolean
}

export { sessionState } from "../sessions/session-state"
import { sessionState } from "../sessions/session-state"

/** The words a state prints beside its dot. */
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

/** Needs you first, then live, then resting; a row with a session drawn
 *  under it is live — an owned station's row under it is not a session. */
const rankOf = (row: SidebarRowModel): number => {
  const hasSession = (row.children ?? []).some((child) => child.sessionId !== undefined)
  return hasSession ? Math.min(STATE_RANK[row.state], STATE_RANK.working) : STATE_RANK[row.state]
}

/** The presented icon, else the declared one, with a neutral fallback for missing or unknown names. */
export const stationIcon = (station: Pick<TendBoardStation, "id" | "title" | "icon" | "presentation">): IconName => {
  if (station.presentation?.icon !== undefined) return station.presentation.icon
  if (station.icon !== undefined && Object.hasOwn(ICONS, station.icon)) return station.icon as IconName
  return "leaf"
}

/** One LIVE child inside a session: the seat it took, when the snapshot
 *  already carries one — a worker just delegated is live with no session
 *  row yet, and the pane lists it under its supervisor all the same. */
export type InsideChild = {
  readonly sessionId: string | null
  readonly session?: TendBoardSession
}

/**
 * The children that count as 'inside' one session (ledger 119 a, 280): the
 * LIVE ones — every one the roster hangs there, seated or not. One rule for
 * the whole screen: the page's chip, the sidebar's indented rows, the
 * default view's folds and the plate's count all read this, so a child is
 * never counted by one surface and dropped by the next.
 */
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
  /* A roster child whose seat is not on the snapshot yet (a pending
     delegation carries `sessionId: null`) is still inside its supervisor:
     the pane draws its row, so the chip counts it. */
  const waiting: InsideChild[] = (station.presentation?.relatedSessions ?? []).flatMap((related) =>
    related.parent === parentSessionId && related.live && related.parent !== related.sessionId && (related.sessionId === null || !known.has(related.sessionId))
      ? [{ sessionId: related.sessionId }]
      : [],
  )
  return [...seated, ...waiting]
}

/** The live children a surface can draw a session row for — `insideOf`
 *  without the seats the snapshot has not opened yet. */
export const insideChildrenOf = (
  station: Pick<TendBoardStation, "presentation" | "sessions">,
  parentSessionId: string,
): readonly TendBoardSession[] =>
  insideOf(station, parentSessionId).flatMap((child) => (child.session === undefined ? [] : [child.session]))

/** The station's + (ledger 177): the action it declares primary. */
export const primaryActionOf = (station: Pick<TendBoardStation, "actions">): TendStationAction | undefined =>
  station.actions?.find((action) => action.primary === true)

/** The declared primary title, or the generic session affordance. */
export const addVerbOf = (station: Pick<TendBoardStation, "id" | "title" | "icon" | "actions">): string => {
  const primary = primaryActionOf(station)
  if (primary !== undefined) return primary.title
  return "New session…"
}

/* ——— sections ——— */

export const sidebarSections = ({
  stations,
  machinePins,
  folded,
  expanded,
  detachedSessionIds = new Set(),
  budget = SIDEBAR_ROW_BUDGET,
  order,
  now,
  viewFailures,
}: {
  readonly stations: readonly TendBoardStation[]
  readonly machinePins: ReadonlyMap<string, TendBoardMachinePin>
  /** Sections folded shut. */
  readonly folded: ReadonlySet<string>
  /** Sections whose '+ N more' is open. */
  readonly expanded: ReadonlySet<string>
  readonly detachedSessionIds?: ReadonlySet<string>
  readonly budget?: number
  /** The order this person dragged their stations into, by station id.
   *  The ones it names stand first, in the order it names them; a station
   *  it has never seen follows after them where the board listed it. */
  readonly order?: readonly string[]
  /** The clock, for the rows' ages. */
  readonly now?: number
  /** The renderer's failed views, by station: a cue only while the station
   *  still names the bundle that failed. */
  readonly viewFailures?: ReadonlyMap<string, ViewFailureReport>
}): readonly SidebarSectionModel[] => {
  const clock = now ?? Date.now()
  const homes = stations.filter((station) => ownerSessionIdOf(station) === undefined).map((station) => homeOf(station, clock, detachedSessionIds, stations))
  const landings = landingsOf(homes)
  const drawnElsewhere = new Set(landings.keys())
  const placed = new Set(homes.flatMap((home) => home.authoredRows.flatMap((row) => (row.stationId === undefined ? [] : [row.stationId]))))
  const ownedOf = ownedRowsOf(stations, placed)
  /* The rows that landed on a tab, each drawn as its home would draw it —
     and carrying, in turn, whatever landed on it (the chain is acyclic:
     `landingsOf` keeps no cycle). */
  const arrivalsOf = (tab: string): readonly SidebarRowModel[] =>
    [...landings.values()]
      .filter((landing) => landing.tab === tab)
      .map((landing) => landing.home.nestedRowOf(landing.session, drawnElsewhere, arrivalsOf))
  const sections = homes.map((home) => sectionOf(home, { folded, expanded, budget, machinePins, viewFailures, arrivalsOf, drawnElsewhere, ownedOf }))
  /* The person's order is the last word: the column is built whole —
     landings, owned rows and budgets read exactly what they read before —
     and only the standing order of the finished sections changes. */
  return applyCardOrder(sections, (section) => section.stationId, order)
}

/* ——— the stations a session owns ——— */

/** The rows a session's owned stations draw under its row, by owner, in
 *  document order. */
type OwnedOf = ReadonlyMap<string, readonly SidebarRowModel[]>

/** The states a station's sessions can be in, most pressing first: the
 *  one its row wears. */
const OWNED_STATE_ORDER: readonly LifeState[] = ["needs", "broken", "lost", "working", "queued", "settled", "returned", "resting", "gone"]

export const ownedStateOf = (station: Pick<TendBoardStation, "sessions">): SidebarRowState => {
  const states = new Set(station.sessions.map(sessionState))
  return OWNED_STATE_ORDER.find((state) => states.has(state)) ?? "idle"
}

/** `word · title`: the dot's word is printed, since an idle dot draws nothing. */
export const ownedRowOf = (station: Pick<TendBoardStation, "id" | "title" | "sessions">): SidebarRowModel => {
  const state = ownedStateOf(station)
  return { tab: pageTab(station.id), name: `${stateWord(state)} · ${station.title}`, state }
}

/** Every owned station's row, by owner — less the ones an author placed. */
const ownedRowsOf = (stations: readonly TendBoardStation[], placed: ReadonlySet<string>): OwnedOf => {
  const byOwner = new Map<string, SidebarRowModel[]>()
  for (const station of stations) {
    const owner = ownerSessionIdOf(station)
    if (owner === undefined || placed.has(station.id)) continue
    byOwner.set(owner, [...(byOwner.get(owner) ?? []), ownedRowOf(station)])
  }
  return byOwner
}

/** Every row that stands for a session carries its owned stations after
 *  the sessions under it — wherever in the tree it was drawn. Nothing owned,
 *  the rows are the rows. */
const withOwned = (rows: readonly SidebarRowModel[], ownedOf: OwnedOf): readonly SidebarRowModel[] => {
  if (ownedOf.size === 0) return rows
  return rows.map((row) => {
    const children = [...withOwned(row.children ?? [], ownedOf), ...(row.sessionId === undefined ? [] : ownedOf.get(row.sessionId) ?? [])]
    return children.length === 0 ? row : { ...row, children }
  })
}

/* ——— a station's rows, in its own terms ——— */

/** What an authored row takes from the generic row for its session: the
 *  facts off the wire, never the words the author chose. */
const genericFacts = (row: SidebarRowModel): Pick<SidebarRowModel, "age" | "title" | "glyph"> => ({
  ...(row.age === undefined ? {} : { age: row.age }),
  ...(row.title === undefined ? {} : { title: row.title }),
  ...(row.glyph === undefined ? {} : { glyph: row.glyph }),
})

/** An author's row as the column holds it: the model, plus the id it nests by. */
type AuthoredRow = SidebarRowModel & {
  readonly id: string
  readonly parent?: string
  readonly stationId?: string
}

type Home = {
  readonly station: TendBoardStation
  readonly navigation: StationPresentation["navigation"]
  readonly rowOf: (session: TendBoardSession) => SidebarRowModel
  readonly isChild: (session: TendBoardSession) => boolean
  /** The author's rows, in author order, each with the tab it opens. */
  readonly authoredRows: readonly AuthoredRow[]
  /** The row a session row nests under by the roster's tree — when its
   *  author placed it nowhere outright. */
  readonly authoredParent: (row: AuthoredRow) => string | undefined
  /** A row at the top of its section: no author's parent, no tree parent. */
  readonly isTop: (row: AuthoredRow) => boolean
  /** A session's row as this station draws it at the top level — the
   *  author's own row for it, nested as the author nests, or the generic
   *  row with its live children folded under it — less the children drawn
   *  elsewhere. */
  readonly nestedRowOf: (session: TendBoardSession, drawnElsewhere: ReadonlySet<string>, arrivalsOf: ArrivalsOf) => SidebarRowModel
  readonly nestAuthored: (row: AuthoredRow, drawnElsewhere: ReadonlySet<string>, arrivalsOf: ArrivalsOf) => SidebarRowModel
}

/** The rows other stations' sessions landed on a tab. */
type ArrivalsOf = (tab: string) => readonly SidebarRowModel[]

const homeOf = (
  station: TendBoardStation,
  clock: number,
  detachedSessionIds: ReadonlySet<string>,
  everyStation: readonly TendBoardStation[],
): Home => {
    const navigation = station.presentation?.navigation
    /* The wire’s parentId (and explicit presentation, for older sessions) names each
       child's parent: a live child rides under it and does not count (h2);
       a returned one leaves the tree (page 1). */
    const tree = childrenIndexOf(station.presentation, station.sessions)
    const known = new Set(station.sessions.map((session) => session.id))
    const rowOf = (session: TendBoardSession): SidebarRowModel => ({
      /* One way in (DK-09): the row opens the session's own desk. */
      tab: sessionDeskTab(station.id, session.id),
      name: session.displayName.length > 0 ? session.displayName : session.id,
      ...(session.subtitle === undefined ? {} : { subtitle: session.subtitle }),
      state: sessionState(session),
      sessionId: session.id,
      ...(session.createdAt === undefined ? {} : { age: ageOf(session.createdAt, clock) }),
      ...(session.createdAt === undefined
        ? {}
        : {
            title: `since ${ageOf(session.createdAt, clock)}${session.lastActiveAt === undefined ? "" : ` · active ${ageOf(session.lastActiveAt, clock)} ago`}`,
          }),
      ...(session.conversation?.boards !== undefined && Object.keys(session.conversation.boards).length > 0
        ? { glyph: detachedSessionIds.has(session.id) ? "external" : "shapes" }
        : {}),
    })
    const isChild = (session: TendBoardSession): boolean => {
      const parent = tree.get(session.id)?.parent
      return parent !== undefined && parent !== session.id && known.has(parent)
    }
    /* The station an authored row stands for, when a session owns it: the
       row wears that station's state, and the station's own row is not
       drawn again (`ownedRowsOf`). */
    const placedStationOf = (id: string | undefined): TendBoardStation | undefined =>
      id === undefined ? undefined : everyStation.find((candidate) => candidate.id === id && ownerSessionIdOf(candidate) !== undefined)
    const authoredRows: AuthoredRow[] = (navigation?.rows ?? []).map((row) => {
      const sessionId = "session" in row.target ? row.target.session : row.sessionId
      const represented = sessionId === undefined ? undefined : station.sessions.find((session) => session.id === sessionId)
      /* A subtitle rides only from a session the row opens outright. */
      const targetSession = "session" in row.target ? represented : undefined
      const placedStation = placedStationOf(row.stationId)
      /* A row for a session this station holds carries what the generic
         row would — its age, its clocks, its board glyph — so an author
         naming its rows strips nothing off them. */
      const generic = represented === undefined ? {} : genericFacts(rowOf(represented))
      return {
      ...generic,
      id: row.id,
      tab: "session" in row.target ? sessionDeskTab(station.id, row.target.session) : deskTab(station.id, row.target.desk),
      name: row.title,
      ...(row.subtitle !== undefined
        ? { subtitle: row.subtitle }
        : targetSession?.subtitle === undefined ? {} : { subtitle: targetSession.subtitle }),
      state: placedStation === undefined ? row.state ?? "settled" : ownedStateOf(placedStation),
      ...(sessionId === undefined ? {} : { sessionId }),
      ...(row.parent === undefined ? {} : { parent: row.parent }),
      ...(row.stationId === undefined ? {} : { stationId: row.stationId }),
      }
    })
    const authoredIds = new Set(authoredRows.flatMap(row => row.sessionId === undefined ? [] : [row.sessionId]))
    const rowIds = new Set(authoredRows.map((row) => row.id))
    /** The author's own word on where a row nests — when it names a row that exists. */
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
    /* Where each authored row nests, read once: under the row the author
       named, or under the row for the session the roster hangs it on while
       it is live. A row's own children are the two lists in author order. */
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
      /* The rows the author placed under this one and the live children the
         roster hangs here, in the author's order; then the live children
         with no authored row of their own. */
      const own = nestedUnder(row)
        .filter((child) => !isDrawnElsewhere(child, drawnElsewhere))
        .map((child) => nestAuthored(child, drawnElsewhere, arrivalsOf))
      const unnamed = row.sessionId === undefined
        ? []
        : insideChildrenOf(station, row.sessionId)
            .filter((child) => !authoredIds.has(child.id) && !drawnElsewhere.has(child.id))
            .map(rowOf)
      const children = [...own, ...unnamed, ...arrivalsOf(row.tab)]
      const { id: _id, parent: _parent, stationId: _stationId, ...model } = row
      return children.length ? { ...model, children } : model
    }
    const genericRowOf = (session: TendBoardSession, drawnElsewhere: ReadonlySet<string>): SidebarRowModel => {
      /* The same rule the page's chip and the plate count read. */
      const children = insideChildrenOf(station, session.id)
        .filter((child) => !drawnElsewhere.has(child.id))
        .map(rowOf)
      return children.length === 0 ? rowOf(session) : { ...rowOf(session), children }
    }
    const nestedRowOf = (session: TendBoardSession, drawnElsewhere: ReadonlySet<string>, arrivalsOf: ArrivalsOf): SidebarRowModel => {
      const authored = authoredRows.find((row) => row.sessionId === session.id)
      return authored === undefined ? genericRowOf(session, drawnElsewhere) : nestAuthored(authored, drawnElsewhere, arrivalsOf)
    }
    return { station, navigation, rowOf, isChild, authoredRows, authoredParent, isTop, nestedRowOf, nestAuthored }
}

/* ——— where a session is drawn ——— */

type Landing = { readonly home: Home; readonly session: TendBoardSession; readonly tab: string }

/** The tab a ref's target names, when it names one. */
const targetTabOf = (ref: NonNullable<TendBoardSession["refs"]>[number]): string | undefined =>
  ref.target === undefined ? undefined : deskTab(ref.target.station, ref.target.desk)

/** The first ref, in author order, whose target is an authored navigation
 *  row on the board — another session's own row, never this session's. */
const landingTabOf = (session: TendBoardSession, rowsByTab: ReadonlyMap<string, SidebarRowModel>): string | undefined =>
  (session.refs ?? [])
    .map(targetTabOf)
    .find((tab) => tab !== undefined && rowsByTab.has(tab) && rowsByTab.get(tab)!.sessionId !== session.id)

/** A landing that leads back to itself — A under S's row, S under A's —
 *  is no landing: both stay home, each drawn once. */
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

const landingsOf = (homes: readonly Home[]): ReadonlyMap<string, Landing> => {
  const rowsByTab = new Map(homes.flatMap((home) => home.authoredRows.map((row) => [row.tab, row] as const)))
  const tentative = new Map<string, Landing>(
    homes.flatMap((home) =>
      home.station.sessions.flatMap((session) => {
        const tab = landingTabOf(session, rowsByTab)
        return tab === undefined ? [] : [[session.id, { home, session, tab }] as const]
      }),
    ),
  )
  return new Map([...tentative].filter(([sessionId]) => !isLandingCycle(sessionId, tentative, rowsByTab)))
}

/* ——— sections ——— */

const needsYouOf = (rows: readonly SidebarRowModel[]): number =>
  rows.reduce((count, row) => count + (row.state === "needs" ? 1 : 0) + needsYouOf(row.children ?? []), 0)

const sectionOf = (
  home: Home,
  {
    folded,
    expanded,
    budget,
    machinePins,
    viewFailures,
    arrivalsOf,
    drawnElsewhere,
    ownedOf,
  }: {
    readonly folded: ReadonlySet<string>
    readonly expanded: ReadonlySet<string>
    readonly budget: number
    readonly machinePins: ReadonlyMap<string, TendBoardMachinePin>
    readonly viewFailures?: ReadonlyMap<string, ViewFailureReport>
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
    const shown = isExpanded ? ordered : ordered.slice(0, budget)
    /* The station's own grouping, over the rows this section is showing.
       Each group keeps the row order chosen above; a row no group names
       keeps its place after the declared groups. */
    const grouping = station.presentation?.grouping
    const groups: SidebarGroupModel[] | undefined =
      grouping === undefined
        ? undefined
        : (() => {
            /* The group a session was filed under, by the station. A session
               named twice belongs to the first group that named it. */
            const where = new Map<string, string>()
            for (const group of grouping) {
              for (const id of group.sessions) if (!where.has(id)) where.set(id, group.id)
            }
            const held = new Map(grouping.map((group) => [group.id, [] as SidebarRowModel[]]))
            const loose: SidebarRowModel[] = []
            /* Rows keep the column order chosen above while the station says
               where each one is filed. */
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
      needsYou: context.presentation?.count ?? needsYouOf(ordered),
      rows: shown,
      ...(groups === undefined ? {} : { groups }),
      hidden: ordered.length - shown.length,
      /* Only the author declares which action opens the intake. */
      add: primaryActionOf(station) !== undefined,
      pending: station.pendingVersion !== null,
      frame: station.frame,
      ...cueOf(station, viewFailures?.get(station.id)),
      /* An empty section draws folded (page 1): there is nothing under it. */
      open: !folded.has(station.id) && rows.length > 0,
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
