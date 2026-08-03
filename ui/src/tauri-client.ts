import { Channel, invoke as tauriInvoke } from "@tauri-apps/api/core"

import {
  type TendAttachmentEvent,
  type TendAttachmentPort,
  type TendArtifactCanvasMarks,
  type TendArtifactInteraction,
  type TendArtifactJsonValue,
  type TendArtifactView,
  type TendCanvasSnapshot,
  type TendContextBoardView,
  type TendContextViewModule,
  type TendContextBuilderSession,
  type TendSessionView,
  type TendClientPort,
  type TendClientState,
  type TendSettings,
  TendMutationError,
} from "./client"
import {
  decodeArtifactDocument,
  isArtifactIdentity,
} from "./artifact-wire"
import { createCanvasStreamConsumer } from "./canvas-stream"
import { MAXIMUM_CONTEXT_VIEW_BYTES } from "../../src/context-view-surface"
import { createDaemonRpc } from "./daemon-rpc"
import {
  DAEMON_STATUS_ISSUE_SAFE_MESSAGES,
  SESSION_ISSUE_SAFE_MESSAGES,
} from "./issue-copy"
import {
  hasExactKeys,
  isRecord,
  isSessionAgentStatus,
  isSessionDisplayName,
  SESSION_ISSUE_WIRE_MESSAGES,
  type SessionIssueCode,
} from "../../src/wire-vocabulary"

const ATTACHMENT_UNAVAILABLE_MESSAGE =
  "The Tend session attachment is unavailable."
const DAEMON_STARTUP_GRACE_MS = 3_000
const MAX_STREAM_START_ATTEMPTS = 3
const MAX_CONNECTION_RECOVERY_ATTEMPTS = 2
const STREAM_RETRY_DELAYS_MS = [75, 150] as const
const CONNECTION_RECOVERY_DELAYS_MS = [250, 500] as const
const GENERAL_DAEMON_ERROR_STATUSES = [400, 409, 503] as const
const CONTEXT_ACTION_ERROR_STATUSES = [400, 503] as const

export const LOCAL_BUILD_SKEW_ISSUE = {
  code: "daemon-build-skew",
  message:
    "Tend’s local service runs a different Tend build. Quit Tend and open it again to replace it.",
} as const

export interface NativeBootstrapResult {
  readonly protocolVersion: 1
  readonly socketPath: string
  readonly settings: TendSettings
  readonly loginAutostartEnabled: boolean
  readonly daemon:
    | {
        readonly status: "joined" | "spawned"
      }
    | {
        readonly status: "unavailable"
        readonly issue: {
          readonly code: "daemon-unavailable"
          readonly message: string
        }
      }
}

export type NativeInvoke = (
  command:
    | "native_bootstrap"
    | "native_settings_get"
    | "native_settings_update"
    | "native_canvas_stream"
    | "native_daemon_request"
    | "native_attachment_attach"
    | "native_attachment_write"
    | "native_attachment_resize"
    | "native_attachment_detach",
  args?: Record<string, unknown>,
) => Promise<unknown>

export interface TauriTendClientPort extends TendClientPort {
  readonly refreshSettings: () => Promise<TendSettings>
}

export interface NativeCanvasChannel {
  onmessage: (event: unknown) => void
}

export interface NativeAttachmentChannel {
  onmessage: (event: unknown) => void
}

export interface TauriTendClientOptions {
  readonly createChannel?: () => NativeCanvasChannel
  readonly createAttachmentChannel?: () => NativeAttachmentChannel
  readonly now?: () => number
  readonly openContextSource?: (contextId: string) => Promise<void>
  readonly waitBeforeConnectionRecovery?: (
    attemptNumber: number,
  ) => Promise<void>
  readonly waitBeforeStreamRetry?: (retryNumber: number) => Promise<void>
}

const invokeFromTauri: NativeInvoke = (command, args) =>
  tauriInvoke(command, args)

const createTauriChannel = (): NativeCanvasChannel => new Channel<unknown>()

const createTauriAttachmentChannel = (): NativeAttachmentChannel =>
  new Channel<unknown>()

