import { MACHINE_SEAL_BINDING_PATH, MACHINE_SEAL_BINDING_MAX_BYTES, decodeMachineSealBinding, decodeMachineSealBindingRequest, type MachineSealBindingRequest, type MachineSealBinding } from "../machines/machine-endpoint"
import { MACHINE_GRANT_MAX_BYTES, MACHINE_GRANT_PATH, MachineGrantCapabilityError, MachineGrantUnseededError, type MachineGrantOwner } from "../machines/machine-device-grants"
import { MachineUnavailable } from "../machines/machine-failures"
import { acceptsStreamObjects } from "../../../../packages/protocol/src/stream-objects"
import { createConversationPager } from "../conversations/conversation-pages"
import { ConversationReadFailure } from "../../../../packages/protocol/src/conversation-pages"
import { messageOf } from "../../../../packages/protocol/src/errors"
import { refusalSentenceOf } from "../../../../packages/protocol/src/refusal-sentence"
import { StationHeldElsewhere } from "../../../../packages/protocol/src/station-refusals"
import { STREAM_BOARD_MAX_BYTES, STREAM_CHAT_MAX_BYTES, STREAM_OBJECT_CONTENT_TYPE, StreamObjectError } from "../../../../packages/protocol/src/stream-objects"
import { createLatestObjectStream, createObjectEncodingRuntime } from "./object-encoding"
import { encodeConversationEvents, encodeFiniteObject } from "./encoded-events"
/**
 * The daemon's wire: RPC semantics, HTTP framing — not REST (§7).
 *
 * Three routes exist. `GET /v1/health` answers the shell's probe.
 * `GET /v1/board/stream` is NDJSON — hello, status, then every committed
 * snapshot, coalesced to the latest when the consumer lags, because a
 * snapshot is complete state and an old one has nothing the new one lacks.
 * `GET /v1/board/changes` is the same feed without the snapshot: one
 * `changed` line per committed revision, for a reader that re-reads what it
 * needs itself.
 * `POST /v1/rpc/<name>` calls a procedure: JSON message in, JSON answer
 * out, and an error is status 400 carrying the speakable message, nothing
 * more.
 *
 * The procedure table is handed in, not owned: verbs, actions, and reads
 * join it as they are built, and this module stays what it is — framing.
 * What it does own is the invocation store (§6): a call carrying an
 * `invocationId` has its answer written into the state document before the
 * caller hears it, a repeated id answers the stored result without
 * re-running anything, errors replay like results, and a duplicate arriving
 * mid-run waits for the first answer. Retries are safe everywhere because
 * this middleware wraps every procedure alike.
 */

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
import type { TraceCapture } from "../runtime/trace-capture"
import { createHash } from "node:crypto"
import { unlink } from "node:fs/promises"
import { createAttachmentRoutes } from "./attachment-routes"
import type { AttachmentBackend } from "../sessions/terminal-attachments"
import { ATTACHMENT_ROUTE_PREFIX } from "../../../../packages/protocol/src/attachment-wire"

import type { ConversationStreamLine } from "../conversations/conversation-host"
import type { ConversationState } from "../conversations/conversation-state"
import { createConversationStreamSource } from "../conversations/conversation-stream"
import { createStateSnapshotSource } from "../state/daemon-snapshot-projections"
import {
  type StoredInvocationAnswer,
  type WireSnapshot,
} from "../state/state-document"
import type { StateWriter } from "../state/state-writer"
import type { SnapshotSource } from "../state/snapshot-merge"
import { STATION_VIEW_ROUTE_PATTERN } from "../../../../packages/protocol/src/context-view-surface"
import type { ViewStore } from "../contexts/context-view-store"
import type { PairedPhone } from "./caller"
import type { ArmRoutes } from "../phone/phone-gateway"
import { decodeForwardedAgent } from "./daemon-forwarded-agent"
import { stationToolNameFor, TEND_TOOL_DEFINITIONS } from "../../../../packages/tend/src/index"
import {
  isRecord,
  TEND_BUILD_ID,
  type ArtifactGeneration,
  WIRE_PROTOCOL_VERSION,
} from "../../../../packages/protocol/src/wire-vocabulary"
import { createStreamEnvelopeWriter } from "../../../../packages/protocol/src/stream-envelope"
import { reporterOf } from "../runtime/report"
import { withoutDraftCommentsSource } from "../boards/draft-privacy"
import { realTimers, type Timers } from "../runtime/timers"


