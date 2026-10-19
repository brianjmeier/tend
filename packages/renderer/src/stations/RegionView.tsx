import type { StationPresenter } from "../../../protocol/src/presentation"
import type { ConversationPresentation } from "../../../kit/src/conversation"

import {
  Component,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ComponentType,
  type ReactNode,
} from "react"
import { createPortal } from "react-dom"

import type { TendBoardSession, TendBoardStation, TendClientPort } from "../../../protocol/src/client"
import type { AgentOverride } from "../../../tend/src/index"
import { openExternalHref } from "../platform/external-links"
import { DefaultStationView } from "../shell/DefaultStationView"
import { useNow } from "../shell/clock"
import { HeaderState, TendViewProvider, sessionKey, sessionOfKey, type DeskProps, type HeaderStateAction, type RegionProps, type RegionStage, type RegionStart, type SessionAffordances } from "../../../kit/src/index"
import { useScreen } from "../../../kit/src/screen"
import { useTimers } from "../../../kit/src/clock"
import { publishStationViewRuntime } from "./tend-view-runtime"
import { MAX_VIEW_SOURCE_BYTES, openIsolatedViewChannel, viewSourceBytes, type StageMove } from "./isolated-view-bridge"
import { useReportViewFailure, VIEW_FAILURE_WORD, type ViewFailureKind } from "./view-failures"
import { isMachineAway } from "../shell/machine-reach"
import { appearanceMarkOf, useAppearanceMark } from "../boards/diagram-appearance"

type ViewComponent = ComponentType<RegionProps>
type DeskComponent = ComponentType<DeskProps>
export type ViewModule = {
  readonly conversation?: ConversationPresentation
  readonly present?: StationPresenter
  readonly Region: ViewComponent
  readonly Desk: DeskComponent | null
}

const REACT_COMPONENT_TYPES = new Set([
  Symbol.for("react.forward_ref"),
  Symbol.for("react.lazy"),
  Symbol.for("react.memo"),
])
const MAXIMUM_RELOAD_PRESENTATION_ATTEMPTS = 3

const isViewComponent = (value: unknown): value is ViewComponent =>
  typeof value === "function" ||
  (typeof value === "object" &&
    value !== null &&
    REACT_COMPONENT_TYPES.has(Reflect.get(value, "$$typeof") as symbol))

const speakable = (error: unknown): string =>
  error instanceof Error && error.message.length > 0
    ? error.message
    : "The failure did not say why."

export { VIEW_FAILURE_WORD, type ViewFailureKind } from "./view-failures"

class ViewModuleError extends Error {
  override readonly name = "ViewModuleError"
}

const loadedViews = new Map<string, Promise<ViewModule>>()

const importViewModule = async (source: string): Promise<ViewModule> => {
  publishStationViewRuntime()
  const url = URL.createObjectURL(
    new Blob([source], { type: "text/javascript" }),
  )
  let module: unknown
  try {
    module = await import(/* @vite-ignore */ url)
  } finally {
    URL.revokeObjectURL(url)
  }
  const { default: component, Desk, present, conversation } = module as {
    default?: unknown
    Desk?: unknown
    present?: unknown
    conversation?: unknown
  }
  if (!isViewComponent(component)) {
    throw new ViewModuleError(
      "The view module does not default-export a React component.",
    )
  }
  if (Desk !== undefined && !isViewComponent(Desk)) {
    throw new ViewModuleError("The view module's Desk export is not a React component.")
  }
  if (conversation !== undefined) {
    if (typeof conversation !== "object" || conversation === null || Array.isArray(conversation)
      || Object.keys(conversation).some(key => !["Footer", "Activity", "InitialLoading", "Widget", "Tool", "ToolBody", "ToolHeading"].includes(key))
      || Object.values(conversation).some(value => value !== undefined && value !== null && !isViewComponent(value))) {
      throw new ViewModuleError("The view module's conversation export must contain valid presentation components.")
    }
  }
  return {
    ...(conversation === undefined ? {} : { conversation: conversation as ConversationPresentation }),
    ...(typeof present === "function" ? { present: present as StationPresenter } : {}),
    Region: component as ViewComponent,
    Desk: Desk === undefined ? null : (Desk as DeskComponent),
  }
}

