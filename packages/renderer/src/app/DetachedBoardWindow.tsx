
import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react"

import { readBoardPreferences, subscribeBoardPreferences } from "../boards/board-preferences"
import { useBoardZoom } from "../boards/use-board-zoom"
import { BoardCanvas } from "../boards/LazyBoardCanvas"
import { DESKTOP_HAND } from "../boards/BoardHands"
import type { TendBoardSession, TendBoardStation, TendClientPort } from "../../../protocol/src/client"
import { openExternalHref } from "../platform/external-links"
import { fileLinkHostOf } from "../platform/machine-file-links"
import { deskFilesFor } from "../boards/desk-files-port"
import { Banner, Desk, Icon, IconButton, Press, StateDot, type SessionOpening } from "../../../kit/src/index"
import { Opening } from "../shell/Opening"
import { useNow } from "../shell/clock"
import { besideThisWindow, detachedWindowLabel, detachedWindowPort } from "../boards/own-window"
import type { BoardRef } from "../../../boards/src/board-holder"
import { shortMachine } from "../sessions/names"
import { SessionSurface } from "../sessions/SessionSurface"
import { rememberDeskFor } from "../boards/desk-memory"
import { sessionState, stateWord } from "../shell/sidebar-model"
import { detachedHeadStyle, shellKindOf } from "../shell/window-chrome"
import { TendViewProvider } from "../../../kit/src/index"
import { reducedMotionIsRequested } from "../../../kit/src/screen"
import { BoardPlaces, type BoardPlacesPort } from "../boards/board-places-port"
import { usePanePlaces } from "../boards/use-pane-places"
import type { BoardHolder } from "../../../boards/src/board-holder"
import { boardElementSelector, type BoardRecord } from "../../../boards/src/board-geometry"
import type { PlaceTrail } from "../boards/board-places"
import { EMPTY_TRAIL } from "../shell/history"
import { sessionNameOf } from "../boards/board-link-standing"
import { isEditable, shellCommandOf } from "../shell/keys"

const rememberedBoards = (windowId: string): readonly BoardRef[] => {
  for (const memory of readBoardPreferences().detached ?? []) {
    if (memory.subject.kind === "boards" && memory.subject.id === windowId) {
      return memory.subject.boards
    }
  }
  return []
}

type Holding = {
  readonly session: TendBoardSession | undefined
  readonly station: TendBoardStation | undefined
  readonly owner: string | undefined
  readonly name: string
  readonly boards: Readonly<Record<string, BoardRecord>>
}

const NOT_HOLDING: Holding = { session: undefined, station: undefined, owner: undefined, name: "", boards: {} }

const holdingOf = (
  holder: BoardHolder,
  stations: readonly TendBoardStation[],
  resolveSession: (id: string) => TendBoardSession | undefined,
): Holding => {
  if ("station" in holder) {
    const station = stations.find((candidate) => candidate.id === holder.station)
    return { session: undefined, station, owner: holder.station, name: station?.title ?? holder.station, boards: station?.boards ?? {} }
  }
  const session = resolveSession(holder.session)
  return {
    session,
    station: undefined,
    owner: holder.session,
    name: session === undefined ? holder.session : sessionNameOf(session),
    boards: session?.conversation?.boards ?? {},
  }
}

const WINDOW_TAB = "window"

