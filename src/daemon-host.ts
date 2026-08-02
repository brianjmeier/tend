import {
  chmod,
  lstat,
  mkdir,
  open,
  readFile,
  unlink,
} from "node:fs/promises"
import { createConnection } from "node:net"
import { dirname } from "node:path"
import {
  Cause,
  Effect,
  Exit,
  Fiber,
  Option,
  Runtime,
  Schema,
  Stream,
} from "effect"
import type { TendDaemonStateSource } from "./daemon-state"
import type { AgentCapabilityManager, AgentGrant } from "./agent-bridge"
import {
  AgentArtifactCommandSchema,
  ArtifactError,
  ArtifactIdSchema,
  ArtifactComponentIdSchema,
  ArtifactInteractionSchema,
  boundedInteractionData,
  type ArtifactInteraction,
  type ArtifactJsonValue,
} from "./artifact"
import { maximumCanvasMarksPerHandBack } from "./board"
import { ContextCommandError } from "./context-command"
import {
  CONTEXT_ROUTE_ERROR_WIRE_MESSAGES,
  type ContextRouteErrorCode,
  TEND_BUILD_ID,
} from "./wire-vocabulary"
import {
  ContextIdSchema,
  CreateSessionInputSchema,
  SendSessionInputSchema,
  SessionAgentStatusSchema,
  SessionActivitySchema,
  SessionDisplayNameSchema,
  SessionIdSchema,
  SessionMutationInputSchema,
  SessionOperationError,
  SetSessionDisplayNameInputSchema,
  TransferSessionInputSchema,
} from "./session"
import {
  AgentOrchestrationError,
  ContextBoardError,
  ContextPresentationActionError,
  ContextViewError,
  type AgentArtifactRequest,
  type TendRuntime,
} from "./runtime"
import { encodeNdjson, protocolVersion } from "./protocol"

export interface ServeTendApiOptions {
  readonly agentCapabilities?: AgentCapabilityManager
  readonly daemonInstanceId: string
  readonly runtime?: TendRuntime
  readonly socketPath: string
  readonly state?: TendDaemonStateSource
}

export interface TendApiServer {
  readonly daemonInstanceId: string
  readonly socketPath: string
}

export class TendApiHostError {
  readonly _tag = "TendApiHostError"
  readonly message = "The Tend daemon is unavailable."
}

interface OwnedNode {
  readonly dev: number
  readonly ino: number
}

const errorCode = (error: unknown): string | undefined =>
  typeof error === "object" &&
  error !== null &&
  "code" in error &&
  typeof error.code === "string"
    ? error.code
    : undefined

const processIsAlive = (pid: number): boolean => {
  try {
    process.kill(pid, 0)
    return true
  } catch (error) {
    return errorCode(error) !== "ESRCH"
  }
}

const ownedNode = async (path: string): Promise<OwnedNode> => {
  const metadata = await lstat(path)
  return { dev: metadata.dev, ino: metadata.ino }
}

const unlinkIfOwned = async (
  path: string,
  expected: OwnedNode,
): Promise<void> => {
  try {
    const current = await lstat(path)
    if (current.dev === expected.dev && current.ino === expected.ino) {
      await unlink(path)
    }
  } catch {
    // The node is already gone or no longer ours.
  }
}

const currentUid = (): number => process.getuid?.() ?? -1

const lockDocument = (input: unknown): { pid: number; uid: number } | undefined => {
  if (
    typeof input !== "object" ||
    input === null ||
    Array.isArray(input) ||
    Object.keys(input).sort().join(",") !== "pid,uid,version"
  ) {
    return undefined
  }
  const candidate = input as Record<string, unknown>
  return candidate.version === 1 &&
    Number.isSafeInteger(candidate.pid) &&
    (candidate.pid as number) > 0 &&
    Number.isSafeInteger(candidate.uid) &&
    (candidate.uid as number) >= 0
    ? { pid: candidate.pid as number, uid: candidate.uid as number }
    : undefined
}

const claimDaemonLock = async (path: string): Promise<OwnedNode> => {
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const handle = await open(path, "wx", 0o600)
      try {
        await handle.writeFile(
          `${JSON.stringify({
            version: 1,
            pid: process.pid,
            uid: currentUid(),
          })}\n`,
        )
        await handle.sync()
      } finally {
        await handle.close()
      }
      return await ownedNode(path)
    } catch (error) {
      if (errorCode(error) !== "EEXIST") {
        throw error
      }
      const metadata = await lstat(path)
      if (!metadata.isFile() || metadata.uid !== currentUid()) {
        throw error
      }
      const document = lockDocument(
        JSON.parse(await readFile(path, "utf8")) as unknown,
      )
      if (
        document === undefined ||
        document.uid !== currentUid() ||
        processIsAlive(document.pid)
      ) {
        throw error
      }
      await unlink(path)
    }
  }
  throw new Error("daemon lock is unavailable")
}

