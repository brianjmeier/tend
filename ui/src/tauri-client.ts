import { Channel, invoke as tauriInvoke } from "@tauri-apps/api/core"

import {
  isSessionAgentStatus,
  isSessionDisplayName,
  TendMutationError,
  type TendAttachmentEvent,
  type TendAttachmentPort,
  type TendArtifactComponent,
  type TendArtifactDocument,
  type TendArtifactJsonValue,
  type TendArtifactInteraction,
  type TendArtifactView,
  type TendContextBuilderSession,
  type TendMutationErrorCode,
  type TendSessionView,
  type TendClientPort,
  type TendClientState,
  type TendSettings,
} from "./client"
import { createCanvasStreamConsumer } from "./canvas-stream"

const DAEMON_UNAVAILABLE_MESSAGE = "The Tend daemon is unavailable."
const ATTACHMENT_UNAVAILABLE_MESSAGE =
  "The Tend session attachment is unavailable."
const DAEMON_STARTUP_GRACE_MS = 3_000
const MAX_STREAM_START_ATTEMPTS = 3
const MAX_CONNECTION_RECOVERY_ATTEMPTS = 2
const STREAM_RETRY_DELAYS_MS = [75, 150] as const
const CONNECTION_RECOVERY_DELAYS_MS = [250, 500] as const
const MUTATION_WIRE_MESSAGES: Record<TendMutationErrorCode, string> = {
  "invalid-session-input": "The session request is invalid.",
  "context-unavailable": "The destination context is unavailable.",
  "session-not-found": "The session does not exist.",
  "session-preparation-failed": "The session could not be prepared.",
  "program-input-failed": "The session program could not accept input.",
  "program-close-failed": "The session program could not close.",
  "session-cleanup-failed": "The session cleanup could not complete.",
  "artifact-request-invalid": "The Tend artifact request is invalid.",
  "artifact-not-found": "The Tend artifact is unavailable.",
  "artifact-revision-conflict": "The Tend artifact revision has changed.",
  "artifact-archived": "The Tend artifact is archived.",
  "artifact-store-unavailable": "The Tend artifact store is unavailable.",
  "registry-unavailable": "The session registry is unavailable.",
  "zellij-unavailable": "Zellij is unavailable.",
  "context-action-unavailable": "The requested context action is unavailable.",
  "context-action-failed": "The context action could not complete.",
  "daemon-unavailable": "The Tend daemon is unavailable.",
  "protocol-unavailable": "The Tend protocol is unavailable.",
}
const MUTATION_SAFE_MESSAGES: Record<TendMutationErrorCode, string> = {
  "invalid-session-input":
    "Tend could not use that session request. Retry or refresh the canvas.",
  "context-unavailable":
    "That context is not available. Choose another context and retry.",
  "session-not-found":
    "That session is no longer available. Retry to refresh the canvas.",
  "session-preparation-failed":
    "That context could not prepare the session. Retry or inspect the context’s workspace state.",
  "program-input-failed":
    "The session could not receive this action. Retry to try again.",
  "program-close-failed":
    "Tend could not close the session program. Retry to try again.",
  "session-cleanup-failed":
    "Tend could not finish cleaning up the session. Retry to try again.",
  "artifact-request-invalid":
    "That artifact action is invalid. Refresh the artifact and try again.",
  "artifact-not-found":
    "That artifact is no longer available. Refresh the canvas and try again.",
  "artifact-revision-conflict":
    "That artifact changed. Reopen it before sending the action.",
  "artifact-archived":
    "That artifact is archived and cannot accept actions.",
  "artifact-store-unavailable":
    "Tend could not read the artifact. Retry to try again.",
  "registry-unavailable":
    "Tend could not update its saved session state. Retry to try again.",
  "zellij-unavailable":
    "The local session engine could not be reached. Check that Tend’s session dependency is available, then retry.",
  "context-action-unavailable":
    "That context action is no longer available. Refresh the canvas, then try again.",
  "context-action-failed":
    "Tend could not run this context action. Retry to try again.",
  "daemon-unavailable":
    "Tend’s local service could not be reached. Retry to reconnect.",
  "protocol-unavailable":
    "Tend received an invalid session response. Retry to reconnect.",
}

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

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value)

const hasExactKeys = (
  value: Record<string, unknown>,
  keys: readonly string[],
): boolean =>
  Object.keys(value).length === keys.length &&
  keys.every((key) => Object.hasOwn(value, key))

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

const isArtifactIdentity = (value: unknown): value is string =>
  typeof value === "string" &&
  value.length > 0 &&
  value.length <= 128 &&
  /^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(value)

