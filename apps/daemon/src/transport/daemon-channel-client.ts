import { decodeGardens, decodeHomeGarden, decodeRoles } from "../../../../packages/protocol/src/garden-tree"
import { decodeGardenBoard } from "../../../../packages/protocol/src/garden-board"
import { decodeSessionRevealed } from "../../../../packages/protocol/src/session-reveal"
import { MACHINE_SEAL_BINDING_PATH, MACHINE_SEAL_BINDING_MAX_BYTES, decodeMachineSealBinding, decodeMachineSealBindingRequest, type MachineSealBindingRequest, type MachineSealBinding } from "../machines/machine-endpoint"
import { MACHINE_GRANT_PATH, decodeMachineGrantProjection, machineGrantDigest, type MachineGrantProjection, type MachineGrantReceipt } from "../machines/machine-device-grants"
import { STREAM_OBJECT_ACCEPT, STREAM_INPUT_MAX_BYTES, isStreamObjectContentType } from "../../../../packages/protocol/src/stream-objects"

import type { DaemonScope } from "../runtime/daemon-runtime"
import { withDeadline } from "../runtime/deadline"
import type { Timers } from "../runtime/timers"
import type { ConnectionFailureReason } from "../../../../packages/protocol/src/connection-state"
import { messageOf } from "../../../../packages/protocol/src/errors"
import { decodeMachineFailure, ForwardNotListening, isMachineUnavailable, MachineUnavailable } from "../machines/machine-failures"
import { relateBuilds } from "../../../../packages/protocol/src/build-version"
import { BOARDS_MAX_PER_STATION, BOARDS_MAX_PER_SESSION, decodeBoards } from "../../../../packages/boards/src/board-geometry"
import { decodeBoardViewers } from "../../../../packages/boards/src/board-hands"
import {
  decodeStationActions,
  SESSION_DESK_MAX_BYTES,
  type WireStation,
  type WireSession,
  type WireSnapshot,
} from "../state/state-document"
import {
  STATION_AGENT_FACE_KEYS,
  CONVERSATION_PROGRAM_FACE_KEYS,
  CONVERSATION_SUMMARY_OPTIONAL_KEYS,
  CONVERSATION_SUMMARY_REQUIRED_KEYS,
  decodeArtifactGeneration,
  GLANCE_LINE_MAX,
  hasExactKeys,
  isBuildIdentity,
  isConversationStatus,
  isSummaryStatusConsistent,
  isFrameKind,
  isRecord,
  TEND_BUILD_ID,
  isIsoStamp,
} from "../../../../packages/protocol/src/wire-vocabulary"
import { decodeAgentModel, decodeAgentWait, decodeMemoryHold, decodeMovedFor, decodeTurnEnd, decodeDeclaredAgent, decodeLaunchPreview, decodeConversationAsk, decodeProgramFace, decodeRequestCounts, decodeChecker, decodeSessionRefs, decoderWith } from "../../../../packages/protocol/src/decode"
import { createStreamEnvelopeReader, STREAM_ENVELOPE_KEYS } from "../../../../packages/protocol/src/stream-envelope"
import { createStreamObjectConsumer, decodeStreamObjectText, STREAM_BOARD_MAX_BYTES, STREAM_OBJECT_CONTENT_TYPE, StreamObjectError, type StreamObjectBudget } from "../../../../packages/protocol/src/stream-objects"
import { decodeConversationReadFailure } from "../../../../packages/protocol/src/conversation-pages"
import { decodeStationRefusal, StationLoadPending } from "../../../../packages/protocol/src/station-refusals"
import { decodeSessionRefusal } from "../../../../packages/protocol/src/session-refusals"
import { decodeIdentityRevisionMoved } from "../../../../packages/protocol/src/identity-revision-wire"
import {
  encodeForwardedAgent,
  isForwardedAgentProcedure,
  type ForwardedAgent,
} from "./daemon-forwarded-agent"
import { reporterOf, type Report } from "../runtime/report"
import { decodeAskCounts } from "../../../../packages/protocol/src/session-ask"
import { STATION_ID } from "../../../../packages/protocol/src/wire-vocabulary"
import { retriesAcrossDeadline, retriesAcrossReconnect } from "./rpc-reads"

type UnixFetch = (
  input: string | URL | Request,
  init: RequestInit & { readonly unix: string; readonly timeout: false },
) => Promise<Response>

const grantReceiptOf = (value: unknown): MachineGrantReceipt | undefined =>
  isRecord(value) && Object.keys(value).sort().join(",") === "digest,revision,version" && value.version === 1 &&
  Number.isSafeInteger(value.revision) && (value.revision as number) >= 0 &&
  typeof value.digest === "string" && /^[0-9a-f]{64}$/.test(value.digest)
    ? { version: 1, revision: value.revision as number, digest: value.digest }
    : undefined

export type DaemonChannelClient = {
  registerPublicationOwner?(input: { readonly version: 1; readonly ownerId: string; readonly machineId: string; readonly credential: string }, options?: { readonly signal?: AbortSignal }): Promise<{ readonly version: 1; readonly ownerId: string; readonly machineId: string }>
  readMachineSealBinding?(input: MachineSealBindingRequest, options?: { readonly signal?: AbortSignal }): Promise<MachineSealBinding>
  replaceMachineGrants?(projection: MachineGrantProjection, homeToken: string, options?: { readonly signal?: AbortSignal }): Promise<MachineGrantReceipt>
  readMachineGrantStatus?(homeToken: string, options?: { readonly signal?: AbortSignal }): Promise<MachineGrantReceipt>
  rpc(
    name: string,
    input: Record<string, unknown>,
    options?: {
      readonly signal?: AbortSignal
      readonly deadlineMs?: number
      readonly forwardedAgent?: ForwardedAgent
      readonly publicationCredential?: string
      readonly maximumResponseBytes?: number
      readonly lane?: "bulk"
    },
  ): Promise<unknown>
  view(
    stationId: string,
    fingerprint: string,
    options?: { readonly signal?: AbortSignal },
  ): Promise<string>
  openConversationStream(
    sessionId: string,
    scope: DaemonScope,
  ): Promise<ReadableStream<Uint8Array>>
  ping(options?: { readonly signal?: AbortSignal }): Promise<boolean>
  readSnapshots(handlers: {
    readonly onOpen: (identity: {
      daemonInstanceId: string
      streamId: string
    }) => void
    readonly onSnapshot: (snapshot: WireSnapshot) => void | Promise<void>
    readonly onClosed: (reason?: "backpressure") => void
    readonly signal?: AbortSignal
  }): Promise<void>
}

class ProtocolRefusal extends Error {}
class BuildSkewRefusal extends ProtocolRefusal {}

export class DaemonStreamCleanupError extends Error {}

const NOTHING_LISTENING = new Set(["FailedToOpenSocket", "ENOENT", "ECONNREFUSED"])
const nothingListening = (error: unknown): boolean =>
  typeof error === "object" && error !== null && "code" in error && NOTHING_LISTENING.has(String(error.code))

const refuse: (message?: string) => never = (message = "refused") => {
  throw new ProtocolRefusal(message)
}