/**
 * The replay window (§6's stored answers). The plan sets no bound, but an
 * adapter stamping an id on every tool call would otherwise grow the
 * document without end — so the store keeps the newest answers and lets
 * the oldest go. A retry older than the window re-runs its procedure;
 * within it, retries are safe everywhere.
 */
const MAX_STORED_INVOCATIONS = 512
const contextViewRoutePattern = new RegExp(STATION_VIEW_ROUTE_PATTERN)
/** Which listener a request came in on: the private socket, or the phone
 *  gateway (phone-gateway.ts), whose door hands the daemon a paired phone. */
type WireArm = "socket" | "gateway"
export type { PairedPhone } from "./caller"
const globallyOpenReadProcedures = new Set([
  "sessions.archived",
  "sessions.attach",
])
const ACTION_PROCEDURE = /^actions\.[^.]+\.[^.]+$/

/** Invocation metadata validated and removed from procedure input by the
 * generic RPC envelope. It is daemon-internal, never SDK input. */
export type ProcedureExecutionContext = {
  readonly diagnostics?: DiagnosticContextV1
  /** Stable, daemon-namespaced identity for every replay-capable call. */
  readonly invocationId?: string
  readonly retainedInvocationId?: string
  readonly caller?: ProcedureCaller
  /** The caller's own cancellation: a bounded wait (§5) ends when the
   *  connection behind it goes away rather than parking for nobody. */
  readonly signal?: AbortSignal
}

type ProcedureAuthorization =
  | { readonly kind: "user" }
  | ({ readonly kind: "device" } & PairedPhone)
  | {
      readonly kind: "agent"
      /** Internal commit authority. Never serialized or interpolated. */
      readonly token: string
      /** A one-way credential epoch, prepared only for replay-capable calls. */
      readonly credentialEpoch?: string
    }
  | {
      readonly kind: "forwarded-agent"
      readonly sessionId: string
      readonly contextId: string
      readonly credentialEpoch?: string
    }

/** Who is calling: the user at the socket, a paired phone (which acts with
 *  the user's authority, named by its pairing), or an agent identity verified
 *  locally or forwarded by the daemon that verified its credential. */
export type ProcedureCaller =
  | { readonly kind: "user" }
  | ({ readonly kind: "device" } & PairedPhone)
  | {
      readonly kind: "agent"
      readonly sessionId: string
      readonly contextId: string
      /** Internal commit authority. Never serialized or interpolated. */
      readonly token: string
      /** The prepared epoch is present on replay-capable calls. */
      readonly credentialEpoch?: string
    }
  | {
      readonly kind: "agent"
      readonly sessionId: string
      readonly contextId: string
      readonly forwarded: true
      readonly credentialEpoch?: string
    }

export type Procedure = ((
  input: unknown,
  execution?: ProcedureExecutionContext,
) => Promise<unknown>) & { readonly encoding?: "objects" }

export const objectProcedure = (run: Procedure): Procedure => Object.assign(run, { encoding: "objects" as const })

/** A procedure reached another daemon but could not know its outcome. The
 *  generic invocation layer must answer 500 and retain nothing so the exact
 *  invocation can safely re-enter recovery. */
export class ProcedureInfrastructureFailure extends Error {}

export type DaemonServer = {
  /** Process-local totals only; no rejected values or caller identity. */
  diagnosticDrops(): Readonly<Record<DiagnosticDropReason, number>>
  stop(): Promise<void>
  /** The daemon's routes as the phone gateway answers them on its arm
   *  (phone-gateway.ts `open`): the same handlers, the same envelope, the
   *  same invocation store — a paired phone at the door instead of the
   *  socket's holder. */
  arm: ArmRoutes
}

/* What a station throws is relayed as it is said, but the agent's Pi
   adapter refuses a body over the bound or across lines as malformed — a
   node's build error once made `lock` answer "Tend's agent tools are
   unavailable." (CS-11) — and the answer is kept in the state document,
   which every viewer replicates. */
const speakable = (error: unknown): string => refusalSentenceOf(messageOf(error))

/** The one refusal envelope; a code and a status only where a caller
 *  branches on them (the phone gateway's doors). */
export const errorResponse = (
  message: string,
  refusal?: { status: number; code: string },
): Response =>
  Response.json(
    { error: refusal === undefined ? { message } : { code: refusal.code, message } },
    { status: refusal?.status ?? 400 },
  )

