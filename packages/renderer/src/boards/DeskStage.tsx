
import {
  Component,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react"

import { BoardCanvas } from "./LazyBoardCanvas"
import { useBoardPlaces } from "./board-places-port"
import type { PlaceHolder } from "./board-places"
import { HeldInWindow, useBoardWindows } from "./own-window-context"
import { DESKTOP_HAND } from "./BoardHands"
import { nextBoardName, startBoard } from "./board-commands"
import { useMintId } from "../platform/ids"
import type { TendBoardStation, TendBoardMachinePin, TendClientPort, TendModelRef } from "../../../protocol/src/client"
import { Toast, useScreen, useStationView, type DeskProps, type RegionStage } from "../../../kit/src/index"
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

const firstBoardsInFlight = new Set<string>()

export const boardsFor = (
  client: TendClientPort,
  stations: () => readonly TendBoardStation[],
): NonNullable<DeskProps["Boards"]> =>
  function Boards({ address: asked, boardId, onOpenCard, place, focus, reachOf }) {
    const over = useBoardPlaces()?.over ?? null
    const windows = useBoardWindows()
    const address = over === null ? asked : { station: over }
    const screen = useScreen()
    const all = stations()
    const session =
      "session" in address
        ? all.flatMap((candidate) => candidate.sessions).find((candidate) => candidate.id === address.session)
        : undefined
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
      startBoard(client, firstBoardFor, mint, nextBoardName([]))
        .done.catch((error: unknown) => {
          setRefusal(error instanceof Error && error.message.length > 0 ? error.message : "The board could not be started.")
        })
        .finally(() => firstBoardsInFlight.delete(firstBoardFor))
    }, [firstBoardFor, client])
    if ("session" in address && session === undefined) return null
    const resolveSession = (id: string) =>
      all.flatMap((candidate) => candidate.sessions).find((candidate) => candidate.id === id)
    const key = "session" in address ? `session-${address.session}` : `station-${address.station}`
    const holder: PlaceHolder = "session" in address ? { session: address.session } : { station: address.station }
    const away = windows?.windowOf(holder) ?? null
    if (windows !== null && away !== null) return <HeldInWindow stations={all} holder={holder} away={away} onBringBack={() => windows.bringBack(holder)} />
    return (
      <div className="relative flex min-h-0 min-w-0 flex-1" style={screen.kind === "phone" ? { minHeight: 320 } : undefined} data-desk-boards={key}>
        <BoardCanvas
          key={`${key}-${boardId ?? ""}`}
          client={client}
          address={address}
          stations={all}
          viewer={DESKTOP_HAND}
          fitting="width"
          {...(screen.kind === "phone" ? { companion: "phone" as const, toolStripBottom: 12 } : {})}
          prefersReducedMotion={reducedMotionIsRequested}
          resolveSession={resolveSession}
          {...(session === undefined ? {} : { session })}
          {...(boardId === undefined ? {} : { initialBoardId: boardId })}
          {...(onOpenCard === undefined ? {} : { onOpenCard })}
          {...(place === undefined ? {} : { place })}
          {...(focus === null ? {} : { focus })}
          {...(reachOf === undefined ? {} : { reachOf })}
          {...(windows === null ? {} : { onCarryOut: (at: { readonly x: number; readonly y: number }, board: string) => windows.carryOut({ holder, board }, at) })}
        />
        {refusal === undefined ? null : <Toast standsMs={null}>{refusal}</Toast>}
      </div>
    )
  }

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
  readonly station: TendBoardStation
  readonly stations: readonly TendBoardStation[]
  readonly machinePins?: ReadonlyMap<string, TendBoardMachinePin>
  readonly staged: string
  readonly stage: RegionStage
  readonly active: boolean
  readonly recents?: readonly TendModelRef[]
  readonly session?: () => ReactNode
  readonly header?: ReactNode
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
  const Conversation = useMemo(
    () => conversationFor(client, () => stationsRef.current, () => stageRef.current, () => recentsRef.current, () => machinePinsRef.current, () => activeRef.current),
    [client],
  )
  const Boards = useMemo(
    () => boardsFor(client, () => stationsRef.current),
    [client],
  )

  const staffed = sessionOfKey(staged)
  const sessionDesk = () => session?.() ?? <DeskNote>This session left the board.</DeskNote>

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
          await client.sessions.desk(session, next).catch(() => {})
        }
        held.flying = false
      })()
    },
    [client],
  )

  const label = `${station.title} · ${staged} on stage`
  const Desk = href !== null && failure === null && module !== null && module.href === href ? module.module.Desk : null
  const boardRequestId = boardRequest?.id
  const consumeRef = useRef(consumeBoardRequest)
  consumeRef.current = consumeBoardRequest
  const deskDrawn = Desk !== null
  useEffect(() => {
    if (deskDrawn && boardRequestId !== undefined) consumeRef.current?.(boardRequestId)
  }, [deskDrawn, boardRequestId])
  const body = (() => {
    if (href === null) {
      if (staffed !== null) return sessionDesk()
      return <DeskNote>This station has no view, so nothing opens on a desk.</DeskNote>
    }
    if (failure !== null) {
      if (staffed !== null) return sessionDesk()
      return <DeskNote>This station’s desk failed — {failure}</DeskNote>
    }
    if (module === null || module.href !== href) {
      return (
        <DeskNote>
          <Wait busy quiet size="sm" />
          {DESK_LOADING_WORDS}
        </DeskNote>
      )
    }
    if (Desk === null) {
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
  const own = staffed !== null && (href === null || (failure === null && module !== null && module.href === href && Desk === null))
  return (
    <section className="flex h-full min-h-0 min-w-0 flex-auto flex-col overflow-hidden" aria-label={label} data-desk="">
      {own ? null : header}
      {body}
    </section>
  )
}
