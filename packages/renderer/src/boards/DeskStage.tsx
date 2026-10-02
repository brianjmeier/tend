/**
 * The desk: a station's view taking the stage for one of its own keys — a
 * pull request, a ticket — at working size. The region beside it is the
 * same module's default export; this is its `Desk` export, handed the same
 * §8 props plus the key and the shell's conversation surface.
 *
 * Shell furniture like the Stage: the view never imports this. What it is
 * lent — `Conversation` — is the chat panel the shell already draws for a
 * staged conversation, placed where the view says, keyed on the session so
 * a desk that changes its mind opens a fresh stream.
 */

import {
  Component,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react"

import { BoardCanvas } from "./LazyBoardCanvas"
import { DESKTOP_HAND } from "./BoardHands"
import { startBoard } from "./board-commands"
import { useMintId } from "../platform/ids"
import type { TendBoardStation, TendBoardMachinePin, TendClientPort, TendModelRef } from "../../../protocol/src/client"
import { Toast, useStationView, type DeskProps, type RegionStage } from "../../../kit/src/index"
import { Wait } from "../../../kit/src/loader"
import { reducedMotionIsRequested } from "../../../kit/src/screen"
import { sessionOfKey } from "../../../kit/src/session-key"
import { loadView, regionPropsOf, type ViewModule } from "../stations/RegionView"
import { fileLinkHostOf } from "../platform/machine-file-links"
import { SessionSurface } from "../sessions/SessionSurface"

export const DESK_LOADING_WORDS = "Opening the desk…"

const speakable = (error: unknown): string =>
  error instanceof Error && error.message.length > 0
    ? error.message
    : "The failure did not say why."

function DeskNote({ children }: { readonly children: ReactNode }) {
  return (
    <p className="m-0 flex items-center gap-2 px-4 py-3 text-row-title text-muted" role="status">
      {children}
    </p>
  )
}

/* A crash inside the desk's render leaves the stage standing with the
   sentence, the rail live beside it; the next key mounts a fresh boundary. */
class DeskErrorBoundary extends Component<
  { readonly children: ReactNode },
  { readonly message: string | null }
> {
  override state: { readonly message: string | null } = { message: null }

  static getDerivedStateFromError(error: unknown) {
    return { message: speakable(error) }
  }

  override render() {
    if (this.state.message !== null) {
      return (
        <DeskNote>This station’s desk crashed — {this.state.message}</DeskNote>
      )
    }
    return this.props.children
  }
}

/** The conversation surface a desk may place: the shell's ordinary chat
 *  panel for any session on the board. The session's owning station matters
 *  here — model defaults and other station facts must follow the worker, not
 *  the desk that happens to be showing it. */
export const conversationFor = (
  client: TendClientPort,
  stations: () => readonly TendBoardStation[],
  stage: () => RegionStage,
  recents: () => readonly TendModelRef[] | undefined,
  machinePins: () => ReadonlyMap<string, TendBoardMachinePin> | undefined,
  active: () => boolean,
): DeskProps["Conversation"] =>
  function Conversation({ sessionId, attach, head, composerLead, presentation, onPrompt }) {
    const deskStation = useStationView()
    const owner = deskStation.sessions.some(
      (candidate) => candidate.id === sessionId,
    )
      ? deskStation
      : stations().find((candidate) =>
          candidate.sessions.some((session) => session.id === sessionId),
        )
    const session = owner?.sessions.find((candidate) => candidate.id === sessionId)
    if (owner === undefined || session === undefined) return null
    const all = stations()
    const navigation = stage()
    /* The pin's HOLDER routes a file link, not its declaration (298/299). */
    const sshHost = fileLinkHostOf(machinePins()?.get(owner.id))
    return (
      <SessionSurface
        key={session.id}
        client={client}
        session={session}
        station={owner}
        active={active()}
        {...(sshHost === undefined ? {} : { sshHost })}
        sessions={new Map(all.flatMap((candidate) => candidate.sessions).map((candidate) => [candidate.id, candidate] as const))}
        {...(attach === undefined ? {} : { attach })}
        {...(head === undefined ? {} : { head })}
        {...(composerLead === undefined ? {} : { composerLead })}
        {...(presentation === undefined ? {} : { presentation })}
        {...(onPrompt === undefined ? {} : { onPrompt })}
        {...(navigation.openSession === undefined ? {} : { onOpenSession: navigation.openSession })}
        {...(recents() === undefined ? {} : { recents: recents()! })}
      />
    )
  }

/* Sessions whose first board is in flight: two desks on one conversation
   (a tab and a split) ask once between them, the way the shell's own
   `startingBoardFor` holds the sheet toggle. */
const firstBoardsInFlight = new Set<string>()

/** The board surface a desk may place: the same canvas the stage splits
 *  beside a chat, addressed to a conversation's boards or a station's own.
 *  A station board reads from the snapshot's stations and links through the
 *  same picker; a session board finds its session the way Conversation does.
 *  A desk's pane is narrow beside its rail, so a board first seen here opens
 *  fitted to its width and scrolls only down. */
export const boardsFor = (
  client: TendClientPort,
  stations: () => readonly TendBoardStation[],
): NonNullable<DeskProps["Boards"]> =>
  function Boards({ address, boardId, onOpenCard, place, focus, reachOf }) {
    const all = stations()
    const session =
      "session" in address
        ? all.flatMap((candidate) => candidate.sessions).find((candidate) => candidate.id === address.session)
        : undefined
    /* A desk that opened its board region on a conversation with no board
       stands 'Board 1' up for it — the same first open the shell's own
       sheet toggle performs (h4) — so a card dragged or asked onto the
       empty sheet has a board to land on, rather than nothing, silently.
       Once per mount, and never for a station's own board: that one is
       named by `boardId` and drawn by its first stroke. A refusal is a
       toast, never silence (h8). */
    const conversation = session?.conversation
    const boardless = conversation !== undefined && Object.keys(conversation.boards ?? {}).length === 0
    const firstBoardFor = boardless ? session?.id : undefined
    const started = useRef(false)
    const mint = useMintId()
    const [refusal, setRefusal] = useState<string>()
    useEffect(() => {
      if (firstBoardFor === undefined || started.current || firstBoardsInFlight.has(firstBoardFor)) return
      started.current = true
      firstBoardsInFlight.add(firstBoardFor)
      startBoard(client, firstBoardFor, mint)
        .done.catch((error: unknown) => {
          setRefusal(error instanceof Error && error.message.length > 0 ? error.message : "The board could not be started.")
        })
        .finally(() => firstBoardsInFlight.delete(firstBoardFor))
    }, [firstBoardFor, client])
    if ("session" in address && session === undefined) return null
    const resolveSession = (id: string) =>
      all.flatMap((candidate) => candidate.sessions).find((candidate) => candidate.id === id)
    const key = "session" in address ? `session-${address.session}` : `station-${address.station}`
    return (
      <div className="relative flex min-h-0 min-w-0 flex-1" data-desk-boards={key}>
        <BoardCanvas
          key={`${key}-${boardId ?? ""}`}
          client={client}
          address={address}
          stations={all}
          viewer={DESKTOP_HAND}
          fitting="width"
          prefersReducedMotion={reducedMotionIsRequested}
          resolveSession={resolveSession}
          {...(session === undefined ? {} : { session })}
          {...(boardId === undefined ? {} : { initialBoardId: boardId })}
          {...(onOpenCard === undefined ? {} : { onOpenCard })}
          {...(place === undefined ? {} : { place })}
          {...(focus === null ? {} : { focus })}
          {...(reachOf === undefined ? {} : { reachOf })}
        />
        {refusal === undefined ? null : <Toast standsMs={null}>{refusal}</Toast>}
      </div>
    )
  }

/* One write at a time per session, in the order the desk settled them
   (DK-08). Each settle writes the WHOLE blob, so two in flight can commit
   out of order and the older arrangement would win — a person who opened
   the file region and then opened a file in it would come back to the desk
   they had before the file. While a write is in flight the next value only
   replaces the one waiting, so the last settle is the one that lands and
   the ones it superseded are never sent.

   The queue lives HERE, not in a ref: a ref belongs to one mount, and
   closing a desk and reopening it left the old mount's write in flight
   beside a fresh empty queue — where the older arrangement could still land
   last. It is keyed by the client, which owns the connection those writes
   go down and outlives any desk, and held weakly, so a client that goes
   takes its queues with it. */
type DeskWrite = { flying: boolean; waiting?: string | null }
const deskWriteQueues = new WeakMap<object, Map<string, DeskWrite>>()

const deskWriteQueue = (client: object, session: string): DeskWrite => {
  let queues = deskWriteQueues.get(client)
  if (queues === undefined) {
    queues = new Map()
    deskWriteQueues.set(client, queues)
  }
  let held = queues.get(session)
  if (held === undefined) {
    held = { flying: false }
    queues.set(session, held)
  }
  /* Never removed once made: a drained entry is two idle fields, and
     dropping it would let a mount still holding the old object start a
     second queue for the same session. */
  return held
}

export function DeskStage({
  recents,
  client,
  station,
  stations,
  machinePins,
  staged,
  stage,
  active,
  session,
  header,
  boardRequest,
  consumeBoardRequest,
}: {
  readonly client: TendClientPort
  /** The station whose view holds the desk, as the snapshot holds it. */
  readonly station: TendBoardStation
  /** Every station on the same board, so a desk may show an ordinary worker
   *  conversation without pretending that the desk owns the worker. */
  readonly stations: readonly TendBoardStation[]
  /** Where each station is held (the authored SSH alias rides a chat's file links). */
  readonly machinePins?: ReadonlyMap<string, TendBoardMachinePin>
  /** The key on the stage. */
  readonly staged: string
  /** The region's hand on the stage, lent through to the desk. */
  readonly stage: RegionStage
  /** Whether the desk's tab is selected in its pane. */
  readonly active: boolean
  /** The composer's model recents off the snapshot (ledger 59). */
  readonly recents?: readonly TendModelRef[]
  /** The shell's own session surface, for a staged key that names one
   *  (DK-09): the header with every verb, the chat, its sheet, a shell's
   *  terminal. The desk draws it where the station's view has no desk of
   *  its own — a session view and a desk are one surface now, so nothing a
   *  session tab carried is lost by landing here. */
  readonly session?: () => ReactNode
  /** The phone's bar over a view's desk; the session surface above brings
   *  its own, so it never stands over that one. */
  readonly header?: ReactNode
  /** The shell's `⋯ → Open board` for the staged session (DK-09), handed
   *  to the view's own desk once and consumed on delivery; the session
   *  surface above answers and consumes it itself. */
  readonly boardRequest?: { readonly id: number }
  readonly consumeBoardRequest?: (id: number) => void
}) {
  const href = station.view?.href ?? null
  const [module, setModule] = useState<{
    readonly href: string
    readonly module: ViewModule
  } | null>(null)
  const [failure, setFailure] = useState<string | null>(null)
  useEffect(() => {
    if (href === null) return
    let cancelled = false
    loadView(href, client.fetchViewBundle).then(
      (loaded) => {
        if (!cancelled) setModule({ href, module: loaded })
      },
      (error) => {
        if (!cancelled) setFailure(speakable(error))
      },
    )
    return () => {
      cancelled = true
    }
  }, [href, client])
  const stationsRef = useRef(stations)
  const recentsRef = useRef(recents)
  const machinePinsRef = useRef(machinePins)
  const activeRef = useRef(active)
  const stageRef = useRef(stage)
  recentsRef.current = recents
  stationsRef.current = stations
  machinePinsRef.current = machinePins
  activeRef.current = active
  stageRef.current = stage
  /* Keep the component type stable across snapshots. Replacing it whenever
     the board updates would remount ChatPanel and break the live stream. */
  const Conversation = useMemo(
    () => conversationFor(client, () => stationsRef.current, () => stageRef.current, () => recentsRef.current, () => machinePinsRef.current, () => activeRef.current),
    [client],
  )
  const Boards = useMemo(
    () => boardsFor(client, () => stationsRef.current),
    [client],
  )

  /* A key that names a session (DK-09): the session itself is what opens,
     whether the station's view has a desk for it or not. */
  const staffed = sessionOfKey(staged)
  const sessionDesk = () => session?.() ?? <DeskNote>This session left the board.</DeskNote>

  /* The desk's memory (DK-08): the shell hands the settled bytes to the
     daemon beside the session the desk names, and reads none of them. The
     desk reads what it left off that session's own `desk` — it rides the
     snapshot with the session's other facts — so there is nothing to hand
     *down* here, only up. */
  const rememberDesk = useMemo(
    () => (session: string, desk: string | null) => {
      const held = deskWriteQueue(client, session)
      held.waiting = desk
      if (held.flying) return
      held.flying = true
      void (async () => {
        while (held.waiting !== undefined) {
          const next = held.waiting
          held.waiting = undefined
          /* A failed write is not worth a sentence on the stage: the desk in
             front of the person is already arranged the way they asked, and
             the next settle writes again. */
          await client.sessions.desk(session, next).catch(() => {})
        }
        held.flying = false
      })()
    },
    [client],
  )

  const label = `${station.title} · ${staged} on stage`
  /* The view's own desk, once its module is here; null while it loads or
     failed, and where the view exports none. */
  const Desk = href !== null && failure === null && module !== null && module.href === href ? module.module.Desk : null
  /* The shell's `⋯ → Open board` (DK-09) is delivered to a view's desk
     exactly once: once the desk has been drawn with it, it has had its
     chance to answer, and the shell counts it consumed. A desk that reads
     no `boardRequest` must not leave the request standing to be answered
     by the next surface that draws this session — a session pane opening
     its sheet on a press made minutes ago. The desk's own answer comes in
     its own effect, which runs before this one (children first). */
  const boardRequestId = boardRequest?.id
  const consumeRef = useRef(consumeBoardRequest)
  consumeRef.current = consumeBoardRequest
  const deskDrawn = Desk !== null
  useEffect(() => {
    if (deskDrawn && boardRequestId !== undefined) consumeRef.current?.(boardRequestId)
  }, [deskDrawn, boardRequestId])
  const body = (() => {
    if (href === null) {
      /* A station with no view still holds workers, and a worker still has
         a place: its own desk (DK-09). Only a key naming nothing else is
         refused. */
      if (staffed !== null) return sessionDesk()
      return <DeskNote>This station has no view, so nothing opens on a desk.</DeskNote>
    }
    if (failure !== null) {
      /* A view that would not load says nothing about the session: opening
         a Worker is now this route (DK-09), so a broken authored view must
         not take a healthy session's conversation, terminal and verbs with
         it. Only a key naming nothing else gets the note. */
      if (staffed !== null) return sessionDesk()
      return <DeskNote>This station’s desk failed — {failure}</DeskNote>
    }
    if (module === null || module.href !== href) {
      /* The desk before its view (Loaders row 15): the S leaf and the word
         in the one status the note already is — the word at once, the leaf
         after the wait's delay; a view that changes underneath shows this
         again rather than the old desk. The leaf is decorative (a quiet
         Wait is aria-hidden whole), so the words stand beside it as the
         status's own content — that is what names the status for a reader. */
      return (
        <DeskNote>
          <Wait busy quiet size="sm" />
          {DESK_LOADING_WORDS}
        </DeskNote>
      )
    }
    if (Desk === null) {
      /* No desk of the view's own is not a refusal: a worker's desk is
         Tend's to draw (DK-09). The note survives for a key that names
         nothing — no session, and no desk to put it on. */
      if (staffed !== null) return sessionDesk()
      return <DeskNote>This station’s view exports no desk.</DeskNote>
    }
    const props = regionPropsOf(
      station,
      (action, input) => client.dispatchAction(station.id, action, input),
      stage,
    )
    return (
      <DeskErrorBoundary key={`${href}:${staged}`}>
        <Desk
          {...props}
          staged={staged}
          renameSession={(id, displayName) => station.sessions.some((candidate) => candidate.id === id)
            ? client.sessions.rename(id, { displayName })
            : Promise.reject(new Error("This desk can rename only its station's sessions."))}
          Conversation={Conversation}
          Boards={Boards}
          rememberDesk={rememberDesk}
          active={active}
          {...(boardRequest === undefined ? {} : { boardRequest })}
        />
      </DeskErrorBoundary>
    )
  })()
  /* The session surface is a pane of its own, header and all; everything
     else the desk draws stands under the phone's bar. */
  const own = staffed !== null && (href === null || (failure === null && module !== null && module.href === href && Desk === null))
  return (
    <section className="flex h-full min-h-0 min-w-0 flex-auto flex-col overflow-hidden" aria-label={label} data-desk="">
      {own ? null : header}
      {body}
    </section>
  )
}
