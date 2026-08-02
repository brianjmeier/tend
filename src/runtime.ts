import {
  mkdir,
  mkdtemp,
  readdir,
  rm,
} from "node:fs/promises"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import {
  Cause,
  Duration,
  Effect,
  ExecutionStrategy,
  Exit,
  Queue,
  Schedule,
  Scope,
  Stream,
  SubscriptionRef,
} from "effect"
import {
  ArtifactError,
  boundedInteractionData,
  decodeArtifactDocument,
  freezeJson,
  makeJsonArtifactStore,
  startArtifactService,
  summarizeArtifact,
  type AgentArtifactCommand,
  type ArtifactDocument,
  type ArtifactInteraction,
  type ArtifactJsonValue,
  type ArtifactStore,
  type ArtifactView,
} from "./artifact"
import {
  compileBoardDocument,
  mergeCanvasMarks,
  type BoardInputComponent,
} from "./board"
import { buildContextViewModule } from "./context-view"
import { contextViewFilename } from "./context-view-surface"
import {
  buildContextModule,
  createContextSourceFingerprinter,
  loadContextModule,
  type ContextSourceFingerprinter,
} from "./context-module"
import {
  decodeContextPresentation,
  decodeContextDefinition,
  describeContextDefinitionFailure,
  contextRunLabelOffence,
  makeContextEnvironment,
  publishableJson,
  type ContextDefinition,
  type ContextRunOptions,
  type ContextDefinitionFactory,
  type ContextEnvironment,
  type ContextPresentation,
  type ContextPresentationAction,
  type ContextToolkit,
} from "./context"
import {
  CONTEXT_ISSUE_WIRE_MESSAGES,
  isContextIssueDetail,
  MAXIMUM_CONTEXT_ISSUE_DETAIL_LENGTH,
  MAXIMUM_INTAKE_COMPONENTS,
  MAXIMUM_INTAKE_DOCUMENT_BYTES,
  MAXIMUM_PRESENTATION_COMPONENTS,
  MAXIMUM_PRESENTATION_DOCUMENT_BYTES,
} from "./wire-vocabulary"
import {
  ContextCommandError,
  prepareContextCommands,
  type ContextCommandDescriptor,
  type PreparedContextCommands,
} from "./context-command"
import type { AgentCapabilityManager } from "./agent-bridge"
import {
  makeCompanionService,
  type CompanionProcessRunner,
  type CompanionService,
} from "./companion"
import {
  CONTEXT_BUILDER_SESSION_ID,
  CONTEXT_BUILDER_SESSION_NAME,
  createContextBuilderSessionLaunch,
  loadContextBuilderAdapter,
  profilesDirectoryFor,
  type ContextBuilderSessionView,
  type ProgramLaunchAdapter,
} from "./context-builder"
import {
  createTendModel,
  type CanvasContextBoard,
  type CanvasContextIntake,
  type CanvasIssue,
  type CanvasContextPresentation,
  type CanvasContextView,
  type CanvasSnapshot,
} from "./model"
import {
  makeMemorySessionRegistryStore,
  type SessionRegistryStore,
} from "./session-registry"
import { startSessionService } from "./session-service"
import {
  companionUnavailableIssue,
  SessionOperationError,
  SessionTransportCloseError,
  SessionTransportCreateError,
} from "./session"
import type {
  SessionApi,
  SessionAgentStatus,
  SessionIssue,
  SessionActivity,
  SessionInventory,
  SessionProgramAdapter,
  SessionLaunchResolver,
  SessionTransport,
  SessionView,
  ContextRuntimeToolkit,
  TransferSessionInput,
} from "./session"

const contextEntryFilename = "tend.context.ts"
const contextBuilderControlId = "__tend_context_builder__"

/**
 * A context's own React view, as the daemon holds it: the built module when it
 * built, the bundler's first line when it did not. Absent when the context ships
 * no `tend.view.tsx` at all.
 */
type LoadedContextView =
  | { readonly kind: "built"; readonly source: string }
  | { readonly kind: "failed"; readonly detail: string }

interface LoadedContext {
  readonly artifactDirectory: string
  readonly definition: ContextDefinition
  readonly entryPath: string
  readonly fingerprint: string
  readonly view?: LoadedContextView
}

interface DiscoveredContext extends LoadedContext {
  readonly loadFailed: boolean
  /**
   * Why it failed, in the words the failure itself produced. Carried on the
   * discovery result because the issue is assembled per context id further
   * down, and this is the only place that still knows the sentence.
   */
  readonly loadFailureDetail?: string
}

/** What a failed load leaves behind: which source, and what was wrong with it. */
interface ContextLoadFailure {
  readonly fingerprint: string
  readonly message: string
}

/**
 * What one dead `run` leaves behind for the next sweep to find. A struct
 * rather than a bare string because "the behavior failed and said nothing
 * sayable" and "no behavior has failed" are different answers, and the queue
 * has to be able to give the first one.
 */
interface RuntimeFailure {
  readonly detail?: string
}

interface ActiveContextVersion {
  readonly artifactDirectory: string
  readonly definition: ContextDefinition
  readonly entryPath: string
  readonly fingerprint: string
  readonly view?: LoadedContextView
  readonly commands: PreparedContextCommands
  readonly presentation: ContextPresentationState
  readonly board: ContextBoardState
  readonly intake: ContextIntakeState
  readonly runtimeFailures: Queue.Queue<RuntimeFailure>
  readonly scope: Scope.CloseableScope
}

interface ContextBoardState {
  readonly document: () => ArtifactDocument | undefined
  readonly summary: () => CanvasContextBoard | undefined
  readonly replace: (document: ArtifactDocument) => void
}

const createContextBoardState = (): ContextBoardState => {
  let document: ArtifactDocument | undefined
  let summary: CanvasContextBoard | undefined
  let revision = 0

  return {
    document: () => document,
    summary: () => summary,
    replace: (nextDocument) => {
      revision += 1
      document = nextDocument
      // Nothing in the vocabulary asks any more — `ask` retired with the rest
      // of the semantic components — so no board can raise the chip's call
      // state. The field stays on the wire for the renderer that reads it and
      // for the day something else earns the right to set it.
      summary = Object.freeze({ revision, attention: false })
    },
  }
}

interface ContextIntakeState {
  readonly snapshot: () => CanvasContextIntake | undefined
  readonly replace: (document: ArtifactDocument) => void
}

/**
 * The intake mirrors the board's state, minus the attention model: a question
 * at the door is answered in the same gesture that raised it, so it never calls
 * for attention the way a closed board does.
 *
 * Unlike the board it also **dedupes**: re-declaring the same question does not
 * bump the revision. The proposal's own recommended pattern is a watcher that
 * re-calls `setIntake` on a poll to keep a `select`'s options fresh, and the
 * open panel is invalidated by revision — so a bump per tick would close the
 * door on a user who is still answering, every few seconds, having changed
 * nothing. The compiler is deterministic, so the serialized document is a sound
 * identity for "the same question".
 */
const createContextIntakeState = (): ContextIntakeState => {
  let snapshot: CanvasContextIntake | undefined
  let serialized: string | undefined
  let revision = 0

  return {
    snapshot: () => snapshot,
    replace: (document) => {
      const next = JSON.stringify(document)
      if (next === serialized) return
      serialized = next
      revision += 1
      snapshot = Object.freeze({ revision, document })
    },
  }
}

interface ContextPresentationState {
  readonly action: (
    id: string,
  ) => ContextPresentationAction | undefined
  readonly replace: (
    presentation: ContextPresentation,
    document?: ArtifactDocument,
  ) => void
  readonly snapshot: () => CanvasContextPresentation | undefined
}

const createContextPresentationState = (): ContextPresentationState => {
  let actions = new Map<string, ContextPresentationAction>()
  let snapshot: CanvasContextPresentation | undefined
  let revision = 0

  return {
    action: (id) => actions.get(id),
    replace: (presentation, document) => {
      revision += 1
      actions = new Map(
        (presentation.actions ?? []).map((action) => [action.id, action]),
      )
      snapshot = Object.freeze({
        revision,
        ...(presentation.status === undefined
          ? {}
          : {
              status: Object.freeze({
                text: presentation.status.text,
                tone: presentation.status.tone,
              }),
            }),
        /* Normalized through JSON and frozen here, once. The author keeps
           whatever object they handed over and may go on mutating it; the
           snapshot holds a detached copy, which is also what lets the model
           compare presentations by identity rather than by walking a payload
           with no ceiling on it. */
        ...(presentation.data === undefined
          ? {}
          : { data: freezeJson(publishableJson(presentation.data)!) }),
        actions: Object.freeze(
          (presentation.actions ?? []).map((action) =>
            Object.freeze({
              id: action.id,
              ...(action.label === undefined ? {} : { label: action.label }),
            }),
          ),
        ),
        ...(document === undefined ? {} : { document }),
      })
    },
    snapshot: () => snapshot,
  }
}

const contextReloadFailedIssue = (detail?: string): CanvasIssue =>
  Object.freeze({
    code: "context-reload-failed" as const,
    message: CONTEXT_ISSUE_WIRE_MESSAGES["context-reload-failed"],
    // The sentence the failure itself produced — "commands[0].id is missing" —
    // carried only when it is short and single-line enough to render. The
    // coded message above is unaffected either way.
    ...(isContextIssueDetail(detail) ? { detail } : {}),
  })

const contextDiscoveryFailedIssue: CanvasIssue = Object.freeze({
  code: "context-discovery-failed",
  message: CONTEXT_ISSUE_WIRE_MESSAGES["context-discovery-failed"],
})

const contextRuntimeFailedIssue = (detail?: string): CanvasIssue =>
  Object.freeze({
    code: "context-runtime-failed" as const,
    message: CONTEXT_ISSUE_WIRE_MESSAGES["context-runtime-failed"],
    // What the behavior said on its way out — "poll pull requests: rate
    // limited" — carried on the same terms as a reload's detail. The coded
    // message above is unaffected either way.
    ...(isContextIssueDetail(detail) ? { detail } : {}),
  })

/**
 * Where the first line ends — the class `wire-vocabulary` refuses, written as
 * escapes for the same reason it gives: a raw control byte in a source file is
 * a byte nobody reviewing that file can see.
 */
const anyLineBreak = /[\u000a\u000d\u0085\u2028\u2029]/

/**
 * What a dead `run` gets to say for itself, in one line.
 *
 * The failure's own text is the interesting half, and it arrives in whatever
 * shape the author threw — an `Error`, a string, a schema report over six
 * lines. Only the first line is kept: the region gives an issue one line, and
 * a stack trace pushed through it would be a paragraph of machinery where a
 * sentence belongs. The label goes in front, because "the poll failed" is the
 * part a person can act on and "ECONNRESET" is the part they can look up.
 *
 * The result is the longest leading slice the wire will actually carry. A
 * detail that fails `isContextIssueDetail` renders as nothing at all, so
 * clamping is what stops a long line from costing the reader the short label
 * in front of it.
 */