/** 500: the outcome is unknown and nothing was retained. A failure that
 *  has a sentence — the machine that could not be reached — carries it, so
 *  the person reads that rather than a decoder's shrug. */
const infrastructureResponse = (failure?: unknown): Response =>
  failure instanceof ProcedureInfrastructureFailure && failure.message !== ""
    ? Response.json({ error: { message: failure.message } }, { status: 500 })
    : new Response(null, { status: 500 })

const answerResponse = (answer: StoredInvocationAnswer): Response => {
  if (answer.outcome === "result") return Response.json(answer.result)
  if (answer.code === undefined) return errorResponse(answer.message)
  return errorResponse(answer.message, { status: 400, code: answer.code })
}

/** One request's trace (TEL-01): the daemon's own span under the carrier's
 *  parent, told in contiguous stages on the daemon's monotonic clock —
 *  arrival, authorization, outcome — each beginning where the last ended.
 *  A stage that never happened (a replay resolves no caller) is simply
 *  absent. Attributes are the closed vocabulary only: the arm, the caller's
 *  kind, the procedure's name when it is an identifier, sizes and status;
 *  never an id, a credential, an input or a message. */
type RpcTrace = {
  stage(stage: Exclude<TraceStage, "outcome">, outcome: TraceOutcome, attributes?: TraceAttributes): void
  /** A procedure answered (fresh or replayed) — as opposed to the daemon refusing. */
  answered(answer: StoredInvocationAnswer, replay: boolean): void
  finish(status: number, cancelled: boolean): void
}

/** The caller's kind only — never its session, device or credential. */
const callerKind = (caller: ProcedureCaller): NonNullable<TraceAttributes["caller"]> =>
  caller.kind === "agent" && "forwarded" in caller ? "forwarded-agent" : caller.kind

