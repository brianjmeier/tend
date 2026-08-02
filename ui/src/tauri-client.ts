import { Channel, invoke as tauriInvoke } from "@tauri-apps/api/core"

import {
  type TendAttachmentEvent,
  type TendAttachmentPort,
  type TendArtifactCanvasMarks,
  type TendArtifactInteraction,
  type TendArtifactJsonValue,
  type TendArtifactView,
  type TendCanvasContext,
  type TendCanvasSnapshot,
  type TendContextBoardView,
  type TendContextViewModule,
  type TendContextBuilderSession,
  type TendHomeProvisionResult,
  type TendHomeProvisionStage,
  type TendHomeView,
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

/**
 * Build skew is the renderer's own conclusion, in both directions — the daemon
 * cannot report it, because a daemon able to tell it is the wrong build would
 * already be the right one. So these two codes are absent from
 * `HOME_ISSUE_WIRE_MESSAGES` and never arrive from native: they are what the
 * renderer says after comparing a `hello`'s build identity against its own.
 *
 * `home-daemon-outdated` is the name the phase-3 brief reserved for exactly
 * this, and its fix is the one that brief named too — re-run Set up, which
 * pushes the binary again. Neither issue is ever retried, so neither sentence
 * offers a retry.
 */
export const HOME_BUILD_SKEW_ISSUE = {
  code: "home-daemon-outdated",
  message:
    "This home runs a different Tend build. Set it up again from Settings to update it.",
} as const

export const LOCAL_BUILD_SKEW_ISSUE = {
  code: "daemon-build-skew",
  message:
    "Tend’s local service runs a different Tend build. Quit Tend and open it again to replace it.",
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

/**
 * Window-visibility seam for steady-state remote-home recovery. The client
 * only re-ensures unreachable homes while the window is visible. Synchronous by
 * design (unlike the App's async `MainWindowVisibilityPort`): the recovery loop
 * needs a cheap current value. The default reports always-visible.
 */
export interface TendClientVisibility {
  readonly subscribe: (listener: (visible: boolean) => void) => () => void
  readonly isVisible: () => boolean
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
  readonly visibility?: TendClientVisibility
  readonly waitBeforePeriodicReensure?: () => Promise<void>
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
    (value.remoteHomes !== undefined &&
      !areValidRemoteHomes(value.remoteHomes)) ||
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
    ...(value.remoteHomes === undefined
      ? {}
      : { remoteHomes: Object.freeze([...value.remoteHomes]) }),
    // The board is opt-in, so the default is resolved here rather than left for
    // each reader: a key native never said decodes as off.
    boardEnabled: value.boardEnabled === true,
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

  interface RemoteHome {
    readonly host: string
    status: "connected" | "connecting" | "unreachable"
    issue?: { readonly code: string; readonly message: string }
    snapshot?: TendCanvasSnapshot
    streamAttempt: number
    recoveryAttempts: number
    recovering: boolean
    // Phase 4 offline polish. Requires-attention session ids captured from the
    // last snapshot before this home went unreachable; the reconnect diff runs
    // against this set.
    attentionBeforeOutage?: ReadonlySet<string>
    // Set when the home goes unreachable while it had a snapshot, so the first
    // snapshot after reconnect computes the "while you were away" diff.
    pendingReconnectDiff: boolean
    // Session ids to surface with the "while you were away" note; pruned as each
    // stops requiring attention (there is no context-level "seen" suppression).
    attentionWhileAway?: ReadonlySet<string>
    /**
     * This home's daemon is healthy and runs a different Tend build. It is
     * `unreachable` to the UI because none of its surfaces can be trusted, but
     * it is deliberately not *retried*: re-ensuring a tunnel that is already
     * up, every thirty seconds, forever, cannot change which binary is on the
     * far end. Only an explicit `retry()` or a re-provision clears it.
     */
    buildSkewed: boolean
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
      const unreachable = home.status === "unreachable"
      for (const context of home.snapshot.contexts) {
        const whileAway =
          home.attentionWhileAway === undefined
            ? []
            : context.sessions
                .map((session) => session.id)
                .filter((id) => home.attentionWhileAway!.has(id))
        remoteContexts.push(
          Object.freeze({
            ...context,
            home: homeId,
            ...(unreachable ? { unreachable: true as const } : {}),
            ...(whileAway.length > 0
              ? { attentionWhileAway: Object.freeze(whileAway) }
              : {}),
          }),
        )
        entityHome.set(contextRouteKey(context.id), homeId)
        for (const session of context.sessions) {
          entityHome.set(sessionRouteKey(session.id), homeId)
          entityHome.set(attachmentRouteKey(session.attachmentId), homeId)
        }
      }
    }
    const frozenHomes = Object.freeze(homes)
    // A remote home's contexts are worth showing whether or not the local
    // daemon has anything to say. `localState.snapshot` is undefined exactly
    // until the first local snapshot arrives — every state after that carries
    // `lastSnapshot` forward — so a local daemon that never publishes, which a
    // build-skewed one never does and is deliberately never retried, used to
    // take every healthy home's canvas down with it while Settings went on
    // listing those homes as connected.
    //
    // Nothing to show is still nothing: with no local snapshot and no remote
    // context, the state keeps no `snapshot` key at all, so "connecting" is
    // never dressed up as an empty canvas.
    const localContexts = localState.snapshot?.contexts ?? []
    if (localState.snapshot === undefined && remoteContexts.length === 0) {
      state = { ...localState, homes: frozenHomes }
    } else {
      state = {
        ...localState,
        snapshot: Object.freeze({
          revision: ++mergedRevision,
          contexts: Object.freeze([...localContexts, ...remoteContexts]),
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
  const visibility: TendClientVisibility = options.visibility ?? {
    subscribe: () => () => undefined,
    isVisible: () => true,
  }
  const waitBeforePeriodicReensure =
    options.waitBeforePeriodicReensure ??
    (() => new Promise<void>((resolve) => setTimeout(resolve, 30_000)))
  let windowVisible = visibility.isVisible()
  let periodicReensureActive = false

  // Session ids a snapshot reports as requiring attention — the unit the
  // reconnect reconciliation diffs on.
  const attentionSessionIds = (
    snapshot: TendCanvasSnapshot,
  ): ReadonlySet<string> => {
    const ids = new Set<string>()
    for (const context of snapshot.contexts) {
      for (const session of context.sessions) {
        if (session.activity === "requires-attention") ids.add(session.id)
      }
    }
    return ids
  }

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
    // Phase 4 retains the last snapshot so the home's contexts keep rendering
    // behind an `unreachable` stamp. Capture the requires-attention set now so
    // the first snapshot after reconnect can surface anything that changed.
    if (home.snapshot !== undefined) {
      home.attentionBeforeOutage = attentionSessionIds(home.snapshot)
      home.pendingReconnectDiff = true
    }
    renderMerged()
    // The capped short-backoff retries own the first two attempts; the periodic
    // loop owns steady-state recovery so a home never gets stuck permanently.
    runPeriodicReensure()
  }

  const markRemoteBuildSkew = (host: string) => {
    const home = remoteHomes.get(host)
    if (home === undefined) return
    home.status = "unreachable"
    home.issue = HOME_BUILD_SKEW_ISSUE
    home.buildSkewed = true
    // No `runPeriodicReensure()` and no `scheduleRemoteRecovery()`: this home's
    // tunnel is fine, and re-establishing it changes nothing. `retry()` and a
    // re-provision are the two things that can.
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
        if (home.pendingReconnectDiff) {
          // First snapshot after reconnect: surface sessions that flipped to
          // requires-attention while away (not those already flagged before).
          const before = home.attentionBeforeOutage ?? new Set<string>()
          const fresh = [...attentionSessionIds(snapshot)].filter(
            (id) => !before.has(id),
          )
          home.attentionWhileAway = fresh.length > 0 ? new Set(fresh) : undefined
          home.pendingReconnectDiff = false
          home.attentionBeforeOutage = undefined
        } else if (home.attentionWhileAway !== undefined) {
          // Clear the note per session once it no longer requires attention.
          const stillAttention = attentionSessionIds(snapshot)
          const remaining = [...home.attentionWhileAway].filter((id) =>
            stillAttention.has(id),
          )
          home.attentionWhileAway =
            remaining.length > 0 ? new Set(remaining) : undefined
        }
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
      /* The realistic failure once a home provisions itself: the box runs a
         Tend the laptop no longer speaks. Every symptom of that used to arrive
         as a decode rejection — indistinguishable from corruption — so the home
         was re-ensured every thirty seconds forever, each pass re-establishing
         a tunnel that was never the problem and producing the identical
         rejection. Named here, and deliberately not scheduled for recovery. */
      onBuildSkew: () => {
        if (!isCurrent()) return
        markRemoteBuildSkew(host)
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

  // What the periodic loop exists to recover. A build-skewed home is
  // `unreachable` to the UI and *not* recoverable by re-ensuring, so it must
  // not keep the loop alive — otherwise one skewed home spins a 30s timer for
  // the life of the window, and every pass says the same thing.
  const hasUnreachableHome = () => {
    for (const host of remoteOrder) {
      const home = remoteHomes.get(host)
      if (home?.status === "unreachable" && !home.buildSkewed) return true
    }
    return false
  }

  // One re-ensure pass for a single unreachable home: ask native to re-ensure
  // the tunnel, and on any non-unavailable result restart its canvas stream.
  const reensureUnreachableHome = async (host: string) => {
    const home = remoteHomes.get(host)
    if (
      home === undefined ||
      home.status !== "unreachable" ||
      home.buildSkewed
    ) {
      return
    }
    let ensured: NativeHomeView | undefined
    try {
      ensured = decodeNativeHomeView(await invoke("native_home_ensure", { host }))
    } catch {
      ensured = undefined
    }
    if (remoteHomes.get(host) !== home || home.status !== "unreachable") return
    if (ensured === undefined || ensured.status === "unavailable") {
      if (ensured?.status === "unavailable") {
        home.issue =
          ensured.issue === undefined
            ? defaultRemoteIssue()
            : remoteHomeIssue(ensured.issue.code, ensured.issue.message)
        renderMerged()
      }
      return
    }
    startRemoteStream(host)
  }

  // Steady-state recovery. While any home is unreachable and the window is
  // visible, re-ensure each on a fixed cadence. Chained timeouts (never
  // setInterval) keep teardown clean and the wait injectable in tests. This
  // replaces the capped phase-1 recovery chain for the long-run case; the first
  // short-backoff attempts still run via scheduleRemoteRecovery.
  const runPeriodicReensure = () => {
    if (periodicReensureActive) return
    if (!windowVisible || !hasUnreachableHome()) return
    periodicReensureActive = true
    void (async () => {
      try {
        while (windowVisible && hasUnreachableHome()) {
          try {
            await waitBeforePeriodicReensure()
          } catch {
            break
          }
          if (!windowVisible) break
          for (const host of [...remoteOrder]) {
            if (!windowVisible) break
            await reensureUnreachableHome(host)
          }
        }
      } finally {
        periodicReensureActive = false
      }
    })()
  }

  visibility.subscribe((visible) => {
    windowVisible = visible
    if (visible) runPeriodicReensure()
  })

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
        pendingReconnectDiff: false,
        buildSkewed: false,
      })
    }
    for (const view of views) {
      if (view.status !== "unavailable") startRemoteStream(view.host)
    }
    renderMerged()
    // A home that bootstrapped already unavailable also needs steady-state
    // recovery, even though no stream failure drove it there.
    runPeriodicReensure()
  }

  const retryRemoteHomes = () => {
    for (const host of remoteOrder) {
      const home = remoteHomes.get(host)
      if (home !== undefined && home.status === "unreachable") {
        home.recoveryAttempts = 0
        home.recovering = false
        // An explicit retry is the person saying "I changed something" — which
        // is the only thing that can resolve skew, so it gets another look.
        home.buildSkewed = false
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
        pendingReconnectDiff: false,
        buildSkewed: false,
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
    // Remote homes are set up once, from the first bootstrap that got far
    // enough to read them. Their streams are independent of the local stream's
    // recovery cycles — including the cycle that never begins because the local
    // daemon is unavailable. Doing this after the check below made the local
    // daemon a bootstrap-time single point of failure for the remote
    // subsystem: no streams, no ensure loop, and no way back except the local
    // daemon recovering. That is the failure mode direct per-home bridges were
    // chosen over a local-daemon proxy to avoid.
    if (remoteOrder.length === 0 && result.remoteHomes.length > 0) {
      setupRemoteHomes(result.remoteHomes)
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

  // A daemon RPC bound for an unreachable remote home fails fast client-side
  // instead of hitting the bridge — its socket cannot answer. Matches the
  // daemon-rpc failure shape (`TendMutationError` / `daemon-unavailable`) the
  // UI already handles.
  const unreachableRemoteError = (
    home: string | undefined,
  ): TendMutationError | undefined => {
    if (home === undefined || !home.startsWith("ssh:")) return undefined
    const remote = remoteHomes.get(home.slice("ssh:".length))
    if (remote?.status !== "unreachable") return undefined
    return new TendMutationError(
      "daemon-unavailable",
      remote.issue?.message ??
        HOME_ISSUE_SAFE_MESSAGES["home-daemon-unreachable"],
    )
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
    const sessionId = typeof body.sessionId === "string" ? body.sessionId : undefined
    const home = sessionId === undefined ? undefined : homeForSession(sessionId)
    const unreachable = unreachableRemoteError(home)
    if (unreachable !== undefined) return Promise.reject(unreachable)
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

  const invokeContextAction = (
    contextId: string,
    actionId: string,
    data?: Readonly<Record<string, TendArtifactJsonValue>>,
  ) => {
    const home = homeForContext(contextId)
    const unreachable = unreachableRemoteError(home)
    if (unreachable !== undefined) return Promise.reject(unreachable)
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
        ...(home === undefined ? {} : { home }),
      },
      decodeContextActionResult,
    )
  }

  const sendSessionInput = (sessionId: string, input: string) => {
    const home = homeForSession(sessionId)
    const unreachable = unreachableRemoteError(home)
    if (unreachable !== undefined) return Promise.reject(unreachable)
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
    const unreachable = unreachableRemoteError(home)
    if (unreachable !== undefined) return Promise.reject(unreachable)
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

  const applyArtifactCanvasMarks = (
    sessionId: string,
    marks: TendArtifactCanvasMarks,
  ) => {
    const home = homeForSession(sessionId)
    const unreachable = unreachableRemoteError(home)
    if (unreachable !== undefined) return Promise.reject(unreachable)
    return daemonRpc.request(
      {
        method: "POST",
        path: `/v1/sessions/${encodeURIComponent(sessionId)}/artifacts/marks`,
        body: marks,
        allowedErrorStatuses: GENERAL_DAEMON_ERROR_STATUSES,
        ...(home === undefined ? {} : { home }),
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
    reviveSession: (sessionId) =>
      mutateSession("/v1/sessions/revive", { sessionId }),
    setSessionDisplayName: (sessionId, displayName) =>
      mutateSession("/v1/sessions/display-name", {
        sessionId,
        displayName,
      }),
    sendSessionInput,
    inspectArtifacts: (sessionId) => {
      const home = homeForSession(sessionId)
      const unreachable = unreachableRemoteError(home)
      if (unreachable !== undefined) return Promise.reject(unreachable)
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
    applyArtifactCanvasMarks,
    inspectContextBoard: (contextId) => {
      const home = homeForContext(contextId)
      const unreachable = unreachableRemoteError(home)
      if (unreachable !== undefined) return Promise.reject(unreachable)
      return daemonRpc.request(
        {
          method: "GET",
          path: `/v1/contexts/${encodeURIComponent(contextId)}/board`,
          allowedErrorStatuses: GENERAL_DAEMON_ERROR_STATUSES,
          ...(home === undefined ? {} : { home }),
        },
        decodeContextBoardView,
      )
    },
    inspectContextView: (contextId) => {
      const home = homeForContext(contextId)
      const unreachable = unreachableRemoteError(home)
      if (unreachable !== undefined) return Promise.reject(unreachable)
      return daemonRpc.request(
        {
          method: "GET",
          path: `/v1/contexts/${encodeURIComponent(contextId)}/view`,
          allowedErrorStatuses: GENERAL_DAEMON_ERROR_STATUSES,
          ...(home === undefined ? {} : { home }),
        },
        decodeContextViewModule,
      )
    },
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
