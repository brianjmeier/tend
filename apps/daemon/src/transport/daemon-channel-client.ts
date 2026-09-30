import { MACHINE_SEAL_BINDING_PATH, MACHINE_SEAL_BINDING_MAX_BYTES, decodeMachineSealBinding, decodeMachineSealBindingRequest, type MachineSealBindingRequest, type MachineSealBinding } from "../machines/machine-endpoint"
import { STREAM_OBJECT_ACCEPT, STREAM_INPUT_MAX_BYTES, isStreamObjectContentType } from "../../../../packages/protocol/src/stream-objects"
/** Strict client for one local Unix socket, whether native or SSH-forwarded. */

import type { DaemonScope } from "../runtime/daemon-runtime"
import { withDeadline } from "../runtime/deadline"
import { realTimers, type Timers } from "../runtime/timers"
import type { ConnectionFailureReason } from "../../../../packages/protocol/src/connection-state"
import { messageOf } from "../../../../packages/protocol/src/errors"
import { isMachineUnavailable, MachineUnavailable } from "../machines/machine-failures"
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
  isFrameKind,
  isRecord,
  TEND_BUILD_ID,
  isIsoStamp,
} from "../../../../packages/protocol/src/wire-vocabulary"
import { decodeDeclaredAgent, decodeConversationAsk, decodeProgramFace, decodeRequestCounts, decodeSessionRefs, decoderWith } from "../../../../packages/protocol/src/decode"
import { createStreamEnvelopeReader, STREAM_ENVELOPE_KEYS } from "../../../../packages/protocol/src/stream-envelope"
import { createStreamObjectConsumer, decodeStreamObjectText, STREAM_BOARD_MAX_BYTES, STREAM_OBJECT_CONTENT_TYPE, StreamObjectError, type StreamObjectBudget } from "../../../../packages/protocol/src/stream-objects"
import { decodeConversationReadFailure } from "../../../../packages/protocol/src/conversation-pages"
import { decodeStationRefusal } from "../../../../packages/protocol/src/station-refusals"
import {
  encodeForwardedAgent,
  type ForwardedAgent,
} from "./daemon-forwarded-agent"
import { reporterOf, type Report } from "../runtime/report"
import { STATION_ID } from "../../../../packages/protocol/src/wire-vocabulary"

type UnixFetch = (
  input: string | URL | Request,
  init: RequestInit & { readonly unix: string },
) => Promise<Response>

