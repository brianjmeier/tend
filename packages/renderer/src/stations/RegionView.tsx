import type { StationPresenter } from "../../../protocol/src/presentation"
import type { ConversationPresentation } from "../../../kit/src/conversation"
/**
 * The renderer's half of the §8 view pipeline: a station whose snapshot
 * carries `view` gets its own React rendered here instead of the default
 * interior.
 *
 * The bundle crosses the same bridge every read rides, then becomes a module
 * the only way a webview can make one from source without an import map: a
 * blob URL. The daemon compiled every bare specifier to a read of the
 * renderer's published globals (`tend-view-runtime.ts`), so those globals
 * are published before each import — never after, or the module would meet
 * an empty symbol.
 *
 * A served bundle is immutable per fingerprint, so one import serves the
 * app's lifetime and every region that shares it; a new fingerprint in the
 * snapshot is the reload signal. Failure never blanks a region: a fetch or
 * import that fails, a module that is not a component, a view that crashes
 * rendering — each is named apart in the header's state slot (UX-09,
 * TDA-01; D-17) with the recovery that is real for it, over the default
 * interior standing as it would with no view at all; the crash is walled
 * off by an error boundary so one bad view cannot take the board down.
 */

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
import { openExternalHref } from "../platform/external-links"
import { DefaultStationView } from "../shell/DefaultStationView"
import { useNow } from "../shell/clock"
import { HeaderState, TendViewProvider, sessionOfKey, type DeskProps, type HeaderStateAction, type RegionProps, type RegionStage, type RegionStart, type SessionAffordances } from "../../../kit/src/index"
import { useScreen } from "../../../kit/src/screen"
import { useTimers } from "../../../kit/src/clock"
import { publishStationViewRuntime } from "./tend-view-runtime"
import { openIsolatedViewChannel, viewPayloadFits } from "./isolated-view-bridge"
import { useReportViewFailure, VIEW_FAILURE_WORD, type ViewFailureKind } from "./view-failures"

type ViewComponent = ComponentType<RegionProps>
type DeskComponent = ComponentType<DeskProps>
/** A view module: the region it default-exports, and the desk it may. */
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

/* A bundle that imported but is not a view: an authoring mistake in an
   immutable bundle, which no refetch can turn into a component. */
class ViewModuleError extends Error {
  override readonly name = "ViewModuleError"
}

