
import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react"

import type { TendAppearance } from "../platform/appearance"
import type { TendBoardSession, TendClientPort, TendBoardStation } from "../../../protocol/src/client"
import {
  readBoardPreferences,
  setChatColumn,
  setSheetShare,
  subscribeBoardPreferences,
} from "./board-preferences"
import type { BoardShape } from "../../../boards/src/board-geometry"
import { BoardCanvas, preloadBoardCanvas } from "./LazyBoardCanvas"
import { useBoardPlaces } from "./board-places-port"
import type { BoardRef } from "./own-window"
import type { BoardHolder } from "../../../boards/src/board-holder"
import { HeldInWindow, useBoardWindows } from "./board-windows"
import { DESKTOP_HAND, handFor } from "./hand"
import { companionOf, reducedMotionIsRequested, useScreen, type BoardCompanion } from "../../../kit/src/screen"
import { dockTooltip } from "../sheet/detach"
import { SheetSplit } from "../sheet/SheetSplit"
import { Banner, EmptyState, Press, type SessionOpening } from "../../../kit/src/index"
import { Wait } from "../../../kit/src/loader"
import { TerminalAttachmentPanel } from "../platform/TerminalAttachmentPanel"

export type SheetFacts = {
  readonly detached?: { readonly monitor?: string; readonly onBringBack: () => void }
  readonly focused?: boolean
  readonly openSessionIds?: ReadonlySet<string>
  readonly onDelegate?: (shape: BoardShape, boardId: string) => void
  readonly keys?: boolean
}

