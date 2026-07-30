import { useCallback, useEffect, useId, useMemo, useRef, useState, useSyncExternalStore } from "react"
import { Archive, Check, FolderCode, Leaf, Pencil, Plus, Reply, RotateCcw, Search, Send, Settings, X } from "lucide-react"

import {
  reservedBoardArtifactId,
  TendMutationError,
  type TendArtifactDocument,
  type TendArtifactJsonValue,
  type TendArtifactSummary,
  type TendCanvasContext,
  type TendCanvasSession,
  type TendCanvasSnapshot,
  type TendClientPort,
  type TendArtifactView,
  type TendContextBoardView,
  type TendHomeProvisionResult,
  type TendHomeView,
  type TendSessionRefView,
  type TendSettings,
} from "./client"
import { useRestoreFocus, trapTabKey } from "./a11y"
import { IconActionButton } from "./controls"
import { ArtifactPanel, ArtifactRenderer } from "./ArtifactPanel"
import {
  AttachmentWindowManager,
  type AttachmentWindowManagerHandle,
} from "./AttachmentWindowManager"
import type { SessionWindowArtifacts } from "./SessionAttachmentWindow"
import type { NativeAppearancePort } from "./appearance"
import type { DirectorySuggestionsPort } from "./directory-suggestions"
import { PathField } from "./PathField"
import {
  type ArchiveSessionMutationInput,
  type SessionMutation,
  type TransferSessionMutationInput,
  useSessionMutationCoordinator,
} from "./session-mutation-coordinator"
import type { MainWindowVisibilityPort } from "./main-window-visibility"
import "./styles.css"

export interface TendAppProps {
  readonly client: TendClientPort
  readonly mainWindowVisibility?: MainWindowVisibilityPort
  readonly nativeAppearance?: NativeAppearancePort
  readonly directorySuggestions?: DirectorySuggestionsPort
}

const remoteHostFromHomeId = (homeId: string) =>
  homeId.startsWith("ssh:") ? homeId.slice("ssh:".length) : homeId

// The transport badge shows a context's remote host. A load-bearing `home`
// affiliation wins over the cosmetic `execution` badge when both are present.
const contextTransportHost = (context: TendCanvasContext) =>
  context.home !== undefined
    ? remoteHostFromHomeId(context.home)
    : context.execution?.host

// The add-a-home field mirrors the native `is_valid_home_host` rule: a literal
// SSH alias only (user/port/identity belong in the SSH config, never here).
const isValidRemoteHost = (value: string) =>
  value.length > 0 &&
  value.length <= 64 &&
  /^[A-Za-z0-9][A-Za-z0-9_.-]*$/.test(value)

// The status dot for a configured home, driven by its live stream state. A
// host not yet reflected in `state.homes` reads as connecting (neutral).
const homeStatusTone = (
  status: TendHomeView["status"] | undefined,
): "positive" | "neutral" | "negative" =>
  status === "connected"
    ? "positive"
    : status === "unreachable"
      ? "negative"
      : "neutral"

// Per-host provisioning progress rendered in machine voice inside the dialog.
type HomeProvisionState =
  | { readonly phase: "pending" }
  | { readonly phase: "done"; readonly result: TendHomeProvisionResult }
  | { readonly phase: "failed" }

const visibleSessionState = (session: TendCanvasSession) => {
  if (session.issue !== undefined) return "needs you"
  if (session.lifecycle === "starting") return "starting"
  if (session.lifecycle === "missing") return "not running"
  if (session.activity === "requires-attention") return "needs you"
  if (session.activity === "running") return "running"
  if (session.activity === "idle") return "idle"
  return undefined
}

// A write the user started against a context — invoking one of its actions, or
// starting the Context Builder. Both report the same two things: it is in
// flight, or it failed and here is what to say. Success is the absence of one.
type ContextMutation = {
  readonly phase: "pending" | "failed"
  readonly message?: string
}

// Settings autosave: every edit persists on its own, so this only reports the
// in-flight write. `failed` keeps the last attempted values on screen unsaved.
type SettingsSaveState =
  | { readonly phase: "idle" | "pending" }
  | { readonly phase: "failed"; readonly message: string }

const sameSettings = (a: TendSettings, b: TendSettings) => {
  const aHomes = a.remoteHomes ?? []
  const bHomes = b.remoteHomes ?? []
  return (
    a.appearance === b.appearance &&
    a.contextsDirectory === b.contextsDirectory &&
    a.repositoryPath === b.repositoryPath &&
    aHomes.length === bHomes.length &&
    aHomes.every((host, index) => host === bHomes[index])
  )
}

type ArchivedSessionsSurface = {
  readonly phase: "loading" | "ready" | "failed"
  readonly sessions: readonly {
    readonly id: string
    readonly title: string
  }[]
  readonly restoringSessionId?: string
  readonly message?: string
}

// A context board opened behind the region chip. Mirrors the session artifact
// surface, but the document is fetched by context id (routing by the context's
// home) and its actions ride the context action rails.
type ContextBoardSurfaceState = {
  readonly contextId: string
  readonly contextTitle: string
  // The board's home affiliation, so `session-ref`s resolve within it only.
  readonly contextHome?: string
  readonly view?: TendContextBoardView
  readonly loading: boolean
  readonly error?: string
}

// The board route carries no timestamp; the artifact surface never renders one,
// so a stable placeholder satisfies the shared TendArtifactView shape.
const CONTEXT_BOARD_PLACEHOLDER_UPDATED_AT = "1970-01-01T00:00:00.000Z"

const contextBoardArtifactView = (
  surface: ContextBoardSurfaceState,
): TendArtifactView | undefined =>
  surface.view === undefined
    ? undefined
    : {
        sessionId: surface.contextId,
        artifactId: reservedBoardArtifactId,
        title: "Board",
        lifecycle: "active",
        revision: surface.view.revision,
        updatedAt: CONTEXT_BOARD_PLACEHOLDER_UPDATED_AT,
        document: surface.view.document,
      }

const contextActionKey = (contextId: string, actionId: string) =>
  `${contextId}:${actionId}`

const activeBoardSummary = (
  session: TendCanvasSession,
): TendArtifactSummary | undefined =>
  session.artifacts?.find(
    (artifact) =>
      artifact.artifactId === reservedBoardArtifactId &&
      artifact.lifecycle === "active",
  )

// The board's attention call is driven by an `ask` component in its document.
const documentHasAsk = (document: TendArtifactDocument): boolean =>
  document.components.some((component) => component.type === "ask")

// Everything a session has written, as the UI holds it. `hasAsk` drives the
// chip's attention call; `views` are what the window sidebar renders, and stay
// empty while the fetch is in flight or after it failed.
type SessionArtifacts = {
  readonly fingerprint: string
  readonly hasAsk: boolean
  readonly views: readonly TendArtifactView[]
}

const activeArtifactSummaries = (
  session: TendCanvasSession,
): readonly TendArtifactSummary[] =>
  (session.artifacts ?? []).filter(
    (artifact) => artifact.lifecycle === "active",
  )

// What a session has written, in one string. Any write — a new artifact, a
// revision, an archival — changes it, and it is derived from the canvas
// snapshot alone, so a window knows synchronously what it is arriving to.
const artifactFingerprint = (session: TendCanvasSession): string =>
  activeArtifactSummaries(session)
    .map((artifact) => `${artifact.artifactId}:${artifact.revision}`)
    .sort()
    .join("\0")

