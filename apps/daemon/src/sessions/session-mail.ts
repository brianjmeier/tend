/**
 * Mail (§5): durable, bounded speech addressed to a session.
 *
 * One verb and two reads live here. `send` commits through the one writer
 * like every other write in Tend — the author is stamped by the caller's
 * boundary and handed in, never read from a body. `messages` is a page in
 * revision order. `await` parks: it never polls and never holds the writer,
 * because the only thing that can satisfy it is a committed document, and
 * committed documents arrive on `writer.subscribe`.
 *
 * `send` ends at a durable commit. Getting the message to the recipient is
 * the daemon's own work, not the sender's: `mail-delivery.ts` watches every
 * committed document and speaks new mail into the lane — a standing agent
 * takes it as a turn, a stopped one is revived first. So nothing here
 * revives, prompts, or waits on the recipient, and a recipient that is
 * unreachable this second does not refuse a message that is already said.
 *
 * Mail grants no capability. The bounds are explicit and refuse rather than
 * drop — a full mailbox is a conversation someone has to read, not a log to
 * rotate, so reading never frees space.
 *
 * This is the one place a message's `meta` is stamped: the author, `via` and
 * tags follow from the path the send came by (`MailSender`) and the
 * configuration of the station on it, never from input. Tags are carried
 * opaquely — bounded, stored, compared on retry, nothing more.
 */

import type { Caller } from "../transport/caller"
import type { DaemonScope } from "../runtime/daemon-runtime"
import type {
  MailboxRecord,
  SessionRecord,
  StateDocument,
} from "../state/state-document"
import type { StateWriter } from "../state/state-writer"
import { preRenameDigest } from "../state/pre-rename-spelling"
import type { OwnerClock } from "../runtime/timers"
import type {
  ActionCaller,
  MessageAuthor,
  MessageMeta,
  MessageTag,
  MessageVia,
  SessionAwaitAnswer,
  SessionAwaitState,
  SessionMessage,
  SessionMessagesAnswer,
  SessionSendAnswer,
  SessionSendInput,
} from "../../../../packages/tend/src/index"
import { decodeTendToolInput, joinMessageTags } from "../../../../packages/tend/src/index"
import { reporterOf, type Report } from "../runtime/report"
import { speakably } from "../../../../packages/protocol/src/errors"

/** A body is at most 16 KiB; a mailbox retains at most 1,000 messages and
 *  1 MiB. Over any of the three, `send` refuses speakably (§5). */
export const MAIL_MAX_BODY_BYTES = 16 * 1024
export const MAIL_MAX_MESSAGES = 1_000
export const MAIL_MAX_BYTES = 1024 * 1024
/** A page is at most 32 messages (§5); asking for nothing asks for 32. */
export const MAIL_MAX_PAGE = 32
export const MAIL_DEFAULT_TIMEOUT_MS = 10 * 60 * 1000
export const MAIL_MAX_TIMEOUT_MS = 2 * 60 * 60 * 1000

export const MAIL_SHUTDOWN_MESSAGE =
  "The Tend daemon is stopping; this wait ended without an answer."
export const MAIL_CANCELLED_MESSAGE =
  "The wait was cancelled before it had an answer."
export const MAIL_OWN_INBOX_MESSAGE =
  "A session credential reads only its own inbox."
export const MAIL_NO_INBOX_MESSAGE =
  "A mail wait belongs to a session's own inbox; only a session credential holds one."

const encoder = new TextEncoder()

export const messageBodyBytes = (body: string): number =>
  encoder.encode(body).length

/** Who is calling, as the mail reads and the wait need to know it (caller.ts):
 *  an agent carries its own session id; a person — the user, a paired
 *  phone — or station code carries none the mail scopes by. */
export type MailCaller = Caller

/** The path a send came by, which is all its provenance: the person or an
 *  agent over the wire, or a station handle — running a closure of its own,
 *  or an action someone invoked. */