const HERE: readonly number[] = []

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
  const { session, station: heldStation, owner: holderId, name, boards } = held === undefined ? NOT_HOLDING : holdingOf(held.holder, stations, resolveSession)
  const home = heldStation ?? stations.find((station) => station.sessions.some((candidate) => candidate.id === session?.id))
  const sshHost = fileLinkHostOf(state.snapshot?.machinePins?.find((pin) => pin.stationId === home?.id))
  const fallbackId = heldStation === undefined ? Object.keys(boards)[0] : undefined
  const shownId = held !== undefined && Object.hasOwn(boards, held.board) ? held.board : fallbackId
  const board = shownId === undefined ? undefined : boards[shownId]
  const sheetName = board?.name ?? shownId ?? "Board"

  const sessionGone = session === undefined || (session.conversation !== undefined && shownId === undefined)
  const stationGone = heldStation === undefined || shownId === undefined
  const gone = state.snapshot !== undefined && held !== undefined && ("station" in held.holder ? stationGone : sessionGone)
  useEffect(() => {
    if (gone) void detachedWindowPort()?.closeThis()
  }, [gone])
  useEffect(() => {
    if (held === undefined || gone) return
    void detachedWindowPort()?.setTitle(`${name} · ${sheetName} — Tend`)
  }, [held, gone, sheetName, name])

  const [trail, setTrail] = useState<PlaceTrail>(EMPTY_TRAIL)
  const trailRef = useRef(trail)
  const panePlaces = usePanePlaces({
    trailAt: () => trailRef.current,
    keepTrail: (_path, next) => {
      trailRef.current = next
      setTrail(next)
    },
    stations,
    show: (_path, place) => {
      setHeld({ holder: place.holder, board: place.board })
      return { kind: "moved", tab: WINDOW_TAB, path: HERE }
    },
    openWindow: (ref) =>
      void detachedWindowPort()?.carryOut({
        from: detachedWindowLabel({ kind: "boards", id: windowId, boards: [] }),
        ref,
        screen: besideThisWindow(window),
      }),
  })
  const walkRef = useRef(panePlaces.walk)
  walkRef.current = panePlaces.walk
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const command = shellCommandOf(event, isEditable(event.target))
      if (command?.kind !== "place") return
      event.preventDefault()
      walkRef.current(HERE, WINDOW_TAB, command.delta)
    }
    window.addEventListener("keydown", onKeyDown)
    return () => window.removeEventListener("keydown", onKeyDown)
  }, [])
  const places: BoardPlacesPort = panePlaces.portOf(HERE, WINDOW_TAB)

  const bringBack = () => void detachedWindowPort()?.closeThis()
  const pinned = (typeof document === "undefined" ? undefined : document.documentElement.dataset.boardCamera)?.split(",").map(Number)
  const pinnedCamera = pinned !== undefined && pinned.length === 3 && pinned.every(Number.isFinite) ? { x: pinned[0]!, y: pinned[1]!, scale: pinned[2]! } : undefined
  const lifeState = session === undefined ? "gone" : sessionState(session)
  const runtimeOf = (station: TendBoardStation) => ({
    station,
    titleId: "window-title",
    openExternal: openExternalHref,
    dispatch: (action: string, input: object) => client.dispatchAction(station.id, action, input),
    now,
  })
  const openSessionHere = (id: string, how: SessionOpening) => void detachedWindowPort()?.openSession(id, how === "tab" ? "tab" : "replace")

  const canvasProps = {
    client,
    resolveSession,
    stations,
    ...(pinnedCamera === undefined ? {} : { initialCamera: pinnedCamera }),
    viewer: DESKTOP_HAND,
    fitting: "whole",
    prefersReducedMotion: reducedMotionIsRequested,
    chips: false,
    onOpenSession: openSessionHere,
  } as const

  const windowBody = (): ReactNode => {
    if (state.snapshot === undefined) {
      if (state.status === "connecting") return <Opening />
      return (
        <div className="flex flex-1 items-center justify-center gap-3 text-row-title text-muted" role="status">
          The board could not be loaded
        </div>
      )
    }
    if (heldStation !== undefined) {
      if (shownId === undefined) return <Banner tone="lost">{`${name} · no board`}</Banner>
      return (
        <TendViewProvider runtime={runtimeOf(heldStation)}>
          <section className="flex min-h-0 min-w-0 flex-1" aria-label={`${name} · ${sheetName}`}>
            <BoardPlaces.Provider value={places}>
              <BoardCanvas
                key={`board-station-${heldStation.id}-${shownId}`}
                {...canvasProps}
                address={{ station: heldStation.id }}
                initialBoardId={shownId}
              />
            </BoardPlaces.Provider>
          </section>
        </TendViewProvider>
      )
    }
    if (held === undefined || session === undefined || home === undefined) return <Banner tone="lost">This session left the board</Banner>
    if (session.conversation?.boards === undefined || board === undefined || shownId === undefined) return <Banner tone="lost">{`${name} · no board`}</Banner>
    const conversation = session.conversation
    return (
      <TendViewProvider runtime={runtimeOf(home)}>
        <Desk
          key={session.id}
          label={name}
          sessionId={session.id}
          remembered={session.desk}
          revision={session.conversation.revision}
          onRemember={(bytes) => rememberDeskFor(client)(session.id, bytes)}
          files={deskFilesFor(client, session, sshHost)}
          reveal={session.reveal ?? null}
          board={(aim, needsRoom) =>
            <BoardPlaces.Provider value={places}>
              <BoardCanvas
                key={`board-${session.id}-${aim?.board ?? shownId}`}
                {...canvasProps}
                session={session}
                initialBoardId={aim?.board ?? shownId}
                {...(aim === null || aim.shape === null ? {} : { focus: { shape: aim.shape, element: aim.element === null ? null : { selector: boardElementSelector(aim.element) }, nonce: aim.nonce } })}
                onNeedsRoom={needsRoom}
                {...(conversation.statusLine === undefined ? {} : { agentHand: conversation.statusLine })}
                onOpenCard={() => void detachedWindowPort()?.openSession(session.id, "replace")}
              />
            </BoardPlaces.Provider>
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
    )
  }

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
        <span className="min-w-0 shrink-[3] truncate text-row-title font-semibold text-ink" data-board-owner={holderId} title={name}>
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
      {windowBody()}
    </div>
  )
}