// Every session that has written something, with the documents. Summaries carry
// no component info, so documents are fetched lazily — only for sessions that
// keep an active artifact, and only when the fingerprint changes. Ordinary
// canvas re-renders never refetch; a fetch failure degrades to "no call,
// nothing to show".
const useSessionArtifacts = (
  client: TendClientPort,
  snapshot: TendCanvasSnapshot | undefined,
): Readonly<Record<string, SessionArtifacts>> => {
  const [artifacts, setArtifacts] = useState<
    Readonly<Record<string, SessionArtifacts>>
  >({})
  const inFlight = useRef(new Set<string>())

  useEffect(() => {
    if (snapshot === undefined) return
    for (const context of snapshot.contexts) {
      for (const session of context.sessions) {
        if (activeArtifactSummaries(session).length === 0) continue
        const sessionId = session.id
        const fingerprint = artifactFingerprint(session)
        if (artifacts[sessionId]?.fingerprint === fingerprint) continue
        const key = `${sessionId}\0${fingerprint}`
        if (inFlight.current.has(key)) continue
        inFlight.current.add(key)
        void client.inspectArtifacts(sessionId).then(
          (views) => {
            inFlight.current.delete(key)
            const board = views.find(
              (artifact) => artifact.artifactId === reservedBoardArtifactId,
            )
            setArtifacts((current) => ({
              ...current,
              [sessionId]: {
                fingerprint,
                hasAsk: board !== undefined && documentHasAsk(board.document),
                views: views.filter(
                  (artifact) => artifact.lifecycle === "active",
                ),
              },
            }))
          },
          () => {
            // Degrade silently: cache "nothing" at this fingerprint so a
            // transient failure does not refetch on every canvas re-render.
            inFlight.current.delete(key)
            setArtifacts((current) => ({
              ...current,
              [sessionId]: { fingerprint, hasAsk: false, views: [] },
            }))
          },
        )
      }
    }
  }, [snapshot, artifacts, client])

  return artifacts
}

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

/**
 * A question standing between a dropped card and the move it asked for. The
 * session has not gone anywhere: no transfer is issued until Move, and Cancel
 * leaves nothing behind on either side of the wire.
 */
type IntakeSurfaceState = {
  readonly sessionId: string
  readonly sessionTitle: string
  readonly contextId: string
  readonly contextTitle: string
  readonly document: TendArtifactDocument
  /**
   * The intake revision this panel was opened against. Identity is not usable
   * here: the canvas decoder builds a fresh object graph on every publish, and
   * the canvas republishes whenever any agent anywhere prints a line — so an
   * identity check would close the panel out from under someone mid-answer.
   */
  readonly revision: number
  readonly anchor: { readonly left: number; readonly top: number }
}

const INTAKE_PANEL_WIDTH = 380
const INTAKE_PANEL_MARGIN = 16

/**
 * An intake with no authored component asks nothing — the compiler's root stack
 * is all that is left — so the move goes straight through.
 */
const intakeAsksSomething = (document: TendArtifactDocument): boolean =>
  document.components.length > 1

/**
 * Anchored to the region the card landed on — centred across it and hung just
 * under its header, so the context keeps its own name and status visible above
 * the question it is asking. Clamped into the viewport, because a region at the
 * canvas edge must not push the question off screen.
 */
const intakeAnchorFor = (
  region: HTMLElement | null,
  release: { readonly x: number; readonly y: number },
): IntakeSurfaceState["anchor"] => {
  const bounds = region?.getBoundingClientRect()
  if (bounds === undefined) {
    return { left: release.x, top: release.y }
  }
  const header = region
    ?.querySelector(".context-region__header")
    ?.getBoundingClientRect()
  return {
    left: Math.min(
      Math.max(
        bounds.left + bounds.width / 2 - INTAKE_PANEL_WIDTH / 2,
        INTAKE_PANEL_MARGIN,
      ),
      Math.max(
        window.innerWidth - INTAKE_PANEL_WIDTH - INTAKE_PANEL_MARGIN,
        INTAKE_PANEL_MARGIN,
      ),
    ),
    top: Math.max(
      (header?.bottom ?? bounds.top) + INTAKE_PANEL_MARGIN,
      INTAKE_PANEL_MARGIN,
    ),
  }
}

/**
 * Two voices, one panel. The eyebrow and the Move/Cancel pair are Tend's
 * machine print — Tend owns the commit. Everything between them is the
 * context's own document, rendered in the hand voice the boards already speak:
 * the context owns the question, and Tend never writes one for it.
 */
function IntakePanel({
  surface,
  panelRef,
  onMove,
  onCancel,
}: {
  readonly surface: IntakeSurfaceState
  readonly panelRef: React.RefObject<HTMLElement | null>
  readonly onMove: (
    data: Readonly<Record<string, TendArtifactJsonValue>>,
  ) => void
  readonly onCancel: () => void
}) {
  const answers = useRef<Readonly<Record<string, TendArtifactJsonValue>>>({})
  return (
    <div
      className="intake-layer"
      // Click-away is a cancel: the drop asked a question and the user walked
      // past it. Nothing has changed anywhere, so there is nothing to undo.
      onPointerDown={onCancel}
    >
      <section
        ref={panelRef}
        tabIndex={-1}
        className="intake-panel"
        role="dialog"
        aria-modal="false"
        aria-label={`${surface.contextTitle} · on arrival`}
        style={{ left: surface.anchor.left, top: surface.anchor.top }}
        onPointerDown={(event) => event.stopPropagation()}
      >
        <span className="intake-panel__eyebrow">
          {surface.contextTitle} · on arrival
        </span>
        <div className="intake-panel__surface">
          <ArtifactRenderer
            document={surface.document}
            onDataChange={(data) => {
              answers.current = data
            }}
          />
        </div>
        <div className="intake-panel__actions">
          <button
            className="paper-button paper-button--accent"
            type="button"
            aria-label={`Move ${surface.sessionTitle} to ${surface.contextTitle}`}
            onClick={() => onMove(answers.current)}
          >
            Move
          </button>
          <button
            className="compact-action"
            type="button"
            aria-label={`Cancel moving ${surface.sessionTitle}`}
            onClick={onCancel}
          >
            Cancel
          </button>
        </div>
      </section>
    </div>
  )
}

