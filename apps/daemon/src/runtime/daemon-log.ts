/**
 * The daemon's one diagnostic sink: timestamped lines into
 * `<state>/daemon.log`, rotated in place, and echoed to stderr whenever
 * stderr is somewhere else (a terminal, a test's pipe, a journal).
 *
 * The shell already points the daemon child's stderr at this same file
 * (`daemon_log.rs`), so a bare `console.error` lands there too — this module
 * is what gives a line a time, a level and a stack, and what keeps the file
 * from growing without bound. Rotation is copy-then-truncate rather than
 * rename: the shell, this sink and any worker that inherited stderr all hold
 * an `O_APPEND` descriptor on the *same* file, and truncating it moves every
 * one of them back to offset zero together. A rename would leave them writing
 * into the retired generation. Lines a worker writes between the copy and the
 * truncate can be lost; that window is one `copyFile` long and is accepted.
 *
 * A log write never throws into its caller and never awaits: this is the sink
 * the fatal path speaks through, on the way to `process.exit`, so it has to
 * be synchronous and total. Every failure mode of the sink itself degrades to
 * "write less", never to "throw more".
 *
 * `daemonLog` is the process-wide handle every module may call. It writes to
 * stderr alone until bootstrap binds it to the state directory, so a line
 * logged before the arguments are parsed still reaches whoever spawned us.
 */

import {
  closeSync,
  copyFileSync,
  fstatSync,
  openSync,
  renameSync,
  statSync,
  truncateSync,
  writeSync,
} from "node:fs"
import { join } from "node:path"

import {
  DAEMON_LOG_FILENAME,
  DAEMON_LOG_GENERATIONS,
  DAEMON_LOG_ROTATE_BYTES,
} from "../../../../packages/protocol/src/daemon-log"

export type DaemonLogLevel = "info" | "warn" | "error"

export type DaemonLog = {
  /** The live log's path, when this sink was given one. */
  readonly path: string | undefined
  line(level: DaemonLogLevel, message: string, detail?: unknown): void
  info(message: string, detail?: unknown): void
  warn(message: string, detail?: unknown): void
  error(message: string, detail?: unknown): void
  /** Release the file descriptor; later lines fall back to stderr. */
  close(): void
}

/** Detail longer than this is cut: a log line is a pointer, not a dump. */
const DETAIL_BYTE_LIMIT = 8 * 1024

export const daemonLogPathFor = (stateDirectory: string): string =>
  join(stateDirectory, DAEMON_LOG_FILENAME)

const indent = (text: string): string =>
  text
    .split("\n")
    .map((part) => `    ${part}`)
    .join("\n")

/** One error, its cause chain and (for an AggregateError) its members. */
/** `Name: message` and the frames. A stack normally opens with exactly that
 *  line, but a stack has been seen (under load, in Bun) that opened with the
 *  bare name and no message — and the message is the part a person needs. */
const errorHead = (error: Error): string => {
  const label = error.message.length > 0 ? `${error.name}: ${error.message}` : error.name
  const stack = typeof error.stack === "string" ? error.stack : ""
  if (stack.length === 0) return label
  if (error.message.length === 0 || stack.includes(error.message)) return stack
  const [first = "", ...frames] = stack.split("\n")
  const firstIsBareName = first.trim() === error.name || first.trim() === `${error.name}:`
  return firstIsBareName ? [label, ...frames].join("\n") : `${label}\n${stack}`
}

const describeError = (error: Error, depth: number): string => {
  const parts = [errorHead(error)]
  if (depth < 4) {
    if (error instanceof AggregateError) {
      error.errors.forEach((member, index) => {
        parts.push(`  [${index}] ${describeDetail(member, depth + 1)}`)
      })
    }
    if (error.cause !== undefined) {
      parts.push(`  caused by: ${describeDetail(error.cause, depth + 1)}`)
    }
  }
  return parts.join("\n")
}

const describeDetail = (detail: unknown, depth = 0): string => {
  if (detail instanceof Error) return describeError(detail, depth)
  if (typeof detail === "string") return detail
  try {
    const encoded = JSON.stringify(detail)
    return encoded === undefined ? String(detail) : encoded
  } catch {
    return String(detail)
  }
}

const bounded = (text: string): string =>
  text.length <= DETAIL_BYTE_LIMIT
    ? text
    : `${text.slice(0, DETAIL_BYTE_LIMIT)}\n    … (${text.length - DETAIL_BYTE_LIMIT} more characters cut)`

/** `2026-09-10T12:00:00.000Z error message` and, indented under it, the
 *  detail — a stack, a cause chain, or a JSON value. Always newline-terminated. */
export const formatDaemonLogLine = (
  at: Date,
  level: DaemonLogLevel,
  message: string,
  detail?: unknown,
): string => {
  const head = `${at.toISOString()} ${level.padEnd(5)} ${message.replace(/\n/g, "\n    ")}`
  if (detail === undefined) return `${head}\n`
  return `${head}\n${indent(bounded(describeDetail(detail)))}\n`
}

type Identity = { readonly device: number; readonly inode: number }

const identityOf = (fd: number): Identity | undefined => {
  try {
    const status = fstatSync(fd)
    return status.isFile() ? { device: status.dev, inode: status.ino } : undefined
  } catch {
    return undefined
  }
}

