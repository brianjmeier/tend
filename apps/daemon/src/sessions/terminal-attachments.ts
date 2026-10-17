import type { DaemonScope } from "../runtime/daemon-runtime"
import { withDeadline } from "../runtime/deadline"
import type { Timers } from "../runtime/timers"
import { stopByLadder } from "../runtime/disposable-subprocess"
import type { TendAttachmentEvent } from "../../../../packages/protocol/src/client"
import { ATTACHMENT_INPUT_BOUND, ATTACHMENT_OUTPUT_BOUND } from "../../../../packages/protocol/src/attachment-wire"
import { report } from "../runtime/report"
import type { LaunchEnvironment } from "../runtime/launch-environment"

const MAX_ATTACHMENTS = 16
const DEADLINE_MS = 5_000
const failure = () => new Error("The Tend session attachment is unavailable.")

export type AttachmentCommand = { argv: string[]; env?: Record<string, string> }
export type AttachmentProcess = {
  write(bytes: Uint8Array): void
  resize(rows: number, cols: number): void
  stop(): Promise<void>
}
export type AttachmentBackend = (options: {
  command: AttachmentCommand
  rows: number
  cols: number
  data(bytes: Uint8Array): void
  end(): void
}) => AttachmentProcess

const SESSION_LEADER = [
  "trap : INT QUIT TERM TSTP",
  "ended=$1",
  "shift",
  "\"$@\"",
  "status=$?",
  "trap '' HUP INT QUIT TERM TSTP",
  "printf '%s' \"$ended\"",
  "while read -r _; do :; done",
  "exit \"$status\"",
].join("\n")

export const endMarkerOf = (nonce: string): string => `\x1b]tend-attachment-ended;${nonce}\x07`

export const outputBeforeMarker = (text: string) => {
  const marker = new TextEncoder().encode(text)
  let held = new Uint8Array(0)
  const startsAt = (bytes: Uint8Array, at: number) => {
    for (let index = 0; index < marker.length && at + index < bytes.length; index++) {
      if (bytes[at + index] !== marker[index]) return false
    }
    return true
  }
  return (chunk: Uint8Array): { data: Uint8Array; ended: boolean } => {
    const bytes = new Uint8Array(held.length + chunk.length)
    bytes.set(held)
    bytes.set(chunk, held.length)
    for (let at = 0; at < bytes.length; at++) {
      if (!startsAt(bytes, at)) continue
      if (at + marker.length <= bytes.length) {
        held = new Uint8Array(0)
        return { data: bytes.subarray(0, at), ended: true }
      }
      held = bytes.slice(at)
      return { data: bytes.subarray(0, at), ended: false }
    }
    held = new Uint8Array(0)
    return { data: bytes, ended: false }
  }
}

export const createAttachmentPty = (options: {
  readonly sleep: (milliseconds: number) => Promise<void>
  readonly randomId: () => string
  readonly launchEnvironment: LaunchEnvironment
}): AttachmentBackend => ({ command, rows, cols, data, end }) => {
  if (typeof Bun.Terminal !== "function") {
    throw new Error("Remote terminal attachment requires Bun 1.3.5 or newer on the daemon.")
  }
  const marker = endMarkerOf(options.randomId())
  const scan = outputBeforeMarker(marker)
  let ended = false
  const finish = () => {
    if (ended) return
    ended = true
    end()
  }
  const process = Bun.spawn(["/bin/sh", "-c", SESSION_LEADER, "tend-attachment", marker, ...command.argv], {
    terminal: {
      rows, cols,
      data: (terminal, bytes) => {
        if (ended) return
        const scanned = scan(bytes)
        if (scanned.data.length > 0) data(scanned.data)
        if (!scanned.ended) return
        terminal.close()
        finish()
      },
      exit: finish,
    },
    env: { ...options.launchEnvironment.variables(), TERM: "xterm-256color", ...command.env },
  })
  const terminal = process.terminal!
  const signalGroup = (signal: "SIGTERM" | "SIGKILL") => {
    try { globalThis.process.kill(-process.pid, signal) } catch { process.kill(signal) }
  }
  let stopping: Promise<void> | undefined
  return {
    write: bytes => {
      if (terminal.closed || terminal.write(bytes) !== bytes.length) throw failure()
    },
    resize: (nextRows, nextCols) => {
      if (terminal.closed) throw failure()
      terminal.resize(nextCols, nextRows)
    },
    stop: () => stopping ??= (async () => {
      if (process.exitCode === null) {
        await stopByLadder(signalGroup, process.exited, {
          ladder: [{ signal: "SIGTERM", graceMs: DEADLINE_MS }, { signal: "SIGKILL", graceMs: Infinity }],
          sleep: options.sleep,
        })
      }
      terminal.close()
    })(),
  }
}

