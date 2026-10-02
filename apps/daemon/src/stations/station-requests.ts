/**
 * Requests (§5): a durable request from one sender to one station on this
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
 * read from input, and so is whoever answers: an outcome names its `by`.
 * The rules — who may open, settle, forget and read, every bound and every
 * refusal's words — are `packages/tend/src/request-rules.ts`, the one
 * statement the request test kit applies too; this owner applies them
 * inside the writer's commit. Tend reads neither `kind` nor `input` nor
 * `result`: they are the sender's and the receiver's to agree on, carried
 * as opaque JSON under a size bound.
 *
 * The receiver learns of a request through its ordinary props — the pending
 * requests addressed to it ride `ctx.requests` on its next run, and a
 * sender's own requests ride `ctx.asked` — so nothing here wakes, schedules
 * or delivers. The one thing this owner does on its own is keep the list
 * honest as stations come and go, at boot and after every commit: when a
 * receiver leaves the document, every request still pending to it is
 * refused in its name; a request whose station sender has gone is dropped
 * once it is no longer pending, and one whose session sender has gone is
 * dropped at once. A receiver that is only failing to load keeps its
 * record, so its requests stay pending.
 *
 * Every bound refuses speakably and nothing is ever dropped to make room.
 */

import type { DaemonScope } from "../runtime/daemon-runtime"
import type { Clock } from "../runtime/timers"
import { report } from "../runtime/report"
import type { RequestRecord, StateDocument } from "../state/state-document"
import type { StateWriter } from "../state/state-writer"
import type { Caller } from "../transport/caller"
import { speakably } from "../../../../packages/protocol/src/errors"
import type {
  StationRequest,
  MessageAuthor,
  RequestListAnswer,
} from "../../../../packages/tend/src/index"
import {
  askedBy,
  decodeRequestForget,
  decodeRequestList,
  decodeRequestOpen,
  decodeRequestSettle,
  forgetRequest,
  openRequest,
  pendingFor,
  readableRequests,
  settleRequest,
  sweptRequests,
  type RequestWorld,
} from "../../../../packages/tend/src/request-rules"

export {
  REQUEST_AGENT_SCOPE_MESSAGE,
  REQUEST_MAX_BODY_BYTES,
  REQUEST_MAX_PENDING_PER_RECEIVER,
  REQUEST_MAX_PENDING_PER_SENDER_TO_RECEIVER,
  REQUEST_MAX_STANDING_PER_SENDER,
  REQUEST_SETTLED_BY_RECEIVER_MESSAGE,
  requestReceiverGoneRefusal,
  requestUnroutableMessage,
} from "../../../../packages/tend/src/request-rules"

export const REQUESTS_SHUTDOWN_MESSAGE =
  "The Tend daemon is stopping; the request was not recorded."

/** A station activation's commit authority, checked inside the commit. */
export type RequestWriteOptions = { assertLive?: () => void }

export type StationRequests = {
  /** Verb: open a request in the caller's name; the same key reopened by
   *  the same sender with the same body answers the request that stands. */
  open(input: unknown, caller: Caller, options?: RequestWriteOptions): Promise<{ id: string }>
  /** Verb: the receiver (or the person) answers a pending request, once. */
  settle(input: unknown, caller: Caller, options?: RequestWriteOptions): Promise<void>
  /** Verb: the sender drops an answered request; the person drops any. */
  forget(input: unknown, caller: Caller, options?: RequestWriteOptions): Promise<void>
  /** Read: whole requests, oldest first, within the caller's reach. */
  list(input: unknown, caller: Caller): Promise<RequestListAnswer>
}

/** The author a caller writes as: a paired phone is the person. */
export const requestAuthorOf = (caller: Caller): MessageAuthor => {
  switch (caller.kind) {
    case "agent": return { kind: "agent", sessionId: caller.sessionId }
    case "station": return { kind: "station", stationId: caller.stationId }
    default: return { kind: "user" }
  }
}

const holdsStation = (document: StateDocument, stationId: string): boolean =>
  document.stations.some((station) => station.id === stationId)

/** The station whose board a session stands on right now, if any. */
const holdingStationOf = (document: StateDocument, sessionId: string): string | undefined =>
  document.stations.find((station) => station.sessions.some((session) => session.id === sessionId))?.id

/** The world as one document says it is. A sender is gone when nothing it
 *  could answer as still stands: its station left the document, or its
 *  session is neither on the board nor archived. The person never goes. */
