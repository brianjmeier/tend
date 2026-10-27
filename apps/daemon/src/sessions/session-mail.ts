
import type { Caller } from "../transport/caller"
import type { DaemonScope } from "../runtime/daemon-runtime"
import type {
  MailboxRecord,
  SessionRecord,
  StateDocument,
} from "../state/state-document"
import type { StateWriter } from "../state/state-writer"
import { sendFingerprintOf } from "../state/mail-tail"
import { everySession } from "../state/state-document"
import { hasExactKeys, isRecord } from "../../../../packages/protocol/src/wire-vocabulary"
import { preRenameDigest } from "../state/pre-rename-spelling"
import type { OwnerClock } from "../runtime/timers"
import type {
  ActionCaller,
  MessageAuthor,
  MessageMeta,
  MessageParty,
  MessageTag,
  MessageVia,
  SessionAwaitAnswer,
  SessionAwaitState,
  SessionMessage,
  SessionMailWithdrawAnswer,
  SessionMailWithdrawInput,
  SessionMessagesAnswer,
  SessionRelayInput,
  SessionSendAnswer,
  SessionSendInput,
} from "../../../../packages/tend/src/index"
import { decodeTendToolInput, joinMessageTags, MAIL_MAX_PAGE, RunningNeedsSteer, SessionNotFound, TurnNotRunning } from "../../../../packages/tend/src/index"
import { reporterOf, type Report } from "../runtime/report"
import { speakably } from "../../../../packages/protocol/src/errors"

export const MAIL_MAX_MESSAGES = 1_000
export const MAIL_MAX_BYTES = 1024 * 1024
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

export type MailCaller = Caller

export type MailSender =
  | { readonly kind: "user" }
  | { readonly kind: "agent"; readonly sessionId: string }
  | ForwardedMailSender
  | StationMailSender

export type ForwardedMailSender = { readonly kind: "forwarded"; readonly sessionId: string; readonly stationId: string; readonly callsign: string }

export type StationMailSender = { readonly kind: "station"; readonly stationId: string; readonly running: StationMailRun }

export type StationMailRun =
  | { readonly kind: "closure" }
  | {
      readonly kind: "action"
      readonly action: string
      readonly caller: ActionCaller
      readonly tags: readonly MessageTag[]
    }

export const STATION_CLOSURE: StationMailRun = Object.freeze({ kind: "closure" })

export type MailRelations = (stationId: string, sender: string, recipient: string) => readonly MessageTag[]

export const MAIL_TAGS_FROM_WIRE_MESSAGE =
  "Message tags come from a station's configuration; a send over the wire names none."

export const RELAY_SAID_MESSAGE =
  'A relay names whose words it passes on: said is { kind: "user" } or { kind: "agent", session } by its id or callsign.'

export class PreCommitSnapshotStaleError extends Error {
  readonly name = "PreCommitSnapshotStaleError"
}

export type SessionMail = {
  send(
    input: SessionSendInput,
    sender: MailSender,
    options?: { assertLive?: () => void; onCommitted?: () => void },
  ): Promise<SessionSendAnswer>
  relay(
    input: SessionRelayInput,
    sender: StationMailSender,
    options?: { assertLive?: () => void },
  ): Promise<SessionSendAnswer>
  messages(
    input: unknown,
    caller: MailCaller,
  ): Promise<SessionMessagesAnswer>
  withdraw(input: SessionMailWithdrawInput, stationId: string): Promise<SessionMailWithdrawAnswer>
  await(
    input: unknown,
    caller: MailCaller,
    options?: { signal?: AbortSignal },
  ): Promise<SessionAwaitAnswer>
  parkedWaiters(): number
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

export const isTurnRunning = (session: SessionRecord): boolean =>
  session.alive && session.run?.kind === "conversation" && session.run.summary.status === "running"

const emptyPage = (afterRevision: number): SessionMessagesAnswer => ({
  messages: [],
  nextRevision: afterRevision,
})

const partyOf = (party: MessageParty | ActionCaller): MessageParty =>
  party.kind === "agent" ? { kind: "agent", sessionId: party.sessionId } : { kind: "user" }

const copyAuthor = (from: MessageAuthor): MessageAuthor => {
  if (from.kind === "station") return { kind: "station", stationId: from.stationId }
  if (from.kind === "agent" && "callsign" in from) return { kind: "agent", sessionId: from.sessionId, callsign: from.callsign }
  return partyOf(from)
}

const copyVia = (via: MessageVia): MessageVia =>
  via.action === undefined
    ? { stationId: via.stationId }
    : { stationId: via.stationId, action: via.action, pressedBy: partyOf(via.pressedBy) }

const copyMeta = (meta: MessageMeta): MessageMeta => ({
  delivery: meta.delivery,
  ...(meta.via === undefined ? {} : { via: copyVia(meta.via) }),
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
  when: message.when,
  meta: copyMeta(message.meta),
})

/** Station code signs what it sends, whoever pressed the action it ran
 *  in; only a relay signs somebody else's words as theirs. */
const authorOf = (sender: MailSender): MessageAuthor => {
  if (sender.kind === "station") return { kind: "station", stationId: sender.stationId }
  if (sender.kind === "forwarded") return { kind: "agent", sessionId: sender.sessionId, callsign: sender.callsign }
  return sender
}

const sameParty = (left: MessageParty | undefined, right: MessageParty | undefined): boolean =>
  left?.kind === right?.kind &&
  (left?.kind !== "agent" || (right?.kind === "agent" && left.sessionId === right.sessionId))

const sameRun = (left: MessageVia | undefined, right: MessageVia | undefined): boolean =>
  left?.action === right?.action && sameParty(left?.pressedBy, right?.pressedBy)

/** The kept fingerprint says whether a retry is the same send; while the
 *  first stands, a station's retry from the same run must also stamp the
 *  same tags. */
const isSameSend = (
  previous: SessionMessage,
  next: Omit<SessionMessage, "revision">,
): boolean =>
  sendFingerprintOf(previous) === sendFingerprintOf(next) &&
  (next.from.kind !== "station" ||
    !sameRun(previous.meta.via, next.meta.via) ||
    (previous.meta.tags ?? []).join(" ") === (next.meta.tags ?? []).join(" "))

const stableMessageId = (
  recipientId: string,
  author: MessageAuthor,
  requestId: string,
): string =>
  `msg-req-${preRenameDigest([recipientId, author, requestId])}`

export const appendToMailbox = (
  mailbox: MailboxRecord | undefined,
  message: Omit<SessionMessage, "revision">,
  sessionId: string,
): MailboxRecord => {
  const standing = mailbox ?? { revision: 0, bytes: 0, spoken: 0, messages: [] }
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
    spoken: standing.spoken,
    messages: [...standing.messages, { ...message, revision }],
    ...(standing.forgotten === undefined ? {} : { forgotten: standing.forgotten }),
  }
}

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

