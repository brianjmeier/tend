/**
 * `tend/ui` — Tend's own design system: the components the default view is
 * made of, and the base library a context's own view may import (§8–§9).
 *
 * Everything here renders the new canvas exactly as the wire speaks it:
 * Tend-owned facts (titles, alive, the frame) and nothing interpreted — with
 * one deliberate exception. The default card reads the two card slots against
 * its own pinned shape (`DefaultCardDraw`) and renders whatever matches;
 * anything else in a slot is a shape some other card owns, and this card
 * ignores it rather than guessing. The two-voices convention lives here — the
 * context's slot prints, the agent's slot wears the hand — and it travels
 * with the source, because whoever copies a component owns its voice too.
 *
 * The runtime context is the app lending a region's interior what it needs
 * (which context this is); it is provided by the shell and never authored.
 * The dispatch surface (§8's `RegionProps.dispatch`) arrives with views.
 */

import { Archive, Check, Mail, Pencil, Play, Send, X } from "lucide-react"
import {
  createContext,
  useContext,
  useState,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from "react"

import { IconActionButton } from "./controls"

import type {
  TendCanvasContext,
  TendCanvasSession,
  TendMailboxPage,
  TendMessageAuthor,
  TendSessionMessage,
} from "./client"
import type { FrameKind } from "../../src/wire-vocabulary"

/* The atoms and facts this library leans on are part of its surface: a copy
   of this file (§9) imports them back from "tend/ui" instead of reaching
   into the app's private layout. */
export { IconActionButton } from "./controls"
export type {
  TendCanvasContext,
  TendCanvasSession,
  TendMailboxPage,
  TendMessageAuthor,
  TendSessionMessage,
} from "./client"
export type { FrameKind } from "../../src/wire-vocabulary"

export type TendTone = "neutral" | "positive" | "warning" | "critical"

/**
 * §8, pinned: a custom view receives the whole region as props — the
 * context's draw, the sessions with their facts and both card slots, the
 * frame — plus a dispatcher for its own context's actions, which rejects
 * with the daemon's speakable sentence. Generic over the same draw types
 * the context declared, imported type-only, so the compiler checks both
 * halves of the contract.
 */
export type RegionProps<Region = unknown, Card = unknown> = {
  draw: Region | null
  sessions: Array<{
    id: string
    displayName: string
    alive: boolean
    machine: string
    terminal: string
    /** The snapshot's mail summary — the same fact the default card reads;
     *  bodies are fetched, never carried (§5). */
    mail: { revision: number; count: number }
    /** The agent's shape is its own. */
    card: { context: Card | null; agent: unknown }
  }>
  frame: { kind: string; detail: string } | null
  dispatch: (action: string, input: object) => Promise<object>
}

/**
 * The user's hand on a session (§5): the shipped affordances, wired to the
 * verbs by the shell. Optional on the runtime so a harness can render a
 * region with no daemon behind it.
 */
export interface SessionAffordances {
  readonly takeOver: (session: TendCanvasSession) => void
  readonly kill: (session: TendCanvasSession) => void
  readonly revive: (session: TendCanvasSession) => void
  /** Rides the wire on drop; the gesture is the drag the shell runs through
   *  `onPointerDown` — the 0.1.7 canvas moved sessions by drag, never a menu. */
  readonly move: (session: TendCanvasSession, contextId: string) => void
  readonly archive: (session: TendCanvasSession) => void
  /** Resolves or rejects with the daemon's sentence — the rename form shows
   *  the refusal inline, where the person is typing. */
  readonly rename: (
    session: TendCanvasSession,
    displayName: string,
  ) => Promise<void>
  /** The mail read (§5), reached only when a drawer opens — bodies are
   *  fetched on demand precisely so they never ride the snapshot. */
  readonly messages: (
    session: TendCanvasSession,
    afterRevision: number,
  ) => Promise<TendMailboxPage>
  /** The user speaking into a session's mailbox. The author is stamped by
   *  the daemon from the call's credential, so this card offers no choice of
   *  who is talking. Rejects with the daemon's sentence, which the drawer
   *  prints where the person is typing. */
  readonly send: (
    session: TendCanvasSession,
    body: string,
  ) => Promise<void>
  /** The card hands the shell its pointer so the shell can run the drag. */
  readonly onPointerDown: (
    event: ReactPointerEvent<HTMLElement>,
    session: TendCanvasSession,
  ) => void
  readonly isDragging: (session: TendCanvasSession) => boolean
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

/* A refusal is printed in the daemon's own words wherever there are any;
   the fallback exists only for a failure that said nothing. */
const speakableRefusal = (failure: unknown, fallback: string): string =>
  failure instanceof Error && failure.message.length > 0
    ? failure.message
    : fallback

/* ————— the default card's pinned shape (§9) ————— */

/** tend/ui's default card — either slot draws any subset of this. */
export type DefaultCardDraw = {
  /** one line */
  title?: string
  /** quiet facts */
  chips?: string[]
  tone?: "neutral" | "active" | "warning" | "critical"
}

type CardTone = NonNullable<DefaultCardDraw["tone"]>

const CARD_TONES: readonly CardTone[] = [
  "neutral",
  "active",
  "warning",
  "critical",
]

/* What a slot actually said in the pinned vocabulary. A draw is whatever the
   author published — the default card takes the fields that match its shape
   and ignores the rest, so a foreign draw renders as nothing, never as a
   crash. */
type CardSlotReading = {
  readonly title?: string
  readonly chips: readonly string[]
  readonly tone?: CardTone
}

const readCardSlot = (draw: unknown): CardSlotReading => {
  if (typeof draw !== "object" || draw === null || Array.isArray(draw)) {
    return { chips: [] }
  }
  const slot = draw as Record<string, unknown>
  const title = typeof slot.title === "string" ? slot.title : undefined
  const chips = Array.isArray(slot.chips)
    ? slot.chips.filter((chip): chip is string => typeof chip === "string")
    : []
  const tone = CARD_TONES.find((candidate) => candidate === slot.tone)
  return {
    ...(title === undefined ? {} : { title }),
    chips,
    ...(tone === undefined ? {} : { tone }),
  }
}

/* The chip palette speaks `positive`; the card vocabulary says `active` for
   the same temperature — the running green. */
const chipToneOf = (tone: CardTone | undefined): TendTone =>
  tone === undefined ? "neutral" : tone === "active" ? "positive" : tone

/* The card wears the strongest tone either slot drew; neutral is the card as
   it stands. */
const strongestCardTone = (
  ...readings: readonly CardSlotReading[]
): CardTone | undefined => {
  let strongest: CardTone | undefined
  for (const reading of readings) {
    if (reading.tone === undefined || reading.tone === "neutral") continue
    if (
      strongest === undefined ||
      CARD_TONES.indexOf(reading.tone) > CARD_TONES.indexOf(strongest)
    ) {
      strongest = reading.tone
    }
  }
  return strongest
}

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

/** What Tend knows about the session. A stopped process is an ordinary resting
 * state: the authored card may already say the work is done, so Tend must not
 * dress that lifecycle fact as an error. */
export function SessionState({
  session,
}: {
  readonly session: TendCanvasSession
}) {
  return (
    <span
      className={`session-card__liveness${
        session.alive ? " session-card__liveness--running" : ""
      }`}
    >
      {session.alive ? "running" : "resting"}
    </span>
  )
}

/* One slot's matched reading, in its voice: the context slot prints and the
   whole agent slot wears the hand, chips included (§2, §9). */
function CardSlot({
  reading,
  voice,
}: {
  readonly reading: CardSlotReading
  readonly voice: "print" | "hand"
}) {
  if (reading.title === undefined && reading.chips.length === 0) return null
  return (
    <span
      className={`session-card__slot session-card__slot--${voice}`}
    >
      {reading.title === undefined ? null : (
        <span
          className={
            voice === "hand"
              ? "session-card__agent-status"
              : "session-card__context-status"
          }
        >
          {reading.title}
        </span>
      )}
      {reading.chips.length === 0 ? null : (
        <span className="session-card__chips">
          {reading.chips.map((chip, index) => (
            <Chip key={`${index}-${chip}`} tone={chipToneOf(reading.tone)}>
              {chip}
            </Chip>
          ))}
        </span>
      )}
    </span>
  )
}

/* The card the pencil takes over (0.1.7's inline pattern): FormData at
   submit rather than controlled state — React's delegated onChange never
   fires for input targets under happy-dom — Escape cancels, and a refusal
   prints inside the form, where the person is typing. */
function RenameForm({
  session,
  onDone,
}: {
  readonly session: TendCanvasSession
  readonly onDone: () => void
}) {
  const { affordances } = useRuntime()
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | undefined>()

  return (
    <form
      className="session-card__rename-form"
      onSubmit={(event) => {
        event.preventDefault()
        if (pending || affordances === undefined) return
        const displayName = String(
          new FormData(event.currentTarget).get("displayName") ?? "",
        ).trim()
        setPending(true)
        setError(undefined)
        void affordances.rename(session, displayName).then(
          () => {
            setPending(false)
            onDone()
          },
          (failure) => {
            setPending(false)
            setError(
              speakableRefusal(
                failure,
                "Tend could not rename this session. Retry to try again.",
              ),
            )
          },
        )
      }}
      onPointerDown={(event) => event.stopPropagation()}
      onKeyDown={(event) => {
        if (event.key !== "Escape") return
        event.stopPropagation()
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
          defaultValue={session.displayName}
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
          onClick={onDone}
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

/* The card's editing mode, shared between the card and its actions: the
   pencil inside a card takes the whole card over with the rename form, the
   way 0.1.7 did. */
interface SessionEditScope {
  readonly session: TendCanvasSession
  readonly setRenaming: (renaming: boolean) => void
}

const SessionEditContext = createContext<SessionEditScope | undefined>(
  undefined,
)

/**
 * The affordance icons, exactly where 0.1.7 kept them: revive stands in
 * ahead of the row when the session is dead, the pencil opens the inline
 * rename, the box archives (amendment 01 gave it its meaning back), and the
 * kill X removes. Reply stays retired. Inside a `SessionCard` the rename
 * form takes over the card; standing on its own it opens in place.
 * Tooltips speak the bare verb — hovering, the session is under the
 * pointer; aria-labels keep the session's name, because a screen reader
 * announces the button out of visual context.
 */
export function SessionActions({
  session,
}: {
  readonly session: TendCanvasSession
}) {
  const { affordances } = useRuntime()
  const scope = useContext(SessionEditContext)
  const [ownRenaming, setOwnRenaming] = useState(false)
  if (affordances === undefined) return null
  const insideCard = scope !== undefined && scope.session.id === session.id
  const setRenaming = insideCard ? scope.setRenaming : setOwnRenaming
  if (!insideCard && ownRenaming) {
    return <RenameForm session={session} onDone={() => setOwnRenaming(false)} />
  }
  const title = titleOf(session)
  return (
    <>
      {session.alive ? null : (
        <IconActionButton
          className="session-card__revive"
          label={`Revive ${title}`}
          title="Revive"
          onClick={() => affordances.revive(session)}
        >
          <Play size={17} aria-hidden="true" />
        </IconActionButton>
      )}
      <IconActionButton
        className="session-card__rename"
        label={`Rename ${title}`}
        title="Rename"
        onClick={() => setRenaming(true)}
      >
        <Pencil size={17} aria-hidden="true" />
      </IconActionButton>
      <IconActionButton
        className="session-card__archive"
        label={`Archive ${title}`}
        title="Archive"
        onClick={() => affordances.archive(session)}
      >
        <Archive size={18} aria-hidden="true" />
      </IconActionButton>
      <IconActionButton
        className="session-card__kill"
        label={`Kill ${title}`}
        title="Kill"
        onClick={() => affordances.kill(session)}
      >
        <X size={17} aria-hidden="true" />
      </IconActionButton>
    </>
  )
}

/* ————— the card's mail (§9, amendment 2026-08-12) ————— */

/* A mailbox retains at most 1,000 messages (§5), so reading it forward can
   never run further than that however small the daemon's pages are. The
   drawer pages ascending because that is the only direction the read
   speaks; it stops at the first empty page. */
const MAILBOX_MESSAGE_LIMIT = 1_000

type MailDrawerState =
  | { readonly status: "loading" }
  | {
      readonly status: "ready"
      readonly messages: readonly TendSessionMessage[]
    }
  | { readonly status: "failed"; readonly message: string }

/* Authorship is wire truth, and the voice follows it: the agent's speech
   wears the same hand its card slot does, everyone else prints (§2, §9). */
const authorOf = (
  from: TendMessageAuthor,
): { readonly voice: "print" | "hand"; readonly name: string } =>
  from.kind === "agent"
    ? { voice: "hand", name: from.sessionId }
    : from.kind === "context"
      ? { voice: "print", name: from.contextId }
      : { voice: "print", name: "you" }

/**
 * The default card's mail affordances (§9): the snapshot's summary as an
 * unread count, a drawer that fetches bodies only once it is opened, and the
 * user's own line into the mailbox.
 *
 * The read cursor is this renderer's presentation and nothing else (§11,
 * decision 6): unread is whatever the mailbox's revision has run past what
 * this card has actually put on screen. It lives in component state — no
 * write leaves the app, and nobody else's idea of "read" is touched.
 */
export function SessionMail({
  session,
}: {
  readonly session: TendCanvasSession
}) {
  const { affordances } = useRuntime()
  const [open, setOpen] = useState(false)
  const [seenRevision, setSeenRevision] = useState(0)
  const [drawer, setDrawer] = useState<MailDrawerState | null>(null)
  const [sending, setSending] = useState(false)
  const [sendFailure, setSendFailure] = useState<string | undefined>()
  if (affordances === undefined) return null

  const title = titleOf(session)
  const unread = Math.max(
    0,
    Math.min(session.mail.count, session.mail.revision - seenRevision),
  )

  const read = () => {
    setDrawer({ status: "loading" })
    void (async () => {
      try {
        const collected: TendSessionMessage[] = []
        let cursor = 0
        while (collected.length < MAILBOX_MESSAGE_LIMIT) {
          const page = await affordances.messages(session, cursor)
          if (page.messages.length === 0) break
          collected.push(...page.messages)
          if (page.nextRevision <= cursor) break
          cursor = page.nextRevision
        }
        setDrawer({ status: "ready", messages: collected })
        /* The cursor advances over what was shown, never over what was
           merely announced — a read that failed leaves the summary unread. */
        setSeenRevision((standing) => Math.max(standing, cursor))
      } catch (failure) {
        setDrawer({
          status: "failed",
          message: speakableRefusal(
            failure,
            "Tend could not read this mailbox. Open it again to retry.",
          ),
        })
      }
    })()
  }

  return (
    <div
      className="session-card__mail"
      onPointerDown={(event) => event.stopPropagation()}
      onKeyDown={(event) => {
        if (event.key !== "Escape" || !open) return
        event.stopPropagation()
        setOpen(false)
      }}
    >
      <button
        className={`session-card__mail-toggle${
          unread === 0 ? "" : " session-card__mail-toggle--unread"
        }`}
        type="button"
        title="Mail"
        aria-expanded={open}
        aria-label={`Mail for ${title} — ${unread} unread of ${session.mail.count}`}
        onClick={() => {
          const opening = !open
          setOpen(opening)
          if (opening) read()
        }}
      >
        <Mail size={14} aria-hidden="true" />
        <span className="session-card__mail-count">{session.mail.count}</span>
        {unread === 0 ? null : (
          <span className="session-card__mail-unread">{unread} unread</span>
        )}
      </button>
      {!open ? null : (
        <div className="session-card__mail-drawer">
          {drawer === null ? null : drawer.status === "loading" ? (
            <p className="session-card__mail-note">Reading the mailbox…</p>
          ) : drawer.status === "failed" ? (
            <p className="session-card__mail-error" role="alert">
              {drawer.message}
            </p>
          ) : drawer.messages.length === 0 ? (
            <p className="session-card__mail-note">
              Nothing has been said to this session yet.
            </p>
          ) : (
            <ol className="session-card__mail-messages">
              {drawer.messages.map((message) => {
                const author = authorOf(message.from)
                return (
                  <li
                    key={message.id}
                    className={`session-card__message session-card__message--${author.voice}`}
                    data-author-kind={message.from.kind}
                  >
                    <span className="session-card__message-author">
                      {author.name}
                    </span>
                    <span className="session-card__message-body">
                      {message.body}
                    </span>
                  </li>
                )
              })}
            </ol>
          )}
          <form
            className="session-card__mail-form"
            onSubmit={(event) => {
              event.preventDefault()
              if (sending) return
              const form = event.currentTarget
              const body = String(new FormData(form).get("body") ?? "").trim()
              if (body.length === 0) return
              setSending(true)
              setSendFailure(undefined)
              void affordances.send(session, body).then(
                () => {
                  setSending(false)
                  form.reset()
                  /* The mailbox is the truth about what was said — read it
                     back rather than pretending the send is the record. */
                  read()
                },
                (failure) => {
                  setSending(false)
                  setSendFailure(
                    speakableRefusal(
                      failure,
                      "Tend could not send this message. Try again.",
                    ),
                  )
                },
              )
            }}
          >
            <label className="path-field session-card__mail-label">
              <span>Message {title}</span>
              <input aria-label={`Message ${title}`} name="body" />
            </label>
            <button
              className="compact-action session-card__mail-send"
              type="submit"
              aria-label={`Send to ${title}`}
              disabled={sending}
            >
              <Send size={15} aria-hidden="true" />
              {sending ? "Sending…" : "Send"}
            </button>
            {sendFailure === undefined ? null : (
              <span className="session-card__mail-error" role="alert">
                {sendFailure}
              </span>
            )}
          </form>
        </div>
      )}
    </div>
  )
}

/**
 * A session's tile in 0.1.7's shape: the body is the take-over button —
 * clicking the title attaches — with the author's trailing slot followed by
 * Tend's icon affordances and the last refusal printed under. The two card
 * slots render in the body, each in its own voice; the drag rides the
 * article's pointer.
 */
export function SessionCard({
  session,
  trailing,
}: {
  readonly session: TendCanvasSession
  readonly trailing?: ReactNode
}) {
  const { affordances } = useRuntime()
  const [renaming, setRenaming] = useState(false)
  const scope: SessionEditScope = { session, setRenaming }

  if (renaming) {
    return (
      <SessionEditContext.Provider value={scope}>
        <article
          className="session-card session-card--editing"
          data-session-id={session.id}
        >
          <RenameForm session={session} onDone={() => setRenaming(false)} />
        </article>
      </SessionEditContext.Provider>
    )
  }

  const failure = affordances?.failureFor(session)
  const title = titleOf(session)
  const contextSlot = readCardSlot(session.card.context)
  const agentSlot = readCardSlot(session.card.agent)
  const cardTone = strongestCardTone(contextSlot, agentSlot)
  return (
    <SessionEditContext.Provider value={scope}>
      <article
        className={`session-card${
          cardTone === undefined ? "" : ` session-card--${cardTone}`
        }${affordances?.isDragging(session) === true ? " session-card--dragging" : ""}`}
        data-session-id={session.id}
        onPointerDown={
          affordances === undefined
            ? undefined
            : (event) => affordances.onPointerDown(event, session)
        }
      >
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
            <CardSlot reading={contextSlot} voice="print" />
            <CardSlot reading={agentSlot} voice="hand" />
          </span>
          <SessionState session={session} />
        </button>
        {trailing === undefined ? null : (
          <div className="session-card__trailing">{trailing}</div>
        )}
        <SessionActions session={session} />
        {failure === undefined ? null : (
          <div className="session-card__mutation-error" role="alert">
            <span>{failure}</span>
          </div>
        )}
        <SessionMail session={session} />
      </article>
    </SessionEditContext.Provider>
  )
}

export function SessionList({ children }: { readonly children?: ReactNode }) {
  const { context } = useRuntime()
  if (context.sessions.length === 0 && children === undefined) {
    return <EmptyState />
  }
  return (
    <div className="session-grid">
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