/* One import per href for the app's lifetime — the daemon serves a bundle
   immutable per fingerprint, and the href carries the fingerprint. A failed
   load leaves the map so the next snapshot render tries again. */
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
  /* A Desk that is not a component is the same kind of authoring mistake
     as a bad default — named, never a silent no-desk. */
  if (Desk !== undefined && !isViewComponent(Desk)) {
    throw new ViewModuleError("The view module's Desk export is not a React component.")
  }
  if (conversation !== undefined) {
    if (typeof conversation !== "object" || conversation === null || Array.isArray(conversation)
      || Object.keys(conversation).some(key => !["Footer", "Activity", "InitialLoading", "Widget", "ToolBody"].includes(key))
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

/** Uses the same immutable view import as the region and desk. It never owns
 * a conversation subscription, and an import replacement never keys the host. */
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

/** A region's inert hand on the stage — a harness rendering a view with no
 *  shell behind it, or a shell that has not lent one. */
export const noStage: RegionStage = {
  key: null,
  open: (key) => {
    console.warn(`No stage here to open "${key}" on.`)
  },
  close: () => {},
}

/** A submit standing on the pick it was handed (AG-03): what the region's
 *  dispatches wear while it runs. */
type StandingRun = { readonly program: string | null }
type QueuedRun = { readonly begin: () => void; readonly cancel: () => void }

/** Whether a submit's answer is still to come. */
const isThenable = (value: unknown): value is PromiseLike<unknown> =>
  typeof value === "object" && value !== null && typeof (value as { then?: unknown }).then === "function"

/**
 * A region's dispatcher and its start picker's hands (AG-03). The station's
 * declared agent makes the picker, wearing the name and mark the snapshot
 * carries for it: its rows are `stations.programs`, and `run` ties the
 * dispatches an intake's submit makes to the picked program — read at each
 * call, so the view's own `dispatch` needs no re-render to carry it — from
 * the submit's call until the answer it returns settles. A view's submit is
 * plain `async`/`await` (the rebuild plan's authoring surface): one that
 * awaits before it dispatches keeps its pick across the await, so the tie
 * is the submit's whole run, not its first synchronous slice. A station
 * declaring no agent gets the plain dispatcher and no picker.
 */
export const useRegionStart = (
  station: Pick<TendBoardStation, "id" | "agent" | "agentLabel" | "agentIcon">,
  client: Pick<TendClientPort, "dispatchAction" | "stationPrograms">,
): { readonly dispatch: RegionProps["dispatch"]; readonly start: RegionStart | undefined } => {
  /* The one submit running on a pick. It leaves as its answer settles —
     at once for a submit that answers or throws synchronously, else when
     the promise it returned does — so nothing dispatched after that (a
     later dispatch after a submit that threw, the next intake) wears it.
     While a submit stands, every dispatch of this region wears its pick,
     a row's action included: the region cannot tell a submit's own
     continuation from a press beside it, and a pick dropped on the first
     await would be worse than one worn by a row's action for the seconds
     a start takes. Later submits wait in order, each carrying its own pick;
     their callbacks do not run until the preceding answer settles, so an
     awaited continuation never borrows a later submit's program. */
  const standing = useRef<StandingRun | null>(null)
  const waiting = useRef<QueuedRun[]>([])
  const retired = useRef(false)
  useEffect(() => {
    retired.current = false
    return () => {
      retired.current = true
      /* The active authored submit keeps running. Work whose submit has not
         begun belongs to this view and must never start after it leaves. */
      for (const queued of [...waiting.current]) queued.cancel()
    }
  }, [])
  const stationId = station.id
  const { agent, agentLabel, agentIcon } = station
  const dispatch = useCallback<RegionProps["dispatch"]>(
    (action, input) => {
      const program = standing.current?.program ?? null
      return client.dispatchAction(stationId, action, input, program === null ? undefined : { program })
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
            run: (program, submit, onPhase, signal) => {
              if (retired.current) return Promise.reject(new Error("The region is no longer active."))
              const run: StandingRun = { program }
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
                  /* The intake keeps the original answer. The queue only
                     observes settlement to release the next start. */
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

/** A session's conversation as a view is shown it: the facts, and of the
 *  whiteboards only whether one holds a drawing (DK-08). The drawing itself
 *  stays behind the shell's own `Boards` — a view learns that one is there,
 *  and nothing of it. */
const conversationFactsOf = ({ boards, ...facts }: NonNullable<TendBoardSession["conversation"]>): NonNullable<RegionProps["sessions"][number]["conversation"]> => ({
  ...facts,
  drawing: Object.values(boards ?? {}).some((board) => board.shapes.length > 0),
})

/** The §8 props, built from a snapshot station — one builder for the region
 *  and the desk, so the two never disagree about what a view is shown. */
export const regionPropsOf = (
  station: TendBoardStation,
  dispatch: RegionProps["dispatch"],
  stage: RegionStage,
): RegionProps => ({
  draw: station.draw ?? null,
  sessions: station.sessions.map((session) => ({
    id: session.id,
    ...(session.inputRevision === undefined ? {} : { inputRevision: session.inputRevision }),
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
    ...(session.parentId === undefined ? {} : { parentId: session.parentId }),
    /* The remembered desk, straight across (DK-08): bytes the shell carries
       and never looks inside. */
    ...(session.desk === undefined ? {} : { desk: session.desk }),
    ...(session.unlisted === true ? { unlisted: true as const } : {}),
  })),
  frame:
    station.frame === null
      ? null
      : { kind: station.frame.kind, detail: station.frame.detail },
  dispatch,
  stage,
})

/* The default interior wearing the failure: Tend speaking about its own
   machinery in the header's state slot — the slot the shell lends, or a
   line of its own where no shell stands behind the region — above the
   region as it would stand with no view at all. */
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
  /** The region's heading: where the focus goes when a recovery clears
   *  the slot under the person's hand (UX-09-3). */
  readonly homeId: string
}) {
  const phone = useScreen().kind === "phone"
  /* The rail's cue (TDA-01): reported while this slot stands, forgotten
     with it — a recovery, a settled default, a replaced bundle. */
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

/* A crash inside the view's own render must not unmount the board. A new
   href mounts a new boundary; newer snapshot data retries a remembered
   crash for the same href so a transient bad draw cannot strand the
   region, and the person's Retry retries it by hand. The boundary only
   walls the crash off and reports it: the failure slot stands BESIDE it in
   RegionView, never under it — React unmounts a boundary's whole subtree
   when it captures, so a slot rendered inside it would be a fresh element
   after every re-crash, and the press under the person's hand would go. */
class ViewErrorBoundary extends Component<
  {
    readonly children: ReactNode
    readonly revision: number
    readonly attempt: number
    /** The view threw drawing: the sentence, for the slot. */
    readonly onCrash: (message: string) => void
    /** A retried draw committed without throwing. */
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

/** What the person is doing about a failed href: the verb running, and
 *  the refusal the last one met. */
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
  /** The snapshot's monotonic revision — a loader retry/reset signal, never
   *  part of the station-authored RegionProps. */
  readonly revision: number
  readonly titleId?: string
  readonly affordances?: SessionAffordances
  /** The standing this region's cards keep. The sessions handed to the view
   *  already stand in it; this is for the kit shapes an authored view may
   *  reach for — a drawn section sorts its own rows by it (§9). */
  readonly cardOrder?: readonly string[]
  /** The header's action slot, lent through so an authored view's
   *  `RegionAdd` can portal the region's + onto the title bar — and where
   *  a failed view's state slot stands (TDA-01). */
  readonly titleActions?: HTMLElement | null
  /** Whether the shell offers the region's + here (absent is yes). */
  readonly addsSessions?: boolean
  /** The shell's reload barrier: fires after this exact immutable bundle has
   *  committed, or bounded retries have committed its existing failure
   *  fallback. */
  readonly onPresentationSettled?: (fingerprint: string) => void
  /** The shell's stage, lent to the view; the region refuses to open a desk
   *  its module does not export. Absent in a harness. */
  readonly stage?: RegionStage
  readonly reloadStations?: (stationIds: readonly string[]) => Promise<void>
  readonly applyStationConfiguration?: (targets: readonly { readonly stationId: string; readonly key: string }[]) => Promise<void>
}) {
  /* The dispatcher and the start picker's hands (AG-03), on the live
     station: its id never moves between the versions a region may show. */
  const { dispatch, start } = useRegionStart(station, client)
  /* The shell's one minute clock, lent to the view so its rows' ages move
     on an idle board (ledger 210 #11) — one tick for the window, never a
     timer per row. */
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
  /* The backoff's timers: the window's, or the ones a test stands over
     the tree (kit clock.ts). */
  const timers = useTimers()
  /* The person's own hand on a failure: a Retry running, a Reload's
     refusal, a crash re-rendered, a failure settled into the default
     interior. All keyed by href, so a replaced bundle's failure and its
     recovery are forgotten together. */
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
    /* A failure stands until the attempt answers — the slot, its verb and
       the person's focus stay put through a Retry; success clears it, a
       second refusal replaces its sentence. */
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

  /* During an explicit reload, retry this immutable href with a short,
     bounded backoff before settling into the existing fallback. Ordinary
     view failures retain the existing snapshot-driven retry rule. */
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
  /* D-17: the header has one state slot. While the station's runtime
     frame stands in the header the shell lends — provisioning,
     reconnecting, a build that failed — the view's own failure defers to
     it: no second slot beside the frame's, no cue in the rail; the frame
     is the word that explains the view's absence. The failure is kept,
     not forgotten: it returns with its verbs the moment the frame clears. */
  const framed = host !== null && station.frame !== null
  const ownRecovery = recovery.href === href ? recovery : IDLE_RECOVERY
  /* The verbs, each named for the operation it really runs. Only the one
     that can help is offered: a fetch is retried; an immutable bundle that
     is not a component needs the station reloaded, where the shell lends
     its reload; a crash is re-rendered. Every failure can settle into the
     default interior, which keeps standing beneath either way. */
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
    if (settled === href || framed) return <DefaultStationView />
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
  /* While a fingerprint loads, the region stands as it last stood: the
     previous view if one was imported, the default interior on first
     paint — never a blank. */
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

  /* The stage is lent as the module can honor it: a region whose module
     exports no Desk is told so in the console and nothing moves — the
     press is the author's mistake, never the person's fold. A key that
     names a session is the one exception (DK-09): a session's desk is
     Tend's to draw whether or not the view has a desk of its own, so
     `open(sessionKey(id))` lands there exactly as `openSession` would. */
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
  /* Settling is a choice about the href, independent of whether a later
     retry succeeds. Keep it while a replacement bundle is still loading. */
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
        /* The shell's one door out, reached module-level; the runtime is
           only how it gets to a kit that may not import it. */
        openExternal: openExternalHref,
        dispatch,
        ...(start === undefined ? {} : { start }),
        /* The crash fallback's rows open through the same stage (codex #8). */
        stage,
        now,
      }}
    >
      {/* The crash's slot, beside the boundary: it stands through a Retry
          that crashes again, so the press under the person's hand is the
          same element and only the sentence changes. */}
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

type RegionViewProps = Parameters<typeof OrdinaryRegionView>[0]

/** Machine-authored code is imported only in the opaque frame. The key origin
 * fetches its bytes as text, projects JSON props, and lends one scoped action
 * port. Desk, present and conversation exports remain on generic fallback. */
function IsolatedRegionView({ station, client, revision, onPresentationSettled }: RegionViewProps) {
  const isolated = client.isolatedViews!
  const now = useNow()
  const frame = useRef<HTMLIFrameElement | null>(null)
  const channel = useRef<ReturnType<typeof openIsolatedViewChannel> | null>(null)
  const sentHref = useRef<string | null>(null)
  const settled = useRef(onPresentationSettled)
  settled.current = onPresentationSettled
  const failedRevision = useRef<number | null>(null)
  const [attempt, setAttempt] = useState(0)
  const [ready, setReady] = useState(false)
  const [loaded, setLoaded] = useState<{ href: string; source: string } | null>(null)
  const [error, setError] = useState<string | null>(null)
  const href = station.view?.href ?? null
  const retire = (message: string) => {
    channel.current?.close()
    channel.current = null
    failedRevision.current = revision
    setReady(false)
    setError(message)
    if (station.view !== null) settled.current?.(station.view.fingerprint)
  }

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
      source => { if (live) setLoaded({ href, source }) },
      failure => { if (live) retire(speakable(failure)) },
    )
    return () => { live = false }
  }, [href, isolated, attempt])

  useEffect(() => {
    if (!ready || loaded?.href !== href || frame.current === null || channel.current === null) return
    const props = regionPropsOf(station, () => Promise.reject(new Error("The isolated view action port is not ready.")), noStage)
    const region = { draw: props.draw, sessions: props.sessions, frame: props.frame }
    if (!viewPayloadFits(loaded.source, { station, region, now })) {
      retire("The isolated view exceeds its message bound.")
      return
    }
    if (sentHref.current === href) channel.current.port.postMessage({ kind: "update", station, region, now })
    else {
      channel.current.port.postMessage({ kind: "load", href, source: loaded.source, station, region, now })
      sentHref.current = href
    }
  }, [ready, loaded, href, station, onPresentationSettled, now])

  useLayoutEffect(() => () => { channel.current?.close(); channel.current = null }, [])

  return (
    <>
      {error === null ? null : <div role="alert">
        <p>{error}</p>
        <button type="button" className="rounded-md border border-line px-3 py-2 type-stamp" onClick={retry}>Retry view</button>
        <DefaultStationView />
      </div>}
      {error === null && <iframe
        ref={frame}
        title={`${station.title} isolated view`}
        src={isolated.frameUrl}
        sandbox="allow-scripts"
        referrerPolicy="no-referrer"
        className="min-h-[480px] w-full border-0"
        onError={() => retire("The trusted isolated frame could not load.")}
        onLoad={() => {
          if (channel.current !== null) {
            retire("The isolated view navigated away from its trusted frame.")
            return
          }
          if (frame.current === null) return
          channel.current = openIsolatedViewChannel(frame.current, station.id, client.dispatchAction, status => {
            if (status.kind === "error") retire(status.message)
            else { setError(null); if (station.view !== null) settled.current?.(station.view.fingerprint) }
          })
          setReady(true)
        }}
      />}
    </>
  )
}

export function RegionView(props: RegionViewProps) {
  return props.client.isolatedViews === undefined
    ? <OrdinaryRegionView {...props} />
    : <IsolatedRegionView key={props.station.view?.href ?? "none"} {...props} />
}
