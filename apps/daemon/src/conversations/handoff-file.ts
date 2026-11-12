
import { createHash } from "node:crypto"
import { constants } from "node:fs"
import { open } from "node:fs/promises"
import { join } from "node:path"

import { decodeConversationItem, decodeSaid, decodeSentTurn } from "../../../../packages/protocol/src/conversation-wire"
import { isRecord } from "../../../../packages/protocol/src/wire-vocabulary"
import { UNWATCHED, type MainThreadWatch } from "../runtime/main-thread-watch"
import { writeOwnerFile } from "../state/owner-file"
import {
  PLAIN_FILENAME,
  TRANSCRIPT_MAX_BYTES,
  TRANSCRIPT_MAX_ROWS,
  type ConversationPrefixFileRecord,
  type ConversationPrefixRow,
} from "../state/state-document"
import {
  HANDOFF_HISTORY_FILE,
  HANDOFF_PREFIX_FILE,
  handoffHistoryText,
  needsHistoryFile,
} from "./conversation-handoff"

export class HandoffFileUnreadable extends Error {
  constructor(message: string) {
    super(message)
    this.name = "HandoffFileUnreadable"
  }
}

const unreadable = (file: string, what: string): never => {
  throw new HandoffFileUnreadable(`The conversation's carried history (${file}) ${what}.`)
}

const digestOf = (text: string | Buffer): string => createHash("sha256").update(text).digest("hex")

export const writeHandoffFiles = async (
  stateDir: string,
  prefix: readonly ConversationPrefixRow[],
  whole: readonly ConversationPrefixRow[] = prefix,
): Promise<ConversationPrefixFileRecord> => {
  const text = JSON.stringify(prefix)
  const bytes = Buffer.byteLength(text)
  if (prefix.length > TRANSCRIPT_MAX_ROWS || bytes > TRANSCRIPT_MAX_BYTES) {
    throw new Error(`The carried history exceeds what a transcript read admits (${String(TRANSCRIPT_MAX_ROWS)} rows or ${String(TRANSCRIPT_MAX_BYTES)} bytes).`)
  }
  await writeOwnerFile(join(stateDir, HANDOFF_PREFIX_FILE), text, 0o600)
  if (needsHistoryFile(prefix) || whole.length > prefix.length) {
    await writeOwnerFile(join(stateDir, HANDOFF_HISTORY_FILE), handoffHistoryText(whole), 0o600)
  }
  return { file: HANDOFF_PREFIX_FILE, sha256: digestOf(text), rows: prefix.length, bytes }
}

const PREFIX_ROW_KEYS: readonly string[] = ["item", "cursor", "turn", "said"]

const decodeRow = (row: unknown, index: number, file: string): ConversationPrefixRow => {
  const refuse = (detail: string): never => unreadable(file, `holds a malformed row: ${detail}`)
  const at = `[${String(index)}]`
  if (!isRecord(row)) return refuse(`${at} must be an object`)
  const keys = Object.keys(row)
  if (!keys.includes("item") || keys.some((key) => !PREFIX_ROW_KEYS.includes(key))) {
    return refuse(`${at} carries an item and an optional cursor, turn and said only`)
  }
  if (Object.hasOwn(row, "cursor") && typeof row.cursor !== "string") return refuse(`${at}.cursor must be a string`)
  return {
    item: decodeConversationItem(row.item, `${at}.item`, refuse),
    ...(typeof row.cursor === "string" ? { cursor: row.cursor } : {}),
    ...(Object.hasOwn(row, "turn") ? { turn: decodeSentTurn(row.turn, `${at}.turn`, refuse) } : {}),
    ...(Object.hasOwn(row, "said") ? { said: decodeSaid(row.said, `${at}.said`, refuse) } : {}),
  }
}

const DIGEST_STEP_BYTES = 1024 * 1024
const SCAN_STEP_BYTES = 64 * 1024
const QUOTE = 0x22
const BACKSLASH = 0x5c

const isWhitespace = (byte: number): boolean => byte === 0x20 || byte === 0x0a || byte === 0x0d || byte === 0x09

const notAList = (buffer: Buffer, file: string): never => {
  try {
    JSON.parse(buffer.toString("utf8"))
  } catch {
    return unreadable(file, "is not JSON")
  }
  return unreadable(file, "is not a list of rows")
}

