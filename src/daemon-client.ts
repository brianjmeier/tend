import {
  Cause,
  Deferred,
  Duration,
  Effect,
  Exit,
  Option,
  Schedule,
  Schema,
  Scope,
  Stream,
  SubscriptionRef,
} from "effect"
import { freezeJson } from "./artifact"
import type { CanvasContextPresentation, CanvasSnapshot } from "./model"
import {
  ContextBuilderSessionViewSchema,
  type ContextBuilderSessionView,
} from "./context-builder"
import {
  CanvasStreamEventSchema,
  DeliveredRpcResponseSchema,
  SessionInventoryRpcResponseSchema,
  SessionViewRpcResponseSchema,
  WireErrorSchema,
  protocolVersion,
  type CanvasStreamEvent,
} from "./protocol"
import {
  SessionOperationError,
  type SessionOperationErrorCode,
  type SessionApi,
  type SessionInventory,
  type SessionView,
  type TendToolkit,
} from "./session"

export interface TendClient {
  readonly snapshots: Stream.Stream<
    CanvasSnapshot,
    SessionOperationError
  >
  readonly startContextBuilder: () => Effect.Effect<
    ContextBuilderSessionView,
    SessionOperationError
  >
  readonly toolkit: TendToolkit
}

export type TendCanvasState =
  | {
      readonly status: "connecting"
      readonly stale: boolean
      readonly snapshot?: CanvasSnapshot
    }
  | {
      readonly status: "unavailable"
      readonly stale: true
      readonly snapshot?: CanvasSnapshot
      readonly issue: {
        readonly code:
          | "contexts-unavailable"
          | "daemon-unavailable"
          | "protocol-unavailable"
          | "registry-unavailable"
        readonly message: string
      }
    }
  | {
      readonly status: "ready"
      readonly stale: false
      readonly daemonInstanceId: string
      readonly snapshot: CanvasSnapshot
    }

export interface ManagedTendClient extends TendClient {
  readonly canvas: Stream.Stream<TendCanvasState>
}

export interface MakeTendClientOptions {
  readonly generateId?: () => string
  readonly socketPath: string
}

export interface StartTendClientOptions extends MakeTendClientOptions {
  readonly ensureDaemon?: () => Effect.Effect<void, unknown>
  readonly reconnectDelay?: Duration.DurationInput
}

const daemonUnavailable = () =>
  new SessionOperationError("daemon-unavailable")

const protocolUnavailable = () =>
  new SessionOperationError("protocol-unavailable")

const fetchFromSocket = (
  socketPath: string,
  path: string,
  init?: RequestInit,
) =>
  Effect.tryPromise({
    try: () =>
      fetch(`http://localhost${path}`, {
        ...init,
        unix: socketPath,
      }),
    catch: daemonUnavailable,
  })

/**
 * A failure a remote daemon reported, restated as a local one. The remote's own
 * sentence is dropped on purpose: the code is what crossed the wire, and the
 * sentence that goes with a code is the same on both ends by construction now.
 */
const wireFailure = (error: {
  readonly code: SessionOperationErrorCode
}) => new SessionOperationError(error.code)

const freezeSessionView = (session: SessionView): SessionView =>
  Object.freeze({
    ...session,
    ...(session.issue === undefined
      ? {}
      : { issue: Object.freeze({ ...session.issue }) }),
  })

const freezeContextBuilderSessionView = (
  session: ContextBuilderSessionView,
): ContextBuilderSessionView =>
  Object.freeze({
    id: session.id,
    name: session.name,
    attachmentId: session.attachmentId,
  })

const freezeInventory = (
  inventory: SessionInventory,
): SessionInventory =>
  Object.freeze({
    revision: inventory.revision,
    sessions: Object.freeze(
      inventory.sessions.map(freezeSessionView),
    ),
  })

const freezePresentation = (
  presentation: CanvasContextPresentation,
): CanvasContextPresentation =>
  Object.freeze({
    revision: presentation.revision,
    ...(presentation.status === undefined
      ? {}
      : {
          status: Object.freeze({
            text: presentation.status.text,
            tone: presentation.status.tone,
          }),
        }),
    // Opaque and uncapped: the context's own JSON, frozen all the way down and
    // never inspected. Only that context's own view knows what is in it.
    ...(presentation.data === undefined
      ? {}
      : { data: freezeJson(presentation.data) }),
    actions: Object.freeze(
      presentation.actions.map((action) =>
        Object.freeze({
          id: action.id,
          ...(action.label === undefined ? {} : { label: action.label }),
        }),
      ),
    ),
    // The context's own composed surface travels with its presentation; a
    // client reading the canvas sees exactly what the region renders.
    ...(presentation.document === undefined
      ? {}
      : { document: presentation.document }),
  })

