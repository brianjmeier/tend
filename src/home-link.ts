/**
 * The home link: the reading daemon's outbound line to the Tend relay.
 *
 * The phone gateway listens on a private address; the home link is how a
 * phone reaches it from anywhere. The daemon dials the relay, says who it is
 * (an id and a secret it minted at first run), and from then on answers the
 * requests the relay hands down that socket — the same arm door, the same
 * routes, in process; no loopback hop. The relay tells the daemon its public
 * origin on connect; that is what the pairing QR carries. A dropped socket
 * is dialed again on a ladder, forever, while the gateway is on.
 */

import { decodeBase64, encodeChunk, parseControl, type RelayControl } from "../relay/frames"

export const DEFAULT_RELAY_URL = "wss://tend-relay.fly.dev/hosts"
export const HOME_LINK_LADDER_MS = [1_000, 2_000, 4_000, 8_000, 16_000, 30_000] as const
export const HOME_LINK_SEND_CEILING_BYTES = 4 * 1024 * 1024
export const HOME_LINK_SEND_STALL_MS = 30_000
const HOME_LINK_SEND_POLL_MS = 25

import {
  GATEWAY_REQUEST_BODY_BOUND,
  type HomeLinkState,
  type HomeLinkStatus,
} from "./phone-gateway-wire"

/** Who this Mac is to the relay (phone-gateway.ts mints and keeps it). */
export type HomeIdentity = { readonly id: string; readonly secret: string }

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

export type HomeLinkTimers = {
  setTimeout(callback: () => void, ms: number): unknown
  clearTimeout(handle: unknown): void
}

export type HomeLink = {
  status(): HomeLinkStatus
  /** Dial, and keep dialing until told otherwise. */
  connect(): void
  /** Hang up and stay off. */
  disconnect(): void
  /** The live pairing code's digest (null when none stands) — told to the
   *  relay so a phone can find this home from the code alone. Remembered
   *  across redials; sent on every greeting and on every change. */
  setCode(digest: string | null, expiresAt?: number): void
  stop(): Promise<void>
}