const isNonEmptyString = (value: unknown): value is string =>
  typeof value === "string" && value.length > 0

const isSafeContextBuilderId = (value: unknown): value is string =>
  isNonEmptyString(value) &&
  value.length <= 256 &&
  value.trim() === value &&
  !value.includes("\0")

const isSafeAttachmentId = (value: unknown): value is string =>
  isNonEmptyString(value) &&
  value.length <= 128 &&
  /^[A-Za-z0-9][A-Za-z0-9_-]*$/.test(value)

const isUnambiguousAbsolutePath = (value: unknown): value is string =>
  isNonEmptyString(value) &&
  value.startsWith("/") &&
  value.trim() === value &&
  !value.includes("\0") &&
  value.split("/").every((component) => component !== "." && component !== "..")

const isByte = (value: unknown): value is number =>
  typeof value === "number" &&
  Number.isInteger(value) &&
  value >= 0 &&
  value <= 255

const isArtifactTitle = (value: unknown): value is string =>
  typeof value === "string" &&
  value.length > 0 &&
  value.length <= 120 &&
  value.trim() === value &&
  !/[\u0000-\u001f\u007f\u0085\u2028\u2029]/.test(value)

const decodeArtifactView = (
  value: unknown,
  expectedSessionId: string,
): TendArtifactView => {
  if (
    !isRecord(value) ||
    !hasExactKeys(value, [
      "sessionId",
      "artifactId",
      "title",
      "lifecycle",
      "revision",
      "updatedAt",
      "document",
    ]) ||
    value.sessionId !== expectedSessionId ||
    !isArtifactIdentity(value.artifactId) ||
    !isArtifactTitle(value.title) ||
    (value.lifecycle !== "active" && value.lifecycle !== "archived") ||
    typeof value.revision !== "number" ||
    !Number.isSafeInteger(value.revision) ||
    value.revision < 1 ||
    typeof value.updatedAt !== "string" ||
    Number.isNaN(Date.parse(value.updatedAt)) ||
    new Date(value.updatedAt).toISOString() !== value.updatedAt
  ) {
    throw new Error("invalid artifact")
  }
  return Object.freeze({
    sessionId: value.sessionId,
    artifactId: value.artifactId,
    title: value.title,
    lifecycle: value.lifecycle,
    revision: value.revision,
    updatedAt: value.updatedAt,
    document: decodeArtifactDocument(value.document),
  })
}

const decodeContextBoardView = (value: unknown): TendContextBoardView => {
  if (
    !isRecord(value) ||
    !hasExactKeys(value, ["revision", "document"]) ||
    typeof value.revision !== "number" ||
    !Number.isSafeInteger(value.revision) ||
    value.revision < 1
  ) {
    throw new Error("invalid context board")
  }
  return Object.freeze({
    revision: value.revision,
    document: decodeArtifactDocument(value.document),
  })
}

/**
 * The built module a context ships for its own region. The source is generated
 * JavaScript, so there is no shape to check past "a bounded non-empty string" —
 * it is refused where it matters instead: the renderer imports it inside an
 * error boundary, and a module that throws leaves the default view standing.
 */
const decodeContextViewModule = (value: unknown): TendContextViewModule => {
  if (
    !isRecord(value) ||
    !hasExactKeys(value, ["fingerprint", "source"]) ||
    !isNonEmptyString(value.fingerprint) ||
    value.fingerprint.length > 128 ||
    typeof value.source !== "string" ||
    value.source.length === 0 ||
    value.source.length > MAXIMUM_CONTEXT_VIEW_BYTES
  ) {
    throw new Error("invalid context view")
  }
  return Object.freeze({
    fingerprint: value.fingerprint,
    source: value.source,
  })
}

const attachmentFailure = (): Extract<TendAttachmentEvent, { kind: "failed" }> => ({
  kind: "failed",
  issue: {
    code: "attachment-unavailable",
    message: ATTACHMENT_UNAVAILABLE_MESSAGE,
  },
})