export const ATTACHMENT_HEARTBEAT_MS = 20_000

const commandOf = (value: unknown): AttachmentCommand => {
  if (typeof value !== "object" || value === null) throw failure()
  const { argv, env } = value as AttachmentCommand
  if (!Array.isArray(argv) || argv.length === 0 || argv.length > 256 ||
    !argv.every(arg => typeof arg === "string" && !arg.includes("\0")) || !argv[0]) throw failure()
  if (env !== undefined && (typeof env !== "object" || env === null || Array.isArray(env) ||
    !Object.entries(env).every(([key, value]) => key.length > 0 && !/[=\0]/.test(key) &&
      typeof value === "string" && !value.includes("\0")))) throw failure()
  return { argv: [...argv], ...(env === undefined ? {} : { env: { ...env } }) }
}

export const attachmentSize = (rows: unknown, cols: unknown): { rows: number; cols: number } => {
  if (typeof rows !== "number" || typeof cols !== "number" ||
    !Number.isInteger(rows) || !Number.isInteger(cols) || rows < 1 || cols < 1 || rows > 1000 || cols > 1000) {
    throw new Error("Terminal rows and columns must be integers from 1 to 1000.")
  }
  return { rows, cols }
}

type Lease = {
  owner: string
  ended: boolean
  process?: AttachmentProcess
  stream?: ReadableStreamDefaultController<Uint8Array>
  heartbeat?: unknown
  scope: DaemonScope
  cancelLookup(): void
  unlisten(): void
}

