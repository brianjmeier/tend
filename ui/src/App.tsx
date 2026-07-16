import { useEffect, useRef, useState, useSyncExternalStore } from "react"
import { Archive, Check, FolderCode, PanelsTopLeft, Pencil, Plus, RotateCcw, Search, Settings, Wheat, X } from "lucide-react"

import {
  TendMutationError,
  type TendCanvasContext,
  type TendCanvasSession,
  type TendClientPort,
  type TendArtifactView,
  type TendSettings,
} from "./client"
import { ArtifactPanel } from "./ArtifactPanel"
import type { NativeAppearancePort } from "./appearance"
import {
  SessionAttachmentWindow,
  type SessionAttachmentWindowModel,
} from "./SessionAttachmentWindow"
import type { MainWindowVisibilityPort } from "./main-window-visibility"
import "./styles.css"

export interface TendAppProps {
  readonly client: TendClientPort
  readonly mainWindowVisibility?: MainWindowVisibilityPort
  readonly nativeAppearance?: NativeAppearancePort
}

const visibleSessionState = (session: TendCanvasSession) => {
  if (session.issue !== undefined) return "needs attention"
  if (session.lifecycle === "starting") return "starting"
  if (session.lifecycle === "missing") return "not running"
  if (session.activity === "requires-attention") return "requires attention"
  if (session.activity === "running") return "running"
  if (session.activity === "idle") return "idle"
  return undefined
}

type SessionMutation = {
  readonly kind: "archive" | "transfer"
  readonly phase: "pending" | "awaiting-snapshot" | "failed"
  readonly sourceContextId: string
  readonly toContextId?: string
  readonly message?: string
}

type ContextActionMutation = {
  readonly phase: "pending" | "failed"
  readonly message?: string
}

type ContextBuilderMutation = {
  readonly phase: "pending" | "failed"
  readonly message?: string
}

type SettingsSaveState =
  | { readonly phase: "idle" | "pending" }
  | { readonly phase: "failed"; readonly message: string }

type ArchivedSessionsSurface = {
  readonly phase: "loading" | "ready" | "failed"
  readonly sessions: readonly {
    readonly id: string
    readonly title: string
  }[]
  readonly restoringSessionId?: string
  readonly message?: string
}

type ArtifactSurfaceState = {
  readonly sessionId: string
  readonly selectedArtifactId?: string
  readonly artifact?: TendArtifactView
  readonly loading: boolean
  readonly error?: string
}

const artifactSeenKey = (sessionId: string, artifactId: string) =>
  `${sessionId}\0${artifactId}`

const contextActionKey = (contextId: string, actionId: string) =>
  `${contextId}:${actionId}`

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
      (session) => matches(session.displayName ?? session.id) || matches(session.id),
    )
    return sessions.length === 0 ? [] : [{ ...context, sessions }]
  })
}

type DragCandidate = {
  readonly pointerId: number
  readonly sessionId: string
  readonly attachmentId: string
  readonly title: string
  readonly sourceContextId: string
  readonly startX: number
  readonly startY: number
  readonly width: number
  dragging: boolean
}

type DragVisual = {
  readonly sessionId: string
  readonly title: string
  readonly sourceContextId: string
  readonly x: number
  readonly y: number
  readonly width: number
}

type WindowDragCandidate = {
  readonly attachmentId: string
  readonly pointerId: number
  readonly startX: number
  readonly startY: number
  readonly originX: number
  readonly originY: number
}

