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
 * rendering — each falls back to the default interior wearing the labeled
 * failure, and the crash is walled off by an error boundary so one bad
 * view cannot take the canvas down.
 */

import {
  Component,
  useEffect,
  useRef,
  useState,
  type ComponentType,
  type ReactNode,
} from "react"

import type { TendCanvasContext, TendClientPort } from "./client"
import {
  DefaultContextView,
  TendViewProvider,
  type RegionProps,
  type SessionAffordances,
} from "./tend-ui"
import { publishContextViewRuntime } from "./tend-view-runtime"

type ViewComponent = ComponentType<RegionProps>

const REACT_COMPONENT_TYPES = new Set([
  Symbol.for("react.forward_ref"),
  Symbol.for("react.lazy"),
  Symbol.for("react.memo"),
])

const isViewComponent = (value: unknown): value is ViewComponent =>
  typeof value === "function" ||
  (typeof value === "object" &&
    value !== null &&
    REACT_COMPONENT_TYPES.has(Reflect.get(value, "$$typeof") as symbol))

const speakable = (error: unknown): string =>
  error instanceof Error && error.message.length > 0
    ? error.message
    : "The failure did not say why."

/* One import per href for the app's lifetime — the daemon serves a bundle
   immutable per fingerprint, and the href carries the fingerprint. A failed
   load leaves the map so the next snapshot render tries again. */
const loadedViews = new Map<string, Promise<ViewComponent>>()

const importViewModule = async (source: string): Promise<ViewComponent> => {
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
  const component = (module as { default?: unknown }).default
  if (!isViewComponent(component)) {
    throw new Error(
      "The view module does not default-export a React component.",
    )
  }
  return component as ViewComponent
}

const loadView = (
  href: string,
  fetchViewBundle: TendClientPort["fetchViewBundle"],
): Promise<ViewComponent> => {
  const cached = loadedViews.get(href)
  if (cached !== undefined) {
    loadedViews.delete(href)
    loadedViews.set(href, cached)
    return cached
  }
  const loading = fetchViewBundle(href).then(importViewModule)
  loadedViews.set(href, loading)
  loading.catch(() => {
    if (loadedViews.get(href) === loading) loadedViews.delete(href)
  })
  return loading
}

/* The default interior wearing the failure: Tend speaking about its own
   machinery, in the frame's critical dress, above the region as it would
   stand with no view at all. */
function FailedView({ message }: { readonly message: string }) {
  return (
    <>
      <p
        className="context-region__frame context-region__frame--critical"
        role="alert"
        data-view-failure=""
      >
        {message}
      </p>
      <DefaultContextView />
    </>
  )
}

/* A crash inside the view's own render must not unmount the canvas. A new
   href mounts a new boundary; newer snapshot data clears a remembered crash
   for the same href so a transient bad draw cannot strand the region. */
class ViewErrorBoundary extends Component<
  { readonly children: ReactNode; readonly revision: number },
  { readonly message: string | null }
> {
  override state: { readonly message: string | null } = { message: null }

  static getDerivedStateFromError(error: unknown) {
    return { message: speakable(error) }
  }

  override componentDidUpdate(previous: Readonly<{ revision: number }>) {
    if (
      this.state.message !== null &&
      this.props.revision > previous.revision
    ) {
      this.setState({ message: null })
    }
  }

  override render() {
    if (this.state.message !== null) {
      return (
        <FailedView
          message={`This context’s view crashed — ${this.state.message}`}
        />
      )
    }
    return this.props.children
  }
}

export function RegionView({
  context,
  client,
  revision,
  titleId = "context-view-title",
  affordances,
}: {
  readonly context: TendCanvasContext
  readonly client: Pick<TendClientPort, "fetchViewBundle" | "dispatchCommand">
  /** The snapshot's monotonic revision — a loader retry/reset signal, never
   *  part of the context-authored RegionProps. */
  readonly revision: number
  readonly titleId?: string
  readonly affordances?: SessionAffordances
}) {
  const href = context.view?.href ?? null
  const [loaded, setLoaded] = useState<{
    readonly href: string
    readonly component: ViewComponent
    readonly context: TendCanvasContext
    readonly revision: number
  } | null>(null)
  const [failure, setFailure] = useState<{
    readonly href: string
    readonly message: string
  } | null>(null)
  const failedAttempt = useRef<{
    readonly href: string
    readonly revision: number
  } | null>(null)
  const lastCompatible = useRef<{
    readonly href: string
    readonly context: TendCanvasContext
    readonly revision: number
  } | null>(null)

  useEffect(() => {
    if (href === null) return
    const failed = failedAttempt.current
    if (failed?.href === href && failed.revision >= revision) return
    setFailure((current) => (current?.href === href ? null : current))
    let cancelled = false
    loadView(href, client.fetchViewBundle).then(
      (component) => {
        if (!cancelled) {
          failedAttempt.current = null
          setLoaded({ href, component, context, revision })
          setFailure((current) => (current?.href === href ? null : current))
        }
      },
      (error) => {
        if (!cancelled) {
          failedAttempt.current = { href, revision }
          setFailure({ href, message: speakable(error) })
        }
      },
    )
    return () => {
      cancelled = true
    }
  }, [href, client, revision])

  if (href === null) return <DefaultContextView />
  if (failure !== null && failure.href === href) {
    return (
      <FailedView
        message={`This context’s view failed — ${failure.message}`}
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
  const dispatch: RegionProps["dispatch"] = (command, input) =>
    client.dispatchCommand(renderedContext.id, command, input)

  const props: RegionProps = {
    draw: renderedContext.draw ?? null,
    sessions: renderedContext.sessions.map((session) => ({
      id: session.id,
      displayName: session.displayName,
      alive: session.alive,
      machine: session.machine,
      terminal: session.terminal,
      card: {
        context: session.card.context ?? null,
        agent: session.card.agent,
      },
    })),
    frame:
      renderedContext.frame === null
        ? null
        : {
            kind: renderedContext.frame.kind,
            detail: renderedContext.frame.detail,
          },
    dispatch,
  }
  const View = loaded.component
  return (
    <TendViewProvider
      runtime={{
        context: renderedContext,
        titleId,
        ...(affordances === undefined ? {} : { affordances }),
      }}
    >
      <ViewErrorBoundary key={loaded.href} revision={compatible.revision}>
        <View {...props} />
      </ViewErrorBoundary>
    </TendViewProvider>
  )
}
