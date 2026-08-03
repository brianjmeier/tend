/**
 * The Tend app: the canvas, whole.
 *
 * One client port in, regions out. Every context in the snapshot owns a
 * region; the region's chrome — title, session count, the frame — is the
 * shell's, and its interior is the default view until custom views land.
 * A failing loop grays the interior from the chrome outside it (§6), which
 * is why the chrome and the interior are separate elements here rather
 * than one component's children.
 *
 * The app bar carries the connection truth: a daemon that cannot be
 * reached offers Retry; a daemon of a different build does not, because
 * retrying cannot change which binary is on the far end.
 */

import { Leaf, RotateCcw, Search, Settings, X } from "lucide-react"
import {
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react"

import { trapTabKey, useRestoreFocus } from "./a11y"
import type { NativeAppearancePort } from "./appearance"
import type {
  TendCanvasContext,
  TendClientPort,
  TendSettings,
} from "./client"
import type { DirectorySuggestionsPort } from "./directory-suggestions"
import type { MainWindowVisibilityPort } from "./main-window-visibility"
import { PathField } from "./PathField"
import {
  DefaultContextView,
  RegionFrame,
  RegionTitle,
  TendViewProvider,
  type TendViewRuntime,
} from "./tend-ui"
import "./styles.css"

export interface TendAppProps {
  readonly client: TendClientPort
  readonly mainWindowVisibility?: MainWindowVisibilityPort
  readonly nativeAppearance?: NativeAppearancePort
  readonly directorySuggestions?: DirectorySuggestionsPort
}

/** Search filters whole regions in, or the matching sessions of one. */
const filterCanvasContexts = (
  contexts: readonly TendCanvasContext[],
  query: string,
) => {
  const normalizedQuery = query.trim().toLowerCase()
  if (normalizedQuery.length === 0) return contexts
  const matches = (value: string) =>
    value.toLowerCase().includes(normalizedQuery)
  return contexts.flatMap((context) => {
    if (matches(context.title) || matches(context.id)) return [context]
    const sessions = context.sessions.filter(
      (session) => matches(session.displayName) || matches(session.id),
    )
    return sessions.length === 0 ? [] : [{ ...context, sessions }]
  })
}

const criticalFrameKinds = new Set([
  "context-unavailable",
  "duplicate-id",
  "reload-failing",
  "adapter-failing",
  "arrival-failing",
  "loop-failing",
])

function ContextRegion({
  context,
  index,
  wide,
}: {
  readonly context: TendCanvasContext
  readonly index: number
  readonly wide: boolean
}) {
  const runtime: TendViewRuntime = {
    context,
    titleId: `context-title-${index}`,
  }
  const critical =
    context.frame !== null && criticalFrameKinds.has(context.frame.kind)
  const failing = context.frame?.kind === "loop-failing"
  return (
    <section
      className={`context-region${wide ? " context-region--wide" : ""}${
        critical ? " context-region--error" : ""
      }`}
      aria-labelledby={runtime.titleId}
      data-context-id={context.id}
    >
      <TendViewProvider runtime={runtime}>
        <RegionTitle />
        <RegionFrame />
        <div
          className={`context-region__interior${
            failing ? " context-region__interior--failing" : ""
          }`}
        >
          <DefaultContextView />
        </div>
      </TendViewProvider>
    </section>
  )
}

type SettingsSaveState =
  | { readonly phase: "idle" }
  | { readonly phase: "pending" }
  | { readonly phase: "failed"; readonly message: string }

export function TendApp({
  client,
  nativeAppearance,
  directorySuggestions,
}: TendAppProps) {
  const state = useSyncExternalStore(
    client.subscribe,
    client.getState,
    client.getState,
  )
  const snapshot = state.snapshot
  const availableSettings = state.settings
  const appearance = availableSettings?.appearance ?? "light"

  const [canvasSearch, setCanvasSearch] = useState("")
  const [settingsDraft, setSettingsDraft] = useState<TendSettings | null>(null)
  const [settingsSaveState, setSettingsSaveState] =
    useState<SettingsSaveState>({ phase: "idle" })
  const settingsDialogRef = useRef<HTMLElement | null>(null)
  const settingsFormRef = useRef<HTMLFormElement | null>(null)
  const settingsCancelling = useRef(false)
  const settingsBaseline = useRef<TendSettings | null>(null)
  /* Whether any autosave landed since the dialog opened: Cancel only has
     something to undo when one did. */
  const settingsTouched = useRef(false)
  const searchInputRef = useRef<HTMLInputElement | null>(null)

  /* The dialog takes focus while it is open and hands it back on close. */
  useRestoreFocus(settingsDraft !== null)
  useEffect(() => {
    if (settingsDraft !== null) settingsDialogRef.current?.focus()
  }, [settingsDraft])

  useEffect(() => {
    void client.start()
  }, [client])

  useEffect(() => {
    document.documentElement.dataset.appearance = appearance
    nativeAppearance?.apply(appearance)
  }, [appearance, nativeAppearance])

  const visibleContexts =
    snapshot === undefined
      ? []
      : filterCanvasContexts(snapshot.contexts, canvasSearch)

  const settingsFromForm = (): TendSettings | null => {
    const form = settingsFormRef.current
    if (form === null || settingsDraft === null) return null
    const data = new FormData(form)
    const appearanceValue = data.get("appearance")
    return {
      appearance: appearanceValue === "dark" ? "dark" : "light",
      contextsDirectory: String(
        data.get("contextsDirectory") ?? settingsDraft.contextsDirectory,
      ),
      repositoryPath: String(
        data.get("repositoryPath") ?? settingsDraft.repositoryPath,
      ),
    }
  }

  const commitSettings = async () => {
    const next = settingsFromForm()
    if (next === null) return
    settingsTouched.current = true
    setSettingsSaveState({ phase: "pending" })
    try {
      await client.updateSettings(next)
      setSettingsSaveState({ phase: "idle" })
    } catch (error) {
      setSettingsSaveState({
        phase: "failed",
        message:
          error instanceof Error
            ? error.message
            : "Tend could not save these settings.",
      })
    }
  }

  const openSettings = () => {
    if (availableSettings === undefined) return
    settingsBaseline.current = availableSettings
    settingsTouched.current = false
    setSettingsSaveState({ phase: "idle" })
    setSettingsDraft(availableSettings)
  }

  const closeSettings = () => {
    settingsBaseline.current = null
    setSettingsSaveState({ phase: "idle" })
    setSettingsDraft(null)
  }

  const cancelSettings = () => {
    const baseline = settingsBaseline.current
    /* Cancel only has something to undo when an autosave landed — an
       untouched dialog closes without a save going out. */
    if (baseline !== null && settingsTouched.current) {
      void client.updateSettings(baseline).finally(() => {
        settingsBaseline.current = null
        setSettingsSaveState({ phase: "idle" })
        setSettingsDraft(null)
      })
      return
    }
    closeSettings()
  }

  return (
    <div className="tend-app">
      <header className="app-bar" data-tauri-drag-region>
        <div className="brand" aria-label="Tend" data-tauri-drag-region>
          <Leaf className="brand__mark" aria-hidden="true" />
          <span className="brand__name">Tend</span>
        </div>
        {state.status === "unavailable" ? (
          <div className="connection-issue" role="alert">
            <span className="connection-issue__dot" aria-hidden="true" />
            <span>{state.issue.message}</span>
            {/* Retry re-bootstraps and re-probes, which cannot change which
                binary is on the far end — the same reason the ensure loop
                deliberately stops retrying a skewed daemon. Offering it
                beside a sentence that says to quit and reopen points at the
                one action that will not work. */}
            {state.issue.code === "daemon-build-skew" ? null : (
              <button
                className="quiet-icon-button"
                type="button"
                aria-label="Retry connection"
                title="Retry connection"
                onClick={() => void client.retry()}
              >
                <RotateCcw size={17} aria-hidden="true" />
              </button>
            )}
          </div>
        ) : null}
        <label className="canvas-search">
          <Search size={16} aria-hidden="true" />
          <input
            ref={searchInputRef}
            type="search"
            aria-label="Search canvas"
            placeholder="Search canvas"
            value={canvasSearch}
            onInput={(event) => setCanvasSearch(event.currentTarget.value)}
          />
        </label>
        <div className="app-bar__actions">
          <button
            className="icon-button app-bar__action"
            type="button"
            aria-label="Settings"
            title="Settings"
            disabled={availableSettings === undefined || settingsDraft !== null}
            onClick={openSettings}
          >
            <Settings size={15} strokeWidth={1.8} aria-hidden="true" />
          </button>
        </div>
      </header>
      <main className="canvas-scroll" aria-label="Tend canvas">
        {snapshot === undefined ? (
          <p
            className="canvas-state"
            role={state.status === "connecting" ? "status" : undefined}
          >
            {state.status === "connecting"
              ? "Opening Tend…"
              : "The canvas could not be loaded."}
          </p>
        ) : snapshot.contexts.length === 0 ? (
          <div className="canvas-empty">
            <h2 className="canvas-empty__title">No contexts yet.</h2>
            <p className="canvas-empty__hint">
              A context is a directory in your contexts folder holding a
              tend.context.ts. Write one and it appears here.
            </p>
          </div>
        ) : visibleContexts.length === 0 ? (
          <p className="canvas-state" role="status">
            No matching contexts or sessions.
          </p>
        ) : (
          <div className="context-canvas">
            {visibleContexts.map((context, index) => (
              <ContextRegion
                key={context.id}
                context={context}
                index={index}
                wide={
                  visibleContexts.length % 2 === 1 &&
                  index === visibleContexts.length - 1
                }
              />
            ))}
          </div>
        )}
      </main>
      {settingsDraft === null ? null : (
        <div
          className="dialog-layer dialog-layer--settings"
          onKeyDown={(event) => {
            if (event.key === "Escape") {
              if (settingsSaveState.phase !== "pending") closeSettings()
              return
            }
            if (settingsDialogRef.current !== null) {
              trapTabKey(event, settingsDialogRef.current)
            }
          }}
        >
          <section
            ref={settingsDialogRef}
            tabIndex={-1}
            className="paper-dialog paper-dialog--settings"
            role="dialog"
            aria-modal="true"
            aria-labelledby="settings-title"
          >
            <header className="paper-dialog__header">
              <h2 id="settings-title">Settings</h2>
              <button
                className="quiet-icon-button"
                type="button"
                aria-label="Close Settings"
                title="Close Settings"
                disabled={settingsSaveState.phase === "pending"}
                onClick={closeSettings}
              >
                <X size={20} aria-hidden="true" />
              </button>
            </header>
            {/* Autosave: text fields commit when focus leaves them, everything
                else commits as it is chosen. Nothing here submits. */}
            <form
              ref={settingsFormRef}
              className="settings-form"
              aria-busy={settingsSaveState.phase === "pending"}
              onSubmit={(event) => {
                event.preventDefault()
                void commitSettings()
              }}
              onBlur={() => {
                // One-shot: it only ever suppresses the single blur that
                // Cancel's own pointerdown causes.
                if (settingsCancelling.current) {
                  settingsCancelling.current = false
                  return
                }
                void commitSettings()
              }}
            >
              <div
                className="path-field"
                role="radiogroup"
                aria-label="Appearance"
              >
                <span>Appearance</span>
                <div className="segmented">
                  <label className="segmented__option">
                    <input
                      type="radio"
                      name="appearance"
                      value="light"
                      defaultChecked={settingsDraft.appearance === "light"}
                      onChange={() => void commitSettings()}
                    />
                    <span>Light</span>
                  </label>
                  <label className="segmented__option">
                    <input
                      type="radio"
                      name="appearance"
                      value="dark"
                      defaultChecked={settingsDraft.appearance === "dark"}
                      onChange={() => void commitSettings()}
                    />
                    <span>Dark</span>
                  </label>
                </div>
              </div>
              <div className="settings-column">
                <PathField
                  label="Contexts directory"
                  name="contextsDirectory"
                  defaultValue={settingsDraft.contextsDirectory}
                  disabled={false}
                  suggest={directorySuggestions}
                />
                <PathField
                  label="Repository path"
                  name="repositoryPath"
                  defaultValue={settingsDraft.repositoryPath}
                  disabled={false}
                  suggest={directorySuggestions}
                />
              </div>
              {settingsSaveState.phase === "failed" ? (
                <p className="settings-form__error" role="alert">
                  {settingsSaveState.message}
                </p>
              ) : null}
            </form>
            {/* Pinned footer, a sibling of the scrollable form so a tall
                settings body can never push it outside the dialog. */}
            <footer className="paper-dialog__actions">
              <span className="paper-dialog__actions-note" role="status">
                {settingsSaveState.phase === "pending" ? "Saving…" : ""}
              </span>
              <button
                className="paper-button"
                type="button"
                onPointerDown={() => {
                  // Suppress the field blur's autosave: Cancel is about to
                  // restore the values the dialog opened with.
                  settingsCancelling.current = true
                }}
                onClick={() => {
                  settingsCancelling.current = false
                  cancelSettings()
                }}
              >
                Cancel
              </button>
              <button
                className="paper-button paper-button--accent"
                type="button"
                disabled={settingsSaveState.phase === "pending"}
                onClick={closeSettings}
              >
                Done
              </button>
            </footer>
          </section>
        </div>
      )}
    </div>
  )
}
