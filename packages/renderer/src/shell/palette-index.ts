
import { STATE_WORD, type IconName, type LabelPart, type LifeState } from "../../../kit/src/index"
import type { TendArchivedSession, TendBoardStation } from "../../../protocol/src/client"
import type { StationSearchPreview, StationSearchRow } from "../../../protocol/src/presentation"
import { paletteQueryKey, type PaletteHistory } from "../../../protocol/src/palette-history"
import { compareMatches, exactIdentity, labelParts, searchScorer, type SearchMatch } from "./search-match"
import { ageOf } from "../sessions/subagents"
import { isOwnedStation, ownerOf } from "../stations/owned-station"
import type { SplitEdge } from "../boards/workspace-layout"
import { sessionVerbs, tabCloseVerbs, type SessionMenuFacts, type SessionVerbId, type TabCloseFacts, type TabCloseVerbId } from "./menus"
import { addVerbOf, stationIcon, primaryActionOf, sessionState } from "./sidebar-model"
import {
  ARCHIVE_TAB,
  QUESTIONS_TAB,
  pageTab,
  rowTargetTab,
  sessionDeskTab,
  SETTINGS_TAB,
} from "./tab-id"

export type PaletteRun =
  | { readonly kind: "split"; readonly edge: SplitEdge }
  | { readonly kind: "move-to-pane"; readonly path: readonly number[] }
  | { readonly kind: "open"; readonly tab: string }
  | { readonly kind: "new-session"; readonly stationId: string }
  | { readonly kind: "action"; readonly stationId: string; readonly action: string; readonly bare: boolean; readonly input?: object }
  | { readonly kind: "session-verb"; readonly sessionId: string; readonly verb: SessionVerbId }
  | { readonly kind: "tab-verb"; readonly verb: TabCloseVerbId }
  | { readonly kind: "add-station" }
  | { readonly kind: "reload" }
  | { readonly kind: "save-home" }
  | { readonly kind: "home-layout" }
  | { readonly kind: "docs" }
  | { readonly kind: "restore-session"; readonly sessionId: string }

export type PaletteEntry = {
  readonly id: string
  readonly icon: IconName
  readonly label: string
  readonly labelParts?: readonly LabelPart[]
  readonly sub?: string
  readonly kbd?: string
  readonly state?: LifeState
  readonly keywords?: readonly string[]
  readonly identity?: readonly string[]
  readonly preview?: StationSearchPreview
  readonly disabled?: boolean
  readonly subjectSub?: true
  readonly run: PaletteRun
}

export type PaletteSectionModel = {
  readonly label: string
  readonly rows: readonly PaletteEntry[]
}

export type PaletteWorld = {
  readonly stations: readonly TendBoardStation[]
  readonly panes: readonly { readonly path: readonly number[]; readonly label: string }[]
  readonly focused: number
  readonly session: { readonly id: string; readonly menu: SessionMenuFacts } | null
  readonly tab: string | null
  readonly tabClose: TabCloseFacts | null
  readonly reloadFailing: number
  readonly homeSaved: boolean
  readonly now: number
  readonly history: PaletteHistory
  readonly archived: readonly PaletteArchivedSession[]
}

export type PaletteArchivedSession = Pick<TendArchivedSession, "id" | "callsign" | "displayName" | "subtitle">

const ROWS_PER_SECTION = 12
const ROWS_BESIDE_A_MATCH = 3
const RECENT_ROWS = 8
const DAY = 24 * 60 * 60 * 1000
const RECENCY_WEIGHT = 0.75
const FREQUENCY_WEIGHT = 0.25
const USE_HALF_LIFE = 14 * DAY
const PICK_MEMORY = 21 * DAY
const MOST_LIFT = 2.5
const ARCHIVED_ROWS = 5
const ACTIONS_ONLY = ">"

export const DOCS_HREF = "https://github.com/brianjmeier/tend/tree/main/docs"