const decode = decoderWith(refuse)
const expectString = (value: unknown): string => decode.expectString(value, "value")
const expectBoolean = (value: unknown): boolean => decode.expectBoolean(value, "value")
const expectRevision = (value: unknown): number => decode.expectNonNegativeInteger(value, "revision")
const exact = (value: unknown, keys: readonly string[]): Record<string, unknown> =>
  decode.expectExactRecord(value, keys, "value")

const decodeConversation = (
  value: unknown,
): NonNullable<WireSession["conversation"]> => {
  if (!isRecord(value)) refuse()
  const required = ["program", "asks", ...CONVERSATION_SUMMARY_REQUIRED_KEYS]
  const optional: readonly string[] = [
    ...CONVERSATION_SUMMARY_OPTIONAL_KEYS,
    ...CONVERSATION_PROGRAM_FACE_KEYS,
    "boards",
    "boardViewers",
    "interruptedTurn",
    "released",
    "pinned",
  ]
  for (const key of Object.keys(value)) {
    if (!required.includes(key) && !optional.includes(key)) refuse()
  }
  for (const key of required) {
    if (!Object.hasOwn(value, key)) refuse()
  }
  if (!isConversationStatus(value.status)) refuse()
  const summary: NonNullable<WireSession["conversation"]> = {
    program: expectString(value.program),
    ...decodeProgramFace(value, "conversation", refuse),
    status: value.status,
    revision: expectRevision(value.revision),
    epoch: expectRevision(value.epoch),
    pendingRequests: expectRevision(value.pendingRequests),
    asks: decodeAskCounts(value.asks, "asks", refuse),
  }
  if (Object.hasOwn(value, "model")) {
    summary.model = expectString(value.model)
  }
  if (Object.hasOwn(value, "thinkingLevel")) {
    summary.thinkingLevel = expectString(value.thinkingLevel)
  }
  if (Object.hasOwn(value, "contextPercent")) {
    const percent = expectRevision(value.contextPercent)
    if (percent > 100) refuse()
    summary.contextPercent = percent
  }
  if (Object.hasOwn(value, "backgroundTasks")) {
    summary.backgroundTasks = expectRevision(value.backgroundTasks)
  }
  if (Object.hasOwn(value, "statusLine")) {
    const statusLine = expectString(value.statusLine)
    if (statusLine.length > GLANCE_LINE_MAX) refuse()
    summary.statusLine = statusLine
  }
  if (Object.hasOwn(value, "question")) {
    const question = expectString(value.question)
    if (question.length > GLANCE_LINE_MAX) refuse()
    summary.question = question
  }
  if (Object.hasOwn(value, "ask")) {
    summary.ask = decodeConversationAsk(value.ask, "ask", refuse)
  }
  if (Object.hasOwn(value, "waitingForAgent")) {
    summary.waitingForAgent = decodeAgentWait(value.waitingForAgent, "waitingForAgent", refuse)
  }
  if (Object.hasOwn(value, "waitingForMemory")) {
    summary.waitingForMemory = decodeMemoryHold(value.waitingForMemory, "waitingForMemory", refuse)
  }
  if (Object.hasOwn(value, "movedFor")) {
    summary.movedFor = decodeMovedFor(value.movedFor, "movedFor", refuse)
  }
  if (Object.hasOwn(value, "turnEnd")) {
    summary.turnEnd = decodeTurnEnd(value.turnEnd, "turnEnd", refuse)
  }
  if (Object.hasOwn(value, "interruptedTurn")) {
    const interruption = exact(value.interruptedTurn, ["kind", "epoch", "observedAt"])
    if (interruption.kind !== "shutdown" && interruption.kind !== "lost-host") refuse()
    summary.interruptedTurn = {
      kind: interruption.kind,
      epoch: expectRevision(interruption.epoch),
      observedAt: expectStamp(interruption.observedAt),
    }
  }
  if (Object.hasOwn(value, "released")) {
    if (value.released !== true) refuse()
    summary.released = true
  }
  if (Object.hasOwn(value, "pinned")) {
    const pinned = exact(value.pinned, ["ladder"])
    const ladder = expectString(pinned.ladder)
    if (ladder === "") refuse()
    summary.pinned = { ladder }
  }
  if (!isSummaryStatusConsistent(summary.status, summary.pendingRequests)) refuse()
  if (Object.hasOwn(value, "boards")) {
    summary.boards = decodeBoards(value.boards, "boards", () => refuse(), BOARDS_MAX_PER_SESSION)
  }
  if (Object.hasOwn(value, "boardViewers")) {
    summary.boardViewers = decodeBoardViewers(value.boardViewers, "boardViewers", () => refuse())
  }
  return summary
}

const SESSION_KEYS = [
  "id",
  "callsign",
  "identityRevision",
  "displayName",
  "alive",
  "machine",
  "terminal",
  "mail",
  "card",
  "board",
] as const

const decodeSession = (value: unknown): WireSession => {
  if (!isRecord(value)) refuse()
  const optional = ["conversation", "createdAt", "lastActiveAt", "lastPromptAt", "inputRevision", "parentId", "desk", "reveal", "subtitle", "refs", "unlisted"].filter((key) =>
    Object.hasOwn(value, key),
  )
  const record = exact(value, [...SESSION_KEYS, ...optional])
  const card = exact(record.card, ["station", "agent"])
  const mail = exact(record.mail, ["revision", "count"])
  return {
    id: expectString(record.id),
    callsign: expectString(record.callsign),
    ...(Object.hasOwn(record, "inputRevision") ? { inputRevision: expectRevision(record.inputRevision) } : {}),
    identityRevision: expectRevision(record.identityRevision),
    displayName: expectString(record.displayName),
    ...(Object.hasOwn(record, "subtitle") ? { subtitle: expectString(record.subtitle) } : {}),
    ...(Object.hasOwn(record, "refs") ? { refs: decodeSessionRefs(record.refs, "refs", refuse) } : {}),
    alive: expectBoolean(record.alive),
    machine: expectString(record.machine),
    terminal: expectString(record.terminal),
    mail: {
      revision: expectRevision(mail.revision),
      count: expectRevision(mail.count),
    },
    card: { station: card.station, agent: card.agent },
    ...(Object.hasOwn(record, "conversation")
      ? { conversation: decodeConversation(record.conversation) }
      : {}),
    ...(Object.hasOwn(record, "createdAt") ? { createdAt: expectStamp(record.createdAt) } : {}),
    ...(Object.hasOwn(record, "lastActiveAt") ? { lastActiveAt: expectStamp(record.lastActiveAt) } : {}),
    ...(Object.hasOwn(record, "lastPromptAt") ? { lastPromptAt: expectStamp(record.lastPromptAt) } : {}),
    ...(Object.hasOwn(record, "parentId") ? { parentId: expectString(record.parentId) } : {}),
    ...(Object.hasOwn(record, "desk") ? { desk: expectRemoteDesk(record.desk) } : {}),
    ...(Object.hasOwn(record, "reveal") ? { reveal: decodeSessionRevealed(record.reveal, "reveal", refuse) } : {}),
    ...(Object.hasOwn(record, "unlisted") ? { unlisted: decode.expectTrue(record.unlisted, "unlisted") } : {}),
    board: decodeGardenBoard(record.board, "board", () => refuse()),
  }
}

const expectRemoteDesk = (value: unknown): string => {
  const desk = expectString(value)
  if (desk.length > SESSION_DESK_MAX_BYTES) refuse()
  return desk
}

