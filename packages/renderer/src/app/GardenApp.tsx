import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode, type RefObject } from "react"

import "../../../kit/src/design-system.css"
import { TendViewProvider } from "../../../kit/src/index"
import { EmptyState } from "../../../kit/src/rows"
import { answerOf, boardsOf, gardenOf, GardenShell, useTabs, type Act, type Acts, type CanvasNote, type Opening, type Tab, type TendAsks } from "../../../gardens/src/index"
import { boardElementSelector } from "../../../boards/src/board-geometry"
import type { BoardAim } from "../../../kit/src/desk"
import { reducedMotionIsRequested } from "../../../kit/src/screen"
import type { TendBoardSession, TendBoardSnapshot, TendBoardStation, TendClientPort } from "../../../protocol/src/client"
import { HOME_GARDEN_ID } from "../../../protocol/src/garden-home"
import { DESKTOP_HAND } from "../boards/hand"
import { BoardCanvas } from "../boards/LazyBoardCanvas"
import { aimedCanvasOf } from "../boards/board-aim"
import { RefusalToast } from "../boards/RefusalToast"
import { useFirstBoard } from "../boards/use-first-board"
import { openExternalHref } from "../platform/external-links"
import { SessionSurface } from "../sessions/SessionSurface"
import { renameAsPerson } from "../client/person-rename"
import { RenameSessionDialog } from "../shell/RenameSessionDialog"
import { ArchivePage } from "../shell/ArchivePage"
import { ChecksOffMarker } from "../shell/checks-off"
import { CommandPalette } from "../shell/CommandPalette"
import { shellCommandOf } from "../shell/keys"
import { useArchive, type ArchiveRow } from "../shell/use-archive"
import { usePaletteFeeds } from "../shell/use-palette-feeds"
import { restoreAndOpen } from "../shell/restore-session"
import { gardenPaletteSections, type GardenPaletteEntry } from "./garden-palette"
import { SpawnTendyDialog } from "./SpawnTendyDialog"
import { useNow } from "../shell/clock"
import { askKeyOf, groupAsksBySession, useOpenAsks, type OpenAsksSurface } from "../shell/use-open-asks"

export const HOME_OPENING: Opening = { open: [], active: { kind: "home" } }

const refused = (words: string): Promise<void> => Promise.reject(new Error(words))

type Handlers = { readonly [K in Act["kind"]]: (act: Extract<Act, { readonly kind: K }>) => Promise<void> | void }

const movesTabs = (act: Act): boolean => act.kind === "open" || act.kind === "open-at" || act.kind === "close"

type Jump = { readonly session: string; readonly aim: BoardAim }

const tendAsksOf = (surface: OpenAsksSurface): TendAsks => {
  if (surface.phase !== "ready") return surface
  return { phase: "ready", bySession: new Map(groupAsksBySession(surface.rows).map((group) => [group.sessionId, group.rows])) }
}

const NO_NAMES = (): string | undefined => undefined

const aModalIsOpen = (): boolean =>
  [...document.querySelectorAll('[role="dialog"][aria-modal="true"]')].some((dialog) => dialog.closest("[data-palette]") === null)

const useFocusWithin = (pane: RefObject<HTMLElement | null>): boolean => {
  const [within, setWithin] = useState(true)
  useLayoutEffect(() => {
    const owns = (target: EventTarget | null) => target === null || target === document.body || (target instanceof Node && pane.current?.contains(target) === true)
    setWithin(owns(document.activeElement))
    const moved = (event: FocusEvent) => setWithin(owns(event.target))
    const left = (event: FocusEvent) => {
      if (event.relatedTarget === null) setWithin(true)
    }
    document.addEventListener("focusin", moved)
    document.addEventListener("focusout", left)
    return () => {
      document.removeEventListener("focusin", moved)
      document.removeEventListener("focusout", left)
    }
  }, [pane])
  return within
}

function Canvas({ client, session, stations, notes, aim }: {
  readonly client: TendClientPort
  readonly session: TendBoardSession
  readonly stations: readonly TendBoardStation[]
  readonly notes: readonly CanvasNote[]
  readonly aim: BoardAim | null
}) {
  const { refusal, dismiss } = useFirstBoard(client, session)
  const pane = useRef<HTMLDivElement | null>(null)
  const keys = useFocusWithin(pane)
  return (
    <div ref={pane} className="contents">
      <BoardCanvas
        key={aim === null ? session.id : `${session.id}:${aim.board}`}
        {...aimedCanvasOf(aim)}
        notes={notes}
        client={client}
        session={session}
        stations={stations}
        viewer={DESKTOP_HAND}
        fitting="whole"
        prefersReducedMotion={reducedMotionIsRequested}
        active={keys}
        keys={keys}
      />
      <RefusalToast refusal={refusal} onGone={dismiss} />
    </div>
  )
}