export const BUILDER_STATION_ID = "station-builder"
const PRE_RENAME_BUILDER_STATION_ID = "context-builder"

export const builderStationIdOn = (stations: readonly Pick<TendBoardStation, "id">[]): string | undefined =>
  [BUILDER_STATION_ID, PRE_RENAME_BUILDER_STATION_ID].find((id) => stations.some((station) => station.id === id))

export const builderInstalled = (stations: readonly Pick<TendBoardStation, "id">[]): boolean =>
  builderStationIdOn(stations) !== undefined

export const addStationSub = (stations: readonly Pick<TendBoardStation, "id">[]): string =>
  builderInstalled(stations) ? "the Station builder" : "Settings › Stations"

export const homeLayoutSub = (homeSaved: boolean): string =>
  homeSaved ? "the saved panes" : "nothing saved yet · one empty pane"

export const sessionCount = (count: number): string => `${count} ${count === 1 ? "session" : "sessions"}`

const stationSub = (station: TendBoardStation): string => {
  const count = station.presentation?.count ?? 0
  if (count === 0) return sessionCount(station.sessions.length)
  return `${sessionCount(station.sessions.length)} · ${count} need${count === 1 ? "s" : ""} you`
}

export { addVerbOf }

export const authoredSub = (row: Pick<StationSearchRow, "subtitle" | "word" | "age" | "state">, source: string): string =>
  [row.subtitle ?? source, row.word ?? (row.state === undefined ? undefined : STATE_WORD[row.state]), row.age || undefined]
    .filter((part) => part !== undefined)
    .join(" · ")

const heldSession = (stations: readonly TendBoardStation[], sessionId: string): TendBoardStation["sessions"][number] | undefined => {
  for (const station of stations) {
    const session = station.sessions.find((candidate) => candidate.id === sessionId)
    if (session !== undefined) return session
  }
  return undefined
}

const authoredRowOfTab = (
  station: TendBoardStation,
  tab: string,
): StationSearchRow | undefined => {
  const search = station.presentation?.search
  if (search === undefined) return undefined
  for (const section of search) {
    for (const row of section.rows) {
      const target = rowTargetTab(station.id, row.target)
      if (target === tab) return row
    }
  }
  return undefined
}