const isArtifactTitle = (value: unknown): value is string =>
  typeof value === "string" &&
  value.length > 0 &&
  value.length <= 120 &&
  value.trim() === value &&
  !/[\u0000-\u001f\u007f\u0085\u2028\u2029]/.test(value)

const isArtifactComponentType = (value: unknown): value is string =>
  typeof value === "string" &&
  value.length > 0 &&
  value.length <= 64 &&
  /^[a-z][a-z0-9-]*$/.test(value)

const isArtifactJson = (value: unknown): value is TendArtifactJsonValue => {
  let nodes = 0
  const visit = (candidate: unknown, depth: number): boolean => {
    nodes += 1
    if (nodes > 10_000 || depth > 32) return false
    if (
      candidate === null ||
      typeof candidate === "string" ||
      typeof candidate === "boolean"
    ) return true
    if (typeof candidate === "number") return Number.isFinite(candidate)
    if (Array.isArray(candidate)) {
      return candidate.every((entry) => visit(entry, depth + 1))
    }
    return isRecord(candidate) &&
      Object.entries(candidate).every(
        ([key, entry]) =>
          key.length <= 128 &&
          key !== "__proto__" &&
          visit(entry, depth + 1),
      )
  }
  return visit(value, 0)
}

const decodeArtifactComponent = (value: unknown): TendArtifactComponent => {
  if (!isRecord(value)) throw new Error("invalid artifact component")
  const keys = ["id", "type"]
  if (Object.hasOwn(value, "properties")) keys.push("properties")
  if (Object.hasOwn(value, "children")) keys.push("children")
  if (
    !hasExactKeys(value, keys) ||
    !isArtifactIdentity(value.id) ||
    !isArtifactComponentType(value.type) ||
    (value.properties !== undefined &&
      (!isRecord(value.properties) || !isArtifactJson(value.properties))) ||
    (value.children !== undefined &&
      (!Array.isArray(value.children) ||
        value.children.length > 512 ||
        !value.children.every(isArtifactIdentity)))
  ) {
    throw new Error("invalid artifact component")
  }
  return Object.freeze({
    id: value.id,
    type: value.type,
    ...(value.properties === undefined
      ? {}
      : { properties: Object.freeze({ ...value.properties }) }),
    ...(value.children === undefined
      ? {}
      : { children: Object.freeze([...value.children]) }),
  })
}

const decodeArtifactDocument = (value: unknown): TendArtifactDocument => {
  if (
    !isRecord(value) ||
    !hasExactKeys(value, [
      "version",
      "rootComponentId",
      "components",
      "data",
    ]) ||
    value.version !== 1 ||
    !isArtifactIdentity(value.rootComponentId) ||
    !Array.isArray(value.components) ||
    value.components.length > 512 ||
    !isRecord(value.data) ||
    !isArtifactJson(value.data)
  ) {
    throw new Error("invalid artifact document")
  }
  const components = value.components.map(decodeArtifactComponent)
  const ids = new Set(components.map(({ id }) => id))
  if (
    ids.size !== components.length ||
    !ids.has(value.rootComponentId) ||
    components.some((component) =>
      component.children?.some((childId) => !ids.has(childId)),
    )
  ) {
    throw new Error("invalid artifact document")
  }
  return Object.freeze({
    version: 1,
    rootComponentId: value.rootComponentId,
    components: Object.freeze(components),
    data: Object.freeze({ ...value.data }),
  })
}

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
  if (
    !isRecord(value) ||
    !hasExactKeys(value, ["appearance", "contextsDirectory", "repositoryPath"]) ||
    (value.appearance !== "light" && value.appearance !== "dark") ||
    !isUnambiguousAbsolutePath(value.contextsDirectory) ||
    !isUnambiguousAbsolutePath(value.repositoryPath)
  ) {
    throw new Error(
      "Tend received an invalid response from its native settings service.",
    )
  }
  return {
    appearance: value.appearance,
    contextsDirectory: value.contextsDirectory,
    repositoryPath: value.repositoryPath,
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
      message: DAEMON_UNAVAILABLE_MESSAGE,
    },
  }
}