export type MailSender =
  | { readonly kind: "user" }
  | { readonly kind: "agent"; readonly sessionId: string }
  | { readonly kind: "station"; readonly stationId: string; readonly running: StationMailRun }

export type StationMailRun =
  | { readonly kind: "closure" }
  | {
      readonly kind: "action"
      readonly action: string
      readonly caller: ActionCaller
      /** The action's declared `mail.tags`. */
      readonly tags: readonly MessageTag[]
    }

export const STATION_CLOSURE: StationMailRun = Object.freeze({ kind: "closure" })

/** The tags a station's `mail.relations` answers for one agent's send. */
export type MailRelations = (stationId: string, sender: string, recipient: string) => readonly MessageTag[]

export const MAIL_TAGS_FROM_WIRE_MESSAGE =
  "Message tags come from a station's configuration; a send over the wire names none."

export type SessionMail = {
  /** Verb: commit one message to a session's mailbox, answered with the
   *  delivery the recipient's program offers. */
  send(
    input: SessionSendInput,
    sender: MailSender,
    options?: { assertLive?: () => void },
  ): Promise<SessionSendAnswer>
  /** Read: one page of a mailbox, ascending. */
  messages(
    input: unknown,
    caller: MailCaller,
  ): Promise<SessionMessagesAnswer>
  /** Read: park until mail, lifecycle, or the bounded timeout answers. */
  await(
    input: unknown,
    caller: MailCaller,
    options?: { signal?: AbortSignal },
  ): Promise<SessionAwaitAnswer>
  /** Waiters parked right now — the leak check every exit path owes. */
  parkedWaiters(): number
  /** End every parked wait without blocking retirement. */
  drain(): void
}

const findLive = (
  document: StateDocument,
  id: string,
): SessionRecord | undefined => {
  for (const station of document.stations) {
    const session = station.sessions.find((candidate) => candidate.id === id)
    if (session !== undefined) return session
  }
  return undefined
}

const findArchived = (
  document: StateDocument,
  id: string,
): SessionRecord | undefined =>
  document.archived.find((entry) => entry.session.id === id)?.session

const emptyPage = (afterRevision: number): SessionMessagesAnswer => ({
  messages: [],
  nextRevision: afterRevision,
})

/* The document's values are frozen and the writer's own; a read hands back
   copies, so nothing a caller holds is the document. */
const copyAuthor = (from: MessageAuthor): MessageAuthor =>
  from.kind === "agent"
    ? { kind: "agent", sessionId: from.sessionId }
    : from.kind === "station"
      ? { kind: "station", stationId: from.stationId }
      : { kind: "user" }

const copyMeta = (meta: MessageMeta): MessageMeta => ({
  delivery: meta.delivery,
  ...(meta.via === undefined ? {} : { via: { ...meta.via } }),
  ...(meta.tags === undefined ? {} : { tags: [...meta.tags] }),
})

const copyMessage = (message: SessionMessage): SessionMessage => ({
  id: message.id,
  revision: message.revision,
  body: message.body,
  createdAt: message.createdAt,
  from: copyAuthor(message.from),
  ...(message.to === undefined ? {} : { to: { ...message.to } }),
  ...(message.requestId === undefined ? {} : { requestId: message.requestId }),
  meta: copyMeta(message.meta),
})

const authorOf = (sender: MailSender): MessageAuthor => {
  if (sender.kind !== "station") return sender
  if (sender.running.kind === "closure") return { kind: "station", stationId: sender.stationId }
  const { caller } = sender.running
  return caller.kind === "agent" ? { kind: "agent", sessionId: caller.sessionId } : { kind: "user" }
}

const sameMeta = (left: MessageMeta, right: MessageMeta): boolean =>
  left.delivery === right.delivery &&
  left.via?.stationId === right.via?.stationId &&
  left.via?.action === right.via?.action &&
  (left.tags ?? []).join(" ") === (right.tags ?? []).join(" ")

/* The id hashes the author as a build before the station rename spelled
   it, so a send retried across the upgrade is still recognized as sent. */