const runtimeFailureLine = (
  cause: Cause.Cause<unknown>,
  label: string | undefined,
): string | undefined => {
  const squashed = Cause.squash(cause)
  const message =
    squashed instanceof Error
      ? squashed.message
      : typeof squashed === "string"
        ? squashed
        : String(squashed)
  const line = (message.split(anyLineBreak)[0] ?? "").trim()
  const composed =
    label === undefined ? line : line.length === 0 ? label : `${label}: ${line}`
  return clampedIssueDetail(composed)
}

/**
 * The longest leading slice of a sentence the issue wire will actually carry.
 * A detail that fails `isContextIssueDetail` renders as nothing at all, so
 * clamping is what stops a long line from costing the reader the short label in
 * front of it.
 */
const clampedIssueDetail = (sentence: string): string | undefined => {
  for (
    let end = Math.min(sentence.length, MAXIMUM_CONTEXT_ISSUE_DETAIL_LENGTH);
    end > 0;
    end--
  ) {
    const candidate = sentence.slice(0, end).trimEnd()
    if (isContextIssueDetail(candidate)) return candidate
  }
  return undefined
}

export interface StartTendRuntimeOptions {
  readonly artifacts?: {
    readonly store: ArtifactStore
  }
  readonly cleanupTimeout?: Duration.DurationInput
  readonly companions?: {
    readonly conversationRoot?: string
    readonly generateConversationId?: () => string
    readonly runner?: CompanionProcessRunner
    readonly timeout?: Duration.DurationInput
  }
  /**
   * A builder program supplied directly, instead of loaded from the profiles
   * directory beside `contextsDirectory`. **For tests**: most of what there is
   * to say about starting a builder session is about the session, and a test
   * that had to lay down a profile module on disk to say it would be testing
   * the loader again. A daemon passes nothing here — the shipped answer to
   * "which program" is user configuration or none.
   */
  readonly contextBuilderAdapter?: ProgramLaunchAdapter
  readonly contextsDirectory: string
  /**
   * Runs inside a sweep, after the contexts directory has been listed and
   * before its entries are walked.
   *
   * This exists for tests, and for one specific kind. The sweep's race is a
   * time-of-check one, and the window between those two syscalls is the only
   * place a test can stand in order to produce it. Injecting the *listing*
   * instead models something that cannot happen — a listing that was never
   * true — rather than the one that does, which is a listing that was true
   * when it was read and had stopped being true by the time it was walked.
   */
  readonly onContextsListed?: () => Promise<void>
  /**
   * How often the contexts directory is re-read for edits. It sits out here
   * rather than under `sessions` because it governs contexts, exactly as
   * `sessions.reconcileInterval` governs sessions — the pair of them are the
   * two cadences a runtime keeps.
   */
  readonly reloadInterval?: Duration.DurationInput
  readonly repositoryPath?: string
  readonly sessions?: {
    readonly activityLeaseDuration?: Duration.DurationInput
    readonly agentCapabilities?: AgentCapabilityManager
    readonly archiveTimeout?: Duration.DurationInput
    readonly defaultAdapterKey?: string
    readonly generateId?: () => string
    readonly programAdapter?: SessionProgramAdapter
    readonly programAdapters?: Readonly<Record<string, SessionProgramAdapter>>
    readonly reconcileInterval?: Duration.DurationInput
    readonly store: SessionRegistryStore
    readonly transport: SessionTransport
    readonly transportTimeout?: Duration.DurationInput
  }
  /**
   * The directory whose children `ContextEnvironment.stateDirectory` names —
   * required, with no default, because a `homedir()` fallback here would
   * rebuild inside the seam the very hardcode it exists to remove. The daemon
   * derives it from the registry path it is already told
   * (`join(dirname(registryPath), "state")`); tests pass a temp directory.
   */
  readonly stateRoot: string
}

export interface ArtifactCanvasMarksInput {
  readonly artifactId: string
  readonly artifactRevision: number
  readonly componentId: string
  readonly actionId: string
  // Element candidates stay `unknown` until the canvas grammar admits them —
  // the wire schema only bounded their count.
  readonly add: readonly unknown[]
  readonly removeIndexes: readonly number[]
}

export interface ArtifactCanvasMarksResult {
  readonly revision: number
  /**
   * Whether the hand-back notice reached the session's input. The marks are in
   * the document either way — a false here means the author will find them on
   * its next look rather than being woken for them.
   */
  readonly delivered: boolean
}

export interface TendRuntime {
  readonly dispatchArtifactInteraction: (
    sessionId: string,
    interaction: ArtifactInteraction,
  ) => Effect.Effect<void, ArtifactError | SessionOperationError>
  /**
   * The user drawing back on a `canvas` component: merges their marks into the
   * artifact document (stamped `author: "user"`, revision-gated), then fires
   * the canvas's declared action through the ordinary interaction rail with
   * only the counts as data — the marks themselves live in the document, which
   * is where the author reads them. Interactions stay bounded; documents stay
   * the one source of truth.
   */
  readonly applyArtifactCanvasMarks: (
    sessionId: string,
    input: ArtifactCanvasMarksInput,
  ) => Effect.Effect<
    ArtifactCanvasMarksResult,
    ArtifactError | SessionOperationError
  >
  readonly inspectArtifacts: (
    sessionId: string,
  ) => Effect.Effect<readonly ArtifactView[], ArtifactError>
  readonly inspectAgentArtifacts: (
    callerSessionId: string,
  ) => Effect.Effect<readonly ArtifactView[], AgentOrchestrationError | ArtifactError>
  /**
   * Invokes one action owned by the currently active trusted context. This
   * boundary resolves the handler in memory; callers never receive it. `data`
   * carries the dispatching surface's bound input values, already bounded by
   * the caller; handlers written without it are unaffected.
   */
  readonly invokePresentationAction: (
    contextId: string,
    actionId: string,
    data?: Readonly<Record<string, ArtifactJsonValue>>,
  ) => Effect.Effect<void, ContextPresentationActionError>
  /**
   * Serves the full document + revision of a context's board for the region
   * chip's surface. The board lives in memory beside the presentation; a
   * context with no board (or an unavailable one) fails with a
   * `ContextBoardError`.
   */
  /**
   * The built `tend.view.tsx` for one context, when it has one that built.
   * Served on demand rather than on the snapshot: it is generated JavaScript,
   * and the canvas republishes whenever any agent anywhere prints a line.
   */
  readonly inspectContextView: (
    contextId: string,
  ) => Effect.Effect<ContextViewModule, ContextViewError>
  readonly inspectContextBoard: (
    contextId: string,
  ) => Effect.Effect<ContextBoardView, ContextBoardError>
  readonly inspectAgentTeam: (
    callerSessionId: string,
    page?: AgentTeamPage,
  ) => Effect.Effect<AgentTeamSnapshot, AgentOrchestrationError>
  readonly invokeContextCommand: (
    request: AgentContextCommandRequest,
  ) => Effect.Effect<unknown, AgentOrchestrationError | ContextCommandError>
  /**
   * The commands an agent may call, so a harness can register them as tools at
   * session start. Scoped to the caller's own context: a session discovers what
   * its context offers it, never another context's surface.
   */
  readonly listContextCommands: (
    request: AgentContextCommandListRequest,
  ) => Effect.Effect<
    readonly ContextCommandDescriptor[],
    AgentOrchestrationError
  >
  readonly manageAgentSession: (
    request: AgentManageSessionRequest,
  ) => Effect.Effect<
    AgentTeamSession,
    AgentOrchestrationError | SessionOperationError
  >
  readonly manageAgentArtifact: (
    request: AgentArtifactRequest,
  ) => Effect.Effect<
    ArtifactView,
    AgentOrchestrationError | ArtifactError
  >
  readonly reportProgramActivity: (
    callerSessionId: string,
    activity: SessionActivity,
  ) => Effect.Effect<AgentTeamSession, AgentOrchestrationError>
  readonly snapshots: Stream.Stream<CanvasSnapshot>
  readonly startContextBuilder: () => Effect.Effect<
    ContextBuilderSessionView,
    SessionOperationError
  >
  readonly toolkit: ContextRuntimeToolkit
}

export interface AgentTeamContext {
  readonly id: string
  readonly title: string
  readonly commands: readonly ContextCommandDescriptor[]
}

export interface AgentTeamSession {
  readonly id: string
  readonly contextId: string
  readonly displayName?: string
  readonly agentStatus?: SessionAgentStatus
  readonly activity?: SessionActivity
  readonly lifecycle?: "starting" | "alive" | "missing"
}

export interface AgentTeamSnapshot {
  readonly self: {
    readonly sessionId: string
    readonly currentContextId: string
  }
  readonly currentContext?: AgentTeamContext
  readonly contexts: readonly AgentTeamContext[]
  readonly sessions: readonly AgentTeamSession[]
  readonly nextContextCursor?: string
  readonly nextCursor?: string
  readonly truncated: boolean
}

export interface AgentTeamPage {
  readonly contextCursor?: string
  readonly contextLimit?: number
  readonly cursor?: string
  readonly limit?: number
}

export interface AgentContextCommandRequest {
  readonly callerSessionId: string
  readonly contextId: string
  readonly commandId: string
  readonly input: unknown
  readonly invocationId: string
}

export interface AgentContextCommandListRequest {
  readonly callerSessionId: string
  readonly contextId: string
}

export type AgentArtifactRequest = {
  readonly callerSessionId: string
} & AgentArtifactCommand

interface AgentManageSessionTarget {
  readonly callerSessionId: string
  readonly targetSessionId: string
}

export type AgentManageSessionRequest =
  | (AgentManageSessionTarget & (
    | {
        readonly action: "send-input"
        readonly input: string
      }
    | {
        readonly action: "transfer"
        readonly toContextId: string
      }
    | {
        readonly action: "archive"
      }
    | {
        readonly action: "set-display-name"
        readonly displayName: string | null
      }
  ))
  | {
      readonly callerSessionId: string
      readonly action: "set-status"
      readonly status: SessionAgentStatus | null
    }

export type AgentOrchestrationErrorCode =
  | "agent-request-invalid"
  | "agent-session-unavailable"
  | "context-unavailable"
  | "session-unavailable"

const agentOrchestrationErrorMessage: Record<
  AgentOrchestrationErrorCode,
  string
> = {
  "agent-request-invalid": "The Tend agent request is invalid.",
  "agent-session-unavailable": "The Tend agent session is unavailable.",
  "context-unavailable": "The context is unavailable.",
  "session-unavailable": "The Tend session is unavailable.",
}

export class AgentOrchestrationError {
  readonly _tag = "AgentOrchestrationError"
  readonly message: string