const probeSocket = (
  socketPath: string,
): Promise<"connectable" | "refused" | "ambiguous"> =>
  new Promise((resolve) => {
    const socket = createConnection({ path: socketPath })
    let settled = false
    const finish = (
      outcome: "connectable" | "refused" | "ambiguous",
    ) => {
      if (settled) {
        return
      }
      settled = true
      socket.destroy()
      resolve(outcome)
    }
    socket.once("connect", () => finish("connectable"))
    socket.once("error", (error) =>
      finish(
        errorCode(error) === "ECONNREFUSED" ||
          errorCode(error) === "ENOENT"
          ? "refused"
          : "ambiguous",
      ),
    )
    socket.setTimeout(250, () => finish("ambiguous"))
  })

const prepareSocketPath = async (socketPath: string): Promise<void> => {
  let metadata: Awaited<ReturnType<typeof lstat>>
  try {
    metadata = await lstat(socketPath)
  } catch (error) {
    if (errorCode(error) === "ENOENT") {
      return
    }
    throw error
  }
  if (!metadata.isSocket() || metadata.uid !== currentUid()) {
    throw new Error("socket path is not reclaimable")
  }
  const probe = await probeSocket(socketPath)
  if (probe !== "refused") {
    throw new Error("socket path is occupied")
  }
  await unlink(socketPath)
}

const jsonHeaders = {
  "content-type": "application/json; charset=utf-8",
}

const rpcSuccess = (result: unknown) =>
  Response.json(
    { protocolVersion, ok: true, result },
    { headers: jsonHeaders },
  )

interface RpcError {
  readonly code: string
  readonly message: string
}

const rpcFailure = (error: RpcError, status = 400) =>
  Response.json(
    {
      protocolVersion,
      ok: false,
      error: { code: error.code, message: error.message },
    },
    { headers: jsonHeaders, status },
  )

const safeProtocolFailure = () =>
  new SessionOperationError("protocol-unavailable")

/**
 * A context route's own answer to a caller. The routes admit less than the
 * runtime knows — a context that is gone and an action that no longer exists
 * are the same answer from out here — so these codes are the route's, and the
 * sentence for each comes from the shared wire vocabulary the renderer checks
 * against.
 */
const contextRouteFailure = (code: ContextRouteErrorCode): RpcError => ({
  code,
  message: CONTEXT_ROUTE_ERROR_WIRE_MESSAGES[code],
})

const isNormalizedOpaqueIdentity = (
  value: string,
  maximumLength: number,
): boolean =>
  value.length > 0 &&
  value.length <= maximumLength &&
  value.trim() === value &&
  !value.includes("\0")

const decodeContextActionPath = (
  pathname: string,
): { readonly contextId: string; readonly actionId: string } | undefined => {
  const match = /^\/v1\/contexts\/([^/]+)\/actions\/([^/]+)$/.exec(pathname)
  if (match === null) return undefined
  try {
    const contextId = decodeURIComponent(match[1]!)
    const actionId = decodeURIComponent(match[2]!)
    return isNormalizedOpaqueIdentity(contextId, 256) &&
      isNormalizedOpaqueIdentity(actionId, 64)
      ? { contextId, actionId }
      : undefined
  } catch {
    return undefined
  }
}

/**
 * A context action may carry the bound input values of the surface that
 * dispatched it. The body stays optional — every caller written before this
 * posts nothing at all — and an empty body means "no data". Anything present is
 * bounded exactly like artifact interaction data before it reaches trusted
 * context code.
 */
const invalidContextActionData = Symbol("invalid-context-action-data")

const decodeContextActionData = async (
  request: Request,
): Promise<
  | Readonly<Record<string, ArtifactJsonValue>>
  | undefined
  | typeof invalidContextActionData
> => {
  let body: string
  try {
    body = await request.text()
  } catch {
    return invalidContextActionData
  }
  if (body.length === 0) return undefined
  let parsed: unknown
  try {
    parsed = JSON.parse(body)
  } catch {
    return invalidContextActionData
  }
  if (
    typeof parsed !== "object" ||
    parsed === null ||
    Array.isArray(parsed) ||
    Object.keys(parsed).some((key) => key !== "data")
  ) {
    return invalidContextActionData
  }
  const data = (parsed as { readonly data?: unknown }).data
  if (data === undefined) return undefined
  return boundedInteractionData(data) ?? invalidContextActionData
}

const decodeAgentCommandPath = (
  pathname: string,
): { readonly contextId: string; readonly commandId: string } | undefined => {
  const match =
    /^\/v1\/agent\/contexts\/([^/]+)\/commands\/([^/]+)$/.exec(pathname)
  if (match === null) return undefined
  try {
    const contextId = decodeURIComponent(match[1]!)
    const commandId = decodeURIComponent(match[2]!)
    return isNormalizedOpaqueIdentity(contextId, 256) &&
      isNormalizedOpaqueIdentity(commandId, 64)
      ? { contextId, commandId }
      : undefined
  } catch {
    return undefined
  }
}

const decodeAgentCommandListPath = (
  pathname: string,
): string | undefined => {
  const match = /^\/v1\/agent\/contexts\/([^/]+)\/commands$/.exec(pathname)
  if (match === null) return undefined
  try {
    const contextId = decodeURIComponent(match[1]!)
    return isNormalizedOpaqueIdentity(contextId, 256) ? contextId : undefined
  } catch {
    return undefined
  }
}

