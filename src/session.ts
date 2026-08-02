import { isAbsolute } from "node:path"
import { Effect, Schema } from "effect"
// Type-only, and it has to stay that way: `companion.ts` imports
// `SessionIdSchema` from here as a value, so a value import back would close a
// runtime cycle. `import type` is erased, so the emitted module graph stays
// one-directional.
import type { CompanionDefinition, CompanionHandle } from "./companion"
import {
  isSessionAgentStatus,
  isSessionDisplayName,
  SESSION_ISSUE_WIRE_MESSAGES,
  SESSION_OPERATION_WIRE_MESSAGES,
  type SessionIssueCode,
  type SessionOperationErrorCode,
} from "./wire-vocabulary"

const trimmedNonEmptyString = Schema.String.pipe(
  Schema.filter(
    (value) => value.length > 0 && value.trim() === value,
    { message: () => "must be a non-empty trimmed string" },
  ),
)

const isBoundedIdentifier = (value: string): boolean =>
  value.length > 0 &&
  value.length <= 256 &&
  value.trim() === value &&
  !/[\u0000-\u001f\u007f]/.test(value)

export const isSessionId = isBoundedIdentifier

/**
 * Whether the daemon reading this is the thing that will run the program.
 *
 * Capability provisioning belongs to the execution target, and a capability
 * this daemon mints only works on this daemon's machine — the file carries
 * local permissions and the socket path written inside it is a local path. So
 * an absent target means "here"; a present one means somewhere else, and
 * whatever daemon lives there provisions it instead. For a daemon home that is
 * that home's own daemon, which is why remote residency needed nothing built
 * for this; for an ssh target it is nobody, which is why that model is being
 * retired.
 *
 * It lives here rather than beside either caller because both the session
 * launch and the companion consult decide it, for the same reason, and two
 * copies of this sentence drifting apart would reopen half of the capability
 * hole silently — the companion half, which is invisible until someone notices
 * a board that was never written.
 */
export const runsOnThisMachine = (
  execution: SessionExecutionTarget | undefined,
): boolean => execution === undefined

export const SessionIdSchema = Schema.String.pipe(
  Schema.filter(isSessionId, {
    message: () => "must be a safe bounded session identity",
  }),
)

export const ContextIdSchema = Schema.String.pipe(
  Schema.filter(isBoundedIdentifier, {
    message: () => "must be a safe bounded context identity",
  }),
)

const sessionAttachmentIdPattern = /^[A-Za-z0-9][A-Za-z0-9_-]*$/

export const isSessionAttachmentId = (value: string): boolean =>
  value.length <= 128 && sessionAttachmentIdPattern.test(value)

export const SessionAttachmentIdSchema = Schema.String.pipe(
  Schema.filter(isSessionAttachmentId, {
    message: () => "must be a safe bounded attachment identity",
  }),
)

const argumentString = Schema.String.pipe(
  Schema.filter((value) => !value.includes("\0"), {
    message: () => "must not contain a null byte",
  }),
)

const executableString = trimmedNonEmptyString.pipe(
  Schema.filter((value) => !value.includes("\0"), {
    message: () => "must not contain a null byte",
  }),
)

const absoluteWorkingDirectory = Schema.String.pipe(
  Schema.filter(
    (value) =>
      value.length > 0 &&
      value.trim() === value &&
      !value.includes("\0") &&
      isAbsolute(value),
    { message: () => "must be an absolute path" },
  ),
)

const environmentName = Schema.String.pipe(
  Schema.pattern(/^[A-Za-z_][A-Za-z0-9_]*$/),
)

export const isSshHostAlias = (value: string): boolean =>
  value.length <= 255 &&
  /^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(value)

const sshHostAlias = trimmedNonEmptyString.pipe(
  Schema.filter(
    (value) => isSshHostAlias(value),
    {
      message: () =>
        "must be a literal SSH config host alias without option syntax",
    },
  ),
)

const remoteCommandPrefix = Schema.Array(argumentString).pipe(
  Schema.filter(
    (value) =>
      value.length > 0 &&
      value.length <= 32 &&
      value[0] !== undefined &&
      value[0].length > 0 &&
      value[0].trim() === value[0],
    {
      message: () =>
        "must contain a bounded executable command prefix",
    },
  ),
)

export const SshSessionExecutionTargetSchema = Schema.Struct({
  kind: Schema.Literal("ssh"),
  host: sshHostAlias,
  workingDirectory: absoluteWorkingDirectory,
  commandPrefix: Schema.optional(remoteCommandPrefix),
})

export const SessionExecutionTargetSchema =
  SshSessionExecutionTargetSchema

export type SshSessionExecutionTarget =
  typeof SshSessionExecutionTargetSchema.Type
export type SessionExecutionTarget =
  typeof SessionExecutionTargetSchema.Type