  constructor(readonly code: AgentOrchestrationErrorCode) {
    this.message = agentOrchestrationErrorMessage[code]
  }
}

export type ContextPresentationActionErrorCode =
  | "context-unavailable"
  | "context-action-unavailable"
  | "context-action-failed"

const presentationActionErrorMessage: Record<
  ContextPresentationActionErrorCode,
  string
> = {
  "context-unavailable": "The context is unavailable.",
  "context-action-unavailable": "The requested context action is unavailable.",
  "context-action-failed": "The context action could not complete.",
}

export class ContextPresentationActionError {
  readonly _tag = "ContextPresentationActionError"
  readonly message: string

  constructor(readonly code: ContextPresentationActionErrorCode) {
    this.message = presentationActionErrorMessage[code]
  }
}

export type ContextBoardErrorCode =
  | "context-unavailable"
  | "context-board-not-found"

const contextBoardErrorMessage: Record<ContextBoardErrorCode, string> = {
  "context-unavailable": "The context is unavailable.",
  "context-board-not-found": "The context board is unavailable.",
}

export interface ContextBoardView {
  readonly revision: number
  readonly document: ArtifactDocument
}

export class ContextBoardError {
  readonly _tag = "ContextBoardError"
  readonly message: string

  constructor(readonly code: ContextBoardErrorCode) {
    this.message = contextBoardErrorMessage[code]
  }
}

export type ContextViewErrorCode =
  | "context-unavailable"
  | "context-view-not-found"

const contextViewErrorMessage: Record<ContextViewErrorCode, string> = {
  "context-unavailable": "The context is unavailable.",
  "context-view-not-found": "The context view is unavailable.",
}

/** The built module the renderer imports, and the build it belongs to. */
export interface ContextViewModule {
  readonly fingerprint: string
  readonly source: string
}

export class ContextViewError {
  readonly _tag = "ContextViewError"
  readonly message: string

  constructor(readonly code: ContextViewErrorCode) {
    this.message = contextViewErrorMessage[code]
  }
}

export class ContextDiscoveryError {
  readonly _tag = "ContextDiscoveryError"

  constructor(
    readonly message: string,
    readonly fingerprint?: string,
    readonly source: "context" | "contexts-directory" = "context",
  ) {}
}

const removeArtifactDirectory = (directory: string) =>
  Effect.promise(() =>
    rm(directory, { recursive: true, force: true }),
  ).pipe(Effect.catchAllCause(() => Effect.void))

const sweepBuildArtifacts = (
  buildDirectory: string,
  retainedDirectories: ReadonlySet<string>,
) =>
  Effect.promise(async () => {
    const entries = await readdir(buildDirectory, { withFileTypes: true })
    await Promise.all(
      entries
        .filter((entry) => entry.isDirectory())
        .map((entry) => join(buildDirectory, entry.name))
        .filter((directory) => !retainedDirectories.has(directory))
        .map((directory) =>
          rm(directory, { recursive: true, force: true }),
        ),
    )
  }).pipe(Effect.catchAllCause(() => Effect.void))

/**
 * One sentence out of whatever a context definition factory threw, in the
 * voice the module loader already uses for a throwing top level: the heading
 * says which step failed, the author's own message says why, and a factory
 * that throws something messageless leaves the heading standing alone.
 */
const describeFactoryThrow = (reason: unknown): string => {
  const message =
    reason instanceof Error
      ? reason.message.trim()
      : typeof reason === "string"
        ? reason.trim()
        : ""
  return message.length === 0
    ? "the context definition factory threw"
    : `the context definition factory threw: ${message}`
}

const loadContext = (
  entryPath: string,
  buildDirectory: string,
  previous: LoadedContext | undefined,
  failedFingerprint: string | undefined,
  fingerprintContextSources: ContextSourceFingerprinter,
  environment: ContextEnvironment,
) =>
  Effect.gen(function* () {
    const fingerprint = yield* Effect.tryPromise({
      try: () => fingerprintContextSources(dirname(entryPath)),
      catch: () => new ContextDiscoveryError("context entry could not be read"),
    })
    if (previous?.fingerprint === fingerprint) {
      return previous
    }
    if (failedFingerprint === fingerprint) {
      return yield* Effect.fail(
        new ContextDiscoveryError("context build failed", fingerprint),
      )
    }
    const artifactDirectory = join(
      buildDirectory,
      crypto.randomUUID(),
    )
    yield* Effect.tryPromise({
      try: () => mkdir(artifactDirectory),
      catch: () =>
        new ContextDiscoveryError(
          "context build could not start",
          fingerprint,
        ),
    })
    return yield* Effect.gen(function* () {
      const output = yield* Effect.tryPromise({
        try: () => buildContextModule(entryPath),
        // The bundler names the file, the line, and the symbol; a context
        // author reads that off the failed effect the same way the board
        // compiler already reports a bad component.
        catch: (error) =>
          new ContextDiscoveryError(
            error instanceof Error ? error.message : "context build failed",
            fingerprint,
          ),
      })
      const artifactPath = join(artifactDirectory, "context.mjs")
      yield* Effect.tryPromise({
        try: () => Bun.write(artifactPath, output),
        catch: () =>
          new ContextDiscoveryError(
            "context build could not be stored",
            fingerprint,
          ),
      })
      const module = yield* Effect.tryPromise({
        try: () => loadContextModule(artifactPath),
        // A context declares its commands while the module evaluates, so a
        // rejected command id arrives here and not at the bundler. The author
        // needs the id they got wrong, not the news that something failed.
        catch: (error) =>
          new ContextDiscoveryError(
            error instanceof Error
              ? error.message
              : "context entry could not be loaded",
            fingerprint,
          ),
      })

      // A function default export is the factory form: it is called once with
      // the environment, and its return value is decoded exactly as a static
      // object is. The call is guarded the way `callContextHook` guards every
      // other author entrypoint — a throwing factory is an author bug reported
      // as a discovery failure, never a daemon crash.
      const isFactory = typeof module.default === "function"
      const exported = isFactory
        ? yield* Effect.try({
            try: () =>
              (module.default as ContextDefinitionFactory)(environment),
            catch: (error) =>
              new ContextDiscoveryError(
                describeFactoryThrow(error),
                fingerprint,
              ),
          })
        : module.default

      const definition = yield* decodeContextDefinition(exported, {
        onExcessProperty: "error",
      }).pipe(
        // The schema knows which property and why; discarding that left an
        // author with one sentence that reads the same for a typo'd key, a
        // missing title and a handler that is not a function.
        Effect.mapError(
          (error) =>
            new ContextDiscoveryError(
              describeContextDefinitionFailure(
                error,
                isFactory
                  ? "the context definition factory's return value"
                  : undefined,
              ),
              fingerprint,
            ),
        ),
      )

      /* The view is built beside the context and never instead of it. A
         `tend.view.tsx` that will not compile is a broken *view*, not a broken
         context — its sessions, commands and watchers are untouched — so the
         region falls back to the default rendering with the bundler's own first
         line on it, which is the same shape a view that throws at render gets. */
      const view = yield* loadContextView(dirname(entryPath))

      return {
        artifactDirectory,
        definition,
        entryPath,
        fingerprint,
        ...(view === undefined ? {} : { view }),
      } satisfies LoadedContext
    }).pipe(
      Effect.onError(() => removeArtifactDirectory(artifactDirectory)),
    )
  })

/**
 * Builds a context's `tend.view.tsx`, when it has one. Never fails: a view is
 * either built, or its failure is carried as the sentence the region will show.
 */
const loadContextView = (
  contextDirectory: string,
): Effect.Effect<LoadedContextView | undefined> =>
  Effect.gen(function* () {
    const viewPath = join(contextDirectory, contextViewFilename)
    const present = yield* Effect.promise(() => Bun.file(viewPath).exists())
    if (!present) return undefined
    const built = yield* Effect.tryPromise({
      try: () => buildContextViewModule(viewPath),
      catch: (error) =>
        error instanceof Error ? error.message : "context view build failed",
    }).pipe(Effect.either)
    if (built._tag === "Right") {
      return { kind: "built", source: built.right } as const
    }
    const line = (built.left.split(anyLineBreak)[0] ?? "").trim()
    return {
      kind: "failed",
      detail: clampedIssueDetail(line) ?? "context view build failed",
    } as const
  })