const worldOf = (document: StateDocument): RequestWorld => ({
  holdsStation: (stationId) => holdsStation(document, stationId),
  holdingStationOf: (sessionId) => holdingStationOf(document, sessionId),
  senderGone: (from) => {
    if (from.kind === "station") return !holdsStation(document, from.stationId)
    if (from.kind === "agent") {
      return holdingStationOf(document, from.sessionId) === undefined &&
        !document.archived.some((entry) => entry.session.id === from.sessionId)
    }
    return false
  },
})

/** The public face of a stored record: the SDK's shape, copied out of the
 *  frozen document so a caller holds values nobody else does. */
export const publicRequest = (record: RequestRecord): StationRequest => ({
  id: record.id,
  from: { ...record.from },
  to: record.to,
  kind: record.kind,
  input: structuredClone(record.input),
  openedAt: record.openedAt,
  outcome: structuredClone(record.outcome),
})

/** `ctx.requests`: what is still waiting for this station, oldest first. */
export const pendingRequestsFor = (document: StateDocument, stationId: string): StationRequest[] =>
  pendingFor(document.requests, stationId).map(publicRequest)

/** `ctx.asked`: what this station opened, in any state, oldest first. */
export const requestsAskedBy = (document: StateDocument, stationId: string): StationRequest[] =>
  askedBy(document.requests, stationId).map(publicRequest)

/** The whole sweep a committed document may need, or undefined. */
const swept = (document: StateDocument, at: () => string): StateDocument | undefined => {
  const requests = sweptRequests(document.requests, worldOf(document), at)
  return requests === undefined ? undefined : { ...document, requests }
}

export const createStationRequests = (options: {
  scope: DaemonScope
  writer: StateWriter
  /** The clock `openedAt` and an outcome's `at` are stamped from. */
  clock: Clock
  /** The key minted for an open that brings none. */
  mintId?: () => string
}): StationRequests => {
  const { writer } = options
  const stamp = (): string => new Date(options.clock.now()).toISOString()
  const mintId = options.mintId ?? (() => `req_${crypto.randomUUID()}`)
  const scope = options.scope.child()

  const assertAccepting = (): void => {
    if (!scope.accepting) speakably(REQUESTS_SHUTDOWN_MESSAGE)
  }

  /* Keep the list honest as stations come and go. The sweep is a commit
     like any other; one that finds nothing to do commits nothing, so its
     own commit never feeds it again. It runs once as this owner starts —
     a daemon that stopped between a departure and its sweep finishes the
     sweep at boot — and after every commit from then on. */
  const sweep = (): void => {
    void writer
      .writeIfChanged((current) => (scope.accepting ? swept(current, stamp) : undefined))
      .catch((error: unknown) => report("[tend] the request list could not be kept:", error))
  }
  let unsubscribe = () => {}
  scope.own(() => unsubscribe())
  unsubscribe = writer.subscribe((document) => {
    if (!scope.accepting || swept(document, () => "") === undefined) return
    sweep()
  })
  sweep()

  /** One verb's commit: refused while stopping, checked against the
   *  activation's authority inside the commit, and written only when the
   *  transition changes the list. */
  const commit = async (
    callOptions: RequestWriteOptions | undefined,
    transition: (document: StateDocument) => RequestRecord[] | undefined,
  ): Promise<void> => {
    assertAccepting()
    await writer.writeIfChanged((document) => {
      assertAccepting()
      callOptions?.assertLive?.()
      const requests = transition(document)
      return requests === undefined ? undefined : { ...document, requests }
    })
  }

  const open: StationRequests["open"] = async (input, caller, callOptions) => {
    const call = decodeRequestOpen(input)
    const id = call.id ?? mintId()
    const from = requestAuthorOf(caller)
    await commit(callOptions, (document) => openRequest(
      document.requests,
      { ...call, id },
      from,
      worldOf(document),
      (request): RequestRecord => ({ ...request, openedRevision: document.revision + 1 }),
      stamp(),
    ))
    return { id }
  }

  const settle: StationRequests["settle"] = async (input, caller, callOptions) => {
    const call = decodeRequestSettle(input)
    const by = requestAuthorOf(caller)
    await commit(callOptions, (document) =>
      settleRequest(document.requests, call, by, worldOf(document), stamp()))
  }

  const forget: StationRequests["forget"] = async (input, caller, callOptions) => {
    const { id } = decodeRequestForget(input)
    const by = requestAuthorOf(caller)
    await commit(callOptions, (document) => forgetRequest(document.requests, id, by))
  }

  const list: StationRequests["list"] = async (input, caller) => {
    const decoded = decodeRequestList(input)
    const document = writer.current()
    return {
      requests: readableRequests(document.requests, decoded, requestAuthorOf(caller), worldOf(document)).map(publicRequest),
    }
  }

  return { open, settle, forget, list }
}
