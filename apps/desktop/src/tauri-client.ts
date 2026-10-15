import type { Timers } from "../../../packages/protocol/src/timers"
import { decodeConversationReadFailure } from "../../../packages/protocol/src/conversation-pages"
import { decodeStationRefusal } from "../../../packages/protocol/src/station-refusals"
import { decodeIdentityRevisionMoved } from "../../../packages/protocol/src/identity-revision-wire"
import { MACHINE_UNAVAILABLE_CODE, TransientFailure } from "../../../packages/protocol/src/connection-state"
import { isStreamObjectContentType } from "../../../packages/protocol/src/stream-objects"
import { decodeStreamObjectBytes } from "../../../packages/protocol/src/stream-objects"

import { Channel, invoke as tauriInvoke } from "@tauri-apps/api/core"

import { createChatStreamConsumer } from "../../../packages/renderer/src/chat/chat-stream"

import {
  decodeNativeDiagnosticContext,
  type DiagnosticContextV1,
} from "../../../packages/protocol/src/diagnostic-context"
import { hasExactKeys, isRecord } from "../../../packages/protocol/src/wire-vocabulary"
import {
  createBoardStreamByteConsumer,
  type BoardStreamHandlers,
} from "../../../packages/renderer/src/boards/board-stream"
import { wireVerbs } from "../../../packages/renderer/src/client/shared-verbs"
import { createRideOut } from "../../../packages/protocol/src/ride-out"
import type {
  TendAttachmentEvent,
  TendAttachmentPort,
  TendClientPort,
  TendClientState,
  TendInitialSources,
  TendMailboxPage,
  TendReloadReceipt,
  TendSettings,
} from "../../../packages/protocol/src/client"
import { sameBuild } from "../../../packages/protocol/src/build-version"
import { STATION_VIEW_ROUTE_PATTERN } from "../../../packages/protocol/src/station-view-surface"
import { postIsolatedViewPort } from "../../../packages/renderer/src/stations/isolated-view-bridge"

const ATTACHMENT_UNAVAILABLE_MESSAGE =
  "The Tend session attachment is unavailable."
const INVALID_NATIVE_RESPONSE_MESSAGE =
  "Tend received an invalid response from its native service."
const DAEMON_STARTUP_GRACE_MS = 3_000
const MAX_STREAM_START_ATTEMPTS = 3
const MAX_CONNECTION_RECOVERY_ATTEMPTS = 2
const STREAM_RETRY_DELAYS_MS = [75, 150] as const
const CONNECTION_RECOVERY_DELAYS_MS = [250, 500] as const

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
  readonly initialSources?: TendInitialSources
  readonly daemon:
    | { readonly status: "joined" | "spawned" | "restarted" }
    | {
        readonly status: "unavailable"
        readonly issue: {
          readonly code: "daemon-unavailable" | "daemon-crashed"
          readonly message: string
        }
      }
}

export type NativeInvoke = (
  command:
    | "native_bootstrap"
    | "native_settings_get"
    | "native_settings_update"
    | "native_board_stream"
    | "native_board_stream_stop"
    | "native_conversation_stream_register"
    | "native_conversation_stream"
    | "native_conversation_stream_stop"
    | "native_daemon_request"
    | "native_daemon_request_register"
    | "native_daemon_request_cancel"
    | "native_attachment_attach"
    | "native_attachment_write"
    | "native_attachment_resize"
    | "native_attachment_detach",
  args?: Record<string, unknown>,
) => Promise<unknown>

export interface TauriTendClientPort extends TendClientPort {
  readonly refreshSettings: () => Promise<TendSettings>
}

export interface NativeBoardChannel {
  onmessage: (event: unknown) => void
}

export interface NativeAttachmentChannel {
  onmessage: (event: unknown) => void
}

export interface TauriTendClientOptions {
  readonly timers: Timers
  readonly mintInvocationId: () => string
  readonly createChannel?: () => NativeBoardChannel
  readonly createAttachmentChannel?: () => NativeAttachmentChannel
  readonly now?: () => number
  readonly waitBeforeConnectionRecovery?: (
    attemptNumber: number,
  ) => Promise<void>
  readonly waitBeforeStreamRetry?: (retryNumber: number) => Promise<void>
}