const revisionNumber = Schema.Number.pipe(
  Schema.filter(
    (value) => Number.isSafeInteger(value) && value >= 0,
    { message: () => "must be a non-negative safe integer" },
  ),
)

export const SessionLaunchSchema = Schema.Struct({
  executable: executableString,
  args: Schema.Array(argumentString),
  adapterKey: Schema.optional(SessionIdSchema),
  cwd: Schema.optional(absoluteWorkingDirectory),
  execution: Schema.optional(SessionExecutionTargetSchema),
  env: Schema.optional(
    Schema.Record({ key: environmentName, value: argumentString }),
  ),
})

export type SessionLaunch = typeof SessionLaunchSchema.Type

/**
 * The resolved launch, kept on the session's record so the session can be
 * started again from nothing but what Tend already knows.
 *
 * It is deliberately narrower than `SessionLaunch`. `adapterKey` and
 * `execution` are already columns on the record and re-reading them from two
 * places is how two answers to one question start disagreeing; what is left is
 * the command itself.
 *
 * `env` is stored exactly as the context resolved it — **before** the
 * capability variable is applied or stripped. A capability is minted per start
 * and its file path is only meaningful for the daemon that minted it, so
 * persisting the environment a program actually ran with would persist a
 * credential that is stale by the time anyone reads it. Reviving re-mints and
 * re-applies, exactly as creating does.
 */
export const SessionRecordLaunchSchema = Schema.Struct({
  executable: executableString,
  args: Schema.Array(argumentString),
  cwd: Schema.optional(absoluteWorkingDirectory),
  env: Schema.optional(
    Schema.Record({ key: environmentName, value: argumentString }),
  ),
})

export type SessionRecordLaunch = typeof SessionRecordLaunchSchema.Type

export interface SessionLaunchRequest {
  readonly sessionId: string
  readonly contextId: string
  readonly repositoryPath: string
  readonly requestedLaunch: SessionLaunch
}

export type SessionLaunchResolver = (
  request: SessionLaunchRequest,
) => Effect.Effect<SessionLaunch, unknown>

export const SessionDisplayNameSchema = Schema.String.pipe(
  Schema.filter(isSessionDisplayName, {
    message: () =>
      "must be bounded single-line text without control characters",
  }),
)

export const CreateSessionInputSchema = Schema.Struct({
  id: Schema.optional(SessionIdSchema),
  contextId: ContextIdSchema,
  /**
   * The name the card leads with, settable at birth by whoever creates the
   * session — the same bounded single line `setDisplayName` writes later.
   * Absent, the card shows the id, and the id is a poor sentence.
   */
  displayName: Schema.optional(SessionDisplayNameSchema),
  launch: SessionLaunchSchema,
})

export type CreateSessionInput = typeof CreateSessionInputSchema.Type

export const TransferSessionInputSchema = Schema.Struct({
  sessionId: SessionIdSchema,
  toContextId: ContextIdSchema,
  /**
   * What a move hands the destination context's arrival handler — the answers
   * typed at the door on a user gesture, or whatever a context passes when it
   * transfers a session itself. Opaque at this layer on purpose: the payload is bounded
   * exactly like artifact interaction data at the two edges that own those
   * bounds — the transfer route and the runtime's arrival hook — and the
   * registry never stores it. A moved session keeps no memory of the question.
   */
  data: Schema.optional(Schema.Unknown),
})

export type TransferSessionInput = typeof TransferSessionInputSchema.Type

export const SessionMutationInputSchema = Schema.Struct({
  sessionId: SessionIdSchema,
})

export type SessionMutationInput = typeof SessionMutationInputSchema.Type

export const SetSessionDisplayNameInputSchema = Schema.Struct({
  sessionId: SessionIdSchema,
  displayName: Schema.Union(SessionDisplayNameSchema, Schema.Null),
})

export type SetSessionDisplayNameInput =
  typeof SetSessionDisplayNameInputSchema.Type

const sessionInputEncoder = new TextEncoder()
const maximumSessionInputBytes = 4 * 1024

const SessionInputTextSchema = Schema.String.pipe(
  Schema.filter(
    (value) =>
      value.length > 0 &&
      sessionInputEncoder.encode(value).byteLength <=
        maximumSessionInputBytes &&
      !/[\u0000-\u001f\u007f\u0085\u2028\u2029]/.test(value),
    {
      message: () =>
        "must be bounded single-line text without control characters",
    },
  ),
)

export const SendSessionInputSchema = Schema.Struct({
  sessionId: SessionIdSchema,
  input: SessionInputTextSchema,
})

export type SendSessionInput = typeof SendSessionInputSchema.Type

export type SessionLifecycle = "starting" | "alive" | "missing"

export const SessionLifecycleSchema = Schema.Literal(
  "starting",
  "alive",
  "missing",
)

