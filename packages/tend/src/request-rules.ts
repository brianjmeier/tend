
import { decodeTendToolInput } from "./catalogue"
import type { StationRequest, StationRequestOutcome, MessageAuthor, RequestListInput } from "./handle"
import { sameJsonPaint, toJsonPaint } from "./json-paint"

export const REQUEST_MAX_BODY_BYTES = 16 * 1024
export const REQUEST_MAX_PENDING_PER_RECEIVER = 256
export const REQUEST_MAX_PENDING_PER_SENDER_TO_RECEIVER = 64
export const REQUEST_MAX_STANDING_PER_SENDER = 256

export const REQUEST_SETTLED_BY_RECEIVER_MESSAGE =
  "A request is settled by the station it is addressed to, by a session that station holds, or by the person."
export const REQUEST_PROGRESS_BY_RECEIVER_MESSAGE =
  "A request's progress is updated by the station it is addressed to or by a session that station holds."
export const REQUEST_AGENT_SCOPE_MESSAGE =
  "A session reads the requests of the station that holds it."

export const requestReceiverGoneRefusal = (to: string): string =>
  `Station ${to} is no longer on this daemon.`

export const requestUnroutableMessage = (to: string): string =>
  `No station ${to} on this daemon; a request reaches only stations this daemon holds.`

export type RequestWorld = {
  holdsStation(stationId: string): boolean
  holdingStationOf(sessionId: string): string | undefined
  senderGone(from: MessageAuthor): boolean
}

const fail = (message: string): never => {
  throw new Error(message)
}

const encoder = new TextEncoder()

export const sameAuthor = (left: MessageAuthor, right: MessageAuthor): boolean => {
  if (left.kind !== right.kind) return false
  if (left.kind === "agent") return left.sessionId === (right as { sessionId: string }).sessionId
  if (left.kind === "station") return left.stationId === (right as { stationId: string }).stationId
  return true
}

const describeAuthor = (author: MessageAuthor): string =>
  author.kind === "agent"
    ? `session ${author.sessionId}`
    : author.kind === "station"
      ? `station ${author.stationId}`
      : "the person"

const carried = (value: unknown, what: string): unknown => {
  const copy = toJsonPaint(value, what)
  const bytes = encoder.encode(JSON.stringify(copy) ?? "null").length
  if (bytes > REQUEST_MAX_BODY_BYTES) {
    fail(`A request's ${what} is at most 16 KiB; this one is ${bytes} bytes.`)
  }
  return copy
}


export type RequestOpenCall = { to: string; kind: string; id: string | undefined; input: unknown }
export type RequestAnswer = { refusal: string } | { result: unknown }

export const CARRY_CONFLICT_REQUEST_KIND = "carry-conflict"

export const CARRY_CONFLICT_INPUT_MESSAGE =
  "A carry-conflict request's input is { slot, files: [{ path, carried, onMachine }] }: a slot name, and for each file its path and the two sha256 digests, each null when that side has no file."

export type CarryConflictFile = { readonly path: string; readonly carried: string | null; readonly onMachine: string | null }
export type CarryConflictInput = { readonly slot: string; readonly files: readonly CarryConflictFile[] }

const isDigestOrAbsent = (value: unknown): boolean =>
  value === null || (typeof value === "string" && /^[0-9a-f]{64}$/.test(value))

const hasOnlyKeys = (value: object, keys: readonly string[]): boolean =>
  Object.keys(value).length === keys.length && keys.every((key) => Object.hasOwn(value, key))

const isCarryConflictFile = (value: unknown): value is CarryConflictFile =>
  typeof value === "object" && value !== null && !Array.isArray(value) &&
  hasOnlyKeys(value, ["path", "carried", "onMachine"]) &&
  typeof (value as CarryConflictFile).path === "string" && (value as CarryConflictFile).path.length > 0 &&
  isDigestOrAbsent((value as CarryConflictFile).carried) && isDigestOrAbsent((value as CarryConflictFile).onMachine) &&
  (value as CarryConflictFile).carried !== (value as CarryConflictFile).onMachine

export const isCarryConflictInput = (value: unknown): value is CarryConflictInput =>
  typeof value === "object" && value !== null && !Array.isArray(value) &&
  hasOnlyKeys(value, ["slot", "files"]) &&
  typeof (value as CarryConflictInput).slot === "string" && (value as CarryConflictInput).slot.length > 0 &&
  Array.isArray((value as CarryConflictInput).files) && (value as CarryConflictInput).files.length > 0 &&
  (value as CarryConflictInput).files.every(isCarryConflictFile)

const admittedInput = (kind: string, input: unknown): unknown => {
  if (kind === CARRY_CONFLICT_REQUEST_KIND && !isCarryConflictInput(input)) fail(CARRY_CONFLICT_INPUT_MESSAGE)
  return input
}

export const decodeRequestOpen = (input: unknown): RequestOpenCall => {
  const decoded = decodeTendToolInput("requests.open", input)
  const kind = decoded.kind as string
  return {
    to: decoded.to as string,
    kind,
    id: decoded.id as string | undefined,
    input: admittedInput(kind, carried(decoded.input, "input")),
  }
}

export type RequestSettleCall = { id: string; stationId?: string; answer: RequestAnswer }
export type RequestProgressCall = { id: string; note: string | null }

export const decodeRequestSettle = (input: unknown): RequestSettleCall => {
  const decoded = decodeTendToolInput("requests.settle", input)
  return {
    id: decoded.id as string,
    ...(decoded.stationId === undefined ? {} : { stationId: decoded.stationId as string }),
    answer: Object.hasOwn(decoded, "refusal")
      ? { refusal: decoded.refusal as string }
      : { result: carried(decoded.result, "result") },
  }
}

