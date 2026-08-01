import {
  Cause,
  Duration,
  Effect,
  Exit,
  Option,
  Scope,
  SubscriptionRef,
} from "effect"
import { dirname, join } from "node:path"
import { makeAgentCapabilityManager } from "./agent-bridge"
import { makeJsonArtifactStore } from "./artifact"
import type { ProgramLaunchAdapter } from "./context-builder"
import type { TendDaemonState } from "./daemon-state"
import {
  serveTendApi,
  type TendApiHostError,
  type TendApiServer,
} from "./daemon-host"
import type { DaemonStatusIssue } from "./protocol"
import { ContextDiscoveryError, startTendRuntime } from "./runtime"
import { makeJsonSessionRegistryStore } from "./session-registry"
import {
  SessionOperationError,
  type SessionProgramAdapter,
  type SessionTransport,
} from "./session"
import { makeZellijSessionTransport } from "./zellij"

export interface StartTendDaemonOptions {
  readonly cleanupTimeout?: Duration.DurationInput
  readonly contextsDirectory: string
  /** For tests — see `StartTendRuntimeOptions.contextBuilderAdapter`. */
  readonly contextBuilderAdapter?: ProgramLaunchAdapter
  readonly daemonInstanceId?: string
  readonly registryPath: string
  readonly reloadInterval?: Duration.DurationInput
  readonly repositoryPath: string
  readonly retryDelay?: Duration.DurationInput
  readonly sessions?: {
    readonly archiveTimeout?: Duration.DurationInput
    readonly defaultAdapterKey?: string
    readonly generateId?: () => string
    readonly programAdapter?: SessionProgramAdapter
    readonly programAdapters?: Readonly<Record<string, SessionProgramAdapter>>
    readonly reconcileInterval?: Duration.DurationInput
    readonly transport?: SessionTransport
    readonly transportTimeout?: Duration.DurationInput
  }
  readonly socketPath: string
}

export const artifactStorePathForRegistry = (registryPath: string): string =>
  `${registryPath}.artifacts.json`

/**
 * Where the daemon keeps companion conversations: beside the registry it is
 * already told about, never under `tmpdir()` — conversations are durable by
 * design ("one conversation per `(sessionId, id)`") and tmpdir is purged on
 * reboot on macOS and by tmpfiles on Linux.
 *
 * A *sibling* of `state/`, not a child. Everything under `state/` belongs to
 * contexts through `stateDirectory(name)`, so putting conversations at
 * `state/companions` would make "companions" a magic name — colliding with a
 * hypothetical context that chose it, and reachable through the blessed API.
 */
export const companionConversationRootForRegistry = (
  registryPath: string,
): string => join(dirname(registryPath), "companions")

const unavailableIssue = (
  cause: Cause.Cause<unknown>,
): DaemonStatusIssue => {
  const failure = Cause.failureOption(cause)
  if (
    Option.isSome(failure) &&
    failure.value instanceof SessionOperationError &&
    failure.value.code === "registry-unavailable"
  ) {
    return Object.freeze({
      code: "registry-unavailable" as const,
      message: "The session registry is unavailable.",
    })
  }
  if (
    Option.isSome(failure) &&
    failure.value instanceof ContextDiscoveryError &&
    failure.value.source === "contexts-directory"
  ) {
    return Object.freeze({
      code: "contexts-unavailable" as const,
      message: "The contexts directory is unavailable.",
    })
  }
  return Object.freeze({
    code: "daemon-unavailable" as const,
    message: "The Tend daemon is unavailable.",
  })
}

export const startTendDaemon = ({
  cleanupTimeout,
  contextBuilderAdapter,
  contextsDirectory,
  daemonInstanceId = crypto.randomUUID(),
  registryPath,
  reloadInterval,
  repositoryPath,
  retryDelay = "1 second",
  sessions,
  socketPath,
}: StartTendDaemonOptions): Effect.Effect<
  TendApiServer,
  TendApiHostError,
  Scope.Scope
> =>
  Effect.gen(function* () {
    const agentCapabilities = makeAgentCapabilityManager({
      directoryPath: join(dirname(registryPath), "agent-capabilities"),
      socketPath,
    })
    const parentScope = yield* Effect.scope
    const state = yield* SubscriptionRef.make<TendDaemonState>({
      status: "starting",
    })
    const server = yield* serveTendApi({
      agentCapabilities,
      daemonInstanceId,
      socketPath,
      state: {
        current: SubscriptionRef.get(state),
        changes: state.changes,
      },
    })

    const supervise = Effect.gen(function* () {
      let firstAttempt = true
      while (true) {
        if (!firstAttempt) {
          yield* SubscriptionRef.set(state, { status: "starting" })
        }
        firstAttempt = false
        const runtimeScope = yield* Scope.make()
        const started = yield* Effect.exit(
          Scope.extend(
            startTendRuntime({
              ...(cleanupTimeout === undefined
                ? {}
                : { cleanupTimeout }),
              contextsDirectory,
              artifacts: {
                store: makeJsonArtifactStore(
                  artifactStorePathForRegistry(registryPath),
                ),
              },
              ...(contextBuilderAdapter === undefined
                ? {}
                : { contextBuilderAdapter }),
              companions: {
                conversationRoot:
                  companionConversationRootForRegistry(registryPath),
              },
              ...(reloadInterval === undefined ? {} : { reloadInterval }),
              repositoryPath,
              // The registry's directory is already the daemon's derivation
              // root — `agent-capabilities` above, the artifact store beside
              // it — so context state derives the same way rather than
              // through a new flag the remote daemon's argv contract could
              // skew against.
              stateRoot: join(dirname(registryPath), "state"),
              sessions: {
                agentCapabilities,
                ...(sessions?.archiveTimeout === undefined
                  ? {}
                  : { archiveTimeout: sessions.archiveTimeout }),
                ...(sessions?.defaultAdapterKey === undefined
                  ? {}
                  : { defaultAdapterKey: sessions.defaultAdapterKey }),
                generateId:
                  sessions?.generateId ?? (() => crypto.randomUUID()),
                ...(sessions?.programAdapter === undefined
                  ? {}
                  : { programAdapter: sessions.programAdapter }),
                ...(sessions?.programAdapters === undefined
                  ? {}
                  : { programAdapters: sessions.programAdapters }),
                ...(sessions?.reconcileInterval === undefined
                  ? {}
                  : {
                      reconcileInterval: sessions.reconcileInterval,
                    }),
                store: makeJsonSessionRegistryStore(registryPath),
                transport:
                  sessions?.transport ?? makeZellijSessionTransport(),
                ...(sessions?.transportTimeout === undefined
                  ? {}
                  : { transportTimeout: sessions.transportTimeout }),
              },
            }),
            runtimeScope,
          ),
        )

        if (Exit.isSuccess(started)) {
          yield* Scope.addFinalizer(
            parentScope,
            Scope.close(runtimeScope, Exit.succeed(undefined)),
          )
          yield* SubscriptionRef.set(state, {
            status: "ready",
            runtime: started.value,
          })
          return
        }
        yield* Scope.close(runtimeScope, started)
        if (Cause.isInterruptedOnly(started.cause)) {
          return yield* Effect.interrupt
        }
        yield* SubscriptionRef.set(state, {
          status: "unavailable",
          issue: unavailableIssue(started.cause),
        })
        yield* Effect.sleep(retryDelay)
      }
    })

    yield* supervise.pipe(Effect.forkScoped)
    return server
  })
