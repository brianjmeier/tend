import { Cause, Duration, Effect, Exit, Option, Schema } from "effect"
import {
  applyAgentCapabilityEnvironment,
  withoutAgentCapabilityEnvironment,
  type AgentCapabilityManager,
} from "./agent-bridge"
import type {
  SessionRecord,
  SessionRegistry,
  SessionRegistryStore,
} from "./session-registry"
import {
  CreateSessionInputSchema,
  isSessionAttachmentId,
  runsOnThisMachine,
  SessionLaunchSchema,
  SessionMutationInputSchema,
  SessionOperationError,
  SendSessionInputSchema,
  SetSessionDisplayNameInputSchema,
  type SessionCleanupHandler,
  type SessionProgramAdapter,
  SessionTransportCreateError,
  TransferSessionInputSchema,
  type CreateSessionInput,
  type SessionApi,
  type SessionExecutionTarget,
  type SessionInventory,
  type SessionLaunchResolver,
  type SessionMutationInput,
  type SendSessionInput,
  type SetSessionDisplayNameInput,
  type SessionRecordLaunch,
  type SessionTransport,
  type SessionTransportLaunch,
  type SessionView,
  type TransferSessionInput,
} from "./session"

export interface StartSessionServiceOptions {
  readonly agentCapabilities?: AgentCapabilityManager
  readonly archiveTimeout: Duration.DurationInput
  readonly generateId: () => string
  readonly isContextActive: (contextId: string) => boolean
  readonly isCleanupRequired?: (contextId: string) => boolean
  readonly cleanupSession?: SessionCleanupHandler
  readonly defaultAdapterKey?: string
  readonly repositoryPath: string
  readonly programAdapter?: SessionProgramAdapter
  readonly programAdapters?: Readonly<Record<string, SessionProgramAdapter>>
  readonly resolveLaunch?: SessionLaunchResolver
  readonly store: SessionRegistryStore
  readonly transport: SessionTransport
  readonly transportTimeout: Duration.DurationInput
}

/**
 * Where a live session runs: the home that holds it and the directory it works
 * in there. Anything that has to run *beside* a session — a companion consult —
 * asks for this rather than guessing the local machine.
 */
export interface SessionLocation {
  readonly sessionId: string
  readonly workingDirectory: string
  readonly execution?: SessionExecutionTarget
}

export interface SessionService extends SessionApi {
  readonly inspect: () => Effect.Effect<SessionInventory>
  /** Absent for a session that is unknown or already archived. */
  readonly locate: (
    sessionId: string,
  ) => Effect.Effect<SessionLocation | undefined>
  readonly reconcile: Effect.Effect<void>
}

class SessionTransportTimeout {
  readonly _tag = "SessionTransportTimeout"
}

const programInputFailed = () =>
  new SessionOperationError("program-input-failed")

const executionTargetsEqual = (
  left: SessionRecord["execution"],
  right: SessionRecord["execution"],
): boolean =>
  left === right ||
  (left !== undefined &&
    right !== undefined &&
    left.kind === right.kind &&
    left.host === right.host &&
    left.workingDirectory === right.workingDirectory &&
    (left.commandPrefix ?? []).length ===
      (right.commandPrefix ?? []).length &&
    (left.commandPrefix ?? []).every(
      (value, index) => value === right.commandPrefix?.[index],
    ))

const recordLaunchesEqual = (
  left: SessionRecord["launch"],
  right: SessionRecord["launch"],
): boolean => {
  if (left === right) return true
  if (left === undefined || right === undefined) return false
  const byName = (
    [first]: readonly [string, string],
    [second]: readonly [string, string],
  ) => first.localeCompare(second)
  const leftEnv = Object.entries(left.env ?? {}).sort(byName)
  const rightEnv = Object.entries(right.env ?? {}).sort(byName)
  return (
    left.executable === right.executable &&
    left.cwd === right.cwd &&
    left.args.length === right.args.length &&
    left.args.every((value, index) => value === right.args[index]) &&
    leftEnv.length === rightEnv.length &&
    leftEnv.every(
      ([name, value], index) =>
        name === rightEnv[index]?.[0] && value === rightEnv[index]?.[1],
    )
  )
}