const decodeContextBoardPath = (pathname: string): string | undefined => {
  const match = /^\/v1\/contexts\/([^/]+)\/board$/.exec(pathname)
  if (match === null) return undefined
  try {
    const contextId = decodeURIComponent(match[1]!)
    return isNormalizedOpaqueIdentity(contextId, 256) ? contextId : undefined
  } catch {
    return undefined
  }
}

const decodeContextViewPath = (pathname: string): string | undefined => {
  const match = /^\/v1\/contexts\/([^/]+)\/view$/.exec(pathname)
  if (match === null) return undefined
  try {
    const contextId = decodeURIComponent(match[1]!)
    return isNormalizedOpaqueIdentity(contextId, 256) ? contextId : undefined
  } catch {
    return undefined
  }
}

const decodeSessionArtifactPath = (pathname: string): string | undefined => {
  const match = /^\/v1\/sessions\/([^/]+)\/artifacts$/.exec(pathname)
  if (match === null) return undefined
  try {
    const sessionId = decodeURIComponent(match[1]!)
    return Schema.is(SessionIdSchema)(sessionId) ? sessionId : undefined
  } catch {
    return undefined
  }
}

const decodeSessionArtifactInteractionPath = (
  pathname: string,
): string | undefined => {
  const match = /^\/v1\/sessions\/([^/]+)\/artifacts\/interactions$/.exec(
    pathname,
  )
  if (match === null) return undefined
  try {
    const sessionId = decodeURIComponent(match[1]!)
    return Schema.is(SessionIdSchema)(sessionId) ? sessionId : undefined
  } catch {
    return undefined
  }
}

const decodeSessionArtifactMarksPath = (
  pathname: string,
): string | undefined => {
  const match = /^\/v1\/sessions\/([^/]+)\/artifacts\/marks$/.exec(pathname)
  if (match === null) return undefined
  try {
    const sessionId = decodeURIComponent(match[1]!)
    return Schema.is(SessionIdSchema)(sessionId) ? sessionId : undefined
  } catch {
    return undefined
  }
}

// The user's drawn marks for one canvas, from the surface they were drawn on.
// The wire admits shape and bounds only; the runtime owns the element grammar,
// the revision gate, and the merge — the same discipline interactions follow.
const ArtifactCanvasMarksRequestSchema = Schema.Struct({
  artifactId: ArtifactIdSchema,
  artifactRevision: Schema.Number.pipe(
    Schema.filter(
      (value) => Number.isSafeInteger(value) && value > 0,
      { message: () => "must be a positive safe integer" },
    ),
  ),
  componentId: ArtifactComponentIdSchema,
  actionId: Schema.String.pipe(
    Schema.filter(
      (value) =>
        value.length > 0 &&
        value.length <= 64 &&
        /^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(value),
      { message: () => "must be a safe action identity" },
    ),
  ),
  add: Schema.Array(Schema.Unknown).pipe(
    Schema.filter(
      (value) => value.length <= maximumCanvasMarksPerHandBack,
      { message: () => "carries too many new elements" },
    ),
  ),
  removeIndexes: Schema.Array(
    Schema.Number.pipe(
      Schema.filter(
        (value) => Number.isSafeInteger(value) && value >= 0,
        { message: () => "must be a non-negative index" },
      ),
    ),
  ).pipe(
    Schema.filter(
      (value) => value.length <= 512,
      { message: () => "erases too many elements" },
    ),
  ),
})

const AgentCommandRequestSchema = Schema.Struct({
  input: Schema.Unknown,
  invocationId: Schema.String.pipe(
    Schema.filter(
      (value) => isNormalizedOpaqueIdentity(value, 128),
      { message: () => "must be a safe bounded invocation identity" },
    ),
  ),
})

const agentInputEncoder = new TextEncoder()
// Leaves room inside the session API's 4 KiB limit for Tend's attribution
// prefix and the maximum 256-character caller identity.
const maximumAgentInputBytes = 3_000
const AgentInputTextSchema = Schema.String.pipe(
  Schema.filter(
    (value) =>
      value.length > 0 &&
      agentInputEncoder.encode(value).byteLength <=
        maximumAgentInputBytes &&
      !/[\u0000-\u001f\u007f\u0085\u2028\u2029]/.test(value),
    { message: () => "must be bounded single-line text" },
  ),
)

const AgentManageSessionRequestSchema = Schema.Union(
  Schema.Struct({
    action: Schema.Literal("send-input"),
    targetSessionId: SessionIdSchema,
    input: AgentInputTextSchema,
  }),
  Schema.Struct({
    action: Schema.Literal("transfer"),
    targetSessionId: SessionIdSchema,
    toContextId: ContextIdSchema,
  }),
  Schema.Struct({
    action: Schema.Literal("archive"),
    targetSessionId: SessionIdSchema,
  }),
  Schema.Struct({
    action: Schema.Literal("set-display-name"),
    targetSessionId: SessionIdSchema,
    displayName: Schema.Union(SessionDisplayNameSchema, Schema.Null),
  }),
  Schema.Struct({
    action: Schema.Literal("set-status"),
    status: Schema.Union(SessionAgentStatusSchema, Schema.Null),
  }),
)

const AgentActivityRequestSchema = Schema.Struct({
  activity: SessionActivitySchema,
})