const sameIdentity = (a: Identity | undefined, b: Identity | undefined): boolean =>
  a !== undefined && b !== undefined && a.device === b.device && a.inode === b.inode

const errorCode = (error: unknown): string | undefined =>
  typeof error === "object" && error !== null && "code" in error && typeof error.code === "string"
    ? error.code
    : undefined

export const createDaemonLog = (options: {
  /** The live log. Omitted: stderr only. */
  readonly path?: string
  /** Where lines are echoed when the file is elsewhere. `null` echoes nowhere. */
  readonly stderrFd?: number | null
  readonly rotateBytes?: number
  readonly generations?: number
  /** The instant each line is stamped with. */
  readonly now: () => Date
}): DaemonLog => {
  const path = options.path
  const stderrFd = options.stderrFd === undefined ? 2 : options.stderrFd
  const rotateBytes = Math.max(1, Math.floor(options.rotateBytes ?? DAEMON_LOG_ROTATE_BYTES))
  const generations = Math.max(1, Math.floor(options.generations ?? DAEMON_LOG_GENERATIONS))
  const { now } = options

  let fileFd: number | undefined
  /** Once the file is refused for a reason other than "not yet there", the
   *  sink stops asking and says so once. */
  let fileGivenUp = false
  let fileIsStderr = false
  let rotationFailed = false
  let closed = false

  const writeTo = (fd: number, text: string): void => {
    try {
      writeSync(fd, text)
    } catch {
      /* A closed pipe or a full disk cannot become the producer's problem. */
    }
  }

  const openFile = (): void => {
    if (path === undefined || fileFd !== undefined || fileGivenUp || closed) return
    try {
      fileFd = openSync(path, "a", 0o600)
    } catch (error) {
      /* The state directory is the writer's to create, privately; until it
         exists the file simply is not there yet. */
      if (errorCode(error) === "ENOENT") return
      fileGivenUp = true
      if (stderrFd !== null) {
        writeTo(stderrFd, formatDaemonLogLine(now(), "warn", `The daemon log at ${path} could not be opened; logging to stderr only.`, error))
      }
      return
    }
    fileIsStderr = stderrFd !== null && sameIdentity(identityOf(fileFd), identityOf(stderrFd))
  }

  const rotate = (): void => {
    if (path === undefined || fileFd === undefined) return
    let size: number
    try {
      size = fstatSync(fileFd).size
    } catch {
      return
    }
    if (size < rotateBytes) return
    try {
      /* The live file must still be the one we hold, or the copy would
         retire a stranger's file and the truncate would empty it. */
      const onDisk = statSync(path)
      if (!sameIdentity({ device: onDisk.dev, inode: onDisk.ino }, identityOf(fileFd))) return
      for (let generation = generations - 1; generation >= 1; generation -= 1) {
        try {
          renameSync(`${path}.${generation}`, `${path}.${generation + 1}`)
        } catch (error) {
          if (errorCode(error) !== "ENOENT") throw error
        }
      }
      copyFileSync(path, `${path}.1`)
      truncateSync(path, 0)
      rotationFailed = false
    } catch (error) {
      if (rotationFailed) return
      rotationFailed = true
      writeTo(fileFd, formatDaemonLogLine(now(), "warn", `The daemon log at ${path} could not be rotated.`, error))
    }
  }

  const line = (level: DaemonLogLevel, message: string, detail?: unknown): void => {
    let text: string
    try {
      text = formatDaemonLogLine(now(), level, message, detail)
    } catch {
      text = `${now().toISOString()} ${level.padEnd(5)} ${message}\n`
    }
    openFile()
    if (fileFd !== undefined) {
      writeTo(fileFd, text)
      rotate()
    }
    if (stderrFd !== null && !(fileFd !== undefined && fileIsStderr)) {
      writeTo(stderrFd, text)
    }
  }

  return {
    path,
    line,
    info: (message, detail) => line("info", message, detail),
    warn: (message, detail) => line("warn", message, detail),
    error: (message, detail) => line("error", message, detail),
    close: () => {
      closed = true
      if (fileFd !== undefined) {
        try {
          closeSync(fileFd)
        } catch {
          /* Already gone; there is nothing to release twice. */
        }
        fileFd = undefined
      }
    },
  }
}

let bound: DaemonLog = createDaemonLog({ now: () => new Date() })

/** The process-wide sink. Bootstrap binds it to the state directory once the
 *  arguments are parsed; before that it speaks to stderr. Any module may call
 *  it from anywhere, synchronously, including on the way out. */
export const daemonLog: Pick<DaemonLog, "line" | "info" | "warn" | "error"> & {
  readonly path: string | undefined
  /** Replace the target; the previous one is closed. Returns the new sink. */
  bind(log: DaemonLog): DaemonLog
} = {
  get path() {
    return bound.path
  },
  line: (level, message, detail) => bound.line(level, message, detail),
  info: (message, detail) => bound.info(message, detail),
  warn: (message, detail) => bound.warn(message, detail),
  error: (message, detail) => bound.error(message, detail),
  bind: (log) => {
    const previous = bound
    bound = log
    if (previous !== log) previous.close()
    return log
  },
}
