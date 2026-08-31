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

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react"

import type { TendAppearance } from "./appearance"
import type { TendBoardSession, TendClientPort, TendBoardContext } from "./client"
import {
  CHAT_COLUMN_BOUNDS,
  readBoardPreferences,
  setChatColumn,
  subscribeBoardPreferences,
} from "./board-preferences"
import { AddBoardButton, BoardCanvas, startBoard } from "./boards/BoardCanvas"
import { DESKTOP_HAND } from "./boards/BoardHands"
import { ChatPanel } from "./chat/ChatPanel"
import { TendLoader } from "./tend-ui"
import { TerminalAttachmentPanel } from "./TerminalAttachmentPanel"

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
}: {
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
  /** Opens another session on the stage — a press on a linked shape. */
  readonly onOpenSession?: (id: string) => void
  /** The main window's visibility: a hidden app suspends the stage's
   *  attachment the same way the floating windows suspend theirs, so a
   *  closed-but-running Tend never keeps a PTY mirrored to nothing. */
  readonly visible: boolean
}) {
  const [waking, setWaking] = useState(false)
  const [refusal, setRefusal] = useState<string>()
  /* Starting the first board from the stage: the daemon's refusal (the
     eight-board cap, a resting daemon) prints beside the control. */
  const [boardRefusal, setBoardRefusal] = useState<string>()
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
    /* A conversation that holds boards splits the stage (Q2a): the Board
       takes the width the chat leaves, the chat keeps its column. No
       boards — the chat is the whole stage, exactly as before, plus the
       one press that starts a board. The split overrides the stage's own
       column with important utilities: `.stage` is an unlayered rule and
       would otherwise outrank the utilities layer. */
    const boards = session.conversation.boards !== undefined && boardsWanted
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
              {...(onCarryOutBoard === undefined
                ? {}
                : {
                    onCarryOut: (
                      screen: { readonly x: number; readonly y: number },
                      boardId: string,
                    ) => onCarryOutBoard(session.id, boardId, screen),
                  })}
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
        ) : (
          <div className="absolute left-2.5 top-1.5 z-[1] flex items-center gap-2">
            <AddBoardButton
              onPress={() => {
                setBoardRefusal(undefined)
                startBoard(client, session.id).done.catch((error: unknown) => {
                  setBoardRefusal(
                    error instanceof Error && error.message.length > 0 ? error.message : "refused",
                  )
                })
              }}
            />
            {boardRefusal === undefined ? null : (
              <p className="m-0 font-mono text-meta text-error-text" role="alert">
                {boardRefusal}
              </p>
            )}
          </div>
        )}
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
  return (
    <section className="stage" aria-label={`${name} on stage`}>
      <div className="stage__terminal">
        {/* Keyed on the session so switching focus in the rail opens the
            new session's attachment instead of writing into the old one. */}
        <TerminalAttachmentPanel
          key={session.id}
          client={client}
          attachmentId={session.id}
          appearance={appearance}
          visible={visible}
          /* The panel prints its own closed state; the stage holds. */
          onTerminated={() => {}}
        />
      </div>
    </section>
  )
}
