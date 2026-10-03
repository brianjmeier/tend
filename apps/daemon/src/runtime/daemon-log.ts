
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
  readonly path: string | undefined
  line(level: DaemonLogLevel, message: string, detail?: unknown): void
  info(message: string, detail?: unknown): void
  warn(message: string, detail?: unknown): void
  error(message: string, detail?: unknown): void
  close(): void
}

const DETAIL_BYTE_LIMIT = 8 * 1024

export const daemonLogPathFor = (stateDirectory: string): string =>
  join(stateDirectory, DAEMON_LOG_FILENAME)

const indent = (text: string): string =>
  text
    .split("\n")
    .map((part) => `    ${part}`)
    .join("\n")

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
  readonly path?: string
  readonly stderrFd?: number | null
  readonly rotateBytes?: number
  readonly generations?: number
  readonly now: () => Date
}): DaemonLog => {
  const path = options.path
  const stderrFd = options.stderrFd === undefined ? 2 : options.stderrFd
  const rotateBytes = Math.max(1, Math.floor(options.rotateBytes ?? DAEMON_LOG_ROTATE_BYTES))
  const generations = Math.max(1, Math.floor(options.generations ?? DAEMON_LOG_GENERATIONS))
  const { now } = options

  let fileFd: number | undefined
  let fileGivenUp = false
  let fileIsStderr = false
  let rotationFailed = false
  let closed = false

  const writeTo = (fd: number, text: string): void => {
    try {
      writeSync(fd, text)
    } catch {
    }
  }

  const openFile = (): void => {
    if (path === undefined || fileFd !== undefined || fileGivenUp || closed) return
    try {
      fileFd = openSync(path, "a", 0o600)
    } catch (error) {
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
        }
        fileFd = undefined
      }
    },
  }
}

let bound: DaemonLog = createDaemonLog({ now: () => new Date() })

export const daemonLog: Pick<DaemonLog, "line" | "info" | "warn" | "error"> & {
  readonly path: string | undefined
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
