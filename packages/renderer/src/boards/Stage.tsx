
import { useEffect, useState, type ReactNode } from "react"

import type { TendAppearance } from "../platform/appearance"
import type { TendBoardSession, TendClientPort, TendBoardStation } from "../../../protocol/src/client"
import type { BoardShape } from "../../../boards/src/board-geometry"
import { BoardCanvas, preloadBoardCanvas } from "./LazyBoardCanvas"
import { holderKey, sameHolder, type BoardHolder } from "../../../boards/src/board-holder"
import { HeldInWindow, usePaneHolder } from "./board-windows"
import { DESKTOP_HAND, handFor } from "./hand"
import { companionOf, reducedMotionIsRequested, useScreen, type BoardCompanion } from "../../../kit/src/screen"
import { Banner, Desk, EmptyState, Press, type SessionOpening } from "../../../kit/src/index"
import type { BoardAim } from "../../../kit/src/desk"
import { Wait } from "../../../kit/src/loader"
import { rememberDeskFor } from "./desk-memory"
import { deskFilesFor } from "./desk-files-port"
import { useFirstBoard } from "./use-first-board"
import { RefusalToast } from "./RefusalToast"
import { TerminalAttachmentPanel } from "../platform/TerminalAttachmentPanel"

export type SheetFacts = {
  readonly focused?: boolean
  readonly openSessionIds?: ReadonlySet<string>
  readonly onDelegate?: (shape: BoardShape, boardId: string) => void
  readonly keys?: boolean
}

function FirstSessionBoard({ client, session, children }: { readonly client: TendClientPort; readonly session: TendBoardSession | undefined; readonly children: ReactNode }) {
  const { refusal, dismiss } = useFirstBoard(client, session)
  return <div className="flex min-h-0 min-w-0 flex-1 flex-col">{children}<RefusalToast refusal={refusal} onGone={dismiss} /></div>
}

export function Stage({
  client,
  appearance,
  session,
  station,
  resolveSession,
  stations,
  onOpenSession,
  boards: boardsWanted = true,
  visible,
  renderChat,
  sheet: sheetFacts,
  boardRequest,
  onBoardsChange,
  onTerminalState,
  sshHost,
}: {
  readonly sshHost: string | undefined
  readonly boardRequest?: { readonly id: number }
  readonly onBoardsChange?: (open: boolean) => void
  readonly onTerminalState?: (status: "connecting" | "ready" | "closed" | "failed") => void
  readonly renderChat: (className: string | undefined, drawer?: { readonly open: boolean; readonly onToggle: () => void; readonly onHide?: () => void }) => ReactNode
  readonly client: TendClientPort
  readonly appearance: TendAppearance
  readonly boards?: boolean
  readonly session: TendBoardSession | undefined
  readonly station?: TendBoardStation
  readonly resolveSession?: (id: string) => TendBoardSession | undefined
  readonly stations: readonly TendBoardStation[]
  readonly onOpenSession?: (id: string, how: SessionOpening) => void
  readonly sheet?: SheetFacts
  readonly visible: boolean
}) {
  const [waking, setWaking] = useState(false)
  const [refusal, setRefusal] = useState<string>()
  const screen = useScreen()
  const coarse = typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia("(pointer: coarse)").matches
  const frame = typeof window === "undefined" ? { width: 1024, height: 768 } : { width: window.innerWidth, height: window.innerHeight }
  const companion: BoardCompanion | undefined =
    screen.kind === "phone"
      ? "phone"
      : screen.kind === "tablet" || coarse
        ? companionOf(frame)
        : undefined
  const viewer = screen.kind === "desktop" ? DESKTOP_HAND : handFor(screen)
  const sessionId = session?.id
  const own: BoardHolder = { session: sessionId ?? "" }
  const pane = usePaneHolder(own, stations)
  const reveal = session?.reveal ?? null
  const revealHeldAway = pane.away !== null && reveal?.target.kind === "board" && reveal.target.board === pane.away.board
  const over = !sameHolder(pane.holder, own)
  const alive = session?.alive === true
  const conversation = session?.conversation !== undefined
  useEffect(() => {
    if (revealHeldAway) pane.focusAway()
  }, [reveal?.nonce, revealHeldAway])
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
    const boards = boardsWanted || over
    {
      const { holder, away, carryOut } = pane
      const pinned = typeof document === "undefined" ? undefined : document.documentElement.dataset.boardCamera
      const numbers = pinned?.split(",").map(Number)
      const initialCamera =
        numbers !== undefined && numbers.length === 3 && numbers.every(Number.isFinite)
          ? { x: numbers[0]!, y: numbers[1]!, scale: numbers[2]! }
          : undefined
      const statusLine = session.conversation.statusLine
      const canvas = (aim: BoardAim | null, needsRoom: (px: number) => void) => away === null ? (
        <FirstSessionBoard key={session.id} client={client} session={over ? undefined : session}>
        <BoardCanvas
          key={`board-${holderKey(holder)}${aim === null ? "" : `-${aim.board}`}`}
          client={client}
          {...(aim === null ? {} : { initialBoardId: aim.board, ...(aim.shape === null ? {} : { focus: { shape: aim.shape, element: aim.selector === null ? null : { selector: aim.selector }, nonce: aim.nonce } }) })}
          {...(over ? { address: holder } : { session })}
          viewer={viewer}
          fitting="whole"
          onNeedsRoom={needsRoom}
          prefersReducedMotion={reducedMotionIsRequested}
          {...(companion === "phone" ? { toolStripBottom: 12 } : {})}
          {...(companion === undefined ? {} : { companion })}
          {...(initialCamera === undefined ? {} : { initialCamera })}
          active={sheetFacts?.focused !== false}
          keys={sheetFacts?.keys !== false && companion === undefined}
          {...(statusLine === undefined || over ? {} : { agentHand: statusLine })}
          {...(sheetFacts?.openSessionIds === undefined ? {} : { openSessionIds: sheetFacts.openSessionIds })}
          {...(sheetFacts?.onDelegate === undefined ? {} : { onDelegate: sheetFacts.onDelegate })}
          {...(resolveSession === undefined ? {} : { resolveSession })}
          stations={stations}
          {...(onOpenSession === undefined ? {} : { onOpenSession })}
          {...(carryOut === null ? {} : { onCarryOut: (screen: { readonly x: number; readonly y: number }, boardId: string) => carryOut(boardId, screen) })}
        />
        </FirstSessionBoard>
      ) : null
      return (
        <section
          className="relative flex min-h-0 min-w-0 flex-auto flex-row items-stretch overflow-hidden"
          data-board={boards && away === null ? "" : undefined}
          data-sheet-out={away === null ? undefined : ""}
          aria-label={`${name} on stage`}
        >
          <Desk
            key={session.id}
            label={name}
            sessionId={session.id}
            remembered={session.desk}
            revision={session.conversation.revision}
            onRemember={(bytes) => rememberDeskFor(client)(session.id, bytes)}
            files={deskFilesFor(client, session, sshHost)}
            boardOpen={boards}
            {...(onBoardsChange === undefined ? {} : { onBoardOpenChange: onBoardsChange })}
            {...(boardRequest === undefined ? {} : { boardRequest })}
            reveal={revealHeldAway ? null : reveal}
            board={(aim, needsRoom) => away === null ? canvas(aim, needsRoom) : <HeldInWindow away={away} onBringBack={pane.bringBack} />}
            chat={renderChat(undefined)}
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
              client.sessions.revive(session.id, "continue").catch((error: unknown) => {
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
