import { Maximize2, Minimize2, Minus, X } from "lucide-react"
import { useState } from "react"

import { ArtifactRenderer } from "./ArtifactPanel"
import {
  reservedBoardArtifactId,
  type TendArtifactCanvasMarks,
  type TendArtifactInteraction,
  type TendArtifactView,
  type TendClientPort,
  type TendSessionRefView,
} from "./client"
import type { TendAppearance } from "./appearance"
import { IconActionButton } from "./controls"
import { TerminalAttachmentPanel } from "./TerminalAttachmentPanel"

export type SessionWindowGeometry = {
  readonly x: number
  readonly y: number
  readonly width: number
  readonly height: number
  readonly maximized: boolean
}

/** What a session has written, as one window sees it. `fingerprint` comes from
 * the canvas snapshot and is therefore known the instant a window opens;
 * `views` land later, when the lazy fetch resolves (never, if it fails). */
export type SessionWindowArtifacts = {
  readonly sessionId: string
  readonly fingerprint: string
  readonly hasAsk: boolean
  readonly views: readonly TendArtifactView[]
}

export type SessionAttachmentWindowModel = {
  readonly attachmentId: string
  readonly title: string
  readonly contextTitle?: string
  readonly geometry: SessionWindowGeometry
  readonly minimized: boolean
  readonly zIndex: number
  /** The board sidebar is revealed. Only honored where the window has room for
   * both columns; where it does not, the titlebar toggle pulses instead. */
  readonly boardOpen: boolean
  /** The artifact fingerprint this window has already made a reveal decision
   * about. Any other is a write the user has not seen: it slides the board in. */
  readonly boardSeenFingerprint?: string
  /** The window opened onto already-written work and is still waiting for the
   * documents to decide whether the board is calling. */
  readonly boardArrivalPending: boolean
  /** How wide the user has dragged this window's board column. */
  readonly boardWidth: number
}

export const minSessionWindowWidth = 420
export const minSessionWindowHeight = 260

/** The board column's width before anyone drags it. */
export const boardSidebarWidth = 320
export const minBoardSidebarWidth = 240

/** The widest the board may be dragged inside a window: the terminal keeps its
 * minimum, and a maximized window measures against the viewport it fills. */
export const maxBoardSidebarWidth = (geometry: SessionWindowGeometry) =>
  Math.max(
    minBoardSidebarWidth,
    (geometry.maximized ? window.innerWidth : geometry.width) -
      minSessionWindowWidth,
  )

/** Maximized always has room; floating only when the terminal keeps its
 * minimum with the board column beside it. */
export const sessionWindowFitsBoard = (
  geometry: SessionWindowGeometry,
  boardWidth: number,
) =>
  geometry.maximized ||
  geometry.width >= minSessionWindowWidth + boardWidth

const arrowKeyDeltas: Readonly<Record<string, readonly [number, number]>> = {
  ArrowLeft: [-16, 0],
  ArrowRight: [16, 0],
  ArrowUp: [0, -16],
  ArrowDown: [0, 16],
}

/** The eight grab regions ringing an unmaximized window. Each letter names an
 * edge the drag moves; the letters a corner carries move together. */
const sessionWindowResizeEdges = [
  "n",
  "s",
  "e",
  "w",
  "ne",
  "nw",
  "se",
  "sw",
] as const

export type SessionWindowResizeEdge = (typeof sessionWindowResizeEdges)[number]

