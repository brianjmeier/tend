import { countLoad, UNWATCHED, type LoadKind, type MainThreadWatch } from "../runtime/main-thread-watch"
import { encodedJsonOf } from "./encoded-answer"
import { armDeadline, type ArmedDeadline } from "../../../../packages/protocol/src/deadline"
import { MACHINE_SEAL_BINDING_PATH, MACHINE_SEAL_BINDING_MAX_BYTES, decodeMachineSealBinding, decodeMachineSealBindingRequest, type MachineSealBindingRequest, type MachineSealBinding } from "../machines/machine-endpoint"
import { MACHINE_GRANT_MAX_BYTES, MACHINE_GRANT_PATH, MachineGrantCapabilityError, MachineGrantUnseededError, type MachineGrantOwner } from "../machines/machine-device-grants"
import { MachineUnavailable, machineFailureWire } from "../machines/machine-failures"
import { StationBuilding } from "../stations/station-building"
import { acceptsStreamObjects } from "../../../../packages/protocol/src/stream-objects"
import { createConversationPager } from "../conversations/conversation-pages"
import { ConversationReadFailure } from "../../../../packages/protocol/src/conversation-pages"
import { messageOf } from "../../../../packages/protocol/src/errors"
import { refusalSentenceOf } from "../../../../packages/protocol/src/refusal-sentence"
import { type CapabilitiesUnsettled, CREDENTIAL_CANNOT_REACH, CREDENTIAL_INVALID, isStationRefusal, StationLoadPending } from "../../../../packages/protocol/src/station-refusals"
import { sessionRefusalCodeOf } from "../../../../packages/protocol/src/session-refusals"
import { isIdentityRevisionMoved } from "../../../../packages/tend/src/identity-revision"
import { wireOfIdentityRevisionMoved } from "../../../../packages/protocol/src/identity-revision-wire"
import { STREAM_BOARD_MAX_BYTES, STREAM_CHAT_MAX_BYTES, STREAM_OBJECT_CONTENT_TYPE, StreamObjectError } from "../../../../packages/protocol/src/stream-objects"
import { createLatestObjectStream, createObjectEncodingRuntime } from "./object-encoding"
import { encodeConversationEvents, encodeFiniteObject } from "./encoded-events"

import {
  decodeDiagnosticHeaders,
  type DiagnosticContextV1,
  type DiagnosticDropReason,
  type DiagnosticOutcome,
} from "../../../../packages/protocol/src/diagnostic-context"
import {
  newSpanId,
  TRACE_PROCEDURE_PATTERN,
  traceCorrelation,
  type TraceAttributes,
  type TraceOutcome,
  type TraceStage,
} from "../../../../packages/protocol/src/trace-record"
import { Effect } from "effect"
import { DaemonStartupInterrupted, type DaemonScope } from "../runtime/daemon-runtime"
import { ForeignWorkUnjoinedError } from "../runtime/foreign-work"
import { OWNER_STOP_BOUND_MS } from "../runtime/shutdown-budget"
import type { TraceCapture } from "../runtime/trace-capture"
import { createHash } from "node:crypto"
import { preparePrivateUnixSocketPublication } from "./private-unix-listener"
import { createAttachmentRoutes } from "./attachment-routes"
import type { AttachmentBackend } from "../sessions/terminal-attachments"
import { ATTACHMENT_ROUTE_PREFIX } from "../../../../packages/protocol/src/attachment-wire"

import type { ConversationStreamLine, UpdateLease } from "../conversations/conversation-host"
import type { ConversationState } from "../conversations/conversation-state"
import { createConversationStreamSource } from "../conversations/conversation-stream"
import { createStateSnapshotSource } from "../state/daemon-snapshot-projections"
import {
  type StoredInvocationAnswer,
  type WireSnapshot,
} from "../state/state-document"
import type { StateWriter } from "../state/state-writer"
import type { SnapshotSource } from "../../../../packages/protocol/src/snapshot-merge"
import { STATION_VIEW_ROUTE_PATTERN } from "../../../../packages/protocol/src/station-view-surface"
import type { ViewStore } from "../stations/station-view-store"
import type { PairedPhone } from "./caller"
import type { ArmRoutes } from "../phone/phone-gateway"
import { decodeForwardedAgent, isForwardedAgentProcedure } from "./daemon-forwarded-agent"
import { stationToolNameFor, TEND_TOOL_DEFINITIONS } from "../../../../packages/tend/src/index"
import {
  isRecord,
  TEND_BUILD_ID,
  type ArtifactGeneration,
  WIRE_PROTOCOL_VERSION,
} from "../../../../packages/protocol/src/wire-vocabulary"
import { createStreamEnvelopeWriter } from "../../../../packages/protocol/src/stream-envelope"
import { reporterOf, reportOnChange, type StateReport } from "../runtime/report"
import { withoutDraftCommentsSource } from "../boards/draft-privacy"
import type { OwnerClock } from "../runtime/timers"
import { watchToolList, type ToolListFeed } from "./tool-list-feed"


const MAX_STORED_INVOCATIONS = 512
const stationViewRoutePattern = new RegExp(STATION_VIEW_ROUTE_PATTERN)
type WireArm = "socket" | "gateway"
const WATCHED_FAILURES = /^(?:sessions\.(?:send|prompt)|board\.comments\.[a-z]+|tools)$/u

export type { PairedPhone } from "./caller"
const globallyOpenReadProcedures = new Set([
  "sessions.archived",
  "sessions.attach",
])

export type ProcedureExecutionContext = {
  readonly diagnostics?: DiagnosticContextV1
  readonly invocationId?: string
  readonly retainedInvocationId?: string
  readonly caller?: ProcedureCaller
  readonly signal?: AbortSignal
}

type ProcedureAuthorization =
  | { readonly kind: "user" }
  | ({ readonly kind: "device" } & PairedPhone)
  | {
      readonly kind: "agent"
      readonly token: string
      readonly credentialEpoch?: string
    }
  | {
      readonly kind: "forwarded-agent"
      readonly sessionId: string
      readonly stationId: string
      readonly callsign: string
      readonly credentialEpoch?: string
    }

export type ProcedureCaller =
  | { readonly kind: "user" }
  | ({ readonly kind: "device" } & PairedPhone)
  | {
      readonly kind: "agent"
      readonly sessionId: string
      readonly stationId: string
      readonly callsign: string
      readonly token: string
      readonly credentialEpoch?: string
    }
  | {
      readonly kind: "agent"
      readonly sessionId: string
      readonly stationId: string
      readonly callsign: string
      readonly forwarded: true
      readonly credentialEpoch?: string
    }

const callerOfCall = (caller: ProcedureCaller | undefined): string => {
  if (caller?.kind !== "agent") return ""
  if ("forwarded" in caller) return ` forwarded from station "${caller.stationId}"`
  return ` from station "${caller.stationId}"`
}

export type Procedure = ((
  input: unknown,
  execution?: ProcedureExecutionContext,
) => Promise<unknown>) & { readonly encoding?: "objects" }

export const objectProcedure = (run: Procedure): Procedure => Object.assign(run, { encoding: "objects" as const })

const CAPABILITIES_UNSETTLED: CapabilitiesUnsettled["code"] = "capabilities-unsettled"

export class ProcedureInfrastructureFailure extends Error {}

export type DaemonServer = {
  diagnosticDrops(): Readonly<Record<DiagnosticDropReason, number>>
  stop(): Promise<void>
  arm: ArmRoutes
}

const speakable = (error: unknown): string => refusalSentenceOf(messageOf(error))

export const errorResponse = (
  message: string,
  refusal?: { status: number; code: string },
): Response =>
  Response.json(
    { error: refusal === undefined ? { message } : { code: refusal.code, message } },
    { status: refusal?.status ?? 400 },
  )

const infrastructureResponse = (failure?: unknown): Response => {
  if (!(failure instanceof ProcedureInfrastructureFailure) || failure.message === "") return new Response(null, { status: 500 })
  if (failure.cause instanceof MachineUnavailable) return Response.json({ error: machineFailureWire(failure.cause, failure.message) }, { status: 500 })
  if (failure.cause instanceof StationLoadPending) return Response.json({ error: { code: failure.cause.code, message: failure.message } }, { status: 500 })
  return Response.json({ error: { message: failure.message } }, { status: 500 })
}

const answerResponse = (answer: StoredInvocationAnswer): Response => {
  if (answer.outcome === "result") return new Response(encodedJsonOf(answer.result, JSON.stringify), { headers: { "content-type": "application/json;charset=utf-8" } })
  if ("moved" in answer) return Response.json({ error: { code: answer.code, message: answer.message, moved: answer.moved } }, { status: 400 })
  if ("machine" in answer) return Response.json({ error: { code: answer.code, message: answer.message, machine: answer.machine } }, { status: 400 })
  if (answer.code === undefined) return errorResponse(answer.message)
  return errorResponse(answer.message, { status: 400, code: answer.code })
}

