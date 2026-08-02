/**
 * `tend/ui` — the region's furniture, exported.
 *
 * A context may ship a `tend.view.tsx` that owns its region's interior. This is
 * what it composes with: the pieces the region was already built from, handed
 * over as components rather than described in a schema. Nothing here is named
 * for a workflow, and nothing here decides what a region *means* — an author
 * writes that, in their own JSX, beside these.
 *
 * The default view at the bottom of this file is built from these same exports.
 * That is the parity rule: today's rendering is not reimplemented next to the
 * library, it *is* the library, so a component cannot drift from the thing it
 * was extracted out of.
 *
 * **There is no `Handwritten`.** The hand voice is the agent's alone (ticket
 * 15): an agent's own status line sketches, and everything a context configures
 * prints. Authors get print, the tone palette, and every CSS variable the app
 * already defines.
 */

import {
  createContext,
  useContext,
  useState,
  useEffect,
  useRef,
  type ReactNode,
} from "react"
import {
  Archive,
  Check,
  FolderCode,
  Pencil,
  Play,
  Reply,
  RotateCcw,
  Send,
} from "lucide-react"

import {
  reservedBoardArtifactId,
  TendMutationError,
  type TendArtifactJsonValue,
  type TendArtifactSummary,
  type TendArtifactView,
  type TendCanvasIssue,
  type TendCanvasPresentation,
  type TendCanvasSession,
} from "./client"
import { IconActionButton } from "./controls"
import { ArtifactRenderer } from "./ArtifactPanel"
import type { SessionMutation } from "./session-mutation-coordinator"

/** The four tones every configured surface in Tend already speaks. */
export type TendTone = "neutral" | "positive" | "warning" | "critical"

/**
 * What a context's own data channel can carry: plain JSON, whatever the author
 * published. Tend never reads inside it.
 */
export type TendViewData =
  | null
  | boolean
  | number
  | string
  | readonly TendViewData[]
  | { readonly [key: string]: TendViewData }

/** What `useContextView()` answers with — live, re-rendered on every snapshot. */
export interface TendContextView {
  /** The region's name, as the canvas prints it. */
  readonly name: string
  readonly sessions: readonly TendCanvasSession[]
  readonly presentation?: TendCanvasPresentation
  /** Whatever this context last published through `setPresentation({ data })`. */
  readonly data?: TendViewData
  readonly issue?: TendCanvasIssue
  readonly boardEnabled: boolean
}

/** What `useActions()` answers with. */
export interface TendActions {
  readonly dispatch: (
    actionId: string,
    data?: Readonly<Record<string, TendArtifactJsonValue>>,
  ) => Promise<void>
}

/**
 * Everything the shell has to lend the region's interior so that a component
 * placed anywhere still does the real thing — a card the author moved keeps its
 * drag, its open, its archive. Provided by the app; never authored.
 */
export interface TendViewRuntime {
  readonly view: TendContextView
  readonly titleId: string
  readonly availability: "active" | "unavailable"
  readonly unreachable: boolean
  readonly attentionWhileAway: readonly string[]
  /** The host a remote region runs on, already stripped of its `ssh:` prefix. */
  readonly transportHost?: string
  readonly dispatch: TendActions["dispatch"]
  /** The context's board summary, when it has one. */
  readonly hasBoard: boolean
  readonly boardCall: boolean
  readonly openBoard: () => void
  readonly retry: () => void
  readonly openSource: () => void
  /** The legacy auto-rendered action buttons — label, pending, failure. */
  readonly legacyActionMutation: (
    actionId: string,
  ) => { readonly phase: "pending" | "failed"; readonly message?: string } | undefined
  readonly invokeLegacyAction: (actionId: string) => void
  readonly session: TendSessionRuntime
  readonly artifact: (
    sessionId: string,
    artifactId: string,
  ) => TendArtifactView | undefined
  readonly interactWithArtifact: (
    sessionId: string,
    interaction: {
      readonly artifactId: string
      readonly artifactRevision: number
      readonly componentId: string
      readonly actionId: string
      readonly data: Readonly<Record<string, TendArtifactJsonValue>>
    },
  ) => Promise<void>
}

