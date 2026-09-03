/**
 * The stage: the opened session's terminal, whole.
 *
 * Focus mode's right-hand side is the terminal and nothing else — the main
 * character of the fold, filling every pixel that is not the rail. The way
 * back lives on that rail; operating the session (rename, archive, kill,
 * mail) belongs to the context's cards. There is deliberately no toolbar
 * here to compete with the screen a TUI is drawing.
 *
 * The stage is the shell's furniture — it is not a kit export and no
 * authored view renders here.
 *
 * A selection whose session has left the snapshot still holds the stage —
 * exiting on the session's behalf would yank the person out of a fold they
 * chose. The stage says what happened and the rail stays live beside it.
 *
 * A session that is present but resting — its agent finished, its terminal
 * closed — is not an error to apologize for: the stage offers Wake, which
 * revives it through the ordinary verb. The launch is replayed verbatim,
 * and a launch that pinned its conversation store resumes exactly where it
 * rested, so waking a reviewer is how a changed pull request gets its
 * second look without losing the first.
 */

import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react"

import type { TendAppearance } from "./appearance"
import type { TendBoardSession, TendClientPort, TendBoardContext } from "./client"
import {
  CHAT_COLUMN_BOUNDS,
  readBoardPreferences,
  setChatColumn,
  setSheetShare,
  subscribeBoardPreferences,
} from "./board-preferences"
import type { BoardShape } from "../../src/board-geometry"
import { BoardCanvas } from "./boards/BoardCanvas"
import { DESKTOP_HAND, handFor } from "./boards/hand"
import { ChatPanel } from "./chat/ChatPanel"
import { companionOf, useScreen, type BoardCompanion } from "./screen"
import { dockTooltip } from "./sheet/detach"
import { SheetSplit } from "./sheet/SheetSplit"
import { TendLoader, type SessionOpening } from "./tend-ui"
import { TerminalAttachmentPanel } from "./TerminalAttachmentPanel"

/** What the Stage 2 session pane knows of its sheet (h4): out in a window,
 *  the pane's place in the tree, the sessions open in panes, the verbs. */
export type SheetFacts = {
  /** The sheet is in a window of its own: the dock stands for it. */
  readonly detached?: { readonly monitor?: string; readonly onBringBack: () => void }
  /** Whether this pane is the focused one (the keys reach its sheet). */
  readonly focused?: boolean
  /** Sessions open in a pane right now (their cards wear the ring). */
  readonly openSessionIds?: ReadonlySet<string>
  /** Delegate… from a box: the intake with the box's words. */
  readonly onDelegate?: (shape: BoardShape, boardId: string) => void
  /** A hardware keyboard is present. */
  readonly keys?: boolean
}

