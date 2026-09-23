/**
 * Requests (§5): a durable request from one sender to one context on this
 * daemon, answered once.
 *
 * Three verbs and one read live here, and every write is a plain commit
 * through the one writer — no fiber, no poll, no timer. `open` is durable at
 * its commit, which syncs the state file and keeps its generations, so a
 * request survives a daemon restart between open and settle. The list is
 * kept in commit order (`openedRevision`), which is the one total order a
 * receiver reads: two concurrent opens stand in the order the writer
 * applied them.
 *
 * The sender is stamped from the verified caller at the boundary and never
 * read from input; `settle` and `forget` authorize against that same stamp.
 * Tend reads neither `kind` nor `input` nor `result`: they are the sender's
 * and the receiver's to agree on, carried as opaque JSON under a size bound.
 *
 * The receiver learns of a request through its ordinary props — the pending
 * requests addressed to it ride `ctx.requests` on its next run, and a
 * sender's own requests ride `ctx.asked` — so nothing here wakes, schedules
 * or delivers. The one thing this owner does on its own is keep the list
 * honest as contexts come and go: when a receiver leaves the document, every
 * request still pending to it is refused in its name, and a request whose
 * sender has gone is dropped once it is no longer pending. A receiver that
 * is only failing to load keeps its record, so its requests stay pending.
 *
 * Every bound refuses speakably and nothing is ever dropped to make room.
 */

import type { DaemonScope } from "../runtime/daemon-runtime"
import { report } from "../runtime/report"
import type { RequestRecord, StateDocument } from "../state/state-document"
import type { StateWriter } from "../state/state-writer"
import { toJsonPaint } from "../sessions/tend-handle"
import type { Caller } from "../transport/caller"
import { speakably } from "../../../../packages/protocol/src/errors"
import {
  decodeTendToolInput,
  type ContextRequest,
  type ContextRequestOutcome,
  type MessageAuthor,
  type RequestListAnswer,
} from "../../../../packages/tend/src/index"

/** An input or a result is at most 16 KiB of JSON. */
export const REQUEST_MAX_BODY_BYTES = 16 * 1024
/** A context holds at most this many requests waiting for it. */
export const REQUEST_MAX_PENDING_PER_RECEIVER = 256
/** A sender holds at most this many requests it has not forgotten. */
export const REQUEST_MAX_STANDING_PER_SENDER = 256

export const REQUESTS_SHUTDOWN_MESSAGE =
  "The Tend daemon is stopping; the request was not recorded."
export const REQUEST_SETTLED_BY_RECEIVER_MESSAGE =
  "A request is settled by the context it is addressed to, or by a session that context holds."
export const REQUEST_AGENT_SCOPE_MESSAGE =
  "A session reads the requests of the context that holds it."

export const requestReceiverGoneRefusal = (to: string): string =>
  `Context ${to} is no longer on this daemon.`

export const requestUnroutableMessage = (to: string): string =>
  `No context ${to} on this daemon; a request reaches only contexts this daemon holds.`

/** A context activation's commit authority, checked inside the commit. */
export type RequestWriteOptions = { assertLive?: () => void }

export type ContextRequests = {
  /** Verb: open a request in the caller's name; the same key reopened by
   *  the same sender answers the request that stands. */
  open(input: unknown, caller: Caller, options?: RequestWriteOptions): Promise<{ id: string }>
  /** Verb: the receiver answers a pending request, once. */
  settle(input: unknown, caller: Caller, options?: RequestWriteOptions): Promise<void>
  /** Verb: the sender drops a request that is no longer pending. */
  forget(input: unknown, caller: Caller, options?: RequestWriteOptions): Promise<void>
  /** Read: whole requests, oldest first, within the caller's reach. */
  list(input: unknown, caller: Caller): Promise<RequestListAnswer>
}

const encoder = new TextEncoder()

/** The author a caller writes as: a paired phone is the person. */
export const requestAuthorOf = (caller: Caller): MessageAuthor => {
  switch (caller.kind) {
    case "agent": return { kind: "agent", sessionId: caller.sessionId }
    case "context": return { kind: "context", contextId: caller.contextId }
    default: return { kind: "user" }
  }
}

const sameAuthor = (left: MessageAuthor, right: MessageAuthor): boolean => {
  if (left.kind !== right.kind) return false
  if (left.kind === "agent") return left.sessionId === (right as { sessionId: string }).sessionId
  if (left.kind === "context") return left.contextId === (right as { contextId: string }).contextId
  return true
}

const describeAuthor = (author: MessageAuthor): string =>
  author.kind === "agent"
    ? `session ${author.sessionId}`
    : author.kind === "context"
      ? `context ${author.contextId}`
      : "the user"

/** Copy an opaque JSON value as the JSON it travels as, and bound it. */
const carried = (value: unknown, what: string): unknown => {
  const copy = toJsonPaint(value, what)
  const bytes = encoder.encode(JSON.stringify(copy) ?? "null").length
  if (bytes > REQUEST_MAX_BODY_BYTES) {
    speakably(`A request's ${what} is at most 16 KiB; this one is ${bytes} bytes.`)
  }
  return copy
}