const freezeSnapshot = (
  snapshot: CanvasSnapshot,
): CanvasSnapshot =>
  Object.freeze({
    revision: snapshot.revision,
    contexts: Object.freeze(
      snapshot.contexts.map((context) =>
        Object.freeze({
          ...context,
          sessions: Object.freeze(
            context.sessions.map((session) =>
              Object.freeze({
                ...session,
                ...(session.issue === undefined
                  ? {}
                  : { issue: Object.freeze({ ...session.issue }) }),
              }),
            ),
          ),
          ...(context.execution === undefined
            ? {}
            : { execution: Object.freeze({ ...context.execution }) }),
          ...(context.issue === undefined
            ? {}
            : { issue: Object.freeze({ ...context.issue }) }),
          ...(context.presentation === undefined
            ? {}
            : { presentation: freezePresentation(context.presentation) }),
        }),
      ),
    ),
  })

const makeCanvasProtocolDecoder = () => {
  let daemonInstanceId: string | undefined
  let streamId: string | undefined
  let sequence = -1
  let revision = -1
  let status: "starting" | "ready" | "unavailable" | undefined

  return (
    input: unknown,
  ): Effect.Effect<
    CanvasStreamEvent,
    SessionOperationError
  > =>
    Schema.decodeUnknown(CanvasStreamEventSchema)(input, {
      onExcessProperty: "error",
    }).pipe(
      Effect.mapError(() => protocolUnavailable()),
      Effect.flatMap((event): Effect.Effect<
        CanvasStreamEvent,
        SessionOperationError
      > => {
        if (event.type === "hello") {
          if (
            daemonInstanceId !== undefined ||
            event.sequence !== 0
          ) {
            return Effect.fail(protocolUnavailable())
          }
          daemonInstanceId = event.daemonInstanceId
          streamId = event.streamId
          sequence = 0
          return Effect.succeed<CanvasStreamEvent>(event)
        }
        if (event.type === "status") {
          if (
            daemonInstanceId === undefined ||
            event.daemonInstanceId !== daemonInstanceId ||
            event.streamId !== streamId ||
            event.sequence !== sequence + 1
          ) {
            return Effect.fail(protocolUnavailable())
          }
          sequence = event.sequence
          status = event.status
          return Effect.succeed<CanvasStreamEvent>(event)
        }
        if (
          daemonInstanceId === undefined ||
          event.daemonInstanceId !== daemonInstanceId ||
          event.streamId !== streamId ||
          event.sequence !== sequence + 1 ||
          status !== "ready" ||
          event.snapshot.revision <= revision
        ) {
          return Effect.fail(protocolUnavailable())
        }
        sequence = event.sequence
        revision = event.snapshot.revision
        return Effect.succeed<CanvasStreamEvent>({
          ...event,
          snapshot: freezeSnapshot(event.snapshot as CanvasSnapshot),
        })
      }),
    )
}

export const makeCanvasEventDecoder = () => {
  const decode = makeCanvasProtocolDecoder()
  return (input: unknown) =>
    decode(input).pipe(
      Effect.map((event) =>
        event.type === "snapshot"
          ? Option.some(event.snapshot as CanvasSnapshot)
          : Option.none<CanvasSnapshot>(),
      ),
    )
}

const ContextBuilderSessionViewRpcResponseSchema = Schema.Union(
  Schema.Struct({
    protocolVersion: Schema.Literal(protocolVersion),
    ok: Schema.Literal(true),
    result: ContextBuilderSessionViewSchema,
  }),
  Schema.Struct({
    protocolVersion: Schema.Literal(protocolVersion),
    ok: Schema.Literal(false),
    error: WireErrorSchema,
  }),
)

export const decodeContextBuilderSessionResponse = (input: unknown) =>
  Schema.decodeUnknown(ContextBuilderSessionViewRpcResponseSchema)(input, {
    onExcessProperty: "error",
  }).pipe(
    Effect.mapError(protocolUnavailable),
    Effect.flatMap((response) =>
      response.ok
        ? Effect.succeed(
            freezeContextBuilderSessionView(response.result),
          )
        : Effect.fail(wireFailure(response.error)),
    ),
  )