export const createTerminalAttachments = (options: {
  scope: DaemonScope
  command(sessionId: string): Promise<unknown>
  spawn: AttachmentBackend
  onCleanupError?: (error: unknown) => void
  timers: Timers
}) => {
  const { timers } = options
  const leases = new Map<string, Lease>()
  const scope = options.scope.child()
  const key = (owner: string, id: string) => JSON.stringify([owner, id])
  const encoder = new TextEncoder()
  const endOutput = (lease: Lease, event?: TendAttachmentEvent) => {
    if (lease.ended) return
    lease.ended = true
    lease.cancelLookup()
    lease.unlisten()
    timers.clearTimeout(lease.heartbeat)
    try {
      if (event !== undefined) lease.stream?.enqueue(encoder.encode(`${JSON.stringify(event)}\n`))
      lease.stream?.close()
    } catch {  }
  }
  const retire = (lease: Lease, event?: TendAttachmentEvent) => {
    endOutput(lease, event)
    return lease.scope.close()
  }
  const send = (lease: Lease, bytes: Uint8Array) => {
    if (lease.ended || lease.stream === undefined) return
    if ((lease.stream.desiredSize ?? 0) < bytes.byteLength) {
      retire(lease, { kind: "failed", issue: { code: "attachment-unavailable", message: "The terminal viewer stopped reading." } })
      return
    }
    lease.stream.enqueue(bytes)
  }
  const find = (owner: string, id: string) => {
    const lease = leases.get(key(owner, id))
    if (lease === undefined || lease.ended || lease.process === undefined) throw failure()
    return lease
  }
  return {
    open: async (owner: string, input: { id: string; sessionId: string; rows: number; cols: number }, signal: AbortSignal) => {
      const { id, sessionId, rows, cols } = input
      attachmentSize(rows, cols)
      if (!/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(id) ||
        !/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(sessionId)) throw failure()
      if (!scope.accepting || signal.aborted || leases.has(key(owner, id)) || leases.size >= MAX_ATTACHMENTS ||
        [...leases.values()].filter(lease => lease.owner === owner).length >= 8) throw failure()
      const acquired = Promise.withResolvers<AttachmentProcess | undefined>()
      const cancelled = Promise.withResolvers<never>()
      void cancelled.promise.catch(() => undefined)
      const lease: Lease = {
        owner, ended: false, unlisten: () => {},
        cancelLookup: () => cancelled.reject(failure()),
        scope: scope.child(() => endOutput(lease)),
      }
      lease.scope.own(async () => {
        const process = await acquired.promise
        try { await process?.stop() }
        catch (error) {
          try {
            if (options.onCleanupError) options.onCleanupError(error)
            else report("[tend] terminal attachment cleanup failed", error)
          } finally { throw error }
        }
        leases.delete(key(owner, id))
      })
      leases.set(key(owner, id), lease)
      const abort = () => { retire(lease) }
      signal.addEventListener("abort", abort, { once: true })
      lease.unlisten = () => signal.removeEventListener("abort", abort)
      try {
        const command = commandOf(await withDeadline(
          Promise.race([options.command(sessionId), cancelled.promise]),
          { ms: DEADLINE_MS, timers, expired: () => { throw failure() } },
        ))
        if (lease.ended || !scope.accepting || signal.aborted) throw failure()
        const stream = new ReadableStream<Uint8Array>({
          start(controller) { lease.stream = controller },
          cancel() { return retire(lease) },
        }, { highWaterMark: ATTACHMENT_OUTPUT_BOUND, size: bytes => bytes?.byteLength ?? 0 })
        lease.process = options.spawn({
          command, rows, cols,
          data: bytes => {
            for (let offset = 0; offset < bytes.length && !lease.ended; offset += 8192) {
              send(lease, encoder.encode(`${JSON.stringify({ kind: "chunk", bytes: Array.from(bytes.subarray(offset, offset + 8192)) })}\n`))
            }
          },
          end: () => { retire(lease, { kind: "closed" }) },
        })
        acquired.resolve(lease.process)
        if (lease.ended) await retire(lease)
        else {
          send(lease, encoder.encode("\n"))
          const beat = () => {
            lease.heartbeat = timers.setTimeout(() => {
              send(lease, encoder.encode("\n"))
              if (!lease.ended) beat()
            }, ATTACHMENT_HEARTBEAT_MS)
          }
          beat()
        }
        return stream
      } catch (error) {
        retire(lease)
        throw error
      } finally {
        acquired.resolve(lease.process)
      }
    },
    write: (owner: string, id: string, bytes: unknown) => {
      if (!Array.isArray(bytes) || bytes.length > ATTACHMENT_INPUT_BOUND ||
        !bytes.every(byte => Number.isInteger(byte) && byte >= 0 && byte <= 255)) throw failure()
      const lease = find(owner, id)
      try { lease.process!.write(new Uint8Array(bytes)) } catch (error) { retire(lease); throw error }
    },
    resize: (owner: string, id: string, rows: unknown, cols: unknown) => {
      const size = attachmentSize(rows, cols)
      const lease = find(owner, id)
      try { lease.process!.resize(size.rows, size.cols) } catch (error) { retire(lease); throw error }
    },
    close: async (owner: string, id: string) => {
      const lease = leases.get(key(owner, id))
      if (lease !== undefined) await retire(lease)
    },
    stop: () => scope.close(),
  }
}