export function SessionAttachmentWindow({
  client,
  appearance,
  appVisible,
  sessionWindow,
  board,
  onRaise,
  onMoveStart,
  onResizeStart,
  onMoveBy,
  onResizeBy,
  onMaximize,
  onMinimize,
  onToggleBoard,
  onBoardInteract,
  onBoardMarks,
  onBoardResizeStart,
  onBoardResizeBy,
  onOpenSession,
  resolveSessionRef,
  onClose,
}: {
  readonly client: TendClientPort
  readonly appearance: TendAppearance
  readonly appVisible: boolean
  readonly sessionWindow: SessionAttachmentWindowModel
  readonly board?: SessionWindowArtifacts
  readonly onToggleBoard: (attachmentId: string) => void
  readonly onBoardInteract?: (
    sessionId: string,
    interaction: TendArtifactInteraction,
  ) => Promise<void>
  readonly onBoardMarks?: (
    sessionId: string,
    marks: TendArtifactCanvasMarks,
  ) => Promise<unknown>
  readonly onOpenSession?: (sessionId: string) => void
  readonly resolveSessionRef?: (
    sessionId: string,
  ) => TendSessionRefView | undefined
  readonly onRaise: (attachmentId: string) => void
  readonly onMoveStart: (
    event: React.PointerEvent<HTMLElement>,
    sessionWindow: SessionAttachmentWindowModel,
  ) => void
  readonly onResizeStart: (
    event: React.PointerEvent<HTMLElement>,
    sessionWindow: SessionAttachmentWindowModel,
    edge: SessionWindowResizeEdge,
  ) => void
  readonly onMoveBy: (attachmentId: string, dx: number, dy: number) => void
  readonly onResizeBy: (attachmentId: string, dw: number, dh: number) => void
  readonly onMaximize: (attachmentId: string) => void
  readonly onMinimize: (attachmentId: string) => void
  readonly onClose: (attachmentId: string) => void
  readonly onBoardResizeStart: (
    event: React.PointerEvent<HTMLElement>,
    sessionWindow: SessionAttachmentWindowModel,
  ) => void
  readonly onBoardResizeBy: (attachmentId: string, dw: number) => void
}) {
  const { geometry, boardWidth } = sessionWindow
  // Which of the session's artifacts the column is showing. Unset means "the
  // board, or whatever came first" — the choice only sticks once made, so a
  // session that later writes a board still opens on it.
  const [chosenArtifactId, setChosenArtifactId] = useState<string>()
  const views = board?.views ?? []
  const shown =
    views.find((view) => view.artifactId === chosenArtifactId) ??
    views.find((view) => view.artifactId === reservedBoardArtifactId) ??
    views[0]
  // Room decides where a wanted board goes: into the column, or into a pulse on
  // the titlebar toggle that says the board has something and the window is too
  // narrow to show it.
  const boardVisible =
    sessionWindow.boardOpen &&
    shown !== undefined &&
    sessionWindowFitsBoard(geometry, boardWidth)
  const boardCalling = sessionWindow.boardOpen && !boardVisible

  return (
    <section
      role="dialog"
      aria-modal="false"
      className={`session-window${
        geometry.maximized ? " session-window--maximized" : ""
      }${boardVisible ? " session-window--board" : ""}`}
      aria-label={`Session ${sessionWindow.title}`}
      data-attachment-id={sessionWindow.attachmentId}
      hidden={sessionWindow.minimized}
      style={
        geometry.maximized
          ? { zIndex: sessionWindow.zIndex }
          : {
              zIndex: sessionWindow.zIndex,
              left: geometry.x,
              top: geometry.y,
              width: geometry.width,
              height: geometry.height,
            }
      }
      onPointerDown={() => onRaise(sessionWindow.attachmentId)}
    >
      <header
        className="session-window__bar"
        role="group"
        tabIndex={0}
        aria-label={`Window frame for ${sessionWindow.title}. Arrow keys move the window; Shift plus arrow keys resize it.`}
        onFocus={() => onRaise(sessionWindow.attachmentId)}
        onPointerDown={(event) => onMoveStart(event, sessionWindow)}
        onKeyDown={(event) => {
          const delta = arrowKeyDeltas[event.key]
          if (delta === undefined || geometry.maximized) return
          event.preventDefault()
          event.stopPropagation()
          if (event.shiftKey) {
            onResizeBy(sessionWindow.attachmentId, delta[0], delta[1])
          } else {
            onMoveBy(sessionWindow.attachmentId, delta[0], delta[1])
          }
        }}
      >
        <h2
          title={
            sessionWindow.contextTitle === undefined
              ? sessionWindow.title
              : `${sessionWindow.contextTitle} / ${sessionWindow.title}`
          }
        >
          {sessionWindow.contextTitle === undefined ? null : (
            <>
              <span className="session-window__context">
                {sessionWindow.contextTitle}
              </span>
              {" / "}
            </>
          )}
          <span className="session-window__session">{sessionWindow.title}</span>
        </h2>
        <div className="session-window__actions">
          {board === undefined ? null : (
            <button
              className={`board-chip session-window__board-toggle${
                boardCalling ? " board-chip--call" : ""
              }`}
              type="button"
              aria-pressed={boardVisible}
              aria-label={
                boardCalling
                  ? `Show the board for ${sessionWindow.title}, needs you`
                  : boardVisible
                    ? `Hide the board for ${sessionWindow.title}`
                    : `Show the board for ${sessionWindow.title}`
              }
              title={boardVisible ? "Hide board" : "Show board"}
              // The bar owns pointerdown for window dragging; a press on the
              // toggle must not start one.
              onPointerDown={(event) => event.stopPropagation()}
              onClick={() => onToggleBoard(sessionWindow.attachmentId)}
            >
              board
            </button>
          )}
          <IconActionButton
            large
            label={`Return to canvas from ${sessionWindow.title}`}
            title="Return to canvas"
            onClick={() => onMinimize(sessionWindow.attachmentId)}
          >
            <Minus size={18} aria-hidden="true" />
          </IconActionButton>
          <IconActionButton
            large
            label={`${geometry.maximized ? "Restore" : "Maximize"} ${sessionWindow.title}`}
            title={geometry.maximized ? "Restore window" : "Maximize window"}
            onClick={() => onMaximize(sessionWindow.attachmentId)}
          >
            {geometry.maximized ? (
              <Minimize2 size={18} aria-hidden="true" />
            ) : (
              <Maximize2 size={18} aria-hidden="true" />
            )}
          </IconActionButton>
          <IconActionButton
            large
            label={`Close ${sessionWindow.title} window; the session keeps running`}
            title="Close window"
            onClick={() => onClose(sessionWindow.attachmentId)}
          >
            <X size={20} aria-hidden="true" />
          </IconActionButton>
        </div>
      </header>
      <TerminalAttachmentPanel
        client={client}
        appearance={appearance}
        attachmentId={sessionWindow.attachmentId}
        visible={appVisible && !sessionWindow.minimized}
        onTerminated={() => onClose(sessionWindow.attachmentId)}
      />
      {!boardVisible || board === undefined || shown === undefined ? null : (
        <aside
          className="session-window__board"
          aria-label={`Board for ${sessionWindow.title}`}
          // The column's track is `auto`, so the board's own width is what the
          // grid measures — one number, dragged directly.
          style={{ width: boardWidth }}
        >
          {/* The splitter between terminal and board. Dragging it left widens
              the board; arrow keys move it in the same direction, so the
              keyboard and the pointer agree about which way is wider. */}
          <div
            className="session-window__board-grip"
            role="separator"
            aria-orientation="vertical"
            aria-label={`Board width for ${sessionWindow.title}`}
            aria-valuenow={Math.round(boardWidth)}
            aria-valuemin={minBoardSidebarWidth}
            aria-valuemax={Math.round(maxBoardSidebarWidth(geometry))}
            tabIndex={0}
            onPointerDown={(event) => onBoardResizeStart(event, sessionWindow)}
            onKeyDown={(event) => {
              if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return
              event.preventDefault()
              event.stopPropagation()
              onBoardResizeBy(
                sessionWindow.attachmentId,
                event.key === "ArrowLeft" ? 16 : -16,
              )
            }}
          />
          <header className="session-window__board-bar">
            <span>
              {shown.artifactId === reservedBoardArtifactId
                ? "board"
                : shown.title}
              {" · revision "}
              {shown.revision}
            </span>
            <IconActionButton
              label={`Dismiss the board for ${sessionWindow.title}`}
              title="Dismiss board"
              onClick={() => onToggleBoard(sessionWindow.attachmentId)}
            >
              <X size={16} aria-hidden="true" />
            </IconActionButton>
          </header>
          {/* The chooser earns its row only when the session has written more
              than one thing; a lone board keeps the whole column. */}
          {views.length < 2 ? null : (
            <nav
              className="session-window__board-tabs"
              aria-label={`Choose what to show from ${sessionWindow.title}`}
            >
              {views.map((view) => (
                <button
                  key={view.artifactId}
                  className={`session-window__board-tab${
                    view.artifactId === shown.artifactId
                      ? " session-window__board-tab--selected"
                      : ""
                  }`}
                  type="button"
                  aria-current={
                    view.artifactId === shown.artifactId ? "page" : undefined
                  }
                  onClick={() => setChosenArtifactId(view.artifactId)}
                >
                  {view.artifactId === reservedBoardArtifactId
                    ? "board"
                    : view.title}
                </button>
              ))}
            </nav>
          )}
          <div className="session-window__board-surface">
            <ArtifactRenderer
              key={`${board.sessionId}:${shown.artifactId}:${shown.revision}`}
              artifactId={shown.artifactId}
              artifactRevision={shown.revision}
              document={shown.document}
              {...(onBoardInteract === undefined
                ? {}
                : {
                    onInteract: (interaction: TendArtifactInteraction) =>
                      onBoardInteract(board.sessionId, interaction),
                  })}
              {...(onBoardMarks === undefined
                ? {}
                : {
                    onCanvasMarks: (marks: TendArtifactCanvasMarks) =>
                      onBoardMarks(board.sessionId, marks),
                  })}
              {...(onOpenSession === undefined ? {} : { onOpenSession })}
              {...(resolveSessionRef === undefined ? {} : { resolveSessionRef })}
            />
          </div>
        </aside>
      )}
      {sessionWindowResizeEdges.map((edge) => (
        <span
          key={edge}
          className={`session-window__grip session-window__grip--${edge}`}
          data-resize-edge={edge}
          aria-hidden="true"
          onPointerDown={(event) => onResizeStart(event, sessionWindow, edge)}
        />
      ))}
    </section>
  )
}