const discoverContexts = (
  contextsDirectory: string,
  buildDirectory: string,
  loadedContexts: Map<string, LoadedContext>,
  loadFailures: Map<string, ContextLoadFailure>,
  activeEntryPaths: ReadonlySet<string>,
  fingerprintContextSources: ContextSourceFingerprinter,
  onContextsListed: (() => Promise<void>) | undefined,
  environment: ContextEnvironment,
) =>
  Effect.gen(function* () {
    // A backup taken *inside* the contexts directory is not one duplicate, it
    // is every id duplicated at once — which is exactly how an install once
    // lost all three of its contexts to `duplicate-context-id` (HANDOFF.md's
    // install notes; the live install has kept its backup as a *sibling* ever
    // since). Discovery is single-level, so a nested copy was never visible;
    // the first-level one is the whole hazard, and skipping the two names a
    // copy is ever given removes it where the names are read.
    const isBackupOrHidden = (directoryName: string) =>
      directoryName.startsWith(".") ||
      directoryName.toLowerCase().includes(".bak")

    const listDirectories = Effect.tryPromise({
      try: () =>
        readdir(contextsDirectory, { withFileTypes: true }).then((entries) =>
          entries
            .filter((entry) => entry.isDirectory())
            .map((entry) => entry.name)
            .filter((name) => !isBackupOrHidden(name))
            .sort((left, right) => left.localeCompare(right)),
        ),
      catch: () =>
        new ContextDiscoveryError(
          "contexts directory is unavailable",
          undefined,
          "contexts-directory",
        ),
    })

    const sweep = (contextDirectories: readonly string[]) =>
      Effect.gen(function* () {
      const contexts: DiscoveredContext[] = []
      const discoveredEntryPaths = new Set<string>()
      for (const directoryName of contextDirectories) {
        const entryPath = join(
          contextsDirectory,
          directoryName,
          contextEntryFilename,
        )
        const entryExists = yield* Effect.promise(() =>
          Bun.file(entryPath).exists(),
        )
        if (!entryExists) {
          continue
        }
        discoveredEntryPaths.add(entryPath)
        const previous = loadedContexts.get(entryPath)
        const result = yield* loadContext(
          entryPath,
          buildDirectory,
          previous,
          loadFailures.get(entryPath)?.fingerprint,
          fingerprintContextSources,
          environment,
        ).pipe(
          Effect.either,
        )
        if (result._tag === "Right") {
          loadFailures.delete(entryPath)
          loadedContexts.set(entryPath, result.right)
          contexts.push({ ...result.right, loadFailed: false })
        } else {
          if (result.left.fingerprint !== undefined) {
            // The message travelled this far and was dropped here, which is why
            // every improvement to it has so far been invisible.
            loadFailures.set(entryPath, {
              fingerprint: result.left.fingerprint,
              message: result.left.message,
            })
          }
          if (
            previous !== undefined &&
            activeEntryPaths.has(entryPath)
          ) {
            contexts.push({
              ...previous,
              loadFailed: true,
              loadFailureDetail: result.left.message,
            })
          } else if (previous !== undefined) {
            loadedContexts.delete(entryPath)
          }
        }
      }
      return { contexts, discoveredEntryPaths }
      })

    const listing = yield* listDirectories
    if (onContextsListed !== undefined) {
      yield* Effect.promise(() => onContextsListed())
    }
    const first = yield* sweep(listing)
    let swept = first

    // A context that was loaded and is now nowhere is usually gone. Sometimes
    // it only *moved*: `readdir` and the per-directory entry check are two
    // syscalls, and a rename between them leaves the listing naming a
    // directory that no longer exists while omitting the one that does. The
    // sweep then finds nothing, the context is retired, and the next sweep
    // sets it up again — running an author's cleanup and setup for a rename
    // that changed none of their code.
    //
    // So a loss is confirmed before it is acted on, and only by re-listing:
    // asking the same entry path again would answer "still gone" in both
    // cases. A listing that comes back the same means the loss is real; one
    // that comes back different means the first was stale, and the second
    // reading is the one to believe. Once, not until it settles — a directory
    // being renamed repeatedly is not a reason to sweep forever, and the next
    // tick is fifty milliseconds away.
    const lostSomething = Array.from(loadedContexts.keys()).some(
      (entryPath) => !first.discoveredEntryPaths.has(entryPath),
    )
    if (lostSomething) {
      // Sweeping a second time is cheap and it is idempotent, and neither is
      // obvious from here — both rest on `loadContext`, two screens up.
      // A context the first pass loaded is handed back on an unchanged
      // fingerprint without being rebuilt; one the first pass failed is failed
      // again from `loadFailures` without being built at all. The fingerprint
      // is recomputed either way, and that is only cheap because an unchanged
      // tree is answered from its stamps rather than read.
      //
      // Which is to say: if any of those three ever stops holding, this second
      // look stops being free — and the place it will be noticed is here,
      // rather than in whichever of them changed.
      //
      // The two readings are **merged, never swapped**. A rename makes the old
      // entry path vanish, so a good sweep of one still counts as a loss and
      // the confirming look runs often — and a version that replaced the first
      // reading could be raced itself and throw away a perfectly good sweep.
      // The union is monotone: the confirmation can rescue a context, and it
      // cannot retire one.
      const second = yield* sweep(yield* listDirectories)
      const merged = new Map(
        first.contexts.map((context) => [context.entryPath, context]),
      )
      for (const context of second.contexts) {
        merged.set(context.entryPath, context)
      }
      swept = {
        contexts: Array.from(merged.values()),
        discoveredEntryPaths: new Set([
          ...first.discoveredEntryPaths,
          ...second.discoveredEntryPaths,
        ]),
      }
    }

    // The sweep is the only thing that knows what is still on disk, so it is
    // the only thing that can tell the fingerprinter what to stop remembering.
    fingerprintContextSources.retain(
      new Set(Array.from(swept.discoveredEntryPaths, dirname)),
    )
    for (const entryPath of loadedContexts.keys()) {
      if (!swept.discoveredEntryPaths.has(entryPath)) {
        loadedContexts.delete(entryPath)
        loadFailures.delete(entryPath)
      }
    }

    return swept.contexts
  })

const closeContextScope = (
  scope: Scope.CloseableScope,
  exit: Exit.Exit<unknown, unknown>,
  timeout: Duration.DurationInput,
) =>
  Scope.close(scope, exit).pipe(
    Effect.disconnect,
    Effect.timeout(timeout),
    Effect.catchAllCause(() => Effect.void),
  )

const closeOwnedContextScope = (
  ownedScopes: Set<Scope.CloseableScope>,
  scope: Scope.CloseableScope,
  exit: Exit.Exit<unknown, unknown>,
  timeout: Duration.DurationInput,
) =>
  closeContextScope(scope, exit, timeout).pipe(
    Effect.ensuring(
      Effect.sync(() => {
        ownedScopes.delete(scope)
      }),
    ),
  )

const inlineDocumentBytes = (document: ArtifactDocument): number =>
  new TextEncoder().encode(JSON.stringify(document)).byteLength

/**
 * Compiles an authored component list through the board compiler — one
 * vocabulary, one compiler, one renderer, several mount points. The mount
 * points that ride the snapshot inline are capped far below a board: the canvas
 * is a promised calm glance, and a drop gesture has nowhere to hide a fetch. An
 * oversized or invalid list rejects the whole call, so nothing half-written
 * reaches the wire.
 */
const compileInlineSurface = (
  components: readonly unknown[],
  maximumComponents: number,
  maximumBytes: number,
  subject: string,
): Effect.Effect<ArtifactDocument, ContextDiscoveryError> =>
  Effect.try({
    try: () =>
      compileBoardDocument(
        components as readonly BoardInputComponent[],
        maximumComponents,
      ),
    // The compiler's message names the component, the problem, and the fix; a
    // context author reads it off the failed effect.
    catch: (error) =>
      new ContextDiscoveryError(
        `${subject} is invalid: ${
          error instanceof Error ? error.message : String(error)
        }`,
      ),
  }).pipe(
    Effect.flatMap((compiled) =>
      decodeArtifactDocument(compiled).pipe(
        Effect.mapError(
          () => new ContextDiscoveryError(`${subject} is invalid`),
        ),
      ),
    ),
    Effect.flatMap((document) => {
      const bytes = inlineDocumentBytes(document)
      // Name the cap and what was written against it: an author who trips the
      // byte budget with valid components cannot see the problem otherwise.
      return bytes > maximumBytes
        ? Effect.fail(
            new ContextDiscoveryError(
              `${subject} is invalid: compiled to ${bytes} bytes, and at most ${maximumBytes} ride the canvas snapshot. Shorten the text or drop a component.`,
            ),
          )
        : Effect.succeed(document)
    }),
  )

const compilePresentationSurface = (
  components: readonly unknown[] | undefined,
): Effect.Effect<ArtifactDocument | undefined, ContextDiscoveryError> =>
  components === undefined
    ? Effect.succeed(undefined)
    : compileInlineSurface(
        components,
        MAXIMUM_PRESENTATION_COMPONENTS,
        MAXIMUM_PRESENTATION_DOCUMENT_BYTES,
        "context presentation",
      )

/**
 * Calls a context author's hook and holds it to the one thing the runtime
 * needs back. Author code is ordinary JavaScript, so it may throw and it may
 * hand back something that is not an Effect at all — every hook site owes both
 * guards before running what it got, and none of them may skip one. Each site
 * keeps its own failure vocabulary: a discovery error here, a TypeError the
 * session service reports there, an action error on the presentation path.
 *
 * The cast is the price of the check. `Effect.isEffect` can only narrow to
 * `Effect<unknown, unknown, unknown>`, so the caller names the shape it asked
 * the author for — exactly the assumption each site made inline before.
 */
const callContextHook = <A, E, R = never>(
  call: () => unknown,
  onThrow: (error: unknown) => E,
  onNotEffect: () => E,
): Effect.Effect<A, E, R> =>
  Effect.try({ try: call, catch: onThrow }).pipe(
    Effect.flatMap((result) =>
      Effect.isEffect(result)
        ? (result as Effect.Effect<A, E, R>)
        : Effect.fail(onNotEffect()),
    ),
  )

const activateContext = (
  context: LoadedContext,
  ownedScopes: Set<Scope.CloseableScope>,
  sessions: SessionApi,
  companions: CompanionService,
  cleanupTimeout: Duration.DurationInput,
  publishPresentation: () => Effect.Effect<void>,
) =>
  Effect.gen(function* () {
    const scope = yield* Scope.make(ExecutionStrategy.sequential)
    ownedScopes.add(scope)
    const runtimeFailures = yield* Queue.unbounded<RuntimeFailure>()
    const presentation = createContextPresentationState()
    const board = createContextBoardState()
    const intake = createContextIntakeState()
    let presentationIsActive = false
    const contextToolkit: ContextToolkit = Object.freeze({
      sessions,
      companion: companions.companion,
      run: <A, E, R>(
        effect: Effect.Effect<A, E, R>,
        options?: ContextRunOptions,
      ) => {
        const label = options?.label
        // Thrown, not failed, and thrown here rather than when the work dies:
        // a label is a literal in the context file, so a bad one is wrong on
        // every run and never on any input. Reaching the author at activation
        // costs them a "context setup failed" region; reaching them through
        // the failure channel would mean a label that quietly renders as
        // nothing on the one line it exists for. Same trade as
        // `stateDirectory`, same shape of sentence.
        if (label !== undefined) {
          const offence = contextRunLabelOffence(label)
          if (offence !== undefined) {
            throw new Error(
              `run(…, { label: ${JSON.stringify(label)} }) needs a short single-line label: ${offence}.`,
            )
          }
        }
        return effect.pipe(
          Effect.onExit((exit) =>
            Exit.isFailure(exit) &&
            !Cause.isInterruptedOnly(exit.cause)
              ? Effect.sync(() => {
                  const detail = runtimeFailureLine(exit.cause, label)
                  runtimeFailures.unsafeOffer(
                    detail === undefined ? {} : { detail },
                  )
                })
              : Effect.void,
          ),
          Effect.forkScoped,
          Effect.asVoid,
        )
      },
      setPresentation: (nextPresentation: ContextPresentation) =>
        decodeContextPresentation(nextPresentation, {
          onExcessProperty: "error",
        }).pipe(
          Effect.mapError(
            () =>
              new ContextDiscoveryError(
                "context presentation is invalid",
              ),
          ),
          Effect.flatMap((decoded) =>
            compilePresentationSurface(decoded.components).pipe(
              Effect.map((document) => ({ decoded, document })),
            ),
          ),
          Effect.tap(({ decoded, document }) =>
            Effect.sync(() => {
              presentation.replace(decoded, document)
            }),
          ),
          Effect.zipRight(
            Effect.suspend(() =>
              presentationIsActive ? publishPresentation() : Effect.void,
            ),
          ),
        ),
      setBoard: (components: readonly BoardInputComponent[]) =>
        Effect.try({
          try: () => compileBoardDocument(components),
          // The compiler's message names the component, the problem, and the
          // fix; a context author reads it off the failed effect.
          catch: (error) =>
            new ContextDiscoveryError(
              `context board is invalid: ${
                error instanceof Error ? error.message : String(error)
              }`,
            ),
        }).pipe(
          Effect.flatMap((compiled) =>
            decodeArtifactDocument(compiled).pipe(
              Effect.mapError(
                () => new ContextDiscoveryError("context board is invalid"),
              ),
            ),
          ),
          Effect.tap((document) =>
            Effect.sync(() => {
              board.replace(document)
            }),
          ),
          Effect.zipRight(
            Effect.suspend(() =>
              presentationIsActive ? publishPresentation() : Effect.void,
            ),
          ),
          Effect.asVoid,
        ),
      setIntake: (components: readonly BoardInputComponent[]) =>
        compileInlineSurface(
          components,
          MAXIMUM_INTAKE_COMPONENTS,
          MAXIMUM_INTAKE_DOCUMENT_BYTES,
          "context intake",
        ).pipe(
          Effect.tap((document) =>
            Effect.sync(() => {
              intake.replace(document)
            }),
          ),
          Effect.zipRight(
            Effect.suspend(() =>
              presentationIsActive ? publishPresentation() : Effect.void,
            ),
          ),
          Effect.asVoid,
        ),
    })
    const prepare = Effect.gen(function* () {
      const commands = yield* prepareContextCommands(
        context.definition.commands ?? [],
      ).pipe(
        Effect.mapError(
          () => new ContextDiscoveryError("context commands are invalid"),
        ),
      )
      const setup = context.definition.setup
      if (setup !== undefined) {
        const setupEffect = yield* Effect.try({
          try: () => setup(contextToolkit),
          catch: () => new ContextDiscoveryError("context setup failed"),
        })
        if (!Effect.isEffect(setupEffect)) {
          return yield* Effect.fail(
            new ContextDiscoveryError("context setup is invalid"),
          )
        }
        const cleanup = yield* Scope.extend(setupEffect, scope)
        if (cleanup !== undefined) {
          if (typeof cleanup !== "function") {
            return yield* Effect.fail(
              new ContextDiscoveryError("context cleanup is invalid"),
            )
          }
          yield* Scope.addFinalizer(
            scope,
            callContextHook<unknown, ContextDiscoveryError>(
              cleanup as () => unknown,
              () => new ContextDiscoveryError("context cleanup failed"),
              () => new ContextDiscoveryError("context cleanup is invalid"),
            ).pipe(
              Effect.timeout(cleanupTimeout),
              Effect.catchAllCause(() => Effect.void),
            ),
          )
        }
      }

      return {
        activatePresentation: () => {
          presentationIsActive = true
        },
        commands,
        presentation,
        board,
        intake,
        runtimeFailures,
        scope,
      }
    })

    return yield* prepare.pipe(
      Effect.catchAllCause((cause) =>
        closeOwnedContextScope(
          ownedScopes,
          scope,
          Exit.failCause(cause),
          cleanupTimeout,
        ).pipe(
          Effect.zipRight(
            Cause.isInterruptedOnly(cause)
              ? Effect.failCause(cause)
              : Effect.fail(
                  new ContextDiscoveryError("context setup failed"),
                ),
          ),
        ),
      ),
    )
  })

