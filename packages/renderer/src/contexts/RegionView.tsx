import type { ContextPresenter } from "../../../protocol/src/presentation"
/**
 * The renderer's half of the §8 view pipeline: a context whose snapshot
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
  useEffect,
  useRef,
  useState,
  type ComponentType,
  type ReactNode,
} from "react"
import { createPortal } from "react-dom"

import type { TendBoardContext, TendClientPort } from "../../../protocol/src/client"
import { openExternalHref } from "../platform/external-links"
import { DefaultContextView } from "../shell/DefaultContextView"
import { useNow } from "../shell/clock"
import { HeaderState, TendViewProvider, type DeskProps, type HeaderStateAction, type RegionProps, type RegionStage, type SessionAffordances } from "../../../kit/src/index"
import { useScreen } from "../../../kit/src/screen"
import { publishContextViewRuntime } from "./tend-view-runtime"

type ViewComponent = ComponentType<RegionProps>
type DeskComponent = ComponentType<DeskProps>
/** A view module: the region it default-exports, and the desk it may. */
export type ViewModule = {
  readonly present?: ContextPresenter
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

/** The three failures, named apart: the bundle did not fetch or import
 *  (`fetch`), it imported but is not a component (`module`), it rendered
 *  and crashed (`crash`). */
export type ViewFailureKind = "fetch" | "module" | "crash"

/** The word each failure prints in the header's state slot. */
export const VIEW_FAILURE_WORD: Readonly<Record<ViewFailureKind, string>> = {
  fetch: "view not loaded",
  module: "view invalid",
  crash: "view crashed",
}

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
  publishContextViewRuntime()
  const url = URL.createObjectURL(
    new Blob([source], { type: "text/javascript" }),
  )
  let module: unknown
  try {
    module = await import(/* @vite-ignore */ url)
  } finally {
    URL.revokeObjectURL(url)
  }
  const { default: component, Desk, present } = module as {
    default?: unknown
    Desk?: unknown
    present?: unknown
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
  return {
    ...(typeof present === "function" ? { present: present as ContextPresenter } : {}),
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

/** A region's inert hand on the stage — a harness rendering a view with no
 *  shell behind it, or a shell that has not lent one. */
export const noStage: RegionStage = {
  key: null,
  open: (key) => {
    console.warn(`No stage here to open "${key}" on.`)
  },
  close: () => {},
}

/** The §8 props, built from a snapshot context — one builder for the region
 *  and the desk, so the two never disagree about what a view is shown. */
export const regionPropsOf = (
  context: TendBoardContext,
  dispatch: RegionProps["dispatch"],
  stage: RegionStage,
): RegionProps => ({
  draw: context.draw ?? null,
  sessions: context.sessions.map((session) => ({
    id: session.id,
    displayName: session.displayName,
    alive: session.alive,
    machine: session.machine,
    terminal: session.terminal,
    mail: { revision: session.mail.revision, count: session.mail.count },
    card: {
      context: session.card.context ?? null,
      agent: session.card.agent,
    },
    ...(session.conversation === undefined
      ? {}
      : { conversation: { ...session.conversation } }),
    ...(session.createdAt === undefined ? {} : { createdAt: session.createdAt }),
    ...(session.lastActiveAt === undefined ? {} : { lastActiveAt: session.lastActiveAt }),
    ...(session.parentId === undefined ? {} : { parentId: session.parentId }),
  })),
  frame:
    context.frame === null
      ? null
      : { kind: context.frame.kind, detail: context.frame.detail },
  dispatch,
  stage,
})

/* The default interior wearing the failure: Tend speaking about its own
   machinery in the header's state slot — the slot the shell lends, or a
   line of its own where no shell stands behind the region — above the
   region as it would stand with no view at all. */
function ViewFailure({
  kind,
  message,
  actions,
  refusal,
  host,
}: {
  readonly kind: ViewFailureKind
  readonly message: string
  readonly actions: readonly HeaderStateAction[]
  readonly refusal: string | null
  readonly host: HTMLElement | null
}) {
  const phone = useScreen().kind === "phone"
  const slot = (
    <span data-view-failure={kind} className="contents">
      <HeaderState
        state="broken"
        word={VIEW_FAILURE_WORD[kind]}
        sentence={message}
        actions={actions}
        phone={phone}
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
      <DefaultContextView />
    </>
  )
}

/* A crash inside the view's own render must not unmount the board. A new
   href mounts a new boundary; newer snapshot data clears a remembered crash
   for the same href so a transient bad draw cannot strand the region, and
   the person's Retry clears it by hand. */
class ViewErrorBoundary extends Component<
  {
    readonly children: ReactNode
    readonly revision: number
    readonly attempt: number
    readonly fallback: (message: string) => ReactNode
  },
  { readonly message: string | null }
> {
  override state: { readonly message: string | null } = { message: null }

  static getDerivedStateFromError(error: unknown) {
    return { message: speakable(error) }
  }

  override componentDidUpdate(previous: Readonly<{ revision: number; attempt: number }>) {
    if (
      this.state.message !== null &&
      (this.props.revision > previous.revision || this.props.attempt > previous.attempt)
    ) {
      this.setState({ message: null })
    }
  }

  override render() {
    if (this.state.message !== null) return this.props.fallback(this.state.message)
    return this.props.children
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

export function RegionView({
  context,
  client,
  revision,
  titleId = "context-view-title",
  affordances,
  cardOrder,
  titleActions,
  addsSessions,
  onPresentationSettled,
  stage = noStage,
  reloadContexts,
  applyContextConfiguration,
}: {
  readonly context: TendBoardContext
  readonly client: Pick<TendClientPort, "fetchViewBundle" | "dispatchAction">
  /** The snapshot's monotonic revision — a loader retry/reset signal, never
   *  part of the context-authored RegionProps. */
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
  readonly reloadContexts?: (contextIds: readonly string[]) => Promise<void>
  readonly applyContextConfiguration?: (targets: readonly { readonly contextId: string; readonly key: string }[]) => Promise<void>
}) {
  /* The shell's one minute clock, lent to the view so its rows' ages move
     on an idle board (ledger 210 #11) — one tick for the window, never a
     timer per row. */
  const now = useNow()
  const href = context.view?.href ?? null
  const [loaded, setLoaded] = useState<{
    readonly href: string
    readonly module: ViewModule
    readonly context: TendBoardContext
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
  /* The person's own hand on a failure: a Retry running, a Reload's
     refusal, a crash re-rendered, a failure settled into the default
     interior. All keyed by href, so a replaced bundle's failure and its
     recovery are forgotten together. */
  const [recovery, setRecovery] = useState<Recovery>(IDLE_RECOVERY)
  const [crashAttempt, setCrashAttempt] = useState(0)
  const [settled, setSettled] = useState<string | null>(null)
  const lastCompatible = useRef<{
    readonly href: string
    readonly context: TendBoardContext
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
          setLoaded({ href, module, context, revision })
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
    const handle = setTimeout(() => {
      failedAttempt.current = null
      setReloadRetryAttempt((attempt) => attempt + 1)
    }, delayMs)
    return () => clearTimeout(handle)
  }, [failure, href, onPresentationSettled])

  const settledFingerprint =
    context.view !== null &&
    (loaded?.href === href ||
      (failure?.href === href &&
        reloadRetryState.current.failures >=
          MAXIMUM_RELOAD_PRESENTATION_ATTEMPTS))
      ? context.view.fingerprint
      : null
  useEffect(() => {
    if (settledFingerprint !== null) {
      onPresentationSettled?.(settledFingerprint)
    }
  }, [onPresentationSettled, settledFingerprint])

  if (href === null) return <DefaultContextView />

  const host = titleActions ?? null
  const ownRecovery = recovery.href === href ? recovery : IDLE_RECOVERY
  /* The verbs, each named for the operation it really runs. Only the one
     that can help is offered: a fetch is retried; an immutable bundle that
     is not a component needs the context reloaded, where the shell lends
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
    reloadContexts === undefined
      ? null
      : {
          label: "Reload",
          onPress: () => {
            setRecovery({ href, pending: "reload", refusal: null })
            reloadContexts([context.id]).then(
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
    if (settled === href) return <DefaultContextView />
    return (
      <ViewFailure
        kind={failure.kind}
        message={failure.message}
        actions={actionsFor(failure.kind)}
        refusal={ownRecovery.refusal}
        host={host}
      />
    )
  }
  /* While a fingerprint loads, the region stands as it last stood: the
     previous view if one was imported, the default interior on first
     paint — never a blank. */
  if (loaded === null) return <DefaultContextView />

  if (loaded.href === href) {
    lastCompatible.current = { href, context, revision }
  }
  const compatible =
    loaded.href === href
      ? { context, revision }
      : lastCompatible.current?.href === loaded.href
        ? lastCompatible.current
        : loaded
  const renderedContext = compatible.context
  const dispatch: RegionProps["dispatch"] = (action, input) =>
    client.dispatchAction(renderedContext.id, action, input)

  /* The stage is lent as the module can honor it: a region whose module
     exports no Desk is told so in the console and nothing moves — the
     press is the author's mistake, never the person's fold. */
  const desk = loaded.module.Desk
  const props = regionPropsOf(
    renderedContext,
    dispatch,
    desk === null
      ? {
          ...stage,
          open: (key) => {
            console.warn(
              `The view for "${renderedContext.id}" exports no Desk; nothing opens for "${key}".`,
            )
          },
        }
      : stage,
  )
  const View = loaded.module.Region
  return (
    <TendViewProvider
      runtime={{
        context: renderedContext,
        titleId,
        ...(affordances === undefined ? {} : { affordances }),
        ...(cardOrder === undefined ? {} : { cardOrder }),
        ...(titleActions === undefined ? {} : { titleActions }),
        ...(addsSessions === undefined ? {} : { addsSessions }),
        ...(stage.intakeRequest === undefined ? {} : { intakeRequest: stage.intakeRequest }),
        ...(stage.consumeIntake === undefined ? {} : { consumeIntake: stage.consumeIntake }),
        ...(reloadContexts === undefined ? {} : { reloadContexts }),
        ...(applyContextConfiguration === undefined ? {} : { applyContextConfiguration }),
        /* The shell's one door out, reached module-level; the runtime is
           only how it gets to a kit that may not import it. */
        openExternal: openExternalHref,
        dispatch,
        /* The crash fallback's rows open through the same stage (codex #8). */
        stage,
        now,
      }}
    >
      <ViewErrorBoundary
        key={loaded.href}
        revision={compatible.revision}
        attempt={crashAttempt}
        fallback={(message) =>
          settled === loaded.href ? (
            <DefaultContextView />
          ) : (
            <ViewFailure kind="crash" message={message} actions={actionsFor("crash")} refusal={null} host={host} />
          )
        }
      >
        <View {...props} />
      </ViewErrorBoundary>
    </TendViewProvider>
  )
}