export interface TendSessionRuntime {
  readonly mutation: (sessionId: string) => SessionMutation | undefined
  readonly isDragging: (sessionId: string) => boolean
  /** The region's home is unreachable: rows list, writes are suppressed. */
  readonly actionsDisabled: boolean
  readonly onPointerDown: (
    event: React.PointerEvent<HTMLElement>,
    session: TendCanvasSession,
  ) => void
  readonly open: (session: TendCanvasSession) => void
  readonly openBoard: (session: TendCanvasSession) => void
  readonly archive: (session: TendCanvasSession) => void
  readonly retryMutation: (session: TendCanvasSession) => void
  readonly rename: (
    session: TendCanvasSession,
    displayName: string | null,
  ) => Promise<void>
  readonly reply: (session: TendCanvasSession, input: string) => Promise<void>
  readonly revive: (session: TendCanvasSession) => Promise<void>
}

const RuntimeContext = createContext<TendViewRuntime | undefined>(undefined)

const useRuntime = (): TendViewRuntime => {
  const runtime = useContext(RuntimeContext)
  if (runtime === undefined) {
    throw new Error("Tend view components must be rendered inside a region.")
  }
  return runtime
}

/** Provided by the app around a region's interior. Authors never render it. */
export function TendViewProvider({
  runtime,
  children,
}: {
  readonly runtime: TendViewRuntime
  readonly children: ReactNode
}) {
  return (
    <RuntimeContext.Provider value={runtime}>
      <FormValuesProvider>{children}</FormValuesProvider>
    </RuntimeContext.Provider>
  )
}

export const useContextView = (): TendContextView => useRuntime().view

export const useActions = (): TendActions => {
  const runtime = useRuntime()
  return { dispatch: runtime.dispatch }
}

/* ————— bound form values —————
   The strip's form family, as direct JSX. Every `TextInput`/`Select`/
   `Checkbox` in a region writes into one bag, and every `ActionButton` sends
   that bag — the same contract a composed presentation document already has,
   with the components placed by hand instead of by the compiler. */

type FormValues = Readonly<Record<string, TendArtifactJsonValue>>

const FormValuesContext = createContext<
  | {
      readonly values: FormValues
      readonly setValue: (binding: string, value: TendArtifactJsonValue) => void
    }
  | undefined
>(undefined)

function FormValuesProvider({ children }: { readonly children: ReactNode }) {
  const [values, setValues] = useState<FormValues>({})
  const setValue = (binding: string, value: TendArtifactJsonValue) =>
    setValues((current) => ({ ...current, [binding]: value }))
  return (
    <FormValuesContext.Provider value={{ values, setValue }}>
      {children}
    </FormValuesContext.Provider>
  )
}

const useFormValues = () => {
  const bag = useContext(FormValuesContext)
  if (bag === undefined) {
    throw new Error("Tend view components must be rendered inside a region.")
  }
  return bag
}

/* ————— the session a component is speaking about —————
   A part placed inside a `SessionCard` takes that card's session; a part the
   author placed in their own row is told which session it is for. */

interface SessionScope {
  readonly session: TendCanvasSession
  readonly mode: "row" | "reply" | "rename"
  readonly setMode: (mode: "row" | "reply" | "rename") => void
}

const SessionScopeContext = createContext<SessionScope | undefined>(undefined)

const useSession = (session?: TendCanvasSession): TendCanvasSession => {
  const scope = useContext(SessionScopeContext)
  const resolved = session ?? scope?.session
  if (resolved === undefined) {
    throw new Error(
      "This Tend component needs a session — pass one, or place it inside a SessionCard.",
    )
  }
  return resolved
}

/** The state stamp Tend derives, in Tend's words. Never authored. */
export const sessionStateOf = (
  session: TendCanvasSession,
): string | undefined => {
  if (session.issue !== undefined) return "needs you"
  if (session.lifecycle === "starting") return "starting"
  if (session.lifecycle === "missing") return "not running"
  if (session.activity === "requires-attention") return "needs you"
  if (session.activity === "running") return "running"
  if (session.activity === "idle") return "idle"
  return undefined
}

const activeBoardSummary = (
  session: TendCanvasSession,
  boardEnabled: boolean,
): TendArtifactSummary | undefined =>
  !boardEnabled
    ? undefined
    : session.artifacts?.find(
        (artifact) =>
          artifact.artifactId === reservedBoardArtifactId &&
          artifact.lifecycle === "active",
      )

