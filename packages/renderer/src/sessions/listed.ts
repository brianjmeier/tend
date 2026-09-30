import type { TendBoardSession, TendBoardStation } from "../../../protocol/src/client"

/** The sessions a list may draw: an `unlisted` one opens by key and reaches
 *  its owning station, but no sidebar, palette, count or picker names it. */
export const listedSessions = <Session extends Pick<TendBoardSession, "unlisted">>(sessions: readonly Session[]): Session[] =>
  sessions.filter((session) => session.unlisted !== true)

export const listedStations = <Station extends Pick<TendBoardStation, "sessions">>(stations: readonly Station[]): Station[] =>
  stations.map((station) =>
    station.sessions.some((session) => session.unlisted === true) ? { ...station, sessions: listedSessions(station.sessions) } : station,
  )
