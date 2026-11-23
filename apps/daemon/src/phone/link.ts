import {
  ROUTE_PIPE_BACKLOG_BOUND,
  ROUTE_REPLACED_CODE,
  ackBatcher,
  decodeChunk,
  encodeChunk,
  encodeRouteControl,
  parseRouteControl,
  routePath,
  signClaim,
  type RouteControl,
} from "../../../../packages/protocol/src/relay"
import { thrownWords, type Clock, type Cryptography, type KeyPair, type Line, type Lines } from "../../../../packages/world/src/index"
import type { Report } from "../scope/task"

export const LINK_LADDER_MS = [1_000, 2_000, 4_000, 8_000, 16_000, 30_000] as const
export const LINK_PING_MS = 25_000
export const LINK_HELLO_MS = 20_000

const STOPPING_CODE = 1001
const SILENT_CODE = 4408

export type LinkState =
  | { readonly kind: "dialling"; readonly attempt: number; readonly why: string | null }
  | { readonly kind: "refused"; readonly why: string }
  | { readonly kind: "up"; readonly pipes: string }
  | { readonly kind: "taken" }
  | { readonly kind: "stopped" }

export type PipeCarrier = {
  send(sealed: Uint8Array): Promise<boolean>
  read(bytes: number): void
  admit(): void
  close(code: number, reason: string): void
}

export type PipeDoor = {
  heard(bytes: Uint8Array): void
  ended(): void
}

export type LinkOptions = {
  readonly relay: string
  readonly key: KeyPair
  readonly route: string
  readonly lines: Lines
  readonly clock: Pick<Clock, "now" | "setTimeout" | "clearTimeout">
  readonly crypto: Cryptography
  readonly door: (carrier: PipeCarrier) => PipeDoor
  readonly changed: () => void
  readonly report: Report
}

export type RelayLink = {
  state(): LinkState
  pipes(): number
  retry(): void
  stop(): void
}

type Pipe = {
  door: PipeDoor
  toPhone: number
  ended: boolean
  readonly waiting: Array<() => void>
}

const UNOPENED: PipeDoor = { heard: () => {}, ended: () => {} }

const dialAddressOf = (relay: string, route: string): string => {
  const url = new URL(relay)
  return `${url.protocol === "https:" ? "wss:" : "ws:"}//${url.host}${routePath(route, "endpoint")}`
}

