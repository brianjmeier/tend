
import {
  Component,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ComponentProps,
  type ComponentType,
  type ReactNode,
} from "react"

import { BoardCanvas } from "./LazyBoardCanvas"
import { HeldInWindow, usePaneHolder } from "./board-windows"
import { DESKTOP_HAND } from "./BoardHands"
import type { TendBoardStation, TendBoardMachinePin, TendClientPort, TendModelRef } from "../../../protocol/src/client"
import { Desk as KitDesk, useScreen, useStationView, type DeskProps, type RegionStage } from "../../../kit/src/index"
import { Wait } from "../../../kit/src/loader"
import { reducedMotionIsRequested } from "../../../kit/src/screen"
import { sessionOfKey } from "../../../kit/src/session-key"
import { loadView, regionPropsOf, type ViewModule } from "../stations/RegionView"
import { fileLinkHostOf } from "../platform/machine-file-links"
import { SessionSurface } from "../sessions/SessionSurface"
import { rememberDeskFor } from "./desk-memory"
import { deskFilesFor } from "./desk-files-port"
import { useFirstBoard } from "./use-first-board"
import { RefusalToast } from "./RefusalToast"
import { useInDesk } from "../../../kit/src/desk"
import { renameAsPerson } from "../client/person-rename"

export const DESK_LOADING_WORDS = "Opening the desk…"

type BoardsProps = ComponentProps<NonNullable<DeskProps["Boards"]>> & { readonly onNeedsRoom?: (px: number) => void }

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
  function Conversation({ sessionId, attach, head, composerLead, presentation, onPrompt, boardRequest }) {
    const inDesk = useInDesk()
    const Boards = useMemo(() => boardsFor(client, stations), [client])
    const rememberDesk = useMemo(() => rememberDeskFor(client), [client])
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
    const chat = (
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
    if (inDesk) return chat
    return (
      <KitDesk
        key={session.id}
        label={session.displayName || session.id}
        sessionId={session.id}
        remembered={session.desk}
        revision={session.conversation?.revision}
        onRemember={(bytes) => rememberDesk(session.id, bytes)}
        {...(boardRequest === undefined ? {} : { boardRequest })}
        files={deskFilesFor(client, session, sshHost)}
        reveal={session.reveal ?? null}
        board={(aim, needsRoom) => <Boards address={{ session: session.id }} {...(aim === null ? {} : { boardId: aim.board })} focus={aim === null || aim.shape === null ? null : { shape: aim.shape, element: aim.selector === null ? null : { selector: aim.selector }, nonce: aim.nonce }} onNeedsRoom={needsRoom} />}
        chat={chat}
      />
    )
  }

export const boardsFor = (
  client: TendClientPort,
  stations: () => readonly TendBoardStation[],
): ComponentType<BoardsProps> =>
  function Boards({ address: asked, boardId, onOpenCard, place, focus, reachOf, onNeedsRoom }) {
    const all = stations()
    const pane = usePaneHolder(asked, all)
    const { holder: address, carryOut } = pane
    const screen = useScreen()
    const session =
      "session" in address
        ? all.flatMap((candidate) => candidate.sessions).find((candidate) => candidate.id === address.session)
        : undefined
    const { refusal, dismiss } = useFirstBoard(client, session)
    if ("session" in address && session === undefined) return null
    const resolveSession = (id: string) =>
      all.flatMap((candidate) => candidate.sessions).find((candidate) => candidate.id === id)
    const key = "session" in address ? `session-${address.session}` : `station-${address.station}`
    if (pane.away !== null) return <HeldInWindow away={pane.away} onBringBack={pane.bringBack} />
    return (
      <div className="relative flex min-h-0 min-w-0 flex-1 flex-col" style={screen.kind === "phone" ? { minHeight: 320 } : undefined} data-desk-boards={key}>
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
          {...(onNeedsRoom === undefined ? {} : { onNeedsRoom })}
          {...(reachOf === undefined ? {} : { reachOf })}
          {...(carryOut === null ? {} : { onCarryOut: (at: { readonly x: number; readonly y: number }, board: string) => carryOut(board, at) })}
        />
        <RefusalToast refusal={refusal} onGone={dismiss} />
      </div>
    )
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
  const staffed = sessionOfKey(staged) ?? (station.sessions.some((held) => held.id === staged) ? staged : null)
  const href = staffed === null ? station.view?.href ?? null : null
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

  const sessionDesk = () => {
    if (session !== undefined) return session()
    if (staffed !== null && stations.some((owner) => owner.sessions.some((held) => held.id === staffed))) {
      return <Conversation sessionId={staffed} {...(boardRequest === undefined ? {} : { boardRequest })} />
    }
    return <DeskNote>This session left the board.</DeskNote>
  }
  const rememberDesk = useMemo(() => rememberDeskFor(client), [client])

  const label = `${station.title} · ${staged} on stage`
  const Desk = href !== null && failure === null && module !== null && module.href === href ? module.module.Desk : null
  const boardRequestId = boardRequest?.id
  const consumeRef = useRef(consumeBoardRequest)
  consumeRef.current = consumeBoardRequest
  const deskDrawn = Desk !== null || (staffed !== null && session === undefined)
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
          renameSession={(id, displayName) => {
            const session = station.sessions.find((candidate) => candidate.id === id)
            return session === undefined
              ? Promise.reject(new Error("This desk can rename only its station's sessions."))
              : renameAsPerson(client.sessions.rename, session, displayName)
          }}
          Conversation={Conversation}
          Boards={Boards}
          rememberDesk={rememberDesk}
          active={active}
          {...(boardRequest === undefined ? {} : { boardRequest })}
        />
      </DeskErrorBoundary>
    )
  })()
  const own = staffed !== null
  return (
    <section className="flex h-full min-h-0 min-w-0 flex-auto flex-col overflow-hidden" aria-label={label} data-desk="">
      {own ? null : header}
      {body}
    </section>
  )
}