const decodeRequest = <A, I, R>(
  request: Request,
  schema: Schema.Schema<A, I, R>,
) =>
  Effect.tryPromise({
    try: () => request.json() as Promise<unknown>,
    catch: () =>
      new SessionOperationError("invalid-session-input"),
  }).pipe(
    Effect.flatMap((input) =>
      Schema.decodeUnknown(schema)(input, {
        onExcessProperty: "error",
      }).pipe(
        Effect.mapError(
          () =>
            new SessionOperationError("invalid-session-input"),
        ),
      ),
    ),
  )

const closeController = (
  controller: ReadableStreamDefaultController<Uint8Array>,
) => {
  try {
    controller.close()
  } catch {
    // The HTTP client may already have detached.
  }
}

export const serveTendApi = ({
  agentCapabilities,
  daemonInstanceId,
  runtime,
  socketPath,
  state,
}: ServeTendApiOptions): Effect.Effect<
  TendApiServer,
  TendApiHostError,
  import("effect").Scope.Scope
> =>
  Effect.gen(function* () {
    const stateSource: TendDaemonStateSource =
      state ?? {
        current: Effect.succeed({
          status: "ready" as const,
          runtime: runtime!,
        }),
        changes: Stream.succeed({
          status: "ready" as const,
          runtime: runtime!,
        }),
      }
    if (runtime === undefined && state === undefined) {
      return yield* Effect.fail(new TendApiHostError())
    }
    const effectRuntime = yield* Effect.runtime<never>()
    const runPromiseExit = Runtime.runPromiseExit(effectRuntime)
    const runFork = Runtime.runFork(effectRuntime)
    const streamFibers = new Set<Fiber.RuntimeFiber<void, unknown>>()

    const execute = async <A>(
      operation: Effect.Effect<A, SessionOperationError>,
    ): Promise<Response> => {
      const result = await runPromiseExit(operation)
      if (Exit.isSuccess(result)) {
        return rpcSuccess(result.value)
      }
      const failure = Cause.failureOption(result.cause)
      return rpcFailure(
        Option.isSome(failure) &&
          failure.value instanceof SessionOperationError
          ? failure.value
          : safeProtocolFailure(),
        503,
      )
    }

    const executeContextAction = async (
      operation: Effect.Effect<void, ContextPresentationActionError>,
    ): Promise<Response> => {
      const result = await runPromiseExit(operation)
      if (Exit.isSuccess(result)) {
        return rpcSuccess({ ok: true })
      }
      const failure = Cause.failureOption(result.cause)
      if (
        Option.isSome(failure) &&
        failure.value instanceof ContextPresentationActionError
      ) {
        const unavailable =
          failure.value.code === "context-unavailable" ||
          failure.value.code === "context-action-unavailable"
        return rpcFailure(
          contextRouteFailure(
            unavailable
              ? "context-action-unavailable"
              : "context-action-failed",
          ),
          unavailable ? 400 : 503,
        )
      }
      return rpcFailure(safeProtocolFailure(), 503)
    }

    /**
     * A session's own agent holds every grant; a companion holds a narrower
     * one. `control` is the default on purpose: a route that says nothing
     * about what it needs is a route only the session itself may call.
     */
    const authenticateAgent = async (
      request: Request,
      grant: AgentGrant = "control",
    ): Promise<string | undefined> => {
      if (agentCapabilities === undefined) return undefined
      const authorization = request.headers.get("authorization")
      if (
        authorization === null ||
        !authorization.startsWith("Bearer ") ||
        authorization.length > 512
      ) {
        return undefined
      }
      const resolved = await runPromiseExit(
        agentCapabilities.resolveCaller(authorization.slice(7)),
      )
      return Exit.isSuccess(resolved) && resolved.value.grants.has(grant)
        ? resolved.value.sessionId
        : undefined
    }

    const agentUnauthorized = () =>
      rpcFailure(
        {
          code: "agent-unauthorized",
          message: "The Tend agent capability is unavailable.",
        },
        401,
      )

    const executeAgent = async (
      operation: Effect.Effect<
        unknown,
        | AgentOrchestrationError
        | ArtifactError
        | ContextCommandError
        | SessionOperationError
      >,
    ): Promise<Response> => {
      const result = await runPromiseExit(operation)
      if (Exit.isSuccess(result)) return rpcSuccess(result.value)
      const failure = Cause.failureOption(result.cause)
      if (Option.isSome(failure)) {
        if (failure.value instanceof AgentOrchestrationError) {
          return failure.value.code === "agent-session-unavailable"
            ? agentUnauthorized()
            : rpcFailure(failure.value, 400)
        }
        if (failure.value instanceof ArtifactError) {
          const conflict =
            failure.value.code === "artifact-already-exists" ||
            failure.value.code === "artifact-revision-conflict"
          const unavailable =
            failure.value.code === "artifact-store-unavailable"
          return rpcFailure(
            failure.value,
            unavailable ? 503 : conflict ? 409 : 400,
          )
        }
        if (failure.value instanceof ContextCommandError) {
          return rpcFailure(
            failure.value,
            failure.value.code === "context-command-failed" ||
              failure.value.code === "context-command-output-invalid"
              ? 503
              : 400,
          )
        }
        if (failure.value instanceof SessionOperationError) {
          return rpcFailure(
            failure.value,
            failure.value.code === "invalid-session-input" ||
              failure.value.code === "context-unavailable" ||
              failure.value.code === "session-not-found" ||
              failure.value.code === "session-revive-unavailable"
              ? 400
              : 503,
          )
        }
      }
      return rpcFailure(safeProtocolFailure(), 503)
    }

    const makeCanvasStream = (): ReadableStream<Uint8Array> => {
      let streamFiber: Fiber.RuntimeFiber<void, unknown> | undefined
      let sequence = 0
      const streamId = crypto.randomUUID()

      return new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(
            encodeNdjson({
              protocolVersion,
              type: "hello",
              daemonInstanceId,
              streamId,
              buildId: TEND_BUILD_ID,
              sequence,
            }),
          )
          const streaming = stateSource.changes.pipe(
            Stream.flatMap(
              (daemonState) => {
                const status = Stream.succeed(
                  daemonState.status === "unavailable"
                    ? {
                        protocolVersion,
                        type: "status" as const,
                        daemonInstanceId,
                        streamId,
                        status: daemonState.status,
                        issue: daemonState.issue,
                      }
                    : {
                        protocolVersion,
                        type: "status" as const,
                        daemonInstanceId,
                        streamId,
                        status: daemonState.status,
                      },
                )
                return daemonState.status === "ready"
                  ? Stream.concat(
                      status,
                      daemonState.runtime.snapshots.pipe(
                        Stream.map((snapshot) => ({
                          protocolVersion,
                          type: "snapshot" as const,
                          daemonInstanceId,
                          streamId,
                          snapshot,
                        })),
                      ),
                    )
                  : status
              },
              { concurrency: "unbounded", switch: true },
            ),
            Stream.runForEach((event) =>
              Effect.sync(() => {
                sequence += 1
                controller.enqueue(
                  encodeNdjson({
                    ...event,
                    sequence,
                  }),
                )
              }),
            ),
            Effect.ensuring(
              Effect.sync(() => {
                if (streamFiber !== undefined) {
                  streamFibers.delete(streamFiber)
                }
                closeController(controller)
              }),
            ),
          )
          streamFiber = runFork(streaming)
          streamFibers.add(streamFiber)
        },
        cancel() {
          if (streamFiber !== undefined) {
            runFork(Fiber.interrupt(streamFiber).pipe(Effect.asVoid))
          }
        },
      })
    }

    yield* Effect.tryPromise({
      try: async () => {
        const directory = dirname(socketPath)
        await mkdir(directory, { recursive: true, mode: 0o700 })
        await chmod(directory, 0o700)
      },
      catch: () => new TendApiHostError(),
    })

    const lockPath = `${socketPath}.lock`
    yield* Effect.acquireRelease(
      Effect.tryPromise({
        try: () => claimDaemonLock(lockPath),
        catch: () => new TendApiHostError(),
      }),
      (lock) =>
        Effect.promise(() => unlinkIfOwned(lockPath, lock)).pipe(
          Effect.catchAllCause(() => Effect.void),
        ),
    )
    yield* Effect.tryPromise({
      try: () => prepareSocketPath(socketPath),
      catch: () => new TendApiHostError(),
    })

    let ownedSocket:
      | { readonly dev: number; readonly ino: number }
      | undefined
    const server = yield* Effect.acquireRelease(
      Effect.try({
        try: () =>
          Bun.serve({
            unix: socketPath,
            development: false,
            maxRequestBodySize: 64 * 1024,
            async fetch(request, bunServer) {
              const url = new URL(request.url)
              if (
                request.method === "GET" &&
                url.pathname === "/v1/health"
              ) {
                const daemonState = await runPromiseExit(
                  stateSource.current,
                )
                if (Exit.isFailure(daemonState)) {
                  return rpcFailure(safeProtocolFailure(), 503)
                }
                return Response.json(
                  daemonState.value.status === "unavailable"
                    ? {
                        protocolVersion,
                        daemonInstanceId,
                        buildId: TEND_BUILD_ID,
                        status: daemonState.value.status,
                        issue: daemonState.value.issue,
                      }
                    : {
                        protocolVersion,
                        daemonInstanceId,
                        buildId: TEND_BUILD_ID,
                        status: daemonState.value.status,
                      },
                  { headers: jsonHeaders },
                )
              }
              if (
                request.method === "GET" &&
                url.pathname === "/v1/canvas/stream"
              ) {
                bunServer.timeout(request, 0)
                return new Response(makeCanvasStream(), {
                  headers: {
                    "cache-control": "no-store",
                    "content-type": "application/x-ndjson",
                  },
                })
              }
              if (
                request.method === "GET" &&
                url.pathname === "/v1/sessions"
              ) {
                const daemonState = await runPromiseExit(
                  stateSource.current,
                )
                if (
                  Exit.isFailure(daemonState) ||
                  daemonState.value.status !== "ready"
                ) {
                  return rpcFailure(
                    new SessionOperationError("daemon-unavailable"),
                    503,
                  )
                }
                const inventory = await runPromiseExit(
                  daemonState.value.runtime.toolkit.sessions.inspect(),
                )
                return Exit.isSuccess(inventory)
                  ? rpcSuccess(inventory.value)
                  : rpcFailure(safeProtocolFailure(), 503)
              }
              if (
                request.method === "GET" &&
                url.pathname === "/v1/agent/inspect"
              ) {
                const callerSessionId = await authenticateAgent(
                  request,
                  "metadata",
                )
                if (callerSessionId === undefined) {
                  return agentUnauthorized()
                }
                if (
                  url.searchParams.getAll("cursor").length > 1 ||
                  url.searchParams.getAll("limit").length > 1 ||
                  url.searchParams.getAll("contextCursor").length > 1 ||
                  url.searchParams.getAll("contextLimit").length > 1 ||
                  Array.from(url.searchParams.keys()).some(
                    (key) =>
                      key !== "cursor" &&
                      key !== "limit" &&
                      key !== "contextCursor" &&
                      key !== "contextLimit",
                  )
                ) {
                  return rpcFailure(
                    {
                      code: "agent-request-invalid",
                      message: "The Tend agent request is invalid.",
                    },
                    400,
                  )
                }
                const cursor = url.searchParams.get("cursor") ?? undefined
                const rawLimit = url.searchParams.get("limit")
                const contextCursor =
                  url.searchParams.get("contextCursor") ?? undefined
                const rawContextLimit =
                  url.searchParams.get("contextLimit")
                const daemonState = await runPromiseExit(
                  stateSource.current,
                )
                if (
                  Exit.isFailure(daemonState) ||
                  daemonState.value.status !== "ready"
                ) {
                  return rpcFailure(safeProtocolFailure(), 503)
                }
                return executeAgent(
                  daemonState.value.runtime.inspectAgentTeam(
                    callerSessionId,
                    {
                      ...(cursor === undefined ? {} : { cursor }),
                      ...(rawLimit === null
                        ? {}
                        : { limit: Number(rawLimit) }),
                      ...(contextCursor === undefined
                        ? {}
                        : { contextCursor }),
                      ...(rawContextLimit === null
                        ? {}
                        : { contextLimit: Number(rawContextLimit) }),
                    },
                  ),
                )
              }
              if (
                request.method === "GET" &&
                url.pathname === "/v1/agent/artifacts"
              ) {
                const callerSessionId = await authenticateAgent(
                  request,
                  "board",
                )
                if (callerSessionId === undefined) {
                  return agentUnauthorized()
                }
                const daemonState = await runPromiseExit(
                  stateSource.current,
                )
                if (
                  Exit.isFailure(daemonState) ||
                  daemonState.value.status !== "ready"
                ) {
                  return rpcFailure(safeProtocolFailure(), 503)
                }
                return executeAgent(
                  daemonState.value.runtime.inspectAgentArtifacts(
                    callerSessionId,
                  ),
                )
              }
              if (request.method === "GET") {
                // Discovery: what this session's context offers it as tools.
                const commandList = decodeAgentCommandListPath(url.pathname)
                if (commandList !== undefined) {
                  const callerSessionId = await authenticateAgent(request)
                  if (callerSessionId === undefined) {
                    return agentUnauthorized()
                  }
                  const daemonState = await runPromiseExit(stateSource.current)
                  if (
                    Exit.isFailure(daemonState) ||
                    daemonState.value.status !== "ready"
                  ) {
                    return rpcFailure(safeProtocolFailure(), 503)
                  }
                  return executeAgent(
                    daemonState.value.runtime.listContextCommands({
                      callerSessionId,
                      contextId: commandList,
                    }),
                  )
                }
                const artifactSessionId = decodeSessionArtifactPath(
                  url.pathname,
                )
                if (artifactSessionId !== undefined) {
                  const daemonState = await runPromiseExit(
                    stateSource.current,
                  )
                  if (
                    Exit.isFailure(daemonState) ||
                    daemonState.value.status !== "ready"
                  ) {
                    return rpcFailure(safeProtocolFailure(), 503)
                  }
                  const inspected = await runPromiseExit(
                    daemonState.value.runtime.inspectArtifacts(
                      artifactSessionId,
                    ),
                  )
                  return Exit.isSuccess(inspected)
                    ? rpcSuccess(inspected.value)
                    : rpcFailure(safeProtocolFailure(), 503)
                }
                const contextViewId = decodeContextViewPath(url.pathname)
                if (contextViewId !== undefined) {
                  const daemonState = await runPromiseExit(
                    stateSource.current,
                  )
                  if (
                    Exit.isFailure(daemonState) ||
                    daemonState.value.status !== "ready"
                  ) {
                    return rpcFailure(safeProtocolFailure(), 503)
                  }
                  const view = await runPromiseExit(
                    daemonState.value.runtime.inspectContextView(contextViewId),
                  )
                  if (Exit.isSuccess(view)) {
                    return rpcSuccess(view.value)
                  }
                  const failure = Cause.failureOption(view.cause)
                  // "Context gone" and "no view here" collapse to one wire code,
                  // exactly as the board route beside this one does.
                  return Option.isSome(failure) &&
                    failure.value instanceof ContextViewError
                    ? rpcFailure(
                        contextRouteFailure("context-view-unavailable"),
                        400,
                      )
                    : rpcFailure(safeProtocolFailure(), 503)
                }
                const contextBoardId = decodeContextBoardPath(url.pathname)
                if (contextBoardId !== undefined) {
                  const daemonState = await runPromiseExit(
                    stateSource.current,
                  )
                  if (
                    Exit.isFailure(daemonState) ||
                    daemonState.value.status !== "ready"
                  ) {
                    return rpcFailure(safeProtocolFailure(), 503)
                  }
                  const board = await runPromiseExit(
                    daemonState.value.runtime.inspectContextBoard(
                      contextBoardId,
                    ),
                  )
                  if (Exit.isSuccess(board)) {
                    return rpcSuccess(board.value)
                  }
                  const failure = Cause.failureOption(board.cause)
                  // Both "context gone" and "no board yet" collapse to one wire
                  // code — the same shape the context-action route uses for its
                  // unavailable variants.
                  return Option.isSome(failure) &&
                    failure.value instanceof ContextBoardError
                    ? rpcFailure(
                        contextRouteFailure("context-board-unavailable"),
                        400,
                      )
                    : rpcFailure(safeProtocolFailure(), 503)
                }
              }

              if (request.method === "POST") {
                const daemonState = await runPromiseExit(
                  stateSource.current,
                )
                if (
                  Exit.isFailure(daemonState) ||
                  daemonState.value.status !== "ready"
                ) {
                  return rpcFailure(
                    new SessionOperationError("daemon-unavailable"),
                    503,
                  )
                }
                const artifactInteractionSessionId =
                  decodeSessionArtifactInteractionPath(url.pathname)
                if (artifactInteractionSessionId !== undefined) {
                  const input = await runPromiseExit(
                    decodeRequest(request, ArtifactInteractionSchema),
                  )
                  if (Exit.isFailure(input)) {
                    return rpcFailure(
                      new ArtifactError("artifact-request-invalid"),
                      400,
                    )
                  }
                  return executeAgent(
                    daemonState.value.runtime.dispatchArtifactInteraction(
                      artifactInteractionSessionId,
                      input.value as ArtifactInteraction,
                    ).pipe(Effect.as({ delivered: true })),
                  )
                }
                const artifactMarksSessionId = decodeSessionArtifactMarksPath(
                  url.pathname,
                )
                if (artifactMarksSessionId !== undefined) {
                  const input = await runPromiseExit(
                    decodeRequest(request, ArtifactCanvasMarksRequestSchema),
                  )
                  if (Exit.isFailure(input)) {
                    return rpcFailure(
                      new ArtifactError("artifact-request-invalid"),
                      400,
                    )
                  }
                  return executeAgent(
                    daemonState.value.runtime.applyArtifactCanvasMarks(
                      artifactMarksSessionId,
                      input.value,
                    ),
                  )
                }
                const agentCommand = decodeAgentCommandPath(url.pathname)
                if (
                  url.pathname === "/v1/agent/activity"
                ) {
                  const callerSessionId = await authenticateAgent(request)
                  if (callerSessionId === undefined) {
                    return agentUnauthorized()
                  }
                  const input = await runPromiseExit(
                    decodeRequest(request, AgentActivityRequestSchema),
                  )
                  if (Exit.isFailure(input)) {
                    return rpcFailure(
                      {
                        code: "agent-request-invalid",
                        message: "The Tend agent request is invalid.",
                      },
                      400,
                    )
                  }
                  return executeAgent(
                    daemonState.value.runtime.reportProgramActivity(
                      callerSessionId,
                      input.value.activity,
                    ),
                  )
                }
                if (
                  url.pathname === "/v1/agent/sessions/manage"
                ) {
                  const callerSessionId = await authenticateAgent(request)
                  if (callerSessionId === undefined) {
                    return agentUnauthorized()
                  }
                  const input = await runPromiseExit(
                    decodeRequest(
                      request,
                      AgentManageSessionRequestSchema,
                    ),
                  )
                  if (Exit.isFailure(input)) {
                    return rpcFailure(
                      {
                        code: "agent-request-invalid",
                        message: "The Tend agent request is invalid.",
                      },
                      400,
                    )
                  }
                  return executeAgent(
                    daemonState.value.runtime.manageAgentSession({
                      callerSessionId,
                      ...input.value,
                    }),
                  )
                }
                if (url.pathname === "/v1/agent/artifacts") {
                  const callerSessionId = await authenticateAgent(
                    request,
                    "board",
                  )
                  if (callerSessionId === undefined) {
                    return agentUnauthorized()
                  }
                  const input = await runPromiseExit(
                    decodeRequest(request, AgentArtifactCommandSchema),
                  )
                  if (Exit.isFailure(input)) {
                    return rpcFailure(
                      {
                        code: "agent-request-invalid",
                        message: "The Tend agent request is invalid.",
                      },
                      400,
                    )
                  }
                  return executeAgent(
                    daemonState.value.runtime.manageAgentArtifact({
                      callerSessionId,
                      ...input.value,
                    } as AgentArtifactRequest),
                  )
                }
                if (agentCommand !== undefined) {
                  const callerSessionId = await authenticateAgent(request)
                  if (callerSessionId === undefined) {
                    return agentUnauthorized()
                  }
                  const input = await runPromiseExit(
                    decodeRequest(request, AgentCommandRequestSchema),
                  )
                  if (Exit.isFailure(input)) {
                    return rpcFailure(
                      {
                        code: "context-command-input-invalid",
                        message: "The context command input is invalid.",
                      },
                      400,
                    )
                  }
                  return executeAgent(
                    daemonState.value.runtime.invokeContextCommand({
                      callerSessionId,
                      contextId: agentCommand.contextId,
                      commandId: agentCommand.commandId,
                      input: input.value.input,
                      invocationId: input.value.invocationId,
                    }),
                  )
                }
                const sessions = daemonState.value.runtime.toolkit.sessions
                const contextAction = decodeContextActionPath(url.pathname)
                if (contextAction !== undefined) {
                  const data = await decodeContextActionData(request)
                  if (data === invalidContextActionData) {
                    return rpcFailure(
                      contextRouteFailure("context-action-invalid"),
                      400,
                    )
                  }
                  return executeContextAction(
                    daemonState.value.runtime.invokePresentationAction(
                      contextAction.contextId,
                      contextAction.actionId,
                      data,
                    ),
                  )
                }
                if (url.pathname === "/v1/context-builder/start") {
                  return execute(
                    daemonState.value.runtime.startContextBuilder(),
                  )
                }
                if (url.pathname === "/v1/sessions/create") {
                  const input = await runPromiseExit(
                    decodeRequest(request, CreateSessionInputSchema),
                  )
                  return Exit.isSuccess(input)
                    ? execute(sessions.create(input.value))
                    : rpcFailure(
                        new SessionOperationError("invalid-session-input"),
                      )
                }
                if (url.pathname === "/v1/sessions/transfer") {
                  const input = await runPromiseExit(
                    decodeRequest(request, TransferSessionInputSchema),
                  )
                  // Intake answers ride the move in. They are bounded here,
                  // exactly like artifact interaction data, before anything
                  // reaches trusted context code.
                  const data =
                    Exit.isSuccess(input) && input.value.data !== undefined
                      ? boundedInteractionData(input.value.data)
                      : undefined
                  return Exit.isSuccess(input) &&
                    (input.value.data === undefined || data !== undefined)
                    ? execute(
                        sessions.transfer({
                          sessionId: input.value.sessionId,
                          toContextId: input.value.toContextId,
                          ...(data === undefined ? {} : { data }),
                        }),
                      )
                    : rpcFailure(
                        new SessionOperationError("invalid-session-input"),
                      )
                }
                if (url.pathname === "/v1/sessions/input") {
                  const input = await runPromiseExit(
                    decodeRequest(request, SendSessionInputSchema),
                  )
                  return Exit.isSuccess(input)
                    ? execute(
                        sessions
                          .sendInput(input.value)
                          .pipe(Effect.as({ delivered: true })),
                      )
                    : rpcFailure(
                        new SessionOperationError("invalid-session-input"),
                      )
                }
                if (url.pathname === "/v1/sessions/display-name") {
                  const input = await runPromiseExit(
                    decodeRequest(
                      request,
                      SetSessionDisplayNameInputSchema,
                    ),
                  )
                  return Exit.isSuccess(input)
                    ? execute(sessions.setDisplayName(input.value))
                    : rpcFailure(
                        new SessionOperationError("invalid-session-input"),
                      )
                }
                if (
                  url.pathname === "/v1/sessions/archive" ||
                  url.pathname === "/v1/sessions/restore" ||
                  url.pathname === "/v1/sessions/revive"
                ) {
                  const input = await runPromiseExit(
                    decodeRequest(request, SessionMutationInputSchema),
                  )
                  if (Exit.isFailure(input)) {
                    return rpcFailure(
                      new SessionOperationError("invalid-session-input"),
                    )
                  }
                  return execute(
                    url.pathname.endsWith("archive")
                      ? sessions.archive(input.value)
                      : url.pathname.endsWith("restore")
                        ? sessions.restore(input.value)
                        : sessions.revive(input.value),
                  )
                }
              }
              return rpcFailure(safeProtocolFailure(), 404)
            },
            error() {
              return rpcFailure(safeProtocolFailure(), 500)
            },
          }),
        catch: () => new TendApiHostError(),
      }),
      (ownedServer) =>
        Effect.gen(function* () {
          yield* Effect.forEach(
            Array.from(streamFibers),
            (fiber) => Fiber.interrupt(fiber),
            { concurrency: "unbounded", discard: true },
          )
          yield* Effect.promise(() => ownedServer.stop(true)).pipe(
            Effect.catchAllCause(() => Effect.void),
          )
          if (ownedSocket !== undefined) {
            const socketToRemove = ownedSocket
            yield* Effect.tryPromise({
              try: async () => {
                await unlinkIfOwned(socketPath, socketToRemove)
              },
              catch: () => undefined,
            }).pipe(Effect.catchAll(() => Effect.void))
          }
        }),
    )

    ownedSocket = yield* Effect.tryPromise({
      try: async () => {
        await chmod(socketPath, 0o600)
        const socket = await lstat(socketPath)
        return { dev: socket.dev, ino: socket.ino }
      },
      catch: () => new TendApiHostError(),
    })

    return { daemonInstanceId, socketPath }
  })
