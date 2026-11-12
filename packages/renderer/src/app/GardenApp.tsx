import { useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type RefObject } from "react"

import "../../../kit/src/design-system.css"
import { TendViewProvider } from "../../../kit/src/index"
import { EmptyState } from "../../../kit/src/rows"
import { answerOf, boardsOf, gardenOf, GardenShell, gardenSnapshotOf, useTabs, type Act, type Acts, type Opening, type Tab } from "../../../gardens/src/index"
import { reducedMotionIsRequested } from "../../../kit/src/screen"
import type { TendBoardSession, TendBoardSnapshot, TendBoardStation, TendClientPort } from "../../../protocol/src/client"
import { NO_PALETTE_HISTORY, type PaletteHistory } from "../../../protocol/src/palette-history"
import { DESKTOP_HAND } from "../boards/hand"
import { BoardCanvas } from "../boards/LazyBoardCanvas"
import { RefusalToast } from "../boards/RefusalToast"
import { useFirstBoard } from "../boards/use-first-board"
import { openExternalHref } from "../platform/external-links"
import { SessionSurface } from "../sessions/SessionSurface"
import { renameAsPerson } from "../client/person-rename"
import { RenameSessionDialog } from "../shell/RenameSessionDialog"
import { ArchivePage } from "../shell/ArchivePage"
import { ChecksOffMarker } from "../shell/checks-off"
import { CommandPalette } from "../shell/CommandPalette"
import { useArchive, type ArchiveRow } from "../shell/use-archive"
import type { PaletteArchivedSession } from "../shell/palette-index"
import { restoreAndOpen } from "../shell/restore-session"
import { gardenPaletteSections, type GardenPaletteEntry } from "./garden-palette"
import { NewTendyDialog } from "./NewTendyDialog"
import { useNow } from "../shell/clock"

export const HOME_OPENING: Opening = { tabs: [], active: { kind: "home" } }

const refused = (words: string): Promise<void> => Promise.reject(new Error(words))

type Handlers = { readonly [K in Act["kind"]]: (act: Extract<Act, { readonly kind: K }>) => Promise<void> | void }

const movesTabs = (act: Act): boolean => act.kind === "open" || act.kind === "close"

const NO_NAMES = (): string | undefined => undefined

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

function Canvas({ client, session, stations }: { readonly client: TendClientPort; readonly session: TendBoardSession; readonly stations: readonly TendBoardStation[] }) {
  const { refusal, dismiss } = useFirstBoard(client, session)
  const pane = useRef<HTMLDivElement | null>(null)
  const keys = useFocusWithin(pane)
  return (
    <div ref={pane} className="contents">
      <BoardCanvas
        key={session.id}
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
  const [history, setHistory] = useState<PaletteHistory>(NO_PALETTE_HISTORY)
  const [archived, setArchived] = useState<readonly PaletteArchivedSession[]>([])
  useEffect(() => {
    void client.start()
  }, [client])
  const refuse = (error: unknown) => setRefusal(error instanceof Error ? error.message : String(error))
  const readHistory = () => client.paletteHistory.read().then(setHistory, refuse)
  const togglePalette = (garden: string) => {
    if (palette !== null) {
      setPalette(null)
      return
    }
    setPalette({ query: "", garden })
    void readHistory()
    client.sessions.archived().then(setArchived, refuse)
  }
  const snapshot = useMemo(() => (state.snapshot === undefined ? null : gardenSnapshotOf(state.snapshot)), [state.snapshot])
  const garden = useMemo(() => (snapshot === null ? null : gardenOf(snapshot)), [snapshot])
  const boardOf = useMemo(() => (snapshot === null || garden === null ? null : boardsOf(garden, snapshot, now)), [garden, snapshot, now])
  const sessions = useMemo(() => new Map((snapshot?.stations ?? []).flatMap((station) => station.sessions.map((session) => [session.id, session] as const))), [snapshot])
  const renamedGone = renaming !== null && snapshot !== null && !sessions.has(renaming.id)
  const startingName = starting === null ? undefined : garden?.nameOf(starting)
  const startingGone = starting !== null && garden !== null && startingName === undefined
  useEffect(() => {
    if (renamedGone) setRenaming(null)
  }, [renamedGone])
  useEffect(() => {
    if (startingGone) setStarting(null)
  }, [startingGone])
  const tabs = useTabs(opening, garden === null ? NO_NAMES : garden.nameOf)
  if (state.snapshot === undefined || snapshot === null || garden === null || boardOf === null) {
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
    close: ({ tab }) => tabs.close(tab),
    "new-tendy": ({ garden: at }) => setStarting(at),
    jump: ({ garden: at }) => {
      if (starting === null) togglePalette(at)
    },
    rename: ({ tendy }) => setRenaming(garden.tendy(tendy)?.session ?? null),
    answer: ({ ask, option }) => {
      const answer = answerOf(garden, ask, option)
      if (answer === null) return send(refused("That ask was answered or withdrawn."))
      return send(client.chat.respond(answer.session, answer.request, { kind: "choice", value: answer.value }))
    },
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
  const openTendy = (id: string, name: string) => dispatch({ kind: "open", tab: { kind: "tendy", id, name } })
  const runPalette = (entry: GardenPaletteEntry) => {
    const { run } = entry
    setPalette(null)
    client.paletteHistory.record(entry.id, palette?.query ?? "").then(readHistory, refuse)
    if (run.kind === "restore") {
      restoreAndOpen(client.sessions, run.tendy, (id) => openTendy(id, run.name)).catch(refuse)
      return
    }
    void dispatch(run)
  }
  const conversation = (tendy: string) => {
    const found = garden.tendy(tendy)
    if (found === undefined) return null
    return (
      <TendViewProvider runtime={{ station: found.station, titleId: `conversation-${tendy}`, openExternal: openExternalHref, now }}>
        <SessionSurface key={found.session.id} client={client} session={found.session} station={found.station} sessions={sessions} />
      </TendViewProvider>
    )
  }
  const canvas = (tendy: string) => {
    const found = garden.tendy(tendy)
    if (found === undefined || found.session.conversation === undefined) return <EmptyState icon="shapes">This Tendy has no canvas.</EmptyState>
    return <Canvas client={client} session={found.session} stations={snapshot.stations} />
  }
  return (
    <div className="relative flex h-dvh flex-col" data-app="">
      <ChecksOffMarker stations={snapshot.stations} pins={snapshot.machinePins} client={client} onRefuse={refuse} />
      <GardenShell
        tabs={tabs.tabs}
        nameOf={garden.nameOf}
        boardOf={boardOf}
        onAct={dispatch}
        conversation={conversation}
        canvas={canvas}
        archive={<Archive client={client} snapshot={state.snapshot} onOpen={(tab) => void dispatch({ kind: "open", tab })} />}
      />
      {palette === null ? null : (
        <CommandPalette
          title="Jump to a garden or a Tendy"
          placeholder="A Tendy's name, or New Tendy"
          query={palette.query}
          sections={gardenPaletteSections(palette.query, { garden, at: palette.garden, history, archived, now })}
          onQuery={(query) => setPalette({ ...palette, query })}
          onRun={runPalette}
          onClose={() => setPalette(null)}
          onBack={null}
        />
      )}
      {starting === null || startingName === undefined ? null : (
        <NewTendyDialog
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