const invokeFromTauri: NativeInvoke = (command, args) =>
  tauriInvoke(command, args)

const createTauriChannel = (): NativeBoardChannel => new Channel<unknown>()

const createTauriAttachmentChannel = (): NativeAttachmentChannel =>
  new Channel<unknown>()

const isNonEmptyString = (value: unknown): value is string =>
  typeof value === "string" && value.length > 0

const isUnambiguousAbsolutePath = (value: unknown): value is string =>
  isNonEmptyString(value) && value.startsWith("/") && !value.includes("\0")

const containsControlCharacter = (value: string): boolean =>
  /[\u0000-\u001f\u007f-\u009f]/u.test(value)

const isPlainText = (value: unknown, maximumLength: number): value is string =>
  typeof value === "string" &&
  value.length > 0 &&
  value.length <= maximumLength &&
  value.trim().length > 0 &&
  !containsControlCharacter(value)

const isSafeLocalPosixDirectory = (value: unknown): value is string =>
  typeof value === "string" &&
  value.startsWith("/") &&
  value.length <= 4_096 &&
  !containsControlCharacter(value) &&
  value.split("/").every((part, index) => index === 0 || (part !== "." && part !== ".."))

const isByte = (value: unknown): value is number =>
  typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= 255

class AmbiguousProcedureOutcome extends TransientFailure {}

class DefinitiveProcedureRefusal extends Error {}

const acceptedDiagnosticContext = (
  diagnostics: unknown,
): DiagnosticContextV1 | undefined => {
  try {
    const outcome = decodeNativeDiagnosticContext(diagnostics)
    return outcome.kind === "valid"
      ? { schemaVersion: 1, traceparent: outcome.context.traceparent }
      : undefined
  } catch {
    return undefined
  }
}

const bridgeRequest = async (
  invoke: NativeInvoke,
  request: { method: "GET" | "POST"; path: string; body?: number[] },
  diagnostics?: unknown,
  signal?: AbortSignal,
): Promise<{ status: number; text: string; bytes: Uint8Array; contentType?: string }> => {
  const context = acceptedDiagnosticContext(diagnostics)
  signal?.throwIfAborted()
  const requestId = signal ? crypto.randomUUID() : undefined
  let cancellation: Promise<unknown> | undefined
  const cancel = () => {
    cancellation ??= invoke("native_daemon_request_cancel", { requestId }).catch(() => {})
  }
  if (requestId) {
    await invoke("native_daemon_request_register", { requestId })
    signal!.addEventListener("abort", cancel, { once: true })
    if (signal!.aborted) cancel()
  }
  let response: unknown
  try {
    signal?.throwIfAborted()
    response = await invoke("native_daemon_request", {
      request: context === undefined ? request : { ...request, diagnostics: context },
      ...(requestId ? { requestId } : {}),
    })
    signal?.throwIfAborted()
  } catch {
    signal?.throwIfAborted()
    throw new AmbiguousProcedureOutcome("Tend’s local service could not be reached. Retry to reconnect.")
  } finally {
    signal?.removeEventListener("abort", cancel)
    if (requestId) cancel()
    await cancellation
  }
  signal?.throwIfAborted()
  if (
    !isRecord(response) ||
    typeof response.status !== "number" ||
    !Array.isArray(response.body) ||
    !response.body.every(isByte)
  ) {
    throw new AmbiguousProcedureOutcome(INVALID_NATIVE_RESPONSE_MESSAGE)
  }
  const bytes = Uint8Array.from(response.body as number[])
  return {
    status: response.status,
    bytes,
    text: isStreamObjectContentType(typeof response.contentType === "string" ? response.contentType : undefined) ? "" : new TextDecoder("utf-8", { fatal: true }).decode(bytes),
    ...(typeof response.contentType === "string" ? { contentType: response.contentType } : {}),
  }
}

