/**
 * The production client: the shell's native commands wrapped into the
 * `TendClientPort` the app holds.
 *
 * Bootstrap asks the shell to ensure a daemon and answer the settings; the
 * board stream rides a Tauri channel into the §7 decoder; the attachment
 * port is the shell's PTY. What failure looks like is this module's whole
 * craft:
 *
 * - A stream that dies before its first event retries briefly (the daemon
 *   may still be binding its socket after a spawn — the readiness grace).
 * - A stream that dies after a board was seen recovers silently, twice,
 *   before it admits unavailability — an upgrade handshake retires daemons
 *   mid-flight and the replacement is usually up in a breath.
 * - A daemon of a different build is named and never retried: retrying
 *   cannot change which binary is on the far end.
 */

import { Channel, invoke as tauriInvoke } from "@tauri-apps/api/core"

import { createChatStreamConsumer } from "./chat/chat-stream"

import { hasExactKeys, isRecord } from "../../src/wire-vocabulary"
import {
  createBoardStreamConsumer,
  type BoardStreamHandlers,
} from "./board-stream"
import type {
  TendArchivedSession,
  TendAttachmentEvent,
  TendAttachmentPort,
  TendClientPort,
  TendClientState,
  TendMailboxPage,
  TendMessageAuthor,
  TendReloadReceipt,
  TendSettings,
} from "./client"

const ATTACHMENT_UNAVAILABLE_MESSAGE =
  "The Tend session attachment is unavailable."
const INVALID_NATIVE_RESPONSE_MESSAGE =
  "Tend received an invalid response from its native service."
const DAEMON_STARTUP_GRACE_MS = 3_000
const MAX_STREAM_START_ATTEMPTS = 3
const MAX_CONNECTION_RECOVERY_ATTEMPTS = 2
const STREAM_RETRY_DELAYS_MS = [75, 150] as const
const CONNECTION_RECOVERY_DELAYS_MS = [250, 500] as const
const MAX_BOARD_STREAM_BUFFER_LENGTH = 4 * 1024 * 1024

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
    | { readonly status: "joined" | "spawned" }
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
    | "native_board_stream"
    | "native_conversation_stream"
    | "native_conversation_stream_stop"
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

export interface NativeBoardChannel {
  onmessage: (event: unknown) => void
}

export interface NativeAttachmentChannel {
  onmessage: (event: unknown) => void
}

