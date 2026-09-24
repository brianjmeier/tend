/**
 * The rules of a request (§5, SDK-08), as pure transitions over a list.
 *
 * The daemon applies these inside its one writer's commit; the request test
 * kit (`tend/testing`) applies the very same functions to an array. There is
 * one statement of who may open, settle, forget and read, of every bound,
 * and of every refusal's words, so a userland test refuses exactly what the
 * daemon would.
 *
 * Each transition answers the next list, or `undefined` when nothing
 * changes; a refusal throws a speakable `Error`. Nothing here reads `kind`,
 * `input` or `result`: they are carried as JSON under a size bound.
 */

import { decodeTendToolInput } from "./catalogue"
import type { ContextRequest, ContextRequestOutcome, MessageAuthor, RequestListInput } from "./handle"
import { sameJsonPaint, toJsonPaint } from "./json-paint"

/** An input or a result is at most 16 KiB of JSON. */
export const REQUEST_MAX_BODY_BYTES = 16 * 1024
/** A context holds at most this many requests waiting for it. */
export const REQUEST_MAX_PENDING_PER_RECEIVER = 256
/** One sender holds at most this many of the requests waiting for one
 *  context — a quarter of its room, so one sender never fills it for the
 *  others. */
export const REQUEST_MAX_PENDING_PER_SENDER_TO_RECEIVER = 64
/** A sender holds at most this many requests it has not forgotten. */
export const REQUEST_MAX_STANDING_PER_SENDER = 256

export const REQUEST_SETTLED_BY_RECEIVER_MESSAGE =
  "A request is settled by the context it is addressed to, by a session that context holds, or by the person."
export const REQUEST_AGENT_SCOPE_MESSAGE =
  "A session reads the requests of the context that holds it."

export const requestReceiverGoneRefusal = (to: string): string =>
  `Context ${to} is no longer on this daemon.`

export const requestUnroutableMessage = (to: string): string =>
  `No context ${to} on this daemon; a request reaches only contexts this daemon holds.`

/** What a transition needs to know of the world at the commit. */
export type RequestWorld = {
  /** A context record stands for this id. */
  holdsContext(contextId: string): boolean
  /** The context whose board a session stands on right now, if any. */
  holdingContextOf(sessionId: string): string | undefined
  /** Nothing the author could answer as still stands. */
  senderGone(from: MessageAuthor): boolean
}

const fail = (message: string): never => {
  throw new Error(message)
}

const encoder = new TextEncoder()