export const startTendRuntime = ({
  artifacts: artifactOptions,
  cleanupTimeout = "5 seconds",
  companions: companionOptions,
  contextBuilderAdapter,
  contextsDirectory,
  onContextsListed,
  reloadInterval = "50 millis",
  repositoryPath = process.cwd(),
  sessions: sessionOptions,
  stateRoot,
}: StartTendRuntimeOptions): Effect.Effect<
  TendRuntime,
  ArtifactError | ContextDiscoveryError | SessionOperationError,
  Scope.Scope
> =>
  Effect.gen(function* () {
    const artifactService = yield* startArtifactService({
      store: artifactOptions?.store ?? makeJsonArtifactStore(),
    })
    const model = createTendModel()
    const snapshots = yield* SubscriptionRef.make(model.snapshot)
    const parentScope = yield* Effect.scope
    const activeVersions = new Map<string, ActiveContextVersion>()
    const activatingContexts = new Map<string, ContextDefinition>()
    const ownedScopes = new Set<Scope.CloseableScope>()
    const failedFingerprints = new Map<string, string>()
    const runtimeFailedIds = new Map<string, string | undefined>()
    const loadedContexts = new Map<string, LoadedContext>()
    const loadFailures = new Map<string, ContextLoadFailure>()
    const fingerprintContextSources = createContextSourceFingerprinter()
    const contextEnvironment = makeContextEnvironment(stateRoot)
    let currentDefinitions: ContextDefinition[] = []
    let currentIssues = new Map<string, CanvasIssue>()
    let currentUnavailableContextIds = new Set<string>()
    let startingContextBuilder = false
    /**
     * Reachable means both things: there is an active version *and* it has not
     * since failed at runtime. Two collections encode the one concept, so the
     * question is asked here rather than spelled out at each caller — a
     * `runtimeFailedIds` check forgotten in one place would quietly hand a
     * caller a context the canvas is already reporting as broken. What the
     * "no" is called stays the caller's business; every one of them names a
     * different error.
     *
     * A map rather than a set because the failure brought a sentence with it,
     * and the region is where that sentence is going. The key is still the
     * whole question every caller but one asks; the value is undefined when
     * the failure had nothing sayable to say.
     */
    const resolveActiveContext = (contextId: string) => {
      const active = activeVersions.get(contextId)
      return active === undefined || runtimeFailedIds.has(contextId)
        ? undefined
        : active
    }
    const sessionTransport: SessionTransport =
      sessionOptions?.transport ?? {
        close: () => Effect.fail(new SessionTransportCloseError()),
        create: () =>
          Effect.fail(new SessionTransportCreateError("discard")),
        list: Effect.succeed(new Set()),
      }
    const sessionService = yield* startSessionService({
      ...(sessionOptions?.agentCapabilities === undefined
        ? {}
        : { agentCapabilities: sessionOptions.agentCapabilities }),
      archiveTimeout: sessionOptions?.archiveTimeout ?? "5 seconds",
      generateId: sessionOptions?.generateId ?? (() => crypto.randomUUID()),
      isContextActive: (contextId) =>
        (contextId === contextBuilderControlId &&
          startingContextBuilder) ||
        activatingContexts.has(contextId) ||
        resolveActiveContext(contextId) !== undefined,
      isCleanupRequired: (contextId) => {
        const definition =
          activatingContexts.get(contextId) ??
          activeVersions.get(contextId)?.definition
        return definition?.onSessionCleanup !== undefined
      },
      cleanupSession: (request) =>
        Effect.suspend(() => {
          const activatingDefinition = activatingContexts.get(
            request.cleanupContextId,
          )
          if (
            activatingDefinition === undefined &&
            runtimeFailedIds.has(request.cleanupContextId)
          ) {
            return Effect.fail(
              new Error("Context session cleanup is unavailable."),
            )
          }
          const definition =
            activatingDefinition ??
            activeVersions.get(request.cleanupContextId)?.definition
          const onSessionCleanup = definition?.onSessionCleanup
          if (onSessionCleanup === undefined) {
            return Effect.fail(
              new Error("Context session cleanup is unavailable."),
            )
          }
          return callContextHook<void, unknown>(
            () => onSessionCleanup(request),
            (error) => error,
            () =>
              new TypeError("Context session cleanup must return an Effect."),
          )
        }),
      ...(sessionOptions?.defaultAdapterKey === undefined
        ? {}
        : { defaultAdapterKey: sessionOptions.defaultAdapterKey }),
      repositoryPath,
      resolveLaunch: ((request) =>
        Effect.suspend(() => {
          if (request.contextId === contextBuilderControlId) {
            return Effect.succeed(request.requestedLaunch)
          }
          const definition =
            activatingContexts.get(request.contextId) ??
            activeVersions.get(request.contextId)?.definition
          const applyDefaultExecution = (
            launch: typeof request.requestedLaunch,
          ) =>
            launch.execution !== undefined ||
            definition?.sessionExecution === undefined
              ? launch
              : {
                  ...launch,
                  execution: definition.sessionExecution,
                }
          const onSessionCreate = definition?.onSessionCreate
          if (onSessionCreate === undefined) {
            return Effect.succeed(
              applyDefaultExecution(request.requestedLaunch),
            )
          }
          return callContextHook<typeof request.requestedLaunch, unknown>(
            () => onSessionCreate(request),
            (error) => error,
            () =>
              new TypeError("Context session creation must return an Effect."),
          ).pipe(Effect.map(applyDefaultExecution))
        })) satisfies SessionLaunchResolver,
      ...(sessionOptions?.programAdapter === undefined
        ? {}
        : { programAdapter: sessionOptions.programAdapter }),
      ...(sessionOptions?.programAdapters === undefined
        ? {}
        : { programAdapters: sessionOptions.programAdapters }),
      store: sessionOptions?.store ?? makeMemorySessionRegistryStore(),
      transport: sessionTransport,
      transportTimeout: sessionOptions?.transportTimeout ?? "5 seconds",
    })
    const publicationSemaphore = yield* Effect.makeSemaphore(1)
    const contextBuilderSemaphore = yield* Effect.makeSemaphore(1)
    const activityLeaseDurationMillis = Duration.toMillis(
      Duration.decode(
        sessionOptions?.activityLeaseDuration ?? "15 seconds",
      ),
    )
    const programActivities = new Map<
      string,
      { readonly activity: SessionActivity; readonly expiresAt: number }
    >()
    const agentStatuses = new Map<string, SessionAgentStatus>()
    /* A companion is invisible while it works. The only trace it leaves on the
       canvas is the session it accompanies wearing an issue line, and only for
       as long as one of its companions is failing. */
    const failingCompanions = new Map<string, Set<string>>()
    const companions = yield* makeCompanionService({
      ...(sessionOptions?.agentCapabilities === undefined
        ? {}
        : { capabilities: sessionOptions.agentCapabilities }),
      ...(companionOptions?.conversationRoot === undefined
        ? {}
        : { conversationRoot: companionOptions.conversationRoot }),
      ...(companionOptions?.generateConversationId === undefined
        ? {}
        : {
            generateConversationId: companionOptions.generateConversationId,
          }),
      ...(companionOptions?.runner === undefined
        ? {}
        : { runner: companionOptions.runner }),
      ...(companionOptions?.timeout === undefined
        ? {}
        : { timeout: companionOptions.timeout }),
      locate: (sessionId) =>
        sessionService.locate(sessionId).pipe(
          Effect.map((location) =>
            location === undefined
              ? undefined
              : Object.freeze({
                  workingDirectory: location.workingDirectory,
                  ...(location.execution === undefined
                    ? {}
                    : { execution: location.execution }),
                }),
          ),
        ),
      onOutcome: ({ sessionId, companionId, failure }) =>
        Effect.suspend(() => {
          const failing = failingCompanions.get(sessionId) ?? new Set<string>()
          const wasFailing = failing.size > 0
          if (failure === undefined) failing.delete(companionId)
          else failing.add(companionId)
          if (failing.size === 0) failingCompanions.delete(sessionId)
          else failingCompanions.set(sessionId, failing)
          return wasFailing === (failing.size > 0)
            ? Effect.void
            : publishModel
        }),
    })
    const activityFor = (
      session: SessionView,
    ): SessionActivity | undefined => {
      const reported = programActivities.get(session.id)
      if (reported === undefined) return undefined
      if (
        session.archived ||
        session.lifecycle === "missing" ||
        reported.expiresAt <= Date.now()
      ) {
        programActivities.delete(session.id)
        return undefined
      }
      return reported.activity
    }
    const agentStatusFor = (
      session: SessionView,
    ): SessionAgentStatus | undefined => {
      if (session.archived || session.lifecycle === "missing") {
        agentStatuses.delete(session.id)
        return undefined
      }
      return agentStatuses.get(session.id)
    }
    const companionIssueFor = (
      session: SessionView,
    ): SessionIssue | undefined => {
      if (session.archived) {
        failingCompanions.delete(session.id)
        return undefined
      }
      // A transport that is gone is the bigger news; it keeps the line.
      return session.issue !== undefined ||
        (failingCompanions.get(session.id)?.size ?? 0) === 0
        ? undefined
        : companionUnavailableIssue
    }
    const withRuntimeState = (
      session: SessionView,
    ): SessionView => {
      const activity = activityFor(session)
      const agentStatus = agentStatusFor(session)
      const issue = companionIssueFor(session)
      return activity === undefined &&
        agentStatus === undefined &&
        issue === undefined
        ? session
        : Object.freeze({
            ...session,
            ...(activity === undefined ? {} : { activity }),
            ...(agentStatus === undefined ? {} : { agentStatus }),
            ...(issue === undefined ? {} : { issue }),
          })
    }
    const projectAgentSession = (
      session: SessionView,
    ): AgentTeamSession => {
      const activity = activityFor(session)
      const agentStatus = agentStatusFor(session)
      return Object.freeze({
        id: session.id,
        contextId: session.contextId,
        ...(session.displayName === undefined
          ? {}
          : { displayName: session.displayName }),
        ...(session.lifecycle === undefined
          ? {}
          : { lifecycle: session.lifecycle }),
        ...(activity === undefined ? {} : { activity }),
        ...(agentStatus === undefined ? {} : { agentStatus }),
      })
    }

    const inspectVisibleSessions = () =>
      sessionService.inspect().pipe(
        Effect.map(
          (inventory): SessionInventory =>
            Object.freeze({
              revision: inventory.revision,
              sessions: Object.freeze(
                inventory.sessions
                  .map(withRuntimeState)
                  .filter(
                    ({ contextId }) =>
                      contextId !== contextBuilderControlId,
                  ),
              ),
            }),
        ),
      )

    const publishModel = publicationSemaphore.withPermits(1)(
      Effect.gen(function* () {
        const inventory = yield* inspectVisibleSessions()
        const artifactSummaries = new Map(
          yield* Effect.forEach(inventory.sessions, (session) =>
            artifactService.inspectSession(session.id).pipe(
              Effect.orDie,
              Effect.map((artifacts) => [
                session.id,
                Object.freeze(artifacts.map(summarizeArtifact)),
              ] as const),
            ),
          ),
        )
        const previousRevision = model.snapshot.revision
        // One walk of the active contexts, not three. This runs on every
        // mutation plus the reload poll and the reconcile tick, so the map is
        // the hottest thing the daemon reads.
        const presentations = new Map<string, CanvasContextPresentation>()
        const boards = new Map<string, CanvasContextBoard>()
        const intakes = new Map<string, CanvasContextIntake>()
        const views = new Map<string, CanvasContextView>()
        for (const [id, active] of activeVersions) {
          const presentation = active.presentation.snapshot()
          if (presentation !== undefined) presentations.set(id, presentation)
          const board = active.board.summary()
          if (board !== undefined) boards.set(id, board)
          const intake = active.intake.snapshot()
          if (intake !== undefined) intakes.set(id, intake)
          // The source fingerprint is the view fingerprint: a context reloads
          // when any file under its directory changes, and `tend.view.tsx` is
          // one of those files. So the renderer re-imports on exactly the edits
          // that rebuilt it, and on no others.
          if (active.view !== undefined) {
            views.set(
              id,
              active.view.kind === "built"
                ? { fingerprint: active.fingerprint }
                : {
                    fingerprint: active.fingerprint,
                    issue: active.view.detail,
                  },
            )
          }
        }
        const snapshot = model.replaceContexts(
          currentDefinitions,
          currentIssues,
          currentUnavailableContextIds,
          inventory.sessions,
          presentations,
          artifactSummaries,
          boards,
          intakes,
          views,
        )
        if (snapshot.revision !== previousRevision) {
          yield* SubscriptionRef.set(snapshots, snapshot)
        }
      }),
    )
    const publishContextDiscoveryFailure = Effect.sync(() => {
      const contextIds = model.snapshot.contexts.map(({ id }) => id)
      currentIssues = new Map(
        contextIds.map((id) => [id, contextDiscoveryFailedIssue]),
      )
      currentUnavailableContextIds = new Set(contextIds)
    }).pipe(Effect.zipRight(publishModel))
    /**
     * Tells the receiving context a session is arriving — every transfer in,
     * whether a user dragged the card or another context called
     * `toolkit.sessions.transfer`. It runs *before* the registry commits, so a
     * context may refuse an arrival: the handler's failure fails the move,
     * nothing changes anywhere, and the UI's retained retry keeps the answers
     * the user typed. Handlers own their idempotence across retries, the same
     * discipline `onSessionCreate`/`onSessionCleanup` document.
     *
     * `data` is what the transfer carried: the answers typed at the door on the
     * user path, and whatever a context chose to hand over on the programmatic
     * one — `toolkit.sessions.transfer` takes the same optional field, bounded
     * the same way. Nothing supplies it by default, so every handler reads it as
     * optional whichever rail the arrival came in on.
     */
    const announceArrival = (
      input: TransferSessionInput,
    ): Effect.Effect<void, SessionOperationError> =>
      Effect.suspend(() => {
        const active = activeVersions.get(input.toContextId)
        const handle = active?.definition.onSessionArrive
        if (handle === undefined) return Effect.void
        const data =
          input.data === undefined
            ? undefined
            : boundedInteractionData(input.data)
        if (input.data !== undefined && data === undefined) {
          return Effect.fail(
            new SessionOperationError("invalid-session-input"),
          )
        }
        return sessionService.inspect().pipe(
          Effect.flatMap((inventory) => {
            const session = inventory.sessions.find(
              ({ id }) => id === input.sessionId,
            )
            // A session that does not exist, or is already home, is not an
            // arrival: the transfer below answers for both, unchanged.
            if (
              session === undefined ||
              session.contextId === input.toContextId
            ) {
              return Effect.void
            }
            return Effect.suspend(() =>
              handle({
                sessionId: input.sessionId,
                fromContextId: session.contextId,
                ...(data === undefined ? {} : { data }),
                toolkit: { sessions: sessionApi, companion: companions.companion },
              }),
            ).pipe(
              Effect.catchAllCause((cause) =>
                Cause.isInterruptedOnly(cause)
                  ? Effect.interrupt
                  : Effect.fail(
                      new SessionOperationError("session-arrival-refused"),
                    ),
              ),
              Effect.asVoid,
            )
          }),
        )
      })

    const sessionApi: SessionApi = {
      archive: (input) =>
        sessionService.archive(input).pipe(
          Effect.tap((session) =>
            Effect.sync(() => {
              programActivities.delete(session.id)
              agentStatuses.delete(session.id)
              failingCompanions.delete(session.id)
            }).pipe(
              // Cleanup rides archive: the queues stop, the conversations are
              // forgotten, and the capability files went with the session's own.
              Effect.zipRight(companions.release(session.id)),
            ),
          ),
          Effect.ensuring(publishModel),
        ),
      create: (input) =>
        sessionService.create(input).pipe(
          Effect.ensuring(publishModel),
        ),
      inspect: inspectVisibleSessions,
      restore: (input) =>
        sessionService.restore(input).pipe(
          Effect.ensuring(publishModel),
        ),
      revive: (input) =>
        sessionService.revive(input).pipe(
          Effect.ensuring(publishModel),
        ),
      sendInput: (input) => sessionService.sendInput(input),
      setDisplayName: (input) =>
        sessionService.setDisplayName(input).pipe(
          Effect.ensuring(publishModel),
        ),
      transfer: (input) =>
        announceArrival(input).pipe(
          Effect.zipRight(
            sessionService.transfer({
              sessionId: input.sessionId,
              toContextId: input.toContextId,
            }),
          ),
          Effect.ensuring(publishModel),
        ),
    }
    const buildDirectory = yield* Effect.acquireRelease(
      Effect.tryPromise({
        try: () => mkdtemp(join(tmpdir(), "tend-context-builds-")),
        catch: () =>
          new ContextDiscoveryError("context build directory is unavailable"),
      }),
      (directory) =>
        Effect.promise(() =>
          rm(directory, { recursive: true, force: true }),
        ).pipe(Effect.catchAllCause(() => Effect.void)),
    )

    yield* Scope.addFinalizer(
      parentScope,
      Effect.suspend(() =>
        Effect.forEach(
          Array.from(ownedScopes),
          (scope) =>
            closeOwnedContextScope(
              ownedScopes,
              scope,
              Exit.succeed(undefined),
              cleanupTimeout,
            ),
          { concurrency: "unbounded", discard: true },
        ),
      ),
    )

    const reload = Effect.suspend(() =>
      discoverContexts(
        contextsDirectory,
        buildDirectory,
        loadedContexts,
        loadFailures,
        new Set(
          Array.from(activeVersions.values(), ({ entryPath }) => entryPath),
        ),
        fingerprintContextSources,
        onContextsListed,
        contextEnvironment,
      ),
    ).pipe(
      Effect.flatMap((contexts) =>
        Effect.gen(function* () {
          for (const [id, active] of activeVersions) {
            if (runtimeFailedIds.has(id)) {
              continue
            }
            // The first offer wins, and the queue is FIFO, so this is it.
            // Anything offered behind it raced the teardown below: the same
            // scope closing is what killed those fibers, and their causes
            // describe the shutdown rather than what started it.
            const failure = yield* Queue.poll(active.runtimeFailures)
            if (failure._tag === "Some") {
              runtimeFailedIds.set(id, failure.value.detail)
              yield* closeOwnedContextScope(
                ownedScopes,
                active.scope,
                Exit.fail(new ContextDiscoveryError("context runtime failed")),
                cleanupTimeout,
              )
              yield* removeArtifactDirectory(active.artifactDirectory)
            }
          }

          const contextsById = new Map<string, DiscoveredContext[]>()
          for (const context of contexts) {
            const candidates =
              contextsById.get(context.definition.id) ?? []
            candidates.push(context)
            contextsById.set(context.definition.id, candidates)
          }

          for (const [id, candidates] of contextsById) {
            if (candidates.length !== 1) {
              continue
            }
            const candidate = candidates[0]!
            if (candidate.loadFailed) {
              continue
            }
            const current = activeVersions.get(id)
            if (current?.fingerprint === candidate.fingerprint) {
              if (current.entryPath !== candidate.entryPath) {
                activeVersions.set(id, {
                  ...current,
                  entryPath: candidate.entryPath,
                })
                loadedContexts.set(candidate.entryPath, {
                  artifactDirectory: current.artifactDirectory,
                  definition: current.definition,
                  entryPath: candidate.entryPath,
                  fingerprint: current.fingerprint,
                })
              }
              failedFingerprints.delete(id)
              continue
            }
            if (failedFingerprints.get(id) === candidate.fingerprint) {
              continue
            }
            const previous = activeVersions.get(id)
            const previousRuntimeFailed = runtimeFailedIds.has(id)
            const activation = yield* Effect.sync(() => {
              activatingContexts.set(id, candidate.definition)
            }).pipe(
              Effect.zipRight(
                activateContext(
                  candidate,
                  ownedScopes,
                  sessionApi,
                  companions,
                  cleanupTimeout,
                  () => publishModel,
                ),
              ),
              Effect.ensuring(
                Effect.sync(() => {
                  activatingContexts.delete(id)
                }),
              ),
              Effect.either,
            )
            if (activation._tag === "Left") {
              failedFingerprints.set(id, candidate.fingerprint)
              yield* removeArtifactDirectory(candidate.artifactDirectory)
              continue
            }
            failedFingerprints.delete(id)
            runtimeFailedIds.delete(id)
            activeVersions.set(id, {
              artifactDirectory: candidate.artifactDirectory,
              commands: activation.right.commands,
              definition: candidate.definition,
              entryPath: candidate.entryPath,
              fingerprint: candidate.fingerprint,
              ...(candidate.view === undefined ? {} : { view: candidate.view }),
              presentation: activation.right.presentation,
              board: activation.right.board,
              intake: activation.right.intake,
              runtimeFailures: activation.right.runtimeFailures,
              scope: activation.right.scope,
            })
            activation.right.activatePresentation()
            if (previous !== undefined && !previousRuntimeFailed) {
              yield* closeOwnedContextScope(
                ownedScopes,
                previous.scope,
                Exit.succeed(undefined),
                cleanupTimeout,
              )
            }
          }

          for (const [id, active] of activeVersions) {
            if (contextsById.has(id)) {
              continue
            }
            activeVersions.delete(id)
            failedFingerprints.delete(id)
            const runtimeFailed = runtimeFailedIds.delete(id)
            if (!runtimeFailed) {
              yield* closeOwnedContextScope(
                ownedScopes,
                active.scope,
                Exit.succeed(undefined),
                cleanupTimeout,
              )
            }
          }

          yield* sweepBuildArtifacts(
            buildDirectory,
            new Set([
              ...Array.from(
                loadedContexts.values(),
                ({ artifactDirectory }) => artifactDirectory,
              ),
              ...Array.from(
                activeVersions.values(),
                ({ artifactDirectory }) => artifactDirectory,
              ),
            ]),
          )

          const definitions: ContextDefinition[] = []
          const issues = new Map<string, CanvasIssue>()
          const unavailableContextIds = new Set<string>()
          for (const [id, candidates] of contextsById) {
            if (candidates.length !== 1) {
              definitions.push(
                ...candidates.map(({ definition }) => definition),
              )
              if (runtimeFailedIds.has(id)) {
                unavailableContextIds.add(id)
              }
              continue
            }
            const candidate = candidates[0]!
            definitions.push(
              activeVersions.get(id)?.definition ?? candidate.definition,
            )
            if (runtimeFailedIds.has(id)) {
              issues.set(
                id,
                contextRuntimeFailedIssue(runtimeFailedIds.get(id)),
              )
              unavailableContextIds.add(id)
            } else if (
              candidate.loadFailed ||
              failedFingerprints.get(id) === candidate.fingerprint
            ) {
              issues.set(
                id,
                contextReloadFailedIssue(
                  candidate.loadFailureDetail ??
                    loadFailures.get(candidate.entryPath)?.message,
                ),
              )
              if (!activeVersions.has(id)) {
                unavailableContextIds.add(id)
              }
            }
          }

          currentDefinitions = definitions
          currentIssues = issues
          currentUnavailableContextIds = unavailableContextIds
        }),
      ),
      Effect.zipRight(publishModel),
    )

    yield* reload
    yield* reload.pipe(
      Effect.catchAll(() => publishContextDiscoveryFailure),
      Effect.repeat(Schedule.spaced(reloadInterval)),
      Effect.forkScoped,
    )
    yield* sessionService.reconcile.pipe(
      Effect.tap(() => publishModel),
      Effect.repeat(
        Schedule.spaced(
          sessionOptions?.reconcileInterval ?? "1 second",
        ),
      ),
      Effect.forkScoped,
    )

    const startContextBuilder = () =>
      contextBuilderSemaphore.withPermits(1)(
        Effect.gen(function* () {
          yield* sessionService.reconcile
          const inventory = yield* sessionService.inspect()
          const active = inventory.sessions.find(
            ({ archived, contextId, lifecycle }) =>
              !archived &&
              contextId === contextBuilderControlId &&
              lifecycle !== "missing",
          )
          if (active !== undefined) {
            return Object.freeze({
              id: active.id,
              name: CONTEXT_BUILDER_SESSION_NAME,
              attachmentId: active.attachmentId,
            }) satisfies ContextBuilderSessionView
          }

          /* Resolved per start, not once at boot: an installation that had no
             builder profile when the daemon came up grows one the moment the
             directory is filled, and a profile edited mid-session is read as
             edited. The reuse path above returns before this, so an existing
             builder session costs no load at all. */
          const adapter =
            contextBuilderAdapter ??
            (yield* loadContextBuilderAdapter({
              environment: contextEnvironment,
              profilesDirectory: profilesDirectoryFor(contextsDirectory),
            }).pipe(
              Effect.tapError((error) =>
                Effect.sync(() => {
                  console.error(`[tend] ${error.detail}`)
                }),
              ),
              Effect.mapError(
                (error) => new SessionOperationError(error.code),
              ),
            ))
          /* The launch itself is user code running now: a builder module whose
             `launch` throws has failed at the same job as one that would not
             load, and points at the same directory to fix. */
          const builder = yield* Effect.try({
            try: () =>
              createContextBuilderSessionLaunch({
                adapter,
                contextsDirectory,
                repositoryPath,
              }),
            catch: () =>
              new SessionOperationError("context-builder-load-failed"),
          })
          const usedIds = new Set(
            inventory.sessions.map(({ id }) => id),
          )
          let id = builder.id as string
          for (let sequence = 2; usedIds.has(id); sequence += 1) {
            id = `${CONTEXT_BUILDER_SESSION_ID}-${sequence}`
          }

          const created = yield* Effect.sync(() => {
            startingContextBuilder = true
          }).pipe(
            Effect.zipRight(
              sessionApi.create({
                id,
                contextId: contextBuilderControlId,
                launch: builder.launch,
              }),
            ),
            Effect.ensuring(
              Effect.sync(() => {
                startingContextBuilder = false
              }),
            ),
          )
          return Object.freeze({
            id: created.id,
            name: builder.name,
            attachmentId: created.attachmentId,
          }) satisfies ContextBuilderSessionView
        }),
      )

    const invokePresentationAction = (
      contextId: string,
      actionId: string,
      data?: Readonly<Record<string, ArtifactJsonValue>>,
    ): Effect.Effect<void, ContextPresentationActionError> =>
      Effect.suspend(() => {
        const active = resolveActiveContext(contextId)
        if (active === undefined) {
          return Effect.fail(
            new ContextPresentationActionError("context-unavailable"),
          )
        }
        const action = active.presentation.action(actionId)
        if (action === undefined) {
          return Effect.fail(
            new ContextPresentationActionError(
              "context-action-unavailable",
            ),
          )
        }
        return callContextHook<unknown, ContextPresentationActionError>(
          () => action.run(data),
          () => new ContextPresentationActionError("context-action-failed"),
          () => new ContextPresentationActionError("context-action-failed"),
        ).pipe(
          Effect.asVoid,
          Effect.catchAllCause(() =>
            Effect.fail(
              new ContextPresentationActionError("context-action-failed"),
            ),
          ),
        )
      })

    const inspectContextView = (
      contextId: string,
    ): Effect.Effect<ContextViewModule, ContextViewError> =>
      Effect.suspend(() => {
        const active = resolveActiveContext(contextId)
        if (active === undefined) {
          return Effect.fail(new ContextViewError("context-unavailable"))
        }
        // A view that failed to build is not a view to serve: the region was
        // already told so on the snapshot and is rendering the default.
        if (active.view?.kind !== "built") {
          return Effect.fail(new ContextViewError("context-view-not-found"))
        }
        return Effect.succeed(
          Object.freeze({
            fingerprint: active.fingerprint,
            source: active.view.source,
          }),
        )
      })

    const inspectContextBoard = (
      contextId: string,
    ): Effect.Effect<ContextBoardView, ContextBoardError> =>
      Effect.suspend(() => {
        const active = resolveActiveContext(contextId)
        if (active === undefined) {
          return Effect.fail(new ContextBoardError("context-unavailable"))
        }
        const document = active.board.document()
        const summary = active.board.summary()
        if (document === undefined || summary === undefined) {
          return Effect.fail(
            new ContextBoardError("context-board-not-found"),
          )
        }
        return Effect.succeed(
          Object.freeze({ revision: summary.revision, document }),
        )
      })

    const resolveActiveAgentSession = (callerSessionId: string) =>
      sessionService.inspect().pipe(
        Effect.mapError(
          () =>
            new AgentOrchestrationError("agent-session-unavailable"),
        ),
        Effect.flatMap((inventory) => {
          const caller = inventory.sessions.find(
            ({ id, archived }) => id === callerSessionId && !archived,
          )
          return caller === undefined
            ? Effect.fail(
                new AgentOrchestrationError(
                  "agent-session-unavailable",
                ),
              )
            : Effect.succeed({ caller, inventory })
        }),
      )

    const inspectAgentTeam = (
      callerSessionId: string,
      page: AgentTeamPage = {},
    ): Effect.Effect<AgentTeamSnapshot, AgentOrchestrationError> =>
      resolveActiveAgentSession(callerSessionId).pipe(
        Effect.flatMap(({ caller, inventory }) => {
          const offset =
            page.cursor === undefined ? 0 : Number(page.cursor)
          const limit = page.limit ?? 64
          const contextOffset =
            page.contextCursor === undefined
              ? 0
              : Number(page.contextCursor)
          const contextLimit = page.contextLimit ?? 4
          if (
            !Number.isSafeInteger(offset) ||
            offset < 0 ||
            !Number.isSafeInteger(limit) ||
            limit < 1 ||
            limit > 64 ||
            !Number.isSafeInteger(contextOffset) ||
            contextOffset < 0 ||
            !Number.isSafeInteger(contextLimit) ||
            contextLimit < 1 ||
            contextLimit > 4
          ) {
            return Effect.fail(
              new AgentOrchestrationError("agent-request-invalid"),
            )
          }
          const allContexts = Array.from(activeVersions)
            .filter(([id]) => !runtimeFailedIds.has(id))
            .sort(([left], [right]) => left.localeCompare(right))
          const allSessions = inventory.sessions
            .filter(({ archived }) => !archived)
            .sort((left, right) => left.id.localeCompare(right.id))
          const describeContext = ([id, active]: readonly [
            string,
            ActiveContextVersion,
          ]) =>
            Object.freeze({
              id,
              title: active.definition.title,
              commands: active.commands.descriptors,
            })
          const contexts = allContexts
            .slice(contextOffset, contextOffset + contextLimit)
            .map(describeContext)
          const currentContext = allContexts.find(
            ([id]) => id === caller.contextId,
          )
          const sessions = allSessions
            .slice(offset, offset + limit)
            .map(projectAgentSession)
          const nextOffset = offset + sessions.length
          const nextCursor =
            nextOffset < allSessions.length
              ? String(nextOffset)
              : undefined
          const nextContextOffset = contextOffset + contexts.length
          const nextContextCursor =
            nextContextOffset < allContexts.length
              ? String(nextContextOffset)
              : undefined
          return Effect.succeed(
            Object.freeze({
              self: Object.freeze({
                sessionId: caller.id,
                currentContextId: caller.contextId,
              }),
              ...(currentContext === undefined
                ? {}
                : { currentContext: describeContext(currentContext) }),
              contexts: Object.freeze(contexts),
              sessions: Object.freeze(sessions),
              ...(nextContextCursor === undefined
                ? {}
                : { nextContextCursor }),
              ...(nextCursor === undefined ? {} : { nextCursor }),
              truncated:
                nextContextCursor !== undefined ||
                nextCursor !== undefined,
            }),
          )
        }),
      )

    const inspectAgentArtifacts = (callerSessionId: string) =>
      resolveActiveAgentSession(callerSessionId).pipe(
        Effect.flatMap(({ caller }) =>
          artifactService.inspectSession(caller.id),
        ),
      )

    const inspectArtifacts = (sessionId: string) =>
      artifactService.inspectSession(sessionId)

    const dispatchArtifactInteraction = (
      sessionId: string,
      interaction: ArtifactInteraction,
    ): Effect.Effect<void, ArtifactError | SessionOperationError> =>
      Effect.gen(function* () {
        yield* artifactService.dispatchInteraction(
          sessionId,
          interaction,
          (validated) => sessionApi.sendInput({
            sessionId,
            input: `[Tend artifact interaction] ${JSON.stringify(validated)}`,
          }),
        )
      })

    const applyArtifactCanvasMarks = (
      sessionId: string,
      input: ArtifactCanvasMarksInput,
    ): Effect.Effect<
      ArtifactCanvasMarksResult,
      ArtifactError | SessionOperationError
    > =>
      Effect.gen(function* () {
        const artifacts = yield* artifactService.inspectSession(sessionId)
        const artifact = artifacts.find(
          (candidate) =>
            candidate.artifactId === input.artifactId &&
            candidate.lifecycle === "active",
        )
        if (artifact === undefined) {
          return yield* Effect.fail(new ArtifactError("artifact-not-found"))
        }
        if (artifact.revision !== input.artifactRevision) {
          return yield* Effect.fail(
            new ArtifactError("artifact-revision-conflict"),
          )
        }
        const merged = mergeCanvasMarks({
          document: artifact.document,
          componentId: input.componentId,
          actionId: input.actionId,
          add: input.add,
          removeIndexes: input.removeIndexes,
        })
        if (!merged.ok) {
          return yield* Effect.fail(
            new ArtifactError("artifact-request-invalid"),
          )
        }
        // The revision gate does double duty: it is the optimistic-update
        // guard, and it is what makes erase-by-index sound — a stale index can
        // only ever fail here, never land on the wrong element.
        const view = yield* artifactService.update({
          sessionId,
          artifactId: input.artifactId,
          expectedRevision: input.artifactRevision,
          document: merged.document,
        })
        // The document changed, so the canvas snapshot must say so — this is
        // what turns the artifact fingerprint and makes every open board
        // refetch, exactly as an agent-side update would.
        yield* publishModel
        // The notice is counts only; the marks themselves are already in the
        // document. A session that cannot take input right now keeps the
        // marks — the author finds them on its next look — so a failed
        // delivery degrades the wake-up, not the drawing.
        const notify = dispatchArtifactInteraction(sessionId, {
          artifactId: input.artifactId,
          artifactRevision: view.revision,
          componentId: input.componentId,
          actionId: input.actionId,
          data: { added: merged.added, removed: merged.removed },
        })
        const delivered = yield* notify.pipe(
          Effect.as(true),
          Effect.catchAll(() => Effect.succeed(false)),
        )
        return { revision: view.revision, delivered }
      })

    const invokeContextCommand = (
      request: AgentContextCommandRequest,
    ): Effect.Effect<
      unknown,
      AgentOrchestrationError | ContextCommandError
    > =>
      Effect.gen(function* () {
        const { caller } = yield* resolveActiveAgentSession(
          request.callerSessionId,
        )
        const active = resolveActiveContext(request.contextId)
        if (active === undefined) {
          return yield* Effect.fail(
            new AgentOrchestrationError("context-unavailable"),
          )
        }
        return yield* active.commands.invoke({
          commandId: request.commandId,
          input: request.input,
          caller: {
            sessionId: caller.id,
            currentContextId: caller.contextId,
          },
          invocationId: request.invocationId,
          toolkit: { sessions: sessionApi, companion: companions.companion },
        })
      })

    const listContextCommands = (
      request: AgentContextCommandListRequest,
    ): Effect.Effect<
      readonly ContextCommandDescriptor[],
      AgentOrchestrationError
    > =>
      Effect.gen(function* () {
        const { caller } = yield* resolveActiveAgentSession(
          request.callerSessionId,
        )
        // Discovery is the caller's own context only. Invocation still names a
        // context explicitly, so this narrows what an agent can *find*, which
        // is what a harness registering tools at session start needs.
        if (caller.contextId !== request.contextId) {
          return yield* Effect.fail(
            new AgentOrchestrationError("context-unavailable"),
          )
        }
        const active = resolveActiveContext(request.contextId)
        if (active === undefined) {
          return yield* Effect.fail(
            new AgentOrchestrationError("context-unavailable"),
          )
        }
        return active.commands.descriptors
      })

    const manageAgentSession = (
      request: AgentManageSessionRequest,
    ): Effect.Effect<
      AgentTeamSession,
      AgentOrchestrationError | SessionOperationError
    > =>
      Effect.gen(function* () {
        const { caller, inventory } = yield* resolveActiveAgentSession(
          request.callerSessionId,
        )
        if (request.action === "set-status") {
          const current = agentStatuses.get(caller.id)
          if (request.status === null) {
            agentStatuses.delete(caller.id)
          } else {
            agentStatuses.set(caller.id, request.status)
          }
          if (
            current !== request.status &&
            !(current === undefined && request.status === null)
          ) {
            yield* publishModel
          }
          return projectAgentSession(caller)
        }
        const target = inventory.sessions.find(
          ({ id, archived }) =>
            id === request.targetSessionId && !archived,
        )
        if (target === undefined) {
          return yield* Effect.fail(
            new AgentOrchestrationError("session-unavailable"),
          )
        }
        if (request.action === "send-input") {
          yield* sessionApi.sendInput({
            sessionId: target.id,
            input: `[Tend teammate ${request.callerSessionId}]: ${request.input}`,
          })
          return projectAgentSession(target)
        }
        if (request.action === "archive") {
          return projectAgentSession(
            yield* sessionApi.archive({ sessionId: target.id }),
          )
        }
        if (request.action === "set-display-name") {
          return projectAgentSession(
            yield* sessionApi.setDisplayName({
              sessionId: target.id,
              displayName: request.displayName,
            }),
          )
        }
        const transferred = yield* sessionApi.transfer({
          sessionId: target.id,
          toContextId: request.toContextId,
        })
        return projectAgentSession(transferred)
      })

    const manageAgentArtifact = (
      request: AgentArtifactRequest,
    ): Effect.Effect<
      ArtifactView,
      AgentOrchestrationError | ArtifactError
    > =>
      Effect.gen(function* () {
        const { caller } = yield* resolveActiveAgentSession(
          request.callerSessionId,
        )
        if (request.action === "create") {
          return yield* artifactService.create({
            sessionId: caller.id,
            artifactId: request.artifactId,
            title: request.title,
            document: request.document,
          })
        }
        if (request.action === "update") {
          return yield* artifactService.update({
            sessionId: caller.id,
            artifactId: request.artifactId,
            expectedRevision: request.expectedRevision,
            ...(request.title === undefined
              ? {}
              : { title: request.title }),
            ...(request.document === undefined
              ? {}
              : { document: request.document }),
          })
        }
        return yield* artifactService.archive({
          sessionId: caller.id,
          artifactId: request.artifactId,
          expectedRevision: request.expectedRevision,
        })
      }).pipe(Effect.tap(() => publishModel))

    const reportProgramActivity = (
      callerSessionId: string,
      activity: SessionActivity,
    ): Effect.Effect<AgentTeamSession, AgentOrchestrationError> =>
      Effect.gen(function* () {
        const { caller } = yield* resolveActiveAgentSession(callerSessionId)
        programActivities.set(caller.id, {
          activity,
          expiresAt: Date.now() + activityLeaseDurationMillis,
        })
        yield* publishModel
        return projectAgentSession(caller)
      })

    return {
      applyArtifactCanvasMarks,
      dispatchArtifactInteraction,
      inspectArtifacts,
      inspectAgentArtifacts,
      inspectAgentTeam,
      inspectContextBoard,
      inspectContextView,
      invokeContextCommand,
      listContextCommands,
      invokePresentationAction,
      manageAgentSession,
      manageAgentArtifact,
      reportProgramActivity,
      snapshots: snapshots.changes,
      startContextBuilder,
      toolkit: { sessions: sessionApi, companion: companions.companion },
    }
  })
