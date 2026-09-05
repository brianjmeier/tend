/**
 * The home's end of a sealed pipe: bytes in from some carrier — the relay's
 * pipe, the arm's own `/pipe` WebSocket — bytes out to the same carrier, and
 * between them the seal (seal.ts) and the arm's door. The carrier is never
 * trusted with anything: the first frame must be a hello for THIS home's
 * key, every later frame must open, and what opens is the relay's request
 * vocabulary (relay/frames.ts) answered through the same loop the clear
 * relay path uses (answer-frames.ts).
 *
 * Frames are handled in the order they arrive and sent in the order they
 * were asked for — the seal counts, so neither side may reorder. A broken
 * seal, a hello for another home, or a frame that is not one closes the
 * pipe with a code the phone can read and abandons every answer in flight.
 */

import { parseControl, type RelayControl } from "../../../../packages/protocol/src/frames"

import { createFrameAnswerer, type FrameOut } from "../transport/answer-frames"
import { type HomeLinkTimers, systemHomeLinkTimers } from "./home-link-timers"
import { encodePlainChunk, encodePlainControl, homeSeal, readSealed, type Seal, type SealKey } from "./seal"

/** The pipe's first frame did not open — not a hello, or another home's. */
export const SEAL_REFUSED_CODE = 4403
/** A frame after the handshake that the seal would not open. */
export const SEAL_BROKEN_CODE = 4400
/** Headers a phone may not set for itself: what a carrier says about it. */
const CARRIER_HEADERS = ["x-forwarded-proto", "x-forwarded-host", "x-forwarded-for", "x-tend-base"] as const

export type SealedDoor = {
  /** A frame from the carrier — the hello first, sealed frames after. */
  receive(bytes: Uint8Array): void
  /** The carrier is gone: every answer in flight stops. Idempotent. */
  close(): void
  /** True once the hello opened. */
  readonly sealed: boolean
}

export const openSealedDoor = (options: {
  key: SealKey
  subtle?: SubtleCrypto
  /** The arm's door, in process. */
  answer: (request: Request) => Promise<Response>
  /** Frames to the carrier; false once the carrier is gone. */
  send: (bytes: Uint8Array) => boolean
  /** Close the carrier's side of the pipe, with a reason the phone reads. */
  close: (code: number, reason: string) => void
  /** Unsent bytes the carrier holds, when it knows. */
  buffered?: () => number | undefined
  /** What this door says about where the phone came from — the relay's
   *  host as `x-forwarded-host` for the away door, nothing at home. */
  headers?: Record<string, string>
  timers?: HomeLinkTimers
  now?: () => number
  report?: (message: string) => void
}): SealedDoor => {
  const subtle = options.subtle ?? crypto.subtle
  const report = options.report ?? ((message) => console.error(message))
  const answerer = createFrameAnswerer({
    answer: options.answer,
    timers: options.timers ?? systemHomeLinkTimers,
    now: options.now ?? Date.now,
    report,
  })
  let seal: Seal | undefined
  let gone = false
  /* Frames in and frames out each keep their order behind a chain. */
  let receiving: Promise<void> = Promise.resolve()
  let sending: Promise<void> = Promise.resolve()

  const finish = (code: number, reason: string) => {
    if (gone) return
    gone = true
    answerer.abortAll()
    try {
      options.close(code, reason)
    } catch {
      /* already gone */
    }
  }

  /* Frames taken in but not yet sealed and handed on. Sealing is a chain, so
     the transport's own count cannot see them — and a ceiling that cannot see
     them never slows an answer down, which lets the socket run past whatever
     backpressure limit it keeps. */
  let owed = 0

  const enqueue = (plain: Uint8Array): boolean => {
    if (gone || seal === undefined) return false
    const line = seal
    owed += plain.byteLength
    sending = sending.then(async () => {
      try {
        if (gone) return
        let sealed: Uint8Array
        try {
          sealed = await line.seal(plain)
        } catch (error) {
          report(`[tend seal] a frame could not be sealed: ${error instanceof Error ? error.message : String(error)}`)
          finish(SEAL_BROKEN_CODE, "the seal is broken")
          return
        }
        try {
          if (!options.send(sealed)) finish(1011, "the carrier stopped accepting frames")
        } catch {
          finish(1011, "the carrier stopped accepting frames")
        }
      } finally {
        owed -= plain.byteLength
      }
    })
    return true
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
        void answerer.serve({ ...control, headers }, out)
        return
      }
      case "abort":
        if (typeof control.id === "number") answerer.abort(control.id)
        return
      default:
        /* A phone has nothing else to say; the rest is the home's vocabulary. */
        return
    }
  }

  const open = async (bytes: Uint8Array) => {
    if (gone) return
    if (seal === undefined) {
      const outcome = await homeSeal(subtle, options.key, bytes)
      if (gone) return
      if (outcome.kind === "refused") {
        finish(SEAL_REFUSED_CODE, outcome.why)
        return
      }
      seal = outcome.seal
      if (!options.send(outcome.welcome)) gone = true
      return
    }
    const read = await readSealed(seal, bytes)
    if (read.kind === "broken") {
      finish(SEAL_BROKEN_CODE, read.why)
      return
    }
    if (gone) return
    if (read.frame.kind === "control") {
      const control = parseControl(read.frame.text)
      if (control === undefined) {
        finish(SEAL_BROKEN_CODE, "a control that is not one")
        return
      }
      hear(control)
    }
    /* A chunk from a phone: bodies ride the request, so there is nothing
       to do with one — and nothing to break over. */
  }

  return {
    receive: (bytes) => {
      receiving = receiving.then(() => open(bytes)).catch((error) => {
        report(`[tend seal] a frame failed: ${error instanceof Error ? error.message : String(error)}`)
        finish(SEAL_BROKEN_CODE, "the seal is broken")
      })
    },
    close: () => {
      if (gone) return
      gone = true
      answerer.abortAll()
    },
    get sealed() {
      return seal !== undefined
    },
  }
}