export const sameAuthor = (left: MessageAuthor, right: MessageAuthor): boolean => {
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
      : "the person"

/** Copy an opaque JSON value as the JSON it travels as, and bound it. */
const carried = (value: unknown, what: string): unknown => {
  const copy = toJsonPaint(value, what)
  const bytes = encoder.encode(JSON.stringify(copy) ?? "null").length
  if (bytes > REQUEST_MAX_BODY_BYTES) {
    fail(`A request's ${what} is at most 16 KiB; this one is ${bytes} bytes.`)
  }
  return copy
}

// ---------------------------------------------------------------------------
// Decoding a call: the catalogue's schema, then JSON and the size bound.
// ---------------------------------------------------------------------------

export type RequestOpenCall = { to: string; kind: string; id: string | undefined; input: unknown }
export type RequestAnswer = { refusal: string } | { result: unknown }

export const decodeRequestOpen = (input: unknown): RequestOpenCall => {
  const decoded = decodeTendToolInput("requests.open", input)
  return {
    to: decoded.to as string,
    kind: decoded.kind as string,
    id: decoded.id as string | undefined,
    input: carried(decoded.input, "input"),
  }
}

export type RequestSettleCall = { id: string; contextId?: string; answer: RequestAnswer }

export const decodeRequestSettle = (input: unknown): RequestSettleCall => {
  const decoded = decodeTendToolInput("requests.settle", input)
  return {
    id: decoded.id as string,
    ...(decoded.contextId === undefined ? {} : { contextId: decoded.contextId as string }),
    answer: Object.hasOwn(decoded, "refusal")
      ? { refusal: decoded.refusal as string }
      : { result: carried(decoded.result, "result") },
  }
}

export const decodeRequestForget = (input: unknown): { id: string } => ({
  id: decodeTendToolInput("requests.forget", input).id as string,
})

export const decodeRequestList = (input: unknown): RequestListInput => {
  const decoded = decodeTendToolInput("requests.list", input ?? {})
  return {
    ...(decoded.contextId === undefined ? {} : { contextId: decoded.contextId as string }),
    ...(decoded.id === undefined ? {} : { id: decoded.id as string }),
  }
}

// ---------------------------------------------------------------------------
// The transitions.
// ---------------------------------------------------------------------------

const find = <T extends ContextRequest>(requests: readonly T[], id: string): T | undefined =>
  requests.find((request) => request.id === id)

/** Open `call` in `from`'s name under `id`. The same sender reopening the
 *  same id with the same receiver, kind and input changes nothing; any
 *  difference is refused, naming what stands, so a caller never mistakes a
 *  request it did not open for its own. */
export const openRequest = <T extends ContextRequest>(
  requests: readonly T[],
  call: RequestOpenCall & { id: string },
  from: MessageAuthor,
  world: RequestWorld,
  make: (request: ContextRequest) => T,
  at: string,
): T[] | undefined => {
  const { id, to, kind } = call
  const standing = find(requests, id)
  if (standing !== undefined) {
    if (!sameAuthor(standing.from, from)) {
      fail(`The request id "${id}" is already taken by another sender; choose another id.`)
    }
    if (standing.to !== to || standing.kind !== kind) {
      fail(`Request "${id}" is a ${standing.kind} request to ${standing.to}, not a ${kind} request to ${to}.`)
    }
    if (!sameJsonPaint(standing.input, call.input)) {
      fail(`Request "${id}" already stands with another input; forget it once it is answered, or open another id.`)
    }
    return undefined
  }
  if (!world.holdsContext(to)) fail(requestUnroutableMessage(to))
  let waiting = 0
  let waitingFromSender = 0
  let standingFromSender = 0
  for (const request of requests) {
    const mine = sameAuthor(request.from, from)
    if (request.to === to && request.outcome.state === "pending") {
      waiting += 1
      if (mine) waitingFromSender += 1
    }
    if (mine) standingFromSender += 1
  }
  if (waiting >= REQUEST_MAX_PENDING_PER_RECEIVER) {
    fail(`Context ${to} already has ${REQUEST_MAX_PENDING_PER_RECEIVER} requests waiting; it must settle some before it takes more.`)
  }
  if (waitingFromSender >= REQUEST_MAX_PENDING_PER_SENDER_TO_RECEIVER) {
    fail(`The sender (${describeAuthor(from)}) already has ${REQUEST_MAX_PENDING_PER_SENDER_TO_RECEIVER} requests waiting for ${to}; wait for answers before asking it more.`)
  }
  if (standingFromSender >= REQUEST_MAX_STANDING_PER_SENDER) {
    fail(`The sender (${describeAuthor(from)}) already holds ${REQUEST_MAX_STANDING_PER_SENDER} requests it has not forgotten; forget the answered ones before opening more.`)
  }
  const request = make({ id, from, to, kind, input: call.input, openedAt: at, outcome: { state: "pending" } })
  return [...requests, request]
}

/** Whether context code `contextId` opened this request. */
export const openedByContext = (request: Pick<ContextRequest, "from">, contextId: string): boolean =>
  request.from.kind === "context" && request.from.contextId === contextId

/** Whether a request is addressed to `contextId` or was opened by it. */
const touches = (request: ContextRequest, contextId: string): boolean =>
  request.to === contextId || openedByContext(request, contextId)

/** Who may answer a request: its receiver's own code, a session its
 *  receiver holds, or the person. */
const mayAnswer = (by: MessageAuthor, request: ContextRequest, world: RequestWorld): boolean =>
  by.kind === "user" ||
  (by.kind === "context" && by.contextId === request.to) ||
  (by.kind === "agent" && world.holdingContextOf(by.sessionId) === request.to)

/** Answer a pending request once. The outcome names who answered it. */
export const settleRequest = <T extends ContextRequest>(
  requests: readonly T[],
  call: RequestSettleCall,
  by: MessageAuthor,
  world: RequestWorld,
  at: string,
): T[] => {
  const { id, answer } = call
  const standing = find(requests, id) ?? fail(`No request "${id}" stands on this daemon.`)
  /* A caller that read the request among one context's names it: an id
     another context chose the same key for is never the one answered. */
  if (call.contextId !== undefined && !touches(standing, call.contextId)) {
    fail(`Request "${id}" is neither addressed to nor opened by ${call.contextId}.`)
  }
  if (!mayAnswer(by, standing, world)) {
    fail(`${REQUEST_SETTLED_BY_RECEIVER_MESSAGE} Request "${id}" is addressed to ${standing.to}.`)
  }
  if (standing.outcome.state !== "pending") {
    fail(`Request "${id}" is already ${standing.outcome.state}; a request is answered once.`)
  }
  const outcome: ContextRequestOutcome = "refusal" in answer
    ? { state: "refused", refusal: answer.refusal, at, by }
    : { state: "settled", result: answer.result, at, by }
  /* A sender that has gone will never collect the answer: the request
     leaves in the same commit that answers it. */
  return world.senderGone(standing.from)
    ? requests.filter((request) => request.id !== id)
    : requests.map((request) => (request.id === id ? { ...request, outcome } : request))
}

/** Drop a request. Its sender forgets it once it is answered; the person
 *  forgets any request, pending or not — the hand that clears a request
 *  nobody will answer. Forgetting an id that stands nowhere changes
 *  nothing. */
export const forgetRequest = <T extends ContextRequest>(
  requests: readonly T[],
  id: string,
  by: MessageAuthor,
): T[] | undefined => {
  const standing = find(requests, id)
  if (standing === undefined) return undefined
  if (by.kind !== "user") {
    if (!sameAuthor(standing.from, by)) {
      fail(`Request "${id}" was opened by another sender; only its sender or the person forgets it.`)
    }
    if (standing.outcome.state === "pending") {
      fail(`Request "${id}" is still pending; forget it once it is settled or refused.`)
    }
  }
  return requests.filter((request) => request.id !== id)
}

/** `ctx.requests`: what still waits for this context, oldest first. */
export const pendingFor = <T extends ContextRequest>(requests: readonly T[], contextId: string): T[] =>
  requests.filter((request) => request.to === contextId && request.outcome.state === "pending")

/** `ctx.asked`: what this context opened, in any state, oldest first. */
export const askedBy = <T extends ContextRequest>(requests: readonly T[], contextId: string): T[] =>
  requests.filter((request) => openedByContext(request, contextId))

/** The requests within the reader's reach, oldest first. The person reads
 *  every one; context code its own by default and any context by name; a
 *  session those of the context that holds it and the ones it opened. */
export const readableRequests = <T extends ContextRequest>(
  requests: readonly T[],
  input: RequestListInput,
  reader: MessageAuthor,
  world: RequestWorld,
): T[] => {
  let contextId = input.contextId
  let visible: (request: T) => boolean = () => true
  if (reader.kind === "agent") {
    const holding = world.holdingContextOf(reader.sessionId)
    if (contextId !== undefined && contextId !== holding) fail(REQUEST_AGENT_SCOPE_MESSAGE)
    contextId = undefined
    visible = (request) =>
      (holding !== undefined && touches(request, holding)) ||
      (request.from.kind === "agent" && request.from.sessionId === reader.sessionId)
  } else if (reader.kind === "context") {
    contextId ??= reader.contextId
  }
  return requests.filter((request) =>
    visible(request) &&
    (contextId === undefined || touches(request, contextId)) &&
    (input.id === undefined || request.id === input.id))
}

/** Keep the list honest as contexts and sessions come and go: refuse what
 *  waits for a receiver that left; drop what a gone sender can no longer
 *  collect. A session that has gone takes every request it opened with it,
 *  pending ones included, so what it asked never holds a receiver's room for
 *  good; a context's pending requests wait for it, since a context comes back
 *  under its id. Undefined when there is nothing to do. */
export const sweptRequests = <T extends ContextRequest>(
  requests: readonly T[],
  world: RequestWorld,
  /** Read only when a refusal is written. */
  at: () => string,
): T[] | undefined => {
  let changed = false
  const kept: T[] = []
  for (const request of requests) {
    let next = request
    if (next.outcome.state === "pending" && !world.holdsContext(next.to)) {
      next = { ...next, outcome: { state: "refused", refusal: requestReceiverGoneRefusal(next.to), at: at() } }
      changed = true
    }
    if (world.senderGone(next.from) && (next.outcome.state !== "pending" || next.from.kind === "agent")) {
      changed = true
      continue
    }
    kept.push(next)
  }
  return changed ? kept : undefined
}