export type SessionActivity =
  | "running"
  | "idle"
  | "requires-attention"

export const SessionActivitySchema = Schema.Literal(
  "running",
  "idle",
  "requires-attention",
)

export const SessionAgentStatusSchema = Schema.String.pipe(
  Schema.filter(isSessionAgentStatus, {
    message: () => "must be bounded trimmed single-line text",
  }),
)

export type SessionAgentStatus = typeof SessionAgentStatusSchema.Type

/**
 * What is wrong with a session, in one line on its card. A companion is
 * invisible while it works; the only time it takes room on the canvas is when
 * a consult it was asked for did not come back.
 *
 * Both the code and the exact sentence it travels with come from the shared
 * wire vocabulary, so rewording one is rewording the only copy.
 */
const sessionIssueSchema = <Code extends SessionIssueCode>(code: Code) =>
  Schema.Struct({
    code: Schema.Literal(code),
    message: Schema.Literal(SESSION_ISSUE_WIRE_MESSAGES[code]),
  })

export const SessionIssueSchema = Schema.Union(
  sessionIssueSchema("zellij-unavailable"),
  sessionIssueSchema("companion-unavailable"),
)

export type SessionIssue = typeof SessionIssueSchema.Type

export const companionUnavailableIssue: SessionIssue = Object.freeze({
  code: "companion-unavailable",
  message: SESSION_ISSUE_WIRE_MESSAGES["companion-unavailable"],
})

export interface SessionView {
  readonly id: string
  readonly attachmentId: string
  readonly contextId: string
  readonly archived: boolean
  readonly displayName?: string
  readonly agentStatus?: SessionAgentStatus
  readonly activity?: SessionActivity
  readonly lifecycle?: SessionLifecycle
  readonly issue?: SessionIssue
  /**
   * Whether `revive` would be allowed to try — present only when it would.
   *
   * It says a launch was persisted and the session is not archived; it says
   * nothing about whether the session is running. The renderer needs both
   * halves to decide, because a card that is `missing` for a record predating
   * persisted launches has nothing to revive from, and a Revive button there
   * would be a promise Tend cannot keep.
   */
  readonly revivable?: true
}

export const SessionViewSchema = Schema.Struct({
  id: SessionIdSchema,
  attachmentId: SessionAttachmentIdSchema,
  contextId: ContextIdSchema,
  archived: Schema.Boolean,
  displayName: Schema.optional(SessionDisplayNameSchema),
  agentStatus: Schema.optional(SessionAgentStatusSchema),
  activity: Schema.optional(SessionActivitySchema),
  lifecycle: Schema.optional(SessionLifecycleSchema),
  issue: Schema.optional(SessionIssueSchema),
  revivable: Schema.optional(Schema.Literal(true)),
})

export interface SessionInventory {
  readonly revision: number
  readonly sessions: readonly SessionView[]
}

export const SessionInventorySchema = Schema.Struct({
  revision: revisionNumber,
  sessions: Schema.Array(SessionViewSchema),
})

export const SessionOperationErrorCodeSchema = Schema.Literal(
  ...(Object.keys(SESSION_OPERATION_WIRE_MESSAGES) as [
    SessionOperationErrorCode,
    ...SessionOperationErrorCode[],
  ]),
)

export type { SessionOperationErrorCode }

/**
 * A session operation that failed, and the one sentence that failure travels
 * with. The message is derived, never passed in: the renderer accepts a failure
 * only when the bytes match the code exactly, and fifty call sites each writing
 * out their own copy of the sentence is fifty chances to be almost right.
 */
export class SessionOperationError {
  readonly _tag = "SessionOperationError"
  readonly message: string

  constructor(readonly code: SessionOperationErrorCode) {
    this.message = SESSION_OPERATION_WIRE_MESSAGES[code]
  }
}

export interface SessionApi {
  readonly archive: (
    input: SessionMutationInput,
  ) => Effect.Effect<SessionView, SessionOperationError>
  readonly create: (
    input: CreateSessionInput,
  ) => Effect.Effect<SessionView, SessionOperationError>
  readonly inspect: () =>
    Effect.Effect<SessionInventory, SessionOperationError>
  readonly restore: (
    input: SessionMutationInput,
  ) => Effect.Effect<SessionView, SessionOperationError>
  /**
   * Starts a session's program again from the launch persisted when it was
   * created — same session, same attachment, so every window, artifact and
   * board that pointed at it still does.
   *
   * Idempotent while the session is alive. A session that is archived, or old
   * enough to carry no launch, answers `session-revive-unavailable`.
   */
  readonly revive: (
    input: SessionMutationInput,
  ) => Effect.Effect<SessionView, SessionOperationError>
  readonly sendInput: (
    input: SendSessionInput,
  ) => Effect.Effect<void, SessionOperationError>
  readonly setDisplayName: (
    input: SetSessionDisplayNameInput,
  ) => Effect.Effect<SessionView, SessionOperationError>
  readonly transfer: (
    input: TransferSessionInput,
  ) => Effect.Effect<SessionView, SessionOperationError>
}