export const callProcedure = async (
  invoke: NativeInvoke,
  name: string,
  body: Record<string, unknown>,
  timers: Timers,
  diagnostics?: unknown,
  signal?: AbortSignal,
): Promise<unknown> => {
  const { status, text, bytes, contentType } = await bridgeRequest(
    invoke,
    {
      method: "POST",
      path: `/v1/rpc/${name}`,
      body: Array.from(new TextEncoder().encode(JSON.stringify(body))),
    },
    diagnostics,
    signal,
  )
  let payload: unknown
  try {
    signal?.throwIfAborted()
    payload = isStreamObjectContentType(contentType) ? await decodeStreamObjectBytes(bytes, { signal, timers }) : JSON.parse(text)
  } catch {
    signal?.throwIfAborted()
    throw new AmbiguousProcedureOutcome(INVALID_NATIVE_RESPONSE_MESSAGE)
  }
  if (status === 200) return payload
  if (
    status === 400 &&
    isRecord(payload) &&
    isRecord(payload.error) &&
    typeof payload.error.message === "string"
  ) {
    if (payload.error.code === MACHINE_UNAVAILABLE_CODE) throw new TransientFailure(payload.error.message)
    throw decodeIdentityRevisionMoved(payload.error.code, payload.error.moved) ?? decodeConversationReadFailure(payload.error.code, payload.error.message) ?? decodeStationRefusal(payload.error.code, payload.error.message) ?? new DefinitiveProcedureRefusal(payload.error.message)
  }
  if (
    status === 500 &&
    isRecord(payload) &&
    isRecord(payload.error) &&
    typeof payload.error.message === "string"
  ) {
    throw new AmbiguousProcedureOutcome(payload.error.message)
  }
  throw new AmbiguousProcedureOutcome(INVALID_NATIVE_RESPONSE_MESSAGE)
}

const decodeReloadReceipt = (value: unknown): TendReloadReceipt => {
  if (
    !isRecord(value) ||
    !hasExactKeys(value, ["fingerprint", "revision"]) ||
    typeof value.fingerprint !== "string" ||
    value.fingerprint.length === 0 ||
    !Number.isSafeInteger(value.revision) ||
    (value.revision as number) < 0
  ) {
    throw new AmbiguousProcedureOutcome(INVALID_NATIVE_RESPONSE_MESSAGE)
  }
  return {
    fingerprint: value.fingerprint,
    revision: value.revision as number,
  }
}

const OWN_MACHINE_PIN = "local"
const VIEW_ROUTE = new RegExp(STATION_VIEW_ROUTE_PATTERN)

const fetchViewBundleOverBridge = async (
  invoke: NativeInvoke,
  href: string,
): Promise<string> => {
  const { status, text } = await bridgeRequest(invoke, {
    method: "GET",
    path: href,
  })
  if (status !== 200) {
    throw new Error(
      "The Tend daemon no longer serves this view bundle. The board catches up on its next snapshot.",
    )
  }
  return text
}

const decodeAttachCommand = (
  value: unknown,
): { argv: string[]; env?: Record<string, string> } => {
  if (
    !isRecord(value) ||
    !Array.isArray(value.argv) ||
    value.argv.length === 0 ||
    value.argv.some((part) => typeof part !== "string" || part.length === 0) ||
    (value.env !== undefined &&
      (!isRecord(value.env) ||
        Object.values(value.env).some((entry) => typeof entry !== "string")))
  ) {
    throw new Error("The daemon answered a malformed attach command.")
  }
  return {
    argv: [...(value.argv as string[])],
    ...(value.env === undefined
      ? {}
      : { env: { ...(value.env as Record<string, string>) } }),
  }
}

const attachmentFailure = (): Extract<
  TendAttachmentEvent,
  { kind: "failed" }
> => ({
  kind: "failed",
  issue: {
    code: "attachment-unavailable",
    message: ATTACHMENT_UNAVAILABLE_MESSAGE,
  },
})

