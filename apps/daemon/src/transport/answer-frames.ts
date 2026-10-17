
import { decodeBase64, type RelayControl } from "../../../../packages/protocol/src/frames"

import type { Timers } from "../runtime/timers"
import * as Effect from "effect/Effect"
import type { DaemonScope } from "../runtime/daemon-runtime"
import { requestBodyBound } from "../../../../packages/protocol/src/request-limits"

export const ANSWER_SEND_CEILING_BYTES = 4 * 1024 * 1024
export const ANSWER_SEND_STALL_MS = 30_000
export const ANSWER_SEND_SLICE_BYTES = 256 * 1024
const ANSWER_SEND_POLL_MS = 25

export type FrameOut = {
  control(frame: RelayControl): boolean
  chunk(id: number, bytes: Uint8Array): boolean
  buffered?(): number | undefined
}

const JSON_ANSWER_HEADERS = { "cache-control": "no-store", "content-type": "application/json" } as const

export const answerJson = (out: FrameOut, id: number, status: number, body: Uint8Array): void => {
  if (!out.control({ t: "res", id, status, headers: JSON_ANSWER_HEADERS })) return
  if (!out.chunk(id, body)) return
  out.control({ t: "end", id })
}

export type FrameAnswerer = {
  serve(control: Extract<RelayControl, { t: "req" }>, out: FrameOut): Promise<void>
  abort(id: number): Promise<void>
  abortAll(): Promise<void>
  close(): Promise<void>
  readonly inFlight: number
}

export const createFrameAnswerer = (options: {
  scope: DaemonScope
  answer: (request: Request) => Promise<Response>
  timers: Timers
  now: () => number
  report: (message: string) => void
  sendCeilingBytes?: number
  sendStallMs?: number
}): FrameAnswerer => {
  const ceiling = options.sendCeilingBytes ?? ANSWER_SEND_CEILING_BYTES
  const stall = options.sendStallMs ?? ANSWER_SEND_STALL_MS
  const flights = new Map<number, { cancel: () => void; close: () => Promise<void> }>()
  let closed = false
  const scope = options.scope.child(() => {
    closed = true
    for (const flight of flights.values()) flight.cancel()
  })

  const serve = (control: Extract<RelayControl, { t: "req" }>, transport: FrameOut): Promise<void> => {
    if (closed || !scope.accepting) return Promise.resolve()
    void flights.get(control.id)?.close().catch((error: unknown) =>
      options.report(`[tend] a replaced answer for request ${String(control.id)} did not close cleanly: ${error instanceof Error ? error.message : String(error)}`))
    const abort = new AbortController()
    let reader: ReadableStreamDefaultReader<Uint8Array> | undefined
    let completed = false
    let cancellation: Promise<void> | undefined
    let primary: { error: unknown } | undefined
    const cancelReader = () => {
      if (reader === undefined) return
      cancellation ??= reader.cancel()
      void cancellation.catch(() => undefined)
    }
    const flight = {
      cancel: () => {
        abort.abort()
        cancelReader()
      },
      close: () => owner.close(),
    }
    const owner = scope.child(flight.cancel)
    flights.set(control.id, flight)
    const active = () => scope.accepting && !closed && !abort.signal.aborted && flights.get(control.id) === flight
    const out: FrameOut = {
      control: frame => active() && transport.control(frame),
      chunk: (id, bytes) => active() && transport.chunk(id, bytes),
      ...(transport.buffered === undefined ? {} : { buffered: () => transport.buffered!() }),
    }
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
    const execute = async () => {
    try {
      const body = control.body === undefined ? undefined : decodeBase64(control.body)
      if (body !== undefined && body.byteLength > requestBodyBound(control.method, control.path)) {
        const message = new TextEncoder().encode(
          JSON.stringify({ error: { message: "The request is larger than the phone gateway carries." } }),
        )
        answerJson(out, control.id, 413, message)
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
          for (let at = 0; at < value.byteLength; at += ANSWER_SEND_SLICE_BYTES) {
            const capacity = await waitForSendCapacity()
            if (capacity === "aborted") return
            if (capacity === "stalled") {
              options.report(`[tend] an answer to ${control.method} ${control.path} stalled for ${Math.round(stall / 1000)} s and was cut.`)
              out.control({ t: "abort", id: control.id })
              return
            }
            if (!out.chunk(control.id, value.subarray(at, at + ANSWER_SEND_SLICE_BYTES))) return
          }
        }
      }
      if (!abort.signal.aborted) completed = out.control({ t: "end", id: control.id })
    } catch (error) {
      primary = { error }
      if (!abort.signal.aborted) {
        options.report(
          `[tend home] an answer for the relay failed: ${error instanceof Error ? error.message : String(error)}`,
        )
        out.control({ t: "abort", id: control.id })
      }
    } finally {
      if (!completed) flight.cancel()
      try {
        await cancellation
      } catch (error) {
        if (primary === undefined || error !== primary.error) throw error
      } finally {
        reader?.releaseLock()
        reader = undefined
        if (flights.get(control.id) === flight) flights.delete(control.id)
      }
    }
    }
    const finished = Promise.withResolvers<void>()
    owner.runFork(Effect.promise(async () => {
      try { await execute(); finished.resolve() }
      catch (error) { finished.reject(error); throw error }
    }).pipe(Effect.uninterruptible))
    const serving = finished.promise.finally(() => owner.close())
    void serving.catch(() => undefined)
    return serving
  }

  return {
    serve,
    abort: (id) => {
      return flights.get(id)?.close() ?? Promise.resolve()
    },
    abortAll: () => scope.close(),
    close: () => scope.close(),
    get inFlight() {
      return flights.size
    },
  }
}
