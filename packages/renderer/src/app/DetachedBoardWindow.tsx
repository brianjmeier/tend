/**
 * The sheet in a window of its own (h4 DETACH; gen_board.py board_window):
 * the window owns ONE session. Its title strip = Tend · session name ·
 * machine · › sheet name · state · Bring back · ×; under it the same sheet
 * beside the same narrow chat column, read live off the daemon the main
 * window reads and patched through the same verb. A linked card's click
 * here opens that session in the MAIN window's focused pane and raises it
 * — the window keeps belonging to one session. Closing the window (Bring
 * back, ×, the OS) brings the sheet back to the pane; rename, archive and
 * kill follow the session, so a session that leaves the board takes the
 * window with it.
 *
 * The window knows only its handle from its URL. What it holds comes from
 * the remembered document at boot and from the main window afterwards.
 */

import { useEffect, useState, useSyncExternalStore } from "react"

import { readBoardPreferences, subscribeBoardPreferences } from "../boards/board-preferences"
import { useBoardZoom } from "../boards/use-board-zoom"
import { BoardCanvas } from "../boards/LazyBoardCanvas"
import { DESKTOP_HAND } from "../boards/BoardHands"
import type { TendBoardSession, TendClientPort } from "../../../protocol/src/client"
import { openExternalHref } from "../platform/external-links"
import { fileLinkHostOf } from "../platform/machine-file-links"
import { Banner, cx, Icon, IconButton, Press, StateDot } from "../../../kit/src/index"
import { Opening } from "../shell/Opening"
import { useNow } from "../shell/clock"
import { detachedWindowPort, type BoardRef } from "../boards/own-window"
import { shortMachine } from "../sessions/names"
import { SessionSurface } from "../sessions/SessionSurface"
import { CHAT_MIN_PX, DIVIDER_PX } from "../sheet/divider"
import { SheetSplit } from "../sheet/SheetSplit"
import { sessionState, stateWord } from "../shell/sidebar-model"
import { detachedHeadStyle, shellKindOf } from "../shell/window-chrome"
import { TendViewProvider } from "../../../kit/src/index"
import { reducedMotionIsRequested } from "../../../kit/src/screen"

const rememberedBoards = (windowId: string): readonly BoardRef[] => {
  for (const memory of readBoardPreferences().detached ?? []) {
    if (memory.subject.kind === "boards" && memory.subject.id === windowId) {
      return memory.subject.boards
    }
  }
  return []
}

/** The drawn window keeps a 280px chat column: the sheet's share of the
 *  window's width, less the divider. */
const shareForChat = (width: number): number =>
  width > CHAT_MIN_PX + DIVIDER_PX ? 1 - CHAT_MIN_PX / (width - DIVIDER_PX) : 0.7

