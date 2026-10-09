import { createContext, useContext } from "react"

import { EmptyState, Press } from "../../../kit/src/index"
import type { TendBoardStation } from "../../../protocol/src/client"
import { boardAt } from "./board-link-standing"
import { useBoardPlaces } from "./board-places-port"
import type { BoardHolder } from "../../../boards/src/board-holder"
import { targetOfRef, type BoardRef } from "../../../boards/src/board-holder"

export type BoardInWindow = { readonly board: string; readonly monitor: string | undefined }

export type BoardWindowsPort = {
  readonly carryOut: (ref: BoardRef, screen: { readonly x: number; readonly y: number }) => void
  readonly windowOf: (holder: BoardHolder) => BoardInWindow | null
  readonly bringBack: (holder: BoardHolder) => void
}

export const BoardWindows = createContext<BoardWindowsPort | null>(null)

export const useBoardWindows = (): BoardWindowsPort | null => useContext(BoardWindows)

export type PaneHolder = {
  readonly holder: BoardHolder
  readonly away: BoardInWindow | null
  readonly bringBack: () => void
}

export const usePaneHolder = (own: BoardHolder): PaneHolder => {
  const places = useBoardPlaces()
  const windows = useBoardWindows()
  const holder = places === null || places.shows === null ? own : places.shows
  if (windows === null) return { holder, away: null, bringBack: () => {} }
  return { holder, away: windows.windowOf(holder), bringBack: () => windows.bringBack(holder) }
}

export function HeldInWindow({
  stations,
  holder,
  away,
  onBringBack,
}: {
  readonly stations: readonly TendBoardStation[]
  readonly holder: BoardHolder
  readonly away: BoardInWindow
  readonly onBringBack: () => void
}) {
  const name = boardAt(stations)(targetOfRef({ holder, board: away.board }))?.name ?? away.board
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
        {`${name} · ${away.monitor ?? "in its own window"}`}
      </EmptyState>
    </div>
  )
}