const identityOf = (session: TendCanvasSession) =>
  session.displayName === undefined
    ? session.id
    : `${session.displayName} (${session.id})`

const titleOf = (session: TendCanvasSession) =>
  session.displayName ?? session.id

/* ————— atoms ————— */

/**
 * A firm chip in one of the four tones. The stamp's geometry with the tone
 * palette's colour — a glance token, not a sentence.
 */
export function Chip({
  tone = "neutral",
  children,
}: {
  readonly tone?: TendTone
  readonly children: ReactNode
}) {
  return <span className={`tend-chip tend-chip--${tone}`}>{children}</span>
}

/**
 * The living-state stamp recipe. `SessionState` renders one for what Tend
 * knows; an author who wants the same shape for something they know can use
 * this directly.
 */
export function Stamp({
  tone = "neutral",
  children,
}: {
  /** `neutral` is the quiet print a passive state gets; the others stamp. */
  readonly tone?: "neutral" | "positive" | "critical"
  readonly children: ReactNode
}) {
  return (
    <span
      className={`session-card__state${
        tone === "positive"
          ? " session-card__state--running"
          : tone === "critical"
            ? " session-card__state--error"
            : ""
      }`}
    >
      {children}
    </span>
  )
}

/* ————— region furniture ————— */

/**
 * The region's name and its session count, exactly as the canvas prints them,
 * plus whatever Tend has to say about the region itself. `children` land on the
 * title line — the default view puts `Board` there.
 */
export function RegionTitle({ children }: { readonly children?: ReactNode }) {
  const runtime = useRuntime()
  const count = runtime.view.sessions.length
  return (
    <div className="context-region__title">
      <div className="context-region__title-line">
        <h2 id={runtime.titleId}>{runtime.view.name}</h2>
        {runtime.availability === "unavailable" ? (
          <span className="context-status context-status--critical">
            <span className="status-dot status-dot--danger" aria-hidden="true" />
            source needs attention
          </span>
        ) : null}
        {runtime.unreachable ? (
          <span className="session-card__state session-card__state--unreachable">
            unreachable
          </span>
        ) : null}
        {children}
      </div>
      <span className="context-region__count">
        {count} {count === 1 ? "session" : "sessions"}
        {runtime.transportHost === undefined
          ? null
          : ` · ${runtime.transportHost} over ssh`}
      </span>
    </div>
  )
}

/**
 * The region's margin note. With no props it prints what the context last said
 * through `setPresentation({ status })`, and nothing when it said nothing.
 */
export function StatusNote({
  text,
  tone,
}: {
  readonly text?: string
  readonly tone?: TendTone
}) {
  const runtime = useRuntime()
  const status = runtime.view.presentation?.status
  const shownText = text ?? status?.text
  const shownTone = tone ?? status?.tone ?? "neutral"
  if (shownText === undefined) return null
  return (
    <span
      className={`context-region__margin-note context-region__margin-note--${shownTone}`}
    >
      {shownText}
    </span>
  )
}

/** What a region with nothing in it says. */
export function EmptyState({ children }: { readonly children?: ReactNode }) {
  return <p className="empty-context">{children ?? "No active sessions."}</p>
}

/**
 * The reconnect note: printed while sessions flipped to needing you during a
 * remote home's outage, and nothing the rest of the time. The default view
 * places it in its header; a custom view that writes its own header keeps
 * the affordance by placing this one — without it, a region that came back
 * from an outage would have nowhere to say so.
 */
export function AwayNote() {
  const runtime = useRuntime()
  if (runtime.attentionWhileAway.length === 0) return null
  return (
    <span className="context-region__margin-note context-region__margin-note--critical">
      while you were away
    </span>
  )
}

/* ————— authored content ————— */

/**
 * The context's own composed surface — the strip it authored through
 * `setPresentation({ components })`, plus the fallback buttons for a context
 * that named its actions but composed nothing. Renders nothing when the context
 * has published no presentation.
 */
