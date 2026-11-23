import { HEALTH_PATH } from "../../../../packages/protocol/src/health"
import { LINE_REQUEST_BYTES_BOUND, lineControl, linePieces, readLineAsk, type LineAsk } from "../../../../packages/protocol/src/phone"
import { daemonSeal, readSealed, type Seal } from "../../../../packages/protocol/src/seal"
import type { Cryptography, KeyPair, Serve, Served, Timers } from "../../../../packages/world/src/index"
import type { Report } from "../scope/task"
import type { PipeCarrier, PipeDoor } from "./link"

export const SEAL_OPEN_MS = 10_000
export const DOOR_REQUESTS = 16

export const REFUSED_CODE = 4403
export const BROKEN_CODE = 4400
export const SILENT_CODE = 4408
export const BUSY_CODE = 1013

type Request = Extract<LineAsk, { readonly kind: "request" }>

type Filling = { readonly asked: Request; readonly pieces: Uint8Array[]; have: number }

export type DoorOptions = {
  readonly crypto: Cryptography
  readonly key: KeyPair
  readonly clock: Timers
  readonly serve: Serve
  readonly carrier: PipeCarrier
  readonly report: Report
}

const JSON_TYPE: readonly (readonly [string, string])[] = [["content-type", "application/json"]]

export const refusalServed = (status: number, kind: string, why: string): Served => ({ kind: "whole", status, headers: JSON_TYPE, body: new TextEncoder().encode(JSON.stringify({ error: { kind, why } })) })

const UNPAIRED = "this phone has not paired with this daemon"

const joined = (pieces: readonly Uint8Array[], length: number): Uint8Array => {
  const whole = new Uint8Array(length)
  let at = 0
  for (const piece of pieces) {
    whole.set(piece, at)
    at += piece.length
  }
  return whole
}

export const sealedDoor = (options: DoorOptions): PipeDoor => {
  const { carrier, clock, report } = options
  let seal: Seal | null = null
  let gone = false
  let inbound: Promise<void> = Promise.resolve()
  let outbound: Promise<boolean> = Promise.resolve(true)
  const flights = new Map<number, AbortController>()
  const filling = new Map<number, Filling>()
  let held = 0

  const end = (): void => {
    if (gone) return
    gone = true
    clock.clearTimeout(opening)
    for (const flight of flights.values()) flight.abort()
    flights.clear()
    filling.clear()
  }

  const finish = (code: number, reason: string): void => {
    if (gone) return
    end()
    carrier.close(code, reason)
  }

  const opening = clock.setTimeout(() => {
    if (seal === null) finish(SILENT_CODE, "the pipe did not seal in time")
  }, SEAL_OPEN_MS)

  const queued = (send: () => Promise<boolean>): Promise<boolean> => {
    const sent = outbound.then(async () => (gone ? false : send()))
    outbound = sent.catch((error: unknown) => {
      report("sealing a frame for the phone", error)
      finish(BROKEN_CODE, "the seal is broken")
      return false
    })
    return outbound
  }

  const sendPlain = (plain: Uint8Array): Promise<boolean> =>
    queued(async () => {
      if (seal === null) return false
      return carrier.send(await seal.seal(plain))
    })

  const sendServed = async (id: number, served: Served, signal: AbortSignal): Promise<void> => {
    if (!(await sendPlain(lineControl({ kind: "answer", id, status: served.status })))) return
    if (served.kind === "whole") {
      for (const piece of linePieces(id, served.body)) if (!(await sendPlain(piece))) return
    } else {
      for await (const line of served.lines) {
        if (signal.aborted) break
        for (const piece of linePieces(id, line)) if (!(await sendPlain(piece))) return
      }
    }
    if (!signal.aborted) await sendPlain(lineControl({ kind: "end", id }))
  }

  const servedFor = (asked: Request, body: Uint8Array, signal: AbortSignal): Promise<Served> => {
    if (asked.method === "GET" && asked.path === HEALTH_PATH) return options.serve({ method: asked.method, path: asked.path, headers: [], body, signal })
    return Promise.resolve(refusalServed(401, "unauthorized", UNPAIRED))
  }

  const answer = async (asked: Request, body: Uint8Array): Promise<void> => {
    const flight = new AbortController()
    flights.set(asked.id, flight)
    try {
      await sendServed(asked.id, await servedFor(asked, body, flight.signal), flight.signal)
    } catch (error) {
      if (flight.signal.aborted) return
      report(`answering ${asked.method} ${asked.path} for a phone`, error)
      await sendPlain(lineControl({ kind: "cut", id: asked.id, why: "the daemon could not answer that" }))
    } finally {
      if (flights.get(asked.id) === flight) flights.delete(asked.id)
    }
  }

  const dispatch = (asked: Request, body: Uint8Array): void => {
    void answer(asked, body).catch((error: unknown) => report(`answering ${asked.method} ${asked.path} for a phone`, error))
  }

  const request = (asked: Request): void => {
    if (flights.has(asked.id) || filling.has(asked.id)) {
      finish(BROKEN_CODE, "a request reused an id still in use")
      return
    }
    if (flights.size + filling.size >= DOOR_REQUESTS) {
      sendServed(asked.id, refusalServed(503, "machine", `a phone asks at most ${DOOR_REQUESTS} things at once`), new AbortController().signal).catch((error: unknown) => report("telling a phone the door is busy", error))
      return
    }
    if (asked.bytes === 0) dispatch(asked, new Uint8Array())
    else filling.set(asked.id, { asked, pieces: [], have: 0 })
  }

  const piece = (id: number, data: Uint8Array): void => {
    const waiting = filling.get(id)
    if (waiting === undefined || waiting.have + data.length > waiting.asked.bytes) {
      finish(BROKEN_CODE, "bytes for no request that waits for them")
      return
    }
    if (held + data.length > LINE_REQUEST_BYTES_BOUND) {
      finish(BUSY_CODE, "the phone sent more at once than the door holds")
      return
    }
    held += data.length
    waiting.pieces.push(data.slice())
    waiting.have += data.length
    if (waiting.have < waiting.asked.bytes) return
    filling.delete(id)
    held -= waiting.have
    dispatch(waiting.asked, joined(waiting.pieces, waiting.have))
  }

  const control = (text: string): void => {
    const asked = readLineAsk(text)
    if (asked === null) finish(BROKEN_CODE, "a control that is not one")
    else if (asked.kind === "request") request(asked)
    else {
      flights.get(asked.id)?.abort()
      filling.delete(asked.id)
    }
  }

  const opened = async (bytes: Uint8Array): Promise<void> => {
    const outcome = await daemonSeal(options.crypto, options.key, bytes)
    if (gone) return
    if (outcome.kind === "refused") {
      finish(REFUSED_CODE, outcome.why)
      return
    }
    seal = outcome.seal
    clock.clearTimeout(opening)
    await queued(() => carrier.send(outcome.welcome))
  }

  const hear = async (bytes: Uint8Array): Promise<void> => {
    if (gone) return
    if (seal === null) {
      await opened(bytes)
      return
    }
    const read = await readSealed(seal, bytes)
    if (gone) return
    if (read.kind === "broken") finish(BROKEN_CODE, read.why)
    else if (read.frame.kind === "control") control(read.frame.text)
    else piece(read.frame.id, read.frame.data)
  }

  return {
    heard: (bytes) => {
      inbound = inbound
        .then(() => hear(bytes))
        .then(() => carrier.read(bytes.length))
        .catch((error: unknown) => {
          report("reading a frame from a phone", error)
          finish(BROKEN_CODE, "the seal is broken")
        })
    },
    ended: end,
  }
}