export const decodeRequestProgress = (input: unknown): RequestProgressCall => {
  const decoded = decodeTendToolInput("requests.progress", input)
  return { id: decoded.id as string, note: decoded.note as string | null }
}

export const decodeRequestForget = (input: unknown): { id: string } => ({
  id: decodeTendToolInput("requests.forget", input).id as string,
})

export const decodeRequestList = (input: unknown): RequestListInput => {
  const decoded = decodeTendToolInput("requests.list", input ?? {})
  return {
    ...(decoded.stationId === undefined ? {} : { stationId: decoded.stationId as string }),
    ...(decoded.id === undefined ? {} : { id: decoded.id as string }),
  }
}


const find = <T extends StationRequest>(requests: readonly T[], id: string): T | undefined =>
  requests.find((request) => request.id === id)

export const openRequest = <T extends StationRequest>(
  requests: readonly T[],
  call: RequestOpenCall & { id: string },
  from: MessageAuthor,
  world: RequestWorld,
  make: (request: StationRequest) => T,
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
  if (!world.holdsStation(to)) fail(requestUnroutableMessage(to))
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
    fail(`Station ${to} already has ${REQUEST_MAX_PENDING_PER_RECEIVER} requests waiting; it must settle some before it takes more.`)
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

export const openedByStation = (request: Pick<StationRequest, "from">, stationId: string): boolean =>
  request.from.kind === "station" && request.from.stationId === stationId

const touches = (request: StationRequest, stationId: string): boolean =>
  request.to === stationId || openedByStation(request, stationId)

const isReceiver = (by: MessageAuthor, request: StationRequest, world: RequestWorld): boolean =>
  (by.kind === "station" && by.stationId === request.to) ||
  (by.kind === "agent" && world.holdingStationOf(by.sessionId) === request.to)

const mayAnswer = (by: MessageAuthor, request: StationRequest, world: RequestWorld): boolean =>
  by.kind === "user" || isReceiver(by, request, world)

export const settleRequest = <T extends StationRequest>(
  requests: readonly T[],
  call: RequestSettleCall,
  by: MessageAuthor,
  world: RequestWorld,
  at: string,
): T[] => {
  const { id, answer } = call
  const standing = find(requests, id) ?? fail(`No request "${id}" stands on this daemon.`)
  if (call.stationId !== undefined && !touches(standing, call.stationId)) {
    fail(`Request "${id}" is neither addressed to nor opened by ${call.stationId}.`)
  }
  if (!mayAnswer(by, standing, world)) {
    fail(`${REQUEST_SETTLED_BY_RECEIVER_MESSAGE} Request "${id}" is addressed to ${standing.to}.`)
  }
  if (standing.outcome.state !== "pending") {
    fail(`Request "${id}" is already ${standing.outcome.state}; a request is answered once.`)
  }
  const outcome: StationRequestOutcome = "refusal" in answer
    ? { state: "refused", refusal: answer.refusal, at, by }
    : { state: "settled", result: answer.result, at, by }
  return world.senderGone(standing.from)
    ? requests.filter((request) => request.id !== id)
    : requests.map((request) => (request.id === id ? { ...request, outcome } : request))
}

export const progressRequest = <T extends StationRequest>(
  requests: readonly T[],
  call: RequestProgressCall,
  by: MessageAuthor,
  world: RequestWorld,
): T[] | undefined => {
  const standing = find(requests, call.id) ?? fail(`No request "${call.id}" stands on this daemon.`)
  if (!isReceiver(by, standing, world)) {
    fail(`${REQUEST_PROGRESS_BY_RECEIVER_MESSAGE} Request "${call.id}" is addressed to ${standing.to}.`)
  }
  const { outcome } = standing
  if (outcome.state !== "pending") return fail(`Request "${call.id}" is already ${outcome.state}; progress belongs to pending requests.`)
  if (outcome.progress === (call.note ?? undefined)) return undefined
  const progressed: StationRequestOutcome = call.note === null ? { state: "pending" } : { state: "pending", progress: call.note }
  return requests.map((request) => (request.id === call.id ? { ...request, outcome: progressed } : request))
}

export const forgetRequest = <T extends StationRequest>(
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

export const pendingFor = <T extends StationRequest>(requests: readonly T[], stationId: string): T[] =>
  requests.filter((request) => request.to === stationId && request.outcome.state === "pending")

export const askedBy = <T extends StationRequest>(requests: readonly T[], stationId: string): T[] =>
  requests.filter((request) => openedByStation(request, stationId))

export const readableRequests = <T extends StationRequest>(
  requests: readonly T[],
  input: RequestListInput,
  reader: MessageAuthor,
  world: RequestWorld,
): T[] => {
  let stationId = input.stationId
  let visible: (request: T) => boolean = () => true
  if (reader.kind === "agent") {
    const holding = world.holdingStationOf(reader.sessionId)
    if (stationId !== undefined && stationId !== holding) fail(REQUEST_AGENT_SCOPE_MESSAGE)
    stationId = undefined
    visible = (request) =>
      (holding !== undefined && touches(request, holding)) ||
      (request.from.kind === "agent" && request.from.sessionId === reader.sessionId)
  } else if (reader.kind === "station") {
    stationId ??= reader.stationId
  }
  return requests.filter((request) =>
    visible(request) &&
    (stationId === undefined || touches(request, stationId)) &&
    (input.id === undefined || request.id === input.id))
}

export const sweptRequests = <T extends StationRequest>(
  requests: readonly T[],
  world: RequestWorld,
  at: () => string,
): T[] | undefined => {
  let changed = false
  const kept: T[] = []
  for (const request of requests) {
    let next = request
    if (next.outcome.state === "pending" && !world.holdsStation(next.to)) {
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