const decodeNativeAttachmentEvent = (value: unknown): TendAttachmentEvent => {
  if (!isRecord(value) || !isNonEmptyString(value.kind)) return attachmentFailure()
  if (
    value.kind === "chunk" &&
    hasExactKeys(value, ["kind", "bytes"]) &&
    Array.isArray(value.bytes) &&
    value.bytes.every(isByte)
  ) {
    return { kind: "chunk", bytes: value.bytes }
  }
  if (value.kind === "closed" && hasExactKeys(value, ["kind"])) {
    return { kind: "closed" }
  }
  if (
    value.kind === "failed" &&
    hasExactKeys(value, ["kind", "issue"]) &&
    isRecord(value.issue) &&
    hasExactKeys(value.issue, ["code", "message"]) &&
    value.issue.code === "attachment-unavailable" &&
    value.issue.message === ATTACHMENT_UNAVAILABLE_MESSAGE
  ) {
    return attachmentFailure()
  }
  return attachmentFailure()
}

const decodeNativeSettings = (value: unknown): TendSettings => {
  const keys = ["appearance", "contextsDirectory", "repositoryPath"]
  // Native omits the board flag unless the board was turned on, so its absence
  // is the ordinary case and never an invalid response.
  if (isRecord(value) && Object.hasOwn(value, "boardEnabled")) {
    keys.push("boardEnabled")
  }
  if (
    !isRecord(value) ||
    !hasExactKeys(value, keys) ||
    (value.appearance !== "light" && value.appearance !== "dark") ||
    !isUnambiguousAbsolutePath(value.contextsDirectory) ||
    !isUnambiguousAbsolutePath(value.repositoryPath) ||
    (value.boardEnabled !== undefined && typeof value.boardEnabled !== "boolean")
  ) {
    throw new Error(
      "Tend received an invalid response from its native settings service.",
    )
  }
  return {
    appearance: value.appearance,
    contextsDirectory: value.contextsDirectory,
    repositoryPath: value.repositoryPath,
    // The board is opt-in, so the default is resolved here rather than left for
    // each reader: a key native never said decodes as off.
    boardEnabled: value.boardEnabled === true,
  }
}

const decodeNativeDaemon = (
  value: unknown,
): NativeBootstrapResult["daemon"] => {
  if (!isRecord(value) || !isNonEmptyString(value.status)) {
    throw new Error("invalid native daemon")
  }
  if (value.status === "joined" || value.status === "spawned") {
    if (!hasExactKeys(value, ["status"])) {
      throw new Error("invalid native daemon")
    }
    return { status: value.status }
  }
  if (
    value.status !== "unavailable" ||
    !hasExactKeys(value, ["status", "issue"]) ||
    !isRecord(value.issue) ||
    !hasExactKeys(value.issue, ["code", "message"]) ||
    value.issue.code !== "daemon-unavailable" ||
    !isNonEmptyString(value.issue.message)
  ) {
    throw new Error("invalid native daemon")
  }
  return {
    status: "unavailable",
    issue: {
      code: "daemon-unavailable",
      message: DAEMON_STATUS_ISSUE_SAFE_MESSAGES["daemon-unavailable"],
    },
  }
}

const decodeNativeBootstrap = (value: unknown): NativeBootstrapResult => {
  const keys = [
    "protocolVersion",
    "socketPath",
    "settings",
    "daemon",
    "loginAutostartEnabled",
  ]
  if (
    !isRecord(value) ||
    !hasExactKeys(value, keys) ||
    value.protocolVersion !== 1 ||
    !isNonEmptyString(value.socketPath) ||
    typeof value.loginAutostartEnabled !== "boolean"
  ) {
    throw new Error("invalid native bootstrap")
  }
  return {
    protocolVersion: 1,
    socketPath: value.socketPath,
    settings: decodeNativeSettings(value.settings),
    daemon: decodeNativeDaemon(value.daemon),
    loginAutostartEnabled: value.loginAutostartEnabled,
  }
}

