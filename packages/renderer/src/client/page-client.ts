import { decodeConversationReadFailure } from "../../../protocol/src/conversation-pages"
import { decodeStationRefusal } from "../../../protocol/src/station-refusals"
import { STREAM_OBJECT_ACCEPT, isStreamObjectContentType } from "../../../protocol/src/stream-objects"
import { decodeStreamObjectBytes, STREAM_INPUT_MAX_BYTES } from "../../../protocol/src/stream-objects"
import { readBoundedResponseBytes } from "../../../protocol/src/bounded-response"
/**
 * The HTTP client: the daemon's `/v1` routes over plain `fetch` from a page
 * the daemon (or the dev server's socket proxy) served — same origin,
 * relative paths, the wire decoders the app trusts.
 *
 * Two doors share it. The live harness rides the dev server's unix-socket
 * proxy with no credential (the socket holder is the user). The phone rides
 * the daemon's network arm, where the rule inverts: every `/v1` request
 * carries the session cookie the daemon set (HttpOnly — this code never
 * sees it, it only asks `fetch` to include it), a 401 `session-expired`
 * is quietly answered by proving the device again through the session
 * port, and a 401 `device-unpaired` means the daemon no longer knows this
 * device — the pairing screen's cue, never a retry's.
 *
 * Settings are the browser's guess. Terminal attachments stream a PTY held
 * by the daemon; the page only renders its output and forwards input.
 */

import { STATION_VIEW_ROUTE_PATTERN } from "../../../protocol/src/station-view-surface"
import {
  DEVICE_UNPAIRED_CODE,
  SESSION_EXPIRED_CODE,
  SESSION_PROOF_OUTDATED_CODE,
  SESSION_PROOF_OUTDATED_SENTENCE,
} from "../../../protocol/src/phone-gateway-wire"
import { createBoardStreamByteConsumer } from "../boards/board-stream"
import { createChatStreamConsumer } from "../chat/chat-stream"
import type { SessionPort } from "../shell/device-credential"
import type { FetchLike } from "../shell/pairing"
import type {
  TendChatPort,
  TendClientPort,
  TendClientState,
  TendReloadReceipt,
  TendSettings,
} from "../../../protocol/src/client"
import { wireVerbs } from "./shared-verbs"
import { wirePath } from "../shell/wire-path"
import { createPageAttachments } from "./page-attachments"
import { REOPEN_LADDER_MS } from "../../../protocol/src/backoff"

/** The daemon's own view route — the only address the credential rides to. */
const VIEW_ROUTE = new RegExp(STATION_VIEW_ROUTE_PATTERN)

export interface PageTendClientOptions {
  /** Native machine shell: keep authored source out of this key origin. */
  readonly isolateMachineViews?: boolean
  /** The session the network arm demands, renewed through here; absent on
   *  the socket proxy. */
  readonly session?: SessionPort
  /** Injected under test; the page's own `fetch` otherwise. */
  readonly fetch?: FetchLike
  /** Injected under test; the page's own clock otherwise. */
  readonly timers?: StreamTimers
  /** Connection metadata only: never credentials, URLs or conversation text. */
  readonly report?: (event: PageConnectionEvent) => void
}

export type PageConnectionEvent = {
  readonly stream: "board" | "chat"
  readonly outcome: "closed" | "transport-error" | "protocol-error" | "truncated" | "recovered"
  readonly elapsedMs: number
  readonly receivedBytes: number
  readonly httpStatus?: number
}

export type StreamTimers = {
  readonly setTimeout: (callback: () => void, ms: number) => unknown
  readonly clearTimeout: (handle: unknown) => void
}

const windowTimers: StreamTimers = {
  setTimeout: (callback, ms) => setTimeout(callback, ms),
  clearTimeout: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
}

/** The arm's 401 bodies, re-exported for existing client consumers. */
export { DEVICE_UNPAIRED_CODE, SESSION_EXPIRED_CODE, SESSION_PROOF_OUTDATED_CODE }
/** What the phone says when its app signs a proof older than the daemon
 *  accepts (LD-10a). Never "pair again": the key and the pairing stand. */
export const OUTDATED_SENTENCE = SESSION_PROOF_OUTDATED_SENTENCE
/** A session is renewed this long before the daemon would end it. */
export const SESSION_RENEW_AHEAD_MS = 10 * 60_000