function SessionCard({
  session,
  mutation,
  onArchive,
  onRename,
  onReply,
  onRetryMutation,
  onPointerDown,
  onOpen,
  onOpenBoard,
  boardCall,
  isDragging,
  actionsDisabled,
}: {
  readonly session: TendCanvasSession
  readonly mutation: SessionMutation | undefined
  readonly onArchive: () => void
  readonly onRename: (displayName: string | null) => Promise<void>
  readonly onReply: (input: string) => Promise<void>
  readonly onRetryMutation: () => void
  readonly onPointerDown: (event: React.PointerEvent<HTMLElement>) => void
  readonly onOpen: () => void
  // Opens the session's window with the board already showing.
  readonly onOpenBoard: () => void
  // The board keeps an unanswered `ask` and the user is not engaged with this
  // session — the chip pulses in the call state until answered or opened.
  readonly boardCall: boolean
  readonly isDragging: boolean
  // The session's home is unreachable: its rows still list (last known state),
  // but every mutating action is suppressed because the daemon cannot answer.
  readonly actionsDisabled: boolean
}) {
  const [editingName, setEditingName] = useState(false)
  const [nameDraft, setNameDraft] = useState(session.displayName ?? "")
  const [namePending, setNamePending] = useState(false)
  const [nameError, setNameError] = useState<string | undefined>()
  const [replying, setReplying] = useState(false)
  const [replyPending, setReplyPending] = useState(false)
  const [replyError, setReplyError] = useState<string | undefined>()
  const replyInputRef = useRef<HTMLInputElement>(null)
  const state = visibleSessionState(session)
  const title = session.displayName ?? session.id
  const labelledIdentity =
    session.displayName === undefined
      ? session.id
      : `${session.displayName} (${session.id})`
  const agentStatusId = `session-agent-status-${session.attachmentId}`
  const archivePending =
    mutation !== undefined && mutation.phase !== "failed"
  const actionsBlocked = archivePending || actionsDisabled
  const archiveLabel =
    mutation?.kind === "archive" && mutation.phase === "pending"
      ? `Archiving ${session.id}`
      : mutation?.kind === "archive" && mutation.phase === "awaiting-snapshot"
        ? `Waiting to remove ${session.id} from the canvas`
        : mutation?.kind === "transfer" && mutation.phase !== "failed"
          ? `Session move in progress for ${session.id}`
        : `Archive ${session.id}`

  // React's delegated onKeyDown never fires for input targets under
  // happy-dom, so the reply input owns its Escape natively (see PathField).
  useEffect(() => {
    if (!replying) return
    const input = replyInputRef.current
    if (input === null) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || replyPending) return
      event.stopPropagation()
      setReplyError(undefined)
      setReplying(false)
    }
    input.addEventListener("keydown", onKeyDown)
    return () => input.removeEventListener("keydown", onKeyDown)
  }, [replying, replyPending])

  if (replying) {
    return (
      <article
        className="session-card session-card--editing"
        data-session-id={session.id}
      >
        <form
          className="session-card__reply-form"
          onSubmit={(event) => {
            event.preventDefault()
            if (replyPending) return
            // FormData, not controlled state: React's delegated onChange
            // never fires for input targets under happy-dom (see rename).
            const input = String(
              new FormData(event.currentTarget).get("sessionInput") ?? "",
            ).trim()
            if (input.length === 0) return
            setReplyPending(true)
            setReplyError(undefined)
            void onReply(input).then(
              () => {
                setReplyPending(false)
                setReplying(false)
              },
              (error) => {
                setReplyPending(false)
                setReplyError(
                  error instanceof TendMutationError
                    ? error.message
                    : "Tend could not send this message. Retry to try again.",
                )
              },
            )
          }}
          onPointerDown={(event) => event.stopPropagation()}
        >
          <label className="path-field session-card__reply-label">
            <span>Message for {title}</span>
            <input
              ref={replyInputRef}
              aria-label={`Message for ${labelledIdentity}`}
              autoFocus
              maxLength={512}
              name="sessionInput"
              readOnly={replyPending}
            />
          </label>
          <div className="session-card__reply-actions">
            <button
              className="compact-action session-card__reply-send"
              type="submit"
              aria-label={`Send message to ${labelledIdentity}`}
              disabled={replyPending}
            >
              <Send size={15} aria-hidden="true" />
              {replyPending ? "Sending…" : "Send"}
            </button>
            <button
              className="compact-action"
              type="button"
              disabled={replyPending}
              onClick={() => {
                setReplyError(undefined)
                setReplying(false)
              }}
            >
              Cancel
            </button>
          </div>
          {replyError === undefined ? null : (
            <span className="session-card__reply-error" role="alert">
              {replyError}
            </span>
          )}
        </form>
      </article>
    )
  }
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
          onKeyDown={(event) => {
            if (event.key !== "Escape") return
            event.stopPropagation()
            setNameDraft(session.displayName ?? "")
            setNameError(undefined)
            setEditingName(false)
          }}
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
      <span className="session-card__body">
        <span className="session-card__title">{title}</span>
        {session.agentStatus === undefined ? null : (
          <span id={agentStatusId} className="session-card__agent-status">
            {session.agentStatus}
          </span>
        )}
        {session.issue === undefined ? null : (
          <span className="session-card__issue">{session.issue.message}</span>
        )}
      </span>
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
      {activeBoardSummary(session) === undefined ? null : (
        <button
          className={`board-chip${boardCall ? " board-chip--call" : ""}`}
          type="button"
          aria-label={
            boardCall
              ? `Open board for ${labelledIdentity}, needs you`
              : `Open board for ${labelledIdentity}`
          }
          title="Open board"
          onClick={onOpenBoard}
        >
          board
        </button>
      )}
      <IconActionButton
        className="session-card__reply-toggle"
        label={`Message agent in ${labelledIdentity}`}
        title={`Message ${title}`}
        disabled={actionsBlocked || session.lifecycle === "missing"}
        onClick={() => {
          setReplyError(undefined)
          setReplying(true)
        }}
      >
        <Reply size={17} aria-hidden="true" />
      </IconActionButton>
      <IconActionButton
        className="session-card__rename"
        label={`Rename session ${session.id}`}
        title={`Rename ${title}`}
        disabled={actionsBlocked}
        onClick={() => {
          setNameDraft(session.displayName ?? "")
          setNameError(undefined)
          setEditingName(true)
        }}
      >
        <Pencil size={17} aria-hidden="true" />
      </IconActionButton>
      <IconActionButton
        className="session-card__archive"
        label={archiveLabel}
        disabled={actionsBlocked}
        onClick={onArchive}
      >
        <Archive size={18} aria-hidden="true" />
      </IconActionButton>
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
  onRetrySessionMutation,
  onContextAction,
  dragVisual,
  dragTargetId,
  onDragTargetChange,
  onSessionPointerDown,
  onSessionOpen,
  onBoardOpen,
  boardCallSessions,
  onContextBoardOpen,
  contextBoardCall,
  resolveSessionRef,
  onOpenSessionRef,
}: {
  readonly client: TendClientPort
  readonly context: TendCanvasContext
  readonly index: number
  readonly wide: boolean
  readonly mutations: Readonly<Record<string, SessionMutation>>
  readonly contextActionMutations: Readonly<
    Record<string, ContextMutation>
  >
  readonly onArchive: (input: ArchiveSessionMutationInput) => void
  readonly onRetrySessionMutation: (sessionId: string) => void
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
  readonly onBoardOpen: (
    session: TendCanvasSession,
    contextTitle: string,
  ) => void
  readonly boardCallSessions: ReadonlySet<string>
  readonly onContextBoardOpen: (context: TendCanvasContext) => void
  readonly contextBoardCall: boolean
  // A context may pin a live `session-ref` on its own region surface; both are
  // resolved in this context's home, exactly like a board's refs.
  readonly resolveSessionRef: (
    sessionId: string,
    home: string | undefined,
  ) => TendSessionRefView | undefined
  readonly onOpenSessionRef: (
    sessionId: string,
    home: string | undefined,
  ) => void
}) {
  const titleId = `context-title-${index}`
  const sessionCount = context.sessions.length
  const hasProblem =
    context.availability === "unavailable" || context.issue !== undefined
  // A retained snapshot from a home whose stream is down: rows stay, actions
  // go quiet, and a hand-voice stamp says so.
  const isUnreachable = context.unreachable === true
  const attentionWhileAway = context.attentionWhileAway ?? []
  const presentation = hasProblem ? undefined : context.presentation
  // The fallback for a context that never composed a surface: actions Tend
  // labels and places itself. An action without a label is named by a button in
  // the context's own document and has no button of its own here.
  const legacyActions = (presentation?.actions ?? []).filter(
    (action) => action.label !== undefined,
  )
  const isDropEligible =
    dragVisual !== null &&
    context.id !== dragVisual.sourceContextId &&
    context.availability === "active" &&
    context.issue === undefined &&
    !isUnreachable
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
            ) : null}
            {isUnreachable ? (
              <span className="session-card__state session-card__state--unreachable">
                unreachable
              </span>
            ) : null}
            {context.board === undefined ? null : (
              <button
                className={`board-chip${
                  contextBoardCall ? " board-chip--call" : ""
                }`}
                type="button"
                aria-label={
                  contextBoardCall
                    ? `Open board for ${context.title}, needs you`
                    : `Open board for ${context.title}`
                }
                title="Open board"
                onClick={() => onContextBoardOpen(context)}
              >
                board
              </button>
            )}
          </div>
          <span className="context-region__count">
            {sessionCount} {sessionCount === 1 ? "session" : "sessions"}
            {(() => {
              const transportHost = contextTransportHost(context)
              return transportHost === undefined
                ? null
                : ` · ${transportHost} over ssh`
            })()}
          </span>
        </div>
        {presentation?.status === undefined ? null : (
          <span
            className={`context-region__margin-note context-region__margin-note--${presentation.status.tone}`}
          >
            {presentation.status.text}
          </span>
        )}
        {attentionWhileAway.length === 0 ? null : (
          <span className="context-region__margin-note context-region__margin-note--critical">
            while you were away
          </span>
        )}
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
            {/* The author's own sentence, under Tend's. Machine print, small
                and quiet: it is a quotation from the context file, not
                something Tend is saying. */}
            {context.issue?.detail === undefined ? null : (
              <span className="context-load-error__detail">
                {context.issue.detail}
              </span>
            )}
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
          {/* presentation.text is intentionally not rendered on the canvas:
              explanatory copy competes with the sessions for the glance.
              Status stays (margin note) and actions stay (controls). */}
          {presentation.document === undefined ? null : (
            // The context composed its own surface: Tend renders it in Tend's
            // voice and its buttons dispatch on the same action rails, carrying
            // whatever the surface's inputs hold. Pending and error states come
            // from the renderer, so the legacy per-action chrome stays out of
            // the way here.
            <div className="context-presentation__surface">
              <ArtifactRenderer
                document={presentation.document}
                resolveSessionRef={(sessionId) =>
                  resolveSessionRef(sessionId, context.home)
                }
                onOpenSession={(sessionId) =>
                  onOpenSessionRef(sessionId, context.home)
                }
                {...(isUnreachable
                  ? {}
                  : {
                      dispatchAction: (actionId, data) =>
                        client.invokeContextAction(context.id, actionId, data),
                    })}
              />
            </div>
          )}
          {presentation.document !== undefined ||
          legacyActions.length === 0 ? null : (
            <div className="context-presentation__actions">
              {legacyActions.map((action) => {
                const mutation =
                  contextActionMutations[contextActionKey(context.id, action.id)]
                const label =
                  mutation?.phase === "pending"
                    ? `${action.label} in progress`
                    : action.label!
                return (
                  <div className="context-presentation__action" key={action.id}>
                    <button
                      className="compact-action"
                      type="button"
                      disabled={isUnreachable || mutation?.phase === "pending"}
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
          context.sessions.map((session) => (
            <SessionCard
              key={session.id}
              session={session}
              mutation={mutations[session.id]}
              onArchive={() =>
                onArchive({
                  sessionId: session.id,
                })
              }
              onRename={(displayName) =>
                client
                  .setSessionDisplayName(session.id, displayName)
                  .then(() => undefined)
              }
              onReply={(input) => client.sendSessionInput(session.id, input)}
              onRetryMutation={() => onRetrySessionMutation(session.id)}
              onPointerDown={(event) =>
                onSessionPointerDown(event, session, context.id)
              }
              onOpen={() => onSessionOpen(session, context.title)}
              onOpenBoard={() => onBoardOpen(session, context.title)}
              boardCall={boardCallSessions.has(session.id)}
              isDragging={
                dragVisual?.sessionId === session.id &&
                dragVisual.sourceContextId === context.id
              }
              actionsDisabled={isUnreachable}
            />
          ))
        )}
      </div>
    </section>
  )
}

/* The add-a-remote-home field. A native keydown listener (as in PathField)
   adds on Enter, because React's delegated keydown never fires for input
   targets under happy-dom. `type="button"` keeps it from submitting the
   settings form. */
function RemoteHomeAddField({
  disabled,
  onAdd,
}: {
  readonly disabled: boolean
  readonly onAdd: (host: string) => boolean
}) {
  const inputId = useId()
  const inputRef = useRef<HTMLInputElement>(null)
  const [value, setValue] = useState("")

  const submit = () => {
    if (onAdd(value)) setValue("")
  }

  useEffect(() => {
    const input = inputRef.current
    if (input === null) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Enter") {
        event.preventDefault()
        submit()
      }
    }
    input.addEventListener("keydown", onKeyDown)
    return () => input.removeEventListener("keydown", onKeyDown)
  })

  /* No visible label: the "Remote homes" heading above it serves as one,
     which also lets this input line up with the paths column. The input
     carries its own aria-label. */
  return (
    <div className="settings-home-add">
      <div className="settings-home-add__row">
        <input
          ref={inputRef}
          id={inputId}
          aria-label="Add a remote home"
          placeholder="host-alias"
          value={value}
          autoComplete="off"
          spellCheck={false}
          disabled={disabled}
          onInput={(event) => setValue(event.currentTarget.value)}
        />
        <button
          type="button"
          className="compact-action"
          disabled={disabled}
          onClick={submit}
        >
          <Plus size={14} aria-hidden="true" />
          Add
        </button>
      </div>
    </div>
  )
}