export const loadView = (
  href: string,
  fetchViewBundle: TendClientPort["fetchViewBundle"],
): Promise<ViewModule> => {
  const cached = loadedViews.get(href)
  if (cached !== undefined) return cached
  const loading = fetchViewBundle(href).then(importViewModule)
  loadedViews.set(href, loading)
  loading.catch(() => loadedViews.delete(href))
  return loading
}

export function useConversationPresentation(station: TendBoardStation, fetchViewBundle: TendClientPort["fetchViewBundle"]) {
  const href = station.view?.href ?? null
  const [loaded, setLoaded] = useState<{ href: string; presentation?: ConversationPresentation; error?: string } | null>(null)
  useEffect(() => {
    if (href === null) return
    let disposed = false
    void loadView(href, fetchViewBundle).then(
      module => { if (!disposed) setLoaded({ href, ...(module.conversation === undefined ? {} : { presentation: module.conversation }) }) },
      error => { if (!disposed) setLoaded({ href, error: speakable(error) }) },
    )
    return () => { disposed = true }
  }, [href, fetchViewBundle, station.updatedRevision])
  return href !== null && loaded?.href === href ? loaded : null
}

export const noStage: RegionStage = {
  key: null,
  open: (key) => {
    console.warn(`No stage here to open "${key}" on.`)
  },
  close: () => {},
}

type StandingRun = { readonly choice: AgentOverride | null }
type QueuedRun = { readonly begin: () => void; readonly cancel: () => void }

const isThenable = (value: unknown): value is PromiseLike<unknown> =>
  typeof value === "object" && value !== null && typeof (value as { then?: unknown }).then === "function"

export const useRegionStart = (
  station: Pick<TendBoardStation, "id" | "agent" | "agentLabel" | "agentIcon">,
  client: Pick<TendClientPort, "dispatchAction" | "stationPrograms">,
): { readonly dispatch: RegionProps["dispatch"]; readonly start: RegionStart | undefined } => {
  const standing = useRef<StandingRun | null>(null)
  const waiting = useRef<QueuedRun[]>([])
  const retired = useRef(false)
  useEffect(() => {
    retired.current = false
    return () => {
      retired.current = true
      for (const queued of [...waiting.current]) queued.cancel()
    }
  }, [])
  const stationId = station.id
  const { agent, agentLabel, agentIcon } = station
  const dispatch = useCallback<RegionProps["dispatch"]>(
    (action, input) => {
      const choice = standing.current?.choice ?? null
      return client.dispatchAction(stationId, action, input, choice?.program === undefined ? undefined : { ...choice, program: choice.program })
    },
    [client, stationId],
  )
  const start = useMemo<RegionStart | undefined>(
    () =>
      agent === undefined
        ? undefined
        : {
            agent: {
              program: agent,
              ...(agentLabel === undefined ? {} : { label: agentLabel }),
              ...(agentIcon === undefined ? {} : { icon: agentIcon }),
            },
            programs: (signal) => client.stationPrograms(stationId, signal),
            run: (choice, submit, onPhase, signal) => {
              if (retired.current) return Promise.reject(new Error("The region is no longer active."))
              const run: StandingRun = { choice }
              const leave = () => {
                if (standing.current !== run) return
                standing.current = null
                if (!retired.current) waiting.current.shift()?.begin()
              }
              const begin = () => {
                standing.current = run
                let answer: ReturnType<typeof submit>
                try {
                  onPhase?.("running")
                  answer = submit()
                } catch (failure) {
                  leave()
                  throw failure
                }
                if (isThenable(answer)) {
                  void Promise.resolve(answer).then(leave, leave)
                } else {
                  leave()
                }
                return answer
              }
              if (standing.current === null) return begin()
              onPhase?.("queued")
              return new Promise<Awaited<ReturnType<typeof submit>>>((resolve, reject) => {
                let queued = true
                const cancel = () => {
                  if (!queued) return
                  queued = false
                  signal?.removeEventListener("abort", cancel)
                  waiting.current = waiting.current.filter((held) => held !== entry)
                  reject(new Error("The queued intake is no longer open."))
                }
                const entry: QueuedRun = {
                  cancel,
                  begin: () => {
                    if (!queued) return
                    queued = false
                    signal?.removeEventListener("abort", cancel)
                    if (retired.current || signal?.aborted) {
                      reject(new Error("The queued intake is no longer open."))
                      if (!retired.current) waiting.current.shift()?.begin()
                      return
                    }
                    try {
                      void Promise.resolve(begin()).then(resolve, reject)
                    } catch (failure) {
                      reject(failure)
                    }
                  },
                }
                waiting.current.push(entry)
                signal?.addEventListener("abort", cancel, { once: true })
                if (signal?.aborted) cancel()
              })
            },
          },
    [agent, agentLabel, agentIcon, client, stationId],
  )
  return { dispatch, start }
}