function SessionCard({
  session,
  mutation,
  onArchive,
  onRename,
  onRetryMutation,
  onPointerDown,
  onOpen,
  onOpenArtifacts,
  unseenArtifactCount,
  isDragging,
}: {
  readonly session: TendCanvasSession
  readonly mutation: SessionMutation | undefined
  readonly onArchive: () => void
  readonly onRename: (displayName: string | null) => Promise<void>
  readonly onRetryMutation: () => void
  readonly onPointerDown: (event: React.PointerEvent<HTMLElement>) => void
  readonly onOpen: () => void
  readonly onOpenArtifacts: () => void
  readonly unseenArtifactCount: number
  readonly isDragging: boolean
}) {
  const [editingName, setEditingName] = useState(false)
  const [nameDraft, setNameDraft] = useState(session.displayName ?? "")
  const [namePending, setNamePending] = useState(false)
  const [nameError, setNameError] = useState<string | undefined>()
  const state = visibleSessionState(session)
  const title = session.displayName ?? session.id
  const labelledIdentity =
    session.displayName === undefined
      ? session.id
      : `${session.displayName} (${session.id})`
  const agentStatusId = `session-agent-status-${session.attachmentId}`
  const archivePending =
    mutation !== undefined && mutation.phase !== "failed"
  const archiveLabel =
    mutation?.kind === "archive" && mutation.phase === "pending"
      ? `Archiving ${session.id}`
      : mutation?.kind === "archive" && mutation.phase === "awaiting-snapshot"
        ? `Waiting to remove ${session.id} from the canvas`
        : mutation?.kind === "transfer" && mutation.phase !== "failed"
          ? `Session move in progress for ${session.id}`
        : `Archive ${session.id}`
  if (editingName) {
    return (
      <article
        className="session-card session-card--editing"
        data-session-id={session.id}
      >
        <form
          className="session-card__rename-form"
          onSubmit={(event) => {
            event.preventDefault()
            if (namePending) return
            const displayName = String(
              new FormData(event.currentTarget).get("displayName") ?? "",
            ).trim()
            setNamePending(true)
            setNameError(undefined)
            const requestedName = displayName.length === 0 ? null : displayName
            void onRename(requestedName).then(
              () => {
                setNamePending(false)
                setEditingName(false)
              },
              (error) => {
                setNamePending(false)
                setNameError(
                  error instanceof TendMutationError
                    ? error.message
                    : "Tend could not rename this session. Retry to try again.",
                )
              },
            )
          }}
          onPointerDown={(event) => event.stopPropagation()}
        >
          <label className="path-field session-card__rename-label">
            <span>Session display name</span>
            <input
              aria-label="Session display name"
              autoFocus
              maxLength={80}
              name="displayName"
              value={nameDraft}
              onChange={(event) => setNameDraft(event.currentTarget.value)}
            />
          </label>
          <div className="session-card__rename-actions">
            <button
              className="compact-action session-card__rename-save"
              type="submit"
              aria-label="Save session display name"
              disabled={namePending}
            >
              <Check size={15} aria-hidden="true" />
              {namePending ? "Saving…" : "Save"}
            </button>
            <button
              className="compact-action session-card__rename-cancel"
              type="button"
              disabled={namePending}
              onClick={() => {
                setNameDraft(session.displayName ?? "")
                setNameError(undefined)
                setEditingName(false)
              }}
            >
              Cancel
            </button>
          </div>
          {nameError === undefined ? null : (
            <span className="session-card__rename-error" role="alert">
              {nameError}
            </span>
          )}
        </form>
      </article>
    )
  }
  return (
    <article
      className={`session-card${isDragging ? " session-card--dragging" : ""}`}
      data-session-id={session.id}
      onPointerDown={onPointerDown}
    >
      <button
        className="session-card__open"
        type="button"
        aria-label={`Open session ${labelledIdentity}`}
        aria-describedby={
          session.agentStatus === undefined ? undefined : agentStatusId
        }
        disabled={session.lifecycle === "missing"}
        onClick={onOpen}
      >
      <div className="session-card__body">
        <span className="session-card__title">{title}</span>
        {session.displayName === undefined ? null : (
          <span className="session-card__identity">{session.id}</span>
        )}
        {session.agentStatus === undefined ? null : (
          <span id={agentStatusId} className="session-card__agent-status">
            {session.agentStatus}
          </span>
        )}
        {session.issue === undefined ? null : (
          <span className="session-card__issue">{session.issue.message}</span>
        )}
      </div>
      {state === undefined ? null : (
        <span
          className={`session-card__state${
            session.issue !== undefined || session.lifecycle === "missing"
              ? " session-card__state--error"
              : session.lifecycle === "starting" || session.activity === undefined
                ? ""
                : ` session-card__state--${session.activity}`
          }`}
        >
          {state}
        </span>
      )}
      </button>
      {(session.artifacts?.length ?? 0) === 0 ? null : (
        <button
          className={`session-card__artifacts${unseenArtifactCount === 0 ? "" : " session-card__artifacts--unseen"}`}
          type="button"
          aria-label={`Open artifacts for ${labelledIdentity}, ${unseenArtifactCount} unseen`}
          title={`${session.artifacts!.length} ${session.artifacts!.length === 1 ? "artifact" : "artifacts"}`}
          onClick={onOpenArtifacts}
          onPointerDown={(event) => event.stopPropagation()}
        >
          <PanelsTopLeft size={18} aria-hidden="true" />
          {unseenArtifactCount === 0 ? null : (
            <span className="session-card__artifact-badge" aria-hidden="true">
              {unseenArtifactCount}
            </span>
          )}
        </button>
      )}
      <button
        className="session-card__rename"
        type="button"
        aria-label={`Rename session ${session.id}`}
        title={`Rename ${title}`}
        disabled={archivePending}
        onClick={() => {
          setNameDraft(session.displayName ?? "")
          setNameError(undefined)
          setEditingName(true)
        }}
        onPointerDown={(event) => event.stopPropagation()}
      >
        <Pencil size={17} aria-hidden="true" />
      </button>
      <button
        className="session-card__archive"
        type="button"
        aria-label={archiveLabel}
        title={archiveLabel}
        disabled={archivePending}
        onClick={onArchive}
        onPointerDown={(event) => event.stopPropagation()}
      >
        <Archive size={18} aria-hidden="true" />
      </button>
      {mutation?.phase === "failed" ? (
        <div className="session-card__mutation-error" role="alert">
          <span>{mutation.message}</span>
          <button
            className="session-card__retry"
            type="button"
            aria-label={`Retry ${mutation.kind === "archive" ? "archive" : "move"} ${session.id}`}
            onClick={onRetryMutation}
            onPointerDown={(event) => event.stopPropagation()}
          >
            <RotateCcw size={14} aria-hidden="true" />
            Retry
          </button>
        </div>
      ) : null}
    </article>
  )
}