export const relayLink = (options: LinkOptions): RelayLink => {
  const { clock } = options
  let state: LinkState = { kind: "dialling", attempt: 1, why: null }
  let failures = 0
  let stopped = false
  let current: { readonly line: Line; readonly pipes: Map<number, Pipe> } | null = null
  let redial: unknown = null
  let hello: unknown = null
  let ticking: unknown = null
  let pinged: number | null = null
  let nonce = 0

  const become = (next: LinkState): void => {
    state = next
    options.changed()
  }

  const clear = (handle: unknown): null => {
    if (handle !== null) clock.clearTimeout(handle)
    return null
  }

  const endPipe = (pipe: Pipe): void => {
    if (pipe.ended) return
    pipe.ended = true
    pipe.waiting.splice(0).forEach((wake) => wake())
    pipe.door.ended()
  }

  const retire = (): void => {
    hello = clear(hello)
    ticking = clear(ticking)
    pinged = null
    const was = current
    current = null
    if (was === null) return
    const pipes = [...was.pipes.values()]
    was.pipes.clear()
    pipes.forEach(endPipe)
  }

  const scheduleRedial = (): void => {
    if (stopped || redial !== null) return
    const wait = LINK_LADDER_MS[Math.min(failures, LINK_LADDER_MS.length - 1)]!
    failures += 1
    redial = clock.setTimeout(() => {
      redial = null
      start()
    }, wait)
  }

  const lose = (why: string): void => {
    retire()
    if (stopped || state.kind === "taken") return
    if (state.kind !== "refused") become({ kind: "dialling", attempt: failures + 1, why })
    scheduleRedial()
  }

  const tell = (line: Line, control: RouteControl): boolean => line.send(encodeRouteControl(control))

  const pipeCarrier = (line: Line, id: number, pipe: Pipe): PipeCarrier => {
    const roomFor = (bytes: number): Promise<boolean> =>
      new Promise((resolve) => {
        const check = (): void => {
          if (pipe.ended) resolve(false)
          else if (pipe.toPhone + bytes <= ROUTE_PIPE_BACKLOG_BOUND) resolve(true)
          else pipe.waiting.push(check)
        }
        check()
      })
    return {
      send: async (sealed) => {
        if (!(await roomFor(sealed.length))) return false
        pipe.toPhone += sealed.length
        return line.send(encodeChunk(id, sealed))
      },
      read: ackBatcher((bytes) => {
        if (!pipe.ended) tell(line, { t: "pipe-ack", id, bytes })
      }),
      admit: () => {
        if (!pipe.ended) tell(line, { t: "pipe-admitted", id })
      },
      close: (code, reason) => {
        if (pipe.ended || current?.pipes.get(id) !== pipe) return
        current.pipes.delete(id)
        tell(line, { t: "pipe-close", id, code, reason })
        endPipe(pipe)
      },
    }
  }

  const openPipe = (line: Line, pipes: Map<number, Pipe>, id: number): void => {
    const was = pipes.get(id)
    if (was !== undefined) endPipe(was)
    const pipe: Pipe = { door: UNOPENED, toPhone: 0, ended: false, waiting: [] }
    pipes.set(id, pipe)
    pipe.door = options.door(pipeCarrier(line, id, pipe))
  }

  const tick = (line: Line): void => {
    ticking = clock.setTimeout(() => {
      ticking = null
      if (current?.line !== line) return
      if (pinged !== null) {
        line.close(SILENT_CODE, "the relay stopped answering")
        lose("the relay stopped answering")
        return
      }
      nonce += 1
      pinged = nonce
      tell(line, { t: "ping", nonce })
      tick(line)
    }, LINK_PING_MS)
  }

  const claim = (line: Line, relayNonce: string): void => {
    signClaim(options.crypto, options.key, new URL(options.relay).host, relayNonce, options.route).then(
      (signed) => {
        tell(line, signed)
      },
      (error: unknown) => {
        options.report("signing the claim of the phone's route", error)
        line.close(STOPPING_CODE, "the claim could not be signed")
      },
    )
  }

  const heardText = (line: Line, pipes: Map<number, Pipe>, message: string): void => {
    const control = parseRouteControl(message)
    if (control === null) return
    if (control.t === "challenge") claim(line, control.nonce)
    else if (control.t === "hello") {
      hello = clear(hello)
      failures = 0
      become({ kind: "up", pipes: `${control.origin}${control.base}` })
      tick(line)
    } else if (control.t === "pong" && control.nonce === pinged) pinged = null
    else if (control.t === "pipe-open") openPipe(line, pipes, control.id)
    else if (control.t === "pipe-close") {
      const pipe = pipes.get(control.id)
      pipes.delete(control.id)
      if (pipe !== undefined) endPipe(pipe)
    } else if (control.t === "pipe-ack") {
      const pipe = pipes.get(control.id)
      if (pipe === undefined) return
      pipe.toPhone = Math.max(0, pipe.toPhone - control.bytes)
      pipe.waiting.splice(0).forEach((wake) => wake())
    } else if (control.t === "refused") become({ kind: "refused", why: control.reason })
  }

  const heardBytes = (pipes: Map<number, Pipe>, message: Uint8Array): void => {
    const chunk = decodeChunk(message)
    const pipe = chunk === null ? undefined : pipes.get(chunk.id)
    if (chunk !== null && pipe !== undefined) pipe.door.heard(chunk.data)
  }

  const open = async (): Promise<void> => {
    if (stopped || current !== null) return
    const pipes = new Map<number, Pipe>()
    let line: Line | null = null
    const early: ((dialled: Line) => void)[] = []
    const dialing = await options.lines.dial(dialAddressOf(options.relay, options.route), {
      text: (message) => {
        if (line === null) early.push((dialled) => heardText(dialled, pipes, message))
        else if (current?.line === line) heardText(line, pipes, message)
      },
      bytes: (message) => {
        if (line === null) early.push(() => heardBytes(pipes, message))
        else if (current?.line === line) heardBytes(pipes, message)
      },
      closed: (code, reason) => {
        if (line === null || current?.line !== line) return
        if (code === ROUTE_REPLACED_CODE) {
          retire()
          become({ kind: "taken" })
          return
        }
        lose(reason === "" ? `the relay closed the line (${code})` : reason)
      },
    })
    if (dialing.kind === "unreachable") {
      lose(dialing.why)
      return
    }
    if (stopped) {
      dialing.line.close(STOPPING_CODE, "the phone is off")
      return
    }
    line = dialing.line
    current = { line, pipes }
    const dialled = line
    hello = clock.setTimeout(() => {
      hello = null
      if (current?.line !== dialled) return
      dialled.close(SILENT_CODE, "the relay did not greet in time")
      lose("the relay did not greet in time")
    }, LINK_HELLO_MS)
    early.splice(0).forEach((hear) => hear(dialled))
  }

  const start = (): void => {
    void open().catch((error: unknown) => {
      options.report("dialling the relay", error)
      lose(thrownWords(error))
    })
  }

  start()

  return {
    state: () => state,
    pipes: () => current?.pipes.size ?? 0,
    retry: () => {
      if (stopped || current !== null) return
      redial = clear(redial)
      failures = 0
      become({ kind: "dialling", attempt: 1, why: null })
      start()
    },
    stop: () => {
      if (stopped) return
      stopped = true
      redial = clear(redial)
      const line = current?.line ?? null
      retire()
      line?.close(STOPPING_CODE, "the phone is off")
      become({ kind: "stopped" })
    },
  }
}
