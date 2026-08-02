/**
 * A context's own view, loaded and contained.
 *
 * Absent → the default view. Present → the built module is fetched over the
 * daemon socket, turned into a blob module and imported, with the renderer's
 * own React and `tend/ui` handed to it at import time. It reloads when the
 * context's fingerprint changes, exactly as the context's behavior does.
 *
 * Every way it can fail lands in the same place: the region keeps the default
 * rendering and says, in one line, which job failed and what the failure itself
 * said. There is no retry offered — a module that would not build, would not
 * import, or threw on its first render will do the same on the next attempt
 * until somebody edits the file, and the fingerprint change is what re-runs it.
 */

import { Component, useEffect, useState, type ReactNode } from "react"
import { FolderCode } from "lucide-react"

import type { TendCanvasContextView, TendContextViewModule } from "./client"
import { DefaultContextView } from "./tend-ui"
import { publishContextViewRuntime } from "./tend-view-runtime"

/** Which job failed. The label in front of the failure's own first line. */
type ContextViewFailure = {
  readonly label: "build" | "load" | "render"
  readonly detail: string
}

const MAXIMUM_VIEW_FAILURE_LENGTH = 240

/**
 * One line out of whatever the view threw. A stack trace pushed through the
 * region would be a paragraph of machinery where a sentence belongs.
 */
export const contextViewFailureLine = (reason: unknown): string => {
  const message =
    reason instanceof Error
      ? reason.message
      : typeof reason === "string"
        ? reason
        : String(reason)
  // The same line-break class the daemon’s issue rail refuses, written as
  // escapes for the same reason it gives: a raw control byte is a byte nobody
  // reviewing this file can see.
  const line = (message.split(/[\u000a\u000d\u0085\u2028\u2029]/)[0] ?? "").trim()
  if (line.length === 0) return "no reason given"
  return line.length <= MAXIMUM_VIEW_FAILURE_LENGTH
    ? line
    : `${line.slice(0, MAXIMUM_VIEW_FAILURE_LENGTH - 1).trimEnd()}…`
}

class ContextViewBoundary extends Component<
  {
    readonly onFailure: (reason: unknown) => void
    readonly children: ReactNode
  },
  { readonly crashed: boolean }
> {
  override state = { crashed: false }

  static getDerivedStateFromError() {
    return { crashed: true }
  }

  override componentDidCatch(error: unknown) {
    this.props.onFailure(error)
  }

  override render() {
    return this.state.crashed ? null : this.props.children
  }
}

type LoadedView = {
  readonly fingerprint: string
  readonly Component: () => ReactNode
}

/**
 * Built JavaScript into a live module, the only way a webview will take one:
 * a blob URL and a dynamic import. This is what `script-src 'self' blob:` in
 * `tauri.conf.json` is for, and the narrowest thing that works — the
 * alternative, an inline import map so bare specifiers resolve, would open
 * `script-src 'unsafe-inline'` for the whole shell.
 *
 * A seam because it is the one step no test environment has: happy-dom has no
 * module loader behind `URL.createObjectURL`.
 */
export type ContextViewImporter = (
  source: string,
) => Promise<{ readonly default?: unknown }>

const importFromBlob: ContextViewImporter = async (source) => {
  const url = URL.createObjectURL(
    new Blob([source], { type: "text/javascript" }),
  )
  try {
    return (await import(/* @vite-ignore */ url)) as {
      readonly default?: unknown
    }
  } finally {
    URL.revokeObjectURL(url)
  }
}

export function ContextView({
  contextId,
  contextName,
  descriptor,
  load,
  onOpenSource,
  importModule = importFromBlob,
}: {
  readonly contextId: string
  readonly contextName: string
  readonly descriptor: TendCanvasContextView
  readonly load: (contextId: string) => Promise<TendContextViewModule>
  readonly onOpenSource: () => void
  readonly importModule?: ContextViewImporter
}) {
  const [loaded, setLoaded] = useState<LoadedView | undefined>()
  const [failure, setFailure] = useState<ContextViewFailure | undefined>()
  const fingerprint = descriptor.fingerprint
  const buildIssue = descriptor.issue

  useEffect(() => {
    if (buildIssue !== undefined) {
      setLoaded(undefined)
      setFailure({ label: "build", detail: buildIssue })
      return
    }
    let disposed = false
    void load(contextId)
      .then(async (module) => {
        // Published before every import, not once at start-up, so a view is
        // never imported against a half-set global.
        publishContextViewRuntime()
        const imported = await importModule(module.source)
        if (disposed) return
        if (typeof imported.default !== "function") {
          throw new Error(
            "tend.view.tsx must default-export a React component.",
          )
        }
        setFailure(undefined)
        setLoaded({
          fingerprint,
          Component: imported.default as () => ReactNode,
        })
      })
      .catch((error: unknown) => {
        if (disposed) return
        // The previous build stays on screen only if it is the current one;
        // a fingerprint that failed to load has nothing standing behind it.
        setLoaded(undefined)
        setFailure({ label: "load", detail: contextViewFailureLine(error) })
      })
    return () => {
      disposed = true
    }
  }, [contextId, fingerprint, buildIssue, load, importModule])

  const CustomView =
    failure === undefined && loaded?.fingerprint === fingerprint
      ? loaded.Component
      : undefined

  return (
    <>
      {failure === undefined ? null : (
        <div className="context-load-error" role="alert">
          <div className="context-load-error__copy">
            <strong>Context view could not be rendered</strong>
            <span className="context-load-error__detail">
              {failure.label}: {failure.detail}
            </span>
          </div>
          <div className="context-load-error__actions">
            <button
              className="compact-action"
              type="button"
              aria-label={`Open source for ${contextName}`}
              onClick={onOpenSource}
            >
              <FolderCode size={16} aria-hidden="true" />
              Open source
            </button>
          </div>
        </div>
      )}
      {CustomView === undefined ? (
        <DefaultContextView />
      ) : (
        /* Keyed by build: a boundary that caught once stays caught, and the
           next build of the view deserves its own first render. */
        <ContextViewBoundary
          key={fingerprint}
          onFailure={(error) =>
            setFailure({
              label: "render",
              detail: contextViewFailureLine(error),
            })
          }
        >
          <CustomView />
        </ContextViewBoundary>
      )}
    </>
  )
}