/** The quiet re-opens after a stream ends while a bearer is held — one rung
 *  per ending, in order, before the ending is reported. Long enough to ride
 *  through a Mac reinstall (the daemon is down for a few seconds), short
 *  enough that a phone with a dead Mac still hears about it. */
export { REOPEN_LADDER_MS }

/** How long a quietly re-opened stream must stay up before the ladder
 *  starts over from its first rung. */
export const REOPEN_HEAL_MS = 30_000

/** The one refusal a phone must treat as "pair again", not "try again". */
export class DeviceUnpairedError extends Error {
  constructor(message = "This device is not paired with Tend.") {
    super(message)
    this.name = "DeviceUnpairedError"
  }
}

const refusalCode = (status: number, text: string): string | undefined => {
  if (status !== 401) return undefined
  try {
    const parsed = JSON.parse(text) as { error?: { code?: string } }
    return parsed.error?.code
  } catch {
    return undefined
  }
}
const isDeviceUnpaired = (status: number, text: string): boolean =>
  refusalCode(status, text) === DEVICE_UNPAIRED_CODE
const isSessionExpired = (status: number, text: string): boolean =>
  refusalCode(status, text) === SESSION_EXPIRED_CODE

/** Feeds a response body to a byte consumer until it ends or the caller
 *  loses interest — the one pump both streams ride. */
const pump = async (
  reader: ReadableStreamDefaultReader<Uint8Array>,
  consumer: { readonly receive: (bytes: Uint8Array) => void | Promise<void> },
  stopped: () => boolean,
): Promise<void> => {
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done || stopped()) return
      await consumer.receive(value)
    }
  } finally {
    await reader.cancel().catch(() => {})
    reader.releaseLock()
  }
}