type RpcTrace = {
  stage(stage: Exclude<TraceStage, "outcome">, outcome: TraceOutcome, attributes?: TraceAttributes): void
  answered(answer: StoredInvocationAnswer, replay: boolean): void
  finish(status: number, cancelled: boolean): void
}

const callerKind = (caller: ProcedureCaller): NonNullable<TraceAttributes["caller"]> =>
  caller.kind === "agent" && "forwarded" in caller ? "forwarded-agent" : caller.kind

const openRpcTrace = (
  capture: TraceCapture,
  context: DiagnosticContextV1,
  arm: WireArm,
  name: string,
  arrivedAt: number,
  now: () => number,
): RpcTrace => {
  const { traceId, parentSpanId } = traceCorrelation(context)
  const spanId = newSpanId()
  const base: TraceAttributes = { arm, ...(TRACE_PROCEDURE_PATTERN.test(name) ? { procedure: name } : {}) }
  let previous = arrivedAt
  let answer: { readonly outcome: TraceOutcome; readonly replay: boolean } | undefined
  const emit = (stage: TraceStage, outcome: TraceOutcome, attributes: TraceAttributes = {}) => {
    const end = now()
    capture.record({
      schemaVersion: 1, traceId, spanId, parentSpanId, name: "daemon.rpc", stage,
      start: previous, end, outcome, attributes: { ...base, ...attributes },
    })
    previous = end
  }
  return {
    stage: emit,
    answered: (stored, replay) => { answer = { outcome: stored.outcome === "result" ? "ok" : "error", replay } },
    finish: (status, cancelled) => emit(
      "outcome",
      status >= 500 ? (cancelled ? "cancelled" : "unavailable") : status === 200 ? "ok" : answer?.outcome ?? "refused",
      { status, ...(status < 500 && answer !== undefined ? { replay: answer.replay } : {}) },
    ),
  }
}

const invocationRecord = (
  entries: ReadonlyArray<readonly [string, StoredInvocationAnswer]>,
): Record<string, StoredInvocationAnswer> => {
  const record = Object.create(null) as Record<string, StoredInvocationAnswer>
  for (const [id, answer] of entries) record[id] = answer
  return record
}

export type DaemonListen = (options: Bun.Serve.UnixServeOptions<undefined> & {
  idleTimeout: number
  fetch(request: Request): Promise<Response>
}) => Bun.Server<undefined>

// Bun 1.3.5 types omit the runtime-supported Unix idleTimeout field.
export const bunListen: DaemonListen = options =>
  Bun.serve(options as unknown as Bun.Serve.Options<undefined>)

export const STREAM_KEEPALIVE_MS = 60_000
export const PUBLICATION_BODY_TIMEOUT_MS = 5_000

export type ServerClock = OwnerClock

export type UpdateWaiting = { readonly conversations: number; readonly remote: number; readonly deploy: string | null }
export type UpdateHolds = {
  waiting(): UpdateWaiting
  holdIfIdle(): UpdateLease | undefined
  hold(signal: AbortSignal): Promise<UpdateLease>
  holdForced(signal: AbortSignal): Promise<UpdateLease>
  onCommittedClose(): void
}

const UPDATE_WAIT_LINE_MS = 5_000
const UPDATE_IDLE_POLL_MS = 250

