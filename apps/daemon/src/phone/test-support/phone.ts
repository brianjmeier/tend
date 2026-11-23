import { lineControl, linePieces, readLineTold } from "../../../../../packages/protocol/src/phone"
import { ackBatcher, encodePipeAck } from "../../../../../packages/protocol/src/relay"
import { phoneHello, readSealed, type Seal } from "../../../../../packages/protocol/src/seal"
import type { Cryptography, Line, Lines } from "../../../../../packages/world/src/index"

export type Answered = { readonly status: number; readonly body: Uint8Array; readonly ended: "end" | "cut" | "open" }

export type SealedClient = {
  request(method: "GET" | "POST", path: string, body: unknown): Promise<Answered>
  firstLines(method: "GET" | "POST", path: string, body: unknown, count: number): Promise<readonly string[]>
  sendRaw(sealed: Uint8Array): void
  sentFrames(): readonly Uint8Array[]
  readonly closed: Promise<{ readonly code: number; readonly reason: string }>
  close(): void
}

type Waiting = { status: number | null; readonly pieces: Uint8Array[]; readonly heard: () => void; ended: Answered["ended"] }

const joined = (pieces: readonly Uint8Array[]): Uint8Array => {
  const whole = new Uint8Array(pieces.reduce((total, piece) => total + piece.length, 0))
  pieces.reduce((at, piece) => {
    whole.set(piece, at)
    return at + piece.length
  }, 0)
  return whole
}

const encoded = (body: unknown): Uint8Array => (body === null ? new Uint8Array() : new TextEncoder().encode(JSON.stringify(body)))

export const pipeAddressOf = (pipes: string): string => `${pipes.replace(/^http/, "ws")}/pipe`

export const sealedClient = async (lines: Lines, crypto: Cryptography, pipes: string, fingerprint: string): Promise<SealedClient> => {
  const hello = await phoneHello(crypto, fingerprint)
  const welcomed = Promise.withResolvers<Seal>()
  const closed = Promise.withResolvers<{ readonly code: number; readonly reason: string }>()
  const waiting = new Map<number, Waiting>()
  const frames: Uint8Array[] = []
  let seal: Seal | null = null
  let line: Line | null = null
  let reading: Promise<void> = Promise.resolve()
  let sending: Promise<void> = Promise.resolve()
  let next = 1
  const acked = ackBatcher((bytes) => line?.send(encodePipeAck(bytes)))

  const heardSealed = async (bytes: Uint8Array): Promise<void> => {
    if (seal === null) {
      seal = await hello.finish(bytes)
      welcomed.resolve(seal)
      return
    }
    const read = await readSealed(seal, bytes)
    if (read.kind === "broken") throw new Error(read.why)
    if (read.frame.kind === "chunk") {
      const one = waiting.get(read.frame.id)
      one?.pieces.push(read.frame.data.slice())
      one?.heard()
      return
    }
    const told = readLineTold(read.frame.text)
    const one = told === null ? undefined : waiting.get(told.id)
    if (told === null || one === undefined) return
    if (told.kind === "answer") one.status = told.status
    else one.ended = told.kind
    one.heard()
  }

  const dialing = await lines.dial(pipeAddressOf(pipes), {
    text: () => {},
    bytes: (message) => {
      reading = reading.then(() => heardSealed(message)).then(() => acked(message.length))
    },
    closed: (code, reason) => {
      closed.resolve({ code, reason })
      for (const one of waiting.values()) one.heard()
    },
  })
  if (dialing.kind !== "open") throw new Error(`the pipe did not open: ${dialing.why}`)
  line = dialing.line
  line.send(hello.hello)
  const opened = await Promise.race([welcomed.promise, closed.promise.then(() => null)])

  const sendSealed = (plain: Uint8Array): void => {
    sending = sending.then(async () => {
      if (opened === null) return
      const sealed = await opened.seal(plain)
      frames.push(sealed)
      line?.send(sealed)
    })
  }

  const asked = (method: "GET" | "POST", path: string, body: unknown, heard: () => void): Waiting => {
    const id = next
    next += 1
    const bytes = encoded(body)
    const one: Waiting = { status: null, pieces: [], heard, ended: "open" }
    waiting.set(id, one)
    sendSealed(lineControl({ kind: "request", id, method, path, bytes: bytes.length }))
    for (const piece of linePieces(id, bytes)) sendSealed(piece)
    return one
  }

  let gone = false
  void closed.promise.then(() => {
    gone = true
  })

  return {
    request: (method, path, body) =>
      new Promise((resolve) => {
        const one: Waiting = asked(method, path, body, () => {
          if (one.ended !== "open" || gone) resolve({ status: one.status ?? 0, body: joined(one.pieces), ended: one.ended })
        })
      }),
    firstLines: (method, path, body, count) =>
      new Promise((resolve) => {
        const one: Waiting = asked(method, path, body, () => {
          const said = new TextDecoder().decode(joined(one.pieces)).split("\n").filter((text) => text !== "")
          if (said.length >= count || one.ended !== "open" || gone) resolve(said.slice(0, count))
        })
      }),
    sendRaw: (sealed) => {
      line?.send(sealed)
    },
    sentFrames: () => [...frames],
    closed: closed.promise,
    close: () => line?.close(1000, "the phone is done"),
  }
}