export const paletteSections = (
  rawQuery: string,
  world: PaletteWorld,
): readonly PaletteSectionModel[] => rankedSections(rawQuery, world.history, world.now, (query, actionsOnly) => {
  const score = searchScorer(query)
  const isNamed = exactIdentity(query)
  const worlds = world.stations.map((station) => ({ station, navigation: station.presentation?.navigation }))
  const verbsOf = (): PaletteEntry[] => {
    const focusedSession = world.session
    const held = focusedSession === null ? undefined : heldSession(world.stations, focusedSession.id)
    const sessionVerbRows: PaletteEntry[] = held === undefined || focusedSession === null ? [] : sessionVerbs(focusedSession.menu)
      .filter((verb) => verb.submenu !== true)
      .map((verb) => ({
        id: `verb-${verb.verb}`,
        icon: "leaf" as const,
        label: verb.label,
        sub: held.displayName.length > 0 ? held.displayName : held.id,
        ...(verb.kbd === undefined ? {} : { kbd: verb.kbd }),
        state: sessionState(held),
        subjectSub: true as const,
        run: { kind: "session-verb" as const, sessionId: held.id, verb: verb.verb },
      }))
    const focusedTab = world.tab
    const rowVerbRows: PaletteEntry[] = focusedTab === null ? [] : world.stations.flatMap((station) => {
      const row = authoredRowOfTab(station, focusedTab)
      if (row === undefined) return []
      return (row.verbs ?? []).map((verb) => ({
        id: `verb-${station.id}-${row.id}-${verb.id}`,
        icon: stationIcon(station),
        label: verb.label,
        sub: row.title,
        ...(row.state === undefined ? {} : { state: row.state }),
        subjectSub: true as const,
        run: { kind: "action" as const, stationId: station.id, action: verb.action, bare: true, input: verb.input ?? {} },
      }))
    })
    const pane = world.panes[world.focused]
    const tabClose = world.tabClose
    const tabVerbRows: PaletteEntry[] = tabClose === null ? [] : tabCloseVerbs(tabClose).map((verb) => ({
      id: `tab-${verb.verb}`,
      icon: "x" as const,
      label: verb.label,
      sub: verb.title ?? pane?.label ?? "",
      ...(verb.kbd === undefined ? {} : { kbd: verb.kbd }),
      ...(verb.disabled ? { disabled: true } : {}),
      keywords: ["tab", "pane"],
      subjectSub: true as const,
      run: { kind: "tab-verb" as const, verb: verb.verb },
    }))
    return [...sessionVerbRows, ...rowVerbRows, ...tabVerbRows]
  }
  const actions: PaletteEntry[] = [
    { id: "split-right", icon: "split", label: "Split right", sub: "current pane", kbd: "⌘\\", run: { kind: "split", edge: "right" } },
    { id: "split-down", icon: "split", label: "Split down", sub: "current pane", kbd: "⌘⇧\\", run: { kind: "split", edge: "bottom" } },
    ...world.panes.flatMap((pane, index) =>
      index === world.focused
        ? []
        : [
            {
              id: `move-${pane.path.join(".")}`,
              icon: "split" as const,
              label: `Move to pane ${index + 1} →`,
              sub: pane.label,
              keywords: ["split", "pane"],
              run: { kind: "move-to-pane" as const, path: pane.path },
            },
          ],
    ),
    ...world.stations.flatMap((station) => {
      if (station.actions === undefined) return []
      const primary = primaryActionOf(station)
      return station.actions.map((action) =>
        action === primary
          ? { id: `new-${station.id}`, icon: stationIcon(station), label: action.title, sub: station.title, run: { kind: "new-session" as const, stationId: station.id } }
          : {
              id: `action-${station.id}-${action.name}`,
              icon: stationIcon(station),
              label: action.title,
              sub: station.title,
              run: { kind: "action" as const, stationId: station.id, action: action.name, bare: !action.takesInput },
            },
      )
    }),
    { id: "save-home", icon: "home", label: "Save layout as Home", sub: "the panes as they stand", run: { kind: "save-home" } },
    { id: "home-layout", icon: "home", label: "Home layout", sub: homeLayoutSub(world.homeSaved), run: { kind: "home-layout" } },
    { id: "add-station", icon: "plus", label: "Add a station…", sub: addStationSub(world.stations), keywords: ["new station", "create", "builder"], run: { kind: "add-station" } },
    world.reloadFailing > 0
      ? { id: "reload", icon: "refresh" as const, label: "Reload stations", sub: `${world.reloadFailing} failed to build`, kbd: "⌘⇧R", run: { kind: "reload" as const } }
      : { id: "reload", icon: "refresh" as const, label: "Reload stations", sub: "Every station runs its latest build", kbd: "⌘⇧R", disabled: true, run: { kind: "reload" as const } },
    { id: "archive", icon: "archive", label: "Restore from archive", run: { kind: "open", tab: ARCHIVE_TAB } },
    { id: "settings", icon: "settings", label: "Settings", kbd: "⌘,", run: { kind: "open", tab: SETTINGS_TAB } },
    { id: "questions", icon: "inbox", label: "Answer open questions", sub: "from every session", keywords: ["asks", "questions"], run: { kind: "open", tab: QUESTIONS_TAB } },
    { id: "docs", icon: "external", label: "Documentation", sub: "in the browser", keywords: ["help", "docs"], run: { kind: "docs" } },
  ]
  const allSessions: PaletteEntry[] = worlds.flatMap(({ station, navigation }) =>
    navigation === undefined && station.presentation?.search === undefined
      ? station.sessions.map((session) => {
          const state = sessionState(session)
          const label = session.displayName.length > 0 ? session.displayName : session.id
          const age = session.createdAt === undefined ? undefined : ageOf(session.createdAt, world.now)
          return {
            id: `session-${session.id}`,
            icon: "leaf" as const,
            label,
            sub: authoredSub({ subtitle: session.subtitle, state, age }, stationLabel(station, world.stations) ?? station.title),
            keywords: [session.callsign, session.id],
            identity: [label, session.callsign, session.id],
            state,
            run: { kind: "open" as const, tab: sessionDeskTab(station.id, session.id) },
          }
        })
      : [],
  )
  const allAuthored = onceByLabel(worlds.flatMap(({ station, navigation }) =>
    (station.presentation?.search ?? (navigation === undefined ? [] : [navigation])).map((section) => ({
      station: station.id,
      label: section.label,
      rows: section.rows.map((row): PaletteEntry => {
        const targetSessionId = "session" in row.target ? row.target.session : undefined
        const targetSession = targetSessionId === undefined
          ? undefined
          : station.sessions.find((session) => session.id === targetSessionId)
        const representedId = targetSessionId ?? ("sessionId" in row ? row.sessionId : undefined)
        const represented = representedId === undefined ? undefined : station.sessions.find((session) => session.id === representedId)
        const keywords = [
          ...("keywords" in row && row.keywords !== undefined ? row.keywords : []),
          ...(represented === undefined ? [] : [represented.callsign, represented.id]),
        ]
        const subtitle = "subtitle" in row && typeof row.subtitle === "string"
          ? row.subtitle
          : targetSession?.subtitle
        return ({
        id: `item-${station.id}-${row.id}`, icon: stationIcon(station), label: row.title,
        sub: authoredSub({ ...row, ...(subtitle === undefined ? {} : { subtitle }) }, station.title),
        ...(keywords.length === 0 ? {} : { keywords }),
        identity: [row.title, ...(represented === undefined ? [] : [represented.callsign, represented.id])],
        ...("preview" in row ? { preview: row.preview } : {}),
        ...(row.state === undefined ? {} : { state: row.state }),
        run: { kind: "open", tab: rowTargetTab(station.id, row.target) },
        })
      }),
    }))))
  const allArchived: PaletteEntry[] = world.archived.map((session) => ({ ...archivedRow(session), run: { kind: "restore-session", sessionId: session.id } }))
  const named = [...allSessions, ...allAuthored.flatMap((list) => list.rows), ...allArchived].some((row) => isNamed(row.identity ?? []))
  const keepNamed = (rows: readonly PaletteEntry[]): PaletteEntry[] => named ? rows.filter((row) => isNamed(row.identity ?? [])) : [...rows]
  const sessions = keepNamed(allSessions)
  const authored = allAuthored.map(({ label, rows }) => ({ label, rows: keepNamed(rows) }))
  const needsYou: PaletteEntry[] = [
    ...sessions.filter(isNeedsYou),
    ...authored.flatMap((list) => list.rows.filter(isNeedsYou)),
  ]
  const pages: PaletteEntry[] = world.stations.flatMap((station) => {
    const label = stationLabel(station, world.stations)
    return label === undefined ? [] : [{
      id: `page-${station.id}`,
      icon: stationIcon(station),
      label,
      sub: stationSub(station),
      run: { kind: "open" as const, tab: pageTab(station.id) },
    }]
  })
  if (actionsOnly) {
    return { leading: [], recent: [], actions: [group("Verbs", verbsOf()), group("Actions", actions)], rest: [], archived: [] }
  }
  const matched = (row: PaletteEntry): SearchMatch | null => score(row.label, row.subjectSub === true ? undefined : row.sub, row.keywords)
  const besideAMatch = query.length > 0 && [...sessions, ...authored.flatMap((list) => list.rows)].some((row) => matched(row) !== null)
  const otherLimit = besideAMatch ? ROWS_BESIDE_A_MATCH : ROWS_PER_SECTION
  return {
    leading: [group("Needs you", needsYou)],
    recent: [...sessions, ...authored.flatMap((list) => list.rows)],
    actions: [...(query.length === 0 ? [] : [group("Verbs", verbsOf())]), { label: "Actions", rows: actions, limit: otherLimit }],
    rest: [
      group("Sessions", sessions),
      ...authored.map(({ label, rows }) => group(label, rows)),
      { label: "Stations", rows: pages, limit: otherLimit },
    ],
    archived: keepNamed(allArchived),
  }
})

