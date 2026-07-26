import { isAbsolute } from "node:path"
import { Effect, Schema } from "effect"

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

export interface SessionLaunchRequest {
  readonly sessionId: string
  readonly contextId: string
  readonly repositoryPath: string
  readonly requestedLaunch: SessionLaunch
}

export type SessionLaunchResolver = (
  request: SessionLaunchRequest,
) => Effect.Effect<SessionLaunch, unknown>

export const CreateSessionInputSchema = Schema.Struct({
  id: Schema.optional(SessionIdSchema),
  contextId: ContextIdSchema,
  launch: SessionLaunchSchema,
})

export type CreateSessionInput = typeof CreateSessionInputSchema.Type

export const TransferSessionInputSchema = Schema.Struct({
  sessionId: SessionIdSchema,
  toContextId: ContextIdSchema,
  /**
   * Intake answers riding a user-gesture move into the destination context's
   * arrival handler. Opaque at this layer on purpose: the payload is bounded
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

export const SessionDisplayNameSchema = trimmedNonEmptyString.pipe(
  Schema.filter(
    (value) =>
      value.length <= 80 &&
      !/[\u0000-\u001f\u007f\u0085\u2028\u2029]/.test(value),
    {
      message: () =>
        "must be bounded single-line text without control characters",
    },
  ),
)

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

const agentStatusEncoder = new TextEncoder()

export const SessionAgentStatusSchema = Schema.String.pipe(
  Schema.filter(
    (value) =>
      value.length > 0 &&
      value.length <= 160 &&
      value.trim() === value &&
      agentStatusEncoder.encode(value).byteLength <= 512 &&
      !/[\u0000-\u001f\u007f\u0085\u2028\u2029]/.test(value),
    { message: () => "must be bounded trimmed single-line text" },
  ),
)

export type SessionAgentStatus = typeof SessionAgentStatusSchema.Type

/**
 * What is wrong with a session, in one line on its card. A companion is
 * invisible while it works; the only time it takes room on the canvas is when
 * a consult it was asked for did not come back.
 */
export type SessionIssue =
  | {
      readonly code: "zellij-unavailable"
      readonly message: "Zellij state is unavailable."
    }
  | {
      readonly code: "companion-unavailable"
      readonly message: "A companion agent could not answer."
    }

export const SessionIssueSchema = Schema.Union(
  Schema.Struct({
    code: Schema.Literal("zellij-unavailable"),
    message: Schema.Literal("Zellij state is unavailable."),
  }),
  Schema.Struct({
    code: Schema.Literal("companion-unavailable"),
    message: Schema.Literal("A companion agent could not answer."),
  }),
)

export const companionUnavailableIssue: SessionIssue = Object.freeze({
  code: "companion-unavailable",
  message: "A companion agent could not answer.",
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
  "invalid-session-input",
  "identity-unavailable",
  "context-unavailable",
  "session-not-found",
  "session-preparation-failed",
  // The destination context's `onSessionArrive` failed, so nothing moved. A
  // context may refuse an arrival; the move fails visibly and the user's typed
  // answers survive on the retained retry.
  "session-arrival-refused",
  "program-input-failed",
  "program-close-failed",
  "session-cleanup-failed",
  "registry-unavailable",
  "zellij-unavailable",
  "daemon-unavailable",
  "protocol-unavailable",
)

export type SessionOperationErrorCode =
  typeof SessionOperationErrorCodeSchema.Type

export class SessionOperationError {
  readonly _tag = "SessionOperationError"

  constructor(
    readonly code: SessionOperationErrorCode,
    readonly message: string,
  ) {}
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

export interface TendToolkit {
  readonly sessions: SessionApi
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
  readonly sendInput?: (
    zellijSessionId: string,
    input: string,
  ) => Effect.Effect<void, SessionTransportInputError>
}