const openRpcTrace = (
  capture: TraceCapture,
  context: DiagnosticContextV1,
  arm: WireArm,
  name: string,
  arrivedAt: number,
): RpcTrace => {
  const { traceId, parentSpanId } = traceCorrelation(context)
  const spanId = newSpanId()
  const base: TraceAttributes = { arm, ...(TRACE_PROCEDURE_PATTERN.test(name) ? { procedure: name } : {}) }
  let previous = arrivedAt
  let answer: { readonly outcome: TraceOutcome; readonly replay: boolean } | undefined
  const emit = (stage: TraceStage, outcome: TraceOutcome, attributes: TraceAttributes = {}) => {
    const end = performance.now()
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

/** How often a quiet stream says "still here" unless the caller shortens
 *  it. It must stay below the away link's edge, which closes a stream after
 *  100 s of silence. */
export const STREAM_KEEPALIVE_MS = 60_000

export const startDaemonServer = async (options: {
  scope: DaemonScope
  /** Shared with catalogued reads, so stream cursors resolve on the same index. */
  conversationPager?: ReturnType<typeof createConversationPager>
  socketPath: string
  /** Present only for a daemon launched from a validated Linux active pair. */
  artifactGeneration?: ArtifactGeneration
  writer: StateWriter
  /** The reading daemon may project a merged multi-machine board. The writer
   *  remains the invocation/durability owner; only snapshot publication is
   *  replaceable. */
  snapshots?: SnapshotSource
  /** The relay-facing arm may expose a narrower, machine-owned projection.
   *  Omit it to preserve the same projection on both arms. */
  gatewaySnapshots?: SnapshotSource
  procedures: Record<string, Procedure>
  /** Private managed-channel custody, outside the SDK and invocation ledger. */
  machineSealBinding?: (expected: MachineSealBindingRequest) => Omit<MachineSealBinding, "daemonInstanceId"> | undefined
  /** Private managed-channel grant owner; never part of the SDK or phone arm. */
  machineGrants?: MachineGrantOwner
  publicationRpc?: (method: "list" | "read" | "settle" | "references" | "reconcile-authority", credential: string, input: unknown) => Promise<unknown>
  /** Trusted managed socket only; deliberately outside the generic RPC bridge. */
  registerPublicationOwner?: (input: unknown) => Promise<unknown>
  listen?: DaemonListen
  /** Own one publication-body deadline and return its timer cancellation. */
  schedulePublicationBodyTimeout?: (expired: () => void, milliseconds: number) => () => void
  /** PTY process seam; production uses the daemon's Bun terminal runtime. */
  attachmentBackend?: AttachmentBackend
  views?: ViewStore
  /** Consulted when the static table misses — actions live and die with
   *  their contexts, so their arms resolve at call time. */
  resolveProcedure?: (name: string) => Procedure | undefined
  /** The conversation host's stream surface (chat-surface S5): absent on a
   *  daemon without conversations, and the route answers 404 there. */
  conversations?: {
    subscribe(
      id: string,
      listener: (line: ConversationStreamLine) => void,
    ): () => void
    transcript(id: string): ConversationState | undefined
  }
  /** The reading daemon's relay (chat-surface S10): a session another
   *  machine hosts answers with THAT daemon's stream, bytes piped whole.
   *  Undefined answers fall through to 404. */
  conversationStreamProxy?: (
    sessionId: string,
    scope: DaemonScope,
  ) => Promise<ReadableStream<Uint8Array> | undefined>
  /** A session id two machines claim has no honest stream — refused BEFORE
   *  the local record is even consulted, exactly like the merged board's
   *  own collision handling. */
  refuseConversationStream?: (sessionId: string) => boolean
  /** Resolve only against the durable current document. A supplied but
   *  invalid credential never falls back to user identity. */
  resolveAgent?: (
    token: string,
  ) => { sessionId: string; contextId: string } | undefined
  /** Ephemeral process-start identity for read-only tool discovery. Every
   *  authority-bearing call waits for its always-resolving publication
   *  barrier and then returns to resolveAgent's durable truth. */
  resolveStartingAgent?: (
    token: string,
  ) =>
    | {
        sessionId: string
        contextId: string
        publication: Promise<void>
      }
    | undefined
  /** How often a quiet stream on the arm says it is still there, so a
   *  proxy's idle limit never cuts it (the away link's edge closes after
   *  100 s of silence). Default `STREAM_KEEPALIVE_MS`; tests shorten it. */
  keepaliveMs?: number
  /** The clock the stream keepalive runs on: the wall clock in production,
   *  a test's own when it drives a heartbeat by hand. The publication
   *  body-read bounds have their own seam, `schedulePublicationBodyTimeout`. */
  timers?: Timers
  /** The process-local trace capture (TEL-01). When present, every RPC that
   *  carries a valid diagnostic carrier records its arrival, authorization
   *  and outcome there under the carrier's trace id. Absent, nothing is
   *  recorded and nothing else changes. */
  traces?: TraceCapture
  /** Where a cleanup failure no caller waits on is spoken; the daemon's stderr. */
  report?: (message: string, error: unknown) => void
}): Promise<DaemonServer> => {
  const { socketPath, writer, procedures } = options
  const report = reporterOf(options.report)
  let acceptingRpc = true
  let server: Bun.Server<undefined> | undefined
  let serverStopping: Promise<void> | undefined
  const scope = options.scope.child(() => {
    acceptingRpc = false
    // Bun must force-close connections before explicit source cancellation.
    if (server !== undefined) serverStopping = Promise.resolve(server.stop(true))
    void serverStopping?.catch(() => undefined)
  })
  scope.own(async () => { await serverStopping })
  try {
  const conversationProxies = scope.child()
  const streams = scope.child()
  const handlers = scope.child()
  const conversationPager = options.conversationPager ?? createConversationPager()
  if (options.conversationPager === undefined) scope.own(() => conversationPager.close())
  const objectEncoding = createObjectEncodingRuntime({ scope, report })
  const snapshots: SnapshotSource =
    options.snapshots ?? createStateSnapshotSource(writer)
  const gatewaySnapshots = options.gatewaySnapshots ?? snapshots
  /* A stream opened with a credential is a session's, not the person's: it
     reads the same board without the person's unsent comments. */
  const credentialedSnapshots = withoutDraftCommentsSource(snapshots)
  const daemonInstanceId = crypto.randomUUID()
  const deploymentIdentity =
    options.artifactGeneration === undefined
      ? {}
      : { artifactGeneration: options.artifactGeneration }
  const inFlightInvocations = new Map<string, Promise<StoredInvocationAnswer>>()
  const attachmentRoutes = createAttachmentRoutes({
    scope,
    command: async id => {
      const attach = procedures["sessions.attach"]
      if (attach === undefined) throw new Error("Terminal attachments are unavailable on this daemon.")
      return attach({ id }, { caller: { kind: "user" } })
    },
    ...(options.attachmentBackend === undefined ? {} : { spawn: options.attachmentBackend }),
  })
  /* A completed procedure owns its answer even when persistence fails. */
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
        !ACTION_PROCEDURE.test(name) ||
        (caller.credentialEpoch !== undefined) !== needsCredentialEpoch
      ) {
        throw new Error("The forwarded agent identity is invalid.")
      }
      return { kind: "forwarded-agent", ...caller }
    }
    /* §7: these reads belong to the private socket, not to a caller. Their
       route is classified before looking at an irrelevant bearer, and their
       retries therefore share the open/user invocation namespace too. */
    if (globallyOpenReadProcedures.has(name)) return { kind: "user" }
    if (authorization === null) return { kind: "user" }
    const match = /^Bearer ([0-9a-f]{32})$/.exec(authorization)
    if (match === null) {
      throw new Error("The Tend session credential is invalid.")
    }
    const token = match[1]!
    /* The one-way epoch is needed only for an invocation namespace. Finish
       that work before the durable identity read, then return synchronously
       into dispatch so ownership cannot change in an await gap. */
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
        contextId: authorization.contextId,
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
    allowStartingIdentity: boolean,
  ): Promise<ProcedureCaller | undefined> => {
    const active = activeCallerFor(authorization)
    if (active !== undefined || authorization.kind !== "agent") return active
    const starting = options.resolveStartingAgent?.(authorization.token)
    if (starting === undefined) {
      /* Publication may have completed between the durable read and the
         ephemeral lookup. Close that handoff window with one final read. */
      return activeCallerFor(authorization)
    }
    if (allowStartingIdentity) {
      /* A concurrent settle may remove this entry after the lookup. Finishing
         this one read remains safe: it cannot invoke or retain anything. */
      return {
        ...authorization,
        sessionId: starting.sessionId,
        contextId: starting.contextId,
      }
    }
    await starting.publication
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
    if ("forwarded" in caller) return ACTION_PROCEDURE.test(name)
    if (name === "tools" || agentDirectProcedures.has(name)) {
      return true
    }
    const segments = name.split(".")
    return (
      segments.length === 3 &&
      segments[0] === "actions"
    )
  }

  /* A dead socket file from a daemon that never got to clean up would make
     this one fail to bind. Only "already gone" is the outcome asked for —
     anything else (a permission problem, a directory in the way) must speak
     now, where the message is clear, not at the bind. */
  await unlink(socketPath).catch((error: NodeJS.ErrnoException) => {
    if (error?.code !== "ENOENT") throw error
  })

  const keepaliveMs = options.keepaliveMs ?? STREAM_KEEPALIVE_MS
  const timers = options.timers ?? realTimers
  /** A stream that says "still here" whenever it has been quiet for `ms`:
   *  the line rides the stream's own envelope, so sequence discipline holds.
   *  Every arm gets one — the socket too: a reading daemon reads a remote
   *  daemon's socket through an SSH tunnel and drops a stream that stays
   *  silent for five minutes (daemon-channel-client.ts), so a quiet board
   *  must say so or the link is torn down on a healthy line. */
  type StreamLifetime = {
    retired: boolean
    stop?: () => Promise<void>
    complete(): void
  }
  const keptAlive = (
    lifetime: StreamLifetime,
    stream: ReadableStream<Uint8Array>,
    keepalive: () => Uint8Array,
    ms: number,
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
    const finish = (kind: "cancel" | "close" | "error" | "source-error", reason?: unknown) => {
      if (finishing !== undefined) return finishing
      const completion = Promise.withResolvers<void>()
      finishing = completion.promise
      stopped = true
      clear()
      if (kind === "close") out.close()
      if (kind === "error" || kind === "source-error") out.error(reason)
      void (async () => {
        try {
          // An errored source already carries its primary failure to the wire.
          // Cancelling that source would only reject with the same failure.
          if (kind !== "source-error") await reader.cancel(reason)
        } finally {
          await reading?.catch(() => undefined)
          reader.releaseLock()
          lifetime.complete()
        }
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
          // Do not allocate a new envelope ahead of buffered source frames.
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

  /* `changes` carries no snapshot: a reader that re-reads what it needs on
     its own — the agent extension, one per Pi child — costs the daemon one
     short line per revision, not a full board encode through the shared
     compression pool for each of them. */
  const boardStream = (source: SnapshotSource, lifetime: StreamLifetime, shape: "snapshots" | "changes") => {
    const envelope = createStreamEnvelopeWriter({ daemonInstanceId, streamId: crypto.randomUUID(), buildId: TEND_BUILD_ID, ...deploymentIdentity })
    const text = new TextEncoder()
    const greeting = [
      text.encode(JSON.stringify(envelope.hello()) + "\n"),
      text.encode(JSON.stringify(envelope.status("ready")) + "\n"),
    ]
    let stopSubscription = () => {}
    let subscribed = true
    const unsubscribe = () => {
      if (!subscribed) return
      subscribed = false
      stopSubscription()
    }
    const latest = createLatestObjectStream({
      gzip: objectEncoding.patient,
      whenBudgetFull: "wait",
      maxObjectBytes: STREAM_BOARD_MAX_BYTES,
      // Stamp sequence only when a revision actually starts encoding. Pending
      // revisions may be coalesced before any work or wire identity is spent.
      mapObject: shape === "snapshots"
        ? snapshot => envelope.wrap({ type: "snapshot", snapshot })
        : () => envelope.wrap({ type: "changed" }),
      onCancel: () => unsubscribe(),
    })
    latest.publish(source.current())
    stopSubscription = source.subscribe(snapshot => latest.publish(snapshot))
    const reader = latest.stream.getReader()
    const body = new ReadableStream<Uint8Array>({
      async pull(controller) {
        const first = greeting.shift()
        if (first !== undefined) { controller.enqueue(first); return }
        const next = await reader.read()
        if (next.done) controller.close()
        else controller.enqueue(next.value)
      },
      async cancel() { unsubscribe(); await reader.cancel(); reader.releaseLock() },
    }, { highWaterMark: 0 })
    // A transport heartbeat must not advance the logical sequence past a board
    // still being assembled. Blank NDJSON is already the proxy's keepalive.
    return keptAlive(lifetime, body, () => new Uint8Array([0x0a]), keepaliveMs)
  }

  /** One conversation's stream (chat-surface S5): the same envelope
   *  discipline as the board stream, the coalescing law in
   *  `conversation-stream.ts`. Answers undefined when the session is not a
   *  conversation on this daemon's board — the route 404s. */
  const conversationStream = (sessionId: string, lifetime: StreamLifetime): ReadableStream<Uint8Array> | undefined => {
    const conversations = options.conversations
    if (conversations === undefined) return undefined
    const record = writer
      .current()
      .contexts.flatMap((context) => context.sessions)
      .find((session) => session.id === sessionId)
    if (record?.run?.kind !== "conversation") return undefined
    const envelope = createStreamEnvelopeWriter({ daemonInstanceId, streamId: crypto.randomUUID(), buildId: TEND_BUILD_ID })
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
      }), { gzip: objectEncoding.patient, whenBudgetFull: "wait", maxObjectBytes: STREAM_CHAT_MAX_BYTES }),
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

  const runProcedure = async (
    procedure: Procedure,
    input: unknown,
    execution?: ProcedureExecutionContext,
  ): Promise<StoredInvocationAnswer> => {
    try {
      const result = await procedure(input, execution)
      return { outcome: "result", result: result === undefined ? {} : result }
    } catch (error) {
      if (error instanceof ProcedureInfrastructureFailure || error instanceof ConversationReadFailure) throw error
      /* An unreachable machine is no answer to a stamped call: retained, the
         same id would replay "unreachable" after the machine is back. */
      if (error instanceof MachineUnavailable && execution?.invocationId !== undefined) throw new ProcedureInfrastructureFailure(error.message)
      if (error instanceof StationHeldElsewhere) return { outcome: "error", message: speakable(error), code: error.code }
      return { outcome: "error", message: speakable(error) }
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
    const optionalContext = {
      ...(signal === undefined ? {} : { signal }),
      ...(diagnostics === undefined ? {} : { diagnostics }),
    }
    if (caller.kind === "user") {
      return invocationId === undefined && signal === undefined && diagnostics === undefined
        ? undefined
        : {
            ...optionalContext,
            ...(invocationId === undefined ? {} : { invocationId }),
            ...(retainAnswer && invocationId !== undefined
              ? { retainedInvocationId: invocationId }
              : {}),
          }
    }
    return {
      caller,
      ...optionalContext,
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
      const caller = await callerForUnstoredCall(
        authorization,
        name === "tools" && Object.keys(input).length === 0,
      )
      if (caller === undefined) {
        trace?.stage("authorization", "refused")
        return errorResponse("The Tend session credential is invalid.")
      }
      if (!agentMayCall(name, caller)) {
        trace?.stage("authorization", "refused")
        return errorResponse(
          "The Tend session credential cannot reach that procedure.",
        )
      }
      trace?.stage("authorization", "ok", { caller: callerKind(caller) })
      const procedure = Object.hasOwn(procedures, name)
        ? procedures[name]
        : options.resolveProcedure?.(name)
      if (procedure === undefined) {
        return errorResponse(`The procedure "${name}" does not exist.`)
      }
      const answer = await runProcedure(
        procedure,
        input,
        executionFor(caller, signal, undefined, false, admitDiagnostics()),
      )
      trace?.answered(answer, false)
      return answerResponse(answer)
    }
    if (typeof invocationId !== "string" || invocationId.length === 0) {
      return errorResponse("The invocationId must be a non-empty string.")
    }
    /* Exact stored replay semantics remain unchanged for durable and stale
       tokens. Only a positively pending token waits before it can touch the
       invocation machinery; publication failure then leaves no residue. */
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
        return errorResponse("The Tend session credential is invalid.")
      }
      if (!agentMayCall(name, caller)) {
        trace?.stage("authorization", "refused")
        return errorResponse("The Tend session credential cannot reach that procedure.")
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
    /* An exact replay is safe from its credential epoch + procedure + id.
       A miss must resolve current durable identity and scope immediately
       before any new procedure lookup or execution. */
    const caller = activeCallerFor(authorization)
    if (caller === undefined) {
      trace?.stage("authorization", "refused")
      return errorResponse("The Tend session credential is invalid.")
    }
    if (!agentMayCall(name, caller)) {
      trace?.stage("authorization", "refused")
      return errorResponse(
        "The Tend session credential cannot reach that procedure.",
      )
    }
    trace?.stage("authorization", "ok", { caller: callerKind(caller) })
    const procedure = Object.hasOwn(procedures, name)
      ? procedures[name]
      : options.resolveProcedure?.(name)
    if (procedure === undefined) {
      return errorResponse(`The procedure "${name}" does not exist.`)
    }
    const running = (async () => {
      let answer = await runProcedure(
        procedure,
        input,
        executionFor(
          caller,
          signal,
          storedInvocationId,
          hasRetainAnswer,
          admitDiagnostics(),
        ),
      )
      if (hasRetainAnswer) {
        const current = writer.current()
        if (
          current.retainedInvocations.includes(storedInvocationId) &&
          Object.hasOwn(current.invocations, storedInvocationId)
        ) {
          /* A retained answer that appeared while this invocation was the
             sole in-flight owner is the procedure's atomic commit. Make
             that persisted answer authoritative; no second writer call or
             payload-identity convention is needed. */
          answer = current.invocations[storedInvocationId]!
        }
      }
      completedInvocations.set(storedInvocationId, answer)
      /* No eviction here: an evicted answer would make a retried
         invocationId miss and re-run its procedure, duplicating external
         side effects. The exact-replay contract keeps every completed
         answer until its store succeeds; a persistently failing writer is
         fatal by its own law, which ends the wait. */
      await storeAnswer(storedInvocationId, answer, hasRetainAnswer)
      completedInvocations.delete(storedInvocationId)
      return answer
    })()
      .finally(() => {
        inFlightInvocations.delete(storedInvocationId)
      })
    inFlightInvocations.set(storedInvocationId, running)
    hold(running)
    // The reply may leave early; the admitted request still joins execution.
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
    /** The daemon's clock at admission: where a request's trace begins. */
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
      const cancelTimeout = options.schedulePublicationBodyTimeout
        ? options.schedulePublicationBodyTimeout(expire, 5_000)
        : (() => { const timeout = setTimeout(expire, 5_000); return () => clearTimeout(timeout) })()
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
      ? openRpcTrace(options.traces, diagnosticOutcome.context, phone === undefined ? "socket" : "gateway", name, lifetime.arrivedAt)
      : undefined
    let response: Response
    try { response = await answerRpc(request, name, lifetime, phone, diagnosticOutcome, trace) }
    catch (error) {
      // Unreachable by construction (answerRpc answers 500 itself); still no lost outcome.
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
    const cancelTimeout = options.schedulePublicationBodyTimeout
      ? options.schedulePublicationBodyTimeout(expire, 5_000)
      : (() => { const timeout = setTimeout(expire, 5_000); return () => clearTimeout(timeout) })()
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

  /** The envelope past the arm's door: the body, the caller, the procedure. */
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
      /* The phone was checked at the arm's door: every call it makes is
         the phone's, by name; an agent bearer never gets this far. */
      authorization = { kind: "device", ...phone }
    } else {
      try {
        /* Parse the body and prepare the one-way replay namespace before
           exact-answer recovery or the final durable identity read. */
        const hasInvocationId =
          typeof body.invocationId === "string" && body.invocationId.length > 0
        authorization = authorizationFor(name, request, hasInvocationId)
      } catch {
        trace?.stage("authorization", "refused")
        return errorResponse("The Tend session credential is invalid.")
      }
    }
    /* Procedure refusals are exact stored answers. Infrastructure that
       prevents storing one stays transport-ambiguous. */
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
      const bytes = await encodeFiniteObject(await response.json(), {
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
    // The cancellation promise stays in this admitted handler and is joined below.
    const expire = () => { timedOut = true; cancellation = cancel() }
    const cancelTimeout = options.schedulePublicationBodyTimeout
      ? options.schedulePublicationBodyTimeout(expire, 5_000)
      : (() => { const timer = setTimeout(expire, 5_000); return () => clearTimeout(timer) })()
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
    const cancelTimeout = options.schedulePublicationBodyTimeout
      ? options.schedulePublicationBodyTimeout(expire, 5_000)
      : (() => { const timer = setTimeout(expire, 5_000); return () => clearTimeout(timer) })()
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
    const lifetime: RpcLifetime = { signal: abort.signal, arrivedAt: performance.now() }
    const cancel = () => {
      abort.abort(request.signal.reason)
      void lifetime.cancelBody?.().catch(() => undefined)
    }
    const owner = handlers.child(cancel)
    const reply = Promise.withResolvers<Response>()
    const finished = Promise.withResolvers<void>()
    request.signal.addEventListener("abort", cancel, { once: true })
    owner.runFork(Effect.promise(async () => {
      try {
        reply.resolve(await handle(request, procedureName, lifetime, phone))
      } catch (error) { reply.reject(error) }
      finally {
        try {
          await lifetime.execution?.catch(() => undefined)
          await lifetime.cancelBody?.()
          if (lifetime.cleanupFailure !== undefined) throw lifetime.cleanupFailure.error
        } finally {
          request.signal.removeEventListener("abort", cancel)
          finished.resolve()
        }
      }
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

  /** The routes both arms share, after the arm's own door. */
  const serveWire = async (
    request: Request,
    pathname: string,
    arm: WireArm,
    phone?: PairedPhone,
  ): Promise<Response> => {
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
      // The network arm has already authenticated the device. On the private
      // socket only the user may attach: agent and forwarded bearers cannot.
      const owner = arm === "gateway"
        ? phone === undefined ? undefined : `device:${phone.deviceId}`
        : request.headers.has("authorization") ? undefined : "user"
      return attachmentRoutes.answer(request, pathname, owner)
    }
    if (request.method === "GET") {
      if (pathname === "/v1/health") return healthResponse(arm)
      /* GET /v1/views/<contextId>/<fingerprint> — the context's own React,
         browser-built, immutable per fingerprint (§8). */
      const viewMatch = pathname.match(contextViewRoutePattern)
      if (viewMatch !== null) {
        const source = options.views?.get(viewMatch[1]!, viewMatch[2]!)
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
          /* Every arm keeps its stream alive, the socket too: a reading daemon
             reads a remote daemon through an SSH tunnel and drops a stream
             silent for five minutes (daemon-channel-client.ts). */
          return new Response(
            boardStream(source, lifetime, pathname === "/v1/board/stream" ? "snapshots" : "changes"),
            {
              headers: {
                "cache-control": "no-store",
                "content-type": "application/x-ndjson",
              },
            },
          )
        })
      }
      /* GET /v1/sessions/<id>/conversation/stream — one conversation's
         hello/snapshot/progress feed (chat-surface S5). */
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
          /* The proxy's lines already carry the remote daemon's identity and
             sequence. A blank NDJSON line keeps the edge alive while remaining
             outside that envelope; both stream consumers deliberately drain it. */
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

  const serverOptions = {
    unix: socketPath,
    development: false,
    /* A board response is intentionally quiet between committed snapshots.
       The private UDS server therefore has no idle timeout; shutdown still
       force-closes every accepted connection. */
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
    try { await scope.close() }
    catch (cleanup) { throw new AggregateError([error, cleanup], "Daemon server startup and cleanup failed.") }
    throw error
  }
}