const stableMessageId = (
  recipientId: string,
  author: MessageAuthor,
  requestId: string,
): string =>
  `msg-req-${preRenameDigest([recipientId, author, requestId])}`

const isSameSend = (
  previous: SessionMessage,
  next: Omit<SessionMessage, "revision">,
): boolean =>
  previous.body === next.body &&
  previous.from.kind === next.from.kind &&
  (previous.from.kind === "user" ||
    (previous.from.kind === "agent" &&
      next.from.kind === "agent" &&
      previous.from.sessionId === next.from.sessionId) ||
    (previous.from.kind === "station" &&
      next.from.kind === "station" &&
      previous.from.stationId === next.from.stationId)) &&
  previous.to?.kind === next.to?.kind &&
  previous.expectedInputRevision === next.expectedInputRevision &&
  previous.advanceInputRevision === next.advanceInputRevision &&
  sameMeta(previous.meta, next.meta)

/** The pure mailbox update — bounds and revision live here so the writer's
 *  serialized queue is what makes revisions monotonic. */
export const appendToMailbox = (
  mailbox: MailboxRecord | undefined,
  message: Omit<SessionMessage, "revision">,
  sessionId: string,
): MailboxRecord => {
  const standing = mailbox ?? { revision: 0, bytes: 0, messages: [] }
  const bytes = messageBodyBytes(message.body)
  if (standing.messages.length >= MAIL_MAX_MESSAGES) {
    speakably(
      `The mailbox for "${sessionId}" is full at ${MAIL_MAX_MESSAGES} messages; mail is bounded conversation, not a log.`,
    )
  }
  if (standing.bytes + bytes > MAIL_MAX_BYTES) {
    speakably(
      `The mailbox for "${sessionId}" is full at 1 MiB; mail is bounded conversation, not a log.`,
    )
  }
  const revision = standing.revision + 1
  return {
    revision,
    bytes: standing.bytes + bytes,
    messages: [...standing.messages, { ...message, revision }],
  }
}

/** The document with one message appended to one session's mailbox —
 *  refused whole, by `appendToMailbox`, when the mailbox is full. */
export const withMailTo = (
  document: StateDocument,
  sessionId: string,
  message: Omit<SessionMessage, "revision">,
): StateDocument => ({
  ...document,
  stations: document.stations.map((station) => ({
    ...station,
    sessions: station.sessions.map((session) =>
      session.id === sessionId
        ? { ...session, mail: appendToMailbox(session.mail, message, sessionId) }
        : session,
    ),
  })),
})

/** The lifecycle state a session stands in right now, as `await` names it:
 *  `gone` is off the board — killed or archived, either way not there. */
const stateOf = (
  document: StateDocument,
  id: string,
): SessionAwaitState => {
  const live = findLive(document, id)
  if (live === undefined) return "gone"
  return live.alive ? "alive" : "resting"
}

const expectCount = (
  value: unknown,
  what: string,
  minimum: number,
): number => {
  if (
    typeof value !== "number" ||
    !Number.isSafeInteger(value) ||
    value < minimum
  ) {
    speakably(`${what} must be an integer of at least ${minimum}.`)
  }
  return value
}

