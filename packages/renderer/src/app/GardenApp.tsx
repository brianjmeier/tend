import { useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type RefObject } from "react"

import "../../../kit/src/design-system.css"
import { TendViewProvider } from "../../../kit/src/index"
import { EmptyState } from "../../../kit/src/rows"
import { answerOf, boardsOf, GardenShell, gardenSnapshotOf, rolesOffered, tendiesOf, type Act, type GardenShellHandle, type GardenSnapshot, type OpenTab, type Tab } from "../../../gardens/src/index"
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
import { gardenName, gardenPaletteSections, type GardenPaletteEntry } from "./garden-palette"
import { NewTendyDialog } from "./NewTendyDialog"
import { useNow } from "../shell/clock"

export type Opening = { readonly tabs: readonly OpenTab[]; readonly active: Tab }

export const HOME_OPENING: Opening = { tabs: [], active: { kind: "home" } }

const refused = (words: string): Promise<void> => Promise.reject(new Error(words))

const pressed = (client: TendClientPort, snapshot: GardenSnapshot, act: Act): Promise<void> | null => {
  if (act.kind === "drop") return client.gardens.board.drop(act.garden, act.proposal)
  if (act.kind === "discard") return client.gardens.board.discard(act.garden)
  if (act.kind === "lock") return client.gardens.board.lock(act.garden)
  if (act.kind === "answer") {
    const answer = answerOf(snapshot, act.ask, act.option)
    if (answer === null) return refused("That ask was answered or withdrawn.")
    return client.chat.respond(answer.session, answer.request, { kind: "choice", value: answer.value })
  }
  if (act.kind === "move") return client.sessions.move(act.tendy, act.role)
  if (act.kind === "adopt") return client.gardens.adopt(act.tendy, act.parent)
  if (act.kind === "restart") return client.sessions.restart(act.tendy)
  if (act.kind === "archive") return client.sessions.archive(act.tendy)
  if (act.kind === "home-tendy") return client.gardens.setHomeTendy({ kind: "tendy", id: act.tendy })
  return null
}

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
  const shell = useRef<GardenShellHandle | null>(null)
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
  const tendies = useMemo(() => (snapshot === null ? [] : tendiesOf(snapshot)), [snapshot])
  const boardOf = useMemo(() => (snapshot === null ? null : boardsOf(snapshot, now)), [snapshot, now])
  const held = useMemo(
    () => new Map((snapshot?.stations ?? []).flatMap((station) => station.sessions.map((session) => [session.id, { session, station }] as const))),
    [snapshot],
  )
  const sessions = useMemo(() => new Map([...held].map(([id, { session }]) => [id, session] as const)), [held])
  const renamedGone = renaming !== null && snapshot !== null && !sessions.has(renaming.id)
  useEffect(() => {
    if (renamedGone) setRenaming(null)
  }, [renamedGone])
  if (state.snapshot === undefined || snapshot === null || boardOf === null) {
    return (
      <div className="flex h-dvh items-center justify-center bg-paper text-ink" data-app="">
        <EmptyState icon="leaf">Connecting to Tend.</EmptyState>
      </div>
    )
  }
  const act = (next: Act): Promise<void> | undefined => {
    setRefusal(null)
    if (next.kind === "new-tendy") {
      setStarting(next.garden)
      return undefined
    }
    if (next.kind === "jump") {
      if (starting === null) togglePalette(next.garden)
      return undefined
    }
    if (next.kind === "rename") {
      setRenaming(sessions.get(next.tendy) ?? null)
      return undefined
    }
    const sent = pressed(client, snapshot, next)
    if (sent === null) return undefined
    sent.catch(refuse)
    return sent
  }
  const runPalette = (entry: GardenPaletteEntry) => {
    const { run } = entry
    setPalette(null)
    client.paletteHistory.record(entry.id, palette?.query ?? "").then(readHistory, refuse)
    if (run.kind === "new-tendy") {
      setStarting(run.garden)
      return
    }
    if (run.kind === "restore") {
      restoreAndOpen(client.sessions, run.tendy, (id) => shell.current?.open({ kind: "tendy", id, name: run.name })).catch(refuse)
      return
    }
    shell.current?.open(run.tab)
  }
  const conversation = (tendy: string) => {
    const found = held.get(tendy)
    if (found === undefined) return null
    return (
      <TendViewProvider runtime={{ station: found.station, titleId: `conversation-${tendy}`, openExternal: openExternalHref, now }}>
        <SessionSurface key={found.session.id} client={client} session={found.session} station={found.station} sessions={sessions} />
      </TendViewProvider>
    )
  }
  const canvas = (tendy: string) => {
    const found = held.get(tendy)
    if (found === undefined || found.session.conversation === undefined) return <EmptyState icon="shapes">This Tendy has no canvas.</EmptyState>
    return <Canvas client={client} session={found.session} stations={snapshot.stations} />
  }
  return (
    <div className="relative flex h-dvh flex-col" data-app="">
      <ChecksOffMarker stations={snapshot.stations} pins={snapshot.machinePins} client={client} onRefuse={refuse} />
      <GardenShell ref={shell} initialTabs={opening.tabs} initialActive={opening.active} boardOf={boardOf} onAct={act} conversation={conversation} canvas={canvas} archive={<Archive client={client} snapshot={state.snapshot} onOpen={(tab) => shell.current?.open(tab)} />} />
      {palette === null ? null : (
        <CommandPalette
          title="Jump to a garden or a Tendy"
          placeholder="A Tendy's name, or New Tendy"
          query={palette.query}
          sections={gardenPaletteSections(palette.query, { tendies, garden: palette.garden, history, archived, now })}
          onQuery={(query) => setPalette({ ...palette, query })}
          onRun={runPalette}
          onClose={() => setPalette(null)}
          onBack={null}
        />
      )}
      {starting === null ? null : (
        <NewTendyDialog
          key={starting}
          garden={gardenName(tendies, starting)}
          roles={rolesOffered(snapshot, tendies, starting)}
          onStart={async (role, name) => {
            const { id } = await client.gardens.start({ role, name, parent: starting })
            setStarting(null)
            shell.current?.open({ kind: "tendy", id, name })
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