const holdsContext = (document: StateDocument, contextId: string): boolean =>
  document.contexts.some((context) => context.id === contextId)

/** The context whose board a session stands on right now, if any. */
const holdingContextOf = (document: StateDocument, sessionId: string): string | undefined =>
  document.contexts.find((context) => context.sessions.some((session) => session.id === sessionId))?.id

/** A sender is gone when nothing it could answer as still stands: its
 *  context left the document, or its session is neither on the board nor
 *  archived. The user never goes. */
const senderGone = (document: StateDocument, from: MessageAuthor): boolean => {
  if (from.kind === "context") return !holdsContext(document, from.contextId)
  if (from.kind === "agent") {
    return holdingContextOf(document, from.sessionId) === undefined &&
      !document.archived.some((entry) => entry.session.id === from.sessionId)
  }
  return false
}

/** The public face of a stored record: the SDK's shape, copied out of the
 *  frozen document so a caller holds values nobody else does. */
export const publicRequest = (record: RequestRecord): ContextRequest => ({
  id: record.id,
  from: { ...record.from },
  to: record.to,
  kind: record.kind,
  input: structuredClone(record.input),
  openedAt: record.openedAt,
  outcome: structuredClone(record.outcome),
})

/** `ctx.requests`: what is still waiting for this context, oldest first. */
export const pendingRequestsFor = (document: StateDocument, contextId: string): ContextRequest[] =>
  document.requests
    .filter((request) => request.to === contextId && request.outcome.state === "pending")
    .map(publicRequest)

/** `ctx.asked`: what this context opened, in any state, oldest first. */
export const requestsAskedBy = (document: StateDocument, contextId: string): ContextRequest[] =>
  document.requests
    .filter((request) => request.from.kind === "context" && request.from.contextId === contextId)
    .map(publicRequest)

/** The whole sweep a committed document may need: refuse what waits for a
 *  receiver that left, drop what a gone sender can no longer collect.
 *  Undefined when there is nothing to do. */
const swept = (document: StateDocument, at: string): StateDocument | undefined => {
  let changed = false
  const requests: RequestRecord[] = []
  for (const request of document.requests) {
    let next = request
    if (next.outcome.state === "pending" && !holdsContext(document, next.to)) {
      next = { ...next, outcome: { state: "refused", refusal: requestReceiverGoneRefusal(next.to), at } }
      changed = true
    }
    if (next.outcome.state !== "pending" && senderGone(document, next.from)) {
      changed = true
      continue
    }
    requests.push(next)
  }
  return changed ? { ...document, requests } : undefined
}

const needsSweep = (document: StateDocument): boolean =>
  document.requests.some((request) =>
    (request.outcome.state === "pending" && !holdsContext(document, request.to)) ||
    (request.outcome.state !== "pending" && senderGone(document, request.from)))