export function PresentationStrip() {
  const runtime = useRuntime()
  const presentation = runtime.view.presentation
  if (presentation === undefined) return null
  // An action without a label is named by a button in the context's own
  // document and has no button of its own here.
  const legacyActions = (presentation.actions ?? []).filter(
    (action) => action.label !== undefined,
  )
  return (
    <div className="context-presentation">
      {presentation.document === undefined ? null : (
        <div className="context-presentation__surface">
          <ArtifactRenderer
            document={presentation.document}
            {...(runtime.unreachable
              ? {}
              : { dispatchAction: runtime.dispatch })}
          />
        </div>
      )}
      {presentation.document !== undefined || legacyActions.length === 0 ? null : (
        <div className="context-presentation__actions">
          {legacyActions.map((action) => {
            const mutation = runtime.legacyActionMutation(action.id)
            const label =
              mutation?.phase === "pending"
                ? `${action.label} in progress`
                : action.label!
            return (
              <div className="context-presentation__action" key={action.id}>
                <button
                  className="compact-action"
                  type="button"
                  disabled={runtime.unreachable || mutation?.phase === "pending"}
                  aria-label={label}
                  onClick={() => runtime.invokeLegacyAction(action.id)}
                >
                  {action.label}
                </button>
                {mutation?.phase === "failed" ? (
                  <span
                    className="context-presentation__action-error"
                    role="alert"
                  >
                    {mutation.message}
                  </span>
                ) : null}
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}

/**
 * One artifact a session has written, rendered where the author put it. The id
 * is the artifact's; the session is the enclosing card's unless named. Renders
 * nothing until the document has arrived — the canvas fetches lazily.
 */
export function Artifact({
  artifactId,
  session,
}: {
  readonly artifactId: string
  readonly session?: TendCanvasSession
}) {
  const runtime = useRuntime()
  const owner = useSession(session)
  const view = runtime.artifact(owner.id, artifactId)
  if (view === undefined) return null
  return (
    <ArtifactRenderer
      artifactId={view.artifactId}
      artifactRevision={view.revision}
      document={view.document}
      onInteract={(interaction) =>
        runtime.interactWithArtifact(owner.id, interaction)
      }
    />
  )
}

/**
 * The region's board affordance. Renders nothing when the board is off — it is
 * experimental and opt-in — and nothing when this context has never drawn one.
 */
export function Board() {
  const runtime = useRuntime()
  if (!runtime.view.boardEnabled || !runtime.hasBoard) return null
  return (
    <button
      className={`board-chip${runtime.boardCall ? " board-chip--call" : ""}`}
      type="button"
      aria-label={
        runtime.boardCall
          ? `Open board for ${runtime.view.name}, needs you`
          : `Open board for ${runtime.view.name}`
      }
      title="Open board"
      onClick={runtime.openBoard}
    >
      board
    </button>
  )
}

/** A button that runs one of this context's actions, carrying the bound inputs. */
export function ActionButton({
  actionId,
  data,
  children,
}: {
  readonly actionId: string
  /** Sent alongside (and over) whatever the region's inputs hold. */
  readonly data?: Readonly<Record<string, TendArtifactJsonValue>>
  readonly children: ReactNode
}) {
  const runtime = useRuntime()
  const { values } = useFormValues()
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | undefined>()
  return (
    <span className="context-presentation__action">
      <button
        className="artifact-action"
        type="button"
        disabled={runtime.unreachable || pending}
        onClick={() => {
          setPending(true)
          setError(undefined)
          void runtime.dispatch(actionId, { ...values, ...data }).then(
            () => setPending(false),
            (failure) => {
              setPending(false)
              setError(
                failure instanceof TendMutationError
                  ? failure.message
                  : "Tend could not run this context action. Retry to try again.",
              )
            },
          )
        }}
      >
        {pending ? "Sending…" : children}
      </button>
      {error === undefined ? null : (
        <span className="context-presentation__action-error" role="alert">
          {error}
        </span>
      )}
    </span>
  )
}

export function TextInput({
  label,
  binding,
}: {
  readonly label: string
  readonly binding: string
}) {
  const { values, setValue } = useFormValues()
  const current = values[binding]
  return (
    <label className="artifact-field">
      <span>{label}</span>
      <input
        type="text"
        maxLength={512}
        value={typeof current === "string" ? current : ""}
        onInput={(event) => setValue(binding, event.currentTarget.value)}
      />
    </label>
  )
}

export function Select({
  label,
  binding,
  options,
}: {
  readonly label: string
  readonly binding: string
  readonly options: readonly string[]
}) {
  const { values, setValue } = useFormValues()
  const current = values[binding]
  return (
    <label className="artifact-field">
      <span>{label}</span>
      <select
        value={
          typeof current === "string" && options.includes(current) ? current : ""
        }
        onChange={(event) => setValue(binding, event.currentTarget.value)}
      >
        <option value="">Choose…</option>
        {options.map((option) => (
          <option key={option} value={option}>
            {option}
          </option>
        ))}
      </select>
    </label>
  )
}

export function Checkbox({
  label,
  binding,
}: {
  readonly label: string
  readonly binding: string
}) {
  const { values, setValue } = useFormValues()
  const checked = values[binding] === true
  return (
    <label className="artifact-checkbox">
      <input
        className="artifact-checkbox__input"
        type="checkbox"
        checked={checked}
        onChange={(event) => setValue(binding, event.currentTarget.checked)}
      />
      <svg className="artifact-checkbox__box" viewBox="0 0 22 22" aria-hidden="true">
        <rect x="4" y="4" width="14.5" height="14.5" rx="3.5" />
        {checked ? (
          <path
            className="artifact-checkbox__tick"
            d="M7.5 11.6 L10.4 14.4 L15.4 8.4"
          />
        ) : null}
      </svg>
      <span className="artifact-checkbox__label">{label}</span>
    </label>
  )
}

/* ————— session anatomy ————— */

/** The session's name, as the card prints it. */
export function SessionTitle({
  session,
}: {
  readonly session?: TendCanvasSession
}) {
  const resolved = useSession(session)
  return <span className="session-card__title">{titleOf(resolved)}</span>
}

/**
 * The agent's own line, in the agent's own hand. Read-only by construction:
 * only the agent inside a session may write it (`set-status`), and no context
 * can put words in its mouth.
 */
export function AgentLine({
  session,
}: {
  readonly session?: TendCanvasSession
}) {
  const resolved = useSession(session)
  if (resolved.agentStatus === undefined) return null
  return (
    <span
      id={`session-agent-status-${resolved.attachmentId}`}
      className="session-card__agent-status"
    >
      {resolved.agentStatus}
    </span>
  )
}

/** What Tend knows about the session: quiet print, or a living stamp. */
export function SessionState({
  session,
}: {
  readonly session?: TendCanvasSession
}) {
  const resolved = useSession(session)
  const state = sessionStateOf(resolved)
  if (state === undefined) return null
  return (
    <span
      className={`session-card__state${
        resolved.issue !== undefined || resolved.lifecycle === "missing"
          ? " session-card__state--error"
          : resolved.lifecycle === "starting" || resolved.activity === undefined
            ? ""
            : ` session-card__state--${resolved.activity}`
      }`}
    >
      {state}
    </span>
  )
}

function ReplyForm({
  session,
  onDone,
}: {
  readonly session: TendCanvasSession
  readonly onDone: () => void
}) {
  const runtime = useRuntime()
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | undefined>()
  const inputRef = useRef<HTMLInputElement>(null)
  const title = titleOf(session)
  const identity = identityOf(session)

  // React's delegated onKeyDown never fires for input targets under
  // happy-dom, so the reply input owns its Escape natively (see PathField).
  useEffect(() => {
    const input = inputRef.current
    if (input === null) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || pending) return
      event.stopPropagation()
      setError(undefined)
      onDone()
    }
    input.addEventListener("keydown", onKeyDown)
    return () => input.removeEventListener("keydown", onKeyDown)
  })

  return (
    <form
      className="session-card__reply-form"
      onSubmit={(event) => {
        event.preventDefault()
        if (pending) return
        // FormData, not controlled state: React's delegated onChange
        // never fires for input targets under happy-dom (see rename).
        const input = String(
          new FormData(event.currentTarget).get("sessionInput") ?? "",
        ).trim()
        if (input.length === 0) return
        setPending(true)
        setError(undefined)
        void runtime.session.reply(session, input).then(
          () => {
            setPending(false)
            onDone()
          },
          (failure) => {
            setPending(false)
            setError(
              failure instanceof TendMutationError
                ? failure.message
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
          ref={inputRef}
          aria-label={`Message for ${identity}`}
          autoFocus
          maxLength={512}
          name="sessionInput"
          readOnly={pending}
        />
      </label>
      <div className="session-card__reply-actions">
        <button
          className="compact-action session-card__reply-send"
          type="submit"
          aria-label={`Send message to ${identity}`}
          disabled={pending}
        >
          <Send size={15} aria-hidden="true" />
          {pending ? "Sending…" : "Send"}
        </button>
        <button
          className="compact-action"
          type="button"
          disabled={pending}
          onClick={() => {
            setError(undefined)
            onDone()
          }}
        >
          Cancel
        </button>
      </div>
      {error === undefined ? null : (
        <span className="session-card__reply-error" role="alert">
          {error}
        </span>
      )}
    </form>
  )
}

function RenameForm({
  session,
  onDone,
}: {
  readonly session: TendCanvasSession
  readonly onDone: () => void
}) {
  const runtime = useRuntime()
  const [draft, setDraft] = useState(session.displayName ?? "")
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | undefined>()

  return (
    <form
      className="session-card__rename-form"
      onSubmit={(event) => {
        event.preventDefault()
        if (pending) return
        const displayName = String(
          new FormData(event.currentTarget).get("displayName") ?? "",
        ).trim()
        setPending(true)
        setError(undefined)
        const requestedName = displayName.length === 0 ? null : displayName
        void runtime.session.rename(session, requestedName).then(
          () => {
            setPending(false)
            onDone()
          },
          (failure) => {
            setPending(false)
            setError(
              failure instanceof TendMutationError
                ? failure.message
                : "Tend could not rename this session. Retry to try again.",
            )
          },
        )
      }}
      onPointerDown={(event) => event.stopPropagation()}
      onKeyDown={(event) => {
        if (event.key !== "Escape") return
        event.stopPropagation()
        setDraft(session.displayName ?? "")
        setError(undefined)
        onDone()
      }}
    >
      <label className="path-field session-card__rename-label">
        <span>Session display name</span>
        <input
          aria-label="Session display name"
          autoFocus
          maxLength={80}
          name="displayName"
          value={draft}
          onChange={(event) => setDraft(event.currentTarget.value)}
        />
      </label>
      <div className="session-card__rename-actions">
        <button
          className="compact-action session-card__rename-save"
          type="submit"
          aria-label="Save session display name"
          disabled={pending}
        >
          <Check size={15} aria-hidden="true" />
          {pending ? "Saving…" : "Save"}
        </button>
        <button
          className="compact-action session-card__rename-cancel"
          type="button"
          disabled={pending}
          onClick={() => {
            setDraft(session.displayName ?? "")
            setError(undefined)
            onDone()
          }}
        >
          Cancel
        </button>
      </div>
      {error === undefined ? null : (
        <span className="session-card__rename-error" role="alert">
          {error}
        </span>
      )}
    </form>
  )
}

/**
 * Reply, rename, archive and revive — the writes a row can make, wired to the
 * daemon wherever the author puts them. Inside a `SessionCard` the reply and
 * rename forms take over the card, as they always have; standing on their own
 * they open beside the buttons.
 */
export function SessionActions({
  session,
}: {
  readonly session?: TendCanvasSession
}) {
  const runtime = useRuntime()
  const scope = useContext(SessionScopeContext)
  const resolved = useSession(session)
  const [ownMode, setOwnMode] = useState<"row" | "reply" | "rename">("row")
  /* Card-local, like the rename beside it, and deliberately not the session
     mutation coordinator: that queue exists to hold a card still while archive
     or a move removes it from the canvas. A revive removes nothing — the card
     stays exactly where it is and the snapshot reports it alive — so borrowing
     the coordinator would lock a card for a write that never moves it. */
  const [revivePending, setRevivePending] = useState(false)
  const [reviveError, setReviveError] = useState<string | undefined>()

  const insideCard = scope !== undefined && scope.session.id === resolved.id
  const setMode = insideCard ? scope.setMode : setOwnMode
  const mode = insideCard ? scope.mode : ownMode

  const mutation = runtime.session.mutation(resolved.id)
  const title = titleOf(resolved)
  const identity = identityOf(resolved)
  const archivePending = mutation !== undefined && mutation.phase !== "failed"
  const actionsBlocked = archivePending || runtime.session.actionsDisabled
  const archiveLabel =
    mutation?.kind === "archive" && mutation.phase === "pending"
      ? `Archiving ${resolved.id}`
      : mutation?.kind === "archive" && mutation.phase === "awaiting-snapshot"
        ? `Waiting to remove ${resolved.id} from the canvas`
        : mutation?.kind === "transfer" && mutation.phase !== "failed"
          ? `Session move in progress for ${resolved.id}`
          : `Archive ${resolved.id}`

  if (!insideCard && mode === "reply") {
    return <ReplyForm session={resolved} onDone={() => setMode("row")} />
  }
  if (!insideCard && mode === "rename") {
    return <RenameForm session={resolved} onDone={() => setMode("row")} />
  }

  return (
    <>
      {resolved.lifecycle === "missing" && resolved.revivable === true ? (
        <IconActionButton
          className="session-card__revive"
          label={
            revivePending
              ? `Reviving ${resolved.id}`
              : `Revive session ${resolved.id}`
          }
          title={`Revive ${title}`}
          disabled={actionsBlocked || revivePending}
          onClick={() => {
            setRevivePending(true)
            setReviveError(undefined)
            void runtime.session.revive(resolved).then(
              () => setRevivePending(false),
              (error) => {
                setRevivePending(false)
                setReviveError(
                  error instanceof TendMutationError
                    ? error.message
                    : "Tend could not revive this session. Retry to try again.",
                )
              },
            )
          }}
        >
          <Play size={17} aria-hidden="true" />
        </IconActionButton>
      ) : null}
      <IconActionButton
        className="session-card__reply-toggle"
        label={`Message agent in ${identity}`}
        title={`Message ${title}`}
        disabled={actionsBlocked || resolved.lifecycle === "missing"}
        onClick={() => setMode("reply")}
      >
        <Reply size={17} aria-hidden="true" />
      </IconActionButton>
      <IconActionButton
        className="session-card__rename"
        label={`Rename session ${resolved.id}`}
        title={`Rename ${title}`}
        disabled={actionsBlocked}
        onClick={() => setMode("rename")}
      >
        <Pencil size={17} aria-hidden="true" />
      </IconActionButton>
      <IconActionButton
        className="session-card__archive"
        label={archiveLabel}
        disabled={actionsBlocked}
        onClick={() => runtime.session.archive(resolved)}
      >
        <Archive size={18} aria-hidden="true" />
      </IconActionButton>
      {reviveError === undefined ? null : (
        <span className="session-card__revive-error" role="alert">
          {reviveError}
        </span>
      )}
      {mutation?.phase === "failed" ? (
        <div className="session-card__mutation-error" role="alert">
          <span>{mutation.message}</span>
          <button
            className="session-card__retry"
            type="button"
            aria-label={`Retry ${
              mutation.kind === "archive" ? "archive" : "move"
            } ${resolved.id}`}
            onClick={() => runtime.session.retryMutation(resolved)}
            onPointerDown={(event) => event.stopPropagation()}
          >
            <RotateCcw size={14} aria-hidden="true" />
            Retry
          </button>
        </div>
      ) : null}
    </>
  )
}

/**
 * The batteries-included row: click to open, drag to move, and everything a
 * session says about itself. `trailing` is the author's slot, between what Tend
 * says and what Tend offers. `children` replace the row's body if the author
 * would rather write their own — the parts are exported for exactly that.
 */
export function SessionCard({
  session,
  trailing,
  children,
}: {
  readonly session: TendCanvasSession
  readonly trailing?: ReactNode
  readonly children?: ReactNode
}) {
  const runtime = useRuntime()
  const [mode, setMode] = useState<"row" | "reply" | "rename">("row")
  const scope: SessionScope = { session, mode, setMode }

  if (mode === "reply" || mode === "rename") {
    return (
      <SessionScopeContext.Provider value={scope}>
        <article
          className="session-card session-card--editing"
          data-session-id={session.id}
        >
          {mode === "reply" ? (
            <ReplyForm session={session} onDone={() => setMode("row")} />
          ) : (
            <RenameForm session={session} onDone={() => setMode("row")} />
          )}
        </article>
      </SessionScopeContext.Provider>
    )
  }

  const identity = identityOf(session)
  const board = activeBoardSummary(session, runtime.view.boardEnabled)
  return (
    <SessionScopeContext.Provider value={scope}>
      <article
        className={`session-card${
          runtime.session.isDragging(session.id) ? " session-card--dragging" : ""
        }`}
        data-session-id={session.id}
        onPointerDown={(event) => runtime.session.onPointerDown(event, session)}
      >
        <button
          className="session-card__open"
          type="button"
          aria-label={`Open session ${identity}`}
          aria-describedby={
            session.agentStatus === undefined
              ? undefined
              : `session-agent-status-${session.attachmentId}`
          }
          disabled={session.lifecycle === "missing"}
          onClick={() => runtime.session.open(session)}
        >
          <span className="session-card__body">
            {children ?? (
              <>
                <SessionTitle />
                <AgentLine />
                {session.issue === undefined ? null : (
                  <span className="session-card__issue">
                    {session.issue.message}
                  </span>
                )}
              </>
            )}
          </span>
          <SessionState />
        </button>
        {trailing}
        {board === undefined ? null : (
          <button
            className="board-chip"
            type="button"
            aria-label={`Open board for ${identity}`}
            title="Open board"
            onClick={() => runtime.session.openBoard(session)}
          >
            board
          </button>
        )}
        <SessionActions />
      </article>
    </SessionScopeContext.Provider>
  )
}

/**
 * The region's list of session rows. With no children it is every session in
 * the region, in the order the canvas already keeps — which is what the default
 * view renders. With children it is whatever the author put there: a view that
 * renders no card for a session simply does not show it here, and windows,
 * search and the canvas still know it.
 */
export function SessionList({ children }: { readonly children?: ReactNode }) {
  const runtime = useRuntime()
  const sessions = runtime.view.sessions
  return (
    <div className="session-grid">
      {children ??
        (sessions.length === 0 ? (
          <EmptyState />
        ) : (
          sessions.map((session) => (
            <SessionCard key={session.id} session={session} />
          ))
        ))}
    </div>
  )
}

/* ————— the default view ————— */

/**
 * What a context that ships no `tend.view.tsx` gets, and what a view that
 * throws falls back to: today's region, composed out of the exports above.
 *
 * Tend's own two pieces of chrome stay here rather than in the library — the
 * `header` wrapper, and the load-error block with its Retry and Open source.
 * A custom view is handed the same failure through `useContextView().issue`.
 */
export function DefaultContextView() {
  const runtime = useRuntime()
  const issue = runtime.view.issue
  const hasProblem = runtime.availability === "unavailable" || issue !== undefined
  return (
    <>
      <header className="context-region__header">
        <RegionTitle>
          <Board />
        </RegionTitle>
        {hasProblem ? null : <StatusNote />}
        <AwayNote />
      </header>
      {hasProblem ? (
        <div className="context-load-error" role="alert">
          <div className="context-load-error__copy">
            <strong>
              {issue === undefined
                ? "Context source could not be loaded"
                : "Context update needs attention"}
            </strong>
            <span>
              {issue?.message ??
                "Tend could not load this context’s source. Its known sessions remain visible."}
            </span>
            {/* The author's own sentence, under Tend's. Machine print, small
                and quiet: it is a quotation from the context file, not
                something Tend is saying. */}
            {issue?.detail === undefined ? null : (
              <span className="context-load-error__detail">{issue.detail}</span>
            )}
          </div>
          <div className="context-load-error__actions">
            <button
              className="compact-action"
              type="button"
              aria-label={`Retry ${runtime.view.name}`}
              onClick={runtime.retry}
            >
              <RotateCcw size={16} aria-hidden="true" />
              Retry
            </button>
            <button
              className="compact-action"
              type="button"
              aria-label={`Open source for ${runtime.view.name}`}
              onClick={runtime.openSource}
            >
              <FolderCode size={16} aria-hidden="true" />
              Open source
            </button>
          </div>
        </div>
      ) : null}
      {hasProblem ? null : <PresentationStrip />}
      <SessionList />
    </>
  )
}
