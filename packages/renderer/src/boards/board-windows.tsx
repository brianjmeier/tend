import { createContext, useContext } from "react"

import { EmptyState, Press } from "../../../kit/src/index"
import type { TendBoardStation } from "../../../protocol/src/client"
import { heldIn } from "./board-link-standing"
import type { PlaceHolder } from "./board-places"
import { targetOfBoardRef, type BoardRef } from "./own-window"

export type BoardInWindow = { readonly board: string; readonly monitor: string | undefined }

export type BoardWindowsPort = {
  readonly carryOut: (ref: BoardRef, screen: { readonly x: number; readonly y: number }) => void
  readonly windowOf: (holder: PlaceHolder) => BoardInWindow | null
  readonly bringBack: (holder: PlaceHolder) => void
}

export const BoardWindows = createContext<BoardWindowsPort | null>(null)

export const useBoardWindows = (): BoardWindowsPort | null => useContext(BoardWindows)

export function HeldInWindow({
  stations,
  holder,
  away,
  onBringBack,
}: {
  readonly stations: readonly TendBoardStation[]
  readonly holder: PlaceHolder
  readonly away: BoardInWindow
  readonly onBringBack: () => void
}) {
  const held = heldIn(stations)(targetOfBoardRef({ holder, board: away.board }))
  const name = (held !== undefined && Object.hasOwn(held.boards, away.board) ? held.boards[away.board]?.name : undefined) ?? away.board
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