const group = <Row>(label: string, rows: readonly Row[]): PaletteGroup<Row> => ({ label, rows, limit: ROWS_PER_SECTION })

export const archivedRow = (session: PaletteArchivedSession) => {
  const label = session.displayName.length > 0 ? session.displayName : session.id
  return {
    id: `archived-${session.id}`,
    icon: "archive" as const,
    label,
    sub: "Archived · restore and open",
    keywords: [session.callsign, session.id, ...(session.subtitle === undefined ? [] : [session.subtitle])],
    identity: [label, session.callsign, session.id],
  }
}

type RankableRow = {
  readonly id: string
  readonly label: string
  readonly labelParts?: readonly LabelPart[]
  readonly sub?: string
  readonly keywords?: readonly string[]
  readonly subjectSub?: true
}

type PaletteGroup<Row> = { readonly label: string; readonly rows: readonly Row[]; readonly limit: number }

type PaletteGroups<Row> = {
  readonly leading: readonly PaletteGroup<Row>[]
  readonly recent: readonly Row[]
  readonly actions: readonly PaletteGroup<Row>[]
  readonly rest: readonly PaletteGroup<Row>[]
  readonly archived: readonly Row[]
}

type Section<Row> = { readonly label: string; readonly rows: readonly Row[] }

export const rankedSections = <Row extends RankableRow>(
  rawQuery: string,
  history: PaletteHistory,
  now: number,
  groupsOf: (query: string, actionsOnly: boolean) => PaletteGroups<Row>,
): Section<Row>[] => {
  const trimmed = rawQuery.trim()
  const actionsOnly = trimmed.startsWith(ACTIONS_ONLY)
  const query = actionsOnly ? trimmed.slice(ACTIONS_ONLY.length).trim() : trimmed
  const score = searchScorer(query)
  const ranker = rankerOf(history, now, query)
  const { leading, recent: candidates, actions, rest, archived } = groupsOf(query, actionsOnly)
  const section = ({ label, rows, limit }: PaletteGroup<Row>): Section<Row> & { readonly best: Ranked | undefined } => {
    if (query.length === 0) return { label, rows: rows.slice(0, limit), best: undefined }
    const scored = rows.flatMap((row) => {
      const match = score(row.label, row.subjectSub === true ? undefined : row.sub, row.keywords)
      return match === null ? [] : [{ row: shownMatch(row, match), ranked: ranker(row.id, match) }]
    }).sort((a, b) => compareRanked(a.ranked, b.ranked))
    return { label, rows: scored.slice(0, limit).map(({ row }) => row), best: scored[0]?.ranked }
  }
  const byBest = (groups: readonly PaletteGroup<Row>[]): Section<Row>[] =>
    groups
      .map(section)
      .filter((entry) => entry.rows.length > 0)
      .sort((a, b) => a.best === undefined || b.best === undefined ? 0 : compareRanked(a.best, b.best))
      .map(({ label, rows }) => ({ label, rows }))
  if (actionsOnly) return byBest(actions)
  const drawnLeading = new Set(leading.flatMap((each) => each.rows.map((row) => row.id)))
  const recentCandidates = new Map(candidates.filter((row) => !drawnLeading.has(row.id)).map((row) => [row.id, row]))
  const recent = query.length > 0 ? [] : history.rows.flatMap((use) => {
    const row = recentCandidates.get(use.row)
    return row === undefined ? [] : [row]
  }).slice(0, RECENT_ROWS)
  const drawnAbove = new Set([...drawnLeading, ...recent.map((row) => row.id)])
  const below = rest.map((each) => ({ ...each, rows: each.rows.filter((row) => !drawnAbove.has(row.id)) }))
  const shelf = query.length === 0 ? [] : byBest([{ label: "Archived", rows: archived, limit: ARCHIVED_ROWS }])
  return [
    ...[...leading, { label: "Recent", rows: recent, limit: ROWS_PER_SECTION }].flatMap((each) => byBest([each])),
    ...byBest([...actions, ...below]),
    ...shelf,
  ]
}

