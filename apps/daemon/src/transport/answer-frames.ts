/**
 * Answering the relay's request frames from the arm's door: one `req`
 * control in, a `res` head, chunk frames, and an `end` (or `abort`) out —
 * whatever carries them. The home link speaks these down the relay's
 * socket in the clear; a sealed door (sealed-door.ts) speaks the same
 * frames through the seal. The loop is the same, so it lives once.
 *
 * Backpressure: a transport that knows its unsent bytes (`buffered`) is
 * waited on when it holds more than the ceiling; a wait longer than the
 * stall is an abort, so a phone that stopped reading never pins the door.
 */

import { decodeBase64, type RelayControl } from "../../../../packages/protocol/src/frames"

import type { HomeLinkTimers } from "../phone/home-link-timers"
import { requestBodyBound } from "../../../../packages/protocol/src/request-limits"

export const ANSWER_SEND_CEILING_BYTES = 4 * 1024 * 1024
export const ANSWER_SEND_STALL_MS = 30_000
const ANSWER_SEND_POLL_MS = 25

/** Where the answer's frames go. Both say false once the line is gone. */
export type FrameOut = {
  control(frame: RelayControl): boolean
  chunk(id: number, bytes: Uint8Array): boolean
  /** Unsent bytes the transport still holds, when it knows. */
  buffered?(): number | undefined
}

export type FrameAnswerer = {
  /** Answer one request; settles when the answer is over, however it ended. */
  serve(control: Extract<RelayControl, { t: "req" }>, out: FrameOut): Promise<void>
  /** The other end gave up on this one. */
  abort(id: number): void
  /** The line is gone: every answer in flight stops. */
  abortAll(): void
  readonly inFlight: number
}

export const createFrameAnswerer = (options: {
  answer: (request: Request) => Promise<Response>
  timers: HomeLinkTimers
  now: () => number
  report: (message: string) => void
  sendCeilingBytes?: number
  sendStallMs?: number
}): FrameAnswerer => {
  const ceiling = options.sendCeilingBytes ?? ANSWER_SEND_CEILING_BYTES
  const stall = options.sendStallMs ?? ANSWER_SEND_STALL_MS
  const flights = new Map<number, { cancel: () => void }>()

  const serve = async (control: Extract<RelayControl, { t: "req" }>, out: FrameOut) => {
    // Retire the previous owner before an ID is reused; its late answer must
    // not outlive the replacement's cancellation or the connection's shutdown.
    flights.get(control.id)?.cancel()
    const abort = new AbortController()
    let reader: ReadableStreamDefaultReader<Uint8Array> | undefined
    let completed = false
    const flight = {
      cancel: () => {
        abort.abort()
        void reader?.cancel().catch(() => {})
      },
    }
    flights.set(control.id, flight)
    /** A transport that does not know its unsent bytes always has room. */
    const roomToSend = (): boolean => {
      const buffered = out.buffered?.()
      return buffered === undefined || buffered <= ceiling
    }
    const waitForSendCapacity = async (): Promise<"ready" | "aborted" | "stalled"> => {
      if (roomToSend()) return "ready"
      const started = options.now()
      while (!abort.signal.aborted) {
        if (roomToSend()) return "ready"
        const elapsed = options.now() - started
        if (elapsed >= stall) return "stalled"
        await new Promise<void>((resolve) => {
          const onAbort = () => {
            options.timers.clearTimeout(handle)
            resolve()
          }
          const handle = options.timers.setTimeout(() => {
            abort.signal.removeEventListener("abort", onAbort)
            resolve()
          }, Math.min(ANSWER_SEND_POLL_MS, stall - elapsed))
          abort.signal.addEventListener("abort", onAbort, { once: true })
          if (abort.signal.aborted) onAbort()
        })
      }
      return "aborted"
    }
    try {
      const body = control.body === undefined ? undefined : decodeBase64(control.body)
      if (body !== undefined && body.byteLength > requestBodyBound(control.method, control.path)) {
        const message = new TextEncoder().encode(
          JSON.stringify({ error: { message: "The request is larger than the phone gateway carries." } }),
        )
        if (
          !out.control({
            t: "res",
            id: control.id,
            status: 413,
            headers: { "cache-control": "no-store", "content-type": "application/json" },
          })
        ) {
          return
        }
        if (!out.chunk(control.id, message)) return
        out.control({ t: "end", id: control.id })
        return
      }
      const request = new Request(`http://home${control.path}`, {
        method: control.method,
        headers: control.headers,
        ...(body === undefined ? {} : { body: body as unknown as BodyInit }),
        signal: abort.signal,
      })
      const response = await options.answer(request)
      reader = response.body?.getReader()
      if (abort.signal.aborted) return
      const headers: Record<string, string> = {}
      response.headers.forEach((value, key) => {
        if (key.toLowerCase() !== "set-cookie") headers[key] = value
      })
      const cookies = response.headers.getSetCookie()
      if (cookies.length > 0) headers["set-cookie"] = cookies[0]!
      if (!out.control({ t: "res", id: control.id, status: response.status, headers })) return
      if (reader !== undefined) {
        for (;;) {
          const { value, done } = await reader.read()
          if (done) break
          if (abort.signal.aborted) break
          const capacity = await waitForSendCapacity()
          if (capacity === "aborted") return
          if (capacity === "stalled") {
            out.control({ t: "abort", id: control.id })
            return
          }
          if (!out.chunk(control.id, value)) return
        }
      }
      if (!abort.signal.aborted) completed = out.control({ t: "end", id: control.id })
    } catch (error) {
      if (!abort.signal.aborted) {
        options.report(
          `[tend home] an answer for the relay failed: ${error instanceof Error ? error.message : String(error)}`,
        )
        out.control({ t: "abort", id: control.id })
      }
    } finally {
      if (!completed) flight.cancel()
      reader?.releaseLock()
      if (flights.get(control.id) === flight) flights.delete(control.id)
    }
  }

  return {
    serve,
    abort: (id) => {
      flights.get(id)?.cancel()
      flights.delete(id)
    },
    abortAll: () => {
      for (const [, flight] of flights) flight.cancel()
      flights.clear()
    },
    get inFlight() {
      return flights.size
    },
  }
}
