
import { parseControl, type RelayControl } from "../../../../packages/protocol/src/frames"
import type { DaemonScope } from "../runtime/daemon-runtime"
import * as Effect from "effect/Effect"
import * as Queue from "effect/Queue"

import { createFrameAnswerer, type FrameOut } from "../transport/answer-frames"
import { realTimers, type Timers } from "../runtime/timers"
import { encodePlainChunk, encodePlainControl, homeSeal, readSealed, type Seal, type SealKey } from "./seal"
import { reporterOf } from "../runtime/report"

export const SEAL_REFUSED_CODE = 4403
export const SEAL_BROKEN_CODE = 4400
const CARRIER_HEADERS = ["x-forwarded-proto", "x-forwarded-host", "x-forwarded-for", "x-tend-base"] as const

export type SealedDoor = {
  receive(bytes: Uint8Array): void
  close(): Promise<void>
  readonly sealed: boolean
}

export const openSealedDoor = (options: {
  scope: DaemonScope
  key: SealKey
  subtle?: SubtleCrypto
  answer: (request: Request) => Promise<Response>
  send: (bytes: Uint8Array) => boolean
  close: (code: number, reason: string) => void
  buffered?: () => number | undefined
  headers?: Record<string, string>
  timers?: Timers
  now?: () => number
  report?: (message: string) => void
}): SealedDoor => {
  const subtle = options.subtle ?? crypto.subtle
  const report = reporterOf(options.report)
  let gone = false
  const scope = options.scope.child(() => { gone = true })
  const answerer = createFrameAnswerer({
    scope,
    answer: options.answer,
    timers: options.timers ?? realTimers,
    now: options.now ?? Date.now,
    report,
  })
  let seal: Seal | undefined
  let receiving!: Queue.Queue<Uint8Array>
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

  const enqueue = (plain: Uint8Array): boolean => {
    if (gone || !scope.accepting || seal === undefined) return false
    owed += plain.byteLength
    return Queue.unsafeOffer(sending, plain)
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
    control: (frame) => enqueue(encodePlainControl(JSON.stringify(frame))),
    chunk: (id, bytes) => enqueue(encodePlainChunk(id, bytes)),
    ...(options.buffered === undefined
      ? {}
      : {
          buffered: () => {
            const held = options.buffered?.()
            return held === undefined ? undefined : held + owed
          },
        }),
  }

  const hear = (control: RelayControl) => {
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

  const open = async (bytes: Uint8Array) => {
    if (gone || !scope.accepting) return
    if (seal === undefined) {
      const outcome = await homeSeal(subtle, options.key, bytes)
      if (gone || !scope.accepting) return
      if (outcome.kind === "refused") {
        finish(SEAL_REFUSED_CODE, outcome.why)
        return
      }
      seal = outcome.seal
      if (!options.send(outcome.welcome)) finish(1011, "the carrier stopped accepting frames")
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
      hear(control)
    }
  }

  scope.runFork(Effect.gen(function*() {
    receiving = yield* Queue.unbounded<Uint8Array>()
    yield* Effect.forever(Queue.take(receiving).pipe(Effect.flatMap(bytes => Effect.promise(async () => {
      try { await open(bytes) }
      catch (error) {
        report(`[tend seal] a frame failed: ${error instanceof Error ? error.message : String(error)}`)
        finish(SEAL_BROKEN_CODE, "the seal is broken")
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
      if (!gone && scope.accepting) Queue.unsafeOffer(receiving, bytes)
    },
    close: () => scope.close(),
    get sealed() {
      return seal !== undefined
    },
  }
}