const expectStamp = (value: unknown): string => {
  const stamp = expectString(value)
  if (!isIsoStamp(stamp)) refuse()
  return stamp
}

const decodeDefaults = (value: unknown): WireStation["defaults"] => {
  if (!isRecord(value)) refuse()
  for (const key of Object.keys(value)) {
    if (key !== "model") refuse()
  }
  if (!Object.hasOwn(value, "model")) return {}
  return { model: decodeAgentModel(value.model, "defaults.model", () => refuse()) }
}

const STATION_REQUIRED_KEYS = [
  "id",
  "title",
  "updatedRevision",
  "draw",
  "view",
  "sessions",
  "frame",
  "childRoles",
] as const

const decodeStation = (value: unknown): WireStation => {
  if (!isRecord(value)) refuse()
  const record = value
  for (const key of Object.keys(record)) {
    if (
      !(STATION_REQUIRED_KEYS as readonly string[]).includes(key) &&
      key !== "defaults" &&
      key !== "boards" &&
      key !== "icon" &&
      key !== "actions" &&
      key !== "actionsFingerprint" &&
      key !== "agent" &&
      !(STATION_AGENT_FACE_KEYS as readonly string[]).includes(key) &&
      key !== "launchPreview" &&
      key !== "ownerSessionId" &&
      key !== "requests" &&
      key !== "checker"
    ) {
      refuse()
    }
  }
  for (const key of STATION_REQUIRED_KEYS) {
    if (!Object.hasOwn(record, key)) refuse()
  }
  let view: WireStation["view"] = null
  if (record.view !== null) {
    const candidate = exact(record.view, ["href", "fingerprint"])
    view = {
      href: expectString(candidate.href),
      fingerprint: expectString(candidate.fingerprint),
    }
  }
  let frame: WireStation["frame"] = null
  if (record.frame !== null) {
    const candidate = exact(record.frame, ["kind", "detail"])
    if (!isFrameKind(candidate.kind)) refuse()
    frame = {
      kind: candidate.kind,
      detail: expectString(candidate.detail),
    }
  }
  if (!Array.isArray(record.sessions)) refuse()
  return {
    ...(Object.hasOwn(record, "defaults")
      ? { defaults: decodeDefaults(record.defaults) }
      : {}),
    ...(Object.hasOwn(record, "boards")
      ? { boards: decodeBoards(record.boards, "station.boards", () => refuse(), BOARDS_MAX_PER_STATION) }
      : {}),
    ...(Object.hasOwn(record, "icon") ? { icon: expectString(record.icon) } : {}),
    ...(Object.hasOwn(record, "actions") ? { actions: decodeActions(record.actions) } : {}),
    ...(Object.hasOwn(record, "actionsFingerprint") ? { actionsFingerprint: expectString(record.actionsFingerprint) } : {}),
    ...decodeDeclaredAgent(record, "station", refuse),
    ...(Object.hasOwn(record, "launchPreview") ? { launchPreview: decodeLaunchPreview(record.launchPreview, "station.launchPreview", refuse) } : {}),
    ...(Object.hasOwn(record, "ownerSessionId") ? { ownerSessionId: expectString(record.ownerSessionId) } : {}),
    ...(Object.hasOwn(record, "requests") ? { requests: decodeRequestCounts(record.requests, "station.requests", () => refuse()) } : {}),
    ...(Object.hasOwn(record, "checker") ? { checker: decodeChecker(record.checker, "station.checker", () => refuse()) } : {}),
    id: expectString(record.id),
    title: expectString(record.title),
    updatedRevision: expectRevision(record.updatedRevision),
    draw: record.draw,
    view,
    childRoles: decodeRoles(record.childRoles, "childRoles", () => refuse()),
    sessions: record.sessions.map(decodeSession),
    frame,
  }
}

const decodeActions = (value: unknown): WireStation["actions"] => {
  try {
    return decodeStationActions(value, "station.actions")
  } catch {
    refuse()
  }
}

export const decodeSnapshot = (value: unknown): WireSnapshot => {
  if (!isRecord(value)) refuse()
  const { inbox: _retiredInbox, composer: _composer, ...envelope } = value
  const record = exact(envelope, ["revision", "homeGarden", "gardens", "stations"])
  if (
    !Number.isSafeInteger(record.revision) ||
    (record.revision as number) < 0 ||
    !Array.isArray(record.stations)
  ) {
    refuse()
  }
  return {
    revision: record.revision as number,
    homeGarden: decodeHomeGarden(record.homeGarden, "homeGarden", () => refuse()),
    gardens: decodeGardens(record.gardens, "gardens", () => refuse()),
    stations: record.stations.map(decodeStation),
  }
}

const contentType = (response: Response): string =>
  response.headers.get("content-type")?.split(";", 1)[0]?.trim() ?? ""

const namePattern = /^[A-Za-z0-9][A-Za-z0-9._-]{0,254}$/
const sessionPattern = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/
const fingerprintPattern = /^[A-Za-z0-9][A-Za-z0-9._+-]{0,127}$/
const DAEMON_REQUEST_TIMEOUT_MS = 5_000
const HOST_ACTIVATION_TIMEOUT_MS = 5 * 60_000
const INDEPENDENT_DEADLINES_TO_PROBE = 3
const BULK_DEADLINES_TO_PROBE = 2
const RETIRE_WINDOW_MS = 30_000
const RECONNECT_POLL_MS = 250
const IDLE_READ_TIMEOUT_MS = 5 * 60_000
export const BULK_TRANSFER_BYTES = 256 * 1024
const INTERLEAVE_CHUNK_BYTES = 64 * 1024
const HEALTH_PATH = "/v1/health"

class ChannelDeadline extends Error {
  constructor(readonly startedAt: number) {
    super("the channel request timed out")
  }
}
const deadlineOf = (signal: AbortSignal | null | undefined): ChannelDeadline | undefined =>
  signal?.aborted === true && signal.reason instanceof ChannelDeadline ? signal.reason : undefined

export type ForwardTransport = {
  snapshot(): number
  report(generation: number): void
  failure(): ConnectionFailureReason | undefined
  restoreForward(generation: number): Promise<boolean>
}

type DaemonChannelOptions = {
  readonly socketPath: string
  readonly machineId: string
  readonly fetch?: UnixFetch
  readonly streamObjectBudget?: StreamObjectBudget
  readonly requestTimeoutMs?: number
  readonly idleReadTimeoutMs?: number
  readonly transportFailure?: ForwardTransport
  readonly report?: Report
  readonly timers: Timers
  readonly now: () => number
  readonly deadlinesToProbe?: number
  readonly holdLane?: () => Promise<() => void>
  readonly bulk?: {
    readonly socketPath: string
    open(): Promise<() => void>
    readonly transportFailure?: ForwardTransport
  }
}

export const createDaemonChannelClient = (options: DaemonChannelOptions): DaemonChannelClient => channelClient(options, "interactive")