const decodeNativeAttachmentEvent = (value: unknown): TendAttachmentEvent => {
  if (!isRecord(value) || !isNonEmptyString(value.kind)) {
    return attachmentFailure()
  }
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
  return attachmentFailure()
}

const createNativeBoardTransportDecoder = (
  handlers: BoardStreamHandlers & { readonly timers: Timers },
) => {
  const bytes = createBoardStreamByteConsumer(
    handlers,
    "the native board transport",
  )
  return {
    receive: (event: unknown) => {
      if (
        isRecord(event) &&
        event.kind === "chunk" &&
        hasExactKeys(event, ["kind", "bytes"]) &&
        Array.isArray(event.bytes) &&
        event.bytes.every(isByte)
      ) {
        bytes.receive(Uint8Array.from(event.bytes))
        return
      }
      if (
        isRecord(event) &&
        event.kind === "closed" &&
        hasExactKeys(event, ["kind"])
      ) {
        bytes.closed()
        return
      }
      bytes.refuse("sent a malformed event")
    },
    closed: bytes.closed,
    cancel: bytes.cancel,
  }
}

const decodeNativeSettings = (value: unknown): TendSettings => {
  const keys = ["appearance", "stationsDirectory"]
  if (isRecord(value) && Object.hasOwn(value, "stationOrder")) {
    keys.push("stationOrder")
  }
  if (isRecord(value) && Object.hasOwn(value, "heartbeat")) {
    keys.push("heartbeat")
  }
  if (isRecord(value) && Object.hasOwn(value, "carryRoots")) {
    keys.push("carryRoots")
  }
  if (
    !isRecord(value) ||
    !hasExactKeys(value, keys) ||
    (value.appearance !== "light" && value.appearance !== "dark" && value.appearance !== "system") ||
    !isUnambiguousAbsolutePath(value.stationsDirectory)
  ) {
    throw new Error(
      "Tend received an invalid response from its native settings service.",
    )
  }
  return {
    appearance: value.appearance,
    stationsDirectory: value.stationsDirectory,
  }
}

const decodeNativeDaemon = (
  value: unknown,
): NativeBootstrapResult["daemon"] => {
  if (!isRecord(value) || !isNonEmptyString(value.status)) {
    throw new Error("invalid native daemon")
  }
  if (value.status === "joined" || value.status === "spawned" || value.status === "restarted") {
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
    (value.issue.code !== "daemon-unavailable" && value.issue.code !== "daemon-crashed") ||
    !isNonEmptyString(value.issue.message) ||
    value.issue.message.length > 512
  ) {
    throw new Error("invalid native daemon")
  }
  if (value.issue.code === "daemon-crashed") {
    return { status: "unavailable", issue: { code: "daemon-crashed", message: value.issue.message } }
  }
  return {
    status: "unavailable",
    issue: {
      code: "daemon-unavailable",
      message: "Tend’s local service could not be reached. Retry to reconnect.",
    },
  }
}