export interface TauriTendClientOptions {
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

const isByte = (value: unknown): value is number =>
  typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= 255

class AmbiguousProcedureOutcome extends Error {}

class DefinitiveProcedureRefusal extends Error {}

/**
 * One request over the shell's unary bridge, its response shape-checked and
 * its bytes decoded to text — the leg every bridge read shares before the
 * caller judges the status. Anything malformed between here and the daemon
 * is named as the native service's problem, not the caller's.
 */
const bridgeRequest = async (
  invoke: NativeInvoke,
  request: { method: "GET" | "POST"; path: string; body?: number[] },
): Promise<{ status: number; text: string }> => {
  const response = await invoke("native_daemon_request", { request }).catch(
    () => {
      throw new AmbiguousProcedureOutcome(
        "Tend’s local service could not be reached. Retry to reconnect.",
      )
    },
  )
  if (
    !isRecord(response) ||
    typeof response.status !== "number" ||
    !Array.isArray(response.body) ||
    !response.body.every(isByte)
  ) {
    throw new AmbiguousProcedureOutcome(INVALID_NATIVE_RESPONSE_MESSAGE)
  }
  return {
    status: response.status,
    text: new TextDecoder().decode(Uint8Array.from(response.body as number[])),
  }
}

/**
 * One §7 procedure call over the shell's unary bridge: message in, JSON
 * answer out, a 400's speakable message rethrown as the Error the caller
 * shows.
 */
const callProcedure = async (
  invoke: NativeInvoke,
  name: string,
  body: Record<string, unknown>,
): Promise<unknown> => {
  const { status, text } = await bridgeRequest(invoke, {
    method: "POST",
    path: `/v1/rpc/${name}`,
    body: Array.from(new TextEncoder().encode(JSON.stringify(body))),
  })
  let payload: unknown
  try {
    payload = JSON.parse(text)
  } catch {
    throw new AmbiguousProcedureOutcome(INVALID_NATIVE_RESPONSE_MESSAGE)
  }
  if (status === 200) return payload
  if (
    status === 400 &&
    isRecord(payload) &&
    isRecord(payload.error) &&
    typeof payload.error.message === "string"
  ) {
    throw new DefinitiveProcedureRefusal(payload.error.message)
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

/**
 * One §8 view-bundle read over the same unary bridge: a bodiless GET at the
 * snapshot's own `view.href`, answered with the built JavaScript. The bundle
 * is immutable per fingerprint, so a non-200 means the daemon moved on — the
 * snapshot that carried this href is stale, and the sentence says so instead
 * of pretending the daemon is gone.
 */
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

const decodeArchivedSessions = (
  value: unknown,
): readonly TendArchivedSession[] => {
  if (!isRecord(value) || !Array.isArray(value.sessions)) {
    throw new Error("The daemon answered a malformed archived-sessions list.")
  }
  return value.sessions.map((entry) => {
    if (
      !isRecord(entry) ||
      typeof entry.contextId !== "string" ||
      typeof entry.id !== "string" ||
      typeof entry.displayName !== "string"
    ) {
      throw new Error("The daemon answered a malformed archived-sessions list.")
    }
    return {
      contextId: entry.contextId,
      id: entry.id,
      displayName: entry.displayName,
    }
  })
}

const decodeMessageAuthor = (value: unknown): TendMessageAuthor => {
  if (isRecord(value)) {
    if (value.kind === "user") return { kind: "user" }
    if (value.kind === "agent" && typeof value.sessionId === "string") {
      return { kind: "agent", sessionId: value.sessionId }
    }
    if (value.kind === "context" && typeof value.contextId === "string") {
      return { kind: "context", contextId: value.contextId }
    }
  }
  throw new Error("The daemon answered a malformed mailbox page.")
}

const decodeMailboxPage = (value: unknown): TendMailboxPage => {
  if (
    !isRecord(value) ||
    !Array.isArray(value.messages) ||
    typeof value.nextRevision !== "number"
  ) {
    throw new Error("The daemon answered a malformed mailbox page.")
  }
  return {
    messages: value.messages.map((entry) => {
      if (
        !isRecord(entry) ||
        typeof entry.id !== "string" ||
        typeof entry.revision !== "number" ||
        typeof entry.body !== "string" ||
        typeof entry.createdAt !== "string"
      ) {
        throw new Error("The daemon answered a malformed mailbox page.")
      }
      return {
        id: entry.id,
        revision: entry.revision,
        from: decodeMessageAuthor(entry.from),
        body: entry.body,
        createdAt: entry.createdAt,
      }
    }),
    nextRevision: value.nextRevision,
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

/**
 * The native shell forwards the daemon's NDJSON body as byte chunks. This
 * adapter owns only that transport framing; the board consumer below remains
 * the single authority for the decoded wire vocabulary. Its framing rules
 * match the in-process daemon client: fatal UTF-8, a bounded buffer, and a
 * newline after every record.
 */
const createNativeBoardTransportDecoder = (
  handlers: BoardStreamHandlers,
) => {
  const decoder = new TextDecoder("utf-8", { fatal: true })
  let buffered = ""
  let terminal = false

  const fail = (detail: string) => {
    if (terminal) return
    terminal = true
    handlers.onProtocolFailure(detail)
  }
  const wireConsumer = createBoardStreamConsumer({
    ...handlers,
    onProtocolFailure: fail,
    onBuildSkew: (buildId) => {
      if (terminal) return
      terminal = true
      handlers.onBuildSkew(buildId)
    },
  })

  const receiveLine = (line: string): boolean => {
    if (
      line.length === 0 ||
      line.length > MAX_BOARD_STREAM_BUFFER_LENGTH
    ) {
      fail("the native board transport sent an invalid NDJSON line")
      return false
    }
    let event: unknown
    try {
      event = JSON.parse(line)
    } catch {
      fail("the native board transport sent malformed NDJSON")
      return false
    }
    wireConsumer.receive(event)
    return !terminal
  }

  const receiveCompleteLines = (): boolean => {
    let newline = buffered.indexOf("\n")
    while (newline >= 0) {
      const line = buffered.slice(0, newline)
      buffered = buffered.slice(newline + 1)
      if (!receiveLine(line)) return false
      newline = buffered.indexOf("\n")
    }
    return true
  }

  const finish = () => {
    if (terminal) return
    try {
      buffered += decoder.decode()
    } catch {
      fail("the native board transport sent invalid UTF-8")
      return
    }
    if (!receiveCompleteLines()) return
    if (buffered.length > MAX_BOARD_STREAM_BUFFER_LENGTH) {
      fail("the native board transport exceeded its NDJSON buffer limit")
      return
    }
    if (buffered.length !== 0) {
      fail("the native board transport ended without an NDJSON newline")
      return
    }
    terminal = true
    wireConsumer.closed()
  }

  return {
    receive: (event: unknown) => {
      if (terminal) return
      if (
        isRecord(event) &&
        event.kind === "chunk" &&
        hasExactKeys(event, ["kind", "bytes"]) &&
        Array.isArray(event.bytes) &&
        event.bytes.every(isByte)
      ) {
        try {
          buffered += decoder.decode(Uint8Array.from(event.bytes), {
            stream: true,
          })
        } catch {
          fail("the native board transport sent invalid UTF-8")
          return
        }
        if (!receiveCompleteLines()) return
        if (buffered.length > MAX_BOARD_STREAM_BUFFER_LENGTH) {
          fail("the native board transport exceeded its NDJSON buffer limit")
          return
        }
        return
      }
      if (
        isRecord(event) &&
        event.kind === "closed" &&
        hasExactKeys(event, ["kind"])
      ) {
        finish()
        return
      }
      fail("the native board transport sent a malformed event")
    },
    closed: finish,
  }
}

const decodeNativeSettings = (value: unknown): TendSettings => {
  const keys = ["appearance", "contextsDirectory"]
  /* The shell still serializes the retired board flag when an old settings
     file carries it; tolerated and dropped here until the shell's settings
     surface is trimmed with the take-over work. */
  if (isRecord(value) && Object.hasOwn(value, "boardEnabled")) {
    keys.push("boardEnabled")
  }
  /* The retired ordering policy, tolerated and dropped the same way: the
     Board is deterministic and dragging owns the order now. */
  if (isRecord(value) && Object.hasOwn(value, "contextOrder")) {
    keys.push("contextOrder")
  }
  if (
    !isRecord(value) ||
    !hasExactKeys(value, keys) ||
    (value.appearance !== "light" && value.appearance !== "dark") ||
    !isUnambiguousAbsolutePath(value.contextsDirectory)
  ) {
    throw new Error(
      "Tend received an invalid response from its native settings service.",
    )
  }
  return {
    appearance: value.appearance,
    contextsDirectory: value.contextsDirectory,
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
      message: "Tend’s local service could not be reached. Retry to reconnect.",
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

  const notify = () => {
    for (const listener of listeners) listener()
  }

  const publish = (nextState: TendClientState) => {
    state = nextState
    notify()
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

  let bootstrap: (silentRecovery?: AutomaticRecovery) => Promise<boolean>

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
    const isCurrent = () => attempt === streamAttempt
    const channel = (options.createChannel ?? createTauriChannel)()
    let receivedEvent = false
    /* The settings as they stand now, not as they stood when this stream
       opened. A snapshot arrives on every board tick, and republishing the
       booted-with settings under it silently undid whatever the person had
       just saved — the appearance they chose snapped back a tick later. The
       stream's own copy remains the fallback for a state that has none. */
    const currentSettings = () => state.settings ?? settings
    const consumer = createNativeBoardTransportDecoder({
      onSnapshot: (snapshot) => {
        if (!isCurrent()) return
        lastSnapshot = snapshot
        connectionRecoveryAttempts = 0
        finishAutomaticRecovery()
        publish({ status: "ready", settings: currentSettings(), snapshot })
      },
      onProtocolFailure: (detail) => {
        if (!isCurrent()) return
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
      /* The daemon outlives the application, and the shell joins any daemon
         whose health probe passes — so a build left running by a previous
         install gets adopted, answers protocol 1, and then speaks a board
         this renderer was not built for. Naming it is the whole fix: the
         person needs to replace the daemon, and no amount of retrying does
         that. */
      onBuildSkew: () => {
        if (!isCurrent()) return
        /* The verdict is final and the stream that earned it is condemned:
           invalidate the attempt so the skewed daemon's next lines — a
           board this renderer was not built for, or a decode refusal that
           would re-collapse skew into retryable corruption — are never
           heard over it. */
        streamAttempt += 1
        finishAutomaticRecovery()
        publish(unavailableState(LOCAL_BUILD_SKEW_ISSUE, currentSettings()))
      },
      onClosed: () => {
        if (!isCurrent()) return
        if (lastSnapshot !== undefined) {
          void scheduleAutomaticRecovery(currentSettings())
          return
        }
        publish(unavailableState(lostConnectionIssue(), currentSettings()))
      },
    })
    channel.onmessage = (event) => {
      receivedEvent = true
      consumer.receive(event)
    }
    void Promise.resolve()
      .then(() => invoke("native_board_stream", { channel }))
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
    startBoardStream(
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
    retryAttempt ??= bootstrap()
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
    /* Take-over reaches the wire like everything else (§10): ask the daemon
       for the AttachCommand, then hand exactly that argv to the shell's
       PTY — the app knows nothing of the terminal behind the string. */
    attach: async ({ attachmentId, rows, cols, onEvent }) => {
      const channel = (
        options.createAttachmentChannel ?? createTauriAttachmentChannel
      )()
      channel.onmessage = (event) =>
        onEvent(decodeNativeAttachmentEvent(event))
      /* Two failure faces, on purpose: the daemon's refusal is a
         diagnosis ("revive it first", "the adapter is gone") and reaches
         the person verbatim; the shell's PTY machinery failing is
         transport, and native detail stays behind the one fixed
         sentence. */
      let command: { argv: string[]; env?: Record<string, string> }
      try {
        command = decodeAttachCommand(
          await callProcedure(invoke, "sessions.attach", { id: attachmentId }),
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
    reloadContext: async (contextId, expectedFingerprint, signal) => {
      const invocationId = crypto.randomUUID()
      let retryNumber = 0
      const acknowledgeAnswer = (): void => {
        /* Losing this release is safe: the durable answer remains retained.
           It must not hold the accepted pair's publication fence open. */
        void callProcedure(invoke, "host.reload", {
          contextId,
          expectedFingerprint,
          invocationId,
          acknowledgeAnswer: true,
        }).catch(() => undefined)
      }
      for (;;) {
        if (signal?.aborted) throw abortError()
        try {
          const receipt = decodeReloadReceipt(
            await waitWithAbort(
              callProcedure(invoke, "host.reload", {
                contextId,
                expectedFingerprint,
                invocationId,
                retainAnswer: true,
              }),
              signal,
            ),
          )
          if (receipt.fingerprint !== expectedFingerprint) {
            throw new AmbiguousProcedureOutcome(INVALID_NATIVE_RESPONSE_MESSAGE)
          }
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
    /* One shot, no invocation id: the pin is a durable fact the next
       snapshot reports, so an answer lost in flight is read off the board
       rather than replayed from a receipt. */
    releaseContext: async (contextId) => {
      await callProcedure(invoke, "host.release", { contextId })
    },
    sessions: {
      kill: async (id) => {
        await callProcedure(invoke, "sessions.kill", { id })
      },
      revive: async (id) => {
        await callProcedure(invoke, "sessions.revive", { id })
      },
      move: async (id, contextId) => {
        await callProcedure(invoke, "sessions.move", { id, contextId })
      },
      archive: async (id) => {
        await callProcedure(invoke, "sessions.archive", { id })
      },
      restore: async (id) => {
        await callProcedure(invoke, "sessions.restore", { id })
      },
      rename: async (id, displayName) => {
        await callProcedure(invoke, "sessions.rename", { id, displayName })
      },
      send: async (id, body) => {
        await callProcedure(invoke, "sessions.send", { id, body })
      },
      messages: async (id, afterRevision) =>
        decodeMailboxPage(
          await callProcedure(invoke, "sessions.messages", {
            id,
            afterRevision,
          }),
        ),
      archived: async () =>
        decodeArchivedSessions(
          await callProcedure(invoke, "sessions.archived", {}),
        ),
    },
    /* The conversation surface (chat-surface S7): the stream rides its own
       native channel — same replace-and-cancel slot discipline as the
       board's — and the verbs ride the unary bridge like every other. */
    chat: {
      subscribe: (sessionId, handlers) => {
        let cancelled = false
        const consumer = createChatStreamConsumer({
          onLine: (line) => {
            if (!cancelled) handlers.onLine(line)
          },
          onProtocolFailure: () => {
            if (!cancelled) handlers.onClosed()
          },
          onClosed: () => {
            if (!cancelled) handlers.onClosed()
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
        void invoke("native_conversation_stream", { sessionId, channel }).then(
          () => {
            if (!cancelled) consumer.closed()
          },
          () => {
            if (!cancelled) consumer.closed()
          },
        )
        return () => {
          cancelled = true
          /* Folding the stage must CLOSE the native stream, not merely go
             deaf to it — a daemon subscription with no listener is a leak.
             Safe against the replace-and-cancel slot because React runs the
             old panel's cleanup before the next panel's effect opens. */
          void invoke("native_conversation_stream_stop").catch(() => {})
        }
      },
      transcript: (sessionId) =>
        callProcedure(invoke, "sessions.transcript", { id: sessionId }),
      prompt: async (sessionId, input) => {
        await callProcedure(invoke, "sessions.prompt", {
          id: sessionId,
          ...input,
        })
      },
      abort: async (sessionId) => {
        await callProcedure(invoke, "sessions.abort", { id: sessionId })
      },
      respond: async (sessionId, requestId, response) => {
        await callProcedure(invoke, "sessions.respond", {
          id: sessionId,
          requestId,
          response,
        })
      },
      configure: async (sessionId, change) => {
        await callProcedure(invoke, "sessions.configure", {
          id: sessionId,
          ...change,
        })
      },
      agentInfo: (sessionId) =>
        callProcedure(invoke, "sessions.agentInfo", { id: sessionId }),
    },
    fetchViewBundle: (href) => fetchViewBundleOverBridge(invoke, href),
    /* The §8 dispatcher: the context's own action route, the answer's JSON
       as the resolution, a 400's speakable sentence as the rejection —
       callProcedure's whole craft, reused. */
    dispatchAction: async (contextId, action, input) =>
      (await callProcedure(
        invoke,
        `actions.${contextId}.${action}`,
        input as Record<string, unknown>,
      )) as object,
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