const decodeSessionView = (value: unknown): TendSessionView => {
  if (!isRecord(value)) throw new Error("invalid session response")
  const keys = ["id", "attachmentId", "contextId", "archived"]
  if (Object.hasOwn(value, "displayName")) keys.push("displayName")
  if (Object.hasOwn(value, "agentStatus")) keys.push("agentStatus")
  if (Object.hasOwn(value, "lifecycle")) keys.push("lifecycle")
  if (Object.hasOwn(value, "activity")) keys.push("activity")
  if (Object.hasOwn(value, "issue")) keys.push("issue")
  if (Object.hasOwn(value, "revivable")) keys.push("revivable")
  if (
    !hasExactKeys(value, keys) ||
    (value.revivable !== undefined && value.revivable !== true) ||
    !isNonEmptyString(value.id) ||
    !isNonEmptyString(value.attachmentId) ||
    !isNonEmptyString(value.contextId) ||
    (value.displayName !== undefined &&
      !isSessionDisplayName(value.displayName)) ||
    (value.agentStatus !== undefined &&
      !isSessionAgentStatus(value.agentStatus)) ||
    typeof value.archived !== "boolean" ||
    (value.lifecycle !== undefined &&
      value.lifecycle !== "starting" &&
      value.lifecycle !== "alive" &&
      value.lifecycle !== "missing") ||
    (value.activity !== undefined &&
      value.activity !== "running" &&
      value.activity !== "idle" &&
      value.activity !== "requires-attention") ||
    (value.issue !== undefined &&
      (!isRecord(value.issue) ||
        !hasExactKeys(value.issue, ["code", "message"]) ||
        typeof value.issue.code !== "string" ||
        !Object.hasOwn(SESSION_ISSUE_WIRE_MESSAGES, value.issue.code) ||
        value.issue.message !==
          SESSION_ISSUE_WIRE_MESSAGES[value.issue.code as SessionIssueCode]))
  ) {
    throw new Error("invalid session response")
  }
  return {
    id: value.id,
    ...(value.displayName === undefined
      ? {}
      : { displayName: value.displayName }),
    ...(value.agentStatus === undefined
      ? {}
      : { agentStatus: value.agentStatus }),
    attachmentId: value.attachmentId,
    contextId: value.contextId,
    archived: value.archived,
    ...(value.lifecycle === undefined ? {} : { lifecycle: value.lifecycle }),
    ...(value.activity === undefined ? {} : { activity: value.activity }),
    ...(value.revivable === undefined ? {} : { revivable: true as const }),
    ...(value.issue === undefined
      ? {}
      : {
          issue: {
            code: value.issue.code as SessionIssueCode,
            message:
              SESSION_ISSUE_SAFE_MESSAGES[
                value.issue.code as SessionIssueCode
              ],
          },
        }),
  }
}

const decodeContextBuilderSession = (
  value: unknown,
): TendContextBuilderSession => {
  if (
    !isRecord(value) ||
    !hasExactKeys(value, ["id", "name", "attachmentId"]) ||
    !isSafeContextBuilderId(value.id) ||
    value.name !== "Context Builder" ||
    !isSafeAttachmentId(value.attachmentId)
  ) {
    throw new Error("invalid Context Builder response")
  }
  return {
    id: value.id,
    name: value.name,
    attachmentId: value.attachmentId,
  }
}

const decodeSessionInventory = (value: unknown): readonly TendSessionView[] => {
  if (
    !isRecord(value) ||
    !hasExactKeys(value, ["revision", "sessions"]) ||
    typeof value.revision !== "number" ||
    !Number.isSafeInteger(value.revision) ||
    value.revision < 0 ||
    !Array.isArray(value.sessions)
  ) {
    throw new Error("invalid session inventory response")
  }
  return Object.freeze(value.sessions.map(decodeSessionView))
}

const decodeContextActionResult = (value: unknown): void => {
  if (
    !isRecord(value) ||
    !hasExactKeys(value, ["ok"]) ||
    value.ok !== true
  ) {
    throw new Error("invalid context action response")
  }
}

