/**
 * Boards in a window of their own: one worker's drawing, or several boards
 * from several workers, each on a tab — read live off the same daemon the
 * main window reads, patched through the same verb. The bar prints WHOSE
 * board the active tab is — the worker, its state, the context it works in
 * and the machine — and the one press that folds the window away; the
 * boards never left their sessions, so closing this window forgets nothing.
 *
 * The window knows only its handle from its URL. What it holds comes from
 * the remembered document at boot and from the main window afterwards —
 * a tab dropped inside this window's frame is heard, not seen. A tab
 * dragged out past the window's edge is the main window's to place: this
 * window asks, and hears what it holds next.
 */

import { AppWindow, Leaf } from "lucide-react"
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react"

import { readBoardPreferences } from "./board-preferences"
import { BoardCanvas } from "./boards/BoardCanvas"
import { BoardViewerChips, DESKTOP_HAND } from "./boards/BoardHands"
import type { TendBoardSession, TendClientPort } from "./client"
import { useTabCarry } from "./boards/use-tab-carry"
import { detachedWindowPort, sameBoardRef, type BoardRef } from "./own-window"
import { SessionState, TendLoader, titleOf } from "./tend-ui"

const rememberedBoards = (windowId: string): readonly BoardRef[] => {
  for (const memory of readBoardPreferences().detached ?? []) {
    if (memory.subject.kind === "boards" && memory.subject.id === windowId) {
      return memory.subject.boards
    }
  }
  return []
}

