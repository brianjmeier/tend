/**
 * `tend/ui` — Tend's own design system: the components the default view is
 * made of, and the base library a context's own view may import (§8–§9).
 *
 * Everything here renders the new canvas exactly as the wire speaks it:
 * Tend-owned facts (titles, alive, the frame) and nothing interpreted. The
 * two-voices convention lives in these files — machine facts print; the
 * agent's card slot will wear the hand when cards land — and it travels
 * with the source, because whoever copies a component owns its voice too.
 *
 * The runtime context is the app lending a region's interior what it needs
 * (which context this is); it is provided by the shell and never authored.
 * The dispatch surface (§8's `RegionProps.dispatch`) arrives with views.
 */

import { RotateCcw, X } from "lucide-react"
import { createContext, useContext, type ReactNode } from "react"

import { IconActionButton } from "./controls"

import type { TendCanvasContext, TendCanvasSession } from "./client"
import type { FrameKind } from "../../src/wire-vocabulary"

export type TendTone = "neutral" | "positive" | "warning" | "critical"

/**
 * The user's hand on a session (§5): the shipped affordances, wired to the
 * verbs by the shell. Optional on the runtime so a harness can render a
 * region with no daemon behind it.
 */
export interface SessionAffordances {
  readonly takeOver: (session: TendCanvasSession) => void
  readonly kill: (session: TendCanvasSession) => void
  readonly revive: (session: TendCanvasSession) => void
  /** Rides the wire today; its gesture (drag between regions) returns with
   *  the card work — the 0.1.7 canvas moved sessions by drag, never a menu. */
  readonly move: (session: TendCanvasSession, contextId: string) => void
  /** The last refusal this session's affordances met, to print on the card. */
  readonly failureFor: (session: TendCanvasSession) => string | undefined
}

/** Everything the shell lends a region's interior. Provided, never authored. */
export interface TendViewRuntime {
  readonly context: TendCanvasContext
  readonly titleId: string
  readonly affordances?: SessionAffordances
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
    <RuntimeContext.Provider value={runtime}>{children}</RuntimeContext.Provider>
  )
}

/** The region's context, live — re-rendered on every snapshot. */
export const useContextView = (): TendCanvasContext => useRuntime().context