export type DaemonChannelClient = {
  registerPublicationOwner?(input: { readonly version: 1; readonly ownerId: string; readonly machineId: string; readonly credential: string }, options?: { readonly signal?: AbortSignal }): Promise<{ readonly version: 1; readonly ownerId: string; readonly machineId: string }>
  readMachineSealBinding?(input: MachineSealBindingRequest, options?: { readonly signal?: AbortSignal }): Promise<MachineSealBinding>
  rpc(
    name: string,
    input: Record<string, unknown>,
    options?: {
      readonly signal?: AbortSignal
      /** A call whose far-side work outlives the flat unary deadline — a
       *  parked wait, a lifecycle hook, a spawn's probe, compaction, an
       *  action, an upload — names its own bound (remote-routing.ts). */
      readonly deadlineMs?: number
      /** Verified by the reading daemon and accepted by the hosting daemon
       *  only for an action crossing their trusted channel. */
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
  /** One conversation's NDJSON stream, as raw bytes — a pure relay for the
   *  reading daemon's proxy arm (chat-surface S10). The hello, epoch, and
   *  revisions inside are the HOSTING daemon's; nothing here reads them.
   *  Long-lived on purpose: the caller cancels the stream to hang up. */
  openConversationStream(
    sessionId: string,
    scope: DaemonScope,
  ): Promise<ReadableStream<Uint8Array>>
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
/** A well-formed hello from a daemon of another build: skew, not corruption. */
class BuildSkewRefusal extends ProtocolRefusal {}

/** Distinguishes an accepted channel that could not be released from the
 * ordinary AbortError used to close a healthy stream during shutdown. */
export class DaemonStreamCleanupError extends Error {}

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
  const required = ["program", ...CONVERSATION_SUMMARY_REQUIRED_KEYS]
  const optional: readonly string[] = [
    ...CONVERSATION_SUMMARY_OPTIONAL_KEYS,
    ...CONVERSATION_PROGRAM_FACE_KEYS,
    "boards",
    "boardViewers",
    "interruptedTurn",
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
  if (Object.hasOwn(value, "interruptedTurn")) {
    const interruption = exact(value.interruptedTurn, ["kind", "epoch", "observedAt"])
    if (interruption.kind !== "shutdown" && interruption.kind !== "lost-host") refuse()
    summary.interruptedTurn = {
      kind: interruption.kind,
      epoch: expectRevision(interruption.epoch),
      observedAt: expectStamp(interruption.observedAt),
    }
  }
  /* waiting ⇔ pending requests — one writer sets both in one stroke. */
  if ((summary.status === "waiting") !== (summary.pendingRequests > 0)) refuse()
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
  "displayName",
  "alive",
  "machine",
  "terminal",
  "mail",
  "card",
] as const

const decodeSession = (value: unknown): WireSession => {
  if (!isRecord(value)) refuse()
  /* `conversation` (absent = terminal) and the clocks / parent are the
     optional session keys. */
  const optional = ["conversation", "createdAt", "lastActiveAt", "inputRevision", "parentId", "desk", "subtitle", "refs", "unlisted"].filter((key) =>
    Object.hasOwn(value, key),
  )
  const record = exact(value, [...SESSION_KEYS, ...optional])
  const card = exact(record.card, ["station", "agent"])
  const mail = exact(record.mail, ["revision", "count"])
  return {
    id: expectString(record.id),
    ...(Object.hasOwn(record, "inputRevision") ? { inputRevision: expectRevision(record.inputRevision) } : {}),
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
    ...(Object.hasOwn(record, "parentId") ? { parentId: expectString(record.parentId) } : {}),
    /* A remote daemon's remembered desk crosses as it is: a string of a
       bounded length, never parsed (DK-08). */
    ...(Object.hasOwn(record, "desk") ? { desk: expectRemoteDesk(record.desk) } : {}),
    ...(record.unlisted === true ? { unlisted: true as const } : Object.hasOwn(record, "unlisted") ? refuse() : {}),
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
  const model = exact(value.model, ["provider", "modelId"])
  return {
    model: {
      provider: expectString(model.provider),
      modelId: expectString(model.modelId),
    },
  }
}

const STATION_REQUIRED_KEYS = [
  "id",
  "title",
  "updatedRevision",
  "draw",
  "view",
  "pendingVersion",
  "sessions",
  "frame",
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
      key !== "agent" &&
      !(STATION_AGENT_FACE_KEYS as readonly string[]).includes(key) &&
      key !== "ownerSessionId" &&
      key !== "requests"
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
  let pendingVersion: WireStation["pendingVersion"] = null
  if (record.pendingVersion !== null) {
    const candidate = exact(record.pendingVersion, ["fingerprint"])
    pendingVersion = { fingerprint: expectString(candidate.fingerprint) }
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
    ...decodeDeclaredAgent(record, "station", refuse),
    ...(Object.hasOwn(record, "ownerSessionId") ? { ownerSessionId: expectString(record.ownerSessionId) } : {}),
    ...(Object.hasOwn(record, "requests") ? { requests: decodeRequestCounts(record.requests, "station.requests", () => refuse()) } : {}),
    id: expectString(record.id),
    title: expectString(record.title),
    updatedRevision: expectRevision(record.updatedRevision),
    draw: record.draw,
    view,
    pendingVersion,
    sessions: record.sessions.map(decodeSession),
    frame,
  }
}

/** The state document's own decoder throws a plain Error; between daemons
 *  every fault is the one protocol refusal. */
const decodeActions = (value: unknown): WireStation["actions"] => {
  try {
    return decodeStationActions(value, "station.actions")
  } catch {
    refuse()
  }
}

const decodeSnapshot = (value: unknown): WireSnapshot => {
  if (!isRecord(value)) refuse()
  /* A hosting daemon's composer recents are its own and dropped — the
     recents are the reader's. A hosting daemon built before the Inbox feed
     was removed still sends its `inbox`; it is dropped unread rather than
     refusing that daemon's whole snapshot. */
  const { inbox: _retiredInbox, composer: _composer, ...envelope } = value
  const record = exact(envelope, ["revision", "stations"])
  if (
    !Number.isSafeInteger(record.revision) ||
    (record.revision as number) < 0 ||
    !Array.isArray(record.stations)
  ) {
    refuse()
  }
  return {
    revision: record.revision as number,
    stations: record.stations.map(decodeStation),
  }
}

const contentType = (response: Response): string =>
  response.headers.get("content-type")?.split(";", 1)[0]?.trim() ?? ""

const namePattern = /^[A-Za-z0-9][A-Za-z0-9._-]{0,254}$/
const sessionPattern = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/
const fingerprintPattern = /^[A-Za-z0-9][A-Za-z0-9._+-]{0,127}$/
const DAEMON_REQUEST_TIMEOUT_MS = 5_000
// Activation may evaluate and build a view through two bounded discovery jobs.
const HOST_ACTIVATION_TIMEOUT_MS = 5 * 60_000
const INDEPENDENT_DEADLINES_TO_PROBE = 3
const BULK_DEADLINES_TO_RETIRE = 2
const IDLE_READ_TIMEOUT_MS = 5 * 60_000
const CHANNEL_DEADLINE = new Error("the channel request timed out")

export const createDaemonChannelClient = (options: {
  readonly socketPath: string
  readonly machineId: string
  readonly fetch?: UnixFetch
  /** Decode admission; production uses the shared budget, tests can fill a
   *  smaller one to prove the remote stream's backpressure path. */
  readonly streamObjectBudget?: StreamObjectBudget
  readonly requestTimeoutMs?: number
  /** Silence bound for the board stream. The wire sends only on change, so
   *  quiet is healthy — but a half-dead forwarded tunnel is silent forever
   *  and would otherwise freeze the reader without any close event. */
  readonly idleReadTimeoutMs?: number
  /** A forwarded transport failed independently of caller cancellation. The
   *  SSH owner uses this proof to retire a master whose process may still be
   *  alive while its data path is wedged. */
  readonly transportFailure?: {
    snapshot(): number
    report(generation: number): void
  }
  /** Where a fault or a refusal is spoken, once per streak; the daemon log
   *  unless the owner hands in its own. */
  readonly report?: Report
  /** The clock every request deadline and idle bound runs on; the wall
   *  clock unless a test hands in its own. */
  readonly timers?: Timers
  /** Clock for the short window of independent deadline evidence. */
  readonly now?: () => number
  /** A lane carrying one kind of call retires its generation after this many
   *  consecutive deadlines, without the distinct-path probe. */
  readonly deadlinesToRetire?: number
  readonly bulk?: {
    readonly socketPath: string
    /** Opens the lane and holds it until the returned release. */
    open(): Promise<() => void>
    readonly transportFailure?: {
      snapshot(): number
      report(generation: number): void
    }
  }
}): DaemonChannelClient => {
  const report = reporterOf(options.report)
  const timers = options.timers ?? realTimers
  const now = options.now ?? Date.now
  const fetchUnix = options.fetch ?? (fetch as UnixFetch)
  const requestTimeoutMs = options.requestTimeoutMs ?? DAEMON_REQUEST_TIMEOUT_MS
  const idleReadTimeoutMs = options.idleReadTimeoutMs ?? IDLE_READ_TIMEOUT_MS
  const bulkLane = (() => {
    if (options.bulk === undefined) return undefined
    const { bulk, transportFailure: _interactive, ...shared } = options
    return {
      open: bulk.open,
      client: createDaemonChannelClient({
        ...shared,
        socketPath: bulk.socketPath,
        deadlinesToRetire: BULK_DEADLINES_TO_RETIRE,
        ...(bulk.transportFailure === undefined ? {} : { transportFailure: bulk.transportFailure }),
      }),
    }
  })()
  /** The stable refusal, carrying why: the connection state the desk shows
   *  names the reason, and the cause rides for the log. */
  const unavailable = (reason?: ConnectionFailureReason, cause?: unknown): MachineUnavailable =>
    new MachineUnavailable({
      machineId: options.machineId,
      ...(reason === undefined ? {} : { reason }),
      ...(cause === undefined ? {} : { cause }),
    })
  /** A protocol refusal as the stable refusal: skew when the hello named
   *  another build, refused otherwise; each streak is logged once. */
  const refused = (error: ProtocolRefusal, path: string): MachineUnavailable => {
    const skew = error instanceof BuildSkewRefusal
    noteRefusal(
      `[tend] machine ${options.machineId} ${skew ? "answered from another build" : "refused the protocol"} on ${path}: ${error.message}`,
      error,
    )
    return unavailable(skew ? "skew" : "refused", error)
  }
  const reportTransportFailure = (generation: number | undefined): void => {
    if (generation === undefined) return
    try {
      options.transportFailure?.report(generation)
    } catch {
      /* Diagnosis must never replace the channel's stable refusal. */
    }
  }
  /* The speakable "machine unreachable" collapse is the contract, but the
     underlying fault (refusal, reset, bug) must stay observable. Log the
     first failure of a streak only: a machine that is simply down would
     otherwise spam on every poll. */
  let lastLoggedFault: string | undefined
  /* Refusals keep their own streak: a refused stream still opened its
     socket, so the transport streak alone would log every retry. The
     streak ends when the peer speaks well again — an accepted answer or a
     delivered snapshot. */
  let lastLoggedRefusal: string | undefined
  const noteFault = (line: string, error: unknown): void => {
    if (line === lastLoggedFault) return
    lastLoggedFault = line
    report(line, error)
  }
  const noteRefusal = (line: string, error: unknown): void => {
    if (line === lastLoggedRefusal) return
    lastLoggedRefusal = line
    report(line, error)
  }
  type DeadlineEvidence = {
    generation: number; firstAt: number; firstPath: string; failures: number; distinct: boolean
  }
  type DeadlineProbe = { generation: number; controller: AbortController; promise: Promise<void> }
  let deadlineEvidence: DeadlineEvidence | undefined
  let deadlineProbe: DeadlineProbe | undefined
  let successEpoch = 0
  let reportedDeadlineGeneration: number | undefined
  let consecutiveDeadlines: { generation: number; count: number } | undefined

  const resetDeadlineEvidence = (generation: number | undefined): void => {
    if (generation === undefined || options.transportFailure?.snapshot() !== generation) return
    successEpoch += 1
    deadlineEvidence = undefined
    consecutiveDeadlines = undefined
    reportedDeadlineGeneration = undefined
    if (deadlineProbe !== undefined && deadlineProbe.generation <= generation) deadlineProbe.controller.abort()
  }

  const request = async (
    path: string,
    init: RequestInit = {},
    transportGeneration = options.transportFailure?.snapshot(),
    callerSignal?: AbortSignal,
    unary = true,
  ): Promise<Response> => {
    try {
      const response = await fetchUnix(`http://tend.local${path}`, {
        ...init,
        unix: options.socketPath,
      })
      lastLoggedFault = undefined
      return response
    } catch (error) {
      // Our own request deadline proves only that this response was slow.
      // Retiring the shared SSH master here drops unrelated live streams.
      if (!init.signal?.aborted) {
        reportTransportFailure(transportGeneration)
      }
      const deadline = init.signal?.reason === CHANNEL_DEADLINE
      if (deadline && unary) await observeUnaryDeadline(path, transportGeneration, callerSignal)
      noteFault(`[tend] machine ${options.machineId} request to ${path} failed: ${messageOf(error)}`, error)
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
    const timeout = timers.setTimeout(() => {
      controller.abort(CHANNEL_DEADLINE)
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
    callerSignal?: AbortSignal,
  ): Promise<T> => {
    try {
      const body = await read()
      if (!signal.aborted) resetDeadlineEvidence(transportGeneration)
      return body
    } catch (error) {
      if (error instanceof DaemonStreamCleanupError) throw error
      /* Headers arriving does not prove the forwarded path survived through
         the body. A reset retires the exact master used; a request deadline
         or caller cancellation is not transport evidence. */
      if (!signal.aborted) reportTransportFailure(transportGeneration)
      else if (signal.reason === CHANNEL_DEADLINE && path !== undefined) await observeUnaryDeadline(path, transportGeneration, callerSignal)
      throw unavailable(signal.reason === CHANNEL_DEADLINE ? "deadline" : "transport", error)
    }
  }

  const discardResponse = async (response: Response): Promise<void> => {
    try { await response.body?.cancel() }
    catch (error) { throw new DaemonStreamCleanupError(unavailable().message, { cause: error }) }
  }
  const responseText = async (response: Response, signal: AbortSignal, maximumBytes?: number): Promise<string> => {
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
        reading = reader.read()
        const { value, done } = await reading
        if (signal.aborted) throw unavailable()
        if (done) break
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

  const probeForward = async (signal: AbortSignal): Promise<boolean> => {
    try {
      await bounded(signal, async probeSignal => {
        const response = await fetchUnix("http://tend.local/v1/health", { unix: options.socketPath, signal: probeSignal })
        // A complete HTTP answer proves that this forward carried a round trip.
        // An application refusal is not a reason to restart its SSH master.
        await responseText(response, probeSignal, 4 * 1024)
      })
      return true
    } catch (error) {
      if (error instanceof DaemonStreamCleanupError) report(`[tend] the health probe of "${options.machineId}" could not release its response:`, error)
      return false
    }
  }

  const retireAfterConsecutiveDeadlines = (generation: number, deadlinesToRetire: number): void => {
    if (consecutiveDeadlines?.generation !== generation) consecutiveDeadlines = { generation, count: 0 }
    consecutiveDeadlines.count += 1
    if (consecutiveDeadlines.count < deadlinesToRetire) return
    consecutiveDeadlines = undefined
    reportedDeadlineGeneration = generation
    report(`[tend] the bulk lane of "${options.machineId}" missed ${deadlinesToRetire} consecutive deadlines; retiring transport generation ${generation}.`)
    reportTransportFailure(generation)
  }

  const observeUnaryDeadline = async (path: string, generation: number | undefined, callerSignal?: AbortSignal): Promise<void> => {
    if (generation === undefined || callerSignal?.aborted || options.transportFailure?.snapshot() !== generation ||
        reportedDeadlineGeneration === generation) return
    if (options.deadlinesToRetire !== undefined) {
      retireAfterConsecutiveDeadlines(generation, options.deadlinesToRetire)
      return
    }
    const instant = now()
    if (deadlineEvidence === undefined || deadlineEvidence.generation !== generation ||
        instant < deadlineEvidence.firstAt || instant - deadlineEvidence.firstAt > requestTimeoutMs * 6) {
      deadlineEvidence = { generation, firstAt: instant, firstPath: path, failures: 0, distinct: false }
    }
    const evidence = deadlineEvidence
    evidence.failures = Math.min(INDEPENDENT_DEADLINES_TO_PROBE, evidence.failures + 1)
    evidence.distinct ||= path !== evidence.firstPath
    if (evidence.failures < INDEPENDENT_DEADLINES_TO_PROBE || !evidence.distinct) return
    while (deadlineProbe !== undefined) {
      const running = deadlineProbe
      if (running.generation === generation) { await running.promise; return }
      running.controller.abort()
      await running.promise
      if (deadlineEvidence !== evidence || callerSignal?.aborted || options.transportFailure?.snapshot() !== generation) return
    }
    // The first failed call owns the probe through its actual completion;
    // concurrent failures join that promise instead of starting extra work.
    const completed = Promise.withResolvers<void>()
    const probe: DeadlineProbe = { generation, controller: new AbortController(), promise: completed.promise }
    const epoch = successEpoch
    const signal = callerSignal === undefined ? probe.controller.signal : AbortSignal.any([callerSignal, probe.controller.signal])
    deadlineProbe = probe
    try {
      const answered = await probeForward(signal)
      if (signal.aborted || successEpoch !== epoch || options.transportFailure?.snapshot() !== generation) return
      if (answered) resetDeadlineEvidence(generation)
      else {
        deadlineEvidence = undefined
        reportedDeadlineGeneration = generation
        report(`[tend] the forward of "${options.machineId}" did not answer a health probe after independent request deadlines; retiring transport generation ${generation}.`)
        reportTransportFailure(generation)
      }
    } finally {
      if (signal.aborted && deadlineEvidence === evidence) deadlineEvidence = undefined
      if (deadlineProbe === probe) deadlineProbe = undefined
      completed.resolve()
    }
  }

  return {
    registerPublicationOwner: async (input, callOptions) => bounded(callOptions?.signal, async signal => {
      if (input.version !== 1 || !/^[A-Za-z0-9][A-Za-z0-9_-]*$/.test(input.ownerId) || Buffer.byteLength(input.ownerId) > 128 ||
          typeof input.machineId !== "string" || !input.machineId || Buffer.byteLength(input.machineId) > 512 || /[\0\r\n]/.test(input.machineId) || !/^[0-9a-f]{64}$/.test(input.credential)) throw unavailable()
      const transportGeneration = options.transportFailure?.snapshot()
      const response = await request("/v1/source-publications/register-owner", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(input), signal }, transportGeneration, callOptions?.signal)
      const body = await readResponseBody(signal, transportGeneration, () => responseText(response, signal, 4 * 1024), "/v1/source-publications/register-owner", callOptions?.signal)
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
        }, generation, callOptions?.signal)
        if (response.status !== 200 || contentType(response) !== "application/json") {
          await discardResponse(response)
          throw unavailable()
        }
        const text = await readResponseBody(signal, generation, () => responseText(response, signal, MACHINE_SEAL_BINDING_MAX_BYTES), MACHINE_SEAL_BINDING_PATH, callOptions?.signal)
        let value: unknown
        try { value = JSON.parse(text) } catch { throw unavailable() }
        const binding = decodeMachineSealBinding(value, expected)
        if (binding === undefined) throw unavailable()
        return binding
      })
    },
    rpc: async (name, input, callOptions) => {
      if (!namePattern.test(name) || !isRecord(input)) throw unavailable()
      if (callOptions?.lane === "bulk" && bulkLane !== undefined) {
        const { lane: _lane, ...laneOptions } = callOptions
        let release: () => void
        try {
          release = await bulkLane.open()
        } catch (error) {
          noteFault(`[tend] machine ${options.machineId} bulk lane could not open: ${messageOf(error)}`, error)
          throw unavailable("transport", error)
        }
        try {
          return await bulkLane.client.rpc(name, input, laneOptions)
        } finally {
          release()
        }
      }
      if (
        callOptions?.forwardedAgent !== undefined &&
        !/^actions\.[^.]+\.[^.]+$/.test(name)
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
      const transportGeneration = options.transportFailure?.snapshot()
      return bounded(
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
            body: JSON.stringify(input),
            signal,
          }, transportGeneration, callOptions?.signal)
          const encodedObject = isStreamObjectContentType(contentType(response))
          if (contentType(response) !== "application/json" && !encodedObject) {
            await discardResponse(response)
            throw unavailable()
          }
          const body = await readResponseBody(
            signal,
            transportGeneration,
            () => responseText(response, signal, encodedObject ? Math.min(maximumResponseBytes ?? STREAM_INPUT_MAX_BYTES, STREAM_INPUT_MAX_BYTES) : maximumResponseBytes),
            `/v1/rpc/${name}`, callOptions?.signal,
          )
          let answer: unknown
          try {
            answer = encodedObject ? await decodeStreamObjectText(body) : JSON.parse(body)
          } catch (error) {
            if (error instanceof StreamObjectError) throw new StreamObjectError(error.code, "The remote daemon refused the encoded answer.")
            /* A complete malformed answer is a protocol refusal, not proof
               that the shared SSH transport broke underneath the request. */
            throw unavailable()
          }
          if (response.status === 200) { lastLoggedRefusal = undefined; return answer }
          if (response.status === 400) {
            try {
              const outer = exact(answer, ["error"])
              const typed = isRecord(outer.error) && Object.hasOwn(outer.error, "code")
              const error = exact(outer.error, typed ? ["code", "message"] : ["message"])
              const message = expectString(error.message)
              if (message.length === 0 || message.length > 1_024) {
                throw unavailable()
              }
              if (typed) {
                const failure = decodeConversationReadFailure(error.code, message) ?? decodeStationRefusal(error.code, message)
                if (!failure) refuse()
                throw failure
              }
              throw new Error(message)
            } catch (error) {
              if (error instanceof ProtocolRefusal) throw refused(error, `/v1/rpc/${name}`)
              throw error
            }
          }
          throw unavailable()
        },
        deadlineMs ?? (name === "host.activate" ? Math.max(requestTimeoutMs, HOST_ACTIVATION_TIMEOUT_MS) : requestTimeoutMs),
      )
    },
    view: async (stationId, fingerprint, callOptions) => {
      if (!STATION_ID.test(stationId) || !fingerprintPattern.test(fingerprint)) {
        throw unavailable()
      }
      const transportGeneration = options.transportFailure?.snapshot()
      return bounded(callOptions?.signal, async (signal) => {
        const response = await request(`/v1/views/${stationId}/${fingerprint}`, {
          signal,
        }, transportGeneration, callOptions?.signal)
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
          () => responseText(response, signal),
          `/v1/views/${stationId}/${fingerprint}`, callOptions?.signal,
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
        try { output?.close() } catch { /* already cancelled */ }
      }
      const owner = parent.child(() => {
        abort.abort()
        void owner.close().then(closeOutput, closeOutput)
      })
      owner.own(async () => {
        // Header acquisition retains custody even when foreign fetch ignores abort.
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
      // Only headers have a deadline; the accepted stream keeps this abort signal.
      const path = `/v1/sessions/${sessionId}/conversation/stream`
      try {
        const answering = request(path, { signal: abort.signal }, transportGeneration, undefined, false)
        const response = await withDeadline(answering, {
          ms: requestTimeoutMs,
          timers,
          /* The abort makes the fetch itself reject through `request` as a
             deadline; that settlement is adopted rather than left unobserved. */
          expired: () => { abort.abort(CHANNEL_DEADLINE); return answering },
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
              /* The hosting daemon says "still here" every minute on a quiet
                 conversation; silence past the idle bound is a dead tunnel,
                 not a quiet one. */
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
              /* A source that failed has ended; a silent one is still open
                 and is cancelled by the owner's drain. */
              ended = !silent
              if (!abort.signal.aborted) reportTransportFailure(transportGeneration)
              await owner.close()
              return
            }
            if (result.done) {
              ended = true
              await owner.close()
            } else if (owner.accepting) controller.enqueue(result.value)
          },
          cancel() { return owner.close() },
        })
      } catch (error) {
        acquired.resolve()
        // The stable refusal is primary; a failed drain remains on its owner/root.
        await owner.close().catch(() => undefined)
        throw error
      }
    },
    readSnapshots: async (handlers) => {
      let opened = false
      let closeReason: "backpressure" | undefined
      const transportGeneration = options.transportFailure?.snapshot()
      try {
        /* The header fetch is bounded like a unary call: a tunnel that
           accepts the connect and never answers used to park the machine
           forever, with `failedOpens` never counting the open that failed. */
        const headers = new AbortController()
        const headerSignal = handlers.signal === undefined
          ? headers.signal
          : AbortSignal.any([handlers.signal, headers.signal])
        const answering = request("/v1/board/stream", { signal: headerSignal }, transportGeneration, handlers.signal, false)
        const response = await withDeadline(answering, {
          ms: requestTimeoutMs,
          timers,
          expired: () => { headers.abort(CHANNEL_DEADLINE); return answering },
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
              /* A quiet stream saying it is still there. */
              if (!hasExactKeys(line.record, STREAM_ENVELOPE_KEYS)) refuse()
              return
            }
            if (line.type === "hello") {
              const identity = envelope.hello(line)
              /* Same or newer by order (CS-04): the provisioner upgrades an
                 older daemon before a stream is ever opened, so an older or
                 nonsensical hello here is a daemon this build must not
                 read. A newer one is adopted; if its snapshot then proves
                 undecodable, the skew surfaces below as the refusal. */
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

          /* One read, under the silence bound. Expiry refuses with the same
             protocol refusal any other fault would raise. */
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
                /* Silence is a deadline, not a refusal: the state the desk
                   shows must say the connection went silent, as the
                   conversation stream's idle bound already does. */
                throw unavailable("deadline", new ProtocolRefusal("the board stream went silent past its idle bound"))
              },
            })
          }

          let codecFailure: StreamObjectError | undefined
          let codecClosed = false
          let semanticFailure: { error: unknown } | undefined
          decoder = createStreamObjectConsumer({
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
            const chunk = await readChunk()
            if (chunk.done) break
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
          /* A completed or rejected protocol/handler must release its accepted
             channel. Awaiting cancellation keeps that body inside the stream
             owner; stable primary selection keeps cleanup from replacing the
             protocol or handler failure that caused retirement. */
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
        /* An already-tagged unavailability passes through untouched;
           anything else collapses into it. */
        if (isMachineUnavailable(error, options.machineId)) throw error
        throw unavailable("transport", error)
      } finally {
        if (opened || !handlers.signal?.aborted) handlers.onClosed(closeReason)
      }
    },
  }
}