function ContextRegion({
  client,
  context,
  index,
  wide,
  mutations,
  contextActionMutations,
  onArchive,
  onTransfer,
  onContextAction,
  dragVisual,
  dragTargetId,
  onDragTargetChange,
  onSessionPointerDown,
  onSessionOpen,
  onArtifactsOpen,
  seenArtifactRevisions,
}: {
  readonly client: TendClientPort
  readonly context: TendCanvasContext
  readonly index: number
  readonly wide: boolean
  readonly mutations: Readonly<Record<string, SessionMutation>>
  readonly contextActionMutations: Readonly<
    Record<string, ContextActionMutation>
  >
  readonly onArchive: (sessionId: string, contextId: string) => void
  readonly onTransfer: (
    sessionId: string,
    sourceContextId: string,
    toContextId: string,
  ) => void
  readonly onContextAction: (contextId: string, actionId: string) => void
  readonly dragVisual: DragVisual | null
  readonly dragTargetId: string | null
  readonly onDragTargetChange: (
    pointerId: number,
    contextId: string | null,
  ) => void
  readonly onSessionPointerDown: (
    event: React.PointerEvent<HTMLElement>,
    session: TendCanvasSession,
    contextId: string,
  ) => void
  readonly onSessionOpen: (
    session: TendCanvasSession,
    contextTitle: string,
  ) => void
  readonly onArtifactsOpen: (session: TendCanvasSession) => void
  readonly seenArtifactRevisions: Readonly<Record<string, number>>
}) {
  const titleId = `context-title-${index}`
  const sessionCount = context.sessions.length
  const hasProblem =
    context.availability === "unavailable" || context.issue !== undefined
  const presentation = hasProblem ? undefined : context.presentation
  const isDropEligible =
    dragVisual !== null &&
    context.id !== dragVisual.sourceContextId &&
    context.availability === "active" &&
    context.issue === undefined
  return (
    <section
      className={`context-region${wide ? " context-region--wide" : ""}${
        hasProblem ? " context-region--error" : ""
      }${isDropEligible ? " context-region--drop-eligible" : ""}${
        isDropEligible && dragTargetId === context.id
          ? " context-region--drop-target"
          : ""
      }`}
      aria-labelledby={titleId}
      data-context-id={context.id}
      onPointerEnter={(event) => {
        if (isDropEligible) onDragTargetChange(event.pointerId, context.id)
      }}
      onPointerLeave={(event) => {
        if (dragTargetId === context.id) {
          onDragTargetChange(event.pointerId, null)
        }
      }}
    >
      <header className="context-region__header">
        <div className="context-region__title">
          <div className="context-region__title-line">
            <h2 id={titleId}>{context.title}</h2>
            {context.availability === "unavailable" ? (
              <span className="context-status context-status--critical">
                <span className="status-dot status-dot--danger" aria-hidden="true" />
                source needs attention
              </span>
            ) : presentation?.status === undefined ? null : (
              <span
                className={`context-status context-status--${presentation.status.tone}`}
              >
                <span className="status-dot" aria-hidden="true" />
                {presentation.status.text}
              </span>
            )}
          </div>
          <span className="context-region__count">
            {sessionCount} {sessionCount === 1 ? "session" : "sessions"}
          </span>
        </div>
      </header>
      {hasProblem ? (
        <div className="context-load-error" role="alert">
          <div className="context-load-error__copy">
            <strong>
              {context.issue === undefined
                ? "Context source could not be loaded"
                : "Context update needs attention"}
            </strong>
            <span>
              {context.issue?.message ??
                "Tend could not load this context’s source. Its known sessions remain visible."}
            </span>
          </div>
          <div className="context-load-error__actions">
            <button
              className="compact-action"
              type="button"
              aria-label={`Retry ${context.title}`}
              onClick={() => void client.retry()}
            >
              <RotateCcw size={16} aria-hidden="true" />
              Retry
            </button>
            <button
              className="compact-action"
              type="button"
              aria-label={`Open source for ${context.title}`}
              onClick={() => void client.openContextSource(context.id)}
            >
              <FolderCode size={16} aria-hidden="true" />
              Open source
            </button>
          </div>
        </div>
      ) : null}
      {presentation === undefined ? null : (
        <div className="context-presentation">
          {presentation.text.length === 0 ? null : (
            <div className="context-presentation__text">
              {presentation.text.map((block, blockIndex) => (
                <p key={`${presentation.revision}-${blockIndex}`}>{block}</p>
              ))}
            </div>
          )}
          {presentation.actions.length === 0 ? null : (
            <div className="context-presentation__actions">
              {presentation.actions.map((action) => {
                const mutation =
                  contextActionMutations[contextActionKey(context.id, action.id)]
                const label =
                  mutation?.phase === "pending"
                    ? `${action.label} in progress`
                    : action.label
                return (
                  <div className="context-presentation__action" key={action.id}>
                    <button
                      className="compact-action"
                      type="button"
                      disabled={mutation?.phase === "pending"}
                      aria-label={label}
                      onClick={() => onContextAction(context.id, action.id)}
                    >
                      {action.label}
                    </button>
                    {mutation?.phase === "failed" ? (
                      <span className="context-presentation__action-error" role="alert">
                        {mutation.message}
                      </span>
                    ) : null}
                  </div>
                )
              })}
            </div>
          )}
        </div>
      )}
      <div className="session-grid">
        {context.sessions.length === 0 ? (
          <p className="empty-context">No active sessions.</p>
        ) : (
          context.sessions.map((session, sessionIndex) => (
            <SessionCard
              key={`${session.id}-${sessionIndex}`}
              session={session}
              mutation={mutations[session.id]}
              onArchive={() => onArchive(session.id, context.id)}
              onRename={(displayName) =>
                client
                  .setSessionDisplayName(session.id, displayName)
                  .then(() => undefined)
              }
              onRetryMutation={() => {
                const mutation = mutations[session.id]
                if (mutation?.kind === "transfer" && mutation.toContextId !== undefined) {
                  onTransfer(session.id, context.id, mutation.toContextId)
                } else {
                  onArchive(session.id, context.id)
                }
              }}
              onPointerDown={(event) =>
                onSessionPointerDown(event, session, context.id)
              }
              onOpen={() => onSessionOpen(session, context.title)}
              onOpenArtifacts={() => onArtifactsOpen(session)}
              unseenArtifactCount={(session.artifacts ?? []).filter(
                (artifact) =>
                  (seenArtifactRevisions[
                    artifactSeenKey(session.id, artifact.artifactId)
                  ] ?? 0) < artifact.revision,
              ).length}
              isDragging={
                dragVisual?.sessionId === session.id &&
                dragVisual.sourceContextId === context.id
              }
            />
          ))
        )}
      </div>
    </section>
  )
}

