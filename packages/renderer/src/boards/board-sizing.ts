
import type { TendBoardStation } from "../../../protocol/src/client"

export const liveSessionsOf = (station: TendBoardStation): number =>
  station.sessions.filter((session) => session.alive).length

export const isUnreachable = (station: TendBoardStation): boolean =>
  station.frame?.kind === "reconnecting"

export const isStubStation = (station: TendBoardStation): boolean =>
  isUnreachable(station) && liveSessionsOf(station) === 0

export type ColumnWidth = "stub" | "wide" | "standard"

export const columnWidthOf = (station: TendBoardStation): ColumnWidth =>
  isStubStation(station)
    ? "stub"
    : liveSessionsOf(station) > 0
      ? "wide"
      : "standard"

