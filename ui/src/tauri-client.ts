import { Channel, invoke as tauriInvoke } from "@tauri-apps/api/core"

import {
  isSessionAgentStatus,
  isSessionDisplayName,
  type TendAttachmentEvent,
  type TendAttachmentPort,
  type TendArtifactComponent,
  type TendArtifactDocument,
  type TendArtifactJsonValue,
  type TendArtifactInteraction,
  type TendArtifactView,
  type TendCanvasContext,
  type TendCanvasSnapshot,
  type TendContextBuilderSession,
  type TendHomeProvisionResult,
  type TendHomeProvisionStage,
  type TendHomeView,
  type TendSessionView,
  type TendClientPort,
  type TendClientState,
  type TendSettings,
} from "./client"
import { createCanvasStreamConsumer } from "./canvas-stream"
import { createDaemonRpc } from "./daemon-rpc"

const DAEMON_UNAVAILABLE_MESSAGE = "The Tend daemon is unavailable."
const ATTACHMENT_UNAVAILABLE_MESSAGE =
  "The Tend session attachment is unavailable."
const DAEMON_STARTUP_GRACE_MS = 3_000
const MAX_STREAM_START_ATTEMPTS = 3
const MAX_CONNECTION_RECOVERY_ATTEMPTS = 2
const STREAM_RETRY_DELAYS_MS = [75, 150] as const
const CONNECTION_RECOVERY_DELAYS_MS = [250, 500] as const
const GENERAL_DAEMON_ERROR_STATUSES = [400, 409, 503] as const
const CONTEXT_ACTION_ERROR_STATUSES = [400, 503] as const

const HOME_ISSUE_WIRE_MESSAGES = {
  "home-daemon-unreachable": "The Tend daemon on this host is unreachable.",
  "home-tunnel-unavailable": "The SSH tunnel to this host is unavailable.",
} as const

const HOME_ISSUE_SAFE_MESSAGES = {
  "home-daemon-unreachable":
    "Tend could not reach this home’s daemon. Retry to reconnect.",
  "home-tunnel-unavailable":
    "Tend could not open the SSH connection to this home. Retry to reconnect.",
} as const

type HomeIssueCode = keyof typeof HOME_ISSUE_WIRE_MESSAGES

export interface NativeHomeView {
  readonly host: string
  readonly status: "joined" | "spawned" | "unavailable"
  readonly issue?: {
    readonly code: "home-daemon-unreachable" | "home-tunnel-unavailable"
    readonly message: string
  }
}