const decodeArtifactResult = (
  value: unknown,
  sessionId: string,
): readonly TendArtifactView[] => {
  if (!Array.isArray(value) || value.length > 512) {
    throw new Error("invalid artifact response")
  }
  const artifacts = value.map((artifact) =>
    decodeArtifactView(artifact, sessionId),
  )
  if (
    new Set(artifacts.map(({ artifactId }) => artifactId)).size !==
    artifacts.length
  ) {
    throw new Error("invalid artifact response")
  }
  return Object.freeze(artifacts)
}

const withSettings = (
  state: TendClientState,
  settings: TendSettings,
): TendClientState => ({ ...state, settings })

export const createTauriTendClient = (
  invoke: NativeInvoke = invokeFromTauri,
  options: TauriTendClientOptions = {},
): TauriTendClientPort => {
  interface AutomaticRecovery {
    readonly promise: Promise<void>
    readonly resolve: () => void
    readonly settings: TendSettings
    attemptActive: boolean
  }

  let state: TendClientState = { status: "connecting" }
  const daemonRpc = createDaemonRpc(invoke)
  let initialStart: Promise<void> | undefined
  let retryAttempt: Promise<void> | undefined
  let automaticRecovery: AutomaticRecovery | undefined
  let connectionRecoveryAttempts = 0
  let lastSnapshot: TendClientState["snapshot"]
  let streamAttempt = 0
  const listeners = new Set<() => void>()

  const notify = () => {
    for (const listener of listeners) listener()
  }

  const publish = (nextState: TendClientState) => {
    state = nextState
    notify()
  }

  const now = options.now ?? (() => performance.now())
  const waitBeforeStreamRetry =
    options.waitBeforeStreamRetry ??
    ((retryNumber: number) =>
      new Promise<void>((resolve) => {
        setTimeout(
          resolve,
          STREAM_RETRY_DELAYS_MS[retryNumber - 1] ??
            STREAM_RETRY_DELAYS_MS.at(-1),
        )
      }))
  const waitBeforeConnectionRecovery =
    options.waitBeforeConnectionRecovery ??
    ((attemptNumber: number) =>
      new Promise<void>((resolve) => {
        setTimeout(
          resolve,
          CONNECTION_RECOVERY_DELAYS_MS[attemptNumber - 1] ??
            CONNECTION_RECOVERY_DELAYS_MS.at(-1),
        )
      }))
  const unavailableState = (
    issue: Extract<TendClientState, { status: "unavailable" }>["issue"],
    settings = state.settings,
  ): TendClientState => ({
    status: "unavailable",
    issue,
    ...(settings === undefined ? {} : { settings }),
    ...(lastSnapshot === undefined ? {} : { snapshot: lastSnapshot }),
  })

  const lostConnectionIssue = () => ({
    code: "daemon-unavailable" as const,
    message: "Tend lost its local service connection. Retry to reconnect.",
  })

  const finishAutomaticRecovery = () => {
    const recovery = automaticRecovery
    automaticRecovery = undefined
    recovery?.resolve()
  }

  let bootstrap: (
    silentRecovery?: AutomaticRecovery,
  ) => Promise<boolean>

  const scheduleAutomaticRecovery = (settings: TendSettings): Promise<void> => {
    if (connectionRecoveryAttempts >= MAX_CONNECTION_RECOVERY_ATTEMPTS) {
      finishAutomaticRecovery()
      publish(unavailableState(lostConnectionIssue(), settings))
      return Promise.resolve()
    }

    if (automaticRecovery === undefined) {
      let resolve!: () => void
      const promise = new Promise<void>((complete) => {
        resolve = complete
      })
      automaticRecovery = {
        promise,
        resolve,
        settings,
        attemptActive: false,
      }
    }
    const recovery = automaticRecovery
    if (recovery.attemptActive) return recovery.promise

    const attemptNumber = ++connectionRecoveryAttempts
    recovery.attemptActive = true
    void (async () => {
      try {
        await waitBeforeConnectionRecovery(attemptNumber)
      } catch {
        if (automaticRecovery !== recovery) return
        recovery.attemptActive = false
        scheduleAutomaticRecovery(recovery.settings)
        return
      }
      if (automaticRecovery !== recovery) return
      const started = await bootstrap(recovery)
      if (automaticRecovery !== recovery) return
      recovery.attemptActive = false
      if (!started) scheduleAutomaticRecovery(recovery.settings)
    })()
    return recovery.promise
  }

  const startCanvasStream = (
    settings: TendSettings,
    startNumber = 1,
    readinessDeadline?: number,
  ) => {
    const attempt = ++streamAttempt
    const isCurrent = () => attempt === streamAttempt
    const channel = (options.createChannel ?? createTauriChannel)()
    let receivedEvent = false
    const consumer = createCanvasStreamConsumer({
      onSnapshot: (snapshot) => {
        if (!isCurrent()) return
        lastSnapshot = snapshot
        connectionRecoveryAttempts = 0
        finishAutomaticRecovery()
        publish({ status: "ready", settings, snapshot })
      },
      onUnavailable: (issue) => {
        if (!isCurrent()) return
        finishAutomaticRecovery()
        publish(unavailableState(issue, settings))
      },
      onProtocolFailure: () => {
        if (!isCurrent()) return
        finishAutomaticRecovery()
        publish(
          unavailableState(
            {
              code: "protocol-unavailable",
              message: "Tend received invalid canvas data. Retry to reconnect.",
            },
            settings,
          ),
        )
      },
      /* The daemon outlives the application, and the shell joins any daemon
         whose health probe passes — so a build left running by a previous
         install gets adopted, answers protocol 1, and then speaks a canvas
         this renderer was not built for. Naming it is the whole fix: the
         person needs to replace the daemon, and no amount of retrying does
         that. */
      onBuildSkew: () => {
        if (!isCurrent()) return
        finishAutomaticRecovery()
        publish(unavailableState(LOCAL_BUILD_SKEW_ISSUE, settings))
      },
      onClosed: () => {
        if (!isCurrent()) return
        if (lastSnapshot !== undefined) {
          void scheduleAutomaticRecovery(settings)
          return
        }
        publish(unavailableState(lostConnectionIssue(), settings))
      },
    })
    channel.onmessage = (event) => {
      receivedEvent = true
      consumer.receive(event)
    }
    void Promise.resolve()
      .then(() => invoke("native_canvas_stream", { channel }))
      .then(
      () => {
        if (isCurrent()) consumer.receive({ kind: "closed" })
      },
      async () => {
        if (!isCurrent()) return
        const canRetry =
          readinessDeadline === undefined
            ? startNumber < MAX_STREAM_START_ATTEMPTS
            : now() < readinessDeadline
        if (!receivedEvent && canRetry) {
          try {
            await waitBeforeStreamRetry(startNumber)
          } catch {
            if (isCurrent()) consumer.receive({ kind: "closed" })
            return
          }
          if (!isCurrent()) return
          startCanvasStream(
            settings,
            startNumber + 1,
            readinessDeadline,
          )
          return
        }
        consumer.receive({ kind: "closed" })
      },
      )
  }

  bootstrap = async (silentRecovery) => {
    const bootstrapAttempt = ++streamAttempt
    const isCurrentBootstrap = () => bootstrapAttempt === streamAttempt
    let payload: unknown
    try {
      payload = await invoke("native_bootstrap")
    } catch {
      if (!isCurrentBootstrap()) return false
      if (silentRecovery !== undefined) return false
      publish(
        unavailableState({
          code: "daemon-unavailable",
          message: "Tend could not start its local service. Retry to try again.",
        }),
      )
      return false
    }
    let result: NativeBootstrapResult
    try {
      result = decodeNativeBootstrap(payload)
    } catch {
      if (!isCurrentBootstrap()) return false
      if (silentRecovery !== undefined) return false
      publish(
        unavailableState({
          code: "protocol-unavailable",
          message: "Tend received an invalid response from its native service.",
        }),
      )
      return false
    }
    if (!isCurrentBootstrap()) return false
    if (
      silentRecovery !== undefined &&
      automaticRecovery !== silentRecovery
    ) {
      return false
    }
    if (result.daemon.status === "unavailable") {
      if (silentRecovery !== undefined) return false
      publish(unavailableState(result.daemon.issue, result.settings))
      return false
    }
    if (silentRecovery === undefined) {
      publish({
        status: "connecting",
        settings: result.settings,
        ...(lastSnapshot === undefined ? {} : { snapshot: lastSnapshot }),
      })
    }
    startCanvasStream(
      result.settings,
      1,
      result.daemon.status === "spawned"
        ? now() + DAEMON_STARTUP_GRACE_MS
        : undefined,
    )
    return true
  }

  const start = () => {
    initialStart ??= bootstrap().then(() => undefined)
    return initialStart
  }

  const retry = () => {
    if (automaticRecovery !== undefined) {
      return automaticRecovery.promise
    }
    retryAttempt ??= bootstrap().then(() => undefined).finally(() => {
      retryAttempt = undefined
    })
    return retryAttempt
  }

  const refreshSettings = async () => {
    const settings = decodeNativeSettings(await invoke("native_settings_get"))
    publish(withSettings(state, settings))
    return settings
  }

  const mutateSession = (
    path:
      | "/v1/sessions/transfer"
      | "/v1/sessions/archive"
      | "/v1/sessions/restore"
      | "/v1/sessions/revive"
      | "/v1/sessions/display-name",
    body: Record<
      string,
      string | null | Readonly<Record<string, TendArtifactJsonValue>>
    >,
  ) => {
    return daemonRpc.request(
      {
        method: "POST",
        path,
        body,
        allowedErrorStatuses: GENERAL_DAEMON_ERROR_STATUSES,
      },
      decodeSessionView,
    )
  }

  const invokeContextAction = (
    contextId: string,
    actionId: string,
    data?: Readonly<Record<string, TendArtifactJsonValue>>,
  ) => {
    return daemonRpc.request(
      {
        method: "POST",
        path: `/v1/contexts/${encodeURIComponent(contextId)}/actions/${encodeURIComponent(actionId)}`,
        // An action dispatched from a surface with no bound inputs posts no
        // body at all — the wire an action used before it could carry data.
        ...(data === undefined || Object.keys(data).length === 0
          ? {}
          : { body: { data } }),
        allowedErrorStatuses: CONTEXT_ACTION_ERROR_STATUSES,
      },
      decodeContextActionResult,
    )
  }

  const sendSessionInput = (sessionId: string, input: string) =>
    daemonRpc.request(
      {
        method: "POST",
        path: "/v1/sessions/input",
        body: { sessionId, input },
        allowedErrorStatuses: GENERAL_DAEMON_ERROR_STATUSES,
      },
      (result) => {
        if (
          !isRecord(result) ||
          !hasExactKeys(result, ["delivered"]) ||
          result.delivered !== true
        ) {
          throw new Error("invalid session input response")
        }
      },
    )

  const dispatchArtifactInteraction = (
    sessionId: string,
    interaction: TendArtifactInteraction,
  ) =>
    daemonRpc.request(
      {
        method: "POST",
        path: `/v1/sessions/${encodeURIComponent(sessionId)}/artifacts/interactions`,
        body: interaction,
        allowedErrorStatuses: GENERAL_DAEMON_ERROR_STATUSES,
      },
      (result) => {
        if (
          !isRecord(result) ||
          !hasExactKeys(result, ["delivered"]) ||
          result.delivered !== true
        ) {
          throw new Error("invalid artifact interaction response")
        }
      },
    )

  const applyArtifactCanvasMarks = (
    sessionId: string,
    marks: TendArtifactCanvasMarks,
  ) =>
    daemonRpc.request(
      {
        method: "POST",
        path: `/v1/sessions/${encodeURIComponent(sessionId)}/artifacts/marks`,
        body: marks,
        allowedErrorStatuses: GENERAL_DAEMON_ERROR_STATUSES,
      },
      (result) => {
        if (
          !isRecord(result) ||
          !hasExactKeys(result, ["revision", "delivered"]) ||
          typeof result.revision !== "number" ||
          typeof result.delivered !== "boolean"
        ) {
          throw new Error("invalid canvas marks response")
        }
        return {
          revision: result.revision,
          delivered: result.delivered,
        }
      },
    )

  const attachment: TendAttachmentPort = {
    attach: async ({ attachmentId, rows, cols, onEvent }) => {
      const channel =
        (options.createAttachmentChannel ?? createTauriAttachmentChannel)()
      channel.onmessage = (event) => onEvent(decodeNativeAttachmentEvent(event))
      try {
        await invoke("native_attachment_attach", {
          attachmentId,
          rows,
          cols,
          channel,
        })
      } catch {
        onEvent(attachmentFailure())
      }
    },
    write: async (attachmentId, bytes) => {
      await invoke("native_attachment_write", {
        attachmentId,
        bytes: [...bytes],
      })
    },
    resize: async (attachmentId, rows, cols) => {
      await invoke("native_attachment_resize", { attachmentId, rows, cols })
    },
    detach: async (attachmentId) => {
      await invoke("native_attachment_detach", { attachmentId })
    },
  }

  return {
    getState: () => state,
    subscribe: (listener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    start,
    retry,
    openContextSource:
      options.openContextSource ?? (async () => undefined),
    transferSession: (sessionId, toContextId, data) =>
      mutateSession("/v1/sessions/transfer", {
        sessionId,
        toContextId,
        // A move with no intake posts the body a transfer always posted.
        ...(data === undefined || Object.keys(data).length === 0
          ? {}
          : { data }),
      }),
    archiveSession: (sessionId) =>
      mutateSession("/v1/sessions/archive", { sessionId }),
    inspectArchivedSessions: async () => {
      const sessions = await daemonRpc.request(
        {
          method: "GET",
          path: "/v1/sessions",
          allowedErrorStatuses: GENERAL_DAEMON_ERROR_STATUSES,
        },
        decodeSessionInventory,
      )
      return sessions.filter(({ archived }) => archived)
    },
    restoreSession: (sessionId) =>
      mutateSession("/v1/sessions/restore", { sessionId }),
    reviveSession: (sessionId) =>
      mutateSession("/v1/sessions/revive", { sessionId }),
    setSessionDisplayName: (sessionId, displayName) =>
      mutateSession("/v1/sessions/display-name", {
        sessionId,
        displayName,
      }),
    sendSessionInput,
    inspectArtifacts: (sessionId) =>
      daemonRpc.request(
        {
          method: "GET",
          path: `/v1/sessions/${encodeURIComponent(sessionId)}/artifacts`,
          allowedErrorStatuses: GENERAL_DAEMON_ERROR_STATUSES,
        },
        (result) => decodeArtifactResult(result, sessionId),
      ),
    dispatchArtifactInteraction,
    applyArtifactCanvasMarks,
    inspectContextBoard: (contextId) =>
      daemonRpc.request(
        {
          method: "GET",
          path: `/v1/contexts/${encodeURIComponent(contextId)}/board`,
          allowedErrorStatuses: GENERAL_DAEMON_ERROR_STATUSES,
        },
        decodeContextBoardView,
      ),
    inspectContextView: (contextId) =>
      daemonRpc.request(
        {
          method: "GET",
          path: `/v1/contexts/${encodeURIComponent(contextId)}/view`,
          allowedErrorStatuses: GENERAL_DAEMON_ERROR_STATUSES,
        },
        decodeContextViewModule,
      ),
    startContextBuilder: () =>
      daemonRpc.request(
        {
          method: "POST",
          path: "/v1/context-builder/start",
          allowedErrorStatuses: GENERAL_DAEMON_ERROR_STATUSES,
        },
        decodeContextBuilderSession,
      ),
    invokeContextAction,
    refreshSettings,
    updateSettings: async (settings) => {
      const savedSettings = decodeNativeSettings(
        await invoke("native_settings_update", { settings }),
      )
      publish(withSettings(state, savedSettings))
    },
    attachment,
  }
}