export function TendApp({
  client,
  mainWindowVisibility,
  nativeAppearance,
  directorySuggestions,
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
  // The settings as they stood when the dialog opened — what Cancel restores.
  const settingsBaseline = useRef<TendSettings | null>(null)
  // Autosave writes overlap; only the newest one may report its outcome.
  const settingsSaveRevision = useRef(0)
  // Set between Cancel's pointerdown and click so the field blur it causes
  // does not autosave the values Cancel is about to throw away.
  const settingsCancelling = useRef(false)
  const [addHomeError, setAddHomeError] = useState(false)
  const [homeProvisions, setHomeProvisions] = useState<
    Readonly<Record<string, HomeProvisionState>>
  >({})
  const [canvasSearch, setCanvasSearch] = useState("")
  const [contextActionMutations, setContextActionMutations] = useState<
    Readonly<Record<string, ContextMutation>>
  >({})
  const contextActionLocks = useRef(new Set<string>())
  const contextBuilderLock = useRef(false)
  const contextBuilderAttachmentIds = useRef(new Set<string>())
  const attachmentWindowManager =
    useRef<AttachmentWindowManagerHandle>(null)
  const dragCandidate = useRef<DragCandidate | null>(null)
  const suppressedSessionOpen = useRef(new Set<string>())
  const transferAction = useRef<(input: TransferSessionMutationInput) => void>(
    () => undefined,
  )
  const [intakeSurface, setIntakeSurface] = useState<IntakeSurfaceState | null>(
    null,
  )
  // Set every render so the drag effect — which only re-runs on `client` —
  // always opens against the current snapshot's intake.
  const openIntake = useRef<(surface: IntakeSurfaceState) => void>(
    () => undefined,
  )
  const intakeRef = useRef<HTMLElement>(null)
  const [dragVisual, setDragVisual] = useState<DragVisual | null>(null)
  const [dragTargetId, setDragTargetId] = useState<string | null>(null)
  const [contextBuilderMutation, setContextBuilderMutation] =
    useState<ContextMutation | null>(null)
  const [detachedContextBuilder, setDetachedContextBuilder] = useState(false)
  const [archivedSessionsSurface, setArchivedSessionsSurface] =
    useState<ArchivedSessionsSurface | null>(null)
  const archivedSessionsRequest = useRef(0)
  const [appVisible, setAppVisible] = useState(true)
  const [contextBoardSurface, setContextBoardSurface] =
    useState<ContextBoardSurfaceState | null>(null)
  const contextBoardRequest = useRef(0)
  const contextBoardCache = useRef(new Map<string, TendContextBoardView>())
  const searchInputRef = useRef<HTMLInputElement>(null)
  const settingsDialogRef = useRef<HTMLElement>(null)
  const settingsFormRef = useRef<HTMLFormElement>(null)
  const archivedSessionsRef = useRef<HTMLElement>(null)
  const [windowsOpen, setWindowsOpen] = useState(false)
  // Attachment ids with an open terminal window — the per-session half of the
  // board attention model's engagement signal. The updater bails to the same
  // Set when the ids are unchanged so the manager's effect cannot re-render
  // the app in a loop.
  const [openAttachmentIds, setOpenAttachmentIds] = useState<ReadonlySet<string>>(
    new Set(),
  )
  const handleOpenAttachmentsChange = useCallback(
    (attachmentIds: readonly string[]) => {
      setOpenAttachmentIds((current) =>
        current.size === attachmentIds.length &&
        attachmentIds.every((id) => current.has(id))
          ? current
          : new Set(attachmentIds),
      )
    },
    [],
  )

  useRestoreFocus(settingsDraft !== null)
  useRestoreFocus(archivedSessionsSurface !== null)
  useRestoreFocus(contextBoardSurface !== null)
  useRestoreFocus(intakeSurface !== null)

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
  const sessionArtifacts = useSessionArtifacts(client, snapshot)
  const sessionMutationCoordinator = useSessionMutationCoordinator(
    client,
    snapshot,
  )
  const sessionMutations = sessionMutationCoordinator.mutations
  const visibleContexts = useMemo(
    () => filterCanvasContexts(snapshot?.contexts ?? [], canvasSearch),
    [snapshot, canvasSearch],
  )
  const appearance = availableSettings?.appearance ?? "light"
  // A board's chip pulses only when its document holds an unanswered `ask` and
  // the user is not engaged with that session — engaged meaning its terminal
  // window is open, which is where the board itself now lives. The suppression
  // is UI-side per the attention model: the daemon carries nothing about it.
  //
  // Memoized because `artifactFingerprint` sorts, and dragging a card runs this
  // component at pointer rate — none of which touches these three inputs.
  const boardCallSessions = useMemo(() => {
    const calling = new Set<string>()
    for (const context of snapshot?.contexts ?? []) {
      for (const session of context.sessions) {
        const summary = activeBoardSummary(session)
        if (summary === undefined) continue
        const loaded = sessionArtifacts[session.id]
        if (
          loaded?.fingerprint === artifactFingerprint(session) &&
          loaded.hasAsk &&
          !openAttachmentIds.has(session.attachmentId)
        ) {
          calling.add(session.id)
        }
      }
    }
    return calling
  }, [snapshot, sessionArtifacts, openAttachmentIds])

  // What each open session window can slide in, keyed by attachmentId because
  // that is a window's identity. The fingerprint comes from the canvas snapshot
  // — synchronously, so a window knows at open time what it arrived to — while
  // the documents ride the lazy fetch the chip already pays for. Memoized: the
  // manager reveals off this object.
  const sessionWindowArtifacts = useMemo(() => {
    const byAttachment: Record<string, SessionWindowArtifacts> = {}
    for (const context of snapshot?.contexts ?? []) {
      for (const session of context.sessions) {
        if (activeArtifactSummaries(session).length === 0) continue
        const fingerprint = artifactFingerprint(session)
        const loaded = sessionArtifacts[session.id]
        const fresh = loaded?.fingerprint === fingerprint ? loaded : undefined
        byAttachment[session.attachmentId] = {
          sessionId: session.id,
          fingerprint,
          hasAsk: fresh?.hasAsk ?? false,
          views: fresh?.views ?? [],
        }
      }
    }
    return byAttachment
  }, [snapshot, sessionArtifacts])

  // A context board's chip pulses when its summary carries an unanswered `ask`
  // (attention computed daemon-side) and the user is not engaged with it —
  // engaged meaning that context's board surface is open. Suppression is
  // UI-side, exactly like the session board attention model.
  const engagedBoardContextId = contextBoardSurface?.contextId
  const contextBoardCallContexts = useMemo(() => {
    const calling = new Set<string>()
    for (const context of snapshot?.contexts ?? []) {
      if (
        context.board?.attention === true &&
        context.id !== engagedBoardContextId
      ) {
        calling.add(context.id)
      }
    }
    return calling
  }, [snapshot, engagedBoardContextId])

  useEffect(() => {
    document.documentElement.dataset.appearance = appearance
    void nativeAppearance?.apply(appearance)
  }, [appearance, nativeAppearance])

  // One Escape layer for the whole shell, top-most surface first. Escape
  // inside a terminal belongs to the session (e.g. vim), so it is ignored.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented) return
      if (
        event.target instanceof HTMLElement &&
        event.target.closest(".xterm") !== null
      ) {
        return
      }
      if (settingsDraft !== null) {
        // Escape reads as Done: keep the autosaved changes, flush the rest.
        closeSettings()
        return
      }
      // Top-most, because it is the only surface interposed on a live gesture.
      if (intakeSurface !== null) {
        setIntakeSurface(null)
        return
      }
      if (contextBoardSurface !== null) {
        contextBoardRequest.current += 1
        setContextBoardSurface(null)
        return
      }
      if (archivedSessionsSurface !== null) {
        archivedSessionsRequest.current += 1
        setArchivedSessionsSurface(null)
        return
      }
      attachmentWindowManager.current?.minimizeTopmost()
    }
    window.addEventListener("keydown", onKeyDown)
    return () => window.removeEventListener("keydown", onKeyDown)
  }, [
    settingsDraft,
    settingsSaveState.phase,
    intakeSurface,
    contextBoardSurface,
    archivedSessionsSurface,
  ])

  // Cmd/Ctrl+, opens Settings; Cmd/Ctrl+K focuses the canvas search. Both
  // stay out of the terminal, which owns its own key handling.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey) || event.altKey || event.shiftKey) {
        return
      }
      if (
        event.target instanceof HTMLElement &&
        event.target.closest(".xterm") !== null
      ) {
        return
      }
      if (event.key === ",") {
        openSettings()
        event.preventDefault()
        return
      }
      if (event.key.toLowerCase() === "k") {
        searchInputRef.current?.focus()
        searchInputRef.current?.select()
        event.preventDefault()
      }
    }
    window.addEventListener("keydown", onKeyDown)
    return () => window.removeEventListener("keydown", onKeyDown)
  }, [availableSettings, settingsDraft])

  // Keyed on open/closed, not on the draft: autosave replaces the draft on
  // every commit, and refocusing then would yank the caret out of the field
  // the user just left.
  const settingsOpen = settingsDraft !== null
  useEffect(() => {
    if (!settingsOpen) return
    const dialog = settingsDialogRef.current
    if (!dialog) return
    const target =
      dialog.querySelector<HTMLElement>("input:checked") ??
      dialog.querySelector<HTMLElement>("select, input")
    target?.focus()
  }, [settingsOpen])

  const archivedSessionsOpen = archivedSessionsSurface !== null
  useEffect(() => {
    if (archivedSessionsOpen) archivedSessionsRef.current?.focus()
  }, [archivedSessionsOpen])

  // Close the context board surface if its context (or board) disappears.
  useEffect(() => {
    if (snapshot === undefined || contextBoardSurface === null) return
    const present = snapshot.contexts.some(
      (context) =>
        context.id === contextBoardSurface.contextId &&
        context.board !== undefined,
    )
    if (!present) {
      contextBoardRequest.current += 1
      setContextBoardSurface(null)
    }
  }, [snapshot, contextBoardSurface])

  transferAction.current = sessionMutationCoordinator.transfer
  openIntake.current = setIntakeSurface

  // The question belongs to a gesture, not to a state: if the destination or
  // the session it was asked about leaves the canvas, the question goes with
  // them. Nothing was pending, so there is nothing to reconcile.
  //
  // Compared by revision, never by identity. Snapshots republish constantly —
  // one unrelated agent printing a line is enough — and every publish arrives
  // as a fresh object graph, so an identity check would close the panel on a
  // user who is still typing and drop their answers on the floor.
  useEffect(() => {
    if (snapshot === undefined || intakeSurface === null) return
    const standing = snapshot.contexts.some(
      (context) =>
        context.id === intakeSurface.contextId &&
        context.intake?.revision === intakeSurface.revision,
    )
    const sessionPresent = snapshot.contexts.some((context) =>
      context.sessions.some(({ id }) => id === intakeSurface.sessionId),
    )
    if (!standing || !sessionPresent) setIntakeSurface(null)
  }, [snapshot, intakeSurface])

  const intakeOpen = intakeSurface !== null
  useEffect(() => {
    if (!intakeOpen) return
    const panel = intakeRef.current
    // The first input if the context asked for one, else the panel itself.
    const target =
      panel?.querySelector<HTMLElement>(".intake-panel__surface input, .intake-panel__surface select") ??
      panel
    target?.focus()
  }, [intakeOpen])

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
            ) ?? null
          : null
      const destinationRegion =
        destination === null
          ? null
          : releaseElement?.closest<HTMLElement>("[data-context-id]") ?? null
      clearDrag()
      if (candidate.dragging) {
        window.setTimeout(() => {
          suppressedSessionOpen.current.delete(candidate.attachmentId)
        }, 0)
      }
      if (destination === null) return
      const intake = destination.intake
      // A context that asks nothing at its door — or asks it in a document with
      // no components — is moved into exactly the way it always was.
      if (intake === undefined || !intakeAsksSomething(intake.document)) {
        transferAction.current({
          sessionId: candidate.sessionId,
          toContextId: destination.id,
        })
        return
      }
      // It asks: no transfer is issued yet. The card is back where it started
      // and stays there until the user answers and presses Move.
      openIntake.current({
        sessionId: candidate.sessionId,
        sessionTitle: candidate.title,
        contextId: destination.id,
        contextTitle: destination.title,
        document: intake.document,
        revision: intake.revision,
        anchor: intakeAnchorFor(destinationRegion, {
          x: event.clientX,
          y: event.clientY,
        }),
      })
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

  const beginSessionDrag = (
    event: React.PointerEvent<HTMLElement>,
    session: TendCanvasSession,
    contextId: string,
  ) => {
    if (
      event.button !== 0 ||
      dragCandidate.current !== null ||
      sessionMutationCoordinator.isLocked(session.id)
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

  const openSession = (session: TendCanvasSession, contextTitle: string) => {
    if (session.lifecycle === "missing") return
    if (suppressedSessionOpen.current.delete(session.attachmentId)) return
    attachmentWindowManager.current?.open({
      attachmentId: session.attachmentId,
      title: session.displayName ?? session.id,
      contextTitle,
      retention: "canvas",
    })
  }

  // The board chip opens the session's window with the board already showing —
  // the board lives beside its session now, so there is nowhere else to send it.
  const openBoard = (session: TendCanvasSession, contextTitle: string) => {
    if (session.lifecycle === "missing") return
    attachmentWindowManager.current?.open({
      attachmentId: session.attachmentId,
      title: session.displayName ?? session.id,
      contextTitle,
      retention: "canvas",
      revealBoard: true,
    })
  }

  // Resolve a `session-ref` within one home only — session ids are home-scoped
  // in the UI, so an id from another home must not mis-resolve. `home` is the
  // board's own home (undefined = local); contexts filter by exact match.
  const resolveSessionRefInHome = (
    sessionId: string,
    home: string | undefined,
  ) => {
    const found = (snapshot?.contexts ?? [])
      .filter((context) => context.home === home)
      .flatMap((context) => context.sessions)
      .find((session) => session.id === sessionId)
    return found === undefined
      ? undefined
      : {
          id: found.id,
          archived: false,
          ...(found.displayName === undefined
            ? {}
            : { displayName: found.displayName }),
          ...(found.activity === undefined
            ? {}
            : { activity: found.activity }),
          ...(found.lifecycle === undefined
            ? {}
            : { lifecycle: found.lifecycle }),
        }
  }

  // Session artifacts and session boards resolve refs across every home: their
  // own home is not carried on the artifact, and ids are unique enough in
  // practice that a miss is better than a false negative. A miss renders the
  // "gone" ghost.
  const resolveSessionRefAnywhere = (sessionId: string) => {
    const found = snapshot?.contexts
      .flatMap((context) => context.sessions)
      .find((session) => session.id === sessionId)
    return found === undefined
      ? undefined
      : {
          id: found.id,
          archived: false,
          ...(found.displayName === undefined
            ? {}
            : { displayName: found.displayName }),
          ...(found.activity === undefined ? {} : { activity: found.activity }),
          ...(found.lifecycle === undefined
            ? {}
            : { lifecycle: found.lifecycle }),
        }
  }

  const openSessionAnywhere = (sessionId: string) => {
    const match = snapshot?.contexts
      .flatMap((context) =>
        context.sessions.map((session) => ({ context, session })),
      )
      .find((entry) => entry.session.id === sessionId)
    if (match !== undefined) openSession(match.session, match.context.title)
  }

  const openSessionInHome = (sessionId: string, home: string | undefined) => {
    const match = (snapshot?.contexts ?? [])
      .filter((context) => context.home === home)
      .flatMap((context) =>
        context.sessions.map((session) => ({ context, session })),
      )
      .find((entry) => entry.session.id === sessionId)
    if (match !== undefined) openSession(match.session, match.context.title)
  }

  // The context region's board chip opens the board on its own surface, routing
  // the document fetch by the context's home and caching by revision so
  // reopening the same revision never refetches.
  const openContextBoard = (context: TendCanvasContext) => {
    const revision = context.board?.revision
    const requestRevision = ++contextBoardRequest.current
    const cacheKey =
      revision === undefined ? undefined : `${context.id}\0${revision}`
    const base: ContextBoardSurfaceState = {
      contextId: context.id,
      contextTitle: context.title,
      loading: false,
      ...(context.home === undefined ? {} : { contextHome: context.home }),
    }
    const cached =
      cacheKey === undefined
        ? undefined
        : contextBoardCache.current.get(cacheKey)
    if (cached !== undefined) {
      setContextBoardSurface({ ...base, view: cached })
      return
    }
    setContextBoardSurface({ ...base, loading: true })
    void client.inspectContextBoard(context.id).then(
      (view) => {
        if (contextBoardRequest.current !== requestRevision) return
        if (cacheKey !== undefined) {
          contextBoardCache.current.set(cacheKey, view)
        }
        setContextBoardSurface({ ...base, view })
      },
      () => {
        if (contextBoardRequest.current !== requestRevision) return
        setContextBoardSurface({
          ...base,
          error: "Tend could not open this board. Retry to try again.",
        })
      },
    )
  }

  // Re-open the currently-surfaced context board (the chooser's single entry).
  const reopenContextBoard = (contextId: string) => {
    const context = (snapshot?.contexts ?? []).find(
      (candidate) => candidate.id === contextId,
    )
    if (context !== undefined) openContextBoard(context)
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
        attachmentWindowManager.current?.open({
          attachmentId: builder.attachmentId,
          title: builder.name,
          retention: "independent",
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

  const draftRemoteHomes = settingsDraft?.remoteHomes ?? []

  const openSettings = () => {
    if (availableSettings === undefined || settingsDraft !== null) return
    settingsSaveRevision.current += 1
    settingsCancelling.current = false
    settingsBaseline.current = { ...availableSettings }
    setSettingsSaveState({ phase: "idle" })
    setAddHomeError(false)
    setHomeProvisions({})
    setSettingsDraft({ ...availableSettings })
  }

  // Writes one settings value set and reports whether it landed. Every caller
  // is an autosave, so the draft advances even when the write fails: the
  // dialog keeps showing what the user typed, plus the error.
  const persistSettings = (settings: TendSettings) => {
    const revision = ++settingsSaveRevision.current
    setSettingsDraft(settings)
    setSettingsSaveState({ phase: "pending" })
    return client.updateSettings(settings).then(
      () => {
        if (revision === settingsSaveRevision.current) {
          setSettingsSaveState({ phase: "idle" })
        }
        return true
      },
      () => {
        if (revision === settingsSaveRevision.current) {
          setSettingsSaveState({
            phase: "failed",
            message:
              "Tend could not save these settings. Check the paths and retry.",
          })
        }
        return false
      },
    )
  }

  // The live form fields plus the given remote homes, which live in draft
  // state rather than in the form.
  const readSettingsForm = (
    remoteHomes: readonly string[],
  ): TendSettings | null => {
    const form = settingsFormRef.current
    if (form === null) return null
    const fields = new FormData(form)
    return {
      appearance: String(fields.get("appearance") ?? "light") as
        | "light"
        | "dark",
      contextsDirectory: String(fields.get("contextsDirectory") ?? ""),
      repositoryPath: String(fields.get("repositoryPath") ?? ""),
      ...(remoteHomes.length === 0 ? {} : { remoteHomes: [...remoteHomes] }),
    }
  }

  // Autosave entry point: persists only when something actually changed, so a
  // stray blur or an unchanged Done costs no daemon round trip.
  const commitSettings = (remoteHomes: readonly string[] = draftRemoteHomes) => {
    const next = readSettingsForm(remoteHomes)
    if (next === null || settingsDraft === null) return Promise.resolve(true)
    if (sameSettings(next, settingsDraft)) return Promise.resolve(true)
    return persistSettings(next)
  }

  // Done, X and Escape all land here: flush anything still uncommitted (and
  // retry a failed autosave) before the dialog may close.
  const closeSettings = () => {
    if (settingsDraft === null || settingsSaveState.phase === "pending") return
    const flushed =
      settingsSaveState.phase === "failed"
        ? persistSettings(settingsDraft)
        : commitSettings()
    void flushed.then((saved) => {
      if (!saved) return
      settingsBaseline.current = null
      setSettingsSaveState({ phase: "idle" })
      setSettingsDraft(null)
    })
  }

  // Cancel restores the values the dialog opened with and closes. A failed
  // restore keeps the dialog open rather than claiming it reverted.
  const cancelSettings = () => {
    const baseline = settingsBaseline.current
    if (settingsDraft === null || baseline === null) return
    const restored = sameSettings(baseline, settingsDraft)
      ? Promise.resolve(true)
      : persistSettings(baseline)
    void restored.then((saved) => {
      if (!saved) {
        setSettingsSaveState({
          phase: "failed",
          message:
            "Tend could not restore your previous settings. Retry to try again.",
        })
        return
      }
      settingsBaseline.current = null
      setSettingsSaveState({ phase: "idle" })
      setSettingsDraft(null)
    })
  }

  const addRemoteHome = (host: string) => {
    const trimmed = host.trim()
    if (
      !isValidRemoteHost(trimmed) ||
      draftRemoteHomes.includes(trimmed) ||
      draftRemoteHomes.length >= 8
    ) {
      setAddHomeError(true)
      return false
    }
    setAddHomeError(false)
    void commitSettings([...draftRemoteHomes, trimmed])
    return true
  }

  const removeRemoteHome = (host: string) => {
    // Local removal only — this never touches the remote host.
    void commitSettings(draftRemoteHomes.filter((entry) => entry !== host))
    setHomeProvisions((current) => {
      const { [host]: _removed, ...rest } = current
      return rest
    })
  }

  const setUpRemoteHome = (host: string) => {
    setHomeProvisions((current) => ({ ...current, [host]: { phase: "pending" } }))
    void client.provisionHome(host).then(
      (result) =>
        setHomeProvisions((current) => ({
          ...current,
          [host]: { phase: "done", result },
        })),
      () =>
        setHomeProvisions((current) => ({
          ...current,
          [host]: { phase: "failed" },
        })),
    )
  }

  return (
    <div className={`tend-app${windowsOpen ? " tend-app--windows-open" : ""}`}>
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
                deliberately stops retrying a skewed home. Offering it beside a
                sentence that says to quit and reopen points at the one action
                that will not work. */}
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
            <Plus size={16} strokeWidth={1.8} aria-hidden="true" />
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
            <Archive size={15} strokeWidth={1.8} aria-hidden="true" />
          </button>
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
          <div className="canvas-empty">
            <h2 className="canvas-empty__title">No contexts yet.</h2>
            <p className="canvas-empty__hint">
              A context gathers the sessions for one area of work. The Context
              Builder asks a few questions and sets the first one up.
            </p>
            <button
              className="paper-button paper-button--accent"
              type="button"
              disabled={
                state.status !== "ready" ||
                contextBuilderMutation?.phase === "pending"
              }
              onClick={startContextBuilder}
            >
              {contextBuilderMutation?.phase === "pending"
                ? "Starting Context Builder"
                : "Create your first context"}
            </button>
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
                client={client}
                context={context}
                index={index}
                wide={
                  visibleContexts.length % 2 === 1 &&
                  index === visibleContexts.length - 1
                }
                mutations={sessionMutations}
                contextActionMutations={contextActionMutations}
                onArchive={sessionMutationCoordinator.archive}
                onRetrySessionMutation={sessionMutationCoordinator.retry}
                onContextAction={invokeContextAction}
                dragVisual={dragVisual}
                dragTargetId={dragTargetId}
                onDragTargetChange={changeDragTarget}
                onSessionPointerDown={beginSessionDrag}
                onSessionOpen={openSession}
                onBoardOpen={openBoard}
                boardCallSessions={boardCallSessions}
                onContextBoardOpen={openContextBoard}
                contextBoardCall={contextBoardCallContexts.has(context.id)}
                resolveSessionRef={resolveSessionRefInHome}
                onOpenSessionRef={openSessionInHome}
              />
            ))}
          </div>
        )}
      </main>
      {archivedSessionsSurface === null ? null : (
        <section
          ref={archivedSessionsRef}
          tabIndex={-1}
          className="archived-sessions"
          role="dialog"
          aria-modal="false"
          aria-label="Archived sessions"
        >
          <header className="archived-sessions__header">
            <div>
              <span>Session history</span>
              <h2>Archived sessions</h2>
            </div>
            <button
              className="quiet-icon-button"
              type="button"
              aria-label="Close archived sessions"
              title="Close archived sessions"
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
      {intakeSurface === null ? null : (
        <IntakePanel
          surface={intakeSurface}
          panelRef={intakeRef}
          onMove={(data) => {
            setIntakeSurface(null)
            transferAction.current({
              sessionId: intakeSurface.sessionId,
              toContextId: intakeSurface.contextId,
              ...(Object.keys(data).length === 0 ? {} : { data }),
            })
          }}
          onCancel={() => setIntakeSurface(null)}
        />
      )}
      {contextBoardSurface === null ? null : (
        <ArtifactPanel
          sessionId={contextBoardSurface.contextId}
          sessionTitle={contextBoardSurface.contextTitle}
          eyebrow="Context board"
          heading={`Board · ${contextBoardSurface.contextTitle}`}
          summaries={
            contextBoardSurface.view === undefined
              ? []
              : [
                  {
                    artifactId: reservedBoardArtifactId,
                    title: "Board",
                    lifecycle: "active",
                    revision: contextBoardSurface.view.revision,
                    updatedAt: CONTEXT_BOARD_PLACEHOLDER_UPDATED_AT,
                  },
                ]
          }
          selectedArtifactId={reservedBoardArtifactId}
          artifact={contextBoardArtifactView(contextBoardSurface)}
          loading={contextBoardSurface.loading}
          error={contextBoardSurface.error}
          // A context board is not a session artifact; every action rides the
          // context action rails via dispatchAction, so onInteract never fires.
          onInteract={async () => {
            throw new TendMutationError(
              "context-action-failed",
              "Context boards dispatch through the context action rails.",
            )
          }}
          dispatchAction={(actionId, data) =>
            client.invokeContextAction(
              contextBoardSurface.contextId,
              actionId,
              data,
            )
          }
          onSelect={() => reopenContextBoard(contextBoardSurface.contextId)}
          resolveSessionRef={(sessionId) =>
            resolveSessionRefInHome(sessionId, contextBoardSurface.contextHome)
          }
          onOpenSession={(sessionId) =>
            openSessionInHome(sessionId, contextBoardSurface.contextHome)
          }
          onClose={() => {
            contextBoardRequest.current += 1
            setContextBoardSurface(null)
          }}
        />
      )}
      <AttachmentWindowManager
        ref={attachmentWindowManager}
        client={client}
        appearance={appearance}
        appVisible={appVisible}
        snapshot={snapshot}
        sessionArtifacts={sessionWindowArtifacts}
        onBoardInteract={(sessionId, interaction) =>
          client.dispatchArtifactInteraction(sessionId, interaction)
        }
        onBoardMarks={(sessionId, marks) =>
          client.applyArtifactCanvasMarks(sessionId, marks)
        }
        onOpenSession={openSessionAnywhere}
        resolveSessionRef={resolveSessionRefAnywhere}
        onWindowCountChange={(count) => setWindowsOpen(count > 0)}
        onOpenAttachmentsChange={handleOpenAttachmentsChange}
        onClosed={({ attachmentId, retention }) => {
          if (
            retention === "independent" &&
            contextBuilderAttachmentIds.current.delete(attachmentId)
          ) {
            setDetachedContextBuilder(true)
          }
        }}
      />
      {settingsDraft === null ? null : (
        <div
          className="dialog-layer dialog-layer--settings"
          onKeyDown={(event) => {
            if (settingsDialogRef.current !== null) {
              trapTabKey(event, settingsDialogRef.current)
            }
          }}
        >
          <section
            ref={settingsDialogRef}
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
              className="path-field settings-appearance"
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
            <div
              className="settings-homes"
              role="group"
              aria-label="Remote homes"
            >
              <span>Remote homes</span>
              {/* The add field leads the column so it lands on the same row as
                  the contexts-directory input beside it, whatever the list
                  below is doing. */}
              <RemoteHomeAddField disabled={false} onAdd={addRemoteHome} />
              {addHomeError ? (
                <p className="settings-form__error" role="alert">
                  Enter a valid host alias (letters, numbers, dot, dash,
                  underscore).
                </p>
              ) : null}
              {draftRemoteHomes.length === 0 ? (
                <p className="settings-homes__empty">No remote homes.</p>
              ) : (
                <ul className="settings-homes__list">
                  {draftRemoteHomes.map((host) => {
                    const view = (state.homes ?? []).find(
                      (home) => home.host === host,
                    )
                    const provision = homeProvisions[host]
                    return (
                      <li key={host} className="settings-home">
                        <div className="settings-home__row">
                          <span className="settings-home__identity">
                            <span
                              className={`status-dot status-dot--${homeStatusTone(
                                view?.status,
                              )}`}
                              aria-hidden="true"
                            />
                            <span className="settings-home__host">{host}</span>
                          </span>
                          <span
                            className={`settings-home__status settings-home__status--${homeStatusTone(
                              view?.status,
                            )}`}
                          >
                            {view?.status ?? "connecting"}
                          </span>
                          <button
                            type="button"
                            className="compact-action settings-home__action"
                            disabled={provision?.phase === "pending"}
                            onClick={() => setUpRemoteHome(host)}
                          >
                            {provision?.phase === "pending"
                              ? "Setting up…"
                              : "Set up"}
                          </button>
                          <button
                            type="button"
                            className="quiet-icon-button settings-home__remove"
                            aria-label={`Remove ${host}`}
                            title={`Remove ${host}`}
                            onClick={() => removeRemoteHome(host)}
                          >
                            <X size={16} aria-hidden="true" />
                          </button>
                        </div>
                        {/* Why this home is not reachable, in its own words.
                            The status word says only *that* it is unreachable,
                            so without this every reason looked identical — a
                            home on a foreign Tend build and a home that is
                            simply down were the same row, which is the exact
                            confusion the build fingerprint exists to end.
                            Rendered for any issue rather than for skew alone:
                            the codes differ, having nowhere to say them does
                            not. */}
                        {view?.issue === undefined ? null : (
                          <p className="settings-home__issue">
                            {view.issue.message}
                          </p>
                        )}
                        {/* Only rendered once a run has something to report,
                            so a pending or stage-less run leaves no empty
                            hairline block under the row. */}
                        {provision === undefined ||
                        provision.phase === "pending" ||
                        (provision.phase === "done" &&
                          provision.result.stages.length === 0) ? null : (
                          <div className="settings-home__provision">
                            {provision.phase === "failed" ? (
                              <p className="settings-home__stage settings-home__stage--failed">
                                could not reach this home
                              </p>
                            ) : provision.phase === "done" ? (
                              provision.result.stages.map((stage) => (
                                <p
                                  key={stage.id}
                                  className={`settings-home__stage${
                                    stage.ok
                                      ? ""
                                      : " settings-home__stage--failed"
                                  }`}
                                >
                                  {`${stage.id} ${stage.ok ? "ok" : "failed"}${
                                    stage.detail === undefined
                                      ? ""
                                      : ` ${stage.detail}`
                                  }`}
                                </p>
                              ))
                            ) : null}
                          </div>
                        )}
                      </li>
                    )
                  })}
                </ul>
              )}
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
