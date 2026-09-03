/**
 * The phone's end of a sealed pipe: a WebSocket to some door — the relay's
 * `/h/<id>/pipe`, the arm's own `/pipe` on the LAN or a public IPv6
 * address — and on it a line only the home behind one fingerprint can
 * answer. What comes back is `fetch`: the same requests the page makes
 * today (`/v1/health`, `/v1/board/stream`, `POST /v1/rpc/…`), answered as
 * streamed Responses, so a client above it cannot tell a sealed line from
 * a plain origin.
 *
 * The line speaks the relay's request vocabulary (relay/frames.ts) inside
 * the seal (seal.ts): the phone allocates request ids, a `res` head and
 * chunk frames stream the answer, `end` closes it, `abort` from either end
 * stops it. Frames are opened in order — the seal counts — and a frame
 * that will not open ends the line for good.
 *
 * Pure WebCrypto and a browser-shaped socket: the same file runs under Bun
 * (the tests, a script) and in a page or service worker on a secure
 * context; it is also the reference for the launcher's native port.
 */

import { encodeBase64, parseControl, type RelayControl } from "../relay/frames"

import { decodePlain, encodePlainControl, phoneHello, type Seal, SealBroken } from "./seal"

export const SEAL_HANDSHAKE_TIMEOUT_MS = 10_000

/** What the line needs of a socket — the browser's WebSocket, or a fake. */
export type SealSocket = {
  binaryType: string
  send(data: Uint8Array): void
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
  /** How the line ended, once it has. */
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

/** Statuses a Response may not carry a body for. */
const BODILESS = new Set([101, 204, 205, 304])

type Pending = {
  head: (response: Response) => void
  fail: (error: Error) => void
  controller?: ReadableStreamDefaultController<Uint8Array>
  headArrived: boolean
  done: boolean
}

export const openSealedLine = async (options: {
  socket: SealSocket
  fingerprint: string
  subtle?: SubtleCrypto
  timers?: { setTimeout(callback: () => void, ms: number): unknown; clearTimeout(handle: unknown): void }
  handshakeTimeoutMs?: number
}): Promise<SealedLine> => {
  const subtle = options.subtle ?? crypto.subtle
  const timers = options.timers ?? {
    setTimeout: (callback: () => void, ms: number) => setTimeout(callback, ms),
    clearTimeout: (handle: unknown) => clearTimeout(handle as ReturnType<typeof setTimeout>),
  }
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
  /* Frames in and out each keep their order behind a chain. */
  let receiving: Promise<void> = Promise.resolve()
  let sending: Promise<void> = Promise.resolve()
  let welcome: ((bytes: Uint8Array) => void) | undefined
  let failHandshake: ((error: Error) => void) | undefined

  const failAll = (error: Error) => {
    for (const [, flight] of pending) {
      if (flight.done) continue
      flight.done = true
      if (!flight.headArrived) flight.fail(error)
      try {
        flight.controller?.error(error)
      } catch {
        /* already closed */
      }
    }
    pending.clear()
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
    /* close follows */
  })

  const send = (plain: Uint8Array) => {
    if (ended !== undefined || seal === undefined) return
    const line = seal
    sending = sending.then(async () => {
      if (ended !== undefined) return
      try {
        socket.send(await line.seal(plain))
      } catch {
        try {
          socket.close(4400, "the seal is broken")
        } catch {
          /* already gone */
        }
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
          socket.close(4400, "a head that is not one")
          return
        }
        flight.headArrived = true
        const headers = new Headers()
        for (const [key, value] of Object.entries(control.headers)) {
          if (typeof value === "string") headers.append(key, value)
        }
        if (BODILESS.has(control.status)) {
          flight.done = true
          pending.delete(id)
          flight.head(new Response(null, { status: control.status, headers }))
          return
        }
        const body = new ReadableStream<Uint8Array>({
          start(controller) {
            flight.controller = controller
          },
          cancel() {
            if (flight.done) return
            flight.done = true
            pending.delete(id)
            send(encodePlainControl(JSON.stringify({ t: "abort", id } satisfies RelayControl)))
          },
        })
        flight.head(new Response(body, { status: control.status, headers }))
        return
      }
      case "end":
        flight.done = true
        pending.delete(id)
        if (!flight.headArrived) flight.fail(new Error("The answer ended before its head."))
        try {
          flight.controller?.close()
        } catch {
          /* already closed */
        }
        return
      case "abort":
        flight.done = true
        pending.delete(id)
        if (!flight.headArrived) flight.fail(new Error("The home aborted the answer."))
        try {
          flight.controller?.error(new Error("The home aborted the answer."))
        } catch {
          /* already closed */
        }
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
    let plain: Uint8Array
    try {
      plain = await seal.open(bytes)
    } catch (error) {
      socket.close(4400, error instanceof SealBroken ? error.message : "the seal is broken")
      return
    }
    const frame = decodePlain(plain)
    if (frame === undefined) {
      socket.close(4400, "a frame that is not one")
      return
    }
    if (frame.kind === "control") {
      const control = parseControl(frame.text)
      if (control === undefined) {
        socket.close(4400, "a control that is not one")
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
      /* the reader left */
    }
  }

  socket.addEventListener("message", (event) => {
    const bytes = bytesOf(event.data)
    if (bytes === undefined) {
      socket.close(4400, "a pipe carries bytes")
      return
    }
    receiving = receiving.then(() => open(bytes)).catch(() => {})
  })

  /* The handshake: open, hello, welcome — within the timeout. */
  const hello = await phoneHello(subtle, options.fingerprint)
  await new Promise<void>((resolve, reject) => {
    failHandshake = reject
    const timer = timers.setTimeout(() => {
      reject(new Error("The home did not answer the hello in time."))
      try {
        socket.close(4408, "handshake timeout")
      } catch {
        /* already gone */
      }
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
          try {
            socket.close(4403, "the welcome is not this home's")
          } catch {
            /* already gone */
          }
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
    /* A socket already open (a fake, or a reused one) never fires open. */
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
          flight.done = true
          pending.delete(id)
          send(encodePlainControl(JSON.stringify({ t: "abort", id } satisfies RelayControl)))
          const error = new Error("The request was aborted.")
          if (!flight.headArrived) reject(error)
          try {
            flight.controller?.error(error)
          } catch {
            /* already closed */
          }
        })
      })
    },
    close: () => {
      try {
        socket.close(1000, "the phone hung up")
      } catch {
        /* already gone */
      }
      end(1000, "the phone hung up")
    },
    closed,
  }
}