const decodeNativeBootstrap = (value: unknown): NativeBootstrapResult => {
  if (
    !isRecord(value) ||
    !hasExactKeys(value, [
      "protocolVersion",
      "socketPath",
      "settings",
      "daemon",
      "loginAutostartEnabled",
    ]) ||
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
  if (
    !hasExactKeys(value, keys) ||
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
        value.issue.code !== "zellij-unavailable" ||
        value.issue.message !== "Zellij state is unavailable."))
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
    ...(value.issue === undefined
      ? {}
      : {
          issue: {
            code: "zellij-unavailable",
            message: "Zellij state is unavailable.",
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

const decodeSessionInventory = (value: unknown): readonly TendSessionView[] =>
  decodeMutationResult(value, (result) => {
    if (
      !isRecord(result) ||
      !hasExactKeys(result, ["revision", "sessions"]) ||
      typeof result.revision !== "number" ||
      !Number.isSafeInteger(result.revision) ||
      result.revision < 0 ||
      !Array.isArray(result.sessions)
    ) {
      throw new Error("invalid session inventory response")
    }
    return Object.freeze(result.sessions.map(decodeSessionView))
  })

const isMutationErrorCode = (
  value: unknown,
): value is TendMutationErrorCode =>
  typeof value === "string" && Object.hasOwn(MUTATION_WIRE_MESSAGES, value)

const mutationError = (code: TendMutationErrorCode) =>
  new TendMutationError(code, MUTATION_SAFE_MESSAGES[code])

const decodeMutationResult = <Result = TendSessionView>(
  value: unknown,
  decodeResult: (value: unknown) => Result = decodeSessionView as (
    value: unknown,
  ) => Result,
): Result => {
  if (
    !isRecord(value) ||
    !hasExactKeys(value, ["status", "contentType", "body"]) ||
    (value.status !== 200 && value.status !== 400 && value.status !== 409 && value.status !== 503) ||
    value.contentType !== "application/json; charset=utf-8" ||
    !Array.isArray(value.body) ||
    !value.body.every(
      (byte) => Number.isInteger(byte) && byte >= 0 && byte <= 255,
    )
  ) {
    throw mutationError("protocol-unavailable")
  }
  let payload: unknown
  try {
    const text = new TextDecoder("utf-8", { fatal: true }).decode(
      Uint8Array.from(value.body),
    )
    payload = JSON.parse(text)
  } catch {
    throw mutationError("protocol-unavailable")
  }
  if (value.status === 200) {
    if (
      !isRecord(payload) ||
      !hasExactKeys(payload, ["protocolVersion", "ok", "result"]) ||
      payload.protocolVersion !== 1 ||
      payload.ok !== true
    ) {
      throw mutationError("protocol-unavailable")
    }
    try {
      return decodeResult(payload.result)
    } catch {
      throw mutationError("protocol-unavailable")
    }
  }
  if (
    !isRecord(payload) ||
    !hasExactKeys(payload, ["protocolVersion", "ok", "error"]) ||
    payload.protocolVersion !== 1 ||
    payload.ok !== false ||
    !isRecord(payload.error) ||
    !hasExactKeys(payload.error, ["code", "message"]) ||
    !isMutationErrorCode(payload.error.code) ||
    payload.error.message !== MUTATION_WIRE_MESSAGES[payload.error.code]
  ) {
    throw mutationError("protocol-unavailable")
  }
  throw mutationError(payload.error.code)
}

const decodeContextActionResult = (value: unknown): void => {
  if (
    !isRecord(value) ||
    !hasExactKeys(value, ["status", "contentType", "body"]) ||
    (value.status !== 200 && value.status !== 400 && value.status !== 503) ||
    value.contentType !== "application/json; charset=utf-8" ||
    !Array.isArray(value.body) ||
    !value.body.every(
      (byte) => Number.isInteger(byte) && byte >= 0 && byte <= 255,
    )
  ) {
    throw mutationError("protocol-unavailable")
  }
  let payload: unknown
  try {
    const text = new TextDecoder("utf-8", { fatal: true }).decode(
      Uint8Array.from(value.body),
    )
    payload = JSON.parse(text)
  } catch {
    throw mutationError("protocol-unavailable")
  }
  if (value.status === 200) {
    if (
      !isRecord(payload) ||
      !hasExactKeys(payload, ["protocolVersion", "ok", "result"]) ||
      payload.protocolVersion !== 1 ||
      payload.ok !== true ||
      !isRecord(payload.result) ||
      !hasExactKeys(payload.result, ["ok"]) ||
      payload.result.ok !== true
    ) {
      throw mutationError("protocol-unavailable")
    }
    return
  }
  if (
    !isRecord(payload) ||
    !hasExactKeys(payload, ["protocolVersion", "ok", "error"]) ||
    payload.protocolVersion !== 1 ||
    payload.ok !== false ||
    !isRecord(payload.error) ||
    !hasExactKeys(payload.error, ["code", "message"]) ||
    !isMutationErrorCode(payload.error.code) ||
    payload.error.message !== MUTATION_WIRE_MESSAGES[payload.error.code]
  ) {
    throw mutationError("protocol-unavailable")
  }
  throw mutationError(payload.error.code)
}

const decodeArtifactResult = (
  value: unknown,
  sessionId: string,
): readonly TendArtifactView[] =>
  decodeMutationResult(value, (result) => {
    if (!Array.isArray(result) || result.length > 512) {
      throw new Error("invalid artifact response")
    }
    const artifacts = result.map((artifact) =>
      decodeArtifactView(artifact, sessionId),
    )
    if (
      new Set(artifacts.map(({ artifactId }) => artifactId)).size !==
      artifacts.length
    ) {
      throw new Error("invalid artifact response")
    }
    return Object.freeze(artifacts)
  })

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
  let initialStart: Promise<void> | undefined
  let retryAttempt: Promise<void> | undefined
  let automaticRecovery: AutomaticRecovery | undefined
  let connectionRecoveryAttempts = 0
  let lastSnapshot: TendClientState["snapshot"]
  let streamAttempt = 0
  const listeners = new Set<() => void>()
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

  const publish = (nextState: TendClientState) => {
    state = nextState
    for (const listener of listeners) listener()
  }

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

  const mutateSession = async (
    path:
      | "/v1/sessions/transfer"
      | "/v1/sessions/archive"
      | "/v1/sessions/restore"
      | "/v1/sessions/display-name",
    body: Record<string, string | null>,
  ) => {
    let response: unknown
    try {
      response = await invoke("native_daemon_request", {
        request: {
          method: "POST",
          path,
          body: Array.from(
            new TextEncoder().encode(JSON.stringify(body)),
          ),
        },
      })
    } catch (error) {
      if (error instanceof TendMutationError) throw error
      throw mutationError("daemon-unavailable")
    }
    return decodeMutationResult(response)
  }

  const invokeContextAction = async (contextId: string, actionId: string) => {
    let response: unknown
    try {
      response = await invoke("native_daemon_request", {
        request: {
          method: "POST",
          path: `/v1/contexts/${encodeURIComponent(contextId)}/actions/${encodeURIComponent(actionId)}`,
          body: [],
        },
      })
    } catch (error) {
      if (error instanceof TendMutationError) throw error
      throw mutationError("daemon-unavailable")
    }
    decodeContextActionResult(response)
  }

  const dispatchArtifactInteraction = async (
    sessionId: string,
    interaction: TendArtifactInteraction,
  ) => {
    let response: unknown
    try {
      response = await invoke("native_daemon_request", {
        request: {
          method: "POST",
          path: `/v1/sessions/${encodeURIComponent(sessionId)}/artifacts/interactions`,
          body: Array.from(
            new TextEncoder().encode(JSON.stringify(interaction)),
          ),
        },
      })
    } catch (error) {
      if (error instanceof TendMutationError) throw error
      throw mutationError("daemon-unavailable")
    }
    decodeMutationResult(response, (result) => {
      if (
        !isRecord(result) ||
        !hasExactKeys(result, ["delivered"]) ||
        result.delivered !== true
      ) {
        throw new Error("invalid artifact interaction response")
      }
    })
  }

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
    transferSession: (sessionId, toContextId) =>
      mutateSession("/v1/sessions/transfer", { sessionId, toContextId }),
    archiveSession: (sessionId) =>
      mutateSession("/v1/sessions/archive", { sessionId }),
    inspectArchivedSessions: async () => {
      let response: unknown
      try {
        response = await invoke("native_daemon_request", {
          request: { method: "GET", path: "/v1/sessions" },
        })
      } catch {
        throw mutationError("daemon-unavailable")
      }
      return decodeSessionInventory(response).filter(({ archived }) => archived)
    },
    restoreSession: (sessionId) =>
      mutateSession("/v1/sessions/restore", { sessionId }),
    setSessionDisplayName: (sessionId, displayName) =>
      mutateSession("/v1/sessions/display-name", {
        sessionId,
        displayName,
      }),
    inspectArtifacts: async (sessionId) => {
      let response: unknown
      try {
        response = await invoke("native_daemon_request", {
          request: {
            method: "GET",
            path: `/v1/sessions/${encodeURIComponent(sessionId)}/artifacts`,
          },
        })
      } catch {
        throw mutationError("daemon-unavailable")
      }
      return decodeArtifactResult(response, sessionId)
    },
    dispatchArtifactInteraction,
    startContextBuilder: async () => {
      let response: unknown
      try {
        response = await invoke("native_daemon_request", {
          request: {
            method: "POST",
            path: "/v1/context-builder/start",
            body: [],
          },
        })
      } catch (error) {
        if (error instanceof TendMutationError) throw error
        throw mutationError("daemon-unavailable")
      }
      return decodeMutationResult(response, decodeContextBuilderSession)
    },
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