export function TendApp({
  client,
  mainWindowVisibility,
  nativeAppearance,
}: TendAppProps) {
  const state = useSyncExternalStore(
    client.subscribe,
    client.getState,
    client.getState,
  )
  const [settingsDraft, setSettingsDraft] = useState<TendSettings | null>(null)
  const [settingsSaveState, setSettingsSaveState] = useState<SettingsSaveState>({
    phase: "idle",
  })
  const [canvasSearch, setCanvasSearch] = useState("")
  const [sessionMutations, setSessionMutations] = useState<
    Readonly<Record<string, SessionMutation>>
  >({})
  const [contextActionMutations, setContextActionMutations] = useState<
    Readonly<Record<string, ContextActionMutation>>
  >({})
  const mutationLocks = useRef(new Set<string>())
  const contextActionLocks = useRef(new Set<string>())
  const contextBuilderLock = useRef(false)
  const contextBuilderAttachmentIds = useRef(new Set<string>())
  const dragCandidate = useRef<DragCandidate | null>(null)
  const suppressedSessionOpen = useRef(new Set<string>())
  const windowDrag = useRef<WindowDragCandidate | null>(null)
  const nextWindowZ = useRef(20)
  const transferAction = useRef<
    (sessionId: string, sourceContextId: string, toContextId: string) => void
  >(() => undefined)
  const [dragVisual, setDragVisual] = useState<DragVisual | null>(null)
  const [dragTargetId, setDragTargetId] = useState<string | null>(null)
  const [attachmentWindows, setAttachmentWindows] = useState<
    readonly SessionAttachmentWindowModel[]
  >([])
  const [contextBuilderMutation, setContextBuilderMutation] =
    useState<ContextBuilderMutation | null>(null)
  const [detachedContextBuilder, setDetachedContextBuilder] = useState(false)
  const [archivedSessionsSurface, setArchivedSessionsSurface] =
    useState<ArchivedSessionsSurface | null>(null)
  const archivedSessionsRequest = useRef(0)
  const [appVisible, setAppVisible] = useState(true)
  const [artifactSurface, setArtifactSurface] =
    useState<ArtifactSurfaceState | null>(null)
  const [seenArtifactRevisions, setSeenArtifactRevisions] = useState<
    Readonly<Record<string, number>>
  >({})
  const artifactRequestRevision = useRef(0)

  useEffect(() => {
    void client.start()
  }, [client])

  useEffect(() => {
    if (mainWindowVisibility === undefined) return
    let disposed = false
    let eventRevision = 0
    let unsubscribe: (() => void) | undefined
    void (async () => {
      try {
        const stopListening = await mainWindowVisibility.subscribe(
          (visible) => {
            eventRevision += 1
            if (!disposed) setAppVisible(visible)
          },
        )
        if (disposed) {
          stopListening()
          return
        }
        unsubscribe = stopListening
        const queryRevision = eventRevision
        const visible = await mainWindowVisibility.getVisible()
        if (!disposed && eventRevision === queryRevision) {
          setAppVisible(visible)
        }
      } catch {
        // A missing native visibility seam leaves the shell safely visible.
      }
    })()
    return () => {
      disposed = true
      unsubscribe?.()
    }
  }, [mainWindowVisibility])

  const availableSettings = state.settings
  const snapshot = state.snapshot
  const visibleContexts = filterCanvasContexts(
    snapshot?.contexts ?? [],
    canvasSearch,
  )
  const appearance = availableSettings?.appearance ?? "light"
  const artifactSession = artifactSurface === null
    ? undefined
    : snapshot?.contexts
        .flatMap((context) => context.sessions)
        .find((session) => session.id === artifactSurface.sessionId)

  useEffect(() => {
    document.documentElement.dataset.appearance = appearance
    void nativeAppearance?.apply(appearance)
  }, [appearance, nativeAppearance])

  useEffect(() => {
    if (snapshot === undefined) return
    setSessionMutations((current) => {
      let changed = false
      const next = { ...current }
      for (const [sessionId, mutation] of Object.entries(current)) {
        if (mutation.phase !== "awaiting-snapshot") {
          continue
        }
        const currentContext = snapshot.contexts.find((context) =>
          context.sessions.some((session) => session.id === sessionId),
        )
        const mutationArrived =
          mutation.kind === "archive"
            ? currentContext === undefined
            : currentContext?.id === mutation.toContextId
        if (mutationArrived) {
          delete next[sessionId]
          mutationLocks.current.delete(sessionId)
          changed = true
        }
      }
      return changed ? next : current
    })
  }, [snapshot])

  useEffect(() => {
    if (
      snapshot === undefined ||
      artifactSurface === null ||
      artifactSession !== undefined
    ) return
    artifactRequestRevision.current += 1
    setArtifactSurface(null)
  }, [artifactSession, artifactSurface, snapshot])

  useEffect(() => {
    if (snapshot === undefined) return
    const activeAttachments = new Map(
      snapshot.contexts.flatMap((context) =>
        context.sessions.map((session) => [
          session.attachmentId,
          {
            contextTitle: context.title,
            title: session.displayName ?? session.id,
          },
        ] as const),
      ),
    )
    setAttachmentWindows((current) => {
      let changed = false
      const next = current.flatMap((sessionWindow) => {
        if (contextBuilderAttachmentIds.current.has(sessionWindow.attachmentId)) {
          return [sessionWindow]
        }
        const active = activeAttachments.get(
          sessionWindow.attachmentId,
        )
        if (active === undefined) {
          changed = true
          return []
        }
        if (
          active.contextTitle === sessionWindow.contextTitle &&
          active.title === sessionWindow.title
        ) return [sessionWindow]
        changed = true
        return [{
          ...sessionWindow,
          contextTitle: active.contextTitle,
          title: active.title,
        }]
      })
      return changed ? next : current
    })
  }, [snapshot])

  const archiveSession = (sessionId: string, contextId: string) => {
    if (mutationLocks.current.has(sessionId)) return
    mutationLocks.current.add(sessionId)
    setSessionMutations((current) => ({
      ...current,
      [sessionId]: {
        kind: "archive",
        phase: "pending",
        sourceContextId: contextId,
      },
    }))
    void client.archiveSession(sessionId).then(
      () =>
        setSessionMutations((current) => ({
          ...current,
          [sessionId]: {
            kind: "archive",
            phase: "awaiting-snapshot",
            sourceContextId: contextId,
          },
        })),
      (error) => {
        mutationLocks.current.delete(sessionId)
        setSessionMutations((current) => ({
          ...current,
          [sessionId]: {
            kind: "archive",
            phase: "failed",
            sourceContextId: contextId,
            message:
              error instanceof TendMutationError
                ? error.message
                : "Tend could not archive this session. Retry to try again.",
          },
        }))
      },
    )
  }

  const transferSession = (
    sessionId: string,
    sourceContextId: string,
    toContextId: string,
  ) => {
    if (mutationLocks.current.has(sessionId)) return
    mutationLocks.current.add(sessionId)
    setSessionMutations((current) => ({
      ...current,
      [sessionId]: {
        kind: "transfer",
        phase: "pending",
        sourceContextId,
        toContextId,
      },
    }))
    void client.transferSession(sessionId, toContextId).then(
      () =>
        setSessionMutations((current) => ({
          ...current,
          [sessionId]: {
            kind: "transfer",
            phase: "awaiting-snapshot",
            sourceContextId,
            toContextId,
          },
        })),
      (error) => {
        mutationLocks.current.delete(sessionId)
        setSessionMutations((current) => ({
          ...current,
          [sessionId]: {
            kind: "transfer",
            phase: "failed",
            sourceContextId,
            toContextId,
            message:
              error instanceof TendMutationError
                ? error.message
                : "Tend could not move this session. Retry to try again.",
          },
        }))
      },
    )
  }
  transferAction.current = transferSession

  const invokeContextAction = (contextId: string, actionId: string) => {
    const key = contextActionKey(contextId, actionId)
    if (contextActionLocks.current.has(key)) return
    contextActionLocks.current.add(key)
    setContextActionMutations((current) => ({
      ...current,
      [key]: { phase: "pending" },
    }))
    void client.invokeContextAction(contextId, actionId).then(
      () => {
        contextActionLocks.current.delete(key)
        setContextActionMutations((current) => {
          const { [key]: _, ...remaining } = current
          return remaining
        })
      },
      (error) => {
        contextActionLocks.current.delete(key)
        setContextActionMutations((current) => ({
          ...current,
          [key]: {
            phase: "failed",
            message:
              error instanceof TendMutationError
                ? error.message
                : "Tend could not run this context action. Retry to try again.",
          },
        }))
      },
    )
  }

  useEffect(() => {
    const clearDrag = (removeClickSuppression = false) => {
      const candidate = dragCandidate.current
      dragCandidate.current = null
      setDragTargetId(null)
      setDragVisual(null)
      if (removeClickSuppression && candidate?.dragging) {
        suppressedSessionOpen.current.delete(candidate.attachmentId)
      }
    }
    const moveDrag = (event: PointerEvent) => {
      const candidate = dragCandidate.current
      if (candidate === null || event.pointerId !== candidate.pointerId) return
      if (!candidate.dragging) {
        const distance = Math.hypot(
          event.clientX - candidate.startX,
          event.clientY - candidate.startY,
        )
        if (distance < 7) return
        candidate.dragging = true
        suppressedSessionOpen.current.add(candidate.attachmentId)
      }
      event.preventDefault()
      setDragVisual({
        sessionId: candidate.sessionId,
        title: candidate.title,
        sourceContextId: candidate.sourceContextId,
        x: event.clientX,
        y: event.clientY,
        width: candidate.width,
      })
    }
    const finishDrag = (event: PointerEvent) => {
      const candidate = dragCandidate.current
      if (candidate === null || event.pointerId !== candidate.pointerId) return
      const releaseElement =
        document.elementFromPoint(event.clientX, event.clientY) ??
        (event.target instanceof HTMLElement ? event.target : null)
      const destinationContextId = releaseElement
        ?.closest<HTMLElement>("[data-context-id]")
        ?.dataset.contextId
      const releaseSnapshot = client.getState().snapshot
      const sourceSession = releaseSnapshot?.contexts
        .find((context) => context.id === candidate.sourceContextId)
        ?.sessions.find(
          (session) =>
            session.id === candidate.sessionId &&
            session.attachmentId === candidate.attachmentId,
        )
      const destination =
        candidate.dragging && sourceSession !== undefined
          ? releaseSnapshot?.contexts.find(
              (context) =>
                context.id === destinationContextId &&
                context.id !== candidate.sourceContextId &&
                context.availability === "active" &&
                context.issue === undefined,
            )?.id ?? null
          : null
      clearDrag()
      if (candidate.dragging) {
        window.setTimeout(() => {
          suppressedSessionOpen.current.delete(candidate.attachmentId)
        }, 0)
      }
      if (destination !== null) {
        transferAction.current(
          candidate.sessionId,
          candidate.sourceContextId,
          destination,
        )
      }
    }
    const cancelDrag = (event: PointerEvent) => {
      const candidate = dragCandidate.current
      if (candidate === null || event.pointerId !== candidate.pointerId) return
      clearDrag(true)
    }
    const clearDragOnBlur = () => clearDrag(true)
    window.addEventListener("pointermove", moveDrag, { passive: false })
    window.addEventListener("pointerup", finishDrag)
    window.addEventListener("pointercancel", cancelDrag)
    window.addEventListener("blur", clearDragOnBlur)
    return () => {
      window.removeEventListener("pointermove", moveDrag)
      window.removeEventListener("pointerup", finishDrag)
      window.removeEventListener("pointercancel", cancelDrag)
      window.removeEventListener("blur", clearDragOnBlur)
    }
  }, [client])

  useEffect(() => {
    const moveWindow = (event: PointerEvent) => {
      const candidate = windowDrag.current
      if (candidate === null || event.pointerId !== candidate.pointerId) return
      event.preventDefault()
      setAttachmentWindows((current) =>
        current.map((sessionWindow) => {
          if (sessionWindow.attachmentId !== candidate.attachmentId) {
            return sessionWindow
          }
          const width = sessionWindow.geometry.width
          const height = sessionWindow.geometry.height
          return {
            ...sessionWindow,
            geometry: {
              ...sessionWindow.geometry,
              x: Math.max(
                12,
                Math.min(
                  window.innerWidth - width - 12,
                  candidate.originX + event.clientX - candidate.startX,
                ),
              ),
              y: Math.max(
                68,
                Math.min(
                  window.innerHeight - height - 12,
                  candidate.originY + event.clientY - candidate.startY,
                ),
              ),
            },
          }
        }),
      )
    }
    const finishWindowMove = (event: PointerEvent) => {
      if (windowDrag.current?.pointerId === event.pointerId) {
        windowDrag.current = null
      }
    }
    const clearWindowMove = () => {
      windowDrag.current = null
    }
    window.addEventListener("pointermove", moveWindow, { passive: false })
    window.addEventListener("pointerup", finishWindowMove)
    window.addEventListener("pointercancel", finishWindowMove)
    window.addEventListener("blur", clearWindowMove)
    return () => {
      window.removeEventListener("pointermove", moveWindow)
      window.removeEventListener("pointerup", finishWindowMove)
      window.removeEventListener("pointercancel", finishWindowMove)
      window.removeEventListener("blur", clearWindowMove)
    }
  }, [])

  const beginSessionDrag = (
    event: React.PointerEvent<HTMLElement>,
    session: TendCanvasSession,
    contextId: string,
  ) => {
    if (
      event.button !== 0 ||
      dragCandidate.current !== null ||
      mutationLocks.current.has(session.id)
    ) return
    const bounds = event.currentTarget.getBoundingClientRect()
    dragCandidate.current = {
      pointerId: event.pointerId,
      sessionId: session.id,
      attachmentId: session.attachmentId,
      title: session.displayName ?? session.id,
      sourceContextId: contextId,
      startX: event.clientX,
      startY: event.clientY,
      width: Math.min(560, Math.max(240, bounds.width)),
      dragging: false,
    }
  }

  const changeDragTarget = (
    pointerId: number,
    contextId: string | null,
  ) => {
    if (dragCandidate.current?.pointerId === pointerId) {
      setDragTargetId(contextId)
    }
  }

  const raiseWindow = (attachmentId: string) => {
    const zIndex = ++nextWindowZ.current
    setAttachmentWindows((current) =>
      current.map((sessionWindow) =>
        sessionWindow.attachmentId === attachmentId
          ? { ...sessionWindow, zIndex }
          : sessionWindow,
      ),
    )
  }

  const openAttachmentWindow = ({
    attachmentId,
    title,
    contextTitle,
  }: {
    readonly attachmentId: string
    readonly title: string
    readonly contextTitle?: string
  }) => {
    const zIndex = ++nextWindowZ.current
    setAttachmentWindows((current) => {
      const existing = current.find(
        (sessionWindow) => sessionWindow.attachmentId === attachmentId,
      )
      if (existing !== undefined) {
        return current.map((sessionWindow) =>
          sessionWindow.attachmentId === attachmentId
            ? { ...sessionWindow, minimized: false, zIndex }
            : sessionWindow,
        )
      }
      const width = Math.min(
        680,
        window.innerWidth - 64,
        Math.max(560, Math.round(window.innerWidth * 0.38)),
      )
      const height = Math.min(
        490,
        window.innerHeight - 138,
        Math.max(380, Math.round(window.innerHeight * 0.49)),
      )
      const hasRoomForTwo = window.innerWidth >= width * 2 + 64
      const secondWindow = current.length === 1 && hasRoomForTwo
      const offset = current.length * 36
      const canvasTop = 56
      return [
        ...current,
        {
          attachmentId,
          title,
          contextTitle,
          minimized: false,
          zIndex,
          geometry: {
            x: secondWindow
              ? Math.max(24, window.innerWidth - width * 2 - 20)
              : Math.max(24, window.innerWidth - width - 38 - offset),
            y: secondWindow
              ? canvasTop + Math.min(230, Math.max(24, window.innerHeight - 56 - height - 16))
              : canvasTop + Math.max(24, 62 + offset),
            width,
            height,
            maximized: false,
          },
        },
      ]
    })
  }

  const openSession = (session: TendCanvasSession, contextTitle: string) => {
    if (session.lifecycle === "missing") return
    if (suppressedSessionOpen.current.delete(session.attachmentId)) return
    openAttachmentWindow({
      attachmentId: session.attachmentId,
      title: session.displayName ?? session.id,
      contextTitle,
    })
  }

  const openArtifacts = (session: TendCanvasSession) => {
    artifactRequestRevision.current += 1
    setArtifactSurface({
      sessionId: session.id,
      loading: false,
    })
  }

  const selectArtifact = (artifactId: string) => {
    const surface = artifactSurface
    if (surface === null) return
    const requestRevision = ++artifactRequestRevision.current
    setArtifactSurface({
      sessionId: surface.sessionId,
      selectedArtifactId: artifactId,
      loading: true,
    })
    void client.inspectArtifacts(surface.sessionId).then(
      (artifacts) => {
        if (artifactRequestRevision.current !== requestRevision) return
        const artifact = artifacts.find(
          (candidate) => candidate.artifactId === artifactId,
        )
        if (artifact === undefined) {
          setArtifactSurface({
            sessionId: surface.sessionId,
            selectedArtifactId: artifactId,
            loading: false,
            error: "That artifact is no longer available.",
          })
          return
        }
        setSeenArtifactRevisions((current) => ({
          ...current,
          [artifactSeenKey(surface.sessionId, artifactId)]: artifact.revision,
        }))
        setArtifactSurface({
          sessionId: surface.sessionId,
          selectedArtifactId: artifactId,
          artifact,
          loading: false,
        })
      },
      () => {
        if (artifactRequestRevision.current !== requestRevision) return
        setArtifactSurface({
          sessionId: surface.sessionId,
          selectedArtifactId: artifactId,
          loading: false,
          error: "Tend could not open this artifact. Retry to try again.",
        })
      },
    )
  }

  const startContextBuilder = () => {
    if (contextBuilderLock.current) return
    contextBuilderLock.current = true
    setContextBuilderMutation({ phase: "pending" })
    void client.startContextBuilder().then(
      (builder) => {
        contextBuilderLock.current = false
        contextBuilderAttachmentIds.current.add(builder.attachmentId)
        setDetachedContextBuilder(false)
        setContextBuilderMutation(null)
        openAttachmentWindow({
          attachmentId: builder.attachmentId,
          title: builder.name,
        })
      },
      (error) => {
        contextBuilderLock.current = false
        setContextBuilderMutation({
          phase: "failed",
          message:
            error instanceof TendMutationError
              ? error.message
              : "Tend could not start the Context Builder. Retry to try again.",
        })
      },
    )
  }

  const openArchivedSessions = () => {
    const request = ++archivedSessionsRequest.current
    setArchivedSessionsSurface({ phase: "loading", sessions: [] })
    void client.inspectArchivedSessions().then(
      (sessions) => {
        if (archivedSessionsRequest.current !== request) return
        setArchivedSessionsSurface({
          phase: "ready",
          sessions: sessions.map((session) => ({
            id: session.id,
            title: session.displayName ?? session.id,
          })),
        })
      },
      (error) => {
        if (archivedSessionsRequest.current !== request) return
        setArchivedSessionsSurface({
          phase: "failed",
          sessions: [],
          message:
            error instanceof TendMutationError
              ? error.message
              : "Tend could not read archived sessions. Retry to try again.",
        })
      },
    )
  }

  const restoreArchivedSession = (sessionId: string) => {
    const surface = archivedSessionsSurface
    if (surface === null || surface.restoringSessionId !== undefined) return
    const request = ++archivedSessionsRequest.current
    setArchivedSessionsSurface({
      ...surface,
      restoringSessionId: sessionId,
    })
    void client.restoreSession(sessionId).then(
      () => {
        // The canvas gains the session only from its later daemon snapshot.
        // This drawer is refreshed from the durable inventory, never patched.
        if (archivedSessionsRequest.current === request) {
          openArchivedSessions()
        }
      },
      (error) => {
        if (archivedSessionsRequest.current !== request) return
        setArchivedSessionsSurface({
          ...surface,
          phase: "failed",
          message:
            error instanceof TendMutationError
              ? error.message
              : "Tend could not restore this session. Retry to try again.",
        })
      },
    )
  }

  const beginWindowMove = (
    event: React.PointerEvent<HTMLElement>,
    sessionWindow: SessionAttachmentWindowModel,
  ) => {
    if (event.button !== 0 || sessionWindow.geometry.maximized) return
    event.preventDefault()
    raiseWindow(sessionWindow.attachmentId)
    windowDrag.current = {
      attachmentId: sessionWindow.attachmentId,
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      originX: sessionWindow.geometry.x,
      originY: sessionWindow.geometry.y,
    }
  }

  const updateWindowGeometry = (
    attachmentId: string,
    nextGeometry: Pick<SessionAttachmentWindowModel["geometry"], "width" | "height">,
  ) => {
    setAttachmentWindows((current) =>
      current.map((sessionWindow) =>
        sessionWindow.attachmentId === attachmentId
          ? {
              ...sessionWindow,
              geometry: { ...sessionWindow.geometry, ...nextGeometry },
            }
          : sessionWindow,
      ),
    )
  }

  const toggleWindowMaximize = (attachmentId: string) => {
    setAttachmentWindows((current) =>
      current.map((sessionWindow) =>
        sessionWindow.attachmentId === attachmentId
          ? {
              ...sessionWindow,
              minimized: false,
              zIndex: ++nextWindowZ.current,
              geometry: {
                ...sessionWindow.geometry,
                maximized: !sessionWindow.geometry.maximized,
              },
            }
          : sessionWindow,
      ),
    )
  }

  const minimizeWindow = (attachmentId: string) => {
    setAttachmentWindows((current) =>
      current.map((sessionWindow) =>
        sessionWindow.attachmentId === attachmentId
          ? { ...sessionWindow, minimized: true }
          : sessionWindow,
      ),
    )
  }

  const closeWindow = (attachmentId: string) => {
    if (contextBuilderAttachmentIds.current.delete(attachmentId)) {
      setDetachedContextBuilder(true)
    }
    setAttachmentWindows((current) =>
      current.filter((sessionWindow) => sessionWindow.attachmentId !== attachmentId),
    )
  }

  const saveSettings = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (settingsDraft === null || settingsSaveState.phase === "pending") return
    const form = new FormData(event.currentTarget)
    const settings = {
      appearance: String(form.get("appearance") ?? "light") as
        | "light"
        | "dark",
      contextsDirectory: String(form.get("contextsDirectory") ?? ""),
      repositoryPath: String(form.get("repositoryPath") ?? ""),
    }
    setSettingsSaveState({ phase: "pending" })
    void client.updateSettings(settings).then(
      () => {
        setSettingsSaveState({ phase: "idle" })
        setSettingsDraft(null)
      },
      () => {
        setSettingsSaveState({
          phase: "failed",
          message: "Tend could not save these settings. Check the paths and retry.",
        })
      },
    )
  }

  return (
    <div className="tend-app">
      <header className="app-bar">
        <div className="brand" aria-label="Tend">
          <Wheat className="brand__mark" aria-hidden="true" />
          <span className="brand__name">Tend</span>
        </div>
        {state.status === "unavailable" ? (
          <div className="connection-issue" role="alert">
            <span className="connection-issue__dot" aria-hidden="true" />
            <span>{state.issue.message}</span>
            <button
              className="quiet-icon-button"
              type="button"
              aria-label="Retry connection"
              title="Retry connection"
              onClick={() => void client.retry()}
            >
              <RotateCcw size={17} aria-hidden="true" />
            </button>
          </div>
        ) : null}
        <label className="canvas-search">
          <Search size={16} aria-hidden="true" />
          <input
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
            aria-label={
              contextBuilderMutation?.phase === "pending"
                ? "Starting Context Builder"
                : detachedContextBuilder
                  ? "Resume Context Builder"
                  : "Create context"
            }
            title={
              detachedContextBuilder ? "Resume Context Builder" : "Create context"
            }
            disabled={
              state.status !== "ready" ||
              contextBuilderMutation?.phase === "pending"
            }
            onClick={startContextBuilder}
          >
            <Plus size={21} aria-hidden="true" />
          </button>
          <button
            className="icon-button app-bar__action"
            type="button"
            aria-label="Archived sessions"
            title="Archived sessions"
            disabled={
              state.status !== "ready" ||
              archivedSessionsSurface?.restoringSessionId !== undefined
            }
            onClick={openArchivedSessions}
          >
            <Archive size={19} aria-hidden="true" />
          </button>
          <button
            className="icon-button app-bar__action"
            type="button"
            aria-label="Settings"
            title="Settings"
            disabled={availableSettings === undefined || settingsDraft !== null}
            onClick={() => {
              if (availableSettings === undefined || settingsDraft !== null) return
              setSettingsSaveState({ phase: "idle" })
              setSettingsDraft({ ...availableSettings })
            }}
          >
            <Settings size={20} aria-hidden="true" />
          </button>
        </div>
      </header>
      <main className="canvas-scroll" aria-label="Tend canvas">
        {contextBuilderMutation?.phase === "failed" ? (
          <div className="canvas-create-control">
            <div className="canvas-create-error" role="alert">
              <span>{contextBuilderMutation.message}</span>
              <button
                className="compact-action"
                type="button"
                aria-label="Retry Context Builder"
                onClick={startContextBuilder}
              >
                <RotateCcw size={14} aria-hidden="true" />
                Retry
              </button>
            </div>
          </div>
        ) : null}
        {snapshot === undefined ? (
          <p className="canvas-state" role={state.status === "connecting" ? "status" : undefined}>
            {state.status === "connecting" ? "Opening Tend…" : "The canvas could not be loaded."}
          </p>
        ) : snapshot.contexts.length === 0 ? (
          <p className="canvas-state">No contexts yet.</p>
        ) : visibleContexts.length === 0 ? (
          <p className="canvas-state" role="status">
            No matching contexts or sessions.
          </p>
        ) : (
          <div className="context-canvas">
            {visibleContexts.map((context, index) => (
              <ContextRegion
                key={`${context.id}-${index}`}
                client={client}
                context={context}
                index={index}
                wide={
                  visibleContexts.length % 2 === 1 &&
                  index === visibleContexts.length - 1
                }
                mutations={sessionMutations}
                contextActionMutations={contextActionMutations}
                onArchive={archiveSession}
                onTransfer={transferSession}
                onContextAction={invokeContextAction}
                dragVisual={dragVisual}
                dragTargetId={dragTargetId}
                onDragTargetChange={changeDragTarget}
                onSessionPointerDown={beginSessionDrag}
                onSessionOpen={openSession}
                onArtifactsOpen={openArtifacts}
                seenArtifactRevisions={seenArtifactRevisions}
              />
            ))}
          </div>
        )}
      </main>
      {archivedSessionsSurface === null ? null : (
        <section className="archived-sessions" role="dialog" aria-modal="false" aria-label="Archived sessions">
          <header className="archived-sessions__header">
            <div>
              <span>Session history</span>
              <h2>Archived sessions</h2>
            </div>
            <button
              className="quiet-icon-button"
              type="button"
              aria-label="Close archived sessions"
              onClick={() => {
                archivedSessionsRequest.current += 1
                setArchivedSessionsSurface(null)
              }}
            >
              <X size={18} aria-hidden="true" />
            </button>
          </header>
          <div className="archived-sessions__body">
            {archivedSessionsSurface.phase === "loading" ? (
              <p>Reading archived sessions…</p>
            ) : archivedSessionsSurface.phase === "failed" ? (
              <div role="alert">
                <p>{archivedSessionsSurface.message}</p>
                <button className="compact-action" type="button" onClick={openArchivedSessions}>
                  <RotateCcw size={14} aria-hidden="true" />
                  Retry
                </button>
              </div>
            ) : archivedSessionsSurface.sessions.length === 0 ? (
              <p>No archived sessions.</p>
            ) : (
              <ul>
                {archivedSessionsSurface.sessions.map((session) => (
                  <li key={session.id}>
                    <div>
                      <strong>{session.title}</strong>
                      {session.title === session.id ? null : <small>{session.id}</small>}
                    </div>
                    <button
                      className="compact-action"
                      type="button"
                      aria-label={`Restore ${session.title}`}
                      disabled={archivedSessionsSurface.restoringSessionId !== undefined}
                      onClick={() => restoreArchivedSession(session.id)}
                    >
                      <RotateCcw size={14} aria-hidden="true" />
                      {archivedSessionsSurface.restoringSessionId === session.id ? "Restoring…" : "Restore"}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </section>
      )}
      {dragVisual === null ? null : (
        <div
          className="session-drag-preview"
          role="status"
          aria-label={`Moving ${dragVisual.title}`}
          style={{
            left: dragVisual.x + 14,
            top: dragVisual.y + 14,
            width: dragVisual.width,
          }}
        >
          {dragVisual.title}
        </div>
      )}
      {artifactSurface === null || artifactSession === undefined ? null : (
        <ArtifactPanel
          sessionId={artifactSurface.sessionId}
          sessionTitle={artifactSession.displayName ?? artifactSession.id}
          summaries={artifactSession.artifacts ?? []}
          selectedArtifactId={artifactSurface.selectedArtifactId}
          artifact={artifactSurface.artifact}
          loading={artifactSurface.loading}
          error={artifactSurface.error}
          onInteract={(interaction) =>
            client.dispatchArtifactInteraction(
              artifactSurface.sessionId,
              interaction,
            )
          }
          onSelect={selectArtifact}
          onClose={() => {
            artifactRequestRevision.current += 1
            setArtifactSurface(null)
          }}
        />
      )}
      <div className="session-window-layer" aria-label="Open session windows">
        {attachmentWindows.map((sessionWindow) => (
          <SessionAttachmentWindow
            key={sessionWindow.attachmentId}
            client={client}
            appearance={appearance}
            appVisible={appVisible}
            sessionWindow={sessionWindow}
            onRaise={raiseWindow}
            onMoveStart={beginWindowMove}
            onGeometryChange={updateWindowGeometry}
            onMaximize={toggleWindowMaximize}
            onMinimize={minimizeWindow}
            onClose={closeWindow}
          />
        ))}
      </div>
      {settingsDraft === null ? null : (
        <div className="dialog-layer">
          <section
            className="paper-dialog"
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
              onClick={() => {
                setSettingsSaveState({ phase: "idle" })
                setSettingsDraft(null)
              }}
            >
              <X size={20} aria-hidden="true" />
            </button>
          </header>
          <form
            className="settings-form"
            aria-busy={settingsSaveState.phase === "pending"}
            onSubmit={saveSettings}
          >
            <label className="path-field">
              <span>Appearance</span>
              <select
                name="appearance"
                aria-label="Appearance"
                defaultValue={settingsDraft.appearance}
                disabled={settingsSaveState.phase === "pending"}
              >
                <option value="light">Light</option>
                <option value="dark">Dark</option>
              </select>
            </label>
            <label className="path-field">
              <span>Contexts directory</span>
              <input
                name="contextsDirectory"
                defaultValue={settingsDraft.contextsDirectory}
                autoComplete="off"
                spellCheck="false"
                disabled={settingsSaveState.phase === "pending"}
              />
            </label>
            <label className="path-field">
              <span>Repository path</span>
              <input
                name="repositoryPath"
                defaultValue={settingsDraft.repositoryPath}
                autoComplete="off"
                spellCheck="false"
                disabled={settingsSaveState.phase === "pending"}
              />
            </label>
            {settingsSaveState.phase === "failed" ? (
              <p className="settings-form__error" role="alert">
                {settingsSaveState.message}
              </p>
            ) : null}
            <div className="paper-dialog__actions">
              <button
                className="paper-button paper-button--accent"
                type="submit"
                disabled={settingsSaveState.phase === "pending"}
              >
                {settingsSaveState.phase === "pending"
                  ? "Saving settings…"
                  : "Save settings"}
              </button>
            </div>
          </form>
          </section>
        </div>
      )}
    </div>
  )
}
