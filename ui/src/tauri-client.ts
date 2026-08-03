/**
 * The production client: the shell's native commands wrapped into the
 * `TendClientPort` the app holds.
 *
 * Bootstrap asks the shell to ensure a daemon and answer the settings; the
 * canvas stream rides a Tauri channel into the §7 decoder; the attachment
 * port is the shell's PTY. What failure looks like is this module's whole
 * craft:
 *
 * - A stream that dies before its first event retries briefly (the daemon
 *   may still be binding its socket after a spawn — the readiness grace).
 * - A stream that dies after a canvas was seen recovers silently, twice,
 *   before it admits unavailability — an upgrade handshake retires daemons
 *   mid-flight and the replacement is usually up in a breath.
 * - A daemon of a different build is named and never retried: retrying
 *   cannot change which binary is on the far end.
 */

import { Channel, invoke as tauriInvoke } from "@tauri-apps/api/core"

import { hasExactKeys, isRecord } from "../../src/wire-vocabulary"
import { createCanvasStreamConsumer } from "./canvas-stream"
import type {
  TendAttachmentEvent,
  TendAttachmentPort,
  TendClientPort,
  TendClientState,
  TendSettings,
} from "./client"

const ATTACHMENT_UNAVAILABLE_MESSAGE =
  "The Tend session attachment is unavailable."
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
    | "native_canvas_stream"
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

const isUnambiguousAbsolutePath = (value: unknown): value is string =>
  isNonEmptyString(value) && value.startsWith("/") && !value.includes("\0")

const isByte = (value: unknown): value is number =>
  typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= 255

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

const decodeNativeSettings = (value: unknown): TendSettings => {
  const keys = ["appearance", "contextsDirectory", "repositoryPath"]
  /* The shell still serializes the retired board flag when an old settings
     file carries it; tolerated and dropped here until the shell's settings
     surface is trimmed with the take-over work. */
  if (isRecord(value) && Object.hasOwn(value, "boardEnabled")) {
    keys.push("boardEnabled")
  }
  if (
    !isRecord(value) ||
    !hasExactKeys(value, keys) ||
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
      onProtocolFailure: (detail) => {
        if (!isCurrent()) return
        finishAutomaticRecovery()
        publish(
          unavailableState(
            {
              code: "protocol-unavailable",
              message: `Tend received invalid canvas data (${detail}). Retry to reconnect.`,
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
        /* The verdict is final and the stream that earned it is condemned:
           invalidate the attempt so the skewed daemon's next lines — a
           canvas this renderer was not built for, or a decode refusal that
           would re-collapse skew into retryable corruption — are never
           heard over it. */
        streamAttempt += 1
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
            startCanvasStream(settings, startNumber + 1, readinessDeadline)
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
          message: "Tend received an invalid response from its native service.",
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
    attach: async ({ attachmentId, rows, cols, onEvent }) => {
      const channel = (
        options.createAttachmentChannel ?? createTauriAttachmentChannel
      )()
      channel.onmessage = (event) =>
        onEvent(decodeNativeAttachmentEvent(event))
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
      return () => {
        listeners.delete(listener)
      }
    },
    start,
    retry,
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
