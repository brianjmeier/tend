
import { parseControl, type RelayControl } from "../../../../packages/protocol/src/frames"
import { MACHINE_UPLOAD_REQUEST_BODY_BOUND } from "../../../../packages/protocol/src/request-limits"
import { gatewayBusyBody, GATEWAY_BUSY_STATUS } from "../../../../packages/protocol/src/phone-gateway-wire"
import type { DaemonScope } from "../runtime/daemon-runtime"
import * as Effect from "effect/Effect"
import * as Queue from "effect/Queue"

import { createFrameAnswerer, type FrameOut } from "../transport/answer-frames"
import type { Timers } from "../runtime/timers"
import { encodePlainChunk, encodePlainControl, homeSeal, PLAIN_CHUNK_HEADER_BYTES, readSealed, SEAL_FRAME_BOUND, type Seal, type SealKey } from "./seal"
import { reporterOf } from "../runtime/report"

export const SEAL_REFUSED_CODE = 4403
export const SEAL_BROKEN_CODE = 4400
export const SEAL_OVERLOADED_CODE = 1013
export const SEAL_SILENT_CODE = 4408
export const SEAL_OPEN_DEADLINE_MS = 10_000
const CARRIER_HEADERS = ["x-forwarded-proto", "x-forwarded-host", "x-forwarded-for", "x-tend-base"] as const
const BUSY_HEADERS = { "cache-control": "no-store", "content-type": "application/json" } as const
const BUSY_BODY = new TextEncoder().encode(gatewayBusyBody())

export type SealedDoor = {
  receive(bytes: Uint8Array): void
  close(): Promise<void>
  readonly sealed: boolean
}

export type SealedDoorLimits = {
  readonly requestsInFlight: number
  readonly presealFrames: number
  readonly stagedFrames: number
  readonly stagedBytes: number
  readonly frameBytes: number
}

/** The custody one connection is given, each bound sized by the traffic that justifies it.
 *
 * Requests: sixteen at once. Ordinary phone traffic is a handful of streams, polls
 * and parked `sessions.await` waits — each parked for up to two hours without sending
 * bytes, which is why this counts requests rather than bytes — and a stalled
 * connection's worst case is every slot holding the answer ceiling plus one frame not
 * yet sealed: sixteen keeps that under three hundred megabytes, where thirty-two was
 * nearly six hundred. Staged frames: two upload pieces, so one piece can be decoded
 * while the next waits, with the frame count covering floods too small to reach the
 * byte bound. The frame bound is one request body as the wire carries it.
 */
export const SEALED_DOOR_LIMITS: SealedDoorLimits = {
  requestsInFlight: 16,
  presealFrames: 1,
  stagedFrames: 64,
  stagedBytes: 2 * MACHINE_UPLOAD_REQUEST_BODY_BOUND,
  frameBytes: SEAL_FRAME_BOUND,
}

