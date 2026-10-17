import { decodeConversationReadFailure } from "../../../protocol/src/conversation-pages"
import { decodeStationRefusal } from "../../../protocol/src/station-refusals"
import { decodeIdentityRevisionMoved } from "../../../protocol/src/identity-revision-wire"
import { MACHINE_UNAVAILABLE_CODE, TransientFailure } from "../../../protocol/src/connection-state"
import { STREAM_OBJECT_ACCEPT, isStreamObjectContentType } from "../../../protocol/src/stream-objects"
import { decodeStreamObjectBytes, STREAM_INPUT_MAX_BYTES } from "../../../protocol/src/stream-objects"
import { readBoundedResponseBytes } from "../../../protocol/src/bounded-response"
import { isRecord, TEND_BUILD_ID } from "../../../protocol/src/wire-vocabulary"

import { STATION_VIEW_ROUTE_PATTERN } from "../../../protocol/src/station-view-surface"
import {
  DEVICE_UNPAIRED_CODE,
  errorCodeOfBody,
  GATEWAY_BUSY_CODE,
  GATEWAY_BUSY_STATUS,
  gatewayErrorCode,
  isGatewayBusyAnswer,
  SESSION_EXPIRED_CODE,
  SESSION_PROOF_OUTDATED_CODE,
  SESSION_PROOF_OUTDATED_SENTENCE,
} from "../../../protocol/src/phone-gateway-wire"
import { createBoardStreamByteConsumer } from "../boards/board-stream"
import { createChatStreamConsumer } from "../chat/chat-stream"
import type { SessionOpening, SessionPort } from "../shell/device-credential"
import type { FetchLike } from "../shell/pairing"
import type {
  TendChatPort,
  TendClientPort,
  TendClientState,
  TendReloadReceipt,
  TendSettings,
} from "../../../protocol/src/client"
import { wireVerbs, type ProcedureCall } from "./shared-verbs"
import { createRideOut } from "../../../protocol/src/ride-out"
import { wirePath } from "../shell/wire-path"
import { createPageAttachments } from "./page-attachments"
import { REOPEN_LADDER_MS } from "../../../protocol/src/backoff"
import type { Timers } from "../../../protocol/src/timers"
import { relateBuilds, type BuildRule } from "../../../protocol/src/build-version"

const VIEW_ROUTE = new RegExp(STATION_VIEW_ROUTE_PATTERN)

export interface PageTendClientOptions {
  readonly buildRule: BuildRule
  readonly isolatedViews: Omit<NonNullable<TendClientPort["isolatedViews"]>, "fetchBundle" | "sharesMachine" | "runsIsolated"> | null
  readonly session?: SessionPort
  readonly fetch: FetchLike
  readonly timers: Timers
  readonly now: () => number
  readonly leaseId: () => string
  readonly report?: (event: PageConnectionEvent) => void
}

/** One authenticated source. Federation reuses its wire decoder and transport. */
export type PageTendClient = TendClientPort & {
  readonly rpc: ProcedureCall
  readonly streamGeneration: () => number
  readonly heartbeat: () => Promise<void>
  readonly stop: () => Promise<void>
  readonly isStopped: () => boolean
  readonly connected: () => boolean
}

export type PageConnectionEvent = {
  readonly stream: "board" | "chat"
  readonly outcome: "closed" | "transport-error" | "protocol-error" | "truncated" | "recovered"
  readonly elapsedMs: number
  readonly receivedBytes: number
  readonly httpStatus?: number
}

export { DEVICE_UNPAIRED_CODE, SESSION_EXPIRED_CODE, SESSION_PROOF_OUTDATED_CODE }
export const OUTDATED_SENTENCE = SESSION_PROOF_OUTDATED_SENTENCE

const SKEW_REMEDY = {
  "remote-newer": " Update this app, then open it again.",
  "remote-older": " Update Tend there, then open this app again.",
  same: "",
  incomparable: "",
} as const

export const buildSkewSentence = (localBuildId: string, remoteBuildId: string): string =>
  `This app runs Tend ${localBuildId}; the Tend it reached runs ${remoteBuildId}.${SKEW_REMEDY[relateBuilds(localBuildId, remoteBuildId)]}`

export const SESSION_RENEW_AHEAD_MS = 10 * 60_000

