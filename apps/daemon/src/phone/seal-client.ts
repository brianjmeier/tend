
import { encodeBase64, parseControl, type RelayControl } from "../../../../packages/protocol/src/frames"

import { encodePlainControl, phoneHello, readSealed, type Seal } from "./seal"
import { encodePipeAck, ROUTE_PIPE_ACK_BYTES } from "../../../../packages/protocol/src/route-relay-wire"
import type { Timers } from "../runtime/timers"

export const SEAL_HANDSHAKE_TIMEOUT_MS = 10_000

export type SealSocket = {
  binaryType: string
  send(data: string | Uint8Array): void
  close(code?: number, reason?: string): void
  addEventListener(type: "open", listener: () => void): void
  addEventListener(type: "close", listener: (event: { code: number; reason: string }) => void): void
  addEventListener(type: "error", listener: () => void): void
  addEventListener(type: "message", listener: (event: { data: unknown }) => void): void
}

export type SealedRequestInit = {
  method?: string
  headers?: Record<string, string>
  body?: string | Uint8Array
  signal?: AbortSignal
}

export type SealedLine = {
  fetch(path: string, init?: SealedRequestInit): Promise<Response>
  close(): void
  readonly closed: Promise<{ code: number; reason: string }>
}

export class LineClosed extends Error {
  constructor(public readonly code: number, reason: string) {
    super(`The sealed line closed (${code}${reason.length > 0 ? ` ${reason}` : ""}).`)
    this.name = "LineClosed"
  }
}

const bytesOf = (data: unknown): Uint8Array | undefined => {
  if (data instanceof Uint8Array) return data
  if (data instanceof ArrayBuffer) return new Uint8Array(data)
  return undefined
}

const BODILESS = new Set([101, 204, 205, 304])

type Pending = {
  head: (response: Response) => void
  fail: (error: Error) => void
  controller?: ReadableStreamDefaultController<Uint8Array>
  headArrived: boolean
  done: boolean
}

const abortFrame = (id: number): Uint8Array =>
  encodePlainControl(JSON.stringify({ t: "abort", id } satisfies RelayControl))