const rowSpans = (buffer: Buffer, file: string) => {
  const notJson = (): never => unreadable(file, "is not JSON")
  const spans: Array<readonly [number, number]> = []
  let at = 0
  while (at < buffer.length && isWhitespace(buffer[at]!)) at += 1
  if (buffer[at] !== 0x5b) notAList(buffer, file)
  at += 1
  let rowStart = at
  let depth = 1
  let closed = false
  let inString = false
  const closeRow = (end: number): void => {
    if (spans.length > 0 || buffer.subarray(rowStart, end).some((byte) => !isWhitespace(byte))) spans.push([rowStart, end])
    rowStart = end + 1
  }
  const step = (): boolean => {
    const until = Math.min(buffer.length, at + SCAN_STEP_BYTES)
    while (!closed && at < until) {
      if (inString) {
        const end = buffer.indexOf(QUOTE, at)
        if (end === -1) notJson()
        inString = isEscaped(buffer, end)
        at = end + 1
        continue
      }
      const byte = buffer[at]!
      if (byte === QUOTE) {
        inString = true
        at += 1
        continue
      }
      if (byte === 0x7b || byte === 0x5b) depth += 1
      else if (byte === 0x7d || byte === 0x5d) depth -= 1
      if (depth === 0) {
        closeRow(at)
        closed = true
      } else if (byte === 0x2c && depth === 1) closeRow(at)
      at += 1
    }
    if (closed) {
      if (buffer.subarray(at).some((byte) => !isWhitespace(byte))) notJson()
      return true
    }
    if (at >= buffer.length) notJson()
    return false
  }
  return { spans, step }
}

const isEscaped = (buffer: Buffer, quote: number): boolean => {
  let backslashes = 0
  while (buffer[quote - 1 - backslashes] === BACKSLASH) backslashes += 1
  return backslashes % 2 === 1
}

export const readHandoffRows = async (
  stateDir: string,
  reference: ConversationPrefixFileRecord,
  mainThread: Pick<MainThreadWatch, "sliced"> = UNWATCHED,
): Promise<ConversationPrefixRow[]> => {
  const file = reference.file
  if (!PLAIN_FILENAME.test(file)) unreadable(file, "names a file outside its state directory")
  if (reference.bytes > TRANSCRIPT_MAX_BYTES || reference.rows > TRANSCRIPT_MAX_ROWS) {
    unreadable(file, "is larger than a transcript read admits")
  }
  const handle = await open(join(stateDir, file), constants.O_RDONLY | constants.O_NOFOLLOW).catch((error: NodeJS.ErrnoException) =>
    unreadable(file, error.code === "ENOENT" ? "is missing" : error.code === "ELOOP" ? "is a link, not a file" : "could not be opened"))
  let buffer: Buffer
  try {
    const standing = await handle.stat()
    if (!standing.isFile()) unreadable(file, "is not a regular file")
    if (standing.size !== reference.bytes) unreadable(file, "changed size since it was written")
    buffer = Buffer.alloc(reference.bytes)
    let offset = 0
    while (offset < reference.bytes) {
      const { bytesRead } = await handle.read(buffer, offset, reference.bytes - offset, offset)
      if (bytesRead === 0) unreadable(file, "ended early")
      offset += bytesRead
    }
  } finally {
    await handle.close()
  }
  const digest = createHash("sha256")
  let digested = 0
  await mainThread.sliced("a handoff file parse", () => {
    digest.update(buffer.subarray(digested, digested + DIGEST_STEP_BYTES))
    digested += DIGEST_STEP_BYTES
    return digested >= buffer.length
  })
  if (digest.digest("hex") !== reference.sha256) unreadable(file, "changed since it was written")
  const scan = rowSpans(buffer, file)
  await mainThread.sliced("a handoff file parse", scan.step)
  if (scan.spans.length !== reference.rows) unreadable(file, `holds ${String(scan.spans.length)} rows where ${String(reference.rows)} were written`)
  const rows: ConversationPrefixRow[] = []
  if (scan.spans.length === 0) return rows
  await mainThread.sliced("a handoff file parse", () => {
    const index = rows.length
    const [start, end] = scan.spans[index]!
    let parsed: unknown
    try {
      parsed = JSON.parse(buffer.toString("utf8", start, end))
    } catch {
      return unreadable(file, "is not JSON")
    }
    rows.push(decodeRow(parsed, index, file))
    return rows.length === scan.spans.length
  })
  return rows
}

const strategyPathOf = (stateDir: string, name: string): string => {
  if (!PLAIN_FILENAME.test(name) || name === HANDOFF_PREFIX_FILE || name === HANDOFF_HISTORY_FILE) {
    throw new Error(`A handoff file needs a plain name of its own, not ${JSON.stringify(name)}.`)
  }
  return join(stateDir, name)
}

export const writeStrategyFile = async (stateDir: string, name: string, text: string): Promise<string> => {
  const path = strategyPathOf(stateDir, name)
  await writeOwnerFile(path, text, 0o600)
  return path
}

export const readStrategyFile = async (stateDir: string, name: string): Promise<string> => {
  const handle = await open(strategyPathOf(stateDir, name), constants.O_RDONLY | constants.O_NOFOLLOW)
  try {
    return await handle.readFile("utf8")
  } finally {
    await handle.close()
  }
}