const decodeSessionViewResponse = (input: unknown) =>
  Schema.decodeUnknown(SessionViewRpcResponseSchema)(input, {
    onExcessProperty: "error",
  }).pipe(
    Effect.mapError(protocolUnavailable),
    Effect.flatMap((response) =>
      response.ok
        ? Effect.succeed(
            freezeSessionView(response.result as SessionView),
          )
        : Effect.fail(wireFailure(response.error)),
    ),
  )

const decodeDeliveredResponse = (input: unknown) =>
  Schema.decodeUnknown(DeliveredRpcResponseSchema)(input, {
    onExcessProperty: "error",
  }).pipe(
    Effect.mapError(protocolUnavailable),
    Effect.flatMap((response) =>
      response.ok
        ? Effect.void
        : Effect.fail(wireFailure(response.error)),
    ),
  )

const decodeSessionInventoryResponse = (input: unknown) =>
  Schema.decodeUnknown(SessionInventoryRpcResponseSchema)(input, {
    onExcessProperty: "error",
  }).pipe(
    Effect.mapError(protocolUnavailable),
    Effect.flatMap((response) =>
      response.ok
        ? Effect.succeed(
            freezeInventory(response.result as SessionInventory),
          )
        : Effect.fail(wireFailure(response.error)),
    ),
  )

const readJson = (response: Response) =>
  Effect.tryPromise({
    try: () => response.json() as Promise<unknown>,
    catch: protocolUnavailable,
  })

const postSession = (
  socketPath: string,
  path: string,
  input: unknown,
  retryTransport = false,
) =>
  (retryTransport
    ? fetchFromSocket(socketPath, path, {
        body: JSON.stringify(input),
        headers: { "content-type": "application/json" },
        method: "POST",
      }).pipe(Effect.retry(Schedule.recurs(1)))
    : fetchFromSocket(socketPath, path, {
        body: JSON.stringify(input),
        headers: { "content-type": "application/json" },
        method: "POST",
      })
  ).pipe(
    Effect.flatMap(readJson),
    Effect.flatMap(decodeSessionViewResponse),
  )

const postContextBuilder = (socketPath: string) =>
  fetchFromSocket(socketPath, "/v1/context-builder/start", {
    method: "POST",
  }).pipe(
    Effect.retry(Schedule.recurs(1)),
    Effect.flatMap(readJson),
    Effect.flatMap(decodeContextBuilderSessionResponse),
  )

const readNdjson = async function* (
  body: ReadableStream<Uint8Array>,
): AsyncGenerator<unknown> {
  const reader = body.getReader()
  const decoder = new TextDecoder()
  let buffered = ""
  try {
    while (true) {
      const next = await reader.read()
      if (next.done) {
        buffered += decoder.decode()
        break
      }
      buffered += decoder.decode(next.value, { stream: true })
      if (buffered.length > 1024 * 1024) {
        throw new Error("protocol line is too large")
      }
      let newline = buffered.indexOf("\n")
      while (newline >= 0) {
        const line = buffered.slice(0, newline)
        buffered = buffered.slice(newline + 1)
        if (line.length === 0) {
          throw new Error("protocol line is empty")
        }
        yield JSON.parse(line) as unknown
        newline = buffered.indexOf("\n")
      }
    }
    if (buffered.length > 0) {
      throw new Error("protocol record is incomplete")
    }
  } finally {
    await reader.cancel().catch(() => undefined)
    reader.releaseLock()
  }
}

const canvasEvents = (
  socketPath: string,
): Stream.Stream<CanvasStreamEvent, SessionOperationError> =>
  Stream.unwrap(
    fetchFromSocket(socketPath, "/v1/canvas/stream").pipe(
      Effect.flatMap((response) =>
        response.ok && response.body !== null
          ? Effect.succeed(response.body)
          : Effect.fail(daemonUnavailable()),
      ),
      Effect.map((body) => {
        const decodeEvent = makeCanvasProtocolDecoder()

        return Stream.fromAsyncIterable(
          readNdjson(body),
          protocolUnavailable,
        ).pipe(Stream.mapEffect(decodeEvent))
      }),
    ),
  )

const canvasSnapshots = (
  socketPath: string,
): Stream.Stream<CanvasSnapshot, SessionOperationError> =>
  canvasEvents(socketPath).pipe(
    Stream.filterMap((event) =>
      event.type === "snapshot"
        ? Option.some(event.snapshot as CanvasSnapshot)
        : Option.none(),
    ),
  )