export const createContextRequests = (options: {
  scope: DaemonScope
  writer: StateWriter
  /** The clock `openedAt` and an outcome's `at` are stamped from. */
  clock?: () => Date
  /** The key minted for an open that brings none. */
  mintId?: () => string
}): ContextRequests => {
  const { writer } = options
  const clock = options.clock ?? (() => new Date())
  const mintId = options.mintId ?? (() => `req_${crypto.randomUUID()}`)
  const scope = options.scope.child()

  const assertAccepting = (): void => {
    if (!scope.accepting) speakably(REQUESTS_SHUTDOWN_MESSAGE)
  }

  /* Keep the list honest as contexts come and go. The sweep is a commit
     like any other; one that finds nothing to do commits nothing, so its
     own commit never feeds it again. */
  let unsubscribe = () => {}
  scope.own(() => unsubscribe())
  unsubscribe = writer.subscribe((document) => {
    if (!scope.accepting || !needsSweep(document)) return
    void writer
      .writeIfChanged((current) => (scope.accepting ? swept(current, clock().toISOString()) : undefined))
      .catch((error: unknown) => report("[tend] the request list could not be kept:", error))
  })

  const findRequest = (document: StateDocument, id: string): RequestRecord | undefined =>
    document.requests.find((request) => request.id === id)

  const open: ContextRequests["open"] = async (input, caller, callOptions) => {
    const decoded = decodeTendToolInput("requests.open", input)
    const to = decoded.to as string
    const kind = decoded.kind as string
    const id = (decoded.id as string | undefined) ?? mintId()
    const body = carried(decoded.input, "input")
    const from = requestAuthorOf(caller)
    assertAccepting()
    await writer.writeIfChanged((document) => {
      assertAccepting()
      callOptions?.assertLive?.()
      const standing = findRequest(document, id)
      if (standing !== undefined) {
        if (!sameAuthor(standing.from, from)) {
          speakably(`The request id "${id}" is already taken by another sender; choose another id.`)
        }
        if (standing.to !== to || standing.kind !== kind) {
          speakably(`Request "${id}" is a ${standing.kind} request to ${standing.to}, not a ${kind} request to ${to}.`)
        }
        return undefined
      }
      if (!holdsContext(document, to)) speakably(requestUnroutableMessage(to))
      let waiting = 0
      let standingFromSender = 0
      for (const request of document.requests) {
        if (request.to === to && request.outcome.state === "pending") waiting += 1
        if (sameAuthor(request.from, from)) standingFromSender += 1
      }
      if (waiting >= REQUEST_MAX_PENDING_PER_RECEIVER) {
        speakably(`Context ${to} already has ${REQUEST_MAX_PENDING_PER_RECEIVER} requests waiting; it must settle some before it takes more.`)
      }
      if (standingFromSender >= REQUEST_MAX_STANDING_PER_SENDER) {
        speakably(`The sender (${describeAuthor(from)}) already holds ${REQUEST_MAX_STANDING_PER_SENDER} requests it has not forgotten; forget the answered ones before opening more.`)
      }
      const record: RequestRecord = {
        id,
        from,
        to,
        kind,
        input: body,
        openedAt: clock().toISOString(),
        openedRevision: document.revision + 1,
        outcome: { state: "pending" },
      }
      return { ...document, requests: [...document.requests, record] }
    })
    return { id }
  }

  const settle: ContextRequests["settle"] = async (input, caller, callOptions) => {
    const decoded = decodeTendToolInput("requests.settle", input)
    const id = decoded.id as string
    const answer: { refusal: string } | { result: unknown } = Object.hasOwn(decoded, "refusal")
      ? { refusal: decoded.refusal as string }
      : { result: carried(decoded.result, "result") }
    assertAccepting()
    await writer.writeIfChanged((document) => {
      assertAccepting()
      callOptions?.assertLive?.()
      const standing = findRequest(document, id)
      if (standing === undefined) speakably(`No request "${id}" stands on this daemon.`)
      const receiver =
        caller.kind === "context"
          ? caller.contextId === standing.to
          : caller.kind === "agent"
            ? holdingContextOf(document, caller.sessionId) === standing.to
            : false
      if (!receiver) speakably(`${REQUEST_SETTLED_BY_RECEIVER_MESSAGE} Request "${id}" is addressed to ${standing.to}.`)
      if (standing.outcome.state !== "pending") {
        speakably(`Request "${id}" is already ${standing.outcome.state}; a request is answered once.`)
      }
      const at = clock().toISOString()
      const outcome: ContextRequestOutcome = "refusal" in answer
        ? { state: "refused", refusal: answer.refusal, at }
        : { state: "settled", result: answer.result, at }
      /* A sender that has gone will never collect the answer: the request
         leaves in the same commit that answers it. */
      const requests = senderGone(document, standing.from)
        ? document.requests.filter((request) => request.id !== id)
        : document.requests.map((request) => (request.id === id ? { ...request, outcome } : request))
      return { ...document, requests }
    })
  }

  const forget: ContextRequests["forget"] = async (input, caller, callOptions) => {
    const decoded = decodeTendToolInput("requests.forget", input)
    const id = decoded.id as string
    const from = requestAuthorOf(caller)
    assertAccepting()
    await writer.writeIfChanged((document) => {
      assertAccepting()
      callOptions?.assertLive?.()
      const standing = findRequest(document, id)
      if (standing === undefined) return undefined
      if (!sameAuthor(standing.from, from)) {
        speakably(`Request "${id}" was opened by another sender; only its sender forgets it.`)
      }
      if (standing.outcome.state === "pending") {
        speakably(`Request "${id}" is still pending; forget it once it is settled or refused.`)
      }
      return { ...document, requests: document.requests.filter((request) => request.id !== id) }
    })
  }

  const list: ContextRequests["list"] = async (input, caller) => {
    const decoded = decodeTendToolInput("requests.list", input ?? {})
    const document = writer.current()
    let contextId = decoded.contextId as string | undefined
    let visible: (request: RequestRecord) => boolean = () => true
    if (caller.kind === "agent") {
      const holding = holdingContextOf(document, caller.sessionId)
      if (contextId !== undefined && contextId !== holding) speakably(REQUEST_AGENT_SCOPE_MESSAGE)
      contextId = undefined
      visible = (request) =>
        (holding !== undefined && (request.to === holding ||
          (request.from.kind === "context" && request.from.contextId === holding))) ||
        (request.from.kind === "agent" && request.from.sessionId === caller.sessionId)
    } else if (caller.kind === "context") {
      contextId ??= caller.contextId
    }
    const inContext = (request: RequestRecord): boolean =>
      contextId === undefined ||
      request.to === contextId ||
      (request.from.kind === "context" && request.from.contextId === contextId)
    const id = decoded.id as string | undefined
    return {
      requests: document.requests
        .filter((request) => visible(request) && inContext(request) && (id === undefined || request.id === id))
        .map(publicRequest),
    }
  }

  return { open, settle, forget, list }
}
