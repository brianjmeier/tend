/**
 * One daemon endpoint's outbound carrier to the Tend relay.
 *
 * Home and machine authority deliberately live in small adapters. This
 * module owns only their common mechanics: redial, request cancellation,
 * bounded bodies, streamed answers, and socket backpressure.
 */

import { decodeBase64, decodeChunk, encodeChunk, parseControl, type RelayControl } from "../relay/frames"

import type { SealKey } from "./seal"
import { openSealedDoor, type SealedDoor } from "./sealed-door"

/** The app's relay: the Cloudflare Worker (relay/worker.ts), free to run
 *  and blind to what it carries. Settings › Phone lets a person dial
 *  another; TEND_RELAY_URL and <state>/relay.url are a developer's. */
export const DEFAULT_RELAY_URL = "wss://tend-relay.tend-relay.workers.dev/hosts"
export const RELAY_LINK_LADDER_MS = [1_000, 2_000, 4_000, 8_000, 16_000, 30_000] as const
export const RELAY_LINK_SEND_CEILING_BYTES = 4 * 1024 * 1024
export const RELAY_LINK_SEND_STALL_MS = 30_000
export const RELAY_LINK_HEARTBEAT_INTERVAL_MS = 30_000
export const RELAY_LINK_HEARTBEAT_TIMEOUT_MS = 10_000
const RELAY_LINK_SEND_POLL_MS = 25

import {
  GATEWAY_REQUEST_BODY_BOUND,
  type HomeLinkState,
  type HomeLinkStatus,
} from "./phone-gateway-wire"

/** What the link needs of a socket — the browser-shaped WebSocket Bun ships. */
export type LinkSocket = {
  binaryType: string
  readonly readyState: number
  readonly bufferedAmount?: number
  send(data: string | Uint8Array): void
  close(code?: number, reason?: string): void
  addEventListener(type: "open", listener: () => void): void
  addEventListener(type: "close", listener: (event: { code: number; reason: string }) => void): void
  addEventListener(type: "error", listener: () => void): void
  addEventListener(type: "message", listener: (event: { data: unknown }) => void): void
}

export type RelayLinkTimers = {
  setTimeout(callback: () => void, ms: number): unknown
  clearTimeout(handle: unknown): void
}

export type RelayLink = {
  status(): HomeLinkStatus
  /** Dial, and keep dialing until told otherwise. */
  connect(): void
  /** Hang up and stay off. */
  disconnect(): void
  /** Sealed pipes open through this link right now. */
  readonly pipes: number
  stop(): Promise<void>
}

type RelayLinkAuthentication = Extract<
  RelayControl,
  { t: "auth" | "machine-auth" }
>
type PairingCodeControl = Extract<RelayControl, { t: "code" }>