export function Stage({
  client,
  appearance,
  session,
  station,
  resolveSession,
  stations,
  onOpenSession,
  onCarryOutBoard,
  boards: boardsWanted = true,
  visible,
  renderChat,
  sheet: sheetFacts,
  onTerminalState,
}: {
  readonly onTerminalState?: (status: "connecting" | "ready" | "closed" | "failed") => void
  readonly renderChat: (className: string | undefined, drawer?: { readonly open: boolean; readonly onToggle: () => void; readonly onHide?: () => void }) => ReactNode
  readonly client: TendClientPort
  readonly appearance: TendAppearance
  readonly boards?: boolean
  readonly onCarryOutBoard?: (ref: BoardRef, screen: { readonly x: number; readonly y: number }) => void
  readonly session: TendBoardSession | undefined
  readonly station?: TendBoardStation
  readonly resolveSession?: (id: string) => TendBoardSession | undefined
  readonly stations?: readonly TendBoardStation[]
  readonly onOpenSession?: (id: string, how: SessionOpening) => void
  readonly sheet?: SheetFacts
  readonly visible: boolean
}) {
  const [waking, setWaking] = useState(false)
  const [refusal, setRefusal] = useState<string>()
  const screen = useScreen()
  const [drawerOpen, setDrawerOpen] = useState(false)
  const [drawerHeight, setDrawerHeight] = useState(0)
  const coarse = typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia("(pointer: coarse)").matches
  const frame = typeof window === "undefined" ? { width: 1024, height: 768 } : { width: window.innerWidth, height: window.innerHeight }
  const companion: BoardCompanion | undefined =
    screen.kind === "phone"
      ? "phone"
      : screen.kind === "tablet" || coarse
        ? companionOf(frame)
        : undefined
  const viewer = screen.kind === "desktop" ? DESKTOP_HAND : handFor(screen)
  const preferences = useSyncExternalStore(subscribeBoardPreferences, readBoardPreferences, readBoardPreferences)
  const stageRef = useRef<HTMLElement>(null)
  const over = useBoardPlaces()?.over ?? null
  const windows = useBoardWindows()
  const sessionId = session?.id
  const alive = session?.alive === true
  const conversation = session?.conversation !== undefined
  useEffect(() => {
    if (conversation && visible) void preloadBoardCanvas().catch(() => {})
  }, [conversation, visible])
  useEffect(() => {
    setWaking(false)
    setRefusal(undefined)
  }, [sessionId, alive])

  if (session === undefined) {
    return (
      <section className="flex min-h-0 min-w-0 flex-auto flex-col bg-paper" aria-label="Stage">
        <Banner tone="lost">This session left the board</Banner>
      </section>
    )
  }
  const name = session.displayName.length > 0 ? session.displayName : session.id
  if (session.conversation !== undefined) {
    const drawings = session.conversation.boards ?? {}
    const boards = (boardsWanted && Object.keys(drawings).length > 0) || over !== null
    {
      const firstBoard = Object.entries(drawings)[0]
      const sheetName = firstBoard?.[1].name ?? firstBoard?.[0] ?? "Board"
      const detached = sheetFacts?.detached
      const pinned = typeof document === "undefined" ? undefined : document.documentElement.dataset.boardCamera
      const numbers = pinned?.split(",").map(Number)
      const initialCamera =
        numbers !== undefined && numbers.length === 3 && numbers.every(Number.isFinite)
          ? { x: numbers[0]!, y: numbers[1]!, scale: numbers[2]! }
          : undefined
      const holder: BoardHolder = over === null ? { session: session.id } : { station: over }
      const overAway = over === null ? null : (windows?.windowOf(holder) ?? null)
      const away = windows === null || overAway === null ? null : (
        <HeldInWindow stations={stations ?? []} holder={holder} away={overAway} onBringBack={() => windows.bringBack(holder)} />
      )
      const canvas = away ?? (boards && detached === undefined ? (
        <BoardCanvas
          key={over === null ? `board-${session.id}` : `board-station-${over}`}
          client={client}
          {...(over === null ? { session } : { address: { station: over } })}
          viewer={viewer}
          fitting="whole"
          prefersReducedMotion={reducedMotionIsRequested}
          {...(preferences.sheetShare === 1 ? { toolStripBottom: 12 } : companion === "phone" ? { toolStripBottom: drawerHeight + 12 } : {})}
          {...(companion === undefined ? {} : { companion })}
          {...(initialCamera === undefined ? {} : { initialCamera })}
          active={sheetFacts?.focused !== false}
          keys={sheetFacts?.keys !== false && companion === undefined}
          {...(session.conversation.statusLine === undefined || over !== null ? {} : { agentHand: session.conversation.statusLine })}
          {...(sheetFacts?.openSessionIds === undefined ? {} : { openSessionIds: sheetFacts.openSessionIds })}
          {...(sheetFacts?.onDelegate === undefined ? {} : { onDelegate: sheetFacts.onDelegate })}
          {...(resolveSession === undefined ? {} : { resolveSession })}
          {...(stations === undefined ? {} : { stations })}
          {...(onOpenSession === undefined ? {} : { onOpenSession })}
          {...(onCarryOutBoard === undefined
            ? {}
            : {
                onCarryOut: (screen: { readonly x: number; readonly y: number }, boardId: string) =>
                  onCarryOutBoard({ holder, board: boardId }, screen),
              })}
        />
      ) : null)
      return (
        <section
          ref={stageRef}
          className="relative flex min-h-0 min-w-0 flex-auto flex-row items-stretch overflow-hidden"
          data-board={boards && detached === undefined ? "" : undefined}
          data-sheet-out={detached === undefined ? undefined : ""}
          aria-label={`${name} on stage`}
        >
          <SheetSplit
            sheet={canvas}
            chat={renderChat(undefined, companion === "phone" && canvas !== null ? { open: drawerOpen, onHide: () => setSheetShare(1), onToggle: () => setDrawerOpen((open) => !open) } : undefined)}
            {...(companion === "phone" ? { drawer: { open: drawerOpen }, onDrawerHeight: setDrawerHeight } : {})}
            {...(preferences.sheetShare === undefined ? {} : { share: preferences.sheetShare })}
            {...(preferences.sheetShare === undefined && screen.compact && screen.kind !== "phone" ? { chatPx: { row: 340, column: 300 } } : {})}
            onShare={setSheetShare}
            {...(detached === undefined
              ? {}
              : { dock: { name: sheetName, tooltip: dockTooltip(sheetName, detached.monitor), onBringBack: detached.onBringBack } })}
          />
        </section>
      )
    }
    return null
  }
  if (!session.alive && waking) {
    return (
      <section className="flex min-h-0 min-w-0 flex-1 flex-col bg-paper" aria-label={`${name} on stage`} data-terminal-stage="" data-waking="">
        <div className="flex min-h-0 flex-1 flex-col" data-terminal="" data-terminal-state="connecting">
          <Wait busy immediate size="sm" className="flex h-8 flex-none items-center px-5 text-ui text-muted">
            opening
          </Wait>
          <div className="min-h-0 flex-1 px-5 py-3" role="log" aria-label="Live session terminal" aria-live="off" />
        </div>
      </section>
    )
  }
  if (!session.alive) {
    return (
      <section className="flex min-h-0 min-w-0 flex-auto flex-col bg-paper" aria-label={`${name} on stage`} data-resting-shell="">
        <EmptyState icon="terminal">resting</EmptyState>
        <div className="flex flex-col items-center gap-3 pb-4">
          <Press
            kind="primary"
            size="md"
            icon="play"
            onClick={() => {
              setWaking(true)
              setRefusal(undefined)
              client.sessions.revive(session.id).catch((error: unknown) => {
                setWaking(false)
                setRefusal(error instanceof Error && error.message.length > 0 ? error.message : "Tend could not wake this session.")
              })
            }}
          >
            Revive
          </Press>
          {refusal === undefined ? null : (
            <p className="m-0 max-w-[480px] text-center text-row-title text-red" role="alert">
              {refusal}
            </p>
          )}
        </div>
      </section>
    )
  }
  return (
    <section className="flex min-h-0 min-w-0 flex-1 flex-col bg-paper" aria-label={`${name} on stage`} data-terminal-stage="">
      {
}
      <TerminalAttachmentPanel
        key={session.id}
        client={client}
        attachmentId={session.id}
        appearance={appearance}
        visible={visible}
        machine={session.machine}
        onTerminated={() => {}}
        {...(onTerminalState === undefined ? {} : { onStateChange: onTerminalState })}
      />
    </section>
  )
}