const titleOf = (session: TendCanvasSession) =>
  session.displayName.length > 0 ? session.displayName : session.id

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
}: {  /** `neutral` is the quiet print a passive state gets; the others stamp. */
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
 * The region's name and its session count, exactly as the canvas prints
 * them. `children` land on the title line.
 */
export function RegionTitle({ children }: { readonly children?: ReactNode }) {
  const runtime = useRuntime()
  const count = runtime.context.sessions.length
  return (
    <div className="context-region__title">
      <div className="context-region__title-line">
        <h2 id={runtime.titleId}>{runtime.context.title}</h2>
        {children}
      </div>
      <span className="context-region__count">
        {count} {count === 1 ? "session" : "sessions"}
      </span>
    </div>
  )
}

/** The region's margin note — one line, the author's words, a tone. */
export function StatusNote({
  text,
  tone = "neutral",
}: {
  readonly text: string
  readonly tone?: TendTone
}) {
  return (
    <span
      className={`context-region__margin-note context-region__margin-note--${tone}`}
    >
      {text}
    </span>
  )
}

/**
 * Tend's one line about a region's machinery (§7): the frame, in Tend's own
 * voice. The detail is already a whole sentence — the kind only sets the
 * temperature.
 */
const frameTone: Record<FrameKind, TendTone> = {
  "context-unavailable": "critical",
  "duplicate-id": "critical",
  provisioning: "neutral",
  reconnecting: "warning",
  "reload-failing": "critical",
  "adapter-failing": "critical",
  "arrival-failing": "critical",
  "loop-failing": "critical",
}

/**
 * Whether a kind is one the chrome treats as broken. Read off `frameTone` so
 * the region's error border and the frame's own colour cannot disagree.
 */
export const isCriticalFrameKind = (kind: FrameKind): boolean =>
  frameTone[kind] === "critical"

export function RegionFrame() {
  const { context } = useRuntime()
  if (context.frame === null) return null
  return (
    <p
      className={`context-region__frame context-region__frame--${frameTone[context.frame.kind]}`}
      data-frame-kind={context.frame.kind}
    >
      {context.frame.detail}
    </p>
  )
}

/** What a region with nothing in it says. */
export function EmptyState({ children }: { readonly children?: ReactNode }) {
  return <p className="empty-context">{children ?? "No active sessions."}</p>
}

/* ————— sessions ————— */

export function SessionTitle({
  session,
}: {
  readonly session: TendCanvasSession
}) {
  return <span className="session-card__title">{titleOf(session)}</span>
}

/** What Tend knows about the session: alive is quiet print, dead stamps. */
export function SessionState({
  session,
}: {
  readonly session: TendCanvasSession
}) {
  return session.alive ? (
    <Stamp tone="positive">running</Stamp>
  ) : (
    <Stamp tone="critical">not running</Stamp>
  )
}

/**
 * The affordance icons, exactly where 0.1.7 kept them: revive stands in
 * for the remove affordance when the session is dead, and the remove icon
 * is the kill verb. (Amendment 01 gave the archive box and the rename
 * pencil their meanings back; their affordances land with the
 * Session-history drawer and the card work.)
 */
export function SessionActions({
  session,
}: {
  readonly session: TendCanvasSession
}) {
  const { affordances } = useRuntime()
  if (affordances === undefined) return null
  const title = session.displayName.length > 0 ? session.displayName : session.id
  return (
    <div className="session-card__actions">
      {session.alive ? null : (
        <IconActionButton
          className="session-card__revive"
          label={`Revive ${title}`}
          title={`Revive ${title}`}
          onClick={() => affordances.revive(session)}
        >
          <RotateCcw size={17} aria-hidden="true" />
        </IconActionButton>
      )}
      <IconActionButton
        className="session-card__kill"
        label={`Kill ${title}`}
        title={`Kill ${title}`}
        onClick={() => affordances.kill(session)}
      >
        <X size={17} aria-hidden="true" />
      </IconActionButton>
    </div>
  )
}

/**
 * A session's tile in 0.1.7's shape: the body is the take-over button —
 * clicking the title attaches — with the icon affordances beside it and
 * the last refusal printed under. The two card slots render here when
 * cards land.
 */
export function SessionCard({
  session,
}: {
  readonly session: TendCanvasSession
}) {
  const { affordances } = useRuntime()
  const failure = affordances?.failureFor(session)
  const title = session.displayName.length > 0 ? session.displayName : session.id
  return (
    <article className="session-card" data-session-id={session.id}>
      <div className="session-card__row">
        <button
          className="session-card__open"
          type="button"
          aria-label={`Open ${title}`}
          title={`Open ${title}`}
          disabled={affordances === undefined}
          onClick={() => affordances?.takeOver(session)}
        >
          <span className="session-card__body">
            <SessionTitle session={session} />
            <SessionState session={session} />
          </span>
        </button>
        <SessionActions session={session} />
      </div>
      {failure === undefined ? null : (
        <div className="session-card__mutation-error" role="alert">
          <span>{failure}</span>
        </div>
      )}
    </article>
  )
}

export function SessionList({ children }: { readonly children?: ReactNode }) {
  const { context } = useRuntime()
  if (context.sessions.length === 0 && children === undefined) {
    return <EmptyState />
  }
  return (
    <div className="session-list">
      {children ??
        context.sessions.map((session) => (
          <SessionCard key={session.id} session={session} />
        ))}
    </div>
  )
}

/* ————— the default view ————— */

/**
 * The region interior a context gets when it ships no view of its own —
 * and exactly what a custom view replaces (§8). The sessions as cards; the
 * region draw is not rendered here, because its shape belongs to the
 * context's own view and Tend does not guess. The chrome around this — the
 * title, the frame — is the shell's, which is what lets a failing loop
 * gray the interior from outside it.
 */
export function DefaultContextView() {
  return <SessionList />
}