function Archive({ client, snapshot, onOpen }: { readonly client: TendClientPort; readonly snapshot: TendBoardSnapshot; readonly onOpen: (tab: Tab) => void }) {
  const names = useRef(new Map<string, string>())
  const archive = useArchive(client, snapshot, (id) => onOpen({ kind: "tendy", id, name: names.current.get(id) ?? id }))
  const restore = (row: ArchiveRow) => {
    if (row.kind === "session") names.current.set(row.id, row.title)
    archive.restore(row)
  }
  return <ArchivePage surface={archive.surface} stations={snapshot.stations} onRestore={restore} onRemove={archive.remove} onClear={archive.clear} onRetry={() => void archive.read()} />
}

export function GardenApp({ client, opening }: { readonly client: TendClientPort; readonly opening: Opening }) {
  const state = useSyncExternalStore(client.subscribe, client.getState, client.getState)
  const now = useNow()
  const [refusal, setRefusal] = useState<string | null>(null)
  const [starting, setStarting] = useState<string | null>(null)
  const [renaming, setRenaming] = useState<TendBoardSession | null>(null)
  const [palette, setPalette] = useState<{ readonly query: string; readonly garden: string } | null>(null)
  const [jump, setJump] = useState<Jump | null>(null)
  useEffect(() => {
    void client.start()
  }, [client])
  const refuse = useCallback((error: unknown) => setRefusal(error instanceof Error ? error.message : String(error)), [])
  const feeds = usePaletteFeeds(client, palette !== null, refuse)
  const togglePalette = (garden: string) => setPalette(palette === null ? { query: "", garden } : null)
  const snapshot = state.snapshot
  const questions = useOpenAsks(client, snapshot)
  const tendAsks = useMemo(() => tendAsksOf(questions.surface), [questions.surface])
  const askRefusals = useRef(questions.refusals)
  useEffect(() => {
    const before = askRefusals.current
    askRefusals.current = questions.refusals
    const fresh = Object.entries(questions.refusals).find(([key, words]) => before[key] !== words)
    if (fresh !== undefined) setRefusal(fresh[1])
  }, [questions.refusals])
  const garden = useMemo(() => (snapshot === undefined ? undefined : gardenOf(snapshot)), [snapshot])
  const boardOf = useMemo(() => (garden === undefined ? undefined : boardsOf(garden, now, tendAsks)), [garden, now, tendAsks])
  const sessions = useMemo(() => new Map((snapshot?.stations ?? []).flatMap((station) => station.sessions.map((session) => [session.id, session] as const))), [snapshot])
  const renamedGone = renaming !== null && garden !== undefined && !sessions.has(renaming.id)
  const startingName = starting === null ? undefined : garden?.nameOf(starting)
  const startingGone = starting !== null && garden !== undefined && startingName === undefined
  useEffect(() => {
    if (renamedGone) setRenaming(null)
  }, [renamedGone])
  useEffect(() => {
    if (startingGone) setStarting(null)
  }, [startingGone])
  const tabs = useTabs(opening, garden === undefined ? NO_NAMES : garden.nameOf)
  const jumping = useRef<() => void>(() => {})
  useEffect(() => {
    const jump = (event: KeyboardEvent) => {
      if (event.repeat || event.defaultPrevented || shellCommandOf(event, false)?.kind !== "palette" || aModalIsOpen()) return
      event.preventDefault()
      jumping.current()
    }
    window.addEventListener("keydown", jump)
    return () => window.removeEventListener("keydown", jump)
  }, [])
  if (snapshot === undefined || garden === undefined || boardOf === undefined) {
    return (
      <div className="flex h-dvh items-center justify-center bg-paper text-ink" data-app="">
        <EmptyState icon="leaf">Connecting to Tend.</EmptyState>
      </div>
    )
  }
  const send = (sent: Promise<void>): Promise<void> => {
    sent.catch(refuse)
    return sent
  }
  const handlers: Handlers = {
    open: ({ tab }) => tabs.open(tab),
    "open-at": ({ tab, about }) => {
      setJump({ session: tab.id, aim: { board: about.board, shape: about.shape, selector: about.element === null ? null : boardElementSelector(about.element), nonce: (jump?.aim.nonce ?? 0) + 1 } })
      tabs.open(tab)
    },
    close: ({ tab }) => tabs.close(tab),
    "spawn": ({ garden: at }) => setStarting(at),
    jump: ({ garden: at }) => {
      if (starting === null) togglePalette(at)
    },
    rename: ({ tendy }) => setRenaming(garden.tendy(tendy)?.session ?? null),
    answer: ({ ask, option }) => {
      const answer = answerOf(garden, ask, option)
      if (answer === null) return send(refused("That ask was answered or withdrawn."))
      return send(client.chat.respond(answer.session, answer.request, { kind: "choice", value: answer.value }))
    },
    "answer-ask": ({ tendy, ask, value }) => {
      const row = questions.surface.phase === "ready" ? questions.surface.rows.find((each) => each.key === askKeyOf(tendy, ask)) : undefined
      if (row === undefined) return send(refused("That ask was answered or withdrawn."))
      questions.answer(row, [value])
    },
    "read-asks": () => questions.read(),
    move: ({ tendy, role }) => send(client.sessions.move(tendy, role)),
    adopt: ({ tendy, parent }) => send(client.gardens.adopt(tendy, parent)),
    restart: ({ tendy }) => send(client.sessions.restart(tendy)),
    archive: ({ tendy }) => send(client.sessions.archive(tendy)),
    "home-tendy": ({ tendy }) => send(client.gardens.setHomeTendy({ kind: "tendy", id: tendy })),
    drop: ({ garden: at, proposal }) => send(client.gardens.board.drop(at, proposal)),
    discard: ({ garden: at }) => send(client.gardens.board.discard(at)),
    lock: ({ garden: at }) => send(client.gardens.board.lock(at)),
  }
  const dispatch: Acts = (next) => {
    if (!movesTabs(next)) setRefusal(null)
    return (handlers[next.kind] as (act: Act) => Promise<void> | void)(next)
  }
  const board = boardOf(tabs.tabs.active)
  const onScreen = board === null ? HOME_GARDEN_ID : board.garden
  jumping.current = () => void dispatch({ kind: "jump", garden: onScreen })
  const openTendy = (id: string, name: string) => dispatch({ kind: "open", tab: { kind: "tendy", id, name } })
  const runPalette = (entry: GardenPaletteEntry) => {
    const { run } = entry
    setPalette(null)
    feeds.record(entry.id, palette?.query ?? "")
    if (run.kind === "restore") {
      restoreAndOpen(client.sessions, run.tendy, (id) => openTendy(id, run.name)).catch(refuse)
      return
    }
    void dispatch(run)
  }
  const conversation = (tendy: string, started: ReactNode) => {
    const found = garden.tendy(tendy)
    if (found === undefined) return null
    return (
      <TendViewProvider runtime={{ station: found.station, titleId: `conversation-${tendy}`, openExternal: openExternalHref, now }}>
        <SessionSurface key={found.session.id} client={client} session={found.session} station={found.station} sessions={sessions} deck={started} />
      </TendViewProvider>
    )
  }
  const canvas = (tendy: string, notes: readonly CanvasNote[]) => {
    const found = garden.tendy(tendy)
    if (found === undefined || found.session.conversation === undefined) return <EmptyState icon="shapes">This Tendy has no canvas.</EmptyState>
    return <Canvas client={client} session={found.session} stations={snapshot.stations} notes={notes} aim={jump?.session === tendy ? jump.aim : null} />
  }
  return (
    <div className="relative flex h-dvh flex-col" data-app="">
      <ChecksOffMarker stations={snapshot.stations} pins={garden.pins} client={client} onRefuse={refuse} />
      <GardenShell
        tabs={tabs.tabs}
        board={board}
        garden={onScreen}
        onAct={dispatch}
        surfaces={{ conversation, canvas }}
        archive={<Archive client={client} snapshot={snapshot} onOpen={(tab) => void dispatch({ kind: "open", tab })} />}
      />
      {palette === null ? null : (
        <CommandPalette
          title="Jump to a garden or a Tendy"
          placeholder="A Tendy's name, or Spawn a Tendy"
          query={palette.query}
          sections={gardenPaletteSections(palette.query, { garden, at: palette.garden, history: feeds.history, archived: feeds.archived, now })}
          onQuery={(query) => setPalette({ ...palette, query })}
          onRun={runPalette}
          onClose={() => setPalette(null)}
          onBack={null}
        />
      )}
      {starting === null || startingName === undefined ? null : (
        <SpawnTendyDialog
          key={starting}
          garden={startingName}
          roles={garden.rolesOffered(starting)}
          onStart={async (role, name) => {
            const { id } = await client.gardens.start({ role, name, parent: starting })
            setStarting(null)
            void openTendy(id, name)
          }}
          onCancel={() => setStarting(null)}
        />
      )}
      {renaming === null || renamedGone ? null : (
        <RenameSessionDialog name={renaming.displayName} onSave={(name) => renameAsPerson(client.sessions.rename, renaming, name)} onCancel={() => setRenaming(null)} />
      )}
      <RefusalToast refusal={refusal ?? undefined} onGone={() => setRefusal(null)} />
    </div>
  )
}