type AuthoredSection = { readonly station: string; readonly label: string; readonly rows: readonly PaletteEntry[] }

const onceByLabel = (sections: readonly AuthoredSection[]): { readonly label: string; readonly rows: readonly PaletteEntry[] }[] => {
  const merged = new Map<string, { readonly label: string; readonly rows: PaletteEntry[]; readonly listedBy: Map<string, string> }>()
  for (const { station, label, rows } of sections) {
    const held = merged.get(label) ?? { label, rows: [], listedBy: new Map<string, string>() }
    merged.set(label, held)
    for (const row of rows) {
      const listedBy = held.listedBy.get(row.label) ?? station
      if (listedBy !== station) continue
      held.listedBy.set(row.label, station)
      held.rows.push(row)
    }
  }
  return [...merged.values()].map(({ label, rows }) => ({ label, rows }))
}

type Ranked = { readonly match: SearchMatch; readonly picked: boolean; readonly lift: number }

const compareRanked = (a: Ranked, b: Ranked): number =>
  a.match.rank - b.match.rank
  || Number(b.picked) - Number(a.picked)
  || compareMatches({ ...a.match, score: a.match.score * a.lift }, { ...b.match, score: b.match.score * b.lift })

const rankerOf = (history: PaletteHistory, now: number, query: string) => {
  const fade = (at: number): number => 0.5 ** (Math.max(0, now - at) / USE_HALF_LIFE)
  const lifts = new Map(history.rows.map((use) => {
    const recency = use.uses.length === 0 ? 0 : fade(Math.max(...use.uses))
    const frequency = use.uses.reduce((sum, at) => sum + fade(at), 0)
    return [use.row, Math.min(MOST_LIFT, 1 + RECENCY_WEIGHT * recency + FREQUENCY_WEIGHT * frequency)]
  }))
  const key = paletteQueryKey(query)
  const pick = history.picks.find((held) => held.query === key && now - held.at <= PICK_MEMORY)?.row
  return (row: string, match: SearchMatch): Ranked => ({ match, picked: row === pick, lift: lifts.get(row) ?? 1 })
}

const shownMatch = <Row extends RankableRow>(row: Row, match: SearchMatch): Row => {
  const parts = match.ranges.length === 0 ? {} : { labelParts: labelParts(row.label, match.ranges) }
  if (match.fields.length === 0) return { ...row, ...parts }
  const note = `matched in ${match.fields.join(" and ")}`
  return { ...row, ...parts, sub: row.sub === undefined || row.sub.length === 0 ? note : `${row.sub} · ${note}` }
}

const isNeedsYou = (row: PaletteEntry): boolean => row.state === "needs"

export const stationLabel = (station: TendBoardStation, stations: readonly TendBoardStation[]): string | undefined => {
  if (!isOwnedStation(station)) return station.title
  const owner = ownerOf(station, stations)
  if (owner === undefined) return undefined
  return `${owner.displayName.length > 0 ? owner.displayName : owner.id} › ${station.title}`
}
