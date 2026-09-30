import type { TendBoardSession, TendBoardStation } from "./client"

/** The sessions a list may draw: an `unlisted` one opens by key and reaches
 *  its owning station, but no sidebar, palette, count or picker names it. */
export const listedSessions = <Session extends Pick<TendBoardSession, "unlisted">>(sessions: readonly Session[]): Session[] =>
  sessions.filter((session) => session.unlisted !== true)

/** The stations as a list draws them; the same array when none holds an unlisted session. */
export const listedStations = <Station extends Pick<TendBoardStation, "sessions">>(stations: readonly Station[]): readonly Station[] =>
  stations.some((station) => station.sessions.some((session) => session.unlisted === true))
    ? stations.map((station) => ({ ...station, sessions: listedSessions(station.sessions) }))
    : stations