const conversationFactsOf = ({ boards, ...facts }: NonNullable<TendBoardSession["conversation"]>): NonNullable<RegionProps["sessions"][number]["conversation"]> => ({
  ...facts,
  drawing: Object.values(boards ?? {}).some((board) => board.shapes.length > 0),
})

export const regionPropsOf = (
  station: TendBoardStation,
  dispatch: RegionProps["dispatch"],
  stage: RegionStage,
): RegionProps => ({
  draw: station.draw ?? null,
  sessions: station.sessions.map((session) => ({
    id: session.id,
    callsign: session.callsign,
    ...(session.inputRevision === undefined ? {} : { inputRevision: session.inputRevision }),
    identityRevision: session.identityRevision,
    displayName: session.displayName,
    ...(session.subtitle === undefined ? {} : { subtitle: session.subtitle }),
    ...(session.refs === undefined ? {} : { refs: session.refs.map((ref) => ({ ...ref, ...(ref.target === undefined ? {} : { target: { ...ref.target } }) })) }),
    alive: session.alive,
    machine: session.machine,
    terminal: session.terminal,
    mail: { revision: session.mail.revision, count: session.mail.count },
    card: {
      station: session.card.station ?? null,
      agent: session.card.agent,
    },
    ...(session.conversation === undefined ? {} : { conversation: conversationFactsOf(session.conversation) }),
    ...(session.createdAt === undefined ? {} : { createdAt: session.createdAt }),
    ...(session.lastActiveAt === undefined ? {} : { lastActiveAt: session.lastActiveAt }),
    ...(session.lastPromptAt === undefined ? {} : { lastPromptAt: session.lastPromptAt }),
    ...(session.parentId === undefined ? {} : { parentId: session.parentId }),
    ...(session.desk === undefined ? {} : { desk: session.desk }),
    ...(session.unlisted === true ? { unlisted: true as const } : {}),
  })),
  frame:
    station.frame === null
      ? null
      : { kind: station.frame.kind === "machine-unreachable" ? "station-unavailable" : station.frame.kind, detail: station.frame.detail },
  dispatch,
  stage,
})

function ViewFailure({
  stationId,
  href,
  kind,
  message,
  actions,
  refusal,
  host,
  homeId,
}: {
  readonly stationId: string
  readonly href: string
  readonly kind: ViewFailureKind
  readonly message: string
  readonly actions: readonly HeaderStateAction[]
  readonly refusal: string | null
  readonly host: HTMLElement | null
  readonly homeId: string
}) {
  const phone = useScreen().kind === "phone"
  useReportViewFailure(stationId, { href, kind, word: VIEW_FAILURE_WORD[kind], sentence: message })
  const slot = (
    <span data-view-failure={kind} className="contents">
      <HeaderState
        state="broken"
        word={VIEW_FAILURE_WORD[kind]}
        sentence={message}
        actions={actions}
        phone={phone}
        homeId={homeId}
        {...(refusal === null ? {} : { refusal })}
      />
    </span>
  )
  return (
    <>
      {host === null ? (
        <div className="mb-[10px] mt-[2px] flex items-center">{slot}</div>
      ) : (
        createPortal(slot, host)
      )}
      <DefaultStationView />
    </>
  )
}

