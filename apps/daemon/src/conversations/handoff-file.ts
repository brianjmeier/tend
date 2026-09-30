/**
 * The carried rows' home: a Tend-owned file directly inside the state
 * directory of the conversation that received them, written once when the
 * switch or the fork stands its target and read back — whole, or not at all
 * — at every revive and every resting read. The state document keeps only
 * the file's name and its pins (SHA-256, rows, bytes), so a long history
 * costs the document nothing, and the file obeys the same bounds a
 * transcript read does: at most `TRANSCRIPT_MAX_ROWS` rows in at most
 * `TRANSCRIPT_MAX_BYTES` bytes.
 *
 * A read that finds the file missing, swapped for a link, resized, altered
 * or malformed refuses: carried history never reads as empty.
 */

import { createHash } from "node:crypto"
import { constants } from "node:fs"
import { open } from "node:fs/promises"
import { join } from "node:path"

import { decodeConversationItem } from "../../../../packages/protocol/src/conversation-wire"
import { isRecord } from "../../../../packages/protocol/src/wire-vocabulary"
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

/** A carried history that cannot be read back whole. */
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

/** Write the carried rows — and, when the envelope will inline only their
 *  recent part, the whole history as plain text — into the state directory,
 *  owner-only, and answer the reference the record keeps. `whole` is every
 *  row the history held, the oldest past the transcript's bounds included:
 *  the plain-text file keeps them all, and no bound but the disk's applies
 *  to it (the program reads it; Tend never reads it back). */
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

const decodeRows = (value: unknown, file: string): ConversationPrefixRow[] => {
  if (!Array.isArray(value)) return unreadable(file, "is not a list of rows")
  const refuse = (detail: string): never => unreadable(file, `holds a malformed row: ${detail}`)
  return value.map((row, index) => {
    const at = `[${String(index)}]`
    if (!isRecord(row)) return refuse(`${at} must be an object`)
    const keys = Object.keys(row)
    if (!keys.includes("item") || keys.some((key) => key !== "item" && key !== "cursor")) {
      return refuse(`${at} carries an item and an optional cursor only`)
    }
    if (Object.hasOwn(row, "cursor") && typeof row.cursor !== "string") return refuse(`${at}.cursor must be a string`)
    return {
      item: decodeConversationItem(row.item, `${at}.item`, refuse),
      ...(typeof row.cursor === "string" ? { cursor: row.cursor } : {}),
    }
  })
}

/** Read the carried rows back whole: the named file directly inside the
 *  state directory, never through a link, exactly the size and digest the
 *  record pinned, every row decoded strictly. */
export const readHandoffRows = async (
  stateDir: string,
  reference: ConversationPrefixFileRecord,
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
  if (digestOf(buffer) !== reference.sha256) unreadable(file, "changed since it was written")
  let parsed: unknown
  try {
    parsed = JSON.parse(buffer.toString("utf8"))
  } catch {
    return unreadable(file, "is not JSON")
  }
  const rows = decodeRows(parsed, file)
  if (rows.length !== reference.rows) unreadable(file, `holds ${String(rows.length)} rows where ${String(reference.rows)} were written`)
  return rows
}

/** The strategy's own files: plain names directly inside the conversation's
 *  state directory, owner-only, never through a link. */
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