export const createSessionMail = (options: {
  scope: DaemonScope
  writer: StateWriter
  /** The clock a message's `createdAt` is stamped from and a wait's
   *  deadline arms on. */
  clock: OwnerClock
  /** Where a waiter's cleanup failure is spoken; the daemon log unless the
   *  owner (the session host) hands in its own. */
  report?: Report
  /** Whether the session's program declares a mode that steers a running
   *  turn — what a steer is answered with. None known answers no. */
  canSteer?: (id: string) => boolean
  /** A station's declared `mail.relations`, asked for every send an agent
   *  authors; a station that declares none answers no tags. */
  relations: MailRelations
}): SessionMail => {
  const { writer, relations } = options
  const report = reporterOf(options.report)
  const timers = options.clock.timers
  const now = (): Date => new Date(options.clock.now())
  const canSteer = options.canSteer ?? (() => false)

  type WaitOutcome =
    | { kind: "answer"; answer: SessionAwaitAnswer }
    | { kind: "error"; error: unknown }
  type Waiter = {
    /** Answer once the document satisfies this wait, or undefined to park on. */
    readonly answerIn: (document: StateDocument) => SessionAwaitAnswer | undefined
    readonly settle: (outcome: WaitOutcome) => void
  }
  const waiters = new Set<Waiter>()
  const scope = options.scope.child()

  let unsubscribe = () => {}
  scope.own(() => unsubscribe())
  unsubscribe = writer.subscribe((document) => {
    if (waiters.size === 0) return
    for (const waiter of [...waiters]) {
      if (!waiters.has(waiter)) continue
      const answer = waiter.answerIn(document)
      if (answer !== undefined) waiter.settle({ kind: "answer", answer })
    }
  })

  /** The station whose configuration stamps a send, and the tags it
   *  declares. An agent's direct send goes through the station holding it;
   *  its tags are that station's relations alone. */
  const provenanceOf = (
    sender: MailSender,
    author: MessageAuthor,
    recipient: string,
    inline: readonly unknown[],
  ): { readonly via?: MessageVia; readonly tags: MessageTag[] } => {
    if (sender.kind === "user") return { tags: [] }
    if (sender.kind === "agent") {
      const home = writer.current().stations.find((station) =>
        station.sessions.some((session) => session.id === sender.sessionId))
      if (home === undefined) return { tags: [] }
      const tags = joinMessageTags([relations(home.id, sender.sessionId, recipient)], `The station "${home.id}" mail relations`)
      return tags.length === 0 ? { tags } : { via: { stationId: home.id }, tags }
    }
    const { stationId, running } = sender
    if (running.kind === "closure") {
      return { via: { stationId }, tags: joinMessageTags([inline], "sessions.send tags") }
    }
    const related = author.kind === "agent" ? relations(stationId, author.sessionId, recipient) : []
    return {
      via: { stationId, action: running.action },
      tags: joinMessageTags([running.tags, related, inline], `The action "${stationId}.${running.action}" mail`),
    }
  }

  const send: SessionMail["send"] = async (input, sender, callOptions) => {
    const author = authorOf(sender)
    const decoded = decodeTendToolInput("sessions.send", input)
    if (decoded.tags !== undefined && sender.kind !== "station") {
      speakably(MAIL_TAGS_FROM_WIRE_MESSAGE)
    }
    if (decoded.expectedInputRevision !== undefined &&
      (!Number.isSafeInteger(decoded.expectedInputRevision) || (decoded.expectedInputRevision as number) < 0)) {
      speakably("expectedInputRevision must be a nonnegative safe integer.")
    }
    if (decoded.advanceInputRevision !== undefined && decoded.advanceInputRevision !== true) {
      speakably("advanceInputRevision must be true when supplied.")
    }
    if (decoded.advanceInputRevision === true && sender.kind !== "station") {
      speakably("Only trusted station code can advance a session's input revision through sessions.send.")
    }
    const id = decoded.id as string
    const body = decoded.body as string
    const bytes = messageBodyBytes(body)
    if (bytes > MAIL_MAX_BODY_BYTES) {
      speakably(
        `A message body is at most 16 KiB; this one is ${bytes} bytes.`,
      )
    }
    const delivery = decoded.delivery as SessionSendInput["delivery"]
    const { via, tags } = provenanceOf(sender, author, id, (decoded.tags ?? []) as readonly unknown[])
    const message = {
      id: decoded.requestId === undefined
        ? `msg-${crypto.randomUUID().slice(0, 13)}`
        : stableMessageId(id, author, decoded.requestId as string),
      from: author,
      body,
      createdAt: now().toISOString(),
      /* Addressed to the person: durable metadata on the message (rulings 2). */
      ...(decoded.to === "user" ? { to: { kind: "user" as const } } : {}),
      ...(decoded.requestId === undefined ? {} : { requestId: decoded.requestId as string }),
      ...(decoded.expectedInputRevision === undefined ? {} : { expectedInputRevision: decoded.expectedInputRevision as number }),
      ...(decoded.advanceInputRevision === true || sender.kind === "user"
        ? { advanceInputRevision: true as const }
        : {}),
      meta: {
        delivery,
        ...(via === undefined ? {} : { via }),
        ...(tags.length === 0 ? {} : { tags }),
      },
    }
    await writer.writeIfChanged((document: StateDocument) => {
      callOptions?.assertLive?.()
      const session = findLive(document, id)
      if (session === undefined) {
        if (findArchived(document, id) !== undefined) {
          speakably(
            `The session "${id}" is archived; mail is only delivered to a session on the board.`,
          )
        }
        speakably(`The session "${id}" does not exist.`)
      }
      const previous = session.mail?.messages.find((entry) => entry.id === message.id)
      if (previous !== undefined) {
        if (!isSameSend(previous, message)) {
          speakably("The sessions.send request changed on retry.")
        }
        return undefined
      }
      const current = session.inputRevision ?? 0
      if (message.expectedInputRevision !== undefined && message.expectedInputRevision !== current) {
        speakably(`The session "${id}" input revision changed; expected ${message.expectedInputRevision}, current ${current}.`)
      }
      const entersSession = message.to === undefined
      if (entersSession && current >= Number.MAX_SAFE_INTEGER) {
        speakably(`The session "${id}" input revision cannot advance further.`)
      }
      const appended = withMailTo(document, id, message)
      if (!entersSession) return appended
      return {
        ...appended,
        stations: appended.stations.map(station => ({
          ...station,
          sessions: station.sessions.map(candidate =>
            candidate.id === id ? { ...candidate, inputRevision: current + 1 } : candidate),
        })),
      }
    })
    const isSteered = delivery === "steer" && canSteer(id)
    return { delivery: isSteered ? "steer" : "queue" }
  }

  const messages: SessionMail["messages"] = async (input, caller) => {
    const decoded = decodeTendToolInput("sessions.messages", input ?? {})
    const asked = decoded.id as string | undefined
    let id: string
    if (caller.kind === "agent") {
      if (asked !== undefined && asked !== caller.sessionId) {
        speakably(MAIL_OWN_INBOX_MESSAGE)
      }
      id = caller.sessionId
    } else {
      if (asked === undefined) {
        speakably(
          "sessions.messages needs the id of the session whose mailbox to read.",
        )
      }
      id = asked
    }
    const afterRevision =
      decoded.afterRevision === undefined
        ? 0
        : expectCount(decoded.afterRevision, "afterRevision", 0)
    const limit =
      decoded.limit === undefined
        ? MAIL_MAX_PAGE
        : Math.min(expectCount(decoded.limit, "limit", 1), MAIL_MAX_PAGE)
    const document = writer.current()
    /* Archive keeps the record whole (§5), so what was said to a shelved
       session is still readable — the Session-history drawer will want it. */
    const record = findLive(document, id) ?? findArchived(document, id)
    if (record === undefined) speakably(`The session "${id}" does not exist.`)
    const mailbox = record.mail
    if (mailbox === undefined) return emptyPage(afterRevision)
    const page = mailbox.messages
      .filter((message) => message.revision > afterRevision)
      .slice(0, limit)
      .map(copyMessage)
    return {
      messages: page,
      nextRevision: page[page.length - 1]?.revision ?? afterRevision,
    }
  }

  const decodeAwaitInput = (
    input: unknown,
  ): {
    readonly message?: { afterRevision: number }
    readonly session?: { id: string; until: SessionAwaitState }
    readonly timeoutMs: number
  } => {
    const decoded = decodeTendToolInput("sessions.await", input ?? {})
    const message = decoded.message as
      | { afterRevision: number }
      | undefined
    const session = decoded.session as
      | { id: string; until: SessionAwaitState }
      | undefined
    if ((message === undefined) === (session === undefined)) {
      speakably("sessions.await needs exactly one of message or session.")
    }
    const timeoutMs =
      decoded.timeoutMs === undefined
        ? MAIL_DEFAULT_TIMEOUT_MS
        : Math.min(
            expectCount(decoded.timeoutMs, "timeoutMs", 1),
            MAIL_MAX_TIMEOUT_MS,
          )
    return {
      ...(message === undefined
        ? {}
        : {
            message: {
              afterRevision: expectCount(
                message.afterRevision,
                "message.afterRevision",
                0,
              ),
            },
          }),
      ...(session === undefined ? {} : { session }),
      timeoutMs,
    }
  }

  const awaitChange: SessionMail["await"] = async (
    input,
    caller,
    callOptions,
  ) => {
    const decoded = decodeAwaitInput(input)
    let answerIn: (document: StateDocument) => SessionAwaitAnswer | undefined
    if (decoded.message !== undefined) {
      /* The law binds a mail wait to the caller's OWN inbox, and only a
         session credential has one; the user and station code hold the
         socket, not a mailbox. */
      if (caller.kind !== "agent") speakably(MAIL_NO_INBOX_MESSAGE)
      const sessionId = caller.sessionId
      const afterRevision = decoded.message.afterRevision
      answerIn = (document) => {
        const mailbox = findLive(document, sessionId)?.mail
        return mailbox !== undefined && mailbox.revision > afterRevision
          ? { kind: "message", revision: mailbox.revision }
          : undefined
      }
    } else {
      const { id, until } = decoded.session!
      answerIn = (document) =>
        stateOf(document, id) === until
          ? { kind: "session", state: until }
          : undefined
    }

    const standing = answerIn(writer.current())
    if (standing !== undefined) return standing
    if (!scope.accepting) speakably(MAIL_SHUTDOWN_MESSAGE)
    const signal = callOptions?.signal
    if (signal?.aborted === true) speakably(MAIL_CANCELLED_MESSAGE)

    const completion = Promise.withResolvers<SessionAwaitAnswer>()
    let outcome: WaitOutcome | undefined
    let timer: unknown
    const waiting = scope.child(() => {
      outcome ??= { kind: "error", error: new Error(MAIL_SHUTDOWN_MESSAGE) }
      waiters.delete(waiter)
      if (outcome.kind === "answer") completion.resolve(outcome.answer)
      else completion.reject(outcome.error)
    })
    const waiter: Waiter = {
      answerIn,
      settle: (answer) => {
        if (outcome !== undefined) return
        outcome = answer
        void waiting.close().catch((error: unknown) => report("[tend] a mail waiter did not close cleanly:", error))
      },
    }
    const onAbort = () => waiter.settle({ kind: "error", error: new Error(MAIL_CANCELLED_MESSAGE) })
    waiting.own(() => signal?.removeEventListener("abort", onAbort))
    waiting.own(() => { if (timer !== undefined) timers.clearTimeout(timer) })
    waiters.add(waiter)
    const result = completion.promise.finally(() => waiting.close())
    try {
      const acquired = timers.setTimeout(
        () => waiter.settle({ kind: "answer", answer: { kind: "timeout" } }),
        decoded.timeoutMs,
      )
      // A foreign timer can settle or close its owner before returning its handle.
      if (outcome !== undefined) timers.clearTimeout(acquired)
      else {
        timer = acquired
        signal?.addEventListener("abort", onAbort, { once: true })
        if (signal?.aborted) onAbort()
        /* A commit between the standing read and this registration would
           otherwise be missed — re-read once now that the waiter is listed. */
        const raced = answerIn(writer.current())
        if (raced !== undefined) waiter.settle({ kind: "answer", answer: raced })
      }
    } catch (error) {
      waiter.settle({ kind: "error", error })
    }
    return await result
  }

  return {
    send,
    messages,
    await: awaitChange,
    parkedWaiters: () => waiters.size,
    drain: () => { void scope.close().catch((error: unknown) => report("[tend] the mail waiters did not drain cleanly:", error)) },
  }
}