const registriesEqual = (
  left: SessionRegistry,
  right: SessionRegistry,
): boolean => {
  if (
    left.version !== right.version ||
    left.sessions.length !== right.sessions.length
  ) {
    return false
  }
  const orderedLeft = [...left.sessions].sort((first, second) =>
    first.id.localeCompare(second.id),
  )
  const orderedRight = [...right.sessions].sort((first, second) =>
    first.id.localeCompare(second.id),
  )
  return orderedLeft.every((leftSession, index) => {
    const rightSession = orderedRight[index]
    return (
      rightSession !== undefined &&
      leftSession.id === rightSession.id &&
      leftSession.zellijSessionId === rightSession.zellijSessionId &&
      leftSession.contextId === rightSession.contextId &&
      leftSession.archived === rightSession.archived &&
      leftSession.adapterKey === rightSession.adapterKey &&
      leftSession.cleanupContextId === rightSession.cleanupContextId &&
      leftSession.displayName === rightSession.displayName &&
      executionTargetsEqual(
        leftSession.execution,
        rightSession.execution,
      ) &&
      recordLaunchesEqual(leftSession.launch, rightSession.launch) &&
      leftSession.archivePhase === rightSession.archivePhase
    )
  })
}

const generatedTokenPattern = /^[A-Za-z0-9][A-Za-z0-9_-]*$/

const identitySessionLaunchResolver: SessionLaunchResolver = ({
  requestedLaunch,
}) => Effect.succeed(requestedLaunch)

export const startSessionService = ({
  agentCapabilities,
  archiveTimeout,
  generateId,
  isContextActive,
  isCleanupRequired = () => false,
  cleanupSession,
  defaultAdapterKey,
  repositoryPath,
  programAdapter,
  programAdapters = {},
  resolveLaunch = identitySessionLaunchResolver,
  store,
  transport,
  transportTimeout,
}: StartSessionServiceOptions): Effect.Effect<
  SessionService,
  SessionOperationError