export const startDaemonServer = async (options: {
  scope: DaemonScope
  conversationPager?: ReturnType<typeof createConversationPager>
  socketPath: string
  artifactGeneration?: ArtifactGeneration
  writer: StateWriter
  snapshots?: SnapshotSource
  gatewaySnapshots?: SnapshotSource
  subscribeToolChanges?: (listener: () => void) => () => void
  subscribeRelists?: (listener: (sessionId: string) => void) => () => void
  agentToolInputs?: (sessionId: string) => string | undefined
  agentBridgeClosed?: (child: { readonly sessionId: string; readonly token: string }) => void
  procedures: Record<string, Procedure>
  machineSealBinding?: (expected: MachineSealBindingRequest) => Omit<MachineSealBinding, "daemonInstanceId"> | undefined
  /** Private managed-channel grant owner; never part of the SDK or phone arm. */
  machineGrants?: MachineGrantOwner
  publicationRpc?: (method: "list" | "read" | "settle" | "references" | "reconcile-authority", credential: string, input: unknown) => Promise<unknown>
  registerPublicationOwner?: (input: unknown) => Promise<unknown>
  listen?: DaemonListen
  attachmentBackend: AttachmentBackend
  views?: ViewStore
  gatewayViews?: ViewStore
  resolveProcedure?: (name: string) => Procedure | undefined
  /** A `<server>.<tool>` name reaching a proxied MCP server, for sessions and the person alike. */
  proxiedProcedure?: (name: string) => Procedure | undefined
  conversations?: {
    subscribe(
      id: string,
      listener: (line: ConversationStreamLine) => void,
    ): () => void
    transcript(id: string): ConversationState | undefined
  }
  updates?: UpdateHolds
  conversationStreamProxy?: (
    sessionId: string,
    scope: DaemonScope,
  ) => Promise<ReadableStream<Uint8Array> | undefined>
  refuseConversationStream?: (sessionId: string) => boolean
  resolveAgent?: (
    token: string,
  ) => { sessionId: string; stationId: string; callsign: string } | undefined
  resolveStartingAgent?: (
    token: string,
  ) =>
    | {
        sessionId: string
        stationId: string
        publication: Promise<void>
      }
    | undefined
  keepaliveMs?: number
  clock: ServerClock
  mainThread?: MainThreadWatch
  randomId: () => string
  traces?: TraceCapture
  report?: (message: string, error: unknown) => void
}): Promise<DaemonServer> => {
  const { socketPath, writer, procedures } = options
  const report = reporterOf(options.report)
  let acceptingRpc = true
  let server: Bun.Server<undefined> | undefined
  let serverStopping: Promise<void> | undefined
  const nativeAcquired = Promise.withResolvers<void>()
  let nativeClosing: Promise<void> | undefined
  const stopNative = (): Promise<void> => serverStopping ??= (async () => { await server?.stop(true) })()
  const joinNativeStop = (): Promise<void> => nativeClosing ??= (async () => {
    await nativeAcquired.promise
    await stopNative()
  })()
  const scope = options.scope.child(() => {
    acceptingRpc = false
    if (server !== undefined) {
      // The finalizer below owns this rejection and joins a late acquisition.
      serverStopping = stopNative()
    }
  })
  scope.own(joinNativeStop)
  try {
  const conversationProxies = scope.child()
  const streams = scope.child()
  const handlers = scope.child()
  const daemonInstanceId = options.randomId()
  const conversationPager = options.conversationPager ?? createConversationPager({ incarnation: daemonInstanceId })
  if (options.conversationPager === undefined) scope.own(() => conversationPager.close())
  const objectEncoding = createObjectEncodingRuntime({ scope, report })
  const snapshots: SnapshotSource =
    options.snapshots ?? createStateSnapshotSource(writer)
  const gatewaySnapshots = options.gatewaySnapshots ?? snapshots
  const credentialedSnapshots = withoutDraftCommentsSource(snapshots)
  const deploymentIdentity =
    options.artifactGeneration === undefined
      ? {}
      : { artifactGeneration: options.artifactGeneration }
  const inFlightInvocations = new Map<string, Promise<StoredInvocationAnswer>>()
  const attachmentRoutes = createAttachmentRoutes({
    scope,
    timers: options.clock,
    command: async id => {
      const attach = procedures["sessions.attach"]
      if (attach === undefined) throw new Error("Terminal attachments are unavailable on this daemon.")
      return attach({ id }, { caller: { kind: "user" } })
    },
    spawn: options.attachmentBackend,
  })
  const completedInvocations = new Map<string, StoredInvocationAnswer>()
  const agentDirectProcedures = new Set<string>(
    TEND_TOOL_DEFINITIONS.filter((definition) => "agent" in definition).map(
      ({ name }) => name,
    ),
  )

  const authorizationFor = (
    name: string,
    request: Request,
    needsCredentialEpoch: boolean,
  ): ProcedureAuthorization => {
    const authorization = request.headers.get("authorization")
    if (authorization?.startsWith("Tend-Forwarded ")) {
      const caller = decodeForwardedAgent(authorization)
      if (
        caller === undefined ||
        !isForwardedAgentProcedure(name) ||
        (caller.credentialEpoch !== undefined) !== needsCredentialEpoch
      ) {
        throw new Error("The forwarded agent identity is invalid.")
      }
      return { kind: "forwarded-agent", ...caller }
    }
    if (globallyOpenReadProcedures.has(name)) return { kind: "user" }
    if (authorization === null) return { kind: "user" }
    const match = /^Bearer ([0-9a-f]{32})$/.exec(authorization)
    if (match === null) {
      throw new Error(CREDENTIAL_INVALID)
    }
    const token = match[1]!
    const credentialEpoch = needsCredentialEpoch
      ? createHash("sha256").update(token).digest("hex")
      : undefined
    return {
      kind: "agent",
      token,
      ...(credentialEpoch === undefined ? {} : { credentialEpoch }),
    }
  }

  const activeCallerFor = (
    authorization: ProcedureAuthorization,
  ): ProcedureCaller | undefined => {
    if (authorization.kind === "forwarded-agent") {
      return {
        kind: "agent",
        sessionId: authorization.sessionId,
        stationId: authorization.stationId,
        callsign: authorization.callsign,
        forwarded: true,
        ...(authorization.credentialEpoch === undefined
          ? {}
          : { credentialEpoch: authorization.credentialEpoch }),
      }
    }
    if (authorization.kind !== "agent") return authorization
    const identity = options.resolveAgent?.(authorization.token)
    if (identity === undefined) {
      return undefined
    }
    return {
      ...authorization,
      ...identity,
    }
  }

  const callerForUnstoredCall = async (
    authorization: ProcedureAuthorization,
  ): Promise<ProcedureCaller | undefined> => {
    if (authorization.kind !== "agent") return activeCallerFor(authorization)
    const starting = options.resolveStartingAgent?.(authorization.token)
    if (starting !== undefined) await starting.publication
    return activeCallerFor(authorization)
  }

  const awaitStartingPublication = async (
    authorization: ProcedureAuthorization,
  ): Promise<void> => {
    if (authorization.kind !== "agent") return
    await options.resolveStartingAgent?.(authorization.token)?.publication
  }

  const agentMayCall = (name: string, caller: ProcedureCaller): boolean => {
    if (caller.kind !== "agent") return true
    if ("forwarded" in caller) return isForwardedAgentProcedure(name)
    if (name === "tools" || name === "permissions.judge" || agentDirectProcedures.has(name)) {
      return true
    }
    const proxied = options.proxiedProcedure?.(name)
    if (proxied !== undefined && (!Object.hasOwn(procedures, name) || procedures[name] === proxied)) return true
    const segments = name.split(".")
    return (
      segments.length === 3 &&
      segments[0] === "actions"
    )
  }


  const keepaliveMs = options.keepaliveMs ?? STREAM_KEEPALIVE_MS
  const timers = options.clock
  const bodyTimeout = (expired: () => void): (() => void) => {
    const handle = timers.setTimeout(expired, PUBLICATION_BODY_TIMEOUT_MS)
    return () => timers.clearTimeout(handle)
  }
  type StreamLifetime = {
    retired: boolean
    stop?: () => Promise<void>
    complete(): void
  }
  type KeptAliveEnd = "cancel" | "close" | "error" | "source-error"
  type AgentToolFeed = ToolListFeed & { readonly hungUp: () => void }

  const keptAlive = (
    lifetime: StreamLifetime,
    stream: ReadableStream<Uint8Array>,
    keepalive: () => Uint8Array,
    ms: number,
    onStop?: (kind: KeptAliveEnd) => void,
  ): ReadableStream<Uint8Array> => {
    const reader = stream.getReader()
    let handle: unknown
    let out!: ReadableStreamDefaultController<Uint8Array>
    let reading: ReturnType<typeof reader.read> | undefined
    let awaitingSource = false
    let finishing: Promise<void> | undefined
    let stopped = false
    let sourceClosed = false
    const clear = () => {
      if (handle !== undefined) timers.clearTimeout(handle)
      handle = undefined
    }
    const finish = (kind: KeptAliveEnd, reason?: unknown) => {
      if (finishing !== undefined) return finishing
      const completion = Promise.withResolvers<void>()
      finishing = completion.promise
      stopped = true
      clear()
      if (kind === "close") out.close()
      if (kind === "error" || kind === "source-error") out.error(reason)
      void (async () => {
        const failures: unknown[] = []
        try {
          onStop?.(kind)
        } catch (error) {
          failures.push(error)
        }
        try {
          if (kind !== "source-error") await reader.cancel(reason)
        } catch (error) {
          failures.push(error)
        } finally {
          await reading?.catch(() => undefined)
          reader.releaseLock()
          lifetime.complete()
        }
        if (failures.length === 1) throw failures[0]
        if (failures.length > 1) throw new AggregateError(failures, "A kept-alive stream could not finish cleanly.")
      })().then(completion.resolve, completion.reject)
      void finishing.catch(() => undefined)
      return finishing
    }
    const stop = () => finish("close")
    const arm = () => {
      clear()
      if (stopped || sourceClosed) return
      handle = timers.setTimeout(() => {
        handle = undefined
        try {
          if (awaitingSource && (out.desiredSize ?? 0) > 0) out.enqueue(keepalive())
          arm()
        } catch (error) {
          void finish("error", error).catch((cleanup: unknown) => report("[tend] a stream could not be finished after a keepalive failure:", cleanup))
        }
      }, ms)
    }
    lifetime.stop = stop
    const output = new ReadableStream<Uint8Array>({
      start(controller) {
        out = controller
        arm()
      },
      async pull(controller) {
        if (stopped) return
        awaitingSource = true
        reading = reader.read()
        try {
          const { done, value } = await reading
          awaitingSource = false
          if (stopped) return
          if (done) {
            await finish("close")
          } else {
            controller.enqueue(value)
            arm()
          }
        } catch (error) {
          awaitingSource = false
          await finish("source-error", error)
        }
      },
      cancel(reason) {
        return finish("cancel", reason)
      },
    })
    void reader.closed.then(
      () => { sourceClosed = true; clear() },
      (error: unknown) => {
        void finish("source-error", error).catch((cleanup: unknown) => report("[tend] a stream could not be finished after its source failed:", cleanup))
      },
    )
    if (lifetime.retired) void stop().catch((error: unknown) => report("[tend] a retired stream did not stop cleanly:", error))
    return output
  }

  const admitStream = (create: (lifetime: StreamLifetime) => Promise<Response>): Promise<Response> => {
    if (!acceptingRpc || !streams.accepting) return Promise.resolve(infrastructureResponse())
    const acquired = Promise.withResolvers<void>()
    let failure: { error: unknown } | undefined
    const lifetime: StreamLifetime = {
      retired: false,
      complete: () => { void owner.close().catch((error: unknown) => report("[tend] a stream's owner did not close cleanly:", error)) },
    }
    const owner = streams.child(() => {
      lifetime.retired = true
      void lifetime.stop?.().catch((error: unknown) => report("[tend] a stream did not stop cleanly on retirement:", error))
    })
    owner.own(async () => {
      await acquired.promise
      await lifetime.stop?.()
      if (failure !== undefined) throw failure.error
    })
    return create(lifetime).catch(error => { failure = { error }; throw error }).finally(() => {
      acquired.resolve()
      if (lifetime.stop === undefined) lifetime.complete()
    })
  }

  type UpdateWait = (say: (line: string) => void, pause: () => Promise<void>, ended: () => boolean) => Promise<UpdateLease | undefined>

  const sayEvery = (say: (line: string) => void): ((line: string) => void) => {
    let said: number | undefined
    return line => {
      if (said !== undefined && options.clock.now() - said < UPDATE_WAIT_LINE_MS) return
      said = options.clock.now()
      say(line)
    }
  }

  const waitUntilIdle = (updates: UpdateHolds): UpdateWait => async (say, pause, ended) => {
    const due = sayEvery(say)
    while (!ended()) {
      const hold = updates.holdIfIdle()
      if (hold !== undefined) return hold
      const waiting = updates.waiting()
      due(`waiting ${waiting.conversations} ${waiting.remote} ${waiting.deploy ?? "none"}`)
      await pause()
    }
    return undefined
  }

  const waitForDeploy = (updates: UpdateHolds, hold: UpdateLease): UpdateWait => async (say, pause, ended) => {
    const due = sayEvery(say)
    for (let deploy = updates.waiting().deploy; deploy !== null && !ended(); deploy = updates.waiting().deploy) {
      due(`waiting for ${deploy}'s deploy`)
      await pause()
    }
    return hold
  }

  const updateHoldResponse = (request: Request, lifetime: StreamLifetime, updates: UpdateHolds, held: UpdateLease | undefined, wait: UpdateWait): Response => {
    const encoder = new TextEncoder()
    let controller: ReadableStreamDefaultController<Uint8Array> | undefined
    let hold = held
    let ended = false
    let wake: (() => void) | undefined
    const say = (line: string) => {
      if (!ended) controller?.enqueue(encoder.encode(`${line}\n`))
    }
    const finish = () => {
      if (ended) return
      ended = true
      wake?.()
      request.signal.removeEventListener("abort", finish)
      const committed = hold !== undefined && hold.close()
      try { controller?.close() } catch {  }
      lifetime.complete()
      if (committed) updates.onCommittedClose()
    }
    const pause = () => new Promise<void>(resolve => {
      const handle = options.clock.setTimeout(() => { wake = undefined; resolve() }, UPDATE_IDLE_POLL_MS)
      wake = () => { options.clock.clearTimeout(handle); wake = undefined; resolve() }
    })
    request.signal.addEventListener("abort", finish, { once: true })
    lifetime.stop = async () => finish()
    const body = new ReadableStream<Uint8Array>({
      start(opened) {
        controller = opened
        if (request.signal.aborted) { finish(); return }
        void wait(say, pause, () => ended).then(acquired => {
          if (acquired === undefined) return
          if (ended) { acquired.close(); return }
          hold = acquired
          say(`ready ${acquired.lease}`)
        }, (error: unknown) => {
          if (!ended) report("[tend] an update hold ended before it was ready:", speakable(error))
          finish()
        })
      },
      cancel: finish,
    }, { highWaterMark: 0 })
    return new Response(body, { headers: {
      "cache-control": "no-store",
      "content-type": "application/x-tend-update-hold",
    } })
  }

  const startingPublicationOf = (request: Request): Promise<void> | undefined => {
    const token = /^Bearer ([0-9a-f]{32})$/.exec(request.headers.get("authorization") ?? "")?.[1]
    if (token === undefined || options.resolveAgent?.(token) !== undefined) return undefined
    return options.resolveStartingAgent?.(token)?.publication.catch(() => {})
  }

  const agentToolFeedOf = (request: Request): ((source: SnapshotSource, changed: () => void) => AgentToolFeed) | undefined => {
    const match = /^Bearer ([0-9a-f]{32})$/.exec(request.headers.get("authorization") ?? "")
    const token = match === null ? undefined : match[1]!
    const identity = token === undefined ? undefined : options.resolveAgent?.(token)
    const inputsOf = options.agentToolInputs
    if (token === undefined || identity === undefined || inputsOf === undefined) return undefined
    const readList = (source: SnapshotSource) => async (signal: AbortSignal): Promise<string> => {
      const caller = await callerForUnstoredCall({ kind: "agent", token })
      const procedure = Object.hasOwn(procedures, "tools") ? procedures.tools : options.resolveProcedure?.("tools")
      if (caller === undefined || procedure === undefined) return "unreadable"
      const answer = await runProcedure("tools", procedure, { peek: true }, executionFor(caller, signal), "feed")
      const holder = source.current().stations.find((station) => station.sessions.some((session) => session.id === identity.sessionId))?.id ?? ""
      return createHash("sha256").update(`${holder}\n`).update(answer.outcome === "result" ? encodedJsonOf(answer.result, JSON.stringify) : JSON.stringify(answer)).digest("hex")
    }
    return (source, changed) => {
      const list = watchToolList({ readList: readList(source), inputs: () => options.resolveAgent?.(token) === undefined ? "revoked" : inputsOf(identity.sessionId), changed, report, timers: options.clock })
      const stopRelists = options.subscribeRelists?.((sessionId) => { if (sessionId === identity.sessionId) changed() }) ?? (() => {})
      return {
        poke: list.poke,
        revision: list.revision,
        stop: () => { list.stop(); stopRelists() },
        hungUp: () => options.agentBridgeClosed?.({ sessionId: identity.sessionId, token }),
      }
    }
  }

  const boardStream = (source: SnapshotSource, lifetime: StreamLifetime, shape: "snapshots" | "changes", agentToolFeed: ((source: SnapshotSource, changed: () => void) => AgentToolFeed) | undefined, published: Promise<void> | undefined) => {
    const envelope = createStreamEnvelopeWriter({ daemonInstanceId, streamId: options.randomId(), buildId: TEND_BUILD_ID, ...deploymentIdentity })
    const text = new TextEncoder()
    const greeting = [
      text.encode(JSON.stringify(envelope.hello()) + "\n"),
      text.encode(JSON.stringify(envelope.status("ready")) + "\n"),
    ]
    let stopSubscription = () => {}
    let stopToolChanges = () => {}
    let feed: AgentToolFeed | undefined
    let subscribed = true
    const unsubscribe = () => {
      if (!subscribed) return
      subscribed = false
      stopSubscription()
      stopToolChanges()
      feed?.stop()
    }
    const latest = createLatestObjectStream({ transferId: options.randomId,
      gzip: objectEncoding.patient,
      whenBudgetFull: "wait",
      maxObjectBytes: STREAM_BOARD_MAX_BYTES,
      mapObject: shape === "snapshots"
        ? snapshot => envelope.wrap({ type: "snapshot", snapshot })
        : () => envelope.wrap(feed === undefined ? { type: "changed" } : { type: "changed", scope: feed.revision() }),
      onCancel: () => unsubscribe(),
    })
    feed = agentToolFeed?.(source, () => latest.publish(source.current()))
    const publish = (snapshot: ReturnType<SnapshotSource["current"]>): void => {
      if (feed === undefined) return latest.publish(snapshot)
      feed.poke()
    }
    if (feed === undefined) latest.publish(source.current())
    stopSubscription = source.subscribe(publish)
    if (shape === "changes" && options.subscribeToolChanges !== undefined) {
      stopToolChanges = options.subscribeToolChanges(() => publish(source.current()))
    }
    const reader = latest.stream.getReader()
    const ended = published?.then(() => ({ done: true as const, value: undefined }))
    const body = new ReadableStream<Uint8Array>({
      async pull(controller) {
        const first = greeting.shift()
        if (first !== undefined) { controller.enqueue(first); return }
        const next = await (ended === undefined ? reader.read() : Promise.race([reader.read(), ended]))
        if (!next.done) { controller.enqueue(next.value); return }
        controller.close()
        if (ended === undefined) return
        unsubscribe()
        await reader.cancel()
      },
      async cancel() { unsubscribe(); await reader.cancel(); reader.releaseLock() },
    }, { highWaterMark: 0 })
    return keptAlive(lifetime, body, () => new Uint8Array([0x0a]), keepaliveMs, (kind) => {
      unsubscribe()
      if (kind === "cancel" && acceptingRpc) feed?.hungUp()
    })
  }

  const conversationStream = (sessionId: string, lifetime: StreamLifetime): ReadableStream<Uint8Array> | undefined => {
    const conversations = options.conversations
    if (conversations === undefined) return undefined
    const record = writer
      .current()
      .stations.flatMap((station) => station.sessions)
      .find((session) => session.id === sessionId)
    if (record?.run?.kind !== "conversation") return undefined
    const envelope = createStreamEnvelopeWriter({ daemonInstanceId, streamId: options.randomId(), buildId: TEND_BUILD_ID })
    const encode = (event: Record<string, unknown>) =>
      envelope.wrap(event.type === "hello" ? { buildId: TEND_BUILD_ID, ...event } : event)
    return keptAlive(
      lifetime,
      encodeConversationEvents(createConversationStreamSource({
        subscribe: listener => conversations.subscribe(sessionId, listener),
        current: () => conversations.transcript(sessionId),
        fallbackEpoch: record.run.summary.epoch,
        snapshot: state => conversationPager.snapshot(sessionId, state),
        progress: event => conversationPager.progress(event),
        encode,
      }), { transferId: options.randomId, gzip: objectEncoding.patient, whenBudgetFull: "wait", maxObjectBytes: STREAM_CHAT_MAX_BYTES }),
      () => new Uint8Array([0x0a]),
      keepaliveMs,
    )
  }

  const storeAnswer = async (
    invocationId: string,
    answer: StoredInvocationAnswer,
    retainAnswer: boolean,
  ) => {
    const current = writer.current()
    if (
      Object.hasOwn(current.invocations, invocationId) &&
      current.invocations[invocationId] === answer &&
      (!retainAnswer || current.retainedInvocations.includes(invocationId))
    ) {
      return
    }
    await writer.writeIfChanged((document) => {
      const retained = new Set(document.retainedInvocations)
      if (
        Object.hasOwn(document.invocations, invocationId) &&
        document.invocations[invocationId] === answer &&
        (!retainAnswer || retained.has(invocationId))
      ) {
        return undefined
      }
      if (retainAnswer) retained.add(invocationId)
      const entries = Object.entries(document.invocations).filter(
        ([id]) => id !== invocationId,
      )
      const retainedEntries = entries.filter(([id]) => retained.has(id))
      const ordinaryEntries = entries.filter(([id]) => !retained.has(id))
      const ordinaryLimit = retained.has(invocationId)
        ? MAX_STORED_INVOCATIONS
        : MAX_STORED_INVOCATIONS - 1
      return {
        ...document,
        invocations: invocationRecord([
          ...retainedEntries,
          ...ordinaryEntries.slice(-ordinaryLimit),
          [invocationId, answer],
        ]),
        retainedInvocations: [...retained],
      }
    })
  }

  const acknowledgeStoredAnswer = async (
    invocationId: string,
  ): Promise<StoredInvocationAnswer | undefined> => {
    let answer: StoredInvocationAnswer | undefined
    await writer.writeIfChanged((document) => {
      answer = Object.hasOwn(document.invocations, invocationId)
        ? document.invocations[invocationId]
        : undefined
      if (answer === undefined) return undefined
      if (!document.retainedInvocations.includes(invocationId)) return undefined
      const retainedInvocations = document.retainedInvocations.filter(
        (id) => id !== invocationId,
      )
      const retained = new Set(retainedInvocations)
      const entries = Object.entries(document.invocations)
      const retainedEntries = entries.filter(([id]) => retained.has(id))
      const ordinaryEntries = entries.filter(
        ([id]) => !retained.has(id),
      )
      return {
        ...document,
        invocations: invocationRecord([
          ...retainedEntries,
          ...ordinaryEntries.slice(-MAX_STORED_INVOCATIONS),
        ]),
        retainedInvocations,
      }
    })
    return answer
  }

  const answerOf = async (
    procedure: Procedure,
    input: unknown,
    execution?: ProcedureExecutionContext,
  ): Promise<StoredInvocationAnswer> => {
    try {
      const result = await procedure(input, execution)
      return { outcome: "result", result: result === undefined ? {} : result }
    } catch (error) {
      if (error instanceof ProcedureInfrastructureFailure || error instanceof ConversationReadFailure) throw error
      if ((error instanceof MachineUnavailable || error instanceof StationBuilding) && execution?.invocationId !== undefined) throw new ProcedureInfrastructureFailure(error.message, { cause: error })
      if (error instanceof MachineUnavailable) return { outcome: "error", ...machineFailureWire(error, speakable(error)) }
      if (isStationRefusal(error)) return { outcome: "error", message: speakable(error), code: error.code }
      if (isIdentityRevisionMoved(error)) return { outcome: "error", message: speakable(error), code: error.code, moved: wireOfIdentityRevisionMoved(error) }
      const refused = sessionRefusalCodeOf(error)
      if (refused !== undefined) return { outcome: "error", message: speakable(error), code: refused }
      return { outcome: "error", message: speakable(error) }
    }
  }

  const asksForRetry = (answer: StoredInvocationAnswer): boolean =>
    answer.outcome === "error" && answer.code === CAPABILITIES_UNSETTLED

  const failureNotes = new Map<string, StateReport>()
  const failureNoteOf = (key: string): StateReport => {
    const standing = failureNotes.get(key)
    if (standing !== undefined) return standing
    const fresh = reportOnChange(report)
    failureNotes.set(key, fresh)
    return fresh
  }
  const toolsAskerOf = (input: unknown, caller: ProcedureCaller | undefined, asker: "feed" | "caller"): LoadKind => {
    if (asker === "feed") return "feed reads"
    if (isRecord(input) && input.peek === true) return "bridge peeks"
    if (caller?.kind !== "agent") return "user or machine listings"
    const run = writer.current().stations.find((station) => station.id === caller.stationId)?.sessions.find((session) => session.id === caller.sessionId)?.run
    return `${run?.kind === "conversation" ? run.program : "terminal"} listings`
  }
  const runProcedure = async (
    name: string,
    procedure: Procedure,
    input: unknown,
    execution: ProcedureExecutionContext | undefined,
    asker: "feed" | "caller",
  ): Promise<StoredInvocationAnswer> => {
    const caller = execution?.caller
    const watched = () => (options.mainThread ?? UNWATCHED).during(`${name}${callerOfCall(caller)}`, () => {
      if (name === "tools") countLoad(toolsAskerOf(input, caller, asker))
      return answerOf(procedure, input, execution)
    })
    if (!WATCHED_FAILURES.test(name)) return watched()
    const call = caller?.kind === "agent" ? `${name} from session "${caller.sessionId}"` : name
    try {
      const answer = await watched()
      if (answer.outcome === "error") failureNoteOf(call).note(`[tend] ${call} refused:`, answer.message)
      else failureNotes.delete(call)
      return answer
    } catch (error) {
      failureNoteOf(call).note(`[tend] ${call} failed:`, error)
      throw error
    }
  }

  const diagnosticDrops: Record<DiagnosticDropReason, number> = {
    invalid: 0,
    "unsupported-version": 0,
    oversized: 0,
  }

  const executionFor = (
    caller: ProcedureCaller,
    signal: AbortSignal | undefined,
    invocationId?: string,
    retainAnswer = false,
    diagnostics?: DiagnosticContextV1,
  ): ProcedureExecutionContext | undefined => {
    const optionalStation = {
      ...(signal === undefined ? {} : { signal }),
      ...(diagnostics === undefined ? {} : { diagnostics }),
    }
    if (caller.kind === "user") {
      return invocationId === undefined && signal === undefined && diagnostics === undefined
        ? undefined
        : {
            ...optionalStation,
            ...(invocationId === undefined ? {} : { invocationId }),
            ...(retainAnswer && invocationId !== undefined
              ? { retainedInvocationId: invocationId }
              : {}),
          }
    }
    return {
      caller,
      ...optionalStation,
      ...(invocationId === undefined ? {} : { invocationId }),
      ...(retainAnswer ? { retainedInvocationId: invocationId } : {}),
    }
  }

  const invocationKeyFor = (
    authorization: ProcedureAuthorization,
    name: string,
    invocationId: string,
  ): string => {
    if (authorization.kind === "user") {
      return JSON.stringify(["user", invocationId])
    }
    if (authorization.kind === "device") {
      return JSON.stringify(["device", authorization.deviceId, invocationId])
    }
    if (authorization.credentialEpoch === undefined) {
      throw new Error("The agent credential epoch is unavailable.")
    }
    return JSON.stringify([
      "agent",
      authorization.credentialEpoch,
      name,
      invocationId,
    ])
  }

  const callProcedure = async (
    name: string,
    body: Record<string, unknown>,
    authorization: ProcedureAuthorization,
    signal: AbortSignal | undefined,
    hold: (work: Promise<unknown>) => void,
    diagnosticOutcome: DiagnosticOutcome,
    trace?: RpcTrace,
  ): Promise<Response> => {
    let diagnosticAdmitted = false
    const admitDiagnostics = (): DiagnosticContextV1 | undefined => {
      if (!diagnosticAdmitted && diagnosticOutcome.kind === "dropped") {
        const reason = diagnosticOutcome.reason
        diagnosticDrops[reason] = Math.min(Number.MAX_SAFE_INTEGER, diagnosticDrops[reason] + 1)
      }
      diagnosticAdmitted = true
      return diagnosticOutcome.kind === "valid" ? diagnosticOutcome.context : undefined
    }
    const { invocationId, retainAnswer, acknowledgeAnswer, ...input } = body
    const hasRetainAnswer = Object.hasOwn(body, "retainAnswer")
    const hasAcknowledgeAnswer = Object.hasOwn(body, "acknowledgeAnswer")
    if (
      (hasRetainAnswer && retainAnswer !== true) ||
      (hasAcknowledgeAnswer && acknowledgeAnswer !== true) ||
      (hasRetainAnswer && hasAcknowledgeAnswer)
    ) {
      return errorResponse("The invocationId must be a non-empty string.")
    }
    if (invocationId === undefined) {
      if (hasRetainAnswer || hasAcknowledgeAnswer) {
        return errorResponse("The invocationId must be a non-empty string.")
      }
      const starting = authorization.kind === "agent"
        ? options.resolveStartingAgent?.(authorization.token)
        : undefined
      if (name === "tools" && Object.keys(input).every((key) => key === "peek") && starting !== undefined) {
        trace?.stage("authorization", "ok", { caller: "agent" })
        return Response.json({ tools: [] })
      }
      const caller = await callerForUnstoredCall(authorization)
      if (caller === undefined) {
        trace?.stage("authorization", "refused")
        return errorResponse(CREDENTIAL_INVALID)
      }
      if (!agentMayCall(name, caller)) {
        trace?.stage("authorization", "refused")
        return errorResponse(
          CREDENTIAL_CANNOT_REACH,
        )
      }
      trace?.stage("authorization", "ok", { caller: callerKind(caller) })
      const procedure = Object.hasOwn(procedures, name)
        ? procedures[name]
        : options.proxiedProcedure?.(name) ?? options.resolveProcedure?.(name)
      if (procedure === undefined) {
        return errorResponse(`The procedure "${name}" does not exist.`)
      }
      const answer = await runProcedure(
        name,
        procedure,
        input,
        executionFor(caller, signal, undefined, false, admitDiagnostics()),
        "caller",
      )
      trace?.answered(answer, false)
      return answerResponse(answer)
    }
    if (typeof invocationId !== "string" || invocationId.length === 0) {
      return errorResponse("The invocationId must be a non-empty string.")
    }
    await awaitStartingPublication(authorization)
    const storedInvocationId = invocationKeyFor(
      authorization,
      name,
      invocationId,
    )
    if (hasAcknowledgeAnswer) {
      const acknowledged = await acknowledgeStoredAnswer(storedInvocationId)
      if (acknowledged !== undefined) {
        admitDiagnostics()
        trace?.answered(acknowledged, true)
        return answerResponse(acknowledged)
      }
      const caller = activeCallerFor(authorization)
      if (caller === undefined) {
        trace?.stage("authorization", "refused")
        return errorResponse(CREDENTIAL_INVALID)
      }
      if (!agentMayCall(name, caller)) {
        trace?.stage("authorization", "refused")
        return errorResponse(CREDENTIAL_CANNOT_REACH)
      }
      trace?.stage("authorization", "ok", { caller: callerKind(caller) })
      admitDiagnostics()
      return Response.json({})
    }
    const document = writer.current()
    const stored = Object.hasOwn(document.invocations, storedInvocationId)
      ? document.invocations[storedInvocationId]
      : undefined
    if (stored !== undefined) {
      admitDiagnostics()
      if (hasRetainAnswer) await storeAnswer(storedInvocationId, stored, true)
      trace?.answered(stored, true)
      return answerResponse(stored)
    }
    const inFlight = inFlightInvocations.get(storedInvocationId)
    if (inFlight !== undefined) {
      admitDiagnostics()
      hold(inFlight)
      const answer = await inFlight
      if (hasRetainAnswer) await storeAnswer(storedInvocationId, answer, true)
      trace?.answered(answer, true)
      return answerResponse(answer)
    }
    const completed = completedInvocations.get(storedInvocationId)
    if (completed !== undefined) {
      admitDiagnostics()
      const recovering = (async () => {
        await storeAnswer(storedInvocationId, completed, hasRetainAnswer)
        completedInvocations.delete(storedInvocationId)
        return completed
      })().finally(() => {
        inFlightInvocations.delete(storedInvocationId)
      })
      inFlightInvocations.set(storedInvocationId, recovering)
      hold(recovering)
      const recovered = await recovering
      trace?.answered(recovered, true)
      return answerResponse(recovered)
    }
    const caller = activeCallerFor(authorization)
    if (caller === undefined) {
      trace?.stage("authorization", "refused")
      return errorResponse(CREDENTIAL_INVALID)
    }
    if (!agentMayCall(name, caller)) {
      trace?.stage("authorization", "refused")
      return errorResponse(
        CREDENTIAL_CANNOT_REACH,
      )
    }
    trace?.stage("authorization", "ok", { caller: callerKind(caller) })
    const procedure = Object.hasOwn(procedures, name)
      ? procedures[name]
      : options.proxiedProcedure?.(name) ?? options.resolveProcedure?.(name)
    if (procedure === undefined) {
      return errorResponse(`The procedure "${name}" does not exist.`)
    }
    const running = (async () => {
      let answer = await runProcedure(
        name,
        procedure,
        input,
        executionFor(
          caller,
          signal,
          storedInvocationId,
          hasRetainAnswer,
          admitDiagnostics(),
        ),
        "caller",
      )
      if (asksForRetry(answer)) return answer
      if (hasRetainAnswer) {
        const current = writer.current()
        if (
          current.retainedInvocations.includes(storedInvocationId) &&
          Object.hasOwn(current.invocations, storedInvocationId)
        ) {
          answer = current.invocations[storedInvocationId]!
        }
      }
      completedInvocations.set(storedInvocationId, answer)
      await storeAnswer(storedInvocationId, answer, hasRetainAnswer)
      completedInvocations.delete(storedInvocationId)
      return answer
    })()
      .finally(() => {
        inFlightInvocations.delete(storedInvocationId)
      })
    inFlightInvocations.set(storedInvocationId, running)
    hold(running)
    if (signal !== undefined) {
      const disconnected = Promise.withResolvers<never>()
      const onAbort = () => disconnected.reject(new ProcedureInfrastructureFailure("The Tend caller left before the answer arrived."))
      signal.addEventListener("abort", onAbort, { once: true })
      if (signal.aborted) onAbort()
      try {
        const answer = await Promise.race([running, disconnected.promise])
        trace?.answered(answer, false)
        return answerResponse(answer)
      }
      finally { signal.removeEventListener("abort", onAbort) }
    }
    const answer = await running
    trace?.answered(answer, false)
    return answerResponse(answer)
  }

  type RpcLifetime = {
    signal: AbortSignal
    arrivedAt: number
    cleanupFailure?: { error: unknown }
    cancelBody?: () => Promise<unknown>
    execution?: Promise<unknown>
  }
  const handleRpc = async (
    request: Request,
    name: string,
    lifetime: RpcLifetime,
    phone?: PairedPhone,
  ): Promise<Response> => {
    const publication = /^source-publications\.(list|read|settle|references|reconcile-authority)$/.exec(name)
    if (publication) {
      const credential = /^Tend-Publication ([0-9a-f]{64})$/.exec(request.headers.get("authorization") ?? "")?.[1]
      if (phone !== undefined || credential === undefined || options.publicationRpc === undefined) return errorResponse("Source publication ownership is required.")
      const reader = request.body?.getReader()
      if (!reader) return errorResponse("A source publication request body is required.")
      const chunks: Uint8Array[] = []; let size = 0
      let timedOut = false, invalid = false
      let cancellation: Promise<boolean> | undefined
      const cancelBody = () => cancellation ??= reader.cancel().then(() => true, error => { lifetime.cleanupFailure = { error }; return false })
      lifetime.cancelBody = cancelBody
      const expire = () => { timedOut = true; void cancelBody() }
      const cancelTimeout = bodyTimeout(expire)
      let input: unknown
      try {
        for (;;) {
          const { done, value } = await reader.read()
          if (done) break
          size += value.byteLength
          const maximumPublicationBody = publication[1] === "reconcile-authority" ? 128 * 1024 : 16 * 1024
          if (size > maximumPublicationBody) throw new Error("The source publication request exceeds its bound.")
          chunks.push(value)
        }
        if (timedOut) throw new Error("The source publication request timed out.")
        input = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(Buffer.concat(chunks, size)))
      } catch {
        invalid = true; cancelBody()
      } finally {
        cancelTimeout()
        const cancelled = await cancellation
        reader.releaseLock()
        lifetime.cancelBody = undefined
        if (cancelled === false) return infrastructureResponse()
      }
      if (invalid || timedOut || lifetime.signal.aborted) return errorResponse("The source publication request is invalid or exceeds its bound.")
      try { return Response.json(await options.publicationRpc(publication[1] as "list" | "read" | "settle" | "references" | "reconcile-authority", credential, input)) }
      catch (error) { return errorResponse(speakable(error)) }
    }
    const diagnosticOutcome = decodeDiagnosticHeaders(request.headers)
    const trace = options.traces !== undefined && diagnosticOutcome.kind === "valid"
      ? openRpcTrace(options.traces, diagnosticOutcome.context, phone === undefined ? "socket" : "gateway", name, lifetime.arrivedAt, options.clock.now)
      : undefined
    let response: Response
    try { response = await answerRpc(request, name, lifetime, phone, diagnosticOutcome, trace) }
    catch (error) {
      trace?.finish(500, lifetime.signal.aborted)
      throw error
    }
    trace?.finish(response.status, lifetime.signal.aborted)
    return response
  }

  const registerPublicationOwner = async (request: Request, lifetime: RpcLifetime, phone?: PairedPhone): Promise<Response> => {
    if (phone !== undefined || request.headers.has("authorization") || options.registerPublicationOwner === undefined) return errorResponse("Source publication registration is unavailable.")
    const reader = request.body?.getReader()
    if (!reader) return errorResponse("A source publication registration body is required.")
    const chunks: Uint8Array[] = []; let size = 0
    let timedOut = false, invalid = false
    let cancellation: Promise<boolean> | undefined
    const cancelBody = () => cancellation ??= reader.cancel().then(() => true, error => { lifetime.cleanupFailure = { error }; return false })
    lifetime.cancelBody = cancelBody
    const expire = () => { timedOut = true; cancellation = cancelBody() }
    const cancelTimeout = bodyTimeout(expire)
    let input: unknown
    try {
      for (;;) {
        const { done, value } = await reader.read(); if (done) break
        size += value.byteLength; if (size > 4 * 1024) throw new Error("bounded")
        chunks.push(value)
      }
      if (timedOut) throw new Error("timed out")
      input = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(Buffer.concat(chunks, size)))
    } catch { invalid = true; cancellation = cancelBody() }
    finally {
      cancelTimeout()
      const cancelled = await cancellation
      reader.releaseLock()
      lifetime.cancelBody = undefined
      if (cancelled === false) return infrastructureResponse()
    }
    if (invalid || timedOut || lifetime.signal.aborted) return errorResponse("The source publication registration is invalid or exceeds its bound.")
    try { return Response.json(await options.registerPublicationOwner(input)) }
    catch (error) { return errorResponse(speakable(error)) }
  }

  const answerRpc = async (
    request: Request,
    name: string,
    lifetime: RpcLifetime,
    phone: PairedPhone | undefined,
    diagnosticOutcome: DiagnosticOutcome,
    trace: RpcTrace | undefined,
  ): Promise<Response> => {
    let body: unknown
    let bytes = 0
    const reader = request.body?.getReader()
    let cancellation: Promise<void> | undefined
    let primaryFailure: { error: unknown } | undefined
    const cancelBody = () => cancellation ??= (reader?.cancel() ?? Promise.resolve()).catch(error => {
      if (primaryFailure === undefined || primaryFailure.error !== error) lifetime.cleanupFailure = { error }
    })
    lifetime.cancelBody = cancelBody
    try {
      const chunks: Uint8Array[] = []
      if (reader !== undefined) {
        for (;;) {
          const next = await reader.read()
          if (lifetime.signal.aborted) throw new Error("The caller left while sending the request.")
          if (next.done) break
          chunks.push(next.value)
        }
      }
      const raw = Buffer.concat(chunks)
      bytes = raw.byteLength
      body = JSON.parse(new TextDecoder().decode(raw))
    } catch (error) {
      primaryFailure = { error }
      await cancelBody()
      trace?.stage("arrival", lifetime.signal.aborted ? "cancelled" : "refused", { bytes })
      return errorResponse("The request body is not valid JSON.")
    } finally {
      try { await cancellation }
      finally { reader?.releaseLock(); lifetime.cancelBody = undefined }
    }
    if (!isRecord(body)) {
      trace?.stage("arrival", "refused", { bytes })
      return errorResponse("The request body must be a JSON object.")
    }
    trace?.stage("arrival", "ok", { bytes })
    let authorization: ProcedureAuthorization
    if (phone !== undefined) {
      if (request.headers.get("authorization")?.startsWith("Tend-Forwarded ")) {
        trace?.stage("authorization", "refused")
        return errorResponse(CREDENTIAL_INVALID)
      }
      authorization = { kind: "device", ...phone }
    } else {
      try {
        const hasInvocationId =
          typeof body.invocationId === "string" && body.invocationId.length > 0
        authorization = authorizationFor(name, request, hasInvocationId)
      } catch {
        trace?.stage("authorization", "refused")
        return errorResponse(CREDENTIAL_INVALID)
      }
    }
    return callProcedure(
      name,
      body,
      authorization,
      lifetime.signal,
      work => { lifetime.execution = work },
      diagnosticOutcome,
      trace,
    ).then(async response => {
      if (!Object.hasOwn(options.procedures, name) || options.procedures[name]?.encoding !== "objects" || !response.ok || !acceptsStreamObjects(request.headers.get("accept"))) return response
      const bytes = await encodeFiniteObject(await response.json(), { transferId: options.randomId,
        gzip: objectEncoding.gzip, maxObjectBytes: STREAM_CHAT_MAX_BYTES, signal: lifetime.signal,
      })
      return new Response(bytes as Uint8Array<ArrayBuffer>, {
        headers: { "content-type": STREAM_OBJECT_CONTENT_TYPE, "cache-control": "no-store", "content-length": String(bytes.byteLength) },
      })
    }).catch(error => error instanceof ConversationReadFailure || error instanceof StreamObjectError
      ? errorResponse(error.message, { status: 400, code: error.code })
      : infrastructureResponse(error))
  }

  const handleRegisterPublicationOwner: typeof handleRpc = (request, _name, lifetime, phone) => registerPublicationOwner(request, lifetime, phone)
  const handleMachineSealBinding: typeof handleRpc = async (request, _name, lifetime) => {
    const reader = request.body?.getReader()
    if (reader === undefined) return errorResponse("The machine binding request is invalid.")
    let cancellation: Promise<unknown> | undefined
    const cancel = () => cancellation ??= reader.cancel().catch(error => { lifetime.cleanupFailure = { error } })
    lifetime.cancelBody = cancel
    let timedOut = false, size = 0
    const expire = () => { timedOut = true; cancellation = cancel() }
    const cancelTimeout = bodyTimeout(expire)
    let input: unknown
    let invalidStatus: 400 | 413 | undefined
    try {
      const chunks: Uint8Array[] = []
      for (;;) {
        const { value, done } = await reader.read()
        if (lifetime.signal.aborted || timedOut) throw new Error("The machine binding request timed out.")
        if (done) break
        size += value.byteLength
        if (size > MACHINE_SEAL_BINDING_MAX_BYTES) { invalidStatus = 413; throw new Error("The machine binding request exceeds its bound.") }
        chunks.push(value)
      }
      input = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(Buffer.concat(chunks, size)))
    } catch { invalidStatus ??= 400 }
    finally {
      cancelTimeout()
      await cancel()
      reader.releaseLock()
      lifetime.cancelBody = undefined
    }
    if (lifetime.cleanupFailure !== undefined || !acceptingRpc || lifetime.signal.aborted) return infrastructureResponse()
    if (invalidStatus !== undefined) return errorResponse("The machine binding request is invalid or exceeds its bound.", { status: invalidStatus, code: "machine-binding-invalid" })
    const expected = decodeMachineSealBindingRequest(input)
    if (expected === undefined) return errorResponse("The machine binding request is invalid.")
    const observed = options.machineSealBinding?.(expected)
    if (observed === undefined) return errorResponse("The machine binding is unavailable.", { status: 503, code: "machine-binding-unavailable" })
    const binding = decodeMachineSealBinding({ ...observed, daemonInstanceId }, expected)
    if (binding === undefined) return errorResponse("The machine binding does not match.", { status: 409, code: "machine-binding-mismatch" })
    return Response.json(binding, { headers: { "cache-control": "no-store" } })
  }

  const handleMachineGrants: typeof handleRpc = async (request, _name, lifetime) => {
    const owner = options.machineGrants
    if (owner === undefined) return errorResponse("Machine grants are unavailable.", { status: 503, code: "machine-grants-unavailable" })
    const token = request.headers.get("x-tend-home-grant") ?? ""
    if (request.method === "GET") {
      try { return Response.json(owner.status(token), { headers: { "cache-control": "no-store" } }) }
      catch (error) {
        if (error instanceof MachineGrantCapabilityError) return errorResponse("The home capability was refused.", { status: 403, code: "machine-grants-authority" })
        if (error instanceof MachineGrantUnseededError) return errorResponse("The machine has not committed its first grant revision.", { status: 409, code: "machine-grants-unseeded" })
        throw error
      }
    }
    const reader = request.body?.getReader()
    if (reader === undefined) return errorResponse("A machine grant projection is required.")
    let cancellation: Promise<unknown> | undefined
    const cancel = () => cancellation ??= reader.cancel().catch(error => { lifetime.cleanupFailure = { error } })
    lifetime.cancelBody = cancel
    let timedOut = false, size = 0
    const expire = () => { timedOut = true; cancellation = cancel() }
    const bodyTimeout = armDeadline({ ms: 5_000, timers: options.clock }, expire)
    const cancelTimeout = bodyTimeout.release
    let input: unknown
    let invalidStatus: 400 | 413 | undefined
    try {
      const chunks: Uint8Array[] = []
      for (;;) {
        const { value, done } = await reader.read()
        if (lifetime.signal.aborted || timedOut) throw new Error("The machine grant request timed out.")
        if (done) break
        size += value.byteLength
        if (size > MACHINE_GRANT_MAX_BYTES) { invalidStatus = 413; throw new Error("The machine grant request exceeds its bound.") }
        chunks.push(value)
      }
      input = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(Buffer.concat(chunks, size)))
    } catch { invalidStatus ??= 400 }
    finally {
      cancelTimeout()
      await cancel()
      reader.releaseLock()
      lifetime.cancelBody = undefined
    }
    if (lifetime.cleanupFailure !== undefined || !acceptingRpc || lifetime.signal.aborted) return infrastructureResponse()
    if (invalidStatus !== undefined) return errorResponse("The machine grant projection is invalid or exceeds its bound.", { status: invalidStatus, code: "machine-grants-invalid" })
    try {
      const receipt = await owner.apply(input, token)
      return Response.json(receipt, { headers: { "cache-control": "no-store" } })
    } catch (error) {
      if (error instanceof MachineGrantCapabilityError) return errorResponse("The home capability was refused.", { status: 403, code: "machine-grants-authority" })
      return errorResponse(messageOf(error), { status: 409, code: "machine-grants-refused" })
    }
  }

  const admitRpc = (
    request: Request,
    name: string,
    phone?: PairedPhone,
    handle: typeof handleRpc = handleRpc,
  ): Promise<Response> => {
    if (!acceptingRpc || !handlers.accepting) return Promise.resolve(infrastructureResponse())
    const procedureName = stationToolNameFor(name)
    const abort = new AbortController()
    const lifetime: RpcLifetime = { signal: abort.signal, arrivedAt: options.clock.now() }
    const cancel = () => {
      abort.abort(request.signal.reason)
      void lifetime.cancelBody?.().catch(() => undefined)
    }
    const reply = Promise.withResolvers<Response>()
    const finished = Promise.withResolvers<void>()
    const released = Promise.withResolvers<"let go">()
    let letGo: ArmedDeadline | undefined
    const owner = handlers.child((reason) => {
      cancel()
      if (reason === "shutdown") letGo = armDeadline({ ms: OWNER_STOP_BOUND_MS, timers: options.clock }, () => released.resolve("let go"))
    })
    request.signal.addEventListener("abort", cancel, { once: true })
    const serve = async () => {
      try {
        reply.resolve(await handle(request, procedureName, lifetime, phone))
      } catch (error) { reply.reject(error) }
      finally {
        try {
          await lifetime.execution?.catch(() => undefined)
          await lifetime.cancelBody?.()
          if (lifetime.cleanupFailure !== undefined) throw lifetime.cleanupFailure.error
        } finally {
          letGo?.release()
          request.signal.removeEventListener("abort", cancel)
          finished.resolve()
        }
      }
    }
    owner.runFork(Effect.promise(async () => {
      const serving = serve()
      if (await Promise.race([serving, released.promise]) !== "let go") return
      owner.letGo({ what: `${procedureName} call`, boundMs: OWNER_STOP_BOUND_MS },
        () => report("[tend] a call ignored the stop and was let go:", new ForeignWorkUnjoinedError(OWNER_STOP_BOUND_MS, `The ${procedureName} call`)))
      reply.resolve(infrastructureResponse())
      void serving.catch((error: unknown) => report("[tend] a call that was let go did not end cleanly:", error))
    }).pipe(Effect.uninterruptible))
    void finished.promise.then(() => owner.close()).catch((error: unknown) => report("[tend] an RPC handler's owner did not close cleanly:", error))
    if (request.signal.aborted) cancel()
    return reply.promise
  }

  const healthResponse = (arm: WireArm): Response =>
    Response.json({
      protocolVersion: WIRE_PROTOCOL_VERSION,
      daemonInstanceId,
      buildId: TEND_BUILD_ID,
      ...deploymentIdentity,
      status: "ready",
      ...(arm === "gateway" ? { gateway: true } : {}),
    })

  const serveWire = async (
    request: Request,
    pathname: string,
    arm: WireArm,
    phone?: PairedPhone,
  ): Promise<Response> => {
    if (pathname === "/v1/update/hold" || pathname === "/v1/update/force-hold" || pathname === "/v1/update/hold-when-idle") {
      if (arm !== "socket" || request.method !== "GET" || request.headers.has("authorization") || new URL(request.url).search !== "") {
        return errorResponse("The update hold belongs to the desktop socket.", { status: 403, code: "update-hold-private" })
      }
      const updates = options.updates
      if (updates === undefined) return errorResponse("Updates are unavailable on this daemon.", { status: 409, code: "update-postponed" })
      return admitStream(async lifetime => {
        if (pathname === "/v1/update/hold-when-idle") return updateHoldResponse(request, lifetime, updates, undefined, waitUntilIdle(updates))
        let hold: UpdateLease
        try {
          hold = pathname === "/v1/update/force-hold" ? await updates.holdForced(request.signal) : await updates.hold(request.signal)
        } catch (error) {
          return errorResponse(speakable(error), { status: 409, code: "update-postponed" })
        }
        if (request.signal.aborted) {
          if (hold.close()) updates.onCommittedClose()
          return errorResponse("The update request ended.", { status: 409, code: "update-postponed" })
        }
        if (pathname === "/v1/update/hold") return updateHoldResponse(request, lifetime, updates, hold, async () => hold)
        return updateHoldResponse(request, lifetime, updates, hold, waitForDeploy(updates, hold))
      })
    }
    if (request.method === "POST" && pathname === "/v1/source-publications/register-owner") {
      if (arm !== "socket") return errorResponse("Source publication registration is unavailable.")
      return admitRpc(request, "", phone, handleRegisterPublicationOwner)
    }
    if (pathname === MACHINE_SEAL_BINDING_PATH) {
      if (arm !== "socket" || request.headers.has("authorization")) return errorResponse("Machine binding belongs to the private managed channel.", { status: 403, code: "machine-binding-private" })
      if (request.method !== "POST" || new URL(request.url).search !== "" ||
          request.headers.get("content-type")?.split(";")[0]?.trim() !== "application/json") return errorResponse("The machine binding request is invalid.")
      return admitRpc(request, "machine-seal-binding", undefined, handleMachineSealBinding)
    }
    if (pathname === MACHINE_GRANT_PATH) {
      if (arm !== "socket" || request.headers.has("authorization")) return errorResponse("Machine grants belong to the private managed channel.", { status: 403, code: "machine-grants-private" })
      if ((request.method !== "POST" && request.method !== "GET") || new URL(request.url).search !== "" ||
          (request.method === "POST" && request.headers.get("content-type")?.split(";")[0]?.trim() !== "application/json")) {
        return errorResponse("The machine grant request is invalid.")
      }
      return admitRpc(request, "machine-device-grants", undefined, handleMachineGrants)
    }
    if (pathname.startsWith(ATTACHMENT_ROUTE_PREFIX)) {
      if (!acceptingRpc) return infrastructureResponse()
      const owner = arm === "gateway"
        ? phone === undefined ? undefined : `device:${phone.deviceId}`
        : request.headers.has("authorization") ? undefined : "user"
      return attachmentRoutes.answer(request, pathname, owner)
    }
    if (request.method === "GET") {
      if (pathname === "/v1/health") return healthResponse(arm)
      const viewMatch = pathname.match(stationViewRoutePattern)
      if (viewMatch !== null) {
        const source = (arm === "gateway" ? options.gatewayViews : options.views)?.get(viewMatch[1]!, viewMatch[2]!)
        if (source === undefined) return new Response(null, { status: 404 })
        return new Response(source, {
          headers: {
            "cache-control": `${arm === "gateway" ? "private" : "public"}, max-age=31536000, immutable`,
            "content-type": "text/javascript; charset=utf-8",
          },
        })
      }
      if (pathname === "/v1/board/stream" || pathname === "/v1/board/changes") {
        return admitStream(async lifetime => {
          const source = arm === "gateway"
            ? gatewaySnapshots
            : request.headers.has("authorization") ? credentialedSnapshots : snapshots
          return new Response(
            pathname === "/v1/board/stream"
              ? boardStream(source, lifetime, "snapshots", undefined, undefined)
              : boardStream(source, lifetime, "changes", agentToolFeedOf(request), startingPublicationOf(request)),
            {
              headers: {
                "cache-control": "no-store",
                "content-type": "application/x-ndjson",
              },
            },
          )
        })
      }
      const conversationMatch = pathname.match(
        /^\/v1\/sessions\/([A-Za-z0-9][A-Za-z0-9_-]{0,63})\/conversation\/stream$/,
      )
      if (conversationMatch !== null) {
        return admitStream(async lifetime => {
          const sessionId = conversationMatch[1]!
          if (options.refuseConversationStream?.(sessionId) === true) {
            return new Response(null, { status: 404 })
          }
          const local = conversationStream(sessionId, lifetime)
          const proxied = local === undefined
            ? await options.conversationStreamProxy?.(sessionId, conversationProxies).catch(() => undefined)
            : undefined
          if (!acceptingRpc) {
            await proxied?.cancel()
            return infrastructureResponse()
          }
          const stream = local ?? (
            proxied === undefined
              ? undefined
              : keptAlive(lifetime, proxied, () => new Uint8Array([0x0a]), keepaliveMs)
          )
          if (stream === undefined) return new Response(null, { status: 404 })
          return new Response(stream, {
            headers: {
              "cache-control": "no-store",
              "content-type": "application/x-ndjson",
            },
          })
        })
      }
      return new Response(null, { status: 404 })
    }
    if (request.method === "POST" && pathname.startsWith("/v1/rpc/")) {
      const name = pathname.slice("/v1/rpc/".length)
      if (arm !== "socket" && name.startsWith("source-publications.")) return errorResponse("Source publication belongs to the private managed channel.")
      return admitRpc(request, name, phone)
    }
    return new Response(null, { status: 404 })
  }

  const publication = await preparePrivateUnixSocketPublication({ scope, socketPath, stopListener: joinNativeStop })
  const serverOptions = {
    unix: publication.birthPath,
    development: false,
    idleTimeout: 0,
    fetch(request: Request) {
      return serveWire(request, new URL(request.url).pathname, "socket")
    },
  } satisfies Bun.Serve.UnixServeOptions<undefined> & {
    idleTimeout: number
    fetch(request: Request): Promise<Response>
  }
  if (!scope.accepting) throw new DaemonStartupInterrupted()
  server = (options.listen ?? bunListen)(serverOptions)
  nativeAcquired.resolve()
  await publication.publish()


  let stopping: Promise<void> | undefined
  return {
    diagnosticDrops: () => ({ ...diagnosticDrops }),
    arm: {
      wire: (request, pathname, phone) => serveWire(request, pathname, "gateway", phone),
      health: () => healthResponse("gateway"),
    },
    stop: () => stopping ??= scope.close().catch(error => {
      throw new AggregateError(error instanceof AggregateError ? error.errors : [error], "Daemon stream drain failed.")
    }),
  }
  } catch (error) {
    nativeAcquired.resolve()
    try { await scope.close() }
    catch (cleanup) { throw new AggregateError([error, cleanup], "Daemon server startup and cleanup failed.") }
    throw error
  }
}