export const openSealedLine = async (options: {
  socket: SealSocket
  fingerprint: string
  subtle?: SubtleCrypto
  timers: Timers
  handshakeTimeoutMs?: number
}): Promise<SealedLine> => {
  const subtle = options.subtle ?? crypto.subtle
  const timers = options.timers
  const socket = options.socket
  socket.binaryType = "arraybuffer"
  let seal: Seal | undefined
  let nextId = 1
  const pending = new Map<number, Pending>()
  let ended: { code: number; reason: string } | undefined
  let resolveClosed!: (end: { code: number; reason: string }) => void
  const closed = new Promise<{ code: number; reason: string }>((resolve) => {
    resolveClosed = resolve
  })
  let receiving: Promise<void> = Promise.resolve()
  let sending: Promise<void> = Promise.resolve()
  let welcome: ((bytes: Uint8Array) => void) | undefined
  let failHandshake: ((error: Error) => void) | undefined

  const finish = (id: number, flight: Pending): boolean => {
    if (flight.done) return false
    flight.done = true
    pending.delete(id)
    return true
  }

  const failFlight = (id: number, flight: Pending, error: Error) => {
    if (!finish(id, flight)) return
    if (!flight.headArrived) flight.fail(error)
    try {
      flight.controller?.error(error)
    } catch {
    }
  }

  const failAll = (error: Error) => {
    for (const [id, flight] of pending) failFlight(id, flight, error)
    pending.clear()
  }

  const hangUp = (code: number, reason: string) => {
    try {
      socket.close(code, reason)
    } catch {
    }
  }

  const end = (code: number, reason: string) => {
    if (ended !== undefined) return
    ended = { code, reason }
    const error = new LineClosed(code, reason)
    failHandshake?.(error)
    failAll(error)
    resolveClosed(ended)
  }

  socket.addEventListener("close", (event) => end(event.code, event.reason))
  socket.addEventListener("error", () => {
  })

  const send = (plain: Uint8Array) => {
    if (ended !== undefined || seal === undefined) return
    const line = seal
    sending = sending.then(async () => {
      if (ended !== undefined) return
      try {
        socket.send(await line.seal(plain))
      } catch {
        hangUp(4400, "the seal is broken")
      }
    })
  }

  const hear = (control: RelayControl) => {
    if (typeof (control as { id?: unknown }).id !== "number") return
    const id = (control as { id: number }).id
    const flight = pending.get(id)
    if (flight === undefined || flight.done) return
    switch (control.t) {
      case "res": {
        if (typeof control.status !== "number" || typeof control.headers !== "object" || control.headers === null) {
          hangUp(4400, "a head that is not one")
          return
        }
        flight.headArrived = true
        const headers = new Headers()
        for (const [key, value] of Object.entries(control.headers)) {
          if (typeof value === "string") headers.append(key, value)
        }
        if (BODILESS.has(control.status)) {
          finish(id, flight)
          flight.head(new Response(null, { status: control.status, headers }))
          return
        }
        const body = new ReadableStream<Uint8Array>({
          start(controller) {
            flight.controller = controller
          },
          cancel() {
            if (finish(id, flight)) send(abortFrame(id))
          },
        })
        flight.head(new Response(body, { status: control.status, headers }))
        return
      }
      case "end":
        finish(id, flight)
        if (!flight.headArrived) flight.fail(new Error("The answer ended before its head."))
        try {
          flight.controller?.close()
        } catch {
        }
        return
      case "abort":
        failFlight(id, flight, new Error("The home aborted the answer."))
        return
      default:
        return
    }
  }

  const open = async (bytes: Uint8Array) => {
    if (ended !== undefined) return
    if (seal === undefined) {
      welcome?.(bytes)
      return
    }
    const read = await readSealed(seal, bytes)
    if (read.kind === "broken") {
      hangUp(4400, read.why)
      return
    }
    const frame = read.frame
    if (frame.kind === "control") {
      const control = parseControl(frame.text)
      if (control === undefined) {
        hangUp(4400, "a control that is not one")
        return
      }
      hear(control)
      return
    }
    const flight = pending.get(frame.id)
    if (flight === undefined || flight.done || flight.controller === undefined) return
    try {
      flight.controller.enqueue(frame.data.slice())
    } catch {
    }
  }

  let unacknowledged = 0
  const acknowledge = (bytes: number) => {
    unacknowledged += bytes
    if (ended !== undefined || unacknowledged < ROUTE_PIPE_ACK_BYTES) return
    socket.send(encodePipeAck(unacknowledged))
    unacknowledged = 0
  }

  socket.addEventListener("message", (event) => {
    const bytes = bytesOf(event.data)
    if (bytes === undefined) {
      hangUp(4400, "a pipe carries bytes")
      return
    }
    receiving = receiving.then(() => open(bytes)).then(() => acknowledge(bytes.byteLength)).catch(() => {})
  })

  const hello = await phoneHello(subtle, options.fingerprint)
  await new Promise<void>((resolve, reject) => {
    failHandshake = reject
    const timer = timers.setTimeout(() => {
      reject(new Error("The home did not answer the hello in time."))
      hangUp(4408, "handshake timeout")
    }, options.handshakeTimeoutMs ?? SEAL_HANDSHAKE_TIMEOUT_MS)
    welcome = (bytes) => {
      welcome = undefined
      hello.finish(bytes).then(
        (opened) => {
          seal = opened
          timers.clearTimeout(timer)
          resolve()
        },
        (error: unknown) => {
          timers.clearTimeout(timer)
          reject(error instanceof Error ? error : new Error(String(error)))
          hangUp(4403, "the welcome is not this home's")
        },
      )
    }
    const sayHello = () => {
      try {
        socket.send(hello.hello)
      } catch (error) {
        reject(error instanceof Error ? error : new Error(String(error)))
      }
    }
    if ((socket as { readyState?: number }).readyState === 1) sayHello()
    else socket.addEventListener("open", sayHello)
  })
  failHandshake = undefined

  return {
    fetch: (path, init = {}) => {
      if (ended !== undefined) return Promise.reject(new LineClosed(ended.code, ended.reason))
      const id = nextId++
      return new Promise<Response>((resolve, reject) => {
        const flight: Pending = { head: resolve, fail: reject, headArrived: false, done: false }
        pending.set(id, flight)
        const body =
          init.body === undefined
            ? undefined
            : encodeBase64(typeof init.body === "string" ? new TextEncoder().encode(init.body) : init.body)
        const headers: Record<string, string> = {}
        for (const [key, value] of Object.entries(init.headers ?? {})) headers[key.toLowerCase()] = value
        send(
          encodePlainControl(
            JSON.stringify({
              t: "req",
              id,
              method: init.method ?? "GET",
              path,
              headers,
              ...(body === undefined ? {} : { body }),
            } satisfies RelayControl),
          ),
        )
        init.signal?.addEventListener("abort", () => {
          if (flight.done) return
          send(abortFrame(id))
          failFlight(id, flight, new Error("The request was aborted."))
        })
      })
    },
    close: () => {
      hangUp(1000, "the phone hung up")
      end(1000, "the phone hung up")
    },
    closed,
  }
}