const createRelayLink = (options: {
  relayUrl?: string
  authentication: RelayLinkAuthentication
  /** The arm's door, in process: the relayed request as the arm would see it. */
  answer: (request: Request) => Promise<Response>
  dial?: (url: string) => LinkSocket
  timers?: RelayLinkTimers
  now?: () => number
  report?: (message: string) => void
  /** This endpoint's seal key; without one, a phone's pipe is closed
   *  unopened. A pipe rides the same socket as requests, under its own id. */
  sealKey?: SealKey
  subtle?: SubtleCrypto
  /** Authority-specific controls allowed only after a relay greeting. */
  afterHello?: (send: (control: PairingCodeControl) => boolean) => void
  onDisconnected?: () => void
  endpointKind: "home" | "machine"
  disconnectReason: string
}): RelayLink => {
  const relayUrl = options.relayUrl ?? DEFAULT_RELAY_URL
  const now = options.now ?? Date.now
  const report = options.report ?? ((message) => console.error(message))
  const timers: RelayLinkTimers = options.timers ?? {
    setTimeout: (callback, ms) => setTimeout(callback, ms),
    clearTimeout: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
  }
  const dial =
    options.dial ??
    ((url: string) => {
      const socket = new WebSocket(url)
      return socket as unknown as LinkSocket
    })

  let wanted = false
  let state: HomeLinkState = "off"
  let socket: LinkSocket | undefined
  let origin: string | undefined
  let since: number | undefined
  let detail: string | undefined
  let failures = 0
  let redial: unknown
  let heartbeat: unknown
  let heartbeatDeadline: unknown
  let heartbeatNonce = 0
  /** The answers in flight, by request id — cancelled on abort or a drop. */
  const inFlight = new Map<number, { cancel: () => void }>()
  /** The sealed pipes on the live socket, by the id the relay gave each. */
  let pipes = new Map<number, SealedDoor>()

  const closePipes = () => {
    for (const [, door] of pipes) door.close()
    pipes = new Map()
  }

  const clearRedial = () => {
    if (redial !== undefined) timers.clearTimeout(redial)
    redial = undefined
  }

  const clearHeartbeat = () => {
    if (heartbeat !== undefined) timers.clearTimeout(heartbeat)
    if (heartbeatDeadline !== undefined) timers.clearTimeout(heartbeatDeadline)
    heartbeat = undefined
    heartbeatDeadline = undefined
  }

  const scheduleRedial = () => {
    if (!wanted) return
    clearRedial()
    const wait = RELAY_LINK_LADDER_MS[Math.min(failures, RELAY_LINK_LADDER_MS.length) - 1] ?? RELAY_LINK_LADDER_MS[0]
    redial = timers.setTimeout(() => {
      redial = undefined
      open()
    }, wait)
  }

  const dropAll = () => {
    for (const [, flight] of inFlight) flight.cancel()
    inFlight.clear()
    closePipes()
  }

  const send = (live: LinkSocket, frame: RelayControl | Uint8Array): boolean => {
    if (socket !== live) return false
    try {
      live.send(frame instanceof Uint8Array ? frame : JSON.stringify(frame))
      return true
    } catch {
      return false
    }
  }

  const lose = (live: LinkSocket, failureDetail: string, close: boolean) => {
    if (socket !== live) return
    socket = undefined
    clearHeartbeat()
    dropAll()
    origin = undefined
    since = undefined
    options.onDisconnected?.()
    if (!wanted) {
      state = "off"
      return
    }
    failures += 1
    state = "failed"
    detail = failureDetail
    scheduleRedial()
    if (close) {
      try {
        live.close(4408, "relay liveness timed out")
      } catch {
        /* already gone */
      }
    }
  }

  const scheduleHeartbeat = (live: LinkSocket) => {
    if (socket !== live || state !== "connected") return
    if (heartbeat !== undefined) timers.clearTimeout(heartbeat)
    heartbeat = timers.setTimeout(() => {
      heartbeat = undefined
      if (socket !== live || state !== "connected") return
      heartbeatNonce = heartbeatNonce === Number.MAX_SAFE_INTEGER ? 0 : heartbeatNonce + 1
      const nonce = heartbeatNonce
      if (!send(live, { t: "ping", nonce })) {
        lose(live, "the relay stopped accepting liveness probes", true)
        return
      }
      heartbeatDeadline = timers.setTimeout(() => {
        heartbeatDeadline = undefined
        if (socket !== live || state !== "connected" || heartbeatNonce !== nonce) return
        lose(live, "the relay stopped acknowledging liveness", true)
      }, RELAY_LINK_HEARTBEAT_TIMEOUT_MS)
    }, RELAY_LINK_HEARTBEAT_INTERVAL_MS)
  }

  /** A phone opened a pipe on this endpoint: a sealed door answers it
   *  through the same arm door, its frames riding the socket as chunks
   *  under the pipe's id. Without a key the pipe is closed unopened. */
  const openPipe = (live: LinkSocket, id: number) => {
    if (options.sealKey === undefined) {
      send(live, { t: "pipe-close", id })
      return
    }
    const mine = new Map<number, SealedDoor>()
    const door = openSealedDoor({
      key: options.sealKey,
      ...(options.subtle === undefined ? {} : { subtle: options.subtle }),
      answer: options.answer,
      send: (bytes) => send(live, encodeChunk(id, bytes)),
      close: (code, reason) => {
        if (pipes.get(id) === mine.get(id)) pipes.delete(id)
        send(live, { t: "pipe-close", id, code, reason })
      },
      buffered: () => live.bufferedAmount,
      headers: {
        "x-forwarded-proto": "https",
        ...(origin === undefined ? {} : { "x-forwarded-host": new URL(origin).host }),
      },
      timers,
      now,
      report,
    })
    mine.set(id, door)
    pipes.set(id, door)
  }

  const serve = async (live: LinkSocket, control: Extract<RelayControl, { t: "req" }>) => {
    const abort = new AbortController()
    let reader: ReadableStreamDefaultReader<Uint8Array> | undefined
    const myEntry = {
      cancel: () => {
        abort.abort()
        void reader?.cancel().catch(() => {})
      },
    }
    inFlight.set(control.id, myEntry)
    const waitForSendCapacity = async (): Promise<"ready" | "aborted" | "stalled"> => {
      if (live.bufferedAmount === undefined || live.bufferedAmount <= RELAY_LINK_SEND_CEILING_BYTES) {
        return "ready"
      }
      const started = now()
      while (!abort.signal.aborted) {
        if (live.bufferedAmount === undefined || live.bufferedAmount <= RELAY_LINK_SEND_CEILING_BYTES) {
          return "ready"
        }
        const elapsed = now() - started
        if (elapsed >= RELAY_LINK_SEND_STALL_MS) return "stalled"
        await new Promise<void>((resolve) => {
          const onAbort = () => {
            timers.clearTimeout(handle)
            resolve()
          }
          const handle = timers.setTimeout(() => {
            abort.signal.removeEventListener("abort", onAbort)
            resolve()
          }, Math.min(RELAY_LINK_SEND_POLL_MS, RELAY_LINK_SEND_STALL_MS - elapsed))
          abort.signal.addEventListener("abort", onAbort, { once: true })
          if (abort.signal.aborted) onAbort()
        })
      }
      return "aborted"
    }
    try {
      const body = control.body === undefined ? undefined : decodeBase64(control.body)
      if (body !== undefined && body.byteLength > GATEWAY_REQUEST_BODY_BOUND) {
        const message = new TextEncoder().encode(JSON.stringify({
          error: { message: "The request is larger than the phone gateway carries." },
        }))
        if (!send(live, {
          t: "res",
          id: control.id,
          status: 413,
          headers: { "cache-control": "no-store", "content-type": "application/json" },
        })) return
        if (!send(live, encodeChunk(control.id, message))) return
        send(live, { t: "end", id: control.id })
        return
      }
      const request = new Request(`http://home${control.path}`, {
        method: control.method,
        headers: control.headers,
        ...(body === undefined ? {} : { body: body as unknown as BodyInit }),
        signal: abort.signal,
      })
      const response = await options.answer(request)
      const headers: Record<string, string> = {}
      response.headers.forEach((value, key) => {
        if (key.toLowerCase() !== "set-cookie") headers[key] = value
      })
      const cookies = response.headers.getSetCookie()
      if (cookies.length > 0) headers["set-cookie"] = cookies[0]!
      if (!send(live, { t: "res", id: control.id, status: response.status, headers })) return
      if (response.body !== null) {
        reader = response.body.getReader()
        for (;;) {
          const { value, done } = await reader.read()
          if (done) break
          if (abort.signal.aborted) break
          const capacity = await waitForSendCapacity()
          if (capacity === "aborted") return
          if (capacity === "stalled") {
            send(live, { t: "abort", id: control.id })
            abort.abort()
            void reader.cancel().catch(() => {})
            return
          }
          if (!send(live, encodeChunk(control.id, value))) return
        }
      }
      if (!abort.signal.aborted) send(live, { t: "end", id: control.id })
    } catch (error) {
      if (!abort.signal.aborted) {
        report(
          `[tend ${options.endpointKind}] an answer for the relay failed: ${
            error instanceof Error ? error.message : String(error)
          }`,
        )
        send(live, { t: "abort", id: control.id })
      }
    } finally {
      if (inFlight.get(control.id) === myEntry) inFlight.delete(control.id)
    }
  }

  const open = () => {
    if (!wanted || socket !== undefined) return
    state = "connecting"
    let live: LinkSocket
    try {
      live = dial(relayUrl)
    } catch (error) {
      failures += 1
      state = "failed"
      detail = error instanceof Error ? error.message : String(error)
      scheduleRedial()
      return
    }
    socket = live
    live.binaryType = "arraybuffer"
    live.addEventListener("open", () => {
      if (socket !== live) return
      live.send(JSON.stringify(options.authentication))
    })
    live.addEventListener("message", (event) => {
      if (socket !== live) return
      if (typeof event.data === "string") {
        const control = parseControl(event.data)
        if (control === undefined) return
        switch (control.t) {
          case "hello":
            origin = control.origin
            state = "connected"
            since = now()
            failures = 0
            detail = undefined
            options.afterHello?.((next) => send(live, next))
            scheduleHeartbeat(live)
            return
          case "pong":
            if (
              heartbeatDeadline === undefined ||
              !Number.isSafeInteger(control.nonce) ||
              control.nonce !== heartbeatNonce
            ) return
            timers.clearTimeout(heartbeatDeadline)
            heartbeatDeadline = undefined
            scheduleHeartbeat(live)
            return
          case "req":
            void serve(live, control)
            return
          case "abort": {
            inFlight.get(control.id)?.cancel()
            inFlight.delete(control.id)
            return
          }
          case "pipe-open":
            if (typeof control.id === "number") openPipe(live, control.id)
            return
          case "pipe-close": {
            const door = pipes.get(control.id)
            pipes.delete(control.id)
            door?.close()
            return
          }
          case "refused":
            detail = control.reason
            report(
              `[tend ${options.endpointKind}] the relay refused this ${options.endpointKind}: ${control.reason}`,
            )
            return
          default:
            return
        }
      }
      /* A binary frame is a pipe's: the phone's sealed bytes. */
      const bytes =
        event.data instanceof ArrayBuffer
          ? new Uint8Array(event.data)
          : event.data instanceof Uint8Array
            ? event.data
            : undefined
      if (bytes === undefined) return
      const chunk = decodeChunk(bytes)
      if (chunk === undefined) return
      pipes.get(chunk.id)?.receive(chunk.data)
    })
    live.addEventListener("error", () => {
      /* close follows; nothing to say twice. */
    })
    live.addEventListener("close", (event) => {
      lose(
        live,
        detail ?? (event.reason.length > 0 ? event.reason : `the relay closed (${event.code})`),
        false,
      )
    })
  }

  return {
    get pipes() {
      return pipes.size
    },
    status: () => ({
      state,
      ...(since === undefined || state !== "connected" ? {} : { since: new Date(since).toISOString() }),
      url: state === "connected" ? (origin ?? null) : null,
      relay: relayUrl,
      ...(detail === undefined || state === "connected" ? {} : { detail }),
    }),
    connect: () => {
      if (wanted) return
      wanted = true
      failures = 0
      open()
    },
    disconnect: () => {
      wanted = false
      clearRedial()
      clearHeartbeat()
      const live = socket
      socket = undefined
      dropAll()
      origin = undefined
      since = undefined
      state = "off"
      options.onDisconnected?.()
      try {
        live?.close(1000, options.disconnectReason)
      } catch {
        /* already gone */
      }
    },
    stop: async () => {
      wanted = false
      clearRedial()
      clearHeartbeat()
      const live = socket
      socket = undefined
      dropAll()
      state = "off"
      options.onDisconnected?.()
      try {
        live?.close(1001, "the daemon is stopping")
      } catch {
        /* already gone */
      }
    },
  }
}