const channelClient = (options: DaemonChannelOptions, lane: "interactive" | "bulk"): DaemonChannelClient => {
  const report = reporterOf(options.report)
  const timers = options.timers
  const now = options.now
  const fetchUnix = options.fetch ?? (fetch as UnixFetch)
  const requestTimeoutMs = options.requestTimeoutMs ?? DAEMON_REQUEST_TIMEOUT_MS
  const idleReadTimeoutMs = options.idleReadTimeoutMs ?? IDLE_READ_TIMEOUT_MS
  const bulkLane = (() => {
    if (options.bulk === undefined) return undefined
    const { bulk, transportFailure: _interactive, ...shared } = options
    return {
      open: bulk.open,
      client: channelClient({
        ...shared,
        socketPath: bulk.socketPath,
        deadlinesToProbe: BULK_DEADLINES_TO_PROBE,
        holdLane: bulk.open,
        ...(bulk.transportFailure === undefined ? {} : { transportFailure: bulk.transportFailure }),
      }, "bulk"),
    }
  })()
  let bulkDown = false
  const holdBulk = async (): Promise<{ readonly client: DaemonChannelClient; readonly release: () => void } | undefined> => {
    if (bulkLane === undefined) return undefined
    try {
      const release = await bulkLane.open()
      bulkDown = false
      return { client: bulkLane.client, release }
    } catch (error) {
      if (!bulkDown) report(`[tend] machine ${options.machineId} bulk lane could not open: ${messageOf(error)}; bulk transfers ride the interactive forward in chunks until it does.`)
      bulkDown = true
      return undefined
    }
  }
  const unaryInFlight = new Set<Promise<unknown>>()
  const trackUnary = <T>(call: Promise<T>): Promise<T> => {
    unaryInFlight.add(call)
    void call.finally(() => unaryInFlight.delete(call)).catch(() => undefined)
    return call
  }
  const yieldToUnary = async (signal: AbortSignal | undefined): Promise<void> => {
    if (lane === "bulk" || unaryInFlight.size === 0 || signal?.aborted) return
    const pausing = new AbortController()
    const stop = () => pausing.abort()
    signal?.addEventListener("abort", stop, { once: true })
    try {
      await Promise.race([Promise.allSettled([...unaryInFlight]), pause(requestTimeoutMs, pausing.signal)])
    } finally {
      pausing.abort()
      signal?.removeEventListener("abort", stop)
    }
  }
  const chunkedBody = (text: string, signal: AbortSignal): ReadableStream<Uint8Array> => {
    const bytes = new TextEncoder().encode(text)
    let offset = 0
    return new ReadableStream<Uint8Array>({
      pull: async controller => {
        if (offset > 0) await yieldToUnary(signal)
        if (offset >= bytes.byteLength) { controller.close(); return }
        controller.enqueue(bytes.subarray(offset, offset + INTERLEAVE_CHUNK_BYTES))
        offset += INTERLEAVE_CHUNK_BYTES
      },
    }, { highWaterMark: 0 })
  }
  const pendingLoadOf = (error: Record<string, unknown>): StationLoadPending | undefined =>
    error.code === "station-load-pending" && typeof error.message === "string" && error.message.length > 0 && error.message.length <= 1_024
      ? new StationLoadPending(error.message)
      : undefined
  const unavailable = (reason?: ConnectionFailureReason, cause?: unknown): MachineUnavailable =>
    new MachineUnavailable({
      machineId: options.machineId,
      ...(reason === undefined ? {} : { reason }),
      ...(cause === undefined ? {} : { cause }),
    })
  const refused = (error: ProtocolRefusal, path: string): MachineUnavailable => {
    const skew = error instanceof BuildSkewRefusal
    noteRefusal(
      `[tend] machine ${options.machineId} ${skew ? "answered from another build" : "refused the protocol"} on ${path}: ${error.message}`,
      error,
    )
    return unavailable(skew ? "skew" : "refused", error)
  }
  let retiredThrough = -1
  const isRetired = (generation: number): boolean => generation <= retiredThrough
  const reportTransportFailure = (generation: number | undefined): void => {
    if (generation === undefined) return
    retiredThrough = Math.max(retiredThrough, generation)
    try {
      options.transportFailure?.report(generation)
    } catch {
    }
  }
  const loggedFaults = new Set<string>()
  let lastLoggedRefusal: string | undefined
  const noteFault = (kind: string, line: string): void => {
    if (loggedFaults.has(kind)) return
    loggedFaults.add(kind)
    report(line)
  }
  const noteRefusal = (line: string, error: unknown): void => {
    if (line === lastLoggedRefusal) return
    lastLoggedRefusal = line
    report(line, error)
  }
  type DeadlineEvidence = {
    generation: number; firstAt: number; firstPath: string; failures: number; distinct: boolean
  }
  type DeadlineProbe = { generation: number; controller: AbortController }
  let deadlineEvidence: DeadlineEvidence | undefined
  let deadlineProbe: DeadlineProbe | undefined
  let slowDaemonGeneration: number | undefined
  let heard: { generation: number; at: number } | undefined

  const hear = (generation: number | undefined): void => {
    if (generation !== undefined && options.transportFailure?.snapshot() === generation) heard = { generation, at: now() }
  }
  const heardSince = (generation: number, since: number): boolean =>
    heard !== undefined && heard.generation === generation && heard.at >= since

  const resetDeadlineEvidence = (generation: number | undefined): void => {
    if (generation === undefined || options.transportFailure?.snapshot() !== generation) return
    deadlineEvidence = undefined
    if (deadlineProbe !== undefined && deadlineProbe.generation <= generation) deadlineProbe.controller.abort()
  }

  const request = async (
    path: string,
    init: RequestInit = {},
    transportGeneration = options.transportFailure?.snapshot(),
    unary = true,
    forwardRestored = false,
  ): Promise<Response> => {
    try {
      const response = await fetchUnix(`http://tend.local${path}`, {
        ...init,
        unix: options.socketPath,
        timeout: false,
      })
      hear(transportGeneration)
      loggedFaults.clear()
      return response
    } catch (error) {
      const transport = options.transportFailure
      if (!forwardRestored && !init.signal?.aborted && transport !== undefined && transportGeneration !== undefined && nothingListening(error)
        && await transport.restoreForward(transportGeneration).catch(() => false)) {
        return request(path, init, transportGeneration, unary, true)
      }
      if (!init.signal?.aborted) {
        reportTransportFailure(transportGeneration)
      }
      const expired = deadlineOf(init.signal)
      const deadline = expired !== undefined
      if (expired !== undefined && unary) noteUnaryDeadline(path, transportGeneration, expired.startedAt)
      noteFault(`request ${messageOf(error)}`, `[tend] machine ${options.machineId} request to ${path} failed: ${messageOf(error)}`)
      if (!deadline && options.transportFailure !== undefined && nothingListening(error)) throw new ForwardNotListening({ machineId: options.machineId, reason: options.transportFailure.failure() ?? "transport", cause: error })
      throw unavailable(deadline ? "deadline" : "transport", error)
    }
  }
  const bounded = async <T>(
    callerSignal: AbortSignal | undefined,
    operation: (signal: AbortSignal) => Promise<T>,
    deadlineMs: number = requestTimeoutMs,
  ): Promise<T> => {
    const controller = new AbortController()
    const abort = () => controller.abort(callerSignal?.reason)
    if (callerSignal?.aborted) abort()
    else callerSignal?.addEventListener("abort", abort, { once: true })
    const startedAt = now()
    const timeout = timers.setTimeout(() => {
      controller.abort(new ChannelDeadline(startedAt))
    }, deadlineMs)
    try {
      return await operation(controller.signal)
    } finally {
      timers.clearTimeout(timeout)
      callerSignal?.removeEventListener("abort", abort)
    }
  }
  const readResponseBody = async <T>(
    signal: AbortSignal,
    transportGeneration: number | undefined,
    read: () => Promise<T>,
    path?: string,
  ): Promise<T> => {
    try {
      const body = await read()
      if (!signal.aborted) resetDeadlineEvidence(transportGeneration)
      return body
    } catch (error) {
      if (error instanceof DaemonStreamCleanupError) throw error
      const deadline = deadlineOf(signal)
      if (!signal.aborted) reportTransportFailure(transportGeneration)
      else if (deadline !== undefined && path !== undefined) noteUnaryDeadline(path, transportGeneration, deadline.startedAt)
      throw unavailable(deadline !== undefined ? "deadline" : "transport", error)
    }
  }

  const discardResponse = async (response: Response): Promise<void> => {
    try { await response.body?.cancel() }
    catch (error) { throw new DaemonStreamCleanupError(unavailable().message, { cause: error }) }
  }
  const responseText = async (response: Response, signal: AbortSignal, generation: number | undefined, maximumBytes?: number, interleaves = false): Promise<string> => {
    const reader = response.body?.getReader()
    if (reader === undefined) {
      if (signal.aborted) throw unavailable()
      return ""
    }
    let reading: ReturnType<typeof reader.read> | undefined
    let cancellation: Promise<void> | undefined
    let primary: { error: unknown } | undefined
    const cancel = () => {
      cancellation ??= reader.cancel(signal.reason)
      void cancellation.catch(() => undefined)
      return cancellation
    }
    const onAbort = () => { void cancel() }
    signal.addEventListener("abort", onAbort, { once: true })
    try {
      if (signal.aborted) { cancel(); throw unavailable() }
      const chunks: Uint8Array[] = []
      let size = 0
      for (;;) {
        if (interleaves && size > 0) await yieldToUnary(signal)
        reading = reader.read()
        const { value, done } = await reading
        if (signal.aborted) throw unavailable()
        if (done) break
        hear(generation)
        size += value.byteLength
        if (maximumBytes !== undefined && size > maximumBytes) throw new Error("The publication response exceeds its bound.")
        chunks.push(value)
      }
      return new TextDecoder("utf-8", { fatal: maximumBytes !== undefined }).decode(Buffer.concat(chunks, size))
    } catch (error) {
      primary = { error }
      throw error
    } finally {
      try { await cancel() }
      catch (error) {
        if (primary === undefined || error !== primary.error) throw new DaemonStreamCleanupError(unavailable().message, { cause: error })
      } finally {
        await reading?.catch(() => undefined)
        signal.removeEventListener("abort", onAbort)
        reader.releaseLock()
      }
    }
  }

  const pause = (ms: number, signal: AbortSignal): Promise<void> => new Promise(resolve => {
    const done = () => {
      timers.clearTimeout(timer)
      signal.removeEventListener("abort", done)
      resolve()
    }
    const timer = timers.setTimeout(done, ms)
    if (signal.aborted) done()
    else signal.addEventListener("abort", done, { once: true })
  })

  const ping = async (generation: number | undefined, signal: AbortSignal | undefined): Promise<boolean> => {
    let release: (() => void) | undefined
    try {
      release = await options.holdLane?.()
      return await bounded(signal, async bound => {
        const response = await fetchUnix(`http://tend.local${HEALTH_PATH}`, { signal: bound, unix: options.socketPath, timeout: false })
        await response.body?.cancel()
        if (response.status !== 200) return false
        hear(generation)
        return true
      })
    } catch {
      return false
    } finally {
      release?.()
    }
  }

  const stampOf = (instant: number): string => new Date(instant).toISOString()

  const probeForward = async (generation: number, signal: AbortSignal): Promise<void> => {
    const transport = options.transportFailure
    const current = () => !signal.aborted && transport?.snapshot() === generation && !isRetired(generation)
    const windowStart = now()
    const unanswered: string[] = []
    for (let attempt = 0; attempt < 2; attempt += 1) {
      if (attempt > 0) await pause(windowStart + RETIRE_WINDOW_MS - now(), signal)
      if (!current() || heardSince(generation, windowStart)) return
      const sentAt = now()
      const answered = await ping(generation, signal)
      if (!current()) return
      if (answered) {
        if (slowDaemonGeneration !== generation) {
          slowDaemonGeneration = generation
          report(`[tend] requests to "${options.machineId}" missed their deadlines while its forward answered a ping; the remote daemon is slow, so transport generation ${generation} stays.`)
        }
        resetDeadlineEvidence(generation)
        return
      }
      unanswered.push(stampOf(sentAt))
    }
    if (heardSince(generation, windowStart)) return
    deadlineEvidence = undefined
    const lastBytes = heard?.generation === generation ? stampOf(heard.at) : "never on this generation"
    report(`[tend] the forward of "${options.machineId}" went quiet: last bytes ${lastBytes}; pings at ${unanswered.join(" and ")} got no answer within ${requestTimeoutMs} ms over a ${now() - windowStart} ms window; retiring transport generation ${generation}.`)
    reportTransportFailure(generation)
  }

  const startProbe = (generation: number): void => {
    deadlineProbe?.controller.abort()
    const probe: DeadlineProbe = { generation, controller: new AbortController() }
    deadlineProbe = probe
    void probeForward(generation, probe.controller.signal)
      .catch((error: unknown) => report(`[tend] the forward probe of "${options.machineId}" failed:`, error))
      .finally(() => { if (deadlineProbe === probe) deadlineProbe = undefined })
  }

  const deadlinesToProbe = options.deadlinesToProbe ?? INDEPENDENT_DEADLINES_TO_PROBE
  const distinctPathsToProbe = options.deadlinesToProbe === undefined

  const noteUnaryDeadline = (path: string, generation: number | undefined, startedAt: number): void => {
    if (generation === undefined || options.transportFailure?.snapshot() !== generation || isRetired(generation)) return
    if (heardSince(generation, startedAt)) return
    const instant = now()
    if (deadlineEvidence === undefined || deadlineEvidence.generation !== generation || instant < deadlineEvidence.firstAt ||
        (distinctPathsToProbe && instant - deadlineEvidence.firstAt > requestTimeoutMs * 6)) {
      deadlineEvidence = { generation, firstAt: instant, firstPath: path, failures: 0, distinct: false }
    }
    const evidence = deadlineEvidence
    evidence.failures = Math.min(deadlinesToProbe, evidence.failures + 1)
    evidence.distinct ||= path !== evidence.firstPath
    if (evidence.failures < deadlinesToProbe || (distinctPathsToProbe && !evidence.distinct)) return
    if (deadlineProbe?.generation === generation) return
    startProbe(generation)
  }

  const nextGeneration = async (generation: number, callerSignal: AbortSignal | undefined): Promise<number | undefined> => {
    const transport = options.transportFailure
    if (transport === undefined) return undefined
    const signal = callerSignal ?? new AbortController().signal
    const until = now() + RETIRE_WINDOW_MS
    for (;;) {
      if (signal.aborted) return undefined
      const current = transport.snapshot()
      if (current !== generation && !isRetired(current)) return current
      if (now() >= until) return undefined
      await pause(RECONNECT_POLL_MS, signal)
    }
  }

  const ownDeadline = (error: unknown): error is MachineUnavailable =>
    error instanceof MachineUnavailable && error.machineId === options.machineId && error.reason === "deadline" && error.waited === undefined

  const retriesOnNextGeneration = (error: unknown, generation: number | undefined, callerSignal: AbortSignal | undefined): generation is number =>
    generation !== undefined && callerSignal?.aborted !== true &&
    error instanceof MachineUnavailable && error.machineId === options.machineId && !(error instanceof ForwardNotListening) && (error.reason === "transport" || error.reason === "deadline") &&
    (isRetired(generation) || options.transportFailure?.snapshot() !== generation)

  return {
    registerPublicationOwner: async (input, callOptions) => bounded(callOptions?.signal, async signal => {
      if (input.version !== 1 || !/^[A-Za-z0-9][A-Za-z0-9_-]*$/.test(input.ownerId) || Buffer.byteLength(input.ownerId) > 128 ||
          typeof input.machineId !== "string" || !input.machineId || Buffer.byteLength(input.machineId) > 512 || /[\0\r\n]/.test(input.machineId) || !/^[0-9a-f]{64}$/.test(input.credential)) throw unavailable()
      const transportGeneration = options.transportFailure?.snapshot()
      const response = await request("/v1/source-publications/register-owner", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(input), signal }, transportGeneration)
      const body = await readResponseBody(signal, transportGeneration, () => responseText(response, signal, transportGeneration, 4 * 1024), "/v1/source-publications/register-owner")
      let answer: unknown
      try { answer = JSON.parse(body) } catch { throw unavailable() }
      if (response.status !== 200 || !isRecord(answer) || Object.keys(answer).sort().join(",") !== "machineId,ownerId,version" || answer.version !== 1 ||
          answer.ownerId !== input.ownerId || answer.machineId !== input.machineId) throw unavailable()
      return { version: 1, ownerId: input.ownerId, machineId: input.machineId }
    }),
    readMachineSealBinding: async (input, callOptions) => {
      const expected = decodeMachineSealBindingRequest(input)
      if (expected === undefined || expected.machineId !== options.machineId) throw unavailable()
      const generation = options.transportFailure?.snapshot()
      return bounded(callOptions?.signal, async signal => {
        if (signal.aborted) throw unavailable()
        const response = await request(MACHINE_SEAL_BINDING_PATH, {
          method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(expected), signal,
        }, generation)
        if (response.status !== 200 || contentType(response) !== "application/json") {
          await discardResponse(response)
          throw unavailable()
        }
        const text = await readResponseBody(signal, generation, () => responseText(response, signal, generation, MACHINE_SEAL_BINDING_MAX_BYTES), MACHINE_SEAL_BINDING_PATH)
        let value: unknown
        try { value = JSON.parse(text) } catch { throw unavailable() }
        const binding = decodeMachineSealBinding(value, expected)
        if (binding === undefined) throw unavailable()
        return binding
      })
    },
    replaceMachineGrants: async (input, homeToken, callOptions) => {
      if (typeof homeToken !== "string" || !/^[0-9a-f]{64}$/.test(homeToken) || input.machineId !== options.machineId) throw unavailable()
      let projection: MachineGrantProjection
      try { projection = decodeMachineGrantProjection(input, { machineId: options.machineId, installationId: input.installationId }) }
      catch { throw unavailable() }
      const generation = options.transportFailure?.snapshot()
      return bounded(callOptions?.signal, async signal => {
        const response = await request(MACHINE_GRANT_PATH, {
          method: "POST",
          headers: { "content-type": "application/json", "x-tend-home-grant": homeToken },
          body: JSON.stringify(projection), signal,
        }, generation)
        if (response.status !== 200 || contentType(response) !== "application/json") { await discardResponse(response); throw unavailable() }
        const body = await readResponseBody(signal, generation, () => responseText(response, signal, generation, 1024))
        let parsed: unknown
        try { parsed = JSON.parse(body) } catch { throw unavailable() }
        const receipt = grantReceiptOf(parsed)
        if (receipt === undefined || receipt.revision !== projection.revision || receipt.digest !== machineGrantDigest(projection)) throw unavailable()
        return receipt
      })
    },
    readMachineGrantStatus: async (homeToken, callOptions) => {
      if (typeof homeToken !== "string" || !/^[0-9a-f]{64}$/.test(homeToken)) throw unavailable()
      const generation = options.transportFailure?.snapshot()
      return bounded(callOptions?.signal, async signal => {
        const response = await request(MACHINE_GRANT_PATH, { method: "GET", headers: { "x-tend-home-grant": homeToken }, signal }, generation)
        if (response.status !== 200 || contentType(response) !== "application/json") { await discardResponse(response); throw unavailable() }
        const body = await readResponseBody(signal, generation, () => responseText(response, signal, generation, 1024))
        let parsed: unknown
        try { parsed = JSON.parse(body) } catch { throw unavailable() }
        const receipt = grantReceiptOf(parsed)
        if (receipt === undefined) throw unavailable()
        return receipt
      })
    },
    ping: (callOptions) => ping(options.transportFailure?.snapshot(), callOptions?.signal),
    rpc: async (name, input, callOptions) => {
      if (!namePattern.test(name) || !isRecord(input)) throw unavailable()
      if (callOptions?.lane === "bulk" && bulkLane !== undefined) {
        const { lane: _lane, ...laneOptions } = callOptions
        let release: () => void
        try {
          release = await bulkLane.open()
        } catch (error) {
          noteFault(`bulk ${messageOf(error)}`, `[tend] machine ${options.machineId} bulk lane could not open: ${messageOf(error)}`)
          throw unavailable("transport", error)
        }
        try {
          return await bulkLane.client.rpc(name, input, laneOptions)
        } finally {
          release()
        }
      }
      const encoded = JSON.stringify(input)
      const bulkSized = Buffer.byteLength(encoded) >= BULK_TRANSFER_BYTES
      if (bulkSized && callOptions?.lane === undefined) {
        const held = await holdBulk()
        if (held !== undefined) {
          try { return await held.client.rpc(name, input, callOptions) }
          finally { held.release() }
        }
      }
      const interleaves = bulkSized && lane === "interactive"
      if (
        callOptions?.forwardedAgent !== undefined &&
        !isForwardedAgentProcedure(name)
      ) {
        throw unavailable()
      }
      const publicationCredential = callOptions?.publicationCredential, maximumResponseBytes = callOptions?.maximumResponseBytes
      if (publicationCredential !== undefined && (!/^source-publications\.(list|read|settle|references|reconcile-authority)$/.test(name) ||
          !/^[0-9a-f]{64}$/.test(publicationCredential) || callOptions?.forwardedAgent !== undefined)) throw unavailable()
      if (maximumResponseBytes !== undefined && (!Number.isSafeInteger(maximumResponseBytes) || maximumResponseBytes < 1 ||
          maximumResponseBytes > 100 * 1024 * 1024)) throw unavailable()
      const deadlineMs = callOptions?.deadlineMs
      if (
        deadlineMs !== undefined &&
        (!Number.isSafeInteger(deadlineMs) || deadlineMs <= 0)
      ) {
        throw unavailable()
      }
      const attemptMs = deadlineMs ?? (name === "host.activate" ? Math.max(requestTimeoutMs, HOST_ACTIVATION_TIMEOUT_MS) : requestTimeoutMs)
      const attempt = (transportGeneration: number | undefined) => bounded(
        callOptions?.signal,
        async (signal) => {
          const response = await request(`/v1/rpc/${name}`, {
            method: "POST",
            headers: {
              "content-type": "application/json",
              accept: STREAM_OBJECT_ACCEPT,
              ...(publicationCredential === undefined ? {} : { authorization: `Tend-Publication ${publicationCredential}` }),
              ...(callOptions?.forwardedAgent === undefined
                ? {}
                : {
                    authorization: encodeForwardedAgent(
                      callOptions.forwardedAgent,
                    ),
                  }),
            },
            body: interleaves ? chunkedBody(encoded, signal) : encoded,
            signal,
          }, transportGeneration)
          const encodedObject = isStreamObjectContentType(contentType(response))
          if (contentType(response) !== "application/json" && !encodedObject) {
            await discardResponse(response)
            throw unavailable()
          }
          const body = await readResponseBody(
            signal,
            transportGeneration,
            () => responseText(response, signal, transportGeneration, encodedObject ? Math.min(maximumResponseBytes ?? STREAM_INPUT_MAX_BYTES, STREAM_INPUT_MAX_BYTES) : maximumResponseBytes),
            `/v1/rpc/${name}`,
          )
          let answer: unknown
          try {
            answer = encodedObject ? await decodeStreamObjectText(body, { timers }) : JSON.parse(body)
          } catch (error) {
            if (error instanceof StreamObjectError) throw new StreamObjectError(error.code, "The remote daemon refused the encoded answer.")
            throw unavailable()
          }
          if (response.status === 200) { lastLoggedRefusal = undefined; return answer }
          if (response.status === 400) {
            try {
              const outer = exact(answer, ["error"])
              const typed = isRecord(outer.error) && Object.hasOwn(outer.error, "code")
              const moved = typed && isRecord(outer.error) && Object.hasOwn(outer.error, "moved")
              const machine = typed && isRecord(outer.error) && Object.hasOwn(outer.error, "machine")
              const error = exact(outer.error, ["message", ...(typed ? ["code"] : []), ...(moved ? ["moved"] : []), ...(machine ? ["machine"] : [])])
              const message = expectString(error.message)
              if (message.length === 0 || message.length > 1_024) {
                throw unavailable()
              }
              if (typed) {
                const failure = decodeMachineFailure(error.code, error.machine) ?? decodeIdentityRevisionMoved(error.code, error.moved) ?? decodeConversationReadFailure(error.code, message) ?? decodeStationRefusal(error.code, message) ?? decodeSessionRefusal(error.code, message)
                if (!failure) refuse()
                throw failure
              }
              throw new Error(message)
            } catch (error) {
              if (error instanceof ProtocolRefusal) throw refused(error, `/v1/rpc/${name}`)
              throw error
            }
          }
          const forwarded = response.status === 500 && isRecord(answer) && isRecord(answer.error)
            ? decodeMachineFailure(answer.error.code, answer.error.machine) ?? pendingLoadOf(answer.error)
            : undefined
          throw forwarded ?? unavailable()
        },
        attemptMs,
      )
      const retried = async (error: unknown, firstGeneration: number | undefined) => {
        if (retriesAcrossReconnect(name, input) && retriesOnNextGeneration(error, firstGeneration, callOptions?.signal)) {
          const next = await nextGeneration(firstGeneration, callOptions?.signal)
          if (next === undefined) throw error
          return await attempt(next)
        }
        if (retriesAcrossDeadline(name, input) && ownDeadline(error) && callOptions?.signal?.aborted !== true) {
          return await attempt(options.transportFailure?.snapshot())
        }
        throw error
      }
      const firstGeneration = options.transportFailure?.snapshot()
      const settling = attempt(firstGeneration).catch((error: unknown) => retried(error, firstGeneration))
      try {
        return await (bulkSized || attemptMs > requestTimeoutMs ? settling : trackUnary(settling))
      } catch (error) {
        if (!ownDeadline(error)) throw error
        throw new MachineUnavailable({ machineId: options.machineId, reason: "deadline", waited: { procedure: name, ms: attemptMs }, cause: error.cause })
      }
    },
    view: async (stationId, fingerprint, callOptions) => {
      if (!STATION_ID.test(stationId) || !fingerprintPattern.test(fingerprint)) {
        throw unavailable()
      }
      const held = await holdBulk()
      if (held !== undefined) {
        try { return await held.client.view(stationId, fingerprint, callOptions) }
        finally { held.release() }
      }
      const transportGeneration = options.transportFailure?.snapshot()
      return bounded(callOptions?.signal, async (signal) => {
        const response = await request(`/v1/views/${stationId}/${fingerprint}`, {
          signal,
        }, transportGeneration)
        if (
          response.status !== 200 ||
          contentType(response) !== "text/javascript"
        ) {
          await discardResponse(response)
          throw unavailable()
        }
        const source = await readResponseBody(
          signal,
          transportGeneration,
          () => responseText(response, signal, transportGeneration, undefined, true),
          `/v1/views/${stationId}/${fingerprint}`,
        )
        if (source.length === 0 || source.length > 16 * 1024 * 1024) {
          throw unavailable()
        }
        return source
      })
    },
    openConversationStream: async (sessionId, parent) => {
      if (!sessionPattern.test(sessionId) || !parent.accepting) throw unavailable()
      const transportGeneration = options.transportFailure?.snapshot()
      const abort = new AbortController()
      const acquired = Promise.withResolvers<void>()
      let upstream: ReadableStreamDefaultReader<Uint8Array> | undefined
      let pendingRead: ReturnType<ReadableStreamDefaultReader<Uint8Array>["read"]> | undefined
      let sourceFailure: { error: unknown } | undefined
      let ended = false
      let output: ReadableStreamDefaultController<Uint8Array> | undefined
      const closeOutput = () => {
        try { output?.close() } catch {  }
      }
      const owner = parent.child(() => {
        abort.abort()
        void owner.close().then(closeOutput, closeOutput)
      })
      owner.own(async () => {
        await acquired.promise
        try {
          if (upstream === undefined) return
          let cancellationFailure: { error: unknown } | undefined
          try { if (!ended) await upstream.cancel(abort.signal.reason) }
          catch (error) { cancellationFailure = { error } }
          await pendingRead?.catch(() => undefined)
          if (cancellationFailure !== undefined &&
              (sourceFailure === undefined || cancellationFailure.error !== sourceFailure.error)) {
            throw cancellationFailure.error
          }
        } finally {
          upstream?.releaseLock()
        }
      })
      const path = `/v1/sessions/${sessionId}/conversation/stream`
      try {
        const answering = request(path, { signal: abort.signal }, transportGeneration, false)
        const response = await withDeadline(answering, {
          ms: requestTimeoutMs,
          timers,
          expired: () => { abort.abort(new ChannelDeadline(now())); return answering },
        })
        upstream = response.body?.getReader()
        void upstream?.closed.catch(error => { sourceFailure = { error } })
        acquired.resolve()
        if (
          abort.signal.aborted || response.status !== 200 ||
          contentType(response) !== "application/x-ndjson" || upstream === undefined
        ) throw unavailable()
        const reader = upstream
        return new ReadableStream<Uint8Array>({
          start(controller) { output = controller },
          async pull(controller) {
            let result: Awaited<ReturnType<typeof reader.read>>
            let silent = false
            try {
              const reading = reader.read()
              pendingRead = reading
              result = await withDeadline(reading, {
                ms: idleReadTimeoutMs,
                timers,
                expired: () => {
                  silent = true
                  void reading.catch(() => undefined)
                  throw unavailable("deadline", new ProtocolRefusal("the conversation stream went silent past its idle bound"))
                },
              })
            } catch (error) {
              sourceFailure = { error }
              ended = !silent
              if (!abort.signal.aborted) reportTransportFailure(transportGeneration)
              await owner.close()
              return
            }
            if (result.done) {
              ended = true
              await owner.close()
            } else {
              hear(transportGeneration)
              if (owner.accepting) controller.enqueue(result.value)
            }
          },
          cancel() { return owner.close() },
        })
      } catch (error) {
        acquired.resolve()
        await owner.close().catch(() => undefined)
        throw error
      }
    },
    readSnapshots: async (handlers) => {
      const held = await holdBulk()
      if (held !== undefined) {
        try { return await held.client.readSnapshots(handlers) }
        finally { held.release() }
      }
      let opened = false
      let closeReason: "backpressure" | undefined
      const transportGeneration = options.transportFailure?.snapshot()
      try {
        const headers = new AbortController()
        const headerSignal = handlers.signal === undefined
          ? headers.signal
          : AbortSignal.any([handlers.signal, headers.signal])
        const answering = request("/v1/board/stream", { signal: headerSignal }, transportGeneration, false)
        const response = await withDeadline(answering, {
          ms: requestTimeoutMs,
          timers,
          expired: () => { headers.abort(new ChannelDeadline(now())); return answering },
        })
        if (
          response.status !== 200 ||
          contentType(response) !== "application/x-ndjson" ||
          response.body === null
        ) {
          await discardResponse(response)
          throw unavailable()
        }
        const reader = response.body.getReader()
        let decoder: ReturnType<typeof createStreamObjectConsumer> | undefined
        let pendingRead: ReturnType<typeof reader.read> | undefined
        let cancellation: Promise<void> | undefined
        const cancel = () => {
          decoder?.cancel()
          cancellation ??= reader.cancel()
          void cancellation.catch(() => undefined)
          return cancellation
        }
        const onAbort = () => { void cancel() }
        handlers.signal?.addEventListener("abort", onAbort, { once: true })
        if (handlers.signal?.aborted) cancel()
        let primaryFailure: { readonly error: unknown } | undefined
        try {
          const envelope = createStreamEnvelopeReader(refuse)
          let ready = false
          let latestRevision = -1

          const receive = async (value: unknown): Promise<void> => {
            const line = envelope.next(value)
            if (line.type === "keepalive") {
              if (!hasExactKeys(line.record, STREAM_ENVELOPE_KEYS)) refuse()
              return
            }
            if (line.type === "hello") {
              const identity = envelope.hello(line)
              if (identity.buildId !== TEND_BUILD_ID) {
                const relation = relateBuilds(TEND_BUILD_ID, identity.buildId)
                if (relation !== "same" && relation !== "remote-newer") {
                  throw new BuildSkewRefusal(`the hello names build ${identity.buildId}, this is ${TEND_BUILD_ID}`)
                }
              }
              return
            }
            if (line.type === "status") {
              const identity = envelope.identity
              if (envelope.status(line) !== "ready" || identity === undefined) refuse()
              ready = true
              opened = true
              handlers.onOpen(identity)
              return
            }
            if (line.type === "snapshot") {
              if (!ready || !hasExactKeys(line.record, [...STREAM_ENVELOPE_KEYS, "snapshot"])) refuse()
              const snapshot = decodeSnapshot(line.record.snapshot)
              if (snapshot.revision <= latestRevision) return
              latestRevision = snapshot.revision
              lastLoggedRefusal = undefined
              await handlers.onSnapshot(snapshot)
              return
            }
            refuse()
          }

          const readChunk = async () => {
            pendingRead = reader.read().catch((error: unknown) => {
              if (!handlers.signal?.aborted) {
                reportTransportFailure(transportGeneration)
              }
              throw error
            })
            return await withDeadline(pendingRead, {
              ms: idleReadTimeoutMs,
              timers,
              expired: () => {
                reportTransportFailure(transportGeneration)
                throw unavailable("deadline", new ProtocolRefusal("the board stream went silent past its idle bound"))
              },
            })
          }

          let codecFailure: StreamObjectError | undefined
          let codecClosed = false
          let semanticFailure: { error: unknown } | undefined
          decoder = createStreamObjectConsumer({
            timers,
            maxObjectBytes: STREAM_BOARD_MAX_BYTES,
            ...(options.streamObjectBudget === undefined ? {} : { budget: options.streamObjectBudget }),
            allowTruncatedClose: true,
            onObject: async value => {
              try { await receive(value) }
              catch (error) { semanticFailure = { error }; throw error }
            },
            onFailure: error => { codecFailure = error },
            onClosed: reason => {
              if (reason?.code === "resource-busy") {
                closeReason = "backpressure"
                noteRefusal(
                  `[tend] machine ${options.machineId} stream object resource-busy on /v1/board/stream; retrying`,
                  new StreamObjectError("resource-busy", "Stream object capacity is busy."),
                )
              }
              codecClosed = true
              void cancel()
            },
          })
          for (;;) {
            await yieldToUnary(handlers.signal)
            const chunk = await readChunk()
            if (chunk.done) break
            hear(transportGeneration)
            await decoder.receive(chunk.value)
            if (semanticFailure) throw semanticFailure.error
            if (codecFailure) throw codecFailure
            if (codecClosed) break
          }
          await decoder.closed()
          if (semanticFailure) throw semanticFailure.error
          if (codecFailure) throw codecFailure
        } catch (error) {
          primaryFailure = { error }
        }
        decoder?.cancel()
        let cancellationFailure: { readonly error: unknown } | undefined
        try {
          await cancel()
        } catch (error) {
          cancellationFailure = { error }
        } finally {
          await pendingRead?.catch(() => undefined)
          handlers.signal?.removeEventListener("abort", onAbort)
          reader.releaseLock()
        }
        if (
          cancellationFailure !== undefined &&
          handlers.signal?.aborted
        ) {
          if (
            primaryFailure !== undefined &&
            primaryFailure.error === cancellationFailure.error &&
            primaryFailure.error instanceof Error &&
            primaryFailure.error.name === "AbortError"
          ) {
            throw primaryFailure.error
          }
          throw new DaemonStreamCleanupError(unavailable().message)
        }
        if (primaryFailure !== undefined) throw primaryFailure.error
        if (cancellationFailure !== undefined) {
          throw new DaemonStreamCleanupError(unavailable().message)
        }
      } catch (error) {
        if (
          handlers.signal?.aborted &&
          !(error instanceof DaemonStreamCleanupError)
        ) {
          return
        }
        if (error instanceof DaemonStreamCleanupError) throw error
        if (error instanceof ProtocolRefusal) throw refused(error, "/v1/board/stream")
        if (error instanceof StreamObjectError) throw new StreamObjectError(error.code, "The remote daemon refused the stream object.")
        if (isMachineUnavailable(error, options.machineId)) throw error
        throw unavailable("transport", error)
      } finally {
        if (opened || !handlers.signal?.aborted) handlers.onClosed(closeReason)
      }
    },
  }
}