> =>
  Effect.gen(function* () {
    const loadedRegistry = yield* Effect.exit(store.load)
    if (Exit.isFailure(loadedRegistry)) {
      if (Cause.isInterruptedOnly(loadedRegistry.cause)) {
        return yield* Effect.interrupt
      }
      return yield* Effect.fail(
        new SessionOperationError("registry-unavailable"),
      )
    }
    let registry = loadedRegistry.value
    if (agentCapabilities !== undefined) {
      /* The same rule as the mint sites, and the one that makes them hold: a
         refresh re-mints for every session it is handed, so listing a session
         that runs elsewhere would put its unusable credential back on every
         restart. Leaving it out also lets this sweep delete the file. */
      yield* agentCapabilities
        .refresh(
          registry.sessions
            .filter(
              ({ archived, execution }) =>
                !archived && runsOnThisMachine(execution),
            )
            .map(({ id }) => id),
        )
        .pipe(
          Effect.mapError(
            () =>
              new SessionOperationError("daemon-unavailable"),
          ),
        )
    }
    const observeZellij = transport.list.pipe(
      Effect.timeoutFail({
        duration: transportTimeout,
        onTimeout: () => new SessionTransportTimeout(),
      }),
    )
    const initialList = yield* Effect.exit(observeZellij)
    if (
      Exit.isFailure(initialList) &&
      Cause.isInterruptedOnly(initialList.cause)
    ) {
      return yield* Effect.interrupt
    }
    const initiallyListedIds = Exit.isSuccess(initialList)
      ? initialList.value
      : new Set<string>()
    let hasSuccessfulList = Exit.isSuccess(initialList)
    let zellijUnavailable = Exit.isFailure(initialList)
    let liveZellijIds = new Set(
      registry.sessions
        .map((session) => session.zellijSessionId)
        .filter((id) => initiallyListedIds.has(id)),
    )
    let revision = 0
    const semaphore = yield* Effect.makeSemaphore(1)

    const generateUniqueIdentity = (
      used: ReadonlySet<string>,
      prefix = "",
    ) =>
      Effect.try({
        try: () => {
          for (let attempt = 0; attempt < 32; attempt += 1) {
            const token = generateId()
            if (!generatedTokenPattern.test(token)) {
              continue
            }
            const candidate = `${prefix}${token}`
            if (
              isSessionAttachmentId(candidate) &&
              !used.has(candidate)
            ) {
              return candidate
            }
          }
          throw new Error("identity generation exhausted")
        },
        catch: () =>
          new SessionOperationError("identity-unavailable"),
      })

    const attemptRegistryReplace = (
      next: SessionRegistry,
      acceptObservedCommit = false,
    ) =>
      Effect.gen(function* () {
        const replaced = yield* Effect.exit(store.replace(next))
        if (Exit.isSuccess(replaced)) {
          registry = next
          return true
        }
        if (Cause.isInterruptedOnly(replaced.cause)) {
          return yield* Effect.interrupt
        }

        const readBack = yield* Effect.exit(store.load)
        if (
          Exit.isFailure(readBack) &&
          Cause.isInterruptedOnly(readBack.cause)
        ) {
          return yield* Effect.interrupt
        }
        if (Exit.isSuccess(readBack)) {
          registry = readBack.value
          return (
            acceptObservedCommit && registriesEqual(readBack.value, next)
          )
        }
        return false
      })

    const programAdapterForKey = (
      adapterKey: string,
    ): SessionProgramAdapter | undefined =>
      Object.hasOwn(programAdapters, adapterKey)
        ? programAdapters[adapterKey]
        : undefined

    if (defaultAdapterKey !== undefined) {
      if (programAdapterForKey(defaultAdapterKey) === undefined) {
        return yield* Effect.fail(
          new SessionOperationError("session-preparation-failed"),
        )
      }
      const migrated: SessionRegistry = {
        version: 1,
        sessions: registry.sessions.map((session) =>
          session.adapterKey === undefined
            ? { ...session, adapterKey: defaultAdapterKey }
            : session,
        ),
      }
      if (!registriesEqual(registry, migrated)) {
        const persisted = yield* attemptRegistryReplace(migrated, true)
        if (!persisted) {
          return yield* Effect.fail(
            new SessionOperationError("registry-unavailable"),
          )
        }
      }
    }

    const viewFor = (record: SessionRecord): SessionView => {
      const lifecycle = liveZellijIds.has(record.zellijSessionId)
        ? "alive"
        : hasSuccessfulList
          ? "missing"
          : undefined
      return Object.freeze({
        id: record.id,
        attachmentId: record.zellijSessionId,
        contextId: record.contextId,
        archived: record.archived,
        ...(record.displayName === undefined
          ? {}
          : { displayName: record.displayName }),
        ...(lifecycle === undefined ? {} : { lifecycle }),
        ...(record.launch !== undefined && !record.archived
          ? { revivable: true as const }
          : {}),
        ...(zellijUnavailable
          ? {
              issue: Object.freeze({
                code: "zellij-unavailable" as const,
                message: "Zellij state is unavailable.",
              }),
            }
          : {}),
      })
    }

    /**
     * The launch handed to the transport, built in exactly one place.
     *
     * Creating and reviving must produce the same command in the same
     * directory with the same environment, or a revived session is a different
     * session wearing the first one's name. Two call sites spelling that out
     * separately is how the second one quietly drifts — so both of them come
     * through here, and the capability path is the only thing either supplies
     * that the other does not.
     */
    const transportLaunchFor = (
      record: SessionRecord,
      launch: SessionRecordLaunch,
      capabilityFilePath: string | undefined,
    ): SessionTransportLaunch => {
      const environment =
        capabilityFilePath === undefined
          ? withoutAgentCapabilityEnvironment(launch.env)
          : applyAgentCapabilityEnvironment(launch.env, capabilityFilePath)
      return {
        zellijSessionId: record.zellijSessionId,
        args: [launch.executable, ...launch.args] as [string, ...string[]],
        cwd: launch.cwd ?? repositoryPath,
        ...(record.execution === undefined
          ? {}
          : { execution: record.execution }),
        ...(environment === undefined ? {} : { env: environment }),
      }
    }

    const locate = (
      sessionId: string,
    ): Effect.Effect<SessionLocation | undefined> =>
      semaphore.withPermits(1)(
        Effect.sync(() => {
          const record = registry.sessions.find(
            (session) => session.id === sessionId,
          )
          if (record === undefined || record.archived) return undefined
          return Object.freeze({
            sessionId: record.id,
            workingDirectory:
              record.execution?.workingDirectory ?? repositoryPath,
            ...(record.execution === undefined
              ? {}
              : { execution: record.execution }),
          })
        }),
      )

    const inspect = (): Effect.Effect<SessionInventory> =>
      semaphore.withPermits(1)(
        Effect.sync(() =>
          Object.freeze({
            revision,
            sessions: Object.freeze(
              registry.sessions.map(viewFor),
            ),
          }),
        ),
      )

    const create = (input: CreateSessionInput) =>
      semaphore.withPermits(1)(
        Effect.gen(function* () {
          const decoded = yield* Schema.decodeUnknown(
            CreateSessionInputSchema,
          )(input, { onExcessProperty: "error" }).pipe(
            Effect.mapError(
              () =>
                new SessionOperationError("invalid-session-input"),
            ),
          )
          if (!isContextActive(decoded.contextId)) {
            return yield* Effect.fail(
              new SessionOperationError("context-unavailable"),
            )
          }
          const id =
            decoded.id ??
            (yield* generateUniqueIdentity(
              new Set(registry.sessions.map((session) => session.id)),
            ))
          const existing = registry.sessions.find(
            (session) => session.id === id,
          )
          if (existing !== undefined) {
            return viewFor(existing)
          }

          const prepared = yield* Effect.exit(
            Effect.suspend(() =>
              resolveLaunch({
                sessionId: id,
                contextId: decoded.contextId,
                repositoryPath,
                requestedLaunch: decoded.launch,
              }),
            ),
          )
          if (Exit.isFailure(prepared)) {
            if (Cause.isInterruptedOnly(prepared.cause)) {
              return yield* Effect.interrupt
            }
            return yield* Effect.fail(
              new SessionOperationError("session-preparation-failed"),
            )
          }
          const resolvedLaunch = yield* Schema.decodeUnknown(
            SessionLaunchSchema,
          )(prepared.value, { onExcessProperty: "error" }).pipe(
            Effect.mapError(
              () =>
                new SessionOperationError("session-preparation-failed"),
            ),
          )

          const adapterKey =
            resolvedLaunch.adapterKey ?? defaultAdapterKey
          if (
            adapterKey !== undefined &&
            programAdapterForKey(adapterKey) === undefined
          ) {
            return yield* Effect.fail(
              new SessionOperationError("session-preparation-failed"),
            )
          }

          // The resolved command, kept before the capability variable is
          // applied — that credential belongs to this start, not to the
          // session (see `SessionRecordLaunchSchema`).
          const recordedLaunch: SessionRecordLaunch = {
            executable: resolvedLaunch.executable,
            args: resolvedLaunch.args,
            ...(resolvedLaunch.cwd === undefined
              ? {}
              : { cwd: resolvedLaunch.cwd }),
            ...(resolvedLaunch.env === undefined
              ? {}
              : { env: resolvedLaunch.env }),
          }
          const record: SessionRecord = {
            id,
            zellijSessionId: yield* generateUniqueIdentity(
              new Set(
                registry.sessions.map(
                  (session) => session.zellijSessionId,
                ),
              ),
              "tend-",
            ),
            contextId: decoded.contextId,
            archived: false,
            ...(decoded.displayName === undefined
              ? {}
              : { displayName: decoded.displayName }),
            ...(adapterKey === undefined ? {} : { adapterKey }),
            ...(resolvedLaunch.execution === undefined
              ? {}
              : { execution: resolvedLaunch.execution }),
            launch: recordedLaunch,
            ...(isCleanupRequired(decoded.contextId)
              ? { cleanupContextId: decoded.contextId }
              : {}),
          }
          const capability =
            agentCapabilities === undefined ||
            !runsOnThisMachine(resolvedLaunch.execution)
              ? undefined
              : yield* agentCapabilities.prepare(record.id).pipe(
                  Effect.mapError(
                    () =>
                      new SessionOperationError("daemon-unavailable"),
                  ),
                )
          const previous = registry
          const next: SessionRegistry = {
            version: 1,
            sessions: [...registry.sessions, record].sort((left, right) =>
              left.id.localeCompare(right.id),
            ),
          }
          const persisted = yield* attemptRegistryReplace(next)
          if (!persisted) {
            if (capability !== undefined) {
              yield* agentCapabilities!
                .revoke(record.id)
                .pipe(Effect.catchAll(() => Effect.void))
            }
            if (!registriesEqual(registry, previous)) {
              revision += 1
            }
            return yield* Effect.fail(
              new SessionOperationError("registry-unavailable"),
            )
          }

          const launch = transportLaunchFor(
            record,
            recordedLaunch,
            capability?.capabilityFilePath,
          )
          const started = yield* Effect.exit(
            transport.create(launch).pipe(
              Effect.timeoutFail({
                duration: transportTimeout,
                onTimeout: () =>
                  new SessionTransportCreateError("retain"),
              }),
            ),
          )
          if (Exit.isFailure(started)) {
            if (Cause.isInterruptedOnly(started.cause)) {
              return yield* Effect.interrupt
            }
            const transportError = Cause.failureOption(started.cause)
            if (
              Option.isNone(transportError) ||
              !(
                transportError.value instanceof
                SessionTransportCreateError
              ) ||
              transportError.value.reservation === "retain"
            ) {
              revision += 1
              return yield* Effect.fail(
                new SessionOperationError("zellij-unavailable"),
              )
            }
            const rolledBack = yield* attemptRegistryReplace(previous)
            if (
              capability !== undefined &&
              !registry.sessions.some(({ id }) => id === record.id)
            ) {
              yield* agentCapabilities!
                .revoke(record.id)
                .pipe(Effect.catchAll(() => Effect.void))
            }
            if (!rolledBack && !registriesEqual(registry, previous)) {
              revision += 1
            }
            return yield* Effect.fail(
              new SessionOperationError(
                !rolledBack ? "registry-unavailable" : "zellij-unavailable",
              ),
            )
          }

          liveZellijIds = new Set([
            ...liveZellijIds,
            record.zellijSessionId,
          ])
          revision += 1
          return viewFor(record)
        }),
      )

    const sendInput = (input: SendSessionInput) =>
      semaphore.withPermits(1)(
        Effect.gen(function* () {
          const decoded = yield* Schema.decodeUnknown(
            SendSessionInputSchema,
          )(input, { onExcessProperty: "error" }).pipe(
            Effect.mapError(
              () =>
                new SessionOperationError("invalid-session-input"),
            ),
          )
          const current = registry.sessions.find(
            ({ id }) => id === decoded.sessionId,
          )
          if (
            current === undefined ||
            current.archived ||
            !liveZellijIds.has(current.zellijSessionId) ||
            transport.sendInput === undefined
          ) {
            return yield* Effect.fail(programInputFailed())
          }
          const accepted = yield* Effect.exit(
            Effect.suspend(() =>
              transport.sendInput!(
                current.zellijSessionId,
                decoded.input,
              ),
            ).pipe(
              Effect.timeoutFail({
                duration: transportTimeout,
                onTimeout: () => new SessionTransportTimeout(),
              }),
            ),
          )
          if (Exit.isFailure(accepted)) {
            if (Cause.isInterruptedOnly(accepted.cause)) {
              return yield* Effect.interrupt
            }
            return yield* Effect.fail(programInputFailed())
          }
        }),
      )

    const transfer = (input: TransferSessionInput) =>
      semaphore.withPermits(1)(
        Effect.gen(function* () {
          const decoded = yield* Schema.decodeUnknown(
            TransferSessionInputSchema,
          )(input, { onExcessProperty: "error" }).pipe(
            Effect.mapError(
              () =>
                new SessionOperationError("invalid-session-input"),
            ),
          )
          if (!isContextActive(decoded.toContextId)) {
            return yield* Effect.fail(
              new SessionOperationError("context-unavailable"),
            )
          }
          const current = registry.sessions.find(
            (session) => session.id === decoded.sessionId,
          )
          if (current === undefined) {
            return yield* Effect.fail(
              new SessionOperationError("session-not-found"),
            )
          }
          if (current.contextId === decoded.toContextId) {
            return viewFor(current)
          }
          const transferred: SessionRecord = {
            ...current,
            contextId: decoded.toContextId,
          }
          const next: SessionRegistry = {
            version: 1,
            sessions: registry.sessions.map((session) =>
              session.id === current.id ? transferred : session,
            ),
          }
          const previous = registry
          const persisted = yield* attemptRegistryReplace(next, true)
          if (!persisted) {
            if (!registriesEqual(registry, previous)) {
              revision += 1
            }
            return yield* Effect.fail(
              new SessionOperationError("registry-unavailable"),
            )
          }
          revision += 1
          return viewFor(transferred)
        }),
      )

    const setDisplayName = (input: SetSessionDisplayNameInput) =>
      semaphore.withPermits(1)(
        Effect.gen(function* () {
          const decoded = yield* Schema.decodeUnknown(
            SetSessionDisplayNameInputSchema,
          )(input, { onExcessProperty: "error" }).pipe(
            Effect.mapError(
              () =>
                new SessionOperationError("invalid-session-input"),
            ),
          )
          const current = registry.sessions.find(
            ({ id }) => id === decoded.sessionId,
          )
          if (current === undefined) {
            return yield* Effect.fail(
              new SessionOperationError("session-not-found"),
            )
          }
          const displayName = decoded.displayName ?? undefined
          if (current.displayName === displayName) {
            return viewFor(current)
          }
          const { displayName: _previousDisplayName, ...stable } = current
          const replacement: SessionRecord = {
            ...stable,
            ...(displayName === undefined ? {} : { displayName }),
          }
          const previous = registry
          const next: SessionRegistry = {
            version: 1,
            sessions: registry.sessions.map((session) =>
              session.id === current.id ? replacement : session,
            ),
          }
          const persisted = yield* attemptRegistryReplace(next, true)
          if (!persisted) {
            if (!registriesEqual(registry, previous)) {
              revision += 1
            }
            return yield* Effect.fail(
              new SessionOperationError("registry-unavailable"),
            )
          }
          revision += 1
          return viewFor(replacement)
        }),
      )

    const decodeMutation = (input: SessionMutationInput) =>
      Schema.decodeUnknown(SessionMutationInputSchema)(input, {
        onExcessProperty: "error",
      }).pipe(
        Effect.mapError(
          () =>
            new SessionOperationError("invalid-session-input"),
        ),
      )

    const restore = (input: SessionMutationInput) =>
      semaphore.withPermits(1)(
        Effect.gen(function* () {
          const decoded = yield* decodeMutation(input)
          const current = registry.sessions.find(
            (session) => session.id === decoded.sessionId,
          )
          if (current === undefined) {
            return yield* Effect.fail(
              new SessionOperationError("session-not-found"),
            )
          }
          if (!current.archived) {
            return viewFor(current)
          }
          if (
            current.adapterKey !== undefined &&
            programAdapterForKey(current.adapterKey) === undefined
          ) {
            return yield* Effect.fail(
              new SessionOperationError("session-preparation-failed"),
            )
          }
          const replacement: SessionRecord = {
            ...current,
            archived: false,
          }
          const capability =
            agentCapabilities === undefined ||
            !runsOnThisMachine(current.execution)
              ? undefined
              : yield* agentCapabilities.prepare(replacement.id).pipe(
                  Effect.mapError(
                    () =>
                      new SessionOperationError("daemon-unavailable"),
                  ),
                )
          const next: SessionRegistry = {
            version: 1,
            sessions: registry.sessions.map((session) =>
              session.id === current.id ? replacement : session,
            ),
          }
          const previous = registry
          const persisted = yield* attemptRegistryReplace(next)
          if (!persisted) {
            if (capability !== undefined) {
              yield* agentCapabilities!
                .revoke(replacement.id)
                .pipe(Effect.catchAll(() => Effect.void))
            }
            if (!registriesEqual(registry, previous)) {
              revision += 1
            }
            return yield* Effect.fail(
              new SessionOperationError("registry-unavailable"),
            )
          }
          revision += 1
          return viewFor(replacement)
        }),
      )

    /**
     * Starts the session's program again, in place.
     *
     * The record does not move: same id, same zellij session, same context, so
     * every window and artifact that pointed at this session still does and
     * nothing is written to the registry at all. What is re-derived is exactly
     * what was never durable — the capability, and the process.
     *
     * There is no `isContextActive` gate on purpose. Reviving runs no author
     * code, and a session whose context is broken is precisely the one someone
     * needs back.
     */
    const revive = (input: SessionMutationInput) =>
      semaphore.withPermits(1)(
        Effect.gen(function* () {
          const decoded = yield* decodeMutation(input)
          const current = registry.sessions.find(
            (session) => session.id === decoded.sessionId,
          )
          if (current === undefined) {
            return yield* Effect.fail(
              new SessionOperationError("session-not-found"),
            )
          }
          if (current.archived || current.launch === undefined) {
            return yield* Effect.fail(
              new SessionOperationError("session-revive-unavailable"),
            )
          }
          if (liveZellijIds.has(current.zellijSessionId)) {
            return viewFor(current)
          }
          /* The same refusal `create` and `restore` make, for the same reason:
             a session whose adapter this daemon no longer has is one nothing
             can close cleanly afterwards. Starting it anyway would trade a
             session that is merely stopped for a session that cannot be put
             away. */
          if (
            current.adapterKey !== undefined &&
            programAdapterForKey(current.adapterKey) === undefined
          ) {
            return yield* Effect.fail(
              new SessionOperationError("session-preparation-failed"),
            )
          }

          /* Zellij keeps an exited session as a corpse it offers to resurrect,
             and resurrection wins: creating over one succeeds, restores the
             serialized layout with the pane suspended, and never runs the
             program. Verified against zellij 0.44.3 — the create exits 0 and
             the session comes back empty, which is the worst shape a failure
             can take. So the corpse is cleared first.

             Best effort, and only that: `delete-session` refuses a session that
             is actually running, which is the one case where being wrong here
             would cost something. Anything else it cannot do surfaces on the
             create below, in that failure's own words. */
          if (transport.remove !== undefined) {
            const removed = yield* Effect.exit(
              Effect.suspend(() =>
                transport.remove!(
                  current.zellijSessionId,
                  current.execution,
                ),
              ).pipe(
                Effect.timeoutFail({
                  duration: transportTimeout,
                  onTimeout: () => new SessionTransportTimeout(),
                }),
              ),
            )
            if (
              Exit.isFailure(removed) &&
              Cause.isInterruptedOnly(removed.cause)
            ) {
              return yield* Effect.interrupt
            }
          }

          const capability =
            agentCapabilities === undefined ||
            !runsOnThisMachine(current.execution)
              ? undefined
              : yield* agentCapabilities.prepare(current.id).pipe(
                  Effect.mapError(
                    () =>
                      new SessionOperationError("daemon-unavailable"),
                  ),
                )
          const started = yield* Effect.exit(
            transport
              .create(
                transportLaunchFor(
                  current,
                  current.launch,
                  capability?.capabilityFilePath,
                ),
              )
              .pipe(
                Effect.timeoutFail({
                  duration: transportTimeout,
                  onTimeout: () =>
                    new SessionTransportCreateError("retain"),
                }),
              ),
          )
          if (Exit.isFailure(started)) {
            if (Cause.isInterruptedOnly(started.cause)) {
              return yield* Effect.interrupt
            }
            /* The record is untouched, so the freshly minted capability is not
               orphaned — it is the one this session is entitled to, and the
               same one a restart would mint for it. Revoking here would leave
               a live session without the credential it is owed. */
            return yield* Effect.fail(
              new SessionOperationError("zellij-unavailable"),
            )
          }

          liveZellijIds = new Set([
            ...liveZellijIds,
            current.zellijSessionId,
          ])
          revision += 1
          return viewFor(current)
        }),
      )

    const archive = (input: SessionMutationInput) =>
      semaphore.withPermits(1)(
        Effect.gen(function* () {
          const decoded = yield* decodeMutation(input)
          const found = registry.sessions.find(
            (session) => session.id === decoded.sessionId,
          )
          if (found === undefined) {
            return yield* Effect.fail(
              new SessionOperationError("session-not-found"),
            )
          }
          let current: SessionRecord = found
          if (current.archived) {
            return viewFor(current)
          }
          const wasLiveAtStart = liveZellijIds.has(
            current.zellijSessionId,
          )
          let removedVisibleTransport = false
          let recordedVisibleTransportRemoval = false
          const recordVisibleTransportRemoval = () => {
            if (
              removedVisibleTransport &&
              !recordedVisibleTransportRemoval
            ) {
              revision += 1
              recordedVisibleTransportRemoval = true
            }
          }

          const persistArchiveProgress = (
            replacement: SessionRecord,
          ) =>
            Effect.gen(function* () {
              const previous = registry
              const next: SessionRegistry = {
                version: 1,
                sessions: registry.sessions.map((session) =>
                  session.id === current.id ? replacement : session,
                ),
              }
              const persisted = yield* attemptRegistryReplace(next, true)
              if (!persisted) {
                if (removedVisibleTransport) {
                  recordVisibleTransportRemoval()
                } else if (!registriesEqual(registry, previous)) {
                  revision += 1
                }
                return yield* Effect.fail(
                  new SessionOperationError("registry-unavailable"),
                )
              }
              current = replacement
            })

          const exactAdapter =
            current.adapterKey === undefined
              ? programAdapter
              : programAdapterForKey(current.adapterKey)
          if (
            exactAdapter !== undefined &&
            current.archivePhase === undefined
          ) {
            const programClosed = yield* Effect.exit(
              Effect.suspend(() =>
                exactAdapter!.close({
                  archiveOperationId: `archive-${current.zellijSessionId}`,
                  retainHistory: true,
                  sessionId: current.id,
                  zellijSessionId: current.zellijSessionId,
                }),
              ).pipe(
                Effect.timeoutFail({
                  duration: archiveTimeout,
                  onTimeout: () => new SessionTransportTimeout(),
                }),
              ),
            )
            if (Exit.isFailure(programClosed)) {
              if (Cause.isInterruptedOnly(programClosed.cause)) {
                return yield* Effect.interrupt
              }
              return yield* Effect.fail(
                new SessionOperationError("program-close-failed"),
              )
            }
            yield* persistArchiveProgress({
              ...current,
              archivePhase: "program-closed",
            })
          }

          if (
            current.adapterKey !== undefined &&
            exactAdapter === undefined &&
            current.archivePhase === undefined
          ) {
            return yield* Effect.fail(
              new SessionOperationError("program-close-failed"),
            )
          }

          if (
            current.archivePhase !== "transport-closed" &&
            current.archivePhase !== "cleanup-completed"
          ) {
            if (
              !hasSuccessfulList ||
              liveZellijIds.has(current.zellijSessionId)
            ) {
              const zellijClosed = yield* Effect.exit(
                transport.close === undefined
                  ? Effect.fail(new SessionTransportTimeout())
                  : Effect.suspend(() =>
                      transport.close!(
                        current.zellijSessionId,
                        current.execution,
                      ),
                    ).pipe(
                      Effect.timeoutFail({
                        duration: archiveTimeout,
                        onTimeout: () => new SessionTransportTimeout(),
                      }),
                    ),
              )
              if (Exit.isFailure(zellijClosed)) {
                if (Cause.isInterruptedOnly(zellijClosed.cause)) {
                  return yield* Effect.interrupt
                }
                return yield* Effect.fail(
                  new SessionOperationError("zellij-unavailable"),
                )
              }
            }
            removedVisibleTransport = liveZellijIds.has(
              current.zellijSessionId,
            )
            liveZellijIds = new Set(
              Array.from(liveZellijIds).filter(
                (id) => id !== current.zellijSessionId,
              ),
            )
            yield* persistArchiveProgress({
              ...current,
              archivePhase: "transport-closed",
            })
          }

          if (
            current.cleanupContextId !== undefined &&
            current.archivePhase === "transport-closed"
          ) {
            if (cleanupSession === undefined) {
              recordVisibleTransportRemoval()
              return yield* Effect.fail(
                new SessionOperationError("session-cleanup-failed"),
              )
            }
            const cleaned = yield* Effect.exit(
              Effect.suspend(() =>
                cleanupSession({
                  archiveOperationId: `archive-${current.zellijSessionId}`,
                  sessionId: current.id,
                  cleanupContextId: current.cleanupContextId!,
                  currentContextId: current.contextId,
                  repositoryPath,
                }),
              ).pipe(
                Effect.timeoutFail({
                  duration: archiveTimeout,
                  onTimeout: () => new SessionTransportTimeout(),
                }),
              ),
            )
            if (Exit.isFailure(cleaned)) {
              recordVisibleTransportRemoval()
              if (Cause.isInterruptedOnly(cleaned.cause)) {
                return yield* Effect.interrupt
              }
              return yield* Effect.fail(
                new SessionOperationError("session-cleanup-failed"),
              )
            }
            yield* persistArchiveProgress({
              ...current,
              archivePhase: "cleanup-completed",
            })
          }

          liveZellijIds = new Set(
            Array.from(liveZellijIds).filter(
              (id) => id !== current.zellijSessionId,
            ),
          )
          const { archivePhase: _, ...completed } = current
          const replacement: SessionRecord = {
            ...completed,
            archived: true,
          }
          const next: SessionRegistry = {
            version: 1,
            sessions: registry.sessions.map((session) =>
              session.id === current.id ? replacement : session,
            ),
          }
          const previous = registry
          const persisted = yield* attemptRegistryReplace(next, true)
          if (!persisted) {
            if (removedVisibleTransport) {
              recordVisibleTransportRemoval()
            } else if (
              wasLiveAtStart ||
              !registriesEqual(registry, previous)
            ) {
              revision += 1
            }
            return yield* Effect.fail(
              new SessionOperationError("registry-unavailable"),
            )
          }
          revision += 1
          if (agentCapabilities !== undefined) {
            yield* agentCapabilities
              .revoke(replacement.id)
              .pipe(Effect.catchAll(() => Effect.void))
          }
          return viewFor(replacement)
        }),
      )

    const reconcile = semaphore.withPermits(1)(
      Effect.gen(function* () {
        const listed = yield* Effect.exit(observeZellij)
        if (Exit.isFailure(listed)) {
          if (Cause.isInterruptedOnly(listed.cause)) {
            return yield* Effect.interrupt
          }
          if (!zellijUnavailable) {
            zellijUnavailable = true
            revision += 1
          }
          return
        }

        const nextLiveIds = new Set(
          registry.sessions
            .map((session) => session.zellijSessionId)
            .filter((id) => listed.value.has(id)),
        )
        const changed =
          zellijUnavailable ||
          !hasSuccessfulList ||
          nextLiveIds.size !== liveZellijIds.size ||
          Array.from(nextLiveIds).some(
            (id) => !liveZellijIds.has(id),
          )
        zellijUnavailable = false
        hasSuccessfulList = true
        liveZellijIds = nextLiveIds
        if (changed) {
          revision += 1
        }
      }),
    )

    return {
      archive,
      create,
      inspect,
      locate,
      reconcile,
      restore,
      revive,
      sendInput,
      setDisplayName,
      transfer,
    } satisfies SessionService
  })