/**
 * What any holder of a Tend session surface can do, in-process or across the
 * wire. `daemon-client.ts` publishes exactly this to a client talking to a
 * daemon over a socket, which is why nothing daemon-local may join it.
 */
export interface TendToolkit {
  readonly sessions: SessionApi
}

/**
 * What code running *inside* a context's own runtime holds: everything a wire
 * client can do, plus the things that only exist where the context lives. A
 * command's `run`, an arrival handler, and a context's `setup` all get this.
 *
 * The split is not ceremony. A companion is declared in the daemon that runs
 * the context — there is no wire route for "declare a companion" and there
 * should not be, so a client-side toolkit cannot honour one. Putting
 * `companion` on `TendToolkit` would have made the wire client's type promise
 * something its implementation could not do, which is the same species of lie
 * as a fake gentler than production.
 */
export interface ContextRuntimeToolkit extends TendToolkit {
  /**
   * Declares a persistent companion agent alongside one of this context's
   * sessions — one conversation per `(sessionId, id)`. The handle is cheap and
   * idempotent: declaring the same companion twice reaches the same
   * conversation and the same serial queue. Nothing runs until the first
   * `consult` or `dispatch`, and an invalid definition fails on the effect the
   * author runs rather than throwing out of setup.
   *
   * Reachable from a command because a command is where an agent's question
   * arrives, and answering it is the obvious thing to want a companion for. It
   * was the one place that could not: authors were stashing `setup`'s toolkit
   * in a module-level variable and closing over it.
   */
  readonly companion: (definition: CompanionDefinition) => CompanionHandle
}

export interface SessionTransportLaunch {
  readonly zellijSessionId: string
  readonly args: readonly [string, ...string[]]
  readonly cwd?: string
  readonly execution?: SessionExecutionTarget
  readonly env?: Readonly<Record<string, string>>
}

export class SessionTransportCreateError {
  readonly _tag = "SessionTransportCreateError"
  readonly message = "Zellij is unavailable."

  constructor(
    readonly reservation: "discard" | "retain",
  ) {}
}

export class SessionTransportCloseError {
  readonly _tag = "SessionTransportCloseError"
  readonly message = "Zellij is unavailable."
}

export class SessionTransportInputError {
  readonly _tag = "SessionTransportInputError"
  readonly message = "The session program could not accept input."
}

export interface SessionProgramCloseRequest {
  /**
   * Stable archive operation identity. Implementations must make repeated
   * requests with this value idempotent: Tend can lose power after the program
   * accepts a close but before it durably records that checkpoint.
   */
  readonly archiveOperationId: string
  readonly retainHistory: true
  readonly sessionId: string
  readonly zellijSessionId: string
}

export class SessionProgramCloseError {
  readonly _tag = "SessionProgramCloseError"
  readonly message = "The session program could not close."
}

export interface SessionCleanupRequest {
  /**
   * Stable archive operation identity. Tend can repeat cleanup after the
   * handler succeeds when its durable checkpoint is uncertain, so handlers
   * must deduplicate repeated calls carrying the same value.
   */
  readonly archiveOperationId: string
  readonly sessionId: string
  readonly cleanupContextId: string
  readonly currentContextId: string
  readonly repositoryPath: string
}

export type SessionCleanupHandler = (
  request: SessionCleanupRequest,
) => Effect.Effect<void, unknown>

export interface SessionProgramAdapter {
  /**
   * Retain the program's history and close it. Calls sharing
   * `archiveOperationId` are retries of the same archive intent.
   */
  readonly close: (
    request: SessionProgramCloseRequest,
  ) => Effect.Effect<void, SessionProgramCloseError>
}

export interface SessionTransport {
  readonly close?: (
    zellijSessionId: string,
    execution?: SessionExecutionTarget,
  ) => Effect.Effect<void, SessionTransportCloseError>
  readonly create: (
    launch: SessionTransportLaunch,
  ) => Effect.Effect<void, SessionTransportCreateError>
  readonly list: Effect.Effect<ReadonlySet<string>, unknown>
  /**
   * Forgets a transport session that is no longer running, so its identity is
   * free for a fresh one.
   *
   * Optional, and every caller treats a failure as nothing happened: it exists
   * to clear the way for a revive, and a transport that cannot do it leaves the
   * revive to fail on its own terms rather than on this one's.
   */
  readonly remove?: (
    zellijSessionId: string,
    execution?: SessionExecutionTarget,
  ) => Effect.Effect<void, SessionTransportCloseError>
  readonly sendInput?: (
    zellijSessionId: string,
    input: string,
  ) => Effect.Effect<void, SessionTransportInputError>
}
