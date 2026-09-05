import type { TendAttachmentEvent } from "../../../../packages/protocol/src/client"
import { ATTACHMENT_INPUT_BOUND, ATTACHMENT_OUTPUT_BOUND } from "../../../../packages/protocol/src/attachment-wire"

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

/** The process runs on the daemon. Its trusted attach command may itself
 * attach through SSH; the phone never supplies or executes a command. */
export const spawnAttachmentPty: AttachmentBackend = ({ command, rows, cols, data, end }) => {
  if (typeof Bun.Terminal !== "function") {
    throw new Error("Remote terminal attachment requires Bun 1.3.5 or newer on the daemon.")
  }
  const terminal = new Bun.Terminal({ rows, cols, data: (_terminal, bytes) => data(bytes), exit: end })
  let process: Bun.Subprocess
  try {
    process = Bun.spawn(command.argv, {
      terminal,
      env: { ...globalThis.process.env, TERM: "xterm-256color", ...command.env },
    })
  } catch (error) {
    terminal.close()
    throw error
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
      terminal.close()
      if (process.exitCode !== null) return
      process.kill("SIGTERM")
      let timeout: ReturnType<typeof setTimeout> | undefined
      await Promise.race([
        process.exited,
        new Promise<void>(resolve => {
          timeout = setTimeout(() => { process.kill("SIGKILL"); resolve() }, DEADLINE_MS)
        }),
      ])
      clearTimeout(timeout)
      await process.exited
    })(),
  }
}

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
  id: string
  ended: boolean
  process?: AttachmentProcess
  stream?: ReadableStreamDefaultController<Uint8Array>
  heartbeat?: ReturnType<typeof setInterval>
  retirement?: Promise<void>
  unlisten(): void
}

/** One ephemeral lease per viewing surface, bound to its authenticated device.
 * A stream owns the attach client, never the durable terminal session. */
export const createTerminalAttachments = (options: {
  command(sessionId: string): Promise<unknown>
  spawn?: AttachmentBackend
}) => {
  const leases = new Map<string, Lease>()
  const retiring = new Set<Promise<void>>()
  let closed = false
  const key = (owner: string, id: string) => JSON.stringify([owner, id])
  const encoder = new TextEncoder()
  const retire = (lease: Lease, event?: TendAttachmentEvent) => {
    if (lease.ended) return
    lease.ended = true
    lease.unlisten()
    clearInterval(lease.heartbeat)
    try {
      if (event !== undefined) lease.stream?.enqueue(encoder.encode(`${JSON.stringify(event)}\n`))
      lease.stream?.close()
    } catch { /* A cancelled reader has already closed its stream. */ }
    if (lease.process !== undefined) {
      const stopping = Promise.resolve().then(() => lease.process!.stop()).finally(() => {
        retiring.delete(stopping)
        leases.delete(key(lease.owner, lease.id))
      })
      lease.retirement = stopping
      retiring.add(stopping)
      void stopping.catch(error => console.error("[tend] terminal attachment cleanup failed", error))
    } else leases.delete(key(lease.owner, lease.id))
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
      if (closed || signal.aborted || leases.has(key(owner, id)) || leases.size >= MAX_ATTACHMENTS ||
        [...leases.values()].filter(lease => lease.owner === owner).length >= 8) throw failure()
      const lease: Lease = { owner, id, ended: false, unlisten: () => {} }
      leases.set(key(owner, id), lease)
      const abort = () => retire(lease)
      signal.addEventListener("abort", abort, { once: true })
      lease.unlisten = () => signal.removeEventListener("abort", abort)
      let timeout: ReturnType<typeof setTimeout> | undefined
      try {
        const command = commandOf(await Promise.race([
          options.command(sessionId),
          new Promise<never>((_, reject) => { timeout = setTimeout(() => reject(failure()), DEADLINE_MS) }),
        ]))
        if (lease.ended || closed || signal.aborted) throw failure()
        const stream = new ReadableStream<Uint8Array>({
          start(controller) { lease.stream = controller },
          cancel() { retire(lease) },
        }, { highWaterMark: ATTACHMENT_OUTPUT_BOUND, size: bytes => bytes?.byteLength ?? 0 })
        lease.process = (options.spawn ?? spawnAttachmentPty)({
          command, rows, cols,
          data: bytes => {
            for (let offset = 0; offset < bytes.length && !lease.ended; offset += 8192) {
              send(lease, encoder.encode(`${JSON.stringify({ kind: "chunk", bytes: Array.from(bytes.subarray(offset, offset + 8192)) })}\n`))
            }
          },
          end: () => retire(lease, { kind: "closed" }),
        })
        // A synchronous backend failure/end still owns its returned process.
        if (lease.ended) await lease.process.stop()
        else {
          send(lease, encoder.encode("\n"))
          lease.heartbeat = setInterval(() => send(lease, encoder.encode("\n")), 20_000)
        }
        return stream
      } catch (error) {
        retire(lease)
        throw error
      } finally {
        clearTimeout(timeout)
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
      if (lease !== undefined) retire(lease)
      await lease?.retirement
    },
    stop: async () => {
      closed = true
      for (const lease of leases.values()) retire(lease)
      await Promise.allSettled([...retiring])
    },
  }
}
