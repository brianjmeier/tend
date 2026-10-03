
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

const shareForChat = (width: number): number =>
  width > CHAT_MIN_PX + DIVIDER_PX ? 1 - CHAT_MIN_PX / (width - DIVIDER_PX) : 0.7

export function DetachedBoardWindow({
  client,
  windowId,
}: {
  readonly client: TendClientPort
  readonly windowId: string
}) {
  const state = useSyncExternalStore(client.subscribe, client.getState, client.getState)
  const now = useNow()
  useEffect(() => {
    void client.start()
  }, [client])
  useBoardZoom()
  const zoom = useSyncExternalStore(subscribeBoardPreferences, readBoardPreferences, readBoardPreferences).zoom ?? 1
  const [held, setHeld] = useState<BoardRef | undefined>(() => rememberedBoards(windowId)[0])
  const [share, setShare] = useState(() => shareForChat(typeof window === "undefined" ? 1000 : window.innerWidth))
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
  const sshHost = fileLinkHostOf(state.snapshot?.machinePins?.find((pin) => pin.stationId === home?.id))
  const name = session === undefined ? (held?.sessionId ?? "") : session.displayName || session.id
  const boards = session?.conversation?.boards ?? {}
  const shownId = held !== undefined && boards[held.boardId] !== undefined ? held.boardId : Object.keys(boards)[0]
  const board = shownId === undefined ? undefined : boards[shownId]
  const sheetName = board?.name ?? shownId ?? "Board"

  useEffect(() => {
    if (held === undefined) return
    void detachedWindowPort()?.setTitle(`${name} · ${sheetName} — Tend`)
  }, [held, sheetName, name])

  const gone = state.snapshot !== undefined && held !== undefined && (session === undefined || (session.conversation !== undefined && shownId === undefined))
  useEffect(() => {
    if (gone) void detachedWindowPort()?.closeThis()
  }, [gone])

  const bringBack = () => void detachedWindowPort()?.closeThis()
  const pinned = (typeof document === "undefined" ? undefined : document.documentElement.dataset.boardCamera)?.split(",").map(Number)
  const pinnedCamera = pinned !== undefined && pinned.length === 3 && pinned.every(Number.isFinite) ? { x: pinned[0]!, y: pinned[1]!, scale: pinned[2]! } : undefined
  const lifeState = session === undefined ? "gone" : sessionState(session)

  return (
    <div className="flex h-dvh min-h-0 flex-col bg-surface text-[13px] leading-[1.4] text-ink" data-detached-window="">
      { }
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
        {
}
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
                onOpenSession={(id, how) => void detachedWindowPort()?.openSession(id, how === "tab" ? "tab" : "replace")}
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
