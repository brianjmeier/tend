import type { TendBoardSession, TendBoardStation } from "./client"

export const listedSessions = <Session extends Pick<TendBoardSession, "unlisted">>(sessions: readonly Session[]): Session[] =>
  sessions.filter((session) => session.unlisted !== true)

export const listedStations = <Station extends Pick<TendBoardStation, "sessions">>(stations: readonly Station[]): readonly Station[] =>
  stations.some((station) => station.sessions.some((session) => session.unlisted === true))
    ? stations.map((station) => ({ ...station, sessions: listedSessions(station.sessions) }))
    : stations