class ViewErrorBoundary extends Component<
  {
    readonly children: ReactNode
    readonly revision: number
    readonly attempt: number
    readonly onCrash: (message: string) => void
    readonly onDrew: () => void
  },
  { readonly message: string | null }
> {
  override state: { readonly message: string | null } = { message: null }

  static getDerivedStateFromError(error: unknown) {
    return { message: speakable(error) }
  }

  override componentDidCatch(error: unknown) {
    this.props.onCrash(speakable(error))
  }

  override componentDidUpdate(
    previous: Readonly<{ revision: number; attempt: number }>,
    previousState: Readonly<{ message: string | null }>,
  ) {
    if (this.state.message === null) {
      if (previousState.message !== null) this.props.onDrew()
      return
    }
    if (this.props.revision > previous.revision || this.props.attempt > previous.attempt) {
      this.setState({ message: null })
    }
  }

  override render() {
    return this.state.message === null ? this.props.children : null
  }
}

type Recovery = {
  readonly href: string
  readonly pending: "retry" | "reload" | null
  readonly refusal: string | null
}

const IDLE_RECOVERY: Recovery = { href: "", pending: null, refusal: null }

function OrdinaryRegionView({
  station,
  client,
  revision,
  titleId = "station-view-title",
  affordances,
  cardOrder,
  titleActions,
  addsSessions,
  onPresentationSettled,
  stage = noStage,
  reloadStations,
  applyStationConfiguration,
}: {
  readonly station: TendBoardStation
  readonly client: Pick<TendClientPort, "fetchViewBundle" | "dispatchAction" | "stationPrograms" | "isolatedViews">
  readonly revision: number
  readonly titleId?: string
  readonly affordances?: SessionAffordances
  readonly cardOrder?: readonly string[]
  readonly titleActions?: HTMLElement | null
  readonly addsSessions?: boolean
  readonly onPresentationSettled?: (fingerprint: string) => void
  readonly stage?: RegionStage
  readonly reloadStations?: (stationIds: readonly string[]) => Promise<void>
  readonly applyStationConfiguration?: (targets: readonly { readonly stationId: string; readonly key: string }[]) => Promise<void>
}) {
  const { dispatch, start } = useRegionStart(station, client)
  const now = useNow()
  const href = station.view?.href ?? null
  const [loaded, setLoaded] = useState<{
    readonly href: string
    readonly module: ViewModule
    readonly station: TendBoardStation
    readonly revision: number
  } | null>(null)
  const [failure, setFailure] = useState<{
    readonly href: string
    readonly kind: ViewFailureKind
    readonly message: string
  } | null>(null)
  const failedAttempt = useRef<{
    readonly href: string
    readonly revision: number
  } | null>(null)
  const reloadRetryState = useRef({
    href: "",
    failures: 0,
    nextDelayMs: 250,
  })
  const [reloadRetryAttempt, setReloadRetryAttempt] = useState(0)
  const timers = useTimers()
  const [recovery, setRecovery] = useState<Recovery>(IDLE_RECOVERY)
  const [crashAttempt, setCrashAttempt] = useState(0)
  const [crash, setCrash] = useState<{ readonly href: string; readonly message: string } | null>(null)
  const [settled, setSettled] = useState<string | null>(null)
  const lastCompatible = useRef<{
    readonly href: string
    readonly station: TendBoardStation
    readonly revision: number
  } | null>(null)

  useEffect(() => {
    if (href === null) return
    const failed = failedAttempt.current
    if (failed?.href === href && failed.revision >= revision) return
    let cancelled = false
    loadView(href, client.fetchViewBundle).then(
      (module) => {
        if (!cancelled) {
          failedAttempt.current = null
          reloadRetryState.current = {
            href,
            failures: 0,
            nextDelayMs: 250,
          }
          setLoaded({ href, module, station, revision })
          setFailure((current) => (current?.href === href ? null : current))
          setRecovery((current) => (current.href === href ? IDLE_RECOVERY : current))
        }
      },
      (error) => {
        if (!cancelled) {
          const retry = reloadRetryState.current
          reloadRetryState.current =
            retry.href === href
              ? { ...retry, failures: retry.failures + 1 }
              : { href, failures: 1, nextDelayMs: 250 }
          failedAttempt.current = { href, revision }
          setFailure({
            href,
            kind: error instanceof ViewModuleError ? "module" : "fetch",
            message: speakable(error),
          })
          setRecovery((current) => (current.href === href ? { ...current, pending: null } : current))
        }
      },
    )
    return () => {
      cancelled = true
    }
  }, [href, client, reloadRetryAttempt, revision])

  useEffect(() => {
    const retry = reloadRetryState.current
    if (
      onPresentationSettled === undefined ||
      failure?.href !== href ||
      retry.failures >= MAXIMUM_RELOAD_PRESENTATION_ATTEMPTS
    ) {
      return
    }
    const delayMs = retry.nextDelayMs
    retry.nextDelayMs = Math.min(delayMs * 2, 5_000)
    const handle = timers.setTimeout(() => {
      failedAttempt.current = null
      setReloadRetryAttempt((attempt) => attempt + 1)
    }, delayMs)
    return () => timers.clearTimeout(handle)
  }, [failure, href, onPresentationSettled, timers])

  const settledFingerprint =
    station.view !== null &&
    (loaded?.href === href ||
      (failure?.href === href &&
        reloadRetryState.current.failures >=
          MAXIMUM_RELOAD_PRESENTATION_ATTEMPTS))
      ? station.view.fingerprint
      : null
  useEffect(() => {
    if (settledFingerprint !== null) {
      onPresentationSettled?.(settledFingerprint)
    }
  }, [onPresentationSettled, settledFingerprint])

  if (href === null) return <DefaultStationView />

  const host = titleActions ?? null
  const framed = host !== null && station.frame !== null
  const ownRecovery = recovery.href === href ? recovery : IDLE_RECOVERY
  const useDefault: HeaderStateAction = { label: "Use default view", onPress: () => setSettled(href) }
  const retryFetch: HeaderStateAction = {
    label: "Retry",
    onPress: () => {
      failedAttempt.current = null
      setRecovery({ href, pending: "retry", refusal: null })
      setReloadRetryAttempt((attempt) => attempt + 1)
    },
    busy: ownRecovery.pending === "retry",
  }
  const reload: HeaderStateAction | null =
    reloadStations === undefined
      ? null
      : {
          label: "Reload",
          onPress: () => {
            setRecovery({ href, pending: "reload", refusal: null })
            reloadStations([station.id]).then(
              () => setRecovery((current) => (current.href === href ? { ...current, pending: null } : current)),
              (error: unknown) =>
                setRecovery((current) =>
                  current.href === href ? { href, pending: null, refusal: speakable(error) } : current,
                ),
            )
          },
          busy: ownRecovery.pending === "reload",
        }
  const retryRender: HeaderStateAction = { label: "Retry", onPress: () => setCrashAttempt((attempt) => attempt + 1) }
  const actionsFor = (kind: ViewFailureKind): readonly HeaderStateAction[] =>
    kind === "fetch"
      ? [retryFetch, useDefault]
      : kind === "module"
        ? [...(reload === null ? [] : [reload]), useDefault]
        : [retryRender, useDefault]

  if (failure !== null && failure.href === href) {
    if (settled === href || framed || isMachineAway(station)) return <DefaultStationView />
    return (
      <ViewFailure
        stationId={station.id}
        href={href}
        kind={failure.kind}
        message={failure.message}
        actions={actionsFor(failure.kind)}
        refusal={ownRecovery.refusal}
        host={host}
        homeId={titleId}
      />
    )
  }
  if (loaded === null) return <DefaultStationView />

  if (loaded.href === href) {
    lastCompatible.current = { href, station, revision }
  }
  const compatible =
    loaded.href === href
      ? { station, revision }
      : lastCompatible.current?.href === loaded.href
        ? lastCompatible.current
        : loaded
  const renderedStation = compatible.station

  const desk = loaded.module.Desk
  const props = regionPropsOf(
    renderedStation,
    dispatch,
    desk === null
      ? {
          ...stage,
          open: (key, how) => {
            if (sessionOfKey(key) !== null) {
              stage.open(key, how)
              return
            }
            console.warn(
              `The view for "${renderedStation.id}" exports no Desk; nothing opens for "${key}".`,
            )
          },
        }
      : stage,
  )
  const View = loaded.module.Region
  const showingDefault = settled === href || settled === loaded.href
  return (
    <TendViewProvider
      runtime={{
        station: renderedStation,
        titleId,
        ...(affordances === undefined ? {} : { affordances }),
        ...(cardOrder === undefined ? {} : { cardOrder }),
        ...(titleActions === undefined ? {} : { titleActions }),
        ...(addsSessions === undefined ? {} : { addsSessions }),
        ...(stage.intakeRequest === undefined ? {} : { intakeRequest: stage.intakeRequest }),
        ...(stage.consumeIntake === undefined ? {} : { consumeIntake: stage.consumeIntake }),
        ...(reloadStations === undefined ? {} : { reloadStations }),
        ...(applyStationConfiguration === undefined ? {} : { applyStationConfiguration }),
        openExternal: openExternalHref,
        dispatch,
        ...(start === undefined ? {} : { start }),
        stage,
        now,
      }}
    >
      {

}
      {showingDefault || (crash?.href === loaded.href && framed) ? (
        <DefaultStationView />
      ) : crash === null || crash.href !== loaded.href ? null : (
        <ViewFailure
          stationId={station.id}
          href={loaded.href}
          kind="crash"
          message={crash.message}
          actions={actionsFor("crash")}
          refusal={null}
          host={host}
          homeId={titleId}
        />
      )}
      {showingDefault ? null : (
        <ViewErrorBoundary
          key={loaded.href}
          revision={compatible.revision}
          attempt={crashAttempt}
          onCrash={(message) => setCrash({ href: loaded.href, message })}
          onDrew={() => setCrash((current) => (current?.href === loaded.href ? null : current))}
        >
          <View {...props} />
        </ViewErrorBoundary>
      )}
    </TendViewProvider>
  )
}

