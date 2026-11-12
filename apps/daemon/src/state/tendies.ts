import type { SessionRecord, StateDocument, StationRecord } from "./state-document"

export type Held = { readonly stationId: string; readonly session: SessionRecord }

type Board = Pick<StateDocument, "stations">

const hasRole = (document: Board, stationId: string): boolean =>
  document.stations.some((station) => station.id === stationId)

export const tendiesIn = (document: Board): readonly Held[] =>
  document.stations.flatMap((station) => station.sessions.map((session) => ({ stationId: station.id, session })))

export const tendyIn = (document: Board, id: string): Held | undefined =>
  tendiesIn(document).find((held) => held.session.id === id)

export const tendiesOfRole = (document: Board, stationId: string): readonly SessionRecord[] =>
  document.stations.find((station) => station.id === stationId)?.sessions ?? []

export const everyTendy = (document: Pick<StateDocument, "stations" | "archived">): readonly SessionRecord[] => [
  ...tendiesIn(document).map((held) => held.session),
  ...document.archived.map((entry) => entry.session),
]

const sameSessions = (left: readonly SessionRecord[], right: readonly SessionRecord[]): boolean =>
  left.length === right.length && left.every((session, index) => session === right[index])

const withRoles = <Document extends Board>(
  document: Document,
  sessionsOf: (station: StationRecord) => SessionRecord[],
): Document => {
  const stations = document.stations.map((station) => {
    const sessions = sessionsOf(station)
    return sameSessions(sessions, station.sessions) ? station : { ...station, sessions }
  })
  return stations.every((station, index) => station === document.stations[index]) ? document : { ...document, stations }
}

export const withTendy = <Document extends Board>(
  document: Document,
  id: string,
  change: (session: SessionRecord) => SessionRecord,
): Document =>
  withRoles(document, (station) => station.sessions.map((session) => (session.id === id ? change(session) : session)))

export const withEachTendy = <Document extends Board>(
  document: Document,
  change: (session: SessionRecord, stationId: string) => SessionRecord,
): Document => withRoles(document, (station) => station.sessions.map((session) => change(session, station.id)))

export const withTendyAdded = <Document extends Board>(
  document: Document,
  stationId: string,
  session: SessionRecord,
): Document => {
  if (!hasRole(document, stationId) || tendyIn(document, session.id) !== undefined) return document
  return withRoles(document, (station) => (station.id === stationId ? [...station.sessions, session] : station.sessions))
}

const withParent = (session: SessionRecord, parentId: string | undefined): SessionRecord => {
  const { parentId: _parentId, ...rest } = session
  return parentId === undefined ? rest : { ...rest, parentId }
}

export const withoutTendy = <Document extends Pick<StateDocument, "stations" | "homeGarden">>(
  document: Document,
  id: string,
): Document => {
  const removed = tendyIn(document, id)
  if (removed === undefined) return document
  const home = document.homeGarden
  const remaining = withRoles(document, (station) =>
    station.sessions
      .filter((session) => session.id !== id)
      .map((session) => (session.parentId === id ? withParent(session, removed.session.parentId) : session)),
  )
  if (home.tendy.kind === "none" || home.tendy.id !== id) return remaining
  return { ...remaining, homeGarden: { ...home, tendy: { kind: "none" } } }
}

export const withRole = <Document extends Board>(
  document: Document,
  id: string,
  stationId: string,
  arriving: (session: SessionRecord) => SessionRecord,
): Document => {
  const moving = tendyIn(document, id)
  if (moving === undefined || !hasRole(document, stationId)) return document
  const arrived = arriving(moving.session)
  return withRoles(document, (station) => {
    const staying = station.sessions.filter((session) => session.id !== id)
    return station.id === stationId ? [...staying, arrived] : staying
  })
}

export const withRoleOfAll = <Document extends Board>(
  document: Document,
  from: string,
  to: string,
  arriving: (session: SessionRecord) => SessionRecord,
): Document => {
  const moving = tendiesOfRole(document, from)
  if (moving.length === 0 || !hasRole(document, to)) return document
  const arrived = moving.map(arriving)
  return withRoles(document, (station) => {
    const staying = station.id === from ? [] : station.sessions
    if (station.id === to) return [...staying, ...arrived]
    return staying
  })
}