export function DetachedBoardWindow({
  client,
  windowId,
}: {
  readonly client: TendClientPort
  /** The window's handle — what its URL and label name. */
  readonly windowId: string
}) {
  const state = useSyncExternalStore(client.subscribe, client.getState, client.getState)
  const now = useNow()
  useEffect(() => {
    void client.start()
  }, [client])
  /* ⌘+/⌘− here as in the main window, from the same remembered zoom; the
     strip makes room for the traffic lights at it (window-chrome.ts). */
  useBoardZoom()
  const zoom = useSyncExternalStore(subscribeBoardPreferences, readBoardPreferences, readBoardPreferences).zoom ?? 1
  const [held, setHeld] = useState<BoardRef | undefined>(() => rememberedBoards(windowId)[0])
  const [share, setShare] = useState(() => shareForChat(typeof window === "undefined" ? 1000 : window.innerWidth))
  /* The main window tells this one what it holds; nothing left closes it. */
  useEffect(() => {
    const port = detachedWindowPort()
    if (port === null) return
    let unsubscribe: (() => void) | undefined
    let cancelled = false
    void port
      .onBoards((next) => {
        if (next.length === 0) {
          void port.closeThis()
          return
        }
        setHeld(next[0])
      })
      .then((stop) => {
        if (cancelled) stop()
        else unsubscribe = stop
      })
    /* Where this window stands, for the main window's dock (h4). */
    void port.monitorName().then((name) => port.tellMonitor(name))
    return () => {
      cancelled = true
      unsubscribe?.()
    }
  }, [])

  const stations = state.snapshot?.stations ?? []
  const sessions = stations.flatMap((station) => station.sessions)
  const sessionsById = new Map(sessions.map((session) => [session.id, session] as const))
  const resolveSession = (id: string): TendBoardSession | undefined => sessionsById.get(id)
  const session = held === undefined ? undefined : resolveSession(held.sessionId)
  const home = stations.find((station) => station.sessions.some((candidate) => candidate.id === held?.sessionId))
  /* The pin's HOLDER routes a file link, not its declaration (298/299). */
  const sshHost = fileLinkHostOf(state.snapshot?.machinePins?.find((pin) => pin.stationId === home?.id))
  const name = session === undefined ? (held?.sessionId ?? "") : session.displayName || session.id
  /* The held board, or — archived — another of the session's; none left
     and the window goes with it. */
  const boards = session?.conversation?.boards ?? {}
  const shownId = held !== undefined && boards[held.boardId] !== undefined ? held.boardId : Object.keys(boards)[0]
  const board = shownId === undefined ? undefined : boards[shownId]
  const sheetName = board?.name ?? shownId ?? "Board"

  /* The window is named after what it shows. */
  useEffect(() => {
    if (held === undefined) return
    void detachedWindowPort()?.setTitle(`${name} · ${sheetName} — Tend`)
  }, [held, sheetName, name])

  /* The session left the board (archived, killed), or its last board did:
     the window goes with it. */
  const gone = state.snapshot !== undefined && held !== undefined && (session === undefined || (session.conversation !== undefined && shownId === undefined))
  useEffect(() => {
    if (gone) void detachedWindowPort()?.closeThis()
  }, [gone])

  const bringBack = () => void detachedWindowPort()?.closeThis()
  /* The harness pins the camera (visual.tsx `data-board-camera`). */
  const pinned = (typeof document === "undefined" ? undefined : document.documentElement.dataset.boardCamera)?.split(",").map(Number)
  const pinnedCamera = pinned !== undefined && pinned.length === 3 && pinned.every(Number.isFinite) ? { x: pinned[0]!, y: pinned[1]!, scale: pinned[2]! } : undefined
  const lifeState = session === undefined ? "gone" : sessionState(session)

  return (
    <div className="flex h-dvh min-h-0 flex-col bg-surface text-[13px] leading-[1.4] text-ink" data-detached-window="">
      {/* The title strip (drawn 44px): Tend · session · machine · › sheet · state · Bring back · × */}
      <div
        className="flex flex-none items-center gap-[10px] border-b border-line bg-paper pr-3"
        style={{ ...detachedHeadStyle(shellKindOf(), zoom, 14), ...(session?.subtitle === undefined ? {} : { minHeight: 60 }) }}
        data-tauri-drag-region=""
      >
        <span className="font-hand text-[19px] font-semibold text-ink" data-tauri-drag-region="">
          Tend
        </span>
        <span aria-hidden="true" className="h-[18px] w-px bg-line-strong" />
        <span className="text-muted">
          <Icon name="leaf" size={14} />
        </span>
        {/* One line (ledger 181 a): the session name truncates first, the
            crumb second; the sheet name never wraps. */}
        <span className="min-w-0 shrink-[3] truncate text-row-title font-semibold text-ink" data-board-owner={held?.sessionId} title={name}>
          {name}
          {session?.subtitle === undefined ? null : <span data-session-subtitle="" title={session.subtitle} className="block truncate text-meta font-normal text-muted">{session.subtitle}</span>}
        </span>
        {session === undefined ? null : (
          <span className="min-w-[48px] shrink truncate text-meta text-muted">
            {[home?.title, shortMachine(session.machine)].filter((part) => part !== undefined && part.length > 0).join(" · ")}
          </span>
        )}
        <span className="flex-none text-faint">›</span>
        <span className="inline-flex flex-none items-center gap-[6px] whitespace-nowrap text-ui text-ink">
          <Icon name="shapes" size={13} />
          {sheetName}
        </span>
        <span className="flex-1" data-tauri-drag-region="" />
        {session === undefined ? null : (
          <span className="inline-flex items-center gap-[6px] whitespace-nowrap text-meta text-muted">
            <StateDot state={lifeState} size={7} />
            {stateWord(lifeState)}
          </span>
        )}
        <Press kind="quiet" size="sm" icon="panel_left" onClick={bringBack}>
          Bring back
        </Press>
        <IconButton name="x" label="Close" size={14} onClick={bringBack} />
      </div>
      {state.snapshot === undefined ? (
        state.status === "connecting" ? (
          <Opening />
        ) : (
          <div className="flex flex-1 items-center justify-center gap-3 text-row-title text-muted" role="status">
            The board could not be loaded
          </div>
        )
      ) : held === undefined || session === undefined || home === undefined ? (
        <Banner tone="lost">This session left the board</Banner>
      ) : session.conversation?.boards === undefined || board === undefined || shownId === undefined ? (
        <Banner tone="lost">{`${name} · no board`}</Banner>
      ) : (
        <TendViewProvider
          runtime={{
            station: home,
            titleId: "window-title",
            openExternal: openExternalHref,
            dispatch: (action, input) => client.dispatchAction(home.id, action, input),
            now,
          }}
        >
          <SheetSplit
            className={cx("min-h-0")}
            share={share}
            onShare={setShare}
            sheet={
              <BoardCanvas
                key={`board-${held.sessionId}-${shownId}`}
                client={client}
                session={session}
                resolveSession={resolveSession}
                stations={stations}
                initialBoardId={shownId}
                {...(pinnedCamera === undefined ? {} : { initialCamera: pinnedCamera })}
                viewer={DESKTOP_HAND}
                fitting="whole"
                prefersReducedMotion={reducedMotionIsRequested}
                chips={false}
                {...(session.conversation.statusLine === undefined ? {} : { agentHand: session.conversation.statusLine })}
                /* A linked card's click opens in the MAIN window (h4); no
                   Delegate… here — the intake is the main window's. */
                onOpenSession={(id, how) => void detachedWindowPort()?.openSession(id, how === "tab" ? "tab" : "replace")}
                /* A file card pressed here brings its Worker's desk forward
                   in the main window, which is where a file can be shown at
                   all (DK-04). It does not yet OPEN the file there: the
                   shell has no way to ask a desk to open one, and adding it
                   is a decision of its own — see the ticket. Bringing the
                   desk forward is the reachable half, and better than a card
                   that does nothing. */
                onOpenCard={() => void detachedWindowPort()?.openSession(session.id, "replace")}
              />
            }
            chat={
              <SessionSurface
                key={session.id}
                client={client}
                session={session}
                station={home}
                {...(sshHost === undefined ? {} : { sshHost })}
                sessions={sessionsById}
                {...(state.snapshot.composer === undefined ? {} : { recents: state.snapshot.composer.recents })}
                onOpenSession={(id) => void detachedWindowPort()?.openSession(id, "replace")}
              />
            }
          />
        </TendViewProvider>
      )}
    </div>
  )
}