const decodeInitialSources = (value: unknown): TendInitialSources => {
  const keys = ["available", "outcome"]
  const hasPreparation = isRecord(value) && Object.hasOwn(value, "preparation")
  if (hasPreparation) keys.push("preparation")
  if (
    !isRecord(value) ||
    !hasExactKeys(value, keys) ||
    !Array.isArray(value.available) ||
    !isRecord(value.outcome) ||
    (hasPreparation &&
      (!isRecord(value.preparation) ||
        !hasExactKeys(value.preparation, ["script", "sourceDirectory"]) ||
        !isSafeLocalPosixDirectory(value.preparation.script) ||
        !isSafeLocalPosixDirectory(value.preparation.sourceDirectory)))
  ) {
    throw new Error("invalid initial sources")
  }
  const outcomeKeys = ["status"]
  const hasDetail = Object.hasOwn(value.outcome, "detail")
  if (hasDetail) outcomeKeys.push("detail")
  if (
    !hasExactKeys(value.outcome, outcomeKeys) ||
    (value.outcome.status !== "complete" &&
      value.outcome.status !== "skipped-existing" &&
      value.outcome.status !== "incomplete") ||
    (hasDetail && !isPlainText(value.outcome.detail, 512))
  ) {
    throw new Error("invalid initial sources")
  }
  const available = value.available.map((source) => {
    if (
      !isRecord(source) ||
      !hasExactKeys(source, ["name", "directory"]) ||
      !isPlainText(source.name, 128) ||
      !isSafeLocalPosixDirectory(source.directory)
    ) {
      throw new Error("invalid initial sources")
    }
    return { name: source.name, directory: source.directory }
  })
  return {
    available,
    outcome: {
      status: value.outcome.status,
      ...(hasDetail ? { detail: value.outcome.detail as string } : {}),
    },
    ...(hasPreparation
      ? {
          preparation: {
            script: (value.preparation as Record<string, unknown>).script as string,
            sourceDirectory: (value.preparation as Record<string, unknown>).sourceDirectory as string,
          },
        }
      : {}),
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
  const hasInitialSources = isRecord(value) && Object.hasOwn(value, "initialSources")
  if (hasInitialSources) {
    keys.push("initialSources")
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
    loginAutostartEnabled: value.loginAutostartEnabled,
    ...(hasInitialSources
      ? { initialSources: decodeInitialSources(value.initialSources) }
      : {}),
  }
}

const withSettings = (
  state: TendClientState,
  settings: TendSettings,
): TendClientState => ({ ...state, settings })

export const createTauriTendClient = (
  invoke: NativeInvoke = invokeFromTauri,
  options: TauriTendClientOptions,
): TauriTendClientPort => {
  interface AutomaticRecovery {
    readonly promise: Promise<void>
    readonly resolve: () => void
    readonly settings: TendSettings
    attemptActive: boolean
  }

  let state: TendClientState = { status: "connecting" }
  let initialSources: TendInitialSources | undefined
  let initialStart: Promise<void> | undefined
  let retryAttempt: Promise<void> | undefined
  let automaticRecovery: AutomaticRecovery | undefined
  let connectionRecoveryAttempts = 0
  let cancelBoardConsumer = () => {}
  let lastSnapshot: TendClientState["snapshot"]
  let streamAttempt = 0
  const listeners = new Set<() => void>()

  const notify = () => {
    for (const listener of listeners) listener()
  }

  const publish = (nextState: TendClientState) => {
    state = initialSources === undefined
      ? nextState
      : { ...nextState, initialSources }
    notify()
  }

  const replaceInitialSources = (next: TendInitialSources | undefined) => {
    initialSources = next
    if (next === undefined) {
      const { initialSources: _previous, ...withoutInitialSources } = state
      state = withoutInitialSources as TendClientState
      return
    }
    state = { ...state, initialSources: next }
  }

  const abortError = (): Error => {
    const error = new Error()
    error.name = "AbortError"
    return error
  }

  const waitWithAbort = <Value>(
    promise: Promise<Value>,
    signal?: AbortSignal,
  ): Promise<Value> => {
    if (signal?.aborted) return Promise.reject(abortError())
    return new Promise<Value>((resolve, reject) => {
      let settled = false
      const finish = (result: { value: Value } | { error: unknown }) => {
        if (settled) return
        settled = true
        signal?.removeEventListener("abort", abort)
        if ("value" in result) resolve(result.value)
        else reject(result.error)
      }
      const abort = () => finish({ error: abortError() })
      signal?.addEventListener("abort", abort, { once: true })
      promise.then(
        (value) => finish({ value }),
        (error) => finish({ error }),
      )
    })
  }

  const waitForReadySnapshot = (signal?: AbortSignal): Promise<void> => {
    if (state.status === "ready" && state.snapshot !== undefined) {
      return Promise.resolve()
    }
    return new Promise<void>((resolve, reject) => {
      if (signal?.aborted) {
        reject(abortError())
        return
      }
      const finish = (error?: Error) => {
        listeners.delete(listener)
        signal?.removeEventListener("abort", abort)
        if (error === undefined) resolve()
        else reject(error)
      }
      const listener = () => {
        if (state.status === "ready" && state.snapshot !== undefined) finish()
      }
      const abort = () => finish(abortError())
      listeners.add(listener)
      signal?.addEventListener("abort", abort, { once: true })
      listener()
    })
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

  let bootstrap: (silentRecovery?: AutomaticRecovery, manual?: boolean) => Promise<boolean>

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
      automaticRecovery = { promise, resolve, settings, attemptActive: false }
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
        void scheduleAutomaticRecovery(recovery.settings)
        return
      }
      if (automaticRecovery !== recovery) return
      const started = await bootstrap(recovery)
      if (automaticRecovery !== recovery) return
      recovery.attemptActive = false
      if (!started) void scheduleAutomaticRecovery(recovery.settings)
    })()
    return recovery.promise
  }

  const startBoardStream = (
    settings: TendSettings,
    startNumber = 1,
    readinessDeadline?: number,
  ) => {
    const attempt = ++streamAttempt
    cancelBoardConsumer()
    const streamId = crypto.randomUUID()
    let started = false
    let cancelAttempt = () => {}
    const isCurrent = () => attempt === streamAttempt
    const channel = (options.createChannel ?? createTauriChannel)()
    let receivedEvent = false
    const currentSettings = () => state.settings ?? settings
    const consumer = createNativeBoardTransportDecoder({
      buildRule: sameBuild,
      timers: options.timers,
      onSnapshot: (snapshot) => {
        if (!isCurrent()) return
        lastSnapshot = snapshot
        connectionRecoveryAttempts = 0
        finishAutomaticRecovery()
        publish({ status: "ready", settings: currentSettings(), snapshot })
      },
      onProtocolFailure: (detail, kind) => {
        if (!isCurrent()) return
        cancelAttempt()
        streamAttempt += 1
        finishAutomaticRecovery()
        publish(
          unavailableState(
            {
              code: "protocol-unavailable",
              message: `Tend received invalid board data (${detail}). Retry to reconnect.`,
            },
            currentSettings(),
          ),
        )
      },
      onBuildSkew: () => {
        if (!isCurrent()) return
        cancelAttempt()
        streamAttempt += 1
        finishAutomaticRecovery()
        publish(unavailableState(LOCAL_BUILD_SKEW_ISSUE, currentSettings()))
      },
      onClosed: () => {
        if (!isCurrent()) return
        cancelAttempt()
        if (lastSnapshot !== undefined) {
          void scheduleAutomaticRecovery(currentSettings())
          return
        }
        publish(unavailableState(lostConnectionIssue(), currentSettings()))
      },
    })
    cancelAttempt = () => {
      consumer.cancel()
      if (started) void invoke("native_board_stream_stop", { streamId }).catch(() => {})
    }
    cancelBoardConsumer = cancelAttempt
    channel.onmessage = (event) => {
      if (!isCurrent()) return
      receivedEvent = true
      consumer.receive(event)
    }
    void Promise.resolve()
      .then(() => {
        if (!isCurrent()) return
        started = true
        return invoke("native_board_stream", { channel, streamId })
      })
      .then(
        () => {
          if (isCurrent()) consumer.closed()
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
              if (isCurrent()) consumer.closed()
              return
            }
            if (!isCurrent()) return
            startBoardStream(settings, startNumber + 1, readinessDeadline)
            return
          }
          consumer.closed()
        },
      )
  }

  bootstrap = async (silentRecovery, manual = false) => {
    const bootstrapAttempt = ++streamAttempt
    cancelBoardConsumer()
    const isCurrentBootstrap = () => bootstrapAttempt === streamAttempt
    let payload: unknown
    try {
      payload = await invoke("native_bootstrap", manual ? { retry: true } : undefined)
    } catch {
      if (!isCurrentBootstrap()) return false
      if (silentRecovery !== undefined) return false
      publish(
        unavailableState({
          code: "daemon-unavailable",
          message:
            "Tend could not start its local service. Retry to try again.",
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
          message: INVALID_NATIVE_RESPONSE_MESSAGE,
        }),
      )
      return false
    }
    if (!isCurrentBootstrap()) return false
    if (silentRecovery !== undefined && automaticRecovery !== silentRecovery) {
      return false
    }
    replaceInitialSources(result.initialSources)
    if (result.daemon.status === "unavailable") {
      if (silentRecovery !== undefined && result.daemon.issue.code !== "daemon-crashed") return false
      if (result.daemon.issue.code === "daemon-crashed") finishAutomaticRecovery()
      publish(
        unavailableState(
          { code: result.daemon.issue.code, message: result.daemon.issue.message },
          result.settings,
        ),
      )
      return false
    }
    if (silentRecovery === undefined || result.daemon.status === "restarted") {
      publish({
        status: "connecting",
        settings: result.settings,
        ...(lastSnapshot === undefined ? {} : { snapshot: lastSnapshot }),
        ...(result.daemon.status === "restarted" ? { recovery: "daemon-restarted" } : {}),
      })
    }
    startBoardStream(
      result.settings,
      1,
      result.daemon.status === "spawned" || result.daemon.status === "restarted"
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
    retryAttempt ??= bootstrap(undefined, true)
      .then(() => undefined)
      .finally(() => {
        retryAttempt = undefined
      })
    return retryAttempt
  }

  const refreshSettings = async () => {
    const settings = decodeNativeSettings(await invoke("native_settings_get"))
    publish(withSettings(state, settings))
    return settings
  }

  const attachment: TendAttachmentPort = {
    attach: async ({ attachmentId, rows, cols, onEvent }) => {
      const channel = (
        options.createAttachmentChannel ?? createTauriAttachmentChannel
      )()
      channel.onmessage = (event) =>
        onEvent(decodeNativeAttachmentEvent(event))
      let command: { argv: string[]; env?: Record<string, string> }
      try {
        command = decodeAttachCommand(
          await callProcedure(invoke, "sessions.attach", { id: attachmentId }, options.timers),
        )
      } catch (error) {
        onEvent({
          kind: "failed",
          issue: {
            code: "attachment-unavailable",
            message:
              error instanceof Error && error.message.length > 0
                ? error.message
                : ATTACHMENT_UNAVAILABLE_MESSAGE,
          },
        })
        return
      }
      try {
        await invoke("native_attachment_attach", {
          attachmentId,
          argv: command.argv,
          ...(command.env === undefined ? {} : { env: command.env }),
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

  const machineOf = (stationId: string): string | undefined =>
    state.snapshot?.machinePins?.find((pin) => pin.stationId === stationId)?.pinned
  const runsIsolated = (stationId: string): boolean => machineOf(stationId) !== OWN_MACHINE_PIN
  const sharesMachine = (stationId: string, otherStationId: string): boolean => {
    const machine = machineOf(stationId)
    return machine !== undefined && machine === machineOf(otherStationId)
  }
  const fetchOwnViewBundle = async (href: string): Promise<string> => {
    const stationId = VIEW_ROUTE.exec(href)?.[1]
    if (stationId === undefined || runsIsolated(stationId)) throw new Error("A view from another machine runs only in an isolated frame.")
    return fetchViewBundleOverBridge(invoke, href)
  }

  const ports = wireVerbs((name, body, signal) =>
    callProcedure(invoke, name, body as Record<string, unknown>, options.timers, undefined, signal),
  createRideOut({ clock: { ...options.timers, now }, mintInvocationId: options.mintInvocationId }))
  return {
    getState: () => state,
    subscribe: (listener) => {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    start,
    retry,
    reloadStation: async (stationId, signal) => {
      const invocationId = options.mintInvocationId()
      let retryNumber = 0
      const acknowledgeAnswer = (): void => {
        void callProcedure(invoke, "host.reload", {
          stationId,
          invocationId,
          acknowledgeAnswer: true,
        }, options.timers).catch(() => undefined)
      }
      for (;;) {
        if (signal?.aborted) throw abortError()
        try {
          const receipt = decodeReloadReceipt(
            await waitWithAbort(
              callProcedure(invoke, "host.reload", {
                stationId,
                invocationId,
                retainAnswer: true,
              }, options.timers),
              signal,
            ),
          )
          acknowledgeAnswer()
          return receipt
        } catch (error) {
          if (signal?.aborted) throw abortError()
          if (error instanceof DefinitiveProcedureRefusal) {
            acknowledgeAnswer()
            throw error
          }
          if (!(error instanceof AmbiguousProcedureOutcome)) throw error
          publish(unavailableState(lostConnectionIssue()))
          retryNumber += 1
          await waitWithAbort(
            waitBeforeConnectionRecovery(retryNumber),
            signal,
          )
          await waitWithAbort(retry(), signal)
          await waitForReadySnapshot(signal)
        }
      }
    },
    releaseStation: ports.releaseStation,
    restartStation: ports.restartStation,
    listStations: ports.listStations,
    customizeStation: ports.customizeStation,
    configureStation: ports.configureStation,
    listCredentials: ports.listCredentials,
    enterCredential: ports.enterCredential,
    loadStation: ports.loadStation,
    stationHistory: ports.stationHistory,
    redialMachines: ports.redialMachines,
    listRequests: ports.listRequests,
    refuseRequest: ports.refuseRequest,
    configureStationDefaults: ports.configureStationDefaults,
    agents: ports.agents,
    patchBoard: ports.patchBoard,
    boardArchive: ports.boardArchive,
    boardComments: ports.boardComments,
    presence: ports.presence,
    boardCaptures: ports.boardCaptures,
    sessions: ports.sessions,
    machineFiles: ports.machineFiles,
    chat: {
      ...ports.chatVerbs,
      subscribe: (sessionId, handlers) => {
        let cancelled = false
        const streamId = crypto.randomUUID()
        const consumer = createChatStreamConsumer({
          buildRule: sameBuild,
          timers: options.timers,
          onLine: (line) => {
            if (!cancelled) handlers.onLine(line)
          },
          onProtocolFailure: detail => {
            if (cancelled) return
            cancelled = true
            if (handlers.onProtocolFailure !== undefined) handlers.onProtocolFailure(detail)
            else handlers.onClosed()
            void invoke("native_conversation_stream_stop", { streamId }).catch(() => {})
          },
          onClosed: () => {
            if (cancelled) return
            cancelled = true
            void invoke("native_conversation_stream_stop", { streamId }).catch(() => {})
            handlers.onClosed()
          },
        })
        const channel = (options.createChannel ?? createTauriChannel)()
        channel.onmessage = (event) => {
          if (cancelled || !isRecord(event)) return
          if (
            event.kind === "chunk" &&
            Array.isArray(event.bytes) &&
            event.bytes.every(isByte)
          ) {
            consumer.receive(Uint8Array.from(event.bytes as number[]))
          } else if (event.kind === "closed") {
            consumer.closed()
          }
        }
        const registered = invoke("native_conversation_stream_register", {
          streamId,
        })
        const streaming = registered.then(() =>
          invoke("native_conversation_stream", {
            sessionId,
            streamId,
            channel,
          }),
        )
        void streaming.then(
          () => {
            if (!cancelled) consumer.closed()
          },
          () => {
            if (!cancelled) consumer.closed()
          },
        )
        return () => {
          cancelled = true
          consumer.cancel()
          void registered.then(
            () =>
              invoke("native_conversation_stream_stop", { streamId }).catch(
                () => {},
              ),
            () => undefined,
          )
        }
      },
    },
    fetchViewBundle: fetchOwnViewBundle,
    isolatedViews: {
      frameUrl: "/isolated-view.html",
      postFrame: postIsolatedViewPort,
      fetchBundle: (href) => fetchViewBundleOverBridge(invoke, href),
      sharesMachine,
      runsIsolated,
    },
    dispatchAction: ports.dispatchAction,
    pressAction: ports.pressAction,
    stationPrograms: ports.stationPrograms,
    gateway: ports.gateway,
    composer: ports.composer,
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