export interface NativeBootstrapResult {
  readonly protocolVersion: 1
  readonly socketPath: string
  readonly settings: TendSettings
  readonly remoteHomes: readonly NativeHomeView[]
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
    | "native_home_ensure"
    | "native_home_provision"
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

const isValidHomeHost = (value: unknown): value is string =>
  typeof value === "string" &&
  value.length > 0 &&
  value.length <= 64 &&
  /^[A-Za-z0-9][A-Za-z0-9_.-]*$/.test(value)

const areValidRemoteHomes = (value: unknown): value is readonly string[] =>
  Array.isArray(value) &&
  value.length <= 8 &&
  value.every(isValidHomeHost) &&
  new Set(value).size === value.length

const decodeNativeSettings = (value: unknown): TendSettings => {
  const keys = ["appearance", "contextsDirectory", "repositoryPath"]
  if (isRecord(value) && Object.hasOwn(value, "remoteHomes")) {
    keys.push("remoteHomes")
  }
  if (
    !isRecord(value) ||
    !hasExactKeys(value, keys) ||
    (value.appearance !== "light" && value.appearance !== "dark") ||
    !isUnambiguousAbsolutePath(value.contextsDirectory) ||
    !isUnambiguousAbsolutePath(value.repositoryPath) ||
    (value.remoteHomes !== undefined && !areValidRemoteHomes(value.remoteHomes))
  ) {
    throw new Error(
      "Tend received an invalid response from its native settings service.",
    )
  }
  return {
    appearance: value.appearance,
    contextsDirectory: value.contextsDirectory,
    repositoryPath: value.repositoryPath,
    ...(value.remoteHomes === undefined
      ? {}
      : { remoteHomes: Object.freeze([...value.remoteHomes]) }),
  }
}

const decodeNativeHomeIssue = (
  value: unknown,
): { readonly code: HomeIssueCode; readonly message: string } => {
  if (
    !isRecord(value) ||
    !hasExactKeys(value, ["code", "message"]) ||
    (value.code !== "home-daemon-unreachable" &&
      value.code !== "home-tunnel-unavailable") ||
    value.message !== HOME_ISSUE_WIRE_MESSAGES[value.code]
  ) {
    throw new Error("invalid native home issue")
  }
  return { code: value.code, message: HOME_ISSUE_SAFE_MESSAGES[value.code] }
}

const decodeNativeHomeView = (value: unknown): NativeHomeView => {
  const keys = ["host", "status"]
  if (isRecord(value) && Object.hasOwn(value, "issue")) keys.push("issue")
  if (
    !isRecord(value) ||
    !hasExactKeys(value, keys) ||
    !isValidHomeHost(value.host) ||
    (value.status !== "joined" &&
      value.status !== "spawned" &&
      value.status !== "unavailable")
  ) {
    throw new Error("invalid native home")
  }
  if (value.status === "unavailable") {
    return { host: value.host, status: "unavailable", issue: decodeNativeHomeIssue(value.issue) }
  }
  if (Object.hasOwn(value, "issue")) throw new Error("invalid native home")
  return { host: value.host, status: value.status }
}

const decodeNativeHomeViews = (
  value: unknown,
): readonly NativeHomeView[] => {
  if (!Array.isArray(value) || value.length > 8) {
    throw new Error("invalid native homes")
  }
  const homes = value.map(decodeNativeHomeView)
  if (new Set(homes.map(({ host }) => host)).size !== homes.length) {
    throw new Error("invalid native homes")
  }
  return Object.freeze(homes)
}

const PROVISION_STAGE_IDS = [
  "probe-ssh",
  "detect-arch",
  "create-root",
  "push-binary",
  "start-daemon",
  "verify-health",
] as const

const isProvisionStageDetail = (value: unknown): value is string =>
  typeof value === "string" &&
  value.length > 0 &&
  value.length <= 512 &&
  !/[\u0000-\u001f\u007f\u0085\u2028\u2029]/.test(value)

const decodeNativeProvisionStage = (value: unknown): TendHomeProvisionStage => {
  const keys = ["id", "ok"]
  if (isRecord(value) && Object.hasOwn(value, "detail")) keys.push("detail")
  if (
    !isRecord(value) ||
    !hasExactKeys(value, keys) ||
    !PROVISION_STAGE_IDS.includes(value.id as (typeof PROVISION_STAGE_IDS)[number]) ||
    typeof value.ok !== "boolean" ||
    (value.detail !== undefined && !isProvisionStageDetail(value.detail))
  ) {
    throw new Error("invalid native provision stage")
  }
  return {
    id: value.id as string,
    ok: value.ok,
    ...(value.detail === undefined ? {} : { detail: value.detail }),
  }
}

const decodeNativeProvisionResult = (
  value: unknown,
): TendHomeProvisionResult => {
  if (
    !isRecord(value) ||
    !hasExactKeys(value, ["host", "stages"]) ||
    !isValidHomeHost(value.host) ||
    !Array.isArray(value.stages) ||
    value.stages.length > PROVISION_STAGE_IDS.length
  ) {
    throw new Error("invalid native provision result")
  }
  return Object.freeze({
    host: value.host,
    stages: Object.freeze(value.stages.map(decodeNativeProvisionStage)),
  })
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
  const keys = [
    "protocolVersion",
    "socketPath",
    "settings",
    "daemon",
    "loginAutostartEnabled",
  ]
  if (isRecord(value) && Object.hasOwn(value, "remoteHomes")) {
    keys.push("remoteHomes")
  }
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
    remoteHomes:
      value.remoteHomes === undefined
        ? []
        : decodeNativeHomeViews(value.remoteHomes),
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

  interface RemoteHome {
    readonly host: string
    status: "connected" | "connecting" | "unreachable"
    issue?: { readonly code: string; readonly message: string }
    snapshot?: TendCanvasSnapshot
    streamAttempt: number
    recoveryAttempts: number
    recovering: boolean
  }

  // `localState` is what today's single-home logic produces; `state` is the
  // merged view exposed to the UI. With zero remote homes the two are identical
  // so local behavior stays byte-for-byte the same.
  let localState: TendClientState = { status: "connecting" }
  let state: TendClientState = localState
  const daemonRpc = createDaemonRpc(invoke)
  let initialStart: Promise<void> | undefined
  let retryAttempt: Promise<void> | undefined
  let automaticRecovery: AutomaticRecovery | undefined
  let connectionRecoveryAttempts = 0
  let lastSnapshot: TendClientState["snapshot"]
  let streamAttempt = 0
  const remoteHomes = new Map<string, RemoteHome>()
  let remoteOrder: readonly string[] = []
  let mergedRevision = 0
  // Entity → homeId routing, rebuilt on every merged publish. Keys are
  // namespaced so context/session/attachment identities cannot collide.
  const entityHome = new Map<string, string>()
  const listeners = new Set<() => void>()

  const contextRouteKey = (contextId: string) => `ctx:${contextId}`
  const sessionRouteKey = (sessionId: string) => `ses:${sessionId}`
  const attachmentRouteKey = (attachmentId: string) => `att:${attachmentId}`
  const homeForContext = (contextId: string) =>
    entityHome.get(contextRouteKey(contextId))
  const homeForSession = (sessionId: string) =>
    entityHome.get(sessionRouteKey(sessionId))
  const homeForAttachment = (attachmentId: string) =>
    entityHome.get(attachmentRouteKey(attachmentId))

  const notify = () => {
    for (const listener of listeners) listener()
  }

  // Recompute the exposed state from `localState` plus every remote home.
  const renderMerged = () => {
    if (remoteOrder.length === 0) {
      entityHome.clear()
      state = localState
      notify()
      return
    }
    entityHome.clear()
    const homes: TendHomeView[] = []
    const remoteContexts: TendCanvasContext[] = []
    for (const host of remoteOrder) {
      const home = remoteHomes.get(host)
      if (home === undefined) continue
      const homeId = `ssh:${host}`
      homes.push({
        id: homeId,
        host,
        status: home.status,
        ...(home.issue === undefined ? {} : { issue: home.issue }),
      })
      if (home.snapshot === undefined) continue
      for (const context of home.snapshot.contexts) {
        remoteContexts.push(Object.freeze({ ...context, home: homeId }))
        entityHome.set(contextRouteKey(context.id), homeId)
        for (const session of context.sessions) {
          entityHome.set(sessionRouteKey(session.id), homeId)
          entityHome.set(attachmentRouteKey(session.attachmentId), homeId)
        }
      }
    }
    const frozenHomes = Object.freeze(homes)
    if (localState.snapshot === undefined) {
      state = { ...localState, homes: frozenHomes }
    } else {
      state = {
        ...localState,
        snapshot: Object.freeze({
          revision: ++mergedRevision,
          contexts: Object.freeze([
            ...localState.snapshot.contexts,
            ...remoteContexts,
          ]),
        }),
        homes: frozenHomes,
      }
    }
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

  const publish = (nextState: TendClientState) => {
    localState = nextState
    renderMerged()
  }

  const unavailableState = (
    issue: Extract<TendClientState, { status: "unavailable" }>["issue"],
    settings = localState.settings,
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

  const remoteHomeIssue = (
    code: string,
    message: string,
  ): { readonly code: string; readonly message: string } => ({ code, message })

  const defaultRemoteIssue = () =>
    remoteHomeIssue(
      "home-daemon-unreachable",
      HOME_ISSUE_SAFE_MESSAGES["home-daemon-unreachable"],
    )

  const markRemoteUnreachable = (
    host: string,
    issue: { readonly code: string; readonly message: string },
  ) => {
    const home = remoteHomes.get(host)
    if (home === undefined) return
    home.status = "unreachable"
    home.issue = issue
    // Phase 1 drops a downed home's contexts and shows a quiet placeholder;
    // retaining them behind an `unreachable` stamp is phase 4.
    home.snapshot = undefined
    renderMerged()
  }

  const scheduleRemoteRecovery = (host: string) => {
    const home = remoteHomes.get(host)
    if (home === undefined || home.recovering) return
    if (home.recoveryAttempts >= MAX_CONNECTION_RECOVERY_ATTEMPTS) return
    const attemptNumber = ++home.recoveryAttempts
    home.recovering = true
    void (async () => {
      try {
        await waitBeforeConnectionRecovery(attemptNumber)
      } catch {
        if (remoteHomes.get(host) === home) home.recovering = false
        return
      }
      if (remoteHomes.get(host) !== home) return
      home.recovering = false
      let ensured: NativeHomeView
      try {
        ensured = decodeNativeHomeView(await invoke("native_home_ensure", { host }))
      } catch {
        markRemoteUnreachable(host, defaultRemoteIssue())
        scheduleRemoteRecovery(host)
        return
      }
      if (remoteHomes.get(host) !== home) return
      if (ensured.status === "unavailable") {
        markRemoteUnreachable(
          host,
          ensured.issue === undefined
            ? defaultRemoteIssue()
            : remoteHomeIssue(ensured.issue.code, ensured.issue.message),
        )
        scheduleRemoteRecovery(host)
        return
      }
      startRemoteStream(host)
    })()
  }

  const startRemoteStream = (host: string) => {
    const home = remoteHomes.get(host)
    if (home === undefined) return
    home.status = "connecting"
    home.issue = undefined
    const attempt = ++home.streamAttempt
    const isCurrent = () =>
      remoteHomes.get(host) === home && attempt === home.streamAttempt
    const channel = (options.createChannel ?? createTauriChannel)()
    const consumer = createCanvasStreamConsumer({
      onSnapshot: (snapshot) => {
        if (!isCurrent()) return
        home.snapshot = snapshot
        home.status = "connected"
        home.issue = undefined
        home.recoveryAttempts = 0
        renderMerged()
      },
      onUnavailable: (issue) => {
        if (!isCurrent()) return
        markRemoteUnreachable(host, remoteHomeIssue(issue.code, issue.message))
        scheduleRemoteRecovery(host)
      },
      onProtocolFailure: () => {
        if (!isCurrent()) return
        markRemoteUnreachable(
          host,
          remoteHomeIssue(
            "home-daemon-unreachable",
            "Tend received invalid canvas data from this home. Retry to reconnect.",
          ),
        )
        scheduleRemoteRecovery(host)
      },
      onClosed: () => {
        if (!isCurrent()) return
        markRemoteUnreachable(host, defaultRemoteIssue())
        scheduleRemoteRecovery(host)
      },
    })
    channel.onmessage = (event) => consumer.receive(event)
    void Promise.resolve()
      .then(() =>
        invoke("native_canvas_stream", { home: `ssh:${host}`, channel }),
      )
      .then(
        () => {
          if (isCurrent()) consumer.receive({ kind: "closed" })
        },
        () => {
          if (isCurrent()) consumer.receive({ kind: "closed" })
        },
      )
  }

  const setupRemoteHomes = (views: readonly NativeHomeView[]) => {
    remoteOrder = views.map((view) => view.host)
    for (const view of views) {
      remoteHomes.set(view.host, {
        host: view.host,
        status: view.status === "unavailable" ? "unreachable" : "connecting",
        ...(view.status === "unavailable" && view.issue !== undefined
          ? { issue: remoteHomeIssue(view.issue.code, view.issue.message) }
          : {}),
        snapshot: undefined,
        streamAttempt: 0,
        recoveryAttempts: 0,
        recovering: false,
      })
    }
    for (const view of views) {
      if (view.status !== "unavailable") startRemoteStream(view.host)
    }
    renderMerged()
  }

  const retryRemoteHomes = () => {
    for (const host of remoteOrder) {
      const home = remoteHomes.get(host)
      if (home !== undefined && home.status === "unreachable") {
        home.recoveryAttempts = 0
        home.recovering = false
        startRemoteStream(host)
      }
    }
  }

  // Reconcile the live remote-home streams with a freshly saved settings list:
  // start a stream for each newly added host, and tear down the state of every
  // removed host (bumping streamAttempt cancels its in-flight stream so stale
  // callbacks are ignored). Closes the phase-1 gap where added or removed homes
  // only took effect on the next full bootstrap.
  // A newly added home has no tunnel yet: ensure it natively before opening
  // its stream, so the first connection does not burn the capped recovery
  // budget on a guaranteed failure against a socket that cannot exist yet.
  const ensureThenStartStream = async (host: string) => {
    const home = remoteHomes.get(host)
    if (home === undefined) return
    let ensured: NativeHomeView | undefined
    try {
      ensured = decodeNativeHomeView(
        await invoke("native_home_ensure", { host }),
      )
    } catch {
      ensured = undefined
    }
    if (remoteHomes.get(host) !== home) return
    if (ensured === undefined || ensured.status === "unavailable") {
      markRemoteUnreachable(
        host,
        ensured?.issue === undefined
          ? defaultRemoteIssue()
          : remoteHomeIssue(ensured.issue.code, ensured.issue.message),
      )
      scheduleRemoteRecovery(host)
      return
    }
    startRemoteStream(host)
  }

  const reconcileRemoteHomes = (hosts: readonly string[]) => {
    const desired = new Set(hosts)
    for (const host of remoteOrder) {
      if (desired.has(host)) continue
      const home = remoteHomes.get(host)
      if (home !== undefined) {
        home.streamAttempt += 1
        home.recovering = false
      }
      remoteHomes.delete(host)
    }
    remoteOrder = [...hosts]
    const added: string[] = []
    for (const host of hosts) {
      if (remoteHomes.has(host)) continue
      remoteHomes.set(host, {
        host,
        status: "connecting",
        snapshot: undefined,
        streamAttempt: 0,
        recoveryAttempts: 0,
        recovering: false,
      })
      added.push(host)
    }
    for (const host of added) void ensureThenStartStream(host)
    renderMerged()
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
    // Remote homes are set up once, from the first bootstrap. Their streams
    // are independent of the local stream's recovery cycles.
    if (remoteOrder.length === 0 && result.remoteHomes.length > 0) {
      setupRemoteHomes(result.remoteHomes)
    }
    return true
  }

  const start = () => {
    initialStart ??= bootstrap().then(() => undefined)
    return initialStart
  }

  const retry = () => {
    retryRemoteHomes()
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
    publish(withSettings(localState, settings))
    return settings
  }

  const mutateSession = (
    path:
      | "/v1/sessions/transfer"
      | "/v1/sessions/archive"
      | "/v1/sessions/restore"
      | "/v1/sessions/display-name",
    body: Record<string, string | null>,
  ) => {
    const sessionId = typeof body.sessionId === "string" ? body.sessionId : undefined
    const home = sessionId === undefined ? undefined : homeForSession(sessionId)
    return daemonRpc.request(
      {
        method: "POST",
        path,
        body,
        allowedErrorStatuses: GENERAL_DAEMON_ERROR_STATUSES,
        ...(home === undefined ? {} : { home }),
      },
      decodeSessionView,
    )
  }

  const invokeContextAction = (contextId: string, actionId: string) => {
    const home = homeForContext(contextId)
    return daemonRpc.request(
      {
        method: "POST",
        path: `/v1/contexts/${encodeURIComponent(contextId)}/actions/${encodeURIComponent(actionId)}`,
        allowedErrorStatuses: CONTEXT_ACTION_ERROR_STATUSES,
        ...(home === undefined ? {} : { home }),
      },
      decodeContextActionResult,
    )
  }

  const sendSessionInput = (sessionId: string, input: string) => {
    const home = homeForSession(sessionId)
    return daemonRpc.request(
      {
        method: "POST",
        path: "/v1/sessions/input",
        body: { sessionId, input },
        allowedErrorStatuses: GENERAL_DAEMON_ERROR_STATUSES,
        ...(home === undefined ? {} : { home }),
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
  }

  const dispatchArtifactInteraction = (
    sessionId: string,
    interaction: TendArtifactInteraction,
  ) => {
    const home = homeForSession(sessionId)
    return daemonRpc.request(
      {
        method: "POST",
        path: `/v1/sessions/${encodeURIComponent(sessionId)}/artifacts/interactions`,
        body: interaction,
        allowedErrorStatuses: GENERAL_DAEMON_ERROR_STATUSES,
        ...(home === undefined ? {} : { home }),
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
  }

  // The bare host alias a session's attachment lives on, or `undefined` for the
  // local machine. Remote homes are keyed `ssh:<host>` in the routing map; the
  // native attachment commands take the stripped alias.
  const hostForAttachment = (attachmentId: string): string | undefined => {
    const home = homeForAttachment(attachmentId)
    return home !== undefined && home.startsWith("ssh:")
      ? home.slice("ssh:".length)
      : undefined
  }

  const attachment: TendAttachmentPort = {
    attach: async ({ attachmentId, rows, cols, onEvent }) => {
      const host = hostForAttachment(attachmentId)
      // A remote home that is not currently connected cannot serve a terminal:
      // fail fast without touching native. A connected home routes its host to
      // the PTY bridge, which runs ssh to the remote Zellij session.
      if (host !== undefined && remoteHomes.get(host)?.status !== "connected") {
        onEvent(attachmentFailure())
        return
      }
      const channel =
        (options.createAttachmentChannel ?? createTauriAttachmentChannel)()
      channel.onmessage = (event) => onEvent(decodeNativeAttachmentEvent(event))
      try {
        await invoke("native_attachment_attach", {
          attachmentId,
          rows,
          cols,
          channel,
          ...(host === undefined ? {} : { host }),
        })
      } catch {
        onEvent(attachmentFailure())
      }
    },
    write: async (attachmentId, bytes) => {
      const host = hostForAttachment(attachmentId)
      await invoke("native_attachment_write", {
        attachmentId,
        bytes: [...bytes],
        ...(host === undefined ? {} : { host }),
      })
    },
    resize: async (attachmentId, rows, cols) => {
      const host = hostForAttachment(attachmentId)
      await invoke("native_attachment_resize", {
        attachmentId,
        rows,
        cols,
        ...(host === undefined ? {} : { host }),
      })
    },
    detach: async (attachmentId) => {
      const host = hostForAttachment(attachmentId)
      await invoke("native_attachment_detach", {
        attachmentId,
        ...(host === undefined ? {} : { host }),
      })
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
      // Every connected home keeps its own archive; the local home always
      // answers, remote homes only while their stream is connected.
      const targets: readonly (string | undefined)[] = [
        undefined,
        ...remoteOrder.flatMap((host) =>
          remoteHomes.get(host)?.status === "connected"
            ? [`ssh:${host}`]
            : [],
        ),
      ]
      const inventories = await Promise.all(
        targets.map((home) =>
          daemonRpc.request(
            {
              method: "GET",
              path: "/v1/sessions",
              allowedErrorStatuses: GENERAL_DAEMON_ERROR_STATUSES,
              ...(home === undefined ? {} : { home }),
            },
            decodeSessionInventory,
          ),
        ),
      )
      return inventories.flat().filter(({ archived }) => archived)
    },
    restoreSession: (sessionId) =>
      mutateSession("/v1/sessions/restore", { sessionId }),
    setSessionDisplayName: (sessionId, displayName) =>
      mutateSession("/v1/sessions/display-name", {
        sessionId,
        displayName,
      }),
    sendSessionInput,
    inspectArtifacts: (sessionId) => {
      const home = homeForSession(sessionId)
      return daemonRpc.request(
        {
          method: "GET",
          path: `/v1/sessions/${encodeURIComponent(sessionId)}/artifacts`,
          allowedErrorStatuses: GENERAL_DAEMON_ERROR_STATUSES,
          ...(home === undefined ? {} : { home }),
        },
        (result) => decodeArtifactResult(result, sessionId),
      )
    },
    dispatchArtifactInteraction,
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
      reconcileRemoteHomes(savedSettings.remoteHomes ?? [])
      publish(withSettings(localState, savedSettings))
    },
    provisionHome: async (host) =>
      decodeNativeProvisionResult(
        await invoke("native_home_provision", { host }),
      ),
    attachment,
  }
}
