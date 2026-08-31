/**
 * The phone's chrome: what its app bar prints past Home, and the one column
 * its main holds (mobile §2 — Home's rows, one context wearing its own
 * title bar, the stage alone, or one whiteboard alone; the tablet with the
 * room for Home's rows beside the chosen context). Composition only — the
 * facts arrive as props from the app, which keeps the focus and workspace
 * state the desktop keeps.
 */

import { ArrowLeft, PenTool } from "lucide-react"
import type { ReactNode } from "react"

import { BoardScreen } from "./boards/BoardScreen"
import { BoardViewerChips } from "./boards/BoardHands"
import type {
  TendBoardContext,
  TendBoardMachinePin,
  TendBoardSession,
  TendBoardViewerFace,
  TendBoardViewerIdentity,
  TendClientPort,
} from "./client"
import { PhoneHome } from "./PhoneHome"
import { linkKind } from "./wire-path"
import type { PhoneRoute } from "./phone-route"
import { SessionState } from "./tend-ui"

/** The door this page came through, as a chip: `away` through the relay,
 *  `home` at the daemon's own address. */
export function LinkMark({ kind = linkKind() }: { readonly kind?: "home" | "away" }) {
  return (
    <span className="tend-chip tend-chip--neutral" data-link={kind}>
      {kind}
    </span>
  )
}

export function PhoneAppBar({
  route,
  backLabel,
  onBack,
  machine,
  session,
  sessionName,
  desk,
  boardIds,
  boardName,
  hand,
  onOpenBoard,
}: {
  readonly route: PhoneRoute
  readonly backLabel: string
  readonly onBack: () => void
  /** The context's machine at depth 1, when the board can name one. */
  readonly machine: string | undefined
  readonly session: TendBoardSession | undefined
  readonly sessionName: string | undefined
  readonly desk: string | undefined
  /** The staged session's whiteboards, by id. */
  readonly boardIds: readonly string[]
  /** The open board's name at depth 3. */
  readonly boardName: string | undefined
  /** This screen's hand — the face the daemon answered when it has, else
   *  what the screen announced. */
  readonly hand: { readonly kind: TendBoardViewerIdentity["kind"]; readonly name?: string }
  readonly onOpenBoard: (boardId: string) => void
}) {
  if (route.depth === 0) return null
  return (
    <>
      {/* One depth up: Home from a context, the context from its stage —
          the label is where the press lands. */}
      <button
        className="app-bar__back min-h-11"
        type="button"
        aria-label={`Back to ${backLabel}`}
        onClick={onBack}
      >
        <ArrowLeft size={14} aria-hidden="true" />
        <span className="max-w-36 overflow-hidden text-ellipsis whitespace-nowrap">
          {backLabel}
        </span>
      </button>
      {route.depth === 1 ? (
        machine === undefined ? null : (
          <span className="app-bar__session">{machine}</span>
        )
      ) : route.depth === 3 ? (
        <>
          {/* The board's name stands where the session's did; the session's
              state keeps the bar's end. */}
          <span className="app-bar__session">{boardName ?? route.boardId}</span>
          <BoardViewerChips
            viewers={session?.conversation?.boardViewers?.[route.boardId]}
            self={hand}
          />
          {session === undefined ? null : (
            <span className="ml-auto flex-none">
              <SessionState session={session} />
            </span>
          )}
        </>
      ) : (
        <>
          {sessionName === undefined ? null : (
            <span className="app-bar__session">{sessionName}</span>
          )}
          {desk === undefined ? null : <span className="app-bar__session">{desk}</span>}
          {session === undefined ? null : (
            <span className="ml-auto flex flex-none items-center gap-2">
              {/* The session's whiteboards, one press away: the count is the
                  data, the pen the verb. */}
              {boardIds.length === 0 ? null : (
                <button
                  className="icon-button"
                  type="button"
                  aria-label={`Open the board of ${sessionName ?? session.id}`}
                  data-boards-press={boardIds.length}
                  onClick={() => onOpenBoard(boardIds[0]!)}
                >
                  <PenTool size={16} aria-hidden="true" />
                </button>
              )}
              <SessionState session={session} />
            </span>
          )}
        </>
      )}
    </>
  )
}

export function PhoneColumn({
  route,
  tablet,
  client,
  session,
  hand,
  onOwnFace,
  contexts,
  orderedContexts,
  machinePins,
  onOpenContext,
  onOpenSession,
  renderContext,
  stage,
}: {
  readonly route: PhoneRoute
  readonly tablet: boolean
  readonly client: TendClientPort
  /** The staged session, when one stands. */
  readonly session: TendBoardSession | undefined
  readonly hand: TendBoardViewerIdentity
  /** The board screen telling the app its own face, for the bar's chips. */
  readonly onOwnFace?: (face: TendBoardViewerFace | undefined) => void
  readonly contexts: readonly TendBoardContext[]
  readonly orderedContexts: readonly TendBoardContext[]
  readonly machinePins: ReadonlyMap<string, TendBoardMachinePin>
  readonly onOpenContext: (contextId: string | null) => void
  /** A linked shape's card pressed on the board: its session takes the stage. */
  readonly onOpenSession: (contextId: string, sessionId: string) => void
  /** One context wearing its own title bar. */
  readonly renderContext: (contextId: string) => ReactNode
  /** The stage alone, as the desktop composes it. */
  readonly stage: ReactNode
}) {
  const contextColumn = (contextId: string) => (
    <div
      className="context-board flex-col! items-stretch! gap-2.5! px-3! pt-3! pb-4!"
      data-phone-context-id={contextId}
    >
      {renderContext(contextId)}
    </div>
  )
  if (route.depth === 3 && session !== undefined) {
    return (
      <div className="board-shell h-full min-h-0 items-stretch!" data-rail="folded">
        <BoardScreen
          client={client}
          session={session}
          boardId={route.boardId}
          viewer={hand}
          {...(onOwnFace === undefined ? {} : { onOwnFace })}
          resolveSession={(id) =>
            contexts.flatMap((context) => context.sessions).find((candidate) => candidate.id === id)
          }
          contexts={contexts}
          onOpenSession={(id) => {
            const home = contexts.find((context) =>
              context.sessions.some((candidate) => candidate.id === id),
            )
            if (home !== undefined) onOpenSession(home.id, id)
          }}
        />
      </div>
    )
  }
  if (route.depth >= 2) {
    return (
      <div className="board-shell" data-rail="folded">
        {stage}
      </div>
    )
  }
  if (tablet) {
    return (
      <div className="flex h-full min-h-0 items-stretch" data-tablet-home>
        <div className="w-[400px] flex-none overflow-y-auto border-r border-hairline">
          <PhoneHome
            contexts={orderedContexts}
            machinePins={machinePins}
            onOpen={onOpenContext}
            {...(route.depth === 1 ? { current: route.contextId } : {})}
          />
        </div>
        <div className="min-w-0 flex-1 overflow-y-auto">
          {route.depth === 1 ? contextColumn(route.contextId) : null}
        </div>
      </div>
    )
  }
  if (route.depth === 0) {
    return (
      <PhoneHome contexts={orderedContexts} machinePins={machinePins} onOpen={onOpenContext} />
    )
  }
  return contextColumn(route.contextId)
}