type RegionViewProps = Parameters<typeof OrdinaryRegionView>[0] & { readonly sessionOwner: (sessionId: string) => string | null }

const MEBIBYTE = 1024 * 1024
const mebibytes = (bytes: number): string => (bytes / MEBIBYTE).toFixed(1)

const moveOnStage = (stage: RegionStage, stationId: string, move: StageMove): void => {
  if (move.kind === "close") stage.close()
  else if (move.kind === "open-session" && stage.openSession !== undefined) stage.openSession(move.sessionId, move.how)
  else if (move.kind === "open-session") stage.open(sessionKey(move.sessionId), move.how)
  else if (sessionOfKey(move.key) !== null) stage.open(move.key, move.how ?? undefined)
  else console.warn(`The view for "${stationId}" runs in an isolated frame and has no Desk here; nothing opens for "${move.key}".`)
}

function IsolatedRegionView({ station, client, revision, onPresentationSettled, stage = noStage, sessionOwner }: RegionViewProps) {
  const isolated = client.isolatedViews!
  const timers = useTimers()
  const shell = useRef({ stage, sessionOwner })
  shell.current = { stage, sessionOwner }
  const now = useNow()
  const appearanceChanged = useAppearanceMark()
  const frame = useRef<HTMLIFrameElement | null>(null)
  const channel = useRef<ReturnType<typeof openIsolatedViewChannel> | null>(null)
  const sentHref = useRef<string | null>(null)
  const settled = useRef(onPresentationSettled)
  settled.current = onPresentationSettled
  const failedRevision = useRef<number | null>(null)
  const [attempt, setAttempt] = useState(0)
  const [ready, setReady] = useState(false)
  const [loaded, setLoaded] = useState<{ href: string; source: string; sourceBytes: number } | null>(null)
  const [error, setError] = useState<{ readonly message: string; readonly retriable: boolean } | null>(null)
  const href = station.view?.href ?? null
  const fail = (message: string, retriable: boolean) => {
    channel.current?.close()
    channel.current = null
    failedRevision.current = retriable ? revision : null
    setReady(false)
    setError({ message, retriable })
    if (station.view !== null) settled.current?.(station.view.fingerprint)
  }
  const retire = (message: string) => fail(message, true)

  const retry = () => {
    channel.current?.close()
    channel.current = null
    failedRevision.current = null
    sentHref.current = null
    setLoaded(null)
    setReady(false)
    setError(null)
    setAttempt(previous => previous + 1)
  }

  useEffect(() => {
    if (error === null || failedRevision.current === null || revision <= failedRevision.current) return
    retry()
  }, [revision, error])

  useEffect(() => {
    if (href === null) return
    let live = true
    void isolated.fetchBundle(href).then(
      source => { if (live) setLoaded({ href, source, sourceBytes: viewSourceBytes(source) }) },
      failure => { if (live) retire(speakable(failure)) },
    )
    return () => { live = false }
  }, [href, isolated, attempt])

  useEffect(() => {
    if (!ready || loaded?.href !== href || frame.current === null || channel.current === null) return
    const props = regionPropsOf(station, () => Promise.reject(new Error("The isolated view action port is not ready.")), noStage)
    const region = { draw: props.draw, sessions: props.sessions, frame: props.frame }
    if (loaded.sourceBytes > MAX_VIEW_SOURCE_BYTES) {
      fail(`This station's view is ${mebibytes(loaded.sourceBytes)} MiB; a view from another machine may be at most ${MAX_VIEW_SOURCE_BYTES / MEBIBYTE} MiB. The station needs a smaller view.`, false)
      return
    }
    const appearance = appearanceMarkOf(document.documentElement)
    if (sentHref.current === href) channel.current.port.postMessage({ kind: "update", station, region, now, appearance })
    else {
      channel.current.port.postMessage({ kind: "load", href, source: loaded.source, station, region, now, appearance })
      sentHref.current = href
    }
  }, [ready, loaded, href, station, onPresentationSettled, now, appearanceChanged])

  useLayoutEffect(() => () => { channel.current?.close(); channel.current = null }, [])

  return (
    <>
      {error === null ? null : <div role="alert">
        <p>{error.message}</p>
        {error.retriable && <button type="button" className="rounded-md border border-line px-3 py-2 type-stamp" onClick={retry}>Retry view</button>}
        <DefaultStationView />
      </div>}
      {error === null && <iframe
        ref={frame}
        title={`${station.title} isolated view`}
        src={isolated.frameUrl}
        sandbox="allow-scripts"
        referrerPolicy="no-referrer"
        className="min-h-0 w-full flex-1 border-0"
        onError={() => retire("The trusted isolated frame could not load.")}
        onLoad={() => {
          if (channel.current !== null) {
            retire("The isolated view navigated away from its trusted frame.")
            return
          }
          if (frame.current === null) return
          try {
            channel.current = openIsolatedViewChannel(frame.current, station.id, client.dispatchAction, isolated.sharesMachine, isolated.postFrame, {
              sessionOwner: sessionId => shell.current.sessionOwner(sessionId),
              move: move => moveOnStage(shell.current.stage, station.id, move),
              now: timers.now,
            }, status => {
              if (status.kind === "error") retire(status.message)
              else { setError(null); if (station.view !== null) settled.current?.(station.view.fingerprint) }
            })
            setReady(true)
          } catch (failure) {
            retire(speakable(failure))
          }
        }}
      />}
    </>
  )
}

export function RegionView(props: RegionViewProps) {
  return props.client.isolatedViews === undefined || !props.client.isolatedViews.runsIsolated(props.station.id)
    ? <OrdinaryRegionView {...props} />
    : <IsolatedRegionView key={props.station.view?.href ?? "none"} {...props} />
}