export function DetachedBoardWindow({
  client,
  windowId,
}: {
  readonly client: TendClientPort
  /** The window's handle — what its URL and label name. */
  readonly windowId: string
}) {
  const state = useSyncExternalStore(client.subscribe, client.getState, client.getState)
  useEffect(() => {
    void client.start()
  }, [client])
  const [boards, setBoards] = useState<readonly BoardRef[]>(() => rememberedBoards(windowId))
  const [active, setActive] = useState<BoardRef | undefined>(() => rememberedBoards(windowId)[0])
  /* The main window tells this one what it holds; nothing left closes it. */
  useEffect(() => {
    const port = detachedWindowPort()
    if (port === null) return
    let unsubscribe: (() => void) | undefined
    let cancelled = false
    void port
      .onBoards((next) => {
        setBoards(next)
        if (next.length === 0) {
          void port.closeThis()
          return
        }
        setActive((current) =>
          current !== undefined && next.some((ref) => sameBoardRef(ref, current))
            ? current
            : next[next.length - 1],
        )
      })
      .then((stop) => {
        if (cancelled) stop()
        else unsubscribe = stop
      })
    return () => {
      cancelled = true
      unsubscribe?.()
    }
  }, [])

  const contexts = state.snapshot?.contexts ?? []
  const sessions = contexts.flatMap((context) => context.sessions)
  const resolveSession = (id: string): TendBoardSession | undefined =>
    sessions.find((candidate) => candidate.id === id)
  const session = active === undefined ? undefined : resolveSession(active.sessionId)
  const home = contexts.find((context) =>
    context.sessions.some((candidate) => candidate.id === active?.sessionId),
  )
  const name = session === undefined ? (active?.sessionId ?? "") : titleOf(session)
  const board = active === undefined ? undefined : session?.conversation?.boards?.[active.boardId]
  const oneWorker = new Set(boards.map((ref) => ref.sessionId)).size <= 1

  /* The window is named after what it shows: "<board> — <worker>". */
  useEffect(() => {
    if (active === undefined) return
    void detachedWindowPort()?.setTitle(`${board?.name ?? active.boardId} — ${name}`)
  }, [active, board?.name, name])

  /* A tab lifted past the slop follows the pointer as a ghost; let go past
     the window's edge it is carried out — the main window places it. */
  const tabCarry = useTabCarry<BoardRef>({
    same: sameBoardRef,
    onCarryOut: (ref, screen) => {
      void detachedWindowPort()?.carryOut({ from: "", ref, screen })
    },
  })
  const labelOf = useCallback(
    (ref: BoardRef): string => {
      const owner = resolveSession(ref.sessionId)
      const drawing = owner?.conversation?.boards?.[ref.boardId]
      const boardName = drawing?.name ?? ref.boardId
      return oneWorker || owner === undefined ? boardName : `${boardName} · ${titleOf(owner)}`
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [sessions, oneWorker],
  )

  return (
    <div className="tend-app flex flex-col">
      <header className="app-bar flex-none" data-tauri-drag-region>
        <div className="brand" aria-label="Tend" data-tauri-drag-region>
          <Leaf className="brand__mark" aria-hidden="true" />
        </div>
        {active === undefined ? null : (
          <span className="app-bar__session" data-tauri-drag-region data-board-owner={active.sessionId}>
            {name}
          </span>
        )}
        {session === undefined ? null : <SessionState session={session} />}
        {home === undefined ? null : (
          <span className="app-bar__session" data-tauri-drag-region data-board-context={home.id}>
            {home.title}
          </span>
        )}
        {session === undefined ? null : (
          <span className="tend-chip" data-machine={session.machine}>
            {session.machine}
          </span>
        )}
        {active === undefined || session?.conversation?.boards === undefined ? null : (
          <BoardViewerChips
            viewers={session.conversation.boardViewers?.[active.boardId]}
            self={DESKTOP_HAND}
          />
        )}
        <button
          className="app-bar__back"
          type="button"
          aria-label="Return to the session"
          title="Return to the session"
          onClick={() => void detachedWindowPort()?.closeThis()}
        >
          <AppWindow size={14} aria-hidden="true" />
          <span>Return</span>
        </button>
      </header>
      {boards.length > 0 ? (
        <div
          role="tablist"
          aria-label="Boards in this window"
          className="flex flex-none items-center gap-0.5 overflow-x-auto px-2.5 pt-1.5"
          data-window-boards={boards.length}
        >
          {boards.map((ref) => {
            const key = `${ref.sessionId}.${ref.boardId}`
            const selected = active !== undefined && sameBoardRef(ref, active)
            return (
              <button
                key={key}
                type="button"
                role="tab"
                aria-selected={selected}
                data-board-ref={key}
                className="inline-flex h-[26px] max-w-[280px] cursor-pointer items-center gap-1 rounded-control border border-transparent bg-transparent pl-2 pr-1.5 text-note font-medium text-muted transition-colors hover:bg-chip-bg hover:text-ink aria-selected:border-hairline aria-selected:text-ink"
                {...tabCarry.handlersFor(ref, () => setActive(ref))}
              >
                <span className="overflow-hidden text-ellipsis whitespace-nowrap">{labelOf(ref)}</span>
              </button>
            )
          })}
          {tabCarry.ghost === null ? null : (
            <span
              ref={tabCarry.ghostRef}
              data-board-tab-ghost=""
              aria-hidden="true"
              className="workspace-drag-ghost pointer-events-none fixed inline-flex items-center rounded-control border border-hairline bg-surface px-2 text-note font-medium text-ink"
              style={{
                left: tabCarry.ghost.x,
                top: tabCarry.ghost.y,
                width: tabCarry.ghost.width,
                height: tabCarry.ghost.height,
              }}
            >
              {labelOf(tabCarry.ghost.key)}
            </span>
          )}
        </div>
      ) : null}
      {state.snapshot === undefined ? (
        <div className="board-empty">
          <TendLoader label="Reading the board…" />
        </div>
      ) : active === undefined ? (
        <div className="board-empty">
          <h2 className="board-empty__title">Nothing is in this window.</h2>
        </div>
      ) : session === undefined ? (
        <div className="board-empty">
          <h2 className="board-empty__title">This session left the board.</h2>
        </div>
      ) : session.conversation?.boards === undefined || board === undefined ? (
        <div className="board-empty">
          <h2 className="board-empty__title">{name} has no such board.</h2>
        </div>
      ) : (
        /* The stage's own rule takes the whole screen; here it takes what
           the bar leaves, as the column's remaining row. */
        <section
          className="stage flex-row! items-stretch! h-auto! min-h-0 flex-1"
          data-board=""
          aria-label={`${name}'s board`}
        >
          <BoardCanvas
            key={`board-${active.sessionId}-${active.boardId}`}
            client={client}
            session={session}
            resolveSession={resolveSession}
            contexts={contexts}
            initialBoardId={active.boardId}
            tabs={false}
            viewer={DESKTOP_HAND}
            chips={false}
          />
        </section>
      )}
    </div>
  )
}