export const openSealedDoor = (options: {
  scope: DaemonScope
  key: SealKey
  limits?: SealedDoorLimits
  subtle?: SubtleCrypto
  answer: (request: Request) => Promise<Response>
  send: (bytes: Uint8Array) => boolean
  close: (code: number, reason: string) => void
  sealed: () => void
  buffered?: () => number | undefined
  headers?: Record<string, string>
  timers: Timers
  now: () => number
  report?: (message: string) => void
}): SealedDoor => {
  const limits = options.limits ?? SEALED_DOOR_LIMITS
  if (limits.requestsInFlight < 1 || limits.presealFrames < 1 || limits.stagedFrames < 1 || limits.stagedBytes < 1 ||
      limits.frameBytes <= PLAIN_CHUNK_HEADER_BYTES) {
    throw new Error("Every sealed door limit must be at least one, and the frame bound must be larger than a frame's header.")
  }
  const subtle = options.subtle ?? crypto.subtle
  const report = reporterOf(options.report)
  let gone = false
  const scope = options.scope.child(() => { gone = true })
  const answerer = createFrameAnswerer({
    scope,
    answer: options.answer,
    timers: options.timers,
    now: options.now,
    report,
  })
  let seal: Seal | undefined
  type Staged = { readonly bytes: Uint8Array; readonly overBudget: boolean }
  let receiving!: Queue.Queue<Staged>
  let sending!: Queue.Queue<Uint8Array>

  const describe = (error: unknown) => error instanceof Error ? error.message : String(error)
  const finish = (code: number, reason: string) => {
    if (gone || !scope.accepting) return
    gone = true
    void scope.close().catch((error: unknown) => report(`[tend] the sealed door did not close cleanly: ${describe(error)}`))
    try {
      options.close(code, reason)
    } catch {
    }
  }

  let owed = 0
  let staged = 0
  let overBudget = 0
  let preseal = 0
  const opening = options.timers.setTimeout(() => {
    if (seal === undefined) finish(SEAL_SILENT_CODE, "the pipe did not seal in time")
  }, SEAL_OPEN_DEADLINE_MS)
  scope.own(async () => { options.timers.clearTimeout(opening) })

  const give = (plain: Uint8Array): boolean => {
    if (gone || !scope.accepting || seal === undefined) return false
    owed += plain.byteLength
    if (!Queue.unsafeOffer(sending, plain)) {
      owed -= plain.byteLength
      return false
    }
    return true
  }

  const send = async (plain: Uint8Array) => {
      const line = seal
      try {
        if (gone || !scope.accepting || line === undefined) return
        let sealed: Uint8Array
        try {
          sealed = await line.seal(plain)
        } catch (error) {
          report(`[tend seal] a frame could not be sealed: ${error instanceof Error ? error.message : String(error)}`)
          finish(SEAL_BROKEN_CODE, "the seal is broken")
          return
        }
        if (gone || !scope.accepting) return
        try {
          if (!options.send(sealed)) finish(1011, "the carrier stopped accepting frames")
        } catch {
          finish(1011, "the carrier stopped accepting frames")
        }
      } finally {
        owed -= plain.byteLength
      }
  }

  const out: FrameOut = {
    control: (frame) => {
      const plain = encodePlainControl(JSON.stringify(frame))
      if (plain.byteLength <= limits.frameBytes || frame.t !== "res") return give(plain)
      report("[tend] a sealed answer's head was larger than the seal carries, so that request was abandoned.")
      give(encodePlainControl(JSON.stringify({ t: "abort", id: frame.id })))
      return false
    },
    chunk: (id, bytes) => {
      const room = limits.frameBytes - PLAIN_CHUNK_HEADER_BYTES
      if (bytes.byteLength <= room) return give(encodePlainChunk(id, bytes))
      for (let at = 0; at < bytes.byteLength; at += room) {
        if (!give(encodePlainChunk(id, bytes.subarray(at, at + room)))) return false
      }
      return true
    },
    ...(options.buffered === undefined
      ? {}
      : {
          buffered: () => {
            const held = options.buffered?.()
            return held === undefined ? undefined : held + owed
          },
        }),
  }

  const refuseBusy = (id: number): void => {
    if (!out.control({ t: "res", id, status: GATEWAY_BUSY_STATUS, headers: BUSY_HEADERS })) return
    if (!out.chunk(id, BUSY_BODY)) return
    out.control({ t: "end", id })
  }

  const hear = (control: RelayControl, isOverBudget: boolean) => {
    switch (control.t) {
      case "req": {
        if (
          typeof control.id !== "number" ||
          typeof control.method !== "string" ||
          typeof control.path !== "string" ||
          typeof control.headers !== "object" ||
          control.headers === null
        ) {
          finish(SEAL_BROKEN_CODE, "a request that is not one")
          return
        }
        if (isOverBudget || answerer.inFlight >= limits.requestsInFlight) {
          refuseBusy(control.id)
          return
        }
        const headers: Record<string, string> = {}
        for (const [key, value] of Object.entries(control.headers)) {
          if (typeof value !== "string") continue
          const lower = key.toLowerCase()
          if ((CARRIER_HEADERS as readonly string[]).includes(lower)) continue
          headers[lower] = value
        }
        Object.assign(headers, options.headers ?? {})
        void answerer.serve({ ...control, headers }, out).catch((error: unknown) =>
          report(`[tend] the sealed door could not answer request ${String(control.id)}: ${describe(error)}`))
        return
      }
      case "abort":
        if (typeof control.id === "number") {
          void answerer.abort(control.id).catch((error: unknown) =>
            report(`[tend] the sealed door could not abort request ${String(control.id)}: ${describe(error)}`))
        }
        return
      default:
        return
    }
  }

  const open = async (bytes: Uint8Array, isOverBudget: boolean) => {
    if (gone || !scope.accepting) return
    if (seal === undefined) {
      const outcome = await homeSeal(subtle, options.key, bytes, limits.frameBytes)
      if (gone || !scope.accepting) return
      if (outcome.kind === "refused") {
        finish(SEAL_REFUSED_CODE, outcome.why)
        return
      }
      seal = outcome.seal
      options.timers.clearTimeout(opening)
      if (!options.send(outcome.welcome)) {
        finish(1011, "the carrier stopped accepting frames")
        return
      }
      options.sealed()
      return
    }
    const read = await readSealed(seal, bytes)
    if (read.kind === "broken") {
      finish(SEAL_BROKEN_CODE, read.why)
      return
    }
    if (gone || !scope.accepting) return
    if (read.frame.kind === "control") {
      const control = parseControl(read.frame.text)
      if (control === undefined) {
        finish(SEAL_BROKEN_CODE, "a control that is not one")
        return
      }
      hear(control, isOverBudget)
    }
  }

  scope.runFork(Effect.gen(function*() {
    receiving = yield* Queue.bounded<Staged>(limits.stagedFrames)
    yield* Effect.forever(Queue.take(receiving).pipe(Effect.flatMap(({ bytes, overBudget: isOverBudget }) => Effect.promise(async () => {
      if (!isOverBudget) staged -= bytes.byteLength
      try { await open(bytes, isOverBudget) }
      catch (error) {
        report(`[tend seal] a frame failed: ${error instanceof Error ? error.message : String(error)}`)
        finish(SEAL_BROKEN_CODE, "the seal is broken")
      } finally {
        if (isOverBudget) overBudget -= 1
      }
    }).pipe(Effect.uninterruptible)))).pipe(Effect.ensuring(Queue.shutdown(receiving)))
  }))
  scope.runFork(Effect.gen(function*() {
    sending = yield* Queue.unbounded<Uint8Array>()
    yield* Effect.forever(Queue.take(sending).pipe(Effect.flatMap(bytes => Effect.promise(() => send(bytes)).pipe(Effect.uninterruptible))))
      .pipe(Effect.ensuring(Queue.shutdown(sending)), Effect.ensuring(Effect.sync(() => { owed = 0 })))
  }))

  return {
    receive: (bytes) => {
      if (gone || !scope.accepting) return
      if (seal === undefined && preseal >= limits.presealFrames) {
        finish(SEAL_OVERLOADED_CODE, "the door takes one frame before the seal opens")
        return
      }
      const isOverBudget = staged + bytes.byteLength > limits.stagedBytes
      if ((isOverBudget && overBudget > 0) || !Queue.unsafeOffer(receiving, { bytes, overBudget: isOverBudget })) {
        finish(SEAL_OVERLOADED_CODE, "the door is holding all the frames it will")
        return
      }
      if (seal === undefined) preseal += 1
      if (isOverBudget) overBudget += 1
      else staged += bytes.byteLength
    },
    close: () => scope.close(),
    get sealed() {
      return seal !== undefined
    },
  }
}