export { REOPEN_LADDER_MS }

export const REOPEN_HEAL_MS = 30_000

export const BUSY_RETRY_MS: readonly number[] = [250, 1_000, 4_000]

export class DeviceUnpairedError extends Error {
  constructor(message = "This device is not paired with Tend.") {
    super(message)
    this.name = "DeviceUnpairedError"
  }
}

type Refusal = { readonly code: string | undefined; readonly message: string | undefined; readonly moved: unknown }
const UNREADABLE_REFUSAL: Refusal = { code: undefined, message: undefined, moved: undefined }
const refusalOf = (text: string): Refusal => {
  try {
    const body: unknown = JSON.parse(text)
    const error = isRecord(body) && isRecord(body.error) ? body.error : {}
    return { code: errorCodeOfBody(body), message: typeof error.message === "string" ? error.message : undefined, moved: error.moved }
  } catch {
    return UNREADABLE_REFUSAL
  }
}
const isDeviceUnpaired = (status: number, code: string | undefined): boolean =>
  status === 401 && code === DEVICE_UNPAIRED_CODE
const isSessionExpired = (status: number, code: string | undefined): boolean =>
  status === 401 && code === SESSION_EXPIRED_CODE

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
  options: PageTendClientOptions,
): PageTendClient => {
  const doFetch = options.fetch
  const now = options.now
  const session = options.session
  const report = (event: PageConnectionEvent): void => {
    try { (options.report ?? (event => console.info("[tend connection]", event)))(event) }
    catch {  }
  }

  let settings: TendSettings = {
    appearance: "system",
    stationsDirectory: "~/.config/tend/stations",
  }
  let state: TendClientState = { status: "connecting", settings }
  let stopped = false
  let connected = false
  const sessionAbort = new AbortController()
  const running = new Set<Promise<unknown>>()
  const chatStops = new Set<() => void>()
  const track = <Value,>(task: Promise<Value>): Promise<Value> => {
    running.add(task)
    void task.then(() => running.delete(task), () => running.delete(task))
    return task
  }
  const listeners = new Set<() => void>()
  const setState = (next: TendClientState): void => {
    if (stopped) return
    state = next
    for (const listener of listeners) listener()
  }
  let reader: ReadableStreamDefaultReader<Uint8Array> | undefined
  let boardAbort: AbortController | undefined
  let cancelBoardConsumer = () => {}

  let outdated = false
  let unpaired = false
  const onOutdated = (): void => {
    if (outdated || stopped) return
    outdated = true
    connected = false
    sessionAbort.abort()
    timers.clearTimeout(renewTimer)
    clearReopen()
    void attachment.stop()
    for (const stop of chatStops) stop()
    cancelBoardConsumer()
    void reader?.cancel().catch(() => {})
    setState({
      status: "unavailable",
      issue: { code: SESSION_PROOF_OUTDATED_CODE, message: OUTDATED_SENTENCE },
      settings,
      ...(state.snapshot === undefined ? {} : { snapshot: state.snapshot }),
    })
  }

  const onUnpaired = (message = "This device is no longer paired."): void => {
    if (outdated || stopped) return
    if (state.status === "unavailable" && state.issue.code === DEVICE_UNPAIRED_CODE) return
    unpaired = true
    connected = false
    sessionAbort.abort()
    timers.clearTimeout(renewTimer)
    clearReopen()
    void attachment.stop()
    for (const stop of chatStops) stop()
    cancelBoardConsumer()
    void reader?.cancel().catch(() => {})
    setState({
      status: "unavailable",
      issue: { code: DEVICE_UNPAIRED_CODE, message },
      settings,
    })
  }

  const timers = options.timers
  type BusyPass = { readonly ends: Promise<void>; readonly timer: unknown; readonly end: () => void }
  const busyPasses = new Map<number, BusyPass>()
  const endBusyPass = (attempt: number): void => {
    const pass = busyPasses.get(attempt)
    busyPasses.delete(attempt)
    if (pass === undefined) return
    timers.clearTimeout(pass.timer)
    pass.end()
  }
  const endBusyPasses = (): void => {
    for (const attempt of [...busyPasses.keys()]) endBusyPass(attempt)
  }
  const waitBusyPass = (attempt: number, signal: AbortSignal | undefined): Promise<void> => {
    let pass = busyPasses.get(attempt)
    if (pass === undefined) {
      const { promise, resolve } = Promise.withResolvers<void>()
      pass = { ends: promise, end: resolve, timer: timers.setTimeout(() => endBusyPass(attempt), BUSY_RETRY_MS[attempt]!) }
      busyPasses.set(attempt, pass)
    }
    const ends = pass.ends
    if (signal === undefined) return ends
    signal.throwIfAborted()
    return new Promise<void>((resolve, reject) => {
      const aborted = (): void => reject(signal.reason)
      signal.addEventListener("abort", aborted, { once: true })
      void ends.then(() => {
        signal.removeEventListener("abort", aborted)
        resolve()
      })
    })
  }

  type PageRequest = {
    readonly method?: "GET" | "POST"
    readonly headers?: Record<string, string>
    readonly body?: string
    readonly signal?: AbortSignal
  }
  type BusyAnswer<Answer> = { readonly answer: Answer; readonly busy: boolean }
  const retryWhileBusy = async <Answer,>(
    attempt: () => Promise<BusyAnswer<Answer>>,
    signal: AbortSignal | undefined,
    whenStopped: (answer: Answer) => Answer,
  ): Promise<Answer> => {
    for (let tries = 0; ; tries += 1) {
      const { answer, busy } = await attempt()
      if (!busy || tries === BUSY_RETRY_MS.length) return answer
      await waitBusyPass(tries, signal)
      if (stopped) return whenStopped(answer)
    }
  }
  const requestOnce = async (path: string, init: PageRequest): Promise<BusyAnswer<Response>> => {
    const response = await doFetch(path, { ...init, credentials: "include" })
    if (response.status !== GATEWAY_BUSY_STATUS) return { answer: response, busy: false }
    const text = await response.text()
    return {
      answer: new Response(text, { status: response.status, headers: response.headers }),
      busy: isGatewayBusyAnswer(response.status, gatewayErrorCode(text)),
    }
  }
  const closedConnection = (): never => {
    throw new Error("This Tend connection is closed.")
  }
  const request = (path: string, init: PageRequest): Promise<Response> =>
    retryWhileBusy(() => requestOnce(path, init), init.signal, closedConnection)

  let renewing: Promise<boolean> | undefined
  let renewTimer: unknown
  const scheduleRenewal = (expiresAt: number): void => {
    if (stopped || outdated || unpaired) return
    timers.clearTimeout(renewTimer)
    const wait = Math.max(1_000, expiresAt - now() - SESSION_RENEW_AHEAD_MS)
    renewTimer = timers.setTimeout(() => {
      renewTimer = undefined
      void renew()
    }, wait)
  }
  const openSession = (port: SessionPort): Promise<SessionOpening> =>
    retryWhileBusy(async () => {
      const opening = await port.open(sessionAbort.signal)
      return { answer: opening, busy: opening.kind === "busy" || opening.kind === "stale" }
    }, undefined, opening => opening)
  const renew = (): Promise<boolean> => {
    if (session === undefined || outdated || unpaired || stopped) return Promise.resolve(false)
    if (renewing !== undefined) return renewing
    renewing = openSession(session)
      .then((opening) => {
        if (stopped || outdated || unpaired) return false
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
          case "unavailable":
          case "unreachable":
          case "busy":
          case "stale":
            return false
        }
      })
      .finally(() => {
        renewing = undefined
      })
    return renewing
  }

  // Protected routes cannot distinguish a missing cookie from a forgotten
  // device. Only a fresh session proof may deliver that authoritative verdict.
  const recoverDeviceSession = async (status: number, code: string | undefined, renewed: boolean, signal?: AbortSignal, epoch = generation): Promise<boolean> => {
    signal?.throwIfAborted()
    if (stopped || outdated || unpaired) return false
    if (session === undefined || !(isDeviceUnpaired(status, code) || isSessionExpired(status, code))) return false
    if (epoch !== generation) return false
    const opened = !renewed && await renew()
    signal?.throwIfAborted()
    if (unpaired) throw new DeviceUnpairedError()
    if (epoch !== generation) return false
    if (!opened && !stopped && !outdated) {
      connected = false
      setState(disconnectedState())
    }
    return opened && !stopped && !outdated
  }

  const rpc = async (name: string, body: object, signal?: AbortSignal, renewed = false): Promise<unknown> => {
    if (stopped) throw new Error("This Tend connection is closed.")
    if (state.status === "unavailable") {
      if (state.issue.code === DEVICE_UNPAIRED_CODE) {
        throw new DeviceUnpairedError(state.issue.message)
      }
      if (state.issue.code === "daemon-unavailable") throw new TransientFailure("Tend is reconnecting.")
      throw new Error(state.issue.message)
    }
    signal?.throwIfAborted()
    const epoch = generation
    const response = await request(wirePath(`/v1/rpc/${name}`), {
      method: "POST",
      headers: { "content-type": "application/json", accept: STREAM_OBJECT_ACCEPT },
      body: JSON.stringify(body),
      signal,
    }).catch((error: unknown) => {
      signal?.throwIfAborted()
      throw new TransientFailure(error instanceof Error && error.message !== "" ? error.message : `${name} did not arrive`)
    })
    if (signal?.aborted) {
      await response.body?.cancel().catch(() => {})
      signal.throwIfAborted()
    }
    const encoded = isStreamObjectContentType(response.headers.get("content-type"))
    const bytes = encoded || signal ? await readBoundedResponseBytes(response, STREAM_INPUT_MAX_BYTES, signal) : undefined
    signal?.throwIfAborted()
    if (response.ok && encoded && bytes) return decodeStreamObjectBytes(bytes, { signal, timers })
    const text = bytes ? new TextDecoder("utf-8", { fatal: true }).decode(bytes) : await response.text()
    if (!response.ok) {
      const { code, message: refusedWith, moved } = refusalOf(text)
      if (session === undefined && isDeviceUnpaired(response.status, code)) {
        onUnpaired()
        throw new DeviceUnpairedError()
      }
      if (await recoverDeviceSession(response.status, code, renewed, signal, epoch)) {
        return rpc(name, body, signal, true)
      }
      const message = refusedWith ?? `${name} refused (${response.status})`
      if (response.status >= 500 || code === MACHINE_UNAVAILABLE_CODE || code === GATEWAY_BUSY_CODE) throw new TransientFailure(message)
      throw decodeIdentityRevisionMoved(code, moved) ?? decodeConversationReadFailure(code, message) ?? decodeStationRefusal(code, message) ?? new Error(message)
    }
    return text === "" ? {} : (JSON.parse(text) as unknown)
  }

  const ports = wireVerbs(rpc, createRideOut({ clock: { ...timers, now: options.now }, mintInvocationId: options.leaseId }))

  const attachmentRequest = async (path: string, body: object, signal?: AbortSignal, renewed = false): Promise<Response> => {
    const epoch = generation
    const response = await request(wirePath(path), {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), signal,
    })
    if (response.status !== 401) return response
    const text = await response.text()
    const code = gatewayErrorCode(text)
    if (session === undefined && isDeviceUnpaired(response.status, code)) { onUnpaired(); throw new DeviceUnpairedError() }
    if (await recoverDeviceSession(response.status, code, renewed, signal, epoch)) {
      return attachmentRequest(path, body, signal, true)
    }
    return new Response(text, { status: response.status, headers: response.headers })
  }
  const attachment = createPageAttachments(attachmentRequest, options.leaseId)

  const chatPort: TendChatPort = {
    ...ports.chatVerbs,
    subscribe: (sessionId, handlers) => {
      if (stopped) return () => {}
      let cancelled = false
      let disposed = false
      const abort = new AbortController()
      const startedAt = now()
      let receivedBytes = 0
      let httpStatus: number | undefined
      const diagnostic: { outcome: PageConnectionEvent["outcome"] } = { outcome: "closed" }
      let reader: ReadableStreamDefaultReader<Uint8Array> | undefined
      const consumer = createChatStreamConsumer({
        buildRule: options.buildRule,
        timers,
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
      const dispose = () => {
        disposed = true
        cancelled = true
        abort.abort()
        consumer.cancel()
        void reader?.cancel().catch(() => {})
        chatStops.delete(dispose)
      }
      chatStops.add(dispose)
      void track((async () => {
        try {
          const epoch = generation
          let response = await request(
            wirePath(`/v1/sessions/${sessionId}/conversation/stream`),
            { signal: abort.signal },
          )
          if (response.status === 401) {
            const text = await response.text()
            if (await recoverDeviceSession(401, gatewayErrorCode(text), false, abort.signal, epoch)) {
              if (cancelled || disposed || stopped) return
              response = await request(wirePath(`/v1/sessions/${sessionId}/conversation/stream`), { signal: abort.signal })
            }
          }
          httpStatus = response.status
          if (!response.ok || response.body === null) {
            throw new Error(`the stream answered ${response.status}`)
          }
          reader = response.body.getReader()
          if (cancelled) {
            await reader.cancel().catch(() => {})
            return
          }
          await pump(reader, { receive: bytes => { receivedBytes += bytes.byteLength; return consumer.receive(bytes) } }, () => cancelled)
        } catch {
          if (diagnostic.outcome !== "protocol-error") diagnostic.outcome = "transport-error"
        }
        if (!cancelled) await consumer.closed()
        if (!disposed) {
          report({ stream: "chat", outcome: diagnostic.outcome, elapsedMs: now() - startedAt, receivedBytes, ...(httpStatus === undefined ? {} : { httpStatus }) })
        }
        chatStops.delete(dispose)
      })())
      return dispose
    },
  }

  let generation = 0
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

  const open = async (renewed = false): Promise<void> => {
    if (outdated || unpaired || stopped) return
    const epoch = ++generation
    cancelBoardConsumer()
    const abort = new AbortController()
    boardAbort = abort
    let activeReader: ReadableStreamDefaultReader<Uint8Array> | undefined
    const startedAt = now()
    let receivedBytes = 0
    let httpStatus: number | undefined
    let finished = false
    const live = (): boolean =>
      epoch === generation && !finished &&
      !outdated && !stopped &&
      !(
        state.status === "unavailable" &&
        (state.issue.code === DEVICE_UNPAIRED_CODE || state.issue.code === "daemon-build-skew")
      )
    const ended = (publishFailure: () => void, outcome: PageConnectionEvent["outcome"] = "closed"): void => {
      if (!live() || finished) return
      finished = true
      connected = false
      setState({ ...state })
      report({ stream: "board", outcome, elapsedMs: now() - startedAt, receivedBytes, ...(httpStatus === undefined ? {} : { httpStatus }) })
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
          void track(open())
        }, wait)
        return
      }
      publishFailure()
    }
    const consumer = createBoardStreamByteConsumer({
      buildRule: options.buildRule,
      timers,
      onSnapshot: (snapshot) => {
        if (!live()) return
        connected = true
        setState({ status: "ready", snapshot, settings })
        if (rung > 0 && reopenHealing === undefined) {
          reopenHealing = timers.setTimeout(() => {
            report({ stream: "board", outcome: "recovered", elapsedMs: now() - startedAt, receivedBytes })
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
          finished = true
          connected = false
          clearReopen()
          abort.abort()
          void activeReader?.cancel().catch(() => {})
          report({ stream: "board", outcome: "protocol-error", elapsedMs: now() - startedAt, receivedBytes, ...(httpStatus === undefined ? {} : { httpStatus }) })
          publishFailure()
        }
      },
      onBuildSkew: (buildId) => {
        if (!live()) return
        finished = true
        connected = false
        clearReopen()
        abort.abort()
        void activeReader?.cancel().catch(() => {})
        setState({
          status: "unavailable",
          issue: {
            code: "daemon-build-skew",
            message: buildSkewSentence(TEND_BUILD_ID, buildId),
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
      if (epoch !== generation || stopped) {
        await response.body?.cancel().catch(() => {})
        return
      }
      httpStatus = response.status
      if (!response.ok || response.body === null) {
        const text = await response.text()
        if (epoch !== generation || !live()) return
        const code = gatewayErrorCode(text)
        if (session === undefined && isDeviceUnpaired(response.status, code)) {
          throw new DeviceUnpairedError()
        }
        if (await recoverDeviceSession(response.status, code, renewed, abort.signal, epoch)) {
          if (epoch !== generation || !live()) return
          generation -= 1
          return open(true)
        }
        if (!live()) return
        throw new Error(`the stream answered ${response.status}`)
      }
      activeReader = response.body.getReader()
      reader = activeReader
      await pump(activeReader, { receive: bytes => { receivedBytes += bytes.byteLength; return consumer.receive(bytes) } }, () => epoch !== generation)
      await consumer.closed()
    } catch (error) {
      if (error instanceof DeviceUnpairedError) {
        if (epoch !== generation) return
        onUnpaired(error.message)
        return
      }
      ended(() => setState(disconnectedState()), "transport-error")
    }
  }

  let retrying: Promise<void> | undefined
  const retry = (): Promise<void> => {
    if (outdated || unpaired || stopped) return Promise.resolve()
    if (retrying !== undefined) return retrying
    const snapshot = state.snapshot
    generation += 1
    connected = false
    cancelBoardConsumer()
    boardAbort?.abort()
    void reader?.cancel().catch(() => {})
    reader = undefined
    clearReopen()
    rung = 0
    reportedUnavailable = false
    if (state.status === "ready") setState({ ...state })
    else {
      setState(snapshot === undefined ? { status: "connecting", settings } : disconnectedState(snapshot))
    }
    retrying = Promise.resolve().then(async () => {
      if (session !== undefined) await renew()
      void track(open())
    }).finally(() => { retrying = undefined })
    return retrying
  }

  const fetchViewBundleRaw = async (href: string, renewed = false): Promise<string> => {
    if (!VIEW_ROUTE.test(href)) {
      throw new Error("the view bundle's address is not the daemon's")
    }
    const epoch = generation
    const response = await request(wirePath(href), {})
    const text = await response.text()
    if (!response.ok) {
      const code = gatewayErrorCode(text)
      if (session === undefined && isDeviceUnpaired(response.status, code)) {
        onUnpaired()
        throw new DeviceUnpairedError()
      }
      if (await recoverDeviceSession(response.status, code, renewed, undefined, epoch)) return fetchViewBundleRaw(href, true)
      throw new Error(`the view bundle answered ${response.status}`)
    }
    return text
  }

  return {
    rpc,
    isStopped: () => stopped,
    connected: () => connected,
    streamGeneration: () => generation,
    heartbeat: async () => {
      if (stopped) return
      const response = await attachmentRequest("/v1/session/heartbeat", {}, sessionAbort.signal)
      if (!response.ok) throw new Error(`the heartbeat answered ${response.status}`)
    },
    stop: async () => {
      if (!stopped) {
        stopped = true
        connected = false
        generation += 1
        sessionAbort.abort()
        clearReopen()
        endBusyPasses()
        timers.clearTimeout(renewTimer)
        cancelBoardConsumer()
        boardAbort?.abort()
        for (const stop of chatStops) stop()
        void track(attachment.stop())
        listeners.clear()
      }
      await Promise.allSettled([...running, ...(renewing === undefined ? [] : [renewing])])
    },
    getState: () => state,
    subscribe: (listener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    start: async () => {
      if (stopped) return
      if (session !== undefined) await renew()
      void track(open())
    },
    retry,
    updateSettings: async (next) => {
      settings = next
      if (state.status === "ready") setState({ ...state, settings })
    },
    reloadStation: async (stationId) =>
      (await rpc("host.reload", { stationId })) as TendReloadReceipt,
    releaseStation: ports.releaseStation,
    restartStation: ports.restartStation,
    listStations: ports.listStations,
    customizeStation: ports.customizeStation,
    configureStation: ports.configureStation,
    listCredentials: ports.listCredentials,
    enterCredential: ports.enterCredential,
    loadStation: ports.loadStation,
    stationHistory: ports.stationHistory,
    redialMachines: null,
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
    attachment,
    chat: chatPort,
    fetchViewBundle: (href) => options.isolatedViews !== null
      ? Promise.reject(new Error("Machine views run only in an isolated frame."))
      : fetchViewBundleRaw(href),
    ...(options.isolatedViews === null ? {} : { isolatedViews: { ...options.isolatedViews, fetchBundle: (href: string) => fetchViewBundleRaw(href), sharesMachine: () => true, runsIsolated: () => true } }),
    dispatchAction: ports.dispatchAction,
    pressAction: ports.pressAction,
    stationPrograms: ports.stationPrograms,
    gateway: ports.gateway,
    composer: ports.composer,
  }
}