export type LegacyHomeLinkIdentity = {
  readonly id: string
  readonly secret: string
}

export type LegacyHomeRelayLink = RelayLink & {
  setCode(digest: string | null, expiresAt?: number): void
}

/** The legacy adapter alone can advertise a pairing code. */
export const createLegacyHomeRelayLink = (options: {
  relayUrl?: string
  identity: LegacyHomeLinkIdentity
  answer: (request: Request) => Promise<Response>
  dial?: (url: string) => LinkSocket
  timers?: RelayLinkTimers
  now?: () => number
  report?: (message: string) => void
  sealKey?: SealKey
  subtle?: SubtleCrypto
}): LegacyHomeRelayLink => {
  let codeDigest: string | null = null
  let codeExpiresAt: number | undefined
  let sendConnected: ((control: PairingCodeControl) => boolean) | undefined
  const tellCode = (): void => {
    sendConnected?.({
      t: "code",
      digest: codeDigest,
      ...(codeDigest === null || codeExpiresAt === undefined
        ? {}
        : { expiresAt: codeExpiresAt }),
    })
  }
  const link = createRelayLink({
    ...(options.relayUrl === undefined ? {} : { relayUrl: options.relayUrl }),
    authentication: {
      t: "auth",
      hostId: options.identity.id,
      secret: options.identity.secret,
    },
    endpointKind: "home",
    disconnectReason: "the phone gateway is off",
    answer: options.answer,
    ...(options.dial === undefined ? {} : { dial: options.dial }),
    ...(options.timers === undefined ? {} : { timers: options.timers }),
    ...(options.now === undefined ? {} : { now: options.now }),
    ...(options.report === undefined ? {} : { report: options.report }),
    ...(options.sealKey === undefined ? {} : { sealKey: options.sealKey }),
    ...(options.subtle === undefined ? {} : { subtle: options.subtle }),
    afterHello: (send) => {
      sendConnected = send
      tellCode()
    },
    onDisconnected: () => {
      sendConnected = undefined
    },
  })
  return {
    ...link,
    /* A spread copies a getter's value, not the getter; the count is live. */
    get pipes() {
      return link.pipes
    },
    setCode: (digest, expiresAt) => {
      codeDigest = digest
      codeExpiresAt = digest === null ? undefined : expiresAt
      tellCode()
    },
  }
}

export type MachineLinkIdentity = {
  readonly installationId: string
  readonly machineRouteId: string
  readonly generation: number
  readonly secret: string
}

export type MachineLink = RelayLink

/** The machine adapter structurally has no pairing-code control. */
export const createMachineLink = (options: {
  relayUrl?: string
  identity: MachineLinkIdentity
  answer: (request: Request) => Promise<Response>
  dial?: (url: string) => LinkSocket
  timers?: RelayLinkTimers
  now?: () => number
  report?: (message: string) => void
}): MachineLink =>
  createRelayLink({
    ...(options.relayUrl === undefined ? {} : { relayUrl: options.relayUrl }),
    authentication: {
      t: "machine-auth",
      installationId: options.identity.installationId,
      machineRouteId: options.identity.machineRouteId,
      generation: options.identity.generation,
      secret: options.identity.secret,
    },
    endpointKind: "machine",
    disconnectReason: "the machine link is off",
    answer: options.answer,
    ...(options.dial === undefined ? {} : { dial: options.dial }),
    ...(options.timers === undefined ? {} : { timers: options.timers }),
    ...(options.now === undefined ? {} : { now: options.now }),
    ...(options.report === undefined ? {} : { report: options.report }),
  })