export const makeTendClient = ({
  generateId = () => crypto.randomUUID(),
  socketPath,
}: MakeTendClientOptions): TendClient => {
  const sessions: SessionApi = {
    archive: (input) =>
      postSession(socketPath, "/v1/sessions/archive", input),
    create: (input) => {
      const retrySafeInput =
        input.id === undefined
          ? { ...input, id: generateId() }
          : input
      return postSession(
        socketPath,
        "/v1/sessions/create",
        retrySafeInput,
        true,
      )
    },
    inspect: () =>
      fetchFromSocket(socketPath, "/v1/sessions").pipe(
        Effect.flatMap(readJson),
        Effect.flatMap(decodeSessionInventoryResponse),
      ),
    restore: (input) =>
      postSession(socketPath, "/v1/sessions/restore", input),
    revive: (input) =>
      postSession(socketPath, "/v1/sessions/revive", input),
    sendInput: (input) =>
      fetchFromSocket(socketPath, "/v1/sessions/input", {
        body: JSON.stringify(input),
        headers: { "content-type": "application/json" },
        method: "POST",
      }).pipe(
        Effect.flatMap(readJson),
        Effect.flatMap(decodeDeliveredResponse),
      ),
    setDisplayName: (input) =>
      postSession(socketPath, "/v1/sessions/display-name", input),
    transfer: (input) =>
      postSession(socketPath, "/v1/sessions/transfer", input),
  }

  return {
    snapshots: canvasSnapshots(socketPath),
    startContextBuilder: () => postContextBuilder(socketPath),
    toolkit: { sessions },
  }
}

const connectingState = (
  snapshot: CanvasSnapshot | undefined,
): TendCanvasState =>
  Object.freeze({
    status: "connecting" as const,
    stale: snapshot !== undefined,
    ...(snapshot === undefined ? {} : { snapshot }),
  })

const unavailableState = (
  snapshot: CanvasSnapshot | undefined,
  error: SessionOperationError,
): TendCanvasState =>
  Object.freeze({
    status: "unavailable" as const,
    stale: true as const,
    ...(snapshot === undefined ? {} : { snapshot }),
    issue: Object.freeze({
      code:
        error.code === "protocol-unavailable"
          ? "protocol-unavailable" as const
          : "daemon-unavailable" as const,
      message:
        error.code === "protocol-unavailable"
          ? "The Tend protocol is unavailable."
          : "The Tend daemon is unavailable.",
    }),
  })

export const startTendClient = ({
  ensureDaemon,
  reconnectDelay = "100 millis",
  ...options
}: StartTendClientOptions): Effect.Effect<
  ManagedTendClient,
  never,
  Scope.Scope