export const createHomeLink = (options: {
  relayUrl?: string
  identity: HomeIdentity
  /** The arm's door, in process: the relayed request as the arm would see it. */
  answer: (request: Request) => Promise<Response>
  dial?: (url: string) => LinkSocket
  timers?: HomeLinkTimers
  now?: () => number
  report?: (message: string) => void
}): HomeLink => {
  const relayUrl = options.relayUrl ?? DEFAULT_RELAY_URL
  const now = options.now ?? Date.now
  const report = options.report ?? ((message) => console.error(message))
  const timers: HomeLinkTimers = options.timers ?? {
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
  let codeDigest: string | null = null
  let codeExpiresAt: number | undefined
  /** The answers in flight, by request id — cancelled on abort or a drop. */
  const inFlight = new Map<number, { cancel: () => void }>()

  const tellCode = () => {
    if (state !== "connected" || socket === undefined) return
    try {
      socket.send(
        JSON.stringify({
          t: "code",
          digest: codeDigest,
          ...(codeDigest === null || codeExpiresAt === undefined ? {} : { expiresAt: codeExpiresAt }),
        } satisfies RelayControl),
      )
    } catch {
      /* the close handler redials; the greeting resends the code */
    }
  }

  const clearRedial = () => {
    if (redial !== undefined) timers.clearTimeout(redial)
    redial = undefined
  }

  const scheduleRedial = () => {
    if (!wanted) return
    clearRedial()
    const wait = HOME_LINK_LADDER_MS[Math.min(failures, HOME_LINK_LADDER_MS.length) - 1] ?? HOME_LINK_LADDER_MS[0]
    redial = timers.setTimeout(() => {
      redial = undefined
      open()
    }, wait)
  }

  const dropAll = () => {
    for (const [, flight] of inFlight) flight.cancel()
    inFlight.clear()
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
    const send = (frame: RelayControl | Uint8Array) => {
      if (socket !== live) return false
      try {
        live.send(frame instanceof Uint8Array ? frame : JSON.stringify(frame))
        return true
      } catch {
        return false
      }
    }
    const waitForSendCapacity = async (): Promise<"ready" | "aborted" | "stalled"> => {
      if (live.bufferedAmount === undefined || live.bufferedAmount <= HOME_LINK_SEND_CEILING_BYTES) {
        return "ready"
      }
      const started = now()
      while (!abort.signal.aborted) {
        if (live.bufferedAmount === undefined || live.bufferedAmount <= HOME_LINK_SEND_CEILING_BYTES) {
          return "ready"
        }
        const elapsed = now() - started
        if (elapsed >= HOME_LINK_SEND_STALL_MS) return "stalled"
        await new Promise<void>((resolve) => {
          const onAbort = () => {
            timers.clearTimeout(handle)
            resolve()
          }
          const handle = timers.setTimeout(() => {
            abort.signal.removeEventListener("abort", onAbort)
            resolve()
          }, Math.min(HOME_LINK_SEND_POLL_MS, HOME_LINK_SEND_STALL_MS - elapsed))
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
        if (!send({
          t: "res",
          id: control.id,
          status: 413,
          headers: { "cache-control": "no-store", "content-type": "application/json" },
        })) return
        if (!send(encodeChunk(control.id, message))) return
        send({ t: "end", id: control.id })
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
      if (!send({ t: "res", id: control.id, status: response.status, headers })) return
      if (response.body !== null) {
        reader = response.body.getReader()
        for (;;) {
          const { value, done } = await reader.read()
          if (done) break
          if (abort.signal.aborted) break
          const capacity = await waitForSendCapacity()
          if (capacity === "aborted") return
          if (capacity === "stalled") {
            send({ t: "abort", id: control.id })
            abort.abort()
            void reader.cancel().catch(() => {})
            return
          }
          if (!send(encodeChunk(control.id, value))) return
        }
      }
      if (!abort.signal.aborted) send({ t: "end", id: control.id })
    } catch (error) {
      if (!abort.signal.aborted) {
        report(`[tend home] an answer for the relay failed: ${error instanceof Error ? error.message : String(error)}`)
        send({ t: "abort", id: control.id })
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
      live.send(
        JSON.stringify({ t: "auth", hostId: options.identity.id, secret: options.identity.secret } satisfies RelayControl),
      )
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
            tellCode()
            return
          case "req":
            void serve(live, control)
            return
          case "abort": {
            inFlight.get(control.id)?.cancel()
            inFlight.delete(control.id)
            return
          }
          case "refused":
            detail = control.reason
            report(`[tend home] the relay refused this home: ${control.reason}`)
            return
          default:
            return
        }
      }
    })
    live.addEventListener("error", () => {
      /* close follows; nothing to say twice. */
    })
    live.addEventListener("close", (event) => {
      if (socket !== live) return
      socket = undefined
      dropAll()
      origin = undefined
      if (!wanted) {
        state = "off"
        return
      }
      failures += 1
      state = "failed"
      detail = detail ?? (event.reason.length > 0 ? event.reason : `the relay closed (${event.code})`)
      scheduleRedial()
    })
  }

  return {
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
    setCode: (digest, expiresAt) => {
      codeDigest = digest
      codeExpiresAt = digest === null ? undefined : expiresAt
      tellCode()
    },
    disconnect: () => {
      wanted = false
      clearRedial()
      const live = socket
      socket = undefined
      dropAll()
      origin = undefined
      since = undefined
      state = "off"
      try {
        live?.close(1000, "the phone gateway is off")
      } catch {
        /* already gone */
      }
    },
    stop: async () => {
      wanted = false
      clearRedial()
      const live = socket
      socket = undefined
      dropAll()
      state = "off"
      try {
        live?.close(1001, "the daemon is stopping")
      } catch {
        /* already gone */
      }
    },
  }
}
