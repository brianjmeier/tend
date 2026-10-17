import { messageOf } from "../../../../packages/protocol/src/errors"

import { parseControl, type RelayControl } from "../../../../packages/protocol/src/frames"
import { MACHINE_UPLOAD_REQUEST_BODY_BOUND } from "../../../../packages/protocol/src/request-limits"
import { gatewayBusyBody, GATEWAY_BUSY_STATUS } from "../../../../packages/protocol/src/phone-gateway-wire"
import type { DaemonScope } from "../runtime/daemon-runtime"
import * as Effect from "effect/Effect"
import * as Queue from "effect/Queue"

import { answerJson, createFrameAnswerer, type FrameOut } from "../transport/answer-frames"
import { armDeadline, type ArmedDeadline } from "../runtime/deadline"
import type { Timers } from "../runtime/timers"
import { encodePlainChunk, encodePlainControl, homeSeal, PLAIN_CHUNK_HEADER_BYTES, readSealed, SEAL_FRAME_BOUND, type Seal, type SealKey } from "./seal"
import { reporterOf } from "../runtime/report"

export const SEAL_REFUSED_CODE = 4403
export const SEAL_BROKEN_CODE = 4400
export const SEAL_OVERLOADED_CODE = 1013
export const SEAL_SILENT_CODE = 4408
export const SEAL_OPEN_DEADLINE_MS = 10_000
export const SEAL_ADMISSION_DEADLINE_MS = 30_000
const CARRIER_HEADERS: ReadonlySet<string> = new Set(["x-forwarded-proto", "x-forwarded-host", "x-forwarded-for"])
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

export const SEALED_DOOR_LIMITS: SealedDoorLimits = {
  requestsInFlight: 16,
  presealFrames: 1,
  stagedFrames: 64,
  stagedBytes: 2 * MACHINE_UPLOAD_REQUEST_BODY_BOUND,
  frameBytes: SEAL_FRAME_BOUND,
}

export type SealedDoorOptions = {
  scope: DaemonScope
  key: SealKey
  limits: SealedDoorLimits
  subtle: SubtleCrypto
  answer: (request: Request, admit: () => void) => Promise<Response>
  send: (bytes: Uint8Array) => boolean
  close: (code: number, reason: string) => void
  admitted: () => void
  buffered?: () => number | undefined
  headers?: Record<string, string>
  timers: Timers
  now: () => number
  report?: (message: string) => void
}

type DoorCarrier = Pick<SealedDoorOptions, "send" | "close" | "admitted" | "headers" | "buffered">

export type PipeCarrier = DoorCarrier & { readonly buffered: () => number }

export type SealedPipeFactory = (carrier: PipeCarrier) => SealedDoor

export const sealedPipeFactory = (
  options: Pick<SealedDoorOptions, "scope" | "key" | "subtle" | "answer" | "timers" | "now">,
): (carrier: DoorCarrier) => SealedDoor => (carrier) => openSealedDoor({ ...options, limits: SEALED_DOOR_LIMITS, ...carrier })

export const openSealedDoor = (options: SealedDoorOptions): SealedDoor => {
  const limits = options.limits
  if (limits.requestsInFlight < 1 || limits.presealFrames < 1 || limits.stagedFrames < 1 || limits.stagedBytes < 1 ||
      limits.frameBytes <= PLAIN_CHUNK_HEADER_BYTES) {
    throw new Error("Every sealed door limit must be at least one, and the frame bound must be larger than a frame's header.")
  }
  const subtle = options.subtle
  const report = reporterOf(options.report)
  let gone = false
  const scope = options.scope.child(() => { gone = true })
  const answerer = createFrameAnswerer({
    scope,
    answer: (request) => options.answer(request, admit),
    timers: options.timers,
    now: options.now,
    report,
  })
  let seal: Seal | undefined
  type Staged = { readonly bytes: Uint8Array; readonly isOverBudget: boolean }
  let receiving!: Queue.Queue<Staged>
  let sending!: Queue.Queue<Uint8Array>

  const finish = (code: number, reason: string) => {
    if (gone || !scope.accepting) return
    gone = true
    void scope.close().catch((error: unknown) => report(`[tend] the sealed door did not close cleanly: ${messageOf(error)}`))
    try {
      options.close(code, reason)
    } catch {
    }
  }

  let owed = 0
  let staged = 0
  let holdsOverBudgetFrame = false
  let preseal = 0
  let isAdmitted = false
  let admission: ArmedDeadline | undefined
  function admit(): void {
    if (isAdmitted || gone) return
    isAdmitted = true
    admission?.release()
    options.admitted()
  }
  const awaitAdmission = (): void => {
    if (isAdmitted || gone) return
    admission = armDeadline({ ms: SEAL_ADMISSION_DEADLINE_MS, timers: options.timers }, () => finish(SEAL_SILENT_CODE, "the pipe opened no device session in time"))
  }
  const opening = armDeadline({ ms: SEAL_OPEN_DEADLINE_MS, timers: options.timers }, () => {
    if (seal === undefined) finish(SEAL_SILENT_CODE, "the pipe did not seal in time")
  })
  scope.own(async () => {
    opening.release()
    admission?.release()
  })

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
          report(`[tend seal] a frame could not be sealed: ${messageOf(error)}`)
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
          answerJson(out, control.id, GATEWAY_BUSY_STATUS, BUSY_BODY)
          return
        }
        const headers: Record<string, string> = {}
        for (const [key, value] of Object.entries(control.headers)) {
          if (typeof value !== "string") continue
          const lower = key.toLowerCase()
          if (CARRIER_HEADERS.has(lower)) continue
          headers[lower] = value
        }
        Object.assign(headers, options.headers ?? {})
        admission?.release()
        admission = undefined
        void answerer.serve({ ...control, headers }, out)
          .catch((error: unknown) => report(`[tend] the sealed door could not answer request ${String(control.id)}: ${messageOf(error)}`))
          .finally(() => { if (answerer.inFlight === 0) awaitAdmission() })
        return
      }
      case "abort":
        if (typeof control.id === "number") {
          void answerer.abort(control.id).catch((error: unknown) =>
            report(`[tend] the sealed door could not abort request ${String(control.id)}: ${messageOf(error)}`))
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
      opening.release()
      if (!options.send(outcome.welcome)) {
        finish(1011, "the carrier stopped accepting frames")
        return
      }
      awaitAdmission()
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
    yield* Effect.forever(Queue.take(receiving).pipe(Effect.flatMap(({ bytes, isOverBudget }) => Effect.promise(async () => {
      if (!isOverBudget) staged -= bytes.byteLength
      try { await open(bytes, isOverBudget) }
      catch (error) {
        report(`[tend seal] a frame failed: ${messageOf(error)}`)
        finish(SEAL_BROKEN_CODE, "the seal is broken")
      } finally {
        if (isOverBudget) holdsOverBudgetFrame = false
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
      if ((isOverBudget && holdsOverBudgetFrame) || !Queue.unsafeOffer(receiving, { bytes, isOverBudget })) {
        finish(SEAL_OVERLOADED_CODE, "the door is holding all the frames it will")
        return
      }
      if (seal === undefined) preseal += 1
      if (isOverBudget) holdsOverBudgetFrame = true
      else staged += bytes.byteLength
    },
    close: () => scope.close(),
    get sealed() {
      return seal !== undefined
    },
  }
}
