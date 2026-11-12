
import type { DaemonScope } from "../runtime/daemon-runtime"
import type { Clock } from "../runtime/timers"
import { report } from "../runtime/report"
import type { RequestRecord, StateDocument } from "../state/state-document"
import { tendyIn } from "../state/tendies"
import type { StateWriter } from "../state/state-writer"
import type { Caller } from "../transport/caller"
import { speakably } from "../../../../packages/protocol/src/errors"
import type {
  StationRequest,
  MessageAuthor,
  RequestListAnswer,
} from "../../../../packages/tend/src/index"
import { archivedEntryOf } from "../state/archive-index"
import {
  askedBy,
  decodeRequestForget,
  decodeRequestList,
  decodeRequestOpen,
  decodeRequestProgress,
  decodeRequestSettle,
  forgetRequest,
  openRequest,
  pendingFor,
  progressRequest,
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
  REQUEST_PROGRESS_BY_RECEIVER_MESSAGE,
  REQUEST_SETTLED_BY_RECEIVER_MESSAGE,
  requestReceiverGoneRefusal,
  requestUnroutableMessage,
} from "../../../../packages/tend/src/request-rules"

export const REQUESTS_SHUTDOWN_MESSAGE =
  "The Tend daemon is stopping; the request was not recorded."

export type RequestWriteOptions = { assertLive?: () => void }

export type StationRequests = {
  open(input: unknown, caller: Caller, options?: RequestWriteOptions): Promise<{ id: string }>
  progress(input: unknown, caller: Caller, options?: RequestWriteOptions): Promise<void>
  settle(input: unknown, caller: Caller, options?: RequestWriteOptions): Promise<void>
  forget(input: unknown, caller: Caller, options?: RequestWriteOptions): Promise<void>
  list(input: unknown, caller: Caller): Promise<RequestListAnswer>
}

export const requestAuthorOf = (caller: Caller): MessageAuthor => {
  switch (caller.kind) {
    case "agent": return { kind: "agent", sessionId: caller.sessionId }
    case "station": return { kind: "station", stationId: caller.stationId }
    default: return { kind: "user" }
  }
}

const callerWords = (caller: Caller): string | null => {
  switch (caller.kind) {
    case "station": return `station "${caller.stationId}"`
    case "agent": return `session "${caller.sessionId}"`
    default: return null
  }
}

const decodedFrom = <T>(caller: Caller, decode: () => T): T => {
  try {
    return decode()
  } catch (error) {
    const words = callerWords(caller)
    if (words !== null && error instanceof Error) error.message = `From ${words}: ${error.message}`
    throw error
  }
}

const holdsStation = (document: StateDocument, stationId: string): boolean =>
  document.stations.some((station) => station.id === stationId)

const worldOf = (document: StateDocument): RequestWorld => ({
  holdsStation: (stationId) => holdsStation(document, stationId),
  holdingStationOf: (sessionId) => tendyIn(document, sessionId)?.stationId,
  senderGone: (from) => {
    if (from.kind === "station") return !holdsStation(document, from.stationId)
    if (from.kind === "agent") {
      return tendyIn(document, from.sessionId) === undefined &&
        archivedEntryOf(document, from.sessionId) === undefined
    }
    return false
  },
})

export const publicRequest = (record: RequestRecord): StationRequest => ({
  id: record.id,
  from: { ...record.from },
  to: record.to,
  kind: record.kind,
  input: structuredClone(record.input),
  openedAt: record.openedAt,
  outcome: structuredClone(record.outcome),
})

export const pendingRequestsFor = (document: StateDocument, stationId: string): StationRequest[] =>
  pendingFor(document.requests, stationId).map(publicRequest)

export const requestsAskedBy = (document: StateDocument, stationId: string): StationRequest[] =>
  askedBy(document.requests, stationId).map(publicRequest)

const swept = (document: StateDocument, at: () => string): StateDocument | undefined => {
  const requests = sweptRequests(document.requests, worldOf(document), at)
  return requests === undefined ? undefined : { ...document, requests }
}

export const createStationRequests = (options: {
  scope: DaemonScope
  writer: StateWriter
  clock: Pick<Clock, "now">
  mintId: () => string
}): StationRequests => {
  const { writer } = options
  const stamp = (): string => new Date(options.clock.now()).toISOString()
  const mintId = options.mintId
  const scope = options.scope.child()

  const assertAccepting = (): void => {
    if (!scope.accepting) speakably(REQUESTS_SHUTDOWN_MESSAGE)
  }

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

  const progress: StationRequests["progress"] = async (input, caller, callOptions) => {
    const call = decodedFrom(caller, () => decodeRequestProgress(input))
    const by = requestAuthorOf(caller)
    await commit(callOptions, (document) => progressRequest(document.requests, call, by, worldOf(document)))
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

  return { open, progress, settle, forget, list }
}
