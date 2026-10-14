import { createContext, useContext } from "react"

import { EmptyState, Press } from "../../../kit/src/index"
import type { TendBoardStation } from "../../../protocol/src/client"
import { boardAt } from "./board-link-standing"
import { useBoardPlaces } from "./board-places-port"
import type { BoardHolder, BoardRef } from "../../../boards/src/board-holder"

export type BoardInWindow = { readonly board: string; readonly monitor: string | undefined }

type Screen = { readonly x: number; readonly y: number }

export type BoardWindowsPort = {
  readonly carryOut: ((ref: BoardRef, screen: Screen) => void) | null
  readonly windowOf: (holder: BoardHolder) => BoardInWindow | null
  readonly bringBack: (holder: BoardHolder) => void
  readonly focus: (holder: BoardHolder) => void
}

export const NO_BOARD_WINDOWS: BoardWindowsPort = { carryOut: null, windowOf: () => null, bringBack: () => {}, focus: () => {} }

export const BoardWindows = createContext<BoardWindowsPort>(NO_BOARD_WINDOWS)

export const useBoardWindows = (): BoardWindowsPort => useContext(BoardWindows)

export type PaneAway = BoardInWindow & { readonly name: string }

export type PaneHolder = {
  readonly holder: BoardHolder
  readonly away: PaneAway | null
  readonly bringBack: () => void
  readonly focusAway: () => void
  readonly carryOut: ((board: string, screen: Screen) => void) | null
}

export const usePaneHolder = (own: BoardHolder, stations: readonly TendBoardStation[]): PaneHolder => {
  const places = useBoardPlaces()
  const windows = useBoardWindows()
  const holder = places === null || places.shows === null ? own : places.shows
  const away = windows.windowOf(holder)
  const { carryOut } = windows
  return {
    holder,
    away: away === null ? null : { ...away, name: boardAt(stations)({ holder, board: away.board })?.name ?? away.board },
    bringBack: () => windows.bringBack(holder),
    focusAway: () => windows.focus(holder),
    carryOut: carryOut === null ? null : (board, screen) => carryOut({ holder, board }, screen),
  }
}

export function HeldInWindow({ away, onBringBack }: { readonly away: PaneAway; readonly onBringBack: () => void }) {
  return (
    <div className="flex min-h-0 min-w-0 flex-1 items-center justify-center bg-paper" data-held-in-window="">
      <EmptyState
        icon="external"
        verb={
          <Press kind="quiet" size="sm" icon="panel_left" onClick={onBringBack}>
            Bring back
          </Press>
        }
      >
        {`${away.name} · ${away.monitor ?? "in its own window"}`}
      </EmptyState>
    </div>
  )
}