const isInState = (
  document: StateDocument,
  id: string,
  state: SessionAwaitState,
): boolean => {
  const live = findLive(document, id)
  if (live === undefined) return state === "gone"
  if (state === "running") return isTurnRunning(live)
  return state === (live.alive ? "alive" : "resting")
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
  clock: OwnerClock
  report?: Report
  canSteer?: (id: string) => boolean
  relations: MailRelations
  heard: (id: string, through: number) => void
  refusesMail: (session: SessionRecord) => string | undefined
}): SessionMail => {
  const { writer, relations } = options
  const report = reporterOf(options.report)
  const timers = options.clock
  const now = (): Date => new Date(options.clock.now())
  const canSteer = options.canSteer ?? (() => false)

  type WaitOutcome =
    | { kind: "answer"; answer: SessionAwaitAnswer }
    | { kind: "error"; error: unknown }
  type Waiter = {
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

  const provenanceOf = (
    sender: MailSender,
    author: MessageAuthor,
    recipient: string,
    inline: readonly unknown[],
  ): { readonly via?: MessageVia; readonly tags: MessageTag[] } => {
    if (sender.kind === "user") return { tags: [] }
    if (sender.kind === "forwarded") return { via: { stationId: sender.stationId }, tags: [] }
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
      via: { stationId, action: running.action, pressedBy: partyOf(running.caller) },
      tags: joinMessageTags([running.tags, related, inline], `The action "${stationId}.${running.action}" mail`),
    }
  }

  const answerOf = (id: string, delivery: SessionSendInput["delivery"]): SessionSendAnswer =>
    ({ delivery: delivery === "steer" && canSteer(id) ? "steer" : "queue" })

  const relayedAuthorOf = (said: unknown): MessageAuthor => {
    if (!isRecord(said)) speakably(RELAY_SAID_MESSAGE)
    if (said.kind === "user" && hasExactKeys(said, ["kind"])) return { kind: "user" }
    if (said.kind !== "agent" || typeof said.session !== "string" || !hasExactKeys(said, ["kind", "session"])) {
      speakably(RELAY_SAID_MESSAGE)
    }
    const named = said.session
    const speaker = everySession(writer.current()).find((session) => session.id === named || session.callsign === named)
    if (speaker === undefined) {
      speakably(`A relay passes on a session's words; "${named}" is no session on this daemon.`)
    }
    return { kind: "agent", sessionId: speaker.id }
  }

  const send: SessionMail["send"] = (input, sender, callOptions) =>
    commit(input, authorOf(sender), sender, callOptions)

  const relay: SessionMail["relay"] = async (input, sender, callOptions) => {
    const { said, ...words } = input
    return commit(words, relayedAuthorOf(said), sender, callOptions)
  }

  const commit = async (
    input: unknown,
    author: MessageAuthor,
    sender: MailSender,
    callOptions: { assertLive?: () => void; onCommitted?: () => void } | undefined,
  ): Promise<SessionSendAnswer> => {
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
    const requestId = decoded.requestId as string
    const id = decoded.id as string
    const body = decoded.body as string
    const delivery = decoded.delivery as SessionSendInput["delivery"]
    const when = decoded.when as SessionSendInput["when"]
    if (when === "running" && delivery === "queue") throw new RunningNeedsSteer(id, "queued")
    const { via, tags } = provenanceOf(sender, author, id, (decoded.tags ?? []) as readonly unknown[])
    const message = {
      id: stableMessageId(id, author, requestId),
      from: author,
      body,
      createdAt: now().toISOString(),
      ...(decoded.to === "user" ? { to: { kind: "user" as const } } : {}),
      requestId,
      ...(decoded.expectedInputRevision === undefined ? {} : { expectedInputRevision: decoded.expectedInputRevision as number }),
      ...(decoded.advanceInputRevision === true || sender.kind === "user"
        ? { advanceInputRevision: true as const }
        : {}),
      when,
      meta: {
        delivery,
        ...(via === undefined ? {} : { via }),
        ...(tags.length === 0 ? {} : { tags }),
      },
    }
    let repeated: SessionSendAnswer | null = null
    await writer.writeIfChanged((document: StateDocument) => {
      callOptions?.assertLive?.()
      const session = findLive(document, id)
      if (session === undefined && message.when === "running") throw new TurnNotRunning(id)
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
        repeated = answerOf(id, previous.meta.delivery)
        return undefined
      }
      const forgotten = session.mail?.forgotten?.find((entry) => entry.id === message.id)
      if (forgotten !== undefined) {
        if (forgotten.send !== sendFingerprintOf(message)) {
          speakably("The sessions.send request changed on retry.")
        }
        repeated = answerOf(id, delivery)
        return undefined
      }
      const refusal = options.refusesMail(session)
      if (refusal !== undefined) speakably(refusal)
      const current = session.inputRevision ?? 0
      if (message.expectedInputRevision !== undefined && message.expectedInputRevision !== current) {
        speakably(`The session "${id}" input revision changed; expected ${message.expectedInputRevision}, current ${current}.`)
      }
      if (message.when === "running" && !isTurnRunning(session)) throw new TurnNotRunning(id)
      if (message.when === "running" && !canSteer(id)) throw new RunningNeedsSteer(id, "unsteerable")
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
    callOptions?.onCommitted?.()
    return repeated ?? answerOf(id, delivery)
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
    const record = findLive(document, id) ?? findArchived(document, id)
    if (record === undefined) throw new SessionNotFound(id)
    const mailbox = record.mail
    if (mailbox === undefined) return emptyPage(afterRevision)
    const page = mailbox.messages
      .filter((message) => message.revision > afterRevision)
      .slice(0, limit)
      .map((message) => ({ ...copyMessage(message), spoken: message.revision <= mailbox.spoken }))
    const newest = page[page.length - 1]
    if (caller.kind === "agent" && newest !== undefined) options.heard(id, newest.revision)
    return {
      messages: page,
      nextRevision: page[page.length - 1]?.revision ?? afterRevision,
    }
  }

  const withdraw: SessionMail["withdraw"] = async (input, stationId) => {
    if (typeof input.id !== "string" || input.id === "" || typeof input.requestId !== "string" || input.requestId === "") {
      speakably("sessions.withdrawMail needs the session's id and the requestId the station sent under.")
    }
    const messageId = stableMessageId(input.id, { kind: "station", stationId }, input.requestId)
    let withdrawn = false
    await writer.writeIfChanged((document: StateDocument) => {
      withdrawn = false
      if (findLive(document, input.id) !== undefined) {
        speakably(`The session "${input.id}" stands on the board; mail is withdrawn only from an archived session.`)
      }
      const entry = document.archived.find((archived) => archived.session.id === input.id)
      if (entry === undefined) speakably(`The session "${input.id}" is not in the archive.`)
      const mailbox = entry.session.mail
      const message = mailbox?.messages.find((candidate) => candidate.id === messageId)
      if (mailbox === undefined || message === undefined || message.revision <= mailbox.spoken) return undefined
      withdrawn = true
      const kept: MailboxRecord = {
        ...mailbox,
        bytes: mailbox.bytes - messageBodyBytes(message.body),
        messages: mailbox.messages.filter((candidate) => candidate !== message),
      }
      return {
        ...document,
        archived: document.archived.map((archived) =>
          archived === entry ? { ...archived, session: { ...archived.session, mail: kept } } : archived),
      }
    })
    return { withdrawn }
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
        isInState(document, id, until)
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
      if (outcome !== undefined) timers.clearTimeout(acquired)
      else {
        timer = acquired
        signal?.addEventListener("abort", onAbort, { once: true })
        if (signal?.aborted) onAbort()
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
    relay,
    messages,
    withdraw,
    await: awaitChange,
    parkedWaiters: () => waiters.size,
    drain: () => { void scope.close().catch((error: unknown) => report("[tend] the mail waiters did not drain cleanly:", error)) },
  }
}