export function Stage({
  client,
  appearance,
  session,
  context,
  resolveSession,
  contexts,
  onOpenSession,
  onCarryOutBoard,
  boards: boardsWanted = true,
  visible,
  renderChat,
  sheet: sheetFacts,
  onTerminalState,
}: {
  /** A shell's attachment state, lifted to the shell (G8, ledger 247). */
  readonly onTerminalState?: (status: "connecting" | "ready" | "closed" | "failed") => void
  /** The Stage 2 session surface (slice 2), handed the chat column's
   *  utilities beside a board and, on the phone's sheet, the drawer it
   *  stands in (page 3 M5); absent, today's ChatPanel draws (the desk). */
  readonly renderChat?: (className: string | undefined, drawer?: { readonly open: boolean; readonly onToggle: () => void }) => ReactNode
  readonly client: TendClientPort
  readonly appearance: TendAppearance
  /** Whether a conversation's whiteboards split the stage. The phone draws
   *  its boards on a screen of their own and asks for the chat alone. */
  readonly boards?: boolean
  /** A board tab let go past the window's edge: the drawing carried out
   *  into a window of its own at that screen point. */
  readonly onCarryOutBoard?: (
    sessionId: string,
    boardId: string,
    screen: { readonly x: number; readonly y: number },
  ) => void
  /** Absent when the focused session left the snapshot mid-focus. */
  readonly session: TendBoardSession | undefined
  /** The session's context as the snapshot holds it — its defaults are the
   *  chat's to show and set. Absent with the session. */
  readonly context?: TendBoardContext
  /** Any session on the snapshot by id — a Board's linked shapes
   *  print their session's name and state from it. */
  readonly resolveSession?: (id: string) => TendBoardSession | undefined
  /** The snapshot's contexts — what a Board's link picker offers. */
  readonly contexts?: readonly TendBoardContext[]
  /** Opens another session — a press on a linked shape: beside the sheet's
   *  pane, or as a tab with ⌘ (page 4 A). The phone ignores `how`. */
  readonly onOpenSession?: (id: string, how: SessionOpening) => void
  /** The Stage 2 sheet's facts (absent on the phone). */
  readonly sheet?: SheetFacts
  /** The main window's visibility: a hidden app suspends the stage's
   *  attachment the same way the floating windows suspend theirs, so a
   *  closed-but-running Tend never keeps a PTY mirrored to nothing. */
  readonly visible: boolean
}) {
  const [waking, setWaking] = useState(false)
  const [refusal, setRefusal] = useState<string>()
  /* The screen decides the sheet's companion (h7): the phone's 44px strip
     and drawer, the tablet's 40px cells, the desktop's every tool with key
     hints; and the hand it announces on the board (the daemon names it). */
  const screen = useScreen()
  const [drawerOpen, setDrawerOpen] = useState(false)
  /* A finger (a coarse pointer — the iPad in landscape is a compact
     desktop by width, T1) takes the touch strip too. */
  const coarse = typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia("(pointer: coarse)").matches
  /* No window in a test DOM: the desktop's frame stands in. */
  const frame = typeof window === "undefined" ? { width: 1024, height: 768 } : { width: window.innerWidth, height: window.innerHeight }
  const companion: BoardCompanion | undefined =
    screen.kind === "phone"
      ? "phone"
      : screen.kind === "tablet" || coarse
        ? companionOf(frame)
        : undefined
  const viewer = screen.kind === "desktop" ? DESKTOP_HAND : handFor(screen)
  /* The split between Board and chat: where the hand left the
     separator, remembered beside the rail's fold. */
  const preferences = useSyncExternalStore(subscribeBoardPreferences, readBoardPreferences, readBoardPreferences)
  const chatColumn = preferences.chatColumn
  const stageRef = useRef<HTMLElement>(null)
  const dragging = useRef<{ startX: number; startWidth: number } | null>(null)
  /** The canvas keeps at least this much of the stage. */
  const CANVAS_MIN_PX = 320
  const clampColumn = (width: number): number => {
    const stageWidth = stageRef.current?.getBoundingClientRect().width ?? 0
    const roomMax = stageWidth > 0 ? stageWidth - CANVAS_MIN_PX : CHAT_COLUMN_BOUNDS.maximum
    return Math.max(CHAT_COLUMN_BOUNDS.minimum, Math.min(CHAT_COLUMN_BOUNDS.maximum, roomMax, width))
  }
  /* The snapshot answers the wake: alive flipping true retires the waiting
     state, and the terminal below attaches on the same render. Switching to
     another session retires it too — the wait belonged to the old one. */
  const sessionId = session?.id
  const alive = session?.alive === true
  useEffect(() => {
    setWaking(false)
    setRefusal(undefined)
  }, [sessionId, alive])

  if (session === undefined) {
    return (
      <section className="stage" aria-label="Stage">
        <p className="stage__empty" role="status">
          This session left the board — closed, archived, or gone with its
          context. The rail beside is still live; Esc returns to Home.
        </p>
      </section>
    )
  }
  const name = session.displayName.length > 0 ? session.displayName : session.id
  /* A conversation session's stage is the chat, alive or resting — the
     panel itself offers wake-on-send, so the resting affordance below stays
     terminal-only. An rpc child has no TTY and there is deliberately no
     "Screen" toggle; the escape hatch is a sibling shell in the same cwd. */
  if (session.conversation !== undefined) {
    /* An open board workspace splits the stage: the Board takes the width
       the chat leaves, the chat keeps its column. The app-bar pen owns the
       open/close state; the stage only draws the state it was handed. */
    const drawings = session.conversation.boards ?? {}
    const boards = boardsWanted && Object.keys(drawings).length > 0
    /* The Stage 2 pane (h4): the sheet beside the chat on the divider, or
       the chat with the dock while the sheet is out. */
    if (renderChat !== undefined) {
      const firstBoard = Object.entries(drawings)[0]
      const sheetName = firstBoard?.[1].name ?? firstBoard?.[0] ?? "Board"
      const detached = sheetFacts?.detached
      /* The harness pins the camera (visual.tsx `data-board-camera`, "x,y,scale")
         so the drawn sheet lays where the artboard has it. */
      const pinned = typeof document === "undefined" ? undefined : document.documentElement.dataset.boardCamera
      const numbers = pinned?.split(",").map(Number)
      const initialCamera =
        numbers !== undefined && numbers.length === 3 && numbers.every(Number.isFinite)
          ? { x: numbers[0]!, y: numbers[1]!, scale: numbers[2]! }
          : undefined
      const canvas = boards && detached === undefined ? (
        <BoardCanvas
          key={`board-${session.id}`}
          client={client}
          session={session}
          viewer={viewer}
          {...(companion === undefined ? {} : { companion })}
          {...(initialCamera === undefined ? {} : { initialCamera })}
          active={sheetFacts?.focused !== false}
          keys={sheetFacts?.keys !== false && companion === undefined}
          {...(session.conversation.statusLine === undefined ? {} : { agentHand: session.conversation.statusLine })}
          {...(sheetFacts?.openSessionIds === undefined ? {} : { openSessionIds: sheetFacts.openSessionIds })}
          {...(sheetFacts?.onDelegate === undefined ? {} : { onDelegate: sheetFacts.onDelegate })}
          {...(resolveSession === undefined ? {} : { resolveSession })}
          {...(contexts === undefined ? {} : { contexts })}
          {...(onOpenSession === undefined ? {} : { onOpenSession })}
          {...(onCarryOutBoard === undefined
            ? {}
            : {
                onCarryOut: (screen: { readonly x: number; readonly y: number }, boardId: string) =>
                  onCarryOutBoard(session.id, boardId, screen),
              })}
        />
      ) : null
      return (
        <section
          ref={stageRef}
          className="stage relative flex-row! items-stretch!"
          data-board={boards && detached === undefined ? "" : undefined}
          data-sheet-out={detached === undefined ? undefined : ""}
          aria-label={`${name} on stage`}
        >
          <SheetSplit
            sheet={canvas}
            chat={renderChat(undefined, companion === "phone" && canvas !== null ? { open: drawerOpen, onToggle: () => setDrawerOpen((open) => !open) } : undefined)}
            {...(companion === "phone" ? { drawer: { open: drawerOpen } } : {})}
            {...(preferences.sheetShare === undefined ? {} : { share: preferences.sheetShare })}
            /* The tablet's session pane = the sheet + a 340px chat column
               (T1): the drawn share until the divider is dragged. */
            {...(preferences.sheetShare === undefined && screen.compact && screen.kind !== "phone" ? { chatPx: { row: 340, column: 300 } } : {})}
            onShare={setSheetShare}
            {...(detached === undefined
              ? {}
              : { dock: { name: sheetName, tooltip: dockTooltip(sheetName, detached.monitor), onBringBack: detached.onBringBack } })}
          />
        </section>
      )
    }
    return (
      <section
        ref={stageRef}
        className={boards ? "stage flex-row! items-stretch!" : "stage relative"}
        data-board={boards ? "" : undefined}
        aria-label={`${name} on stage`}
        /* The chat's column, as the hand left it — a custom property the
           split's rule reads; absent is the default split. */
        style={
          boards && chatColumn !== undefined
            ? ({ "--chat-column": `${chatColumn}px` } as React.CSSProperties)
            : undefined
        }
      >
        {boards ? (
          <>
            <BoardCanvas
              key={`board-${session.id}`}
              client={client}
              session={session}
              viewer={DESKTOP_HAND}
              {...(resolveSession === undefined ? {} : { resolveSession })}
              {...(contexts === undefined ? {} : { contexts })}
              {...(onOpenSession === undefined ? {} : { onOpenSession })}
              keys={false}
            />
            {/* The edge between the drawing and the chat is the hand's:
                drag it, double-click it to reset. Nothing scales; the
                canvas simply gets the room. */}
            <div
              className="relative z-[1] -mx-[3px] w-[7px] flex-none cursor-col-resize touch-none bg-[linear-gradient(to_right,transparent_3px,var(--color-hairline)_3px,var(--color-hairline)_4px,transparent_4px)] outline-none hover:bg-[linear-gradient(to_right,transparent_2px,var(--color-accent-line)_2px,var(--color-accent-line)_5px,transparent_5px)] focus-visible:bg-[linear-gradient(to_right,transparent_2px,var(--color-accent-line)_2px,var(--color-accent-line)_5px,transparent_5px)]"
              role="separator"
              aria-orientation="vertical"
              aria-label="Chat column"
              aria-valuenow={chatColumn ?? 0}
              aria-valuemin={CHAT_COLUMN_BOUNDS.minimum}
              aria-valuemax={CHAT_COLUMN_BOUNDS.maximum}
              tabIndex={0}
              onPointerDown={(event) => {
                if (event.button !== 0) return
                const chat = stageRef.current?.querySelector<HTMLElement>(":scope > .chat-panel")
                const measured = chat?.getBoundingClientRect().width ?? 0
                dragging.current = {
                  startX: event.clientX,
                  startWidth: measured > 0 ? measured : (chatColumn ?? CHAT_COLUMN_BOUNDS.minimum),
                }
                event.currentTarget.setPointerCapture?.(event.pointerId)
              }}
              onPointerMove={(event) => {
                const held = dragging.current
                if (held === null) return
                setChatColumn(clampColumn(held.startWidth - (event.clientX - held.startX)))
              }}
              onPointerUp={() => {
                dragging.current = null
              }}
              onDoubleClick={() => setChatColumn(null)}
            />
          </>
        ) : null}
        {/* Keyed on the session so switching focus opens the new session's
            stream instead of writing into the old one. */}
        <ChatPanel
          key={session.id}
          client={client}
          session={session}
          {...(context === undefined ? {} : { context })}
          {...(boards ? { className: "min-w-[360px] flex-none basis-[var(--chat-column,min(800px,46%))]" } : {})}
        />
      </section>
    )
  }
  if (!session.alive) {
    return (
      <section className="stage" aria-label={`${name} on stage`}>
        <div className="stage__resting">
          <p className="stage__empty" role="status">
            This session is resting — its agent finished and the terminal
            closed. Wake it to pick the same conversation back up.
          </p>
          {waking ? (
            <TendLoader label="Waking…" />
          ) : (
            <button
              className="compact-action"
              type="button"
              onClick={() => {
                setWaking(true)
                setRefusal(undefined)
                client.sessions.revive(session.id).catch((error: unknown) => {
                  setWaking(false)
                  setRefusal(
                    error instanceof Error && error.message.length > 0
                      ? error.message
                      : "Tend could not wake this session. Try again.",
                  )
                })
              }}
            >
              Wake
            </button>
          )}
          {refusal === undefined ? null : (
            <p className="stage__refusal" role="alert">
              {refusal}
            </p>
          )}
        </div>
      </section>
    )
  }
  /* A shell's pane (page 5 G7): the terminal on the tokens, whole. */
  return (
    <section className="flex min-h-0 min-w-0 flex-1 flex-col bg-paper" aria-label={`${name} on stage`} data-terminal-stage="">
      {/* Keyed on the session so switching focus in the rail opens the
          new session's attachment instead of writing into the old one. */}
      <TerminalAttachmentPanel
        key={session.id}
        client={client}
        attachmentId={session.id}
        appearance={appearance}
        visible={visible}
        machine={session.machine}
        /* The panel prints its own closed state; the stage holds. */
        onTerminated={() => {}}
        {...(onTerminalState === undefined ? {} : { onStateChange: onTerminalState })}
      />
    </section>
  )
}
