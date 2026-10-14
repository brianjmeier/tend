
import type { TendBoardStation } from "../../../protocol/src/client"
import { isMachineAway } from "../shell/machine-reach"

export const liveSessionsOf = (station: TendBoardStation): number =>
  station.sessions.filter((session) => session.alive).length

export const isUnreachable = (station: TendBoardStation): boolean =>
  isMachineAway(station)

export const isStubStation = (station: TendBoardStation): boolean =>
  isUnreachable(station) && liveSessionsOf(station) === 0

export type ColumnWidth = "stub" | "wide" | "standard"

export const columnWidthOf = (station: TendBoardStation): ColumnWidth =>
  isStubStation(station)
    ? "stub"
    : liveSessionsOf(station) > 0
      ? "wide"
      : "standard"