export const createPageTendClient = (
  options: PageTendClientOptions = {},
): TendClientPort => {
  const doFetch: FetchLike =
    options.fetch ?? ((input, init) => fetch(input, init))
  const session = options.session
  const report = (event: PageConnectionEvent): void => {
    try { (options.report ?? (event => console.info("[tend connection]", event)))(event) }
    catch { /* Diagnostics never change connection behavior. */ }
  }

  /* The page has no settings document of its own: it follows the OS until
     a choice is made through this client (`updateSettings` below). */
  let settings: TendSettings = {
    appearance: "system",
    stationsDirectory: "~/.config/tend/stations",
  }
  let state: TendClientState = { status: "connecting", settings }
  const listeners = new Set<() => void>()
  const setState = (next: TendClientState): void => {
    state = next
    for (const listener of listeners) listener()
  }
  let reader: ReadableStreamDefaultReader<Uint8Array> | undefined
  let boardAbort: AbortController | undefined
  let cancelBoardConsumer = () => {}

  /* This app's proof is older than the daemon accepts: nothing opens until
     the app is updated, which relaunches the page. Without a session every
     route answers device-unpaired, and that is no verdict on this device. */
  let outdated = false
  const onOutdated = (): void => {
    if (outdated) return
    outdated = true
    timers.clearTimeout(renewTimer)
    clearReopen()
    attachment.stop()
    cancelBoardConsumer()
    void reader?.cancel().catch(() => {})
    setState({
      status: "unavailable",
      issue: { code: SESSION_PROOF_OUTDATED_CODE, message: OUTDATED_SENTENCE },
      settings,
      ...(state.snapshot === undefined ? {} : { snapshot: state.snapshot }),
    })
  }

  /** Any authenticated route answering device-unpaired unpairs the whole
   *  client, not just the one call. */
  const onUnpaired = (): void => {
    if (outdated) return
    if (state.status === "unavailable" && state.issue.code === DEVICE_UNPAIRED_CODE) return
    timers.clearTimeout(renewTimer)
    attachment.stop()
    cancelBoardConsumer()
    void reader?.cancel().catch(() => {})
    setState({
      status: "unavailable",
      issue: { code: DEVICE_UNPAIRED_CODE, message: "This device is no longer paired." },
      settings,
    })
  }

  /** Every route rides here so the cookie can never be forgotten. */
  const request = (
    path: string,
    init: {
      readonly method?: "GET" | "POST"
      readonly headers?: Record<string, string>
      readonly body?: string
      readonly signal?: AbortSignal
    } = {},
  ): Promise<Response> => doFetch(path, { ...init, credentials: "include" })

  const timers = options.timers ?? windowTimers
  /* One renewal at a time: every caller that meets an ended session waits
     on the same proof rather than racing the daemon with several. */
  let renewing: Promise<boolean> | undefined
  let renewTimer: unknown
  const scheduleRenewal = (expiresAt: number): void => {
    timers.clearTimeout(renewTimer)
    const wait = Math.max(1_000, expiresAt - Date.now() - SESSION_RENEW_AHEAD_MS)
    renewTimer = timers.setTimeout(() => {
      renewTimer = undefined
      void renew()
    }, wait)
  }
  /** Prove the device again; true when a fresh session is set. A daemon
   *  that no longer knows the device unpairs the client here. */
  const renew = (): Promise<boolean> => {
    if (session === undefined || outdated) return Promise.resolve(false)
    if (renewing !== undefined) return renewing
    renewing = session
      .open()
      .then((opening) => {
        switch (opening.kind) {
          case "opened":
            scheduleRenewal(opening.expiresAt)
            return true
          case "unpaired":
          case "refused":
            onUnpaired()
            return false
          case "outdated":
            onOutdated()
            return false
          case "unreachable":
            return false
        }
      })
      .finally(() => {
        renewing = undefined
      })
    return renewing
  }

  const rpc = async (name: string, body: object, signal?: AbortSignal, renewed = false): Promise<unknown> => {
    if (state.status === "unavailable") {
      if (state.issue.code === DEVICE_UNPAIRED_CODE) {
        throw new DeviceUnpairedError(state.issue.message)
      }
      throw new Error(
        state.issue.code === "daemon-unavailable"
          ? "Tend is reconnecting."
          : state.issue.message,
      )
    }
    signal?.throwIfAborted()
    const response = await request(wirePath(`/v1/rpc/${name}`), {
      method: "POST",
      headers: { "content-type": "application/json", accept: STREAM_OBJECT_ACCEPT },
      body: JSON.stringify(body),
      signal,
    })
    if (signal?.aborted) {
      await response.body?.cancel().catch(() => {})
      signal.throwIfAborted()
    }
    const encoded = isStreamObjectContentType(response.headers.get("content-type"))
    const bytes = encoded || signal ? await readBoundedResponseBytes(response, STREAM_INPUT_MAX_BYTES, signal) : undefined
    signal?.throwIfAborted()
    if (response.ok && encoded && bytes) return decodeStreamObjectBytes(bytes, { signal })
    const text = bytes ? new TextDecoder("utf-8", { fatal: true }).decode(bytes) : await response.text()
    if (!response.ok) {
      if (isDeviceUnpaired(response.status, text)) {
        onUnpaired()
        throw new DeviceUnpairedError()
      }
      if (!renewed && isSessionExpired(response.status, text) && (await renew())) {
        return rpc(name, body, signal, true)
      }
      let message = `${name} refused (${response.status})`
      let code: string | undefined
      try {
        const parsed = JSON.parse(text) as { error?: { message?: string; code?: string } }
        if (typeof parsed.error?.message === "string") message = parsed.error.message
        if (typeof parsed.error?.code === "string") code = parsed.error.code
      } catch {
        // The status line above already speaks.
      }
      throw decodeConversationReadFailure(code, message) ?? decodeStationRefusal(code, message) ?? new Error(message)
    }
    return text === "" ? {} : (JSON.parse(text) as unknown)
  }

  /* The verbs every transport speaks the same way, over `rpc`. */
  const ports = wireVerbs(rpc)

  const attachmentRequest = async (path: string, body: object, signal?: AbortSignal, renewed = false): Promise<Response> => {
    const response = await request(wirePath(path), {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), signal,
    })
    if (response.status !== 401) return response
    const text = await response.text()
    if (isDeviceUnpaired(response.status, text)) { onUnpaired(); throw new DeviceUnpairedError() }
    if (!renewed && isSessionExpired(response.status, text) && await renew()) {
      return attachmentRequest(path, body, signal, true)
    }
    return new Response(text, { status: response.status, headers: response.headers })
  }
  const attachment = createPageAttachments(attachmentRequest)

  /** The conversation surface over the same `/v1` routes the board rides —
   *  which is exactly the phone's proof: a page speaks the whole chat with
   *  zero new transport. */
  const chatPort: TendChatPort = {
    ...ports.chatVerbs,
    subscribe: (sessionId, handlers) => {
      let cancelled = false
      let disposed = false
      const abort = new AbortController()
      const startedAt = Date.now()
      let receivedBytes = 0
      let httpStatus: number | undefined
      const diagnostic: { outcome: PageConnectionEvent["outcome"] } = { outcome: "closed" }
      let reader: ReadableStreamDefaultReader<Uint8Array> | undefined
      const consumer = createChatStreamConsumer({
        onLine: (line) => {
          if (!cancelled) handlers.onLine(line)
        },
        onProtocolFailure: detail => {
          if (cancelled) return
          diagnostic.outcome = "protocol-error"
          cancelled = true
          abort.abort()
          void reader?.cancel().catch(() => {})
          if (handlers.onProtocolFailure !== undefined) handlers.onProtocolFailure(detail)
          else handlers.onClosed()
        },
        onClosed: () => {
          if (cancelled) return
          cancelled = true
          void reader?.cancel().catch(() => {})
          handlers.onClosed()
        },
      })
      void (async () => {
        try {
          let response = await request(
            wirePath(`/v1/sessions/${sessionId}/conversation/stream`),
            { signal: abort.signal },
          )
          if (response.status === 401 && isSessionExpired(401, await response.clone().text())) {
            if (!(await renew())) throw new Error("the session ended")
            response = await request(wirePath(`/v1/sessions/${sessionId}/conversation/stream`), { signal: abort.signal })
          }
          httpStatus = response.status
          if (!response.ok || response.body === null) {
            throw new Error(`the stream answered ${response.status}`)
          }
          reader = response.body.getReader()
          if (cancelled) {
            /* The unsubscribe raced the fetch: close what just opened. */
            await reader.cancel().catch(() => {})
            return
          }
          await pump(reader, { receive: bytes => { receivedBytes += bytes.byteLength; return consumer.receive(bytes) } }, () => cancelled)
        } catch {
          if (diagnostic.outcome !== "protocol-error") diagnostic.outcome = "transport-error"
        }
        if (!cancelled) await consumer.closed()
        if (!disposed) {
          report({ stream: "chat", outcome: diagnostic.outcome, elapsedMs: Date.now() - startedAt, receivedBytes, ...(httpStatus === undefined ? {} : { httpStatus }) })
        }
      })()
      return () => {
        disposed = true
        cancelled = true
        abort.abort()
        consumer.cancel()
        void reader?.cancel().catch(() => {})
      }
    },
  }

  /* Each open() belongs to a generation; whatever an older stream says after
     a newer one started is ignored, so a retry's cancel never doubles up. */
  let generation = 0
  /* Quiet re-opens climb a ladder: a revoked phone learns it is unpaired
     from the next answer, a reinstall's gap heals itself, and only an
     ending past the last rung is reported. After that the last rung keeps
     trying quietly. A stream that stays up resets the ladder. */
  let rung = 0
  let reportedUnavailable = false
  let reopenPending: unknown
  let reopenHealing: unknown
  const clearReopen = (): void => {
    timers.clearTimeout(reopenPending)
    timers.clearTimeout(reopenHealing)
    reopenPending = undefined
    reopenHealing = undefined
  }

  const disconnectedState = (snapshot = state.snapshot): TendClientState => ({
    status: "unavailable",
    issue: {
      code: "daemon-unavailable",
      message: "Tend could not be reached. Reconnecting…",
    },
    ...(snapshot === undefined ? {} : { snapshot }),
    settings,
  })

  const open = async (): Promise<void> => {
    if (outdated) return
    const epoch = ++generation
    cancelBoardConsumer()
    const abort = new AbortController()
    boardAbort = abort
    let activeReader: ReadableStreamDefaultReader<Uint8Array> | undefined
    const startedAt = Date.now()
    let receivedBytes = 0
    let httpStatus: number | undefined
    let finished = false
    const live = (): boolean =>
      epoch === generation && !finished &&
      !outdated &&
      !(
        state.status === "unavailable" &&
        (state.issue.code === DEVICE_UNPAIRED_CODE || state.issue.code === "daemon-build-skew")
      )
    const ended = (publishFailure: () => void, outcome: PageConnectionEvent["outcome"] = "closed"): void => {
      if (!live() || finished) return
      finished = true
      report({ stream: "board", outcome, elapsedMs: Date.now() - startedAt, receivedBytes, ...(httpStatus === undefined ? {} : { httpStatus }) })
      abort.abort()
      void activeReader?.cancel().catch(() => {})
      clearReopen()
      if (session !== undefined) {
        const last = REOPEN_LADDER_MS.length - 1
        const wait = REOPEN_LADDER_MS[Math.min(rung, last)]!
        if (rung < REOPEN_LADDER_MS.length) rung += 1
        else if (!reportedUnavailable) {
          reportedUnavailable = true
          publishFailure()
        }
        reopenPending = timers.setTimeout(() => {
          reopenPending = undefined
          void open()
        }, wait)
        return
      }
      publishFailure()
    }
    const consumer = createBoardStreamByteConsumer({
      onSnapshot: (snapshot) => {
        if (!live()) return
        setState({ status: "ready", snapshot, settings })
        if (rung > 0 && reopenHealing === undefined) {
          reopenHealing = timers.setTimeout(() => {
            report({ stream: "board", outcome: "recovered", elapsedMs: Date.now() - startedAt, receivedBytes })
            rung = 0
            reportedUnavailable = false
            reopenHealing = undefined
          }, REOPEN_HEAL_MS)
        }
      },
      onProtocolFailure: (detail, kind) => {
        if (!live()) return
        const publishFailure = () => setState({
          status: "unavailable",
          issue: { code: "protocol-unavailable", message: detail },
          ...(state.snapshot === undefined ? {} : { snapshot: state.snapshot }),
          settings,
        })
        if (kind === "truncated") {
          ended(publishFailure, "truncated")
        } else {
          // A complete invalid envelope stays a labeled refusal. Only a
          // transport ending mid-record is treated as an ordinary disconnect.
          finished = true
          clearReopen()
          abort.abort()
          void activeReader?.cancel().catch(() => {})
          report({ stream: "board", outcome: "protocol-error", elapsedMs: Date.now() - startedAt, receivedBytes, ...(httpStatus === undefined ? {} : { httpStatus }) })
          publishFailure()
        }
      },
      onBuildSkew: (buildId) => {
        if (!live()) return
        finished = true
        clearReopen()
        abort.abort()
        void activeReader?.cancel().catch(() => {})
        setState({
          status: "unavailable",
          issue: {
            code: "daemon-build-skew",
            message: `the daemon was built from ${buildId}`,
          },
          settings,
          ...(state.snapshot === undefined ? {} : { snapshot: state.snapshot }),
        })
      },
      onClosed: () =>
        ended(() => setState(disconnectedState())),
    })
    cancelBoardConsumer = () => { consumer.cancel(); abort.abort(); void activeReader?.cancel().catch(() => {}) }
    try {
      const response = await request(wirePath("/v1/board/stream"), { signal: abort.signal })
      if (epoch !== generation) {
        await response.body?.cancel().catch(() => {})
        return
      }
      httpStatus = response.status
      if (!response.ok || response.body === null) {
        const text = await response.text()
        if (isDeviceUnpaired(response.status, text)) {
          throw new DeviceUnpairedError()
        }
        if (isSessionExpired(response.status, text)) {
          /* The session ended (an hour passed, or the daemon restarted):
             prove again and open the same stream, this generation. */
          if (await renew()) {
            if (epoch !== generation) return
            generation -= 1
            return open()
          }
          /* `renew` already moved a refused or forgotten device to the
             unpaired state. An unreachable proof is only a dropped stream. */
          if (!live()) return
          throw new Error("the stream closed")
        }
        throw new Error(`the stream answered ${response.status}`)
      }
      activeReader = response.body.getReader()
      reader = activeReader
      await pump(activeReader, { receive: bytes => { receivedBytes += bytes.byteLength; return consumer.receive(bytes) } }, () => epoch !== generation)
      await consumer.closed()
    } catch (error) {
      if (error instanceof DeviceUnpairedError) {
        if (epoch !== generation) return
        setState({
          status: "unavailable",
          issue: { code: DEVICE_UNPAIRED_CODE, message: error.message },
          settings,
        })
        return
      }
      ended(() => setState(disconnectedState()), "transport-error")
    }
  }

  // pageshow, visibilitychange and online can arrive together on iPadOS.
  // Fence the old stream before any await and share the replacement attempt.
  let retrying: Promise<void> | undefined
  const retry = (): Promise<void> => {
    if (outdated) return Promise.resolve()
    if (retrying !== undefined) return retrying
    const snapshot = state.snapshot
    generation += 1
    cancelBoardConsumer()
    boardAbort?.abort()
    void reader?.cancel().catch(() => {})
    reader = undefined
    clearReopen()
    rung = 0
    reportedUnavailable = false
    // Resume uses this same entry point as the Retry button. A routine refresh
    // of a healthy page must not invent an outage while headers are pending.
    // Existing failures stay visible until a fresh snapshot establishes recovery.
    if (state.status !== "ready") {
      setState(snapshot === undefined ? { status: "connecting", settings } : disconnectedState(snapshot))
    }
    retrying = Promise.resolve().then(async () => {
      if (session !== undefined) await renew()
      void open()
    }).finally(() => { retrying = undefined })
    return retrying
  }

  const fetchViewBundleRaw = async (href: string, renewed = false): Promise<string> => {
    /* A snapshot names the bundle; only the daemon's own route may ride
       the session cookie — an href pointing anywhere else is refused. */
    if (!VIEW_ROUTE.test(href)) {
      throw new Error("the view bundle's address is not the daemon's")
    }
    const response = await request(wirePath(href))
    const text = await response.text()
    if (!response.ok) {
      if (isDeviceUnpaired(response.status, text)) {
        onUnpaired()
        throw new DeviceUnpairedError()
      }
      if (!renewed && isSessionExpired(response.status, text)) {
        if (await renew()) return fetchViewBundleRaw(href, true)
        if (state.status === "unavailable" && state.issue.code === DEVICE_UNPAIRED_CODE) {
          throw new DeviceUnpairedError()
        }
      }
      throw new Error(`the view bundle answered ${response.status}`)
    }
    return text
  }

  return {
    getState: () => state,
    subscribe: (listener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    start: async () => {
      /* A phone proves itself before its first request; the socket proxy
         has nothing to prove. A proof that cannot reach the daemon still
         lets the stream try — its ladder reports honestly. */
      if (session !== undefined) await renew()
      void open()
    },
    retry,
    updateSettings: async (next) => {
      settings = next
      if (state.status === "ready") setState({ ...state, settings })
    },
    reloadStation: async (stationId, expectedFingerprint) =>
      (await rpc("host.reload", {
        stationId,
        expectedFingerprint,
      })) as TendReloadReceipt,
    releaseStation: ports.releaseStation,
    listStations: ports.listStations,
    customizeStation: ports.customizeStation,
    configureStation: ports.configureStation,
    repairStation: ports.repairStation,
    listCredentials: ports.listCredentials,
    enterCredential: ports.enterCredential,
    loadStation: ports.loadStation,
    stationHistory: ports.stationHistory,
    listRequests: ports.listRequests,
    refuseRequest: ports.refuseRequest,
    configureStationDefaults: ports.configureStationDefaults,
    agents: ports.agents,
    patchBoard: ports.patchBoard,
    boardArchive: ports.boardArchive,
    boardComments: ports.boardComments,
    presence: ports.presence,
    sessions: ports.sessions,
    machineFiles: ports.machineFiles,
    attachment,
    chat: chatPort,
    fetchViewBundle: (href) => options.isolateMachineViews
      ? Promise.reject(new Error("Machine views run only in an isolated frame."))
      : fetchViewBundleRaw(href),
    ...(options.isolateMachineViews ? { isolatedViews: { frameUrl: "/isolated-view.html", fetchBundle: (href: string) => fetchViewBundleRaw(href) } } : {}),
    dispatchAction: ports.dispatchAction,
    stationPrograms: ports.stationPrograms,
    gateway: ports.gateway,
    composer: ports.composer,
  }
}