> =>
  Effect.gen(function* () {
    const clientScope = yield* Effect.scope
    const client = makeTendClient(options)
    const canvas = yield* SubscriptionRef.make<TendCanvasState>(
      connectingState(undefined),
    )
    let retainedSnapshot: CanvasSnapshot | undefined
    let daemonInstanceId: string | undefined
    let connectionDaemonInstanceId: string | undefined
    let lastRevision = -1
    const retiredDaemonInstanceIds = new Set<string>()
    const ensureSemaphore = yield* Effect.makeSemaphore(1)
    let ensuring:
      | Deferred.Deferred<void, SessionOperationError>
      | undefined

    const ensure =
      ensureDaemon === undefined
        ? Effect.void
        : ensureSemaphore.withPermits(1)(
            Effect.gen(function* () {
              if (ensuring !== undefined) {
                return ensuring
              }
              const deferred = yield* Deferred.make<
                void,
                SessionOperationError
              >()
              ensuring = deferred
              yield* Effect.forkIn(
                ensureDaemon().pipe(
                  Effect.mapError(() => daemonUnavailable()),
                  Effect.exit,
                  Effect.tap((exit) => Deferred.done(deferred, exit)),
                  Effect.ensuring(
                    ensureSemaphore.withPermits(1)(
                      Effect.sync(() => {
                        if (ensuring === deferred) {
                          ensuring = undefined
                        }
                      }),
                    ),
                  ),
                ),
                clientScope,
              )
              return deferred
            }).pipe(Effect.flatMap(Deferred.await)),
          )

    const recoverable = <A>(
      attempt: Effect.Effect<A, SessionOperationError>,
      retry: boolean,
    ): Effect.Effect<A, SessionOperationError> =>
      attempt.pipe(
        Effect.catchAll((error) =>
          error.code !== "daemon-unavailable"
            ? Effect.fail(error)
            : ensure.pipe(
                Effect.zipRight(
                  retry ? attempt : Effect.fail(error),
                ),
              ),
        ),
      )

    const managedSessions: SessionApi = {
      archive: (input) =>
        recoverable(client.toolkit.sessions.archive(input), false),
      create: (input) => {
        const retrySafeInput =
          input.id === undefined
            ? {
                ...input,
                id: options.generateId?.() ?? crypto.randomUUID(),
              }
            : input
        return recoverable(
          client.toolkit.sessions.create(retrySafeInput),
          true,
        )
      },
      inspect: () =>
        recoverable(client.toolkit.sessions.inspect(), true),
      restore: (input) =>
        recoverable(client.toolkit.sessions.restore(input), false),
      revive: (input) =>
        recoverable(client.toolkit.sessions.revive(input), false),
      sendInput: (input) =>
        recoverable(client.toolkit.sessions.sendInput(input), false),
      setDisplayName: (input) =>
        recoverable(
          client.toolkit.sessions.setDisplayName(input),
          false,
        ),
      transfer: (input) =>
        recoverable(client.toolkit.sessions.transfer(input), false),
    }

    const supervise = Effect.gen(function* () {
      while (true) {
        connectionDaemonInstanceId = undefined
        yield* SubscriptionRef.set(
          canvas,
          connectingState(retainedSnapshot),
        )
        const connected = yield* canvasEvents(options.socketPath).pipe(
          Stream.runForEach((event) =>
            Effect.gen(function* () {
              if (event.type === "hello") {
                connectionDaemonInstanceId = event.daemonInstanceId
                if (event.daemonInstanceId !== daemonInstanceId) {
                  if (
                    retiredDaemonInstanceIds.has(
                      event.daemonInstanceId,
                    )
                  ) {
                    return yield* Effect.fail(protocolUnavailable())
                  }
                  if (daemonInstanceId !== undefined) {
                    retiredDaemonInstanceIds.add(daemonInstanceId)
                  }
                  daemonInstanceId = event.daemonInstanceId
                  lastRevision = -1
                }
                return
              }
              if (event.type === "status") {
                if (event.status === "unavailable") {
                  yield* SubscriptionRef.set(
                    canvas,
                    Object.freeze({
                      status: "unavailable" as const,
                      stale: true as const,
                      ...(retainedSnapshot === undefined
                        ? {}
                        : { snapshot: retainedSnapshot }),
                      issue: Object.freeze({ ...event.issue }),
                    }),
                  )
                } else {
                  yield* SubscriptionRef.set(
                    canvas,
                    connectingState(retainedSnapshot),
                  )
                }
                return
              }
              if (
                connectionDaemonInstanceId === undefined ||
                event.daemonInstanceId !==
                  connectionDaemonInstanceId ||
                event.daemonInstanceId !== daemonInstanceId ||
                event.snapshot.revision < lastRevision
              ) {
                return yield* Effect.fail(protocolUnavailable())
              }
              lastRevision = event.snapshot.revision
              retainedSnapshot = event.snapshot as CanvasSnapshot
              yield* SubscriptionRef.set(
                canvas,
                Object.freeze({
                  status: "ready" as const,
                  stale: false as const,
                  daemonInstanceId: event.daemonInstanceId,
                  snapshot: retainedSnapshot,
                }),
              )
            }),
          ),
          Effect.exit,
        )

        const connectionError = Exit.isFailure(connected)
          ? Option.getOrElse(
              Cause.failureOption(connected.cause),
              protocolUnavailable,
            )
          : daemonUnavailable()
        yield* SubscriptionRef.set(
          canvas,
          unavailableState(retainedSnapshot, connectionError),
        )
        if (connectionError.code === "daemon-unavailable") {
          yield* ensure.pipe(Effect.catchAll(() => Effect.void))
        }
        yield* Effect.sleep(reconnectDelay)
      }
    })

    yield* supervise.pipe(Effect.forkScoped)

    return {
      canvas: canvas.changes,
      snapshots: canvas.changes.pipe(
        Stream.filterMap((state) =>
          state.status === "ready"
            ? Option.some(state.snapshot)
            : Option.none(),
        ),
      ),
      startContextBuilder: () =>
        recoverable(client.startContextBuilder(), true),
      toolkit: { sessions: managedSessions },
    }
  })
