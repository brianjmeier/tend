/**
 * What the four file actions answer, checked before it is believed: the
 * desk dispatches `filesList` / `filesRead` / `filesSave` / `filesComplete`
 * and trusts nothing of the reply's shape (backend-contract.md).
 */

import { isRecord } from "../lib/decode"
import type {
  DeskPosition,
  FilesCompleteAnswer,
  FilesCompleteItem,
  FilesListAnswer,
  FilesListEntry,
  FilesReadAnswer,
  FilesSaveAnswer,
} from "../lib/desk-types"

const isPosition = (value: unknown): value is DeskPosition =>
  isRecord(value) && Number.isSafeInteger(value.line) && Number.isSafeInteger(value.column)
const refuse = (action: string, why: string): never => {
  throw new Error(`The ${action} answer ${why}`)
}

export function decodeListAnswer(value: unknown, root: string, path: string): FilesListAnswer {
  if (!isRecord(value) || !Array.isArray(value.entries)) refuse("filesList", "has no entries")
  const answer = value as Record<string, unknown> & { entries: unknown[] }
  if (answer.root !== root || answer.path !== path) refuse("filesList", `names ${String(answer.root)}/${String(answer.path)}, not ${root}/${path}`)
  const entries = answer.entries.map((entry): FilesListEntry => {
    if (!isRecord(entry) || typeof entry.name !== "string" || entry.name.length === 0 || entry.name.includes("/")) refuse("filesList", "holds an entry without a plain name")
    const named = entry as Record<string, unknown> & { name: string }
    const kind = named.kind === "file" || named.kind === "directory" || named.kind === "link" ? named.kind : "other"
    return { name: named.name, kind, ...(Number.isSafeInteger(named.bytes) ? { bytes: named.bytes as number } : {}) }
  })
  return { root, path, entries, truncated: answer.truncated === true, limit: Number.isSafeInteger(answer.limit) ? (answer.limit as number) : entries.length }
}

const savedFileOf = (value: unknown, action: string): FilesReadAnswer => {
  if (!isRecord(value) || typeof value.revision !== "string" || value.revision.length === 0 || typeof value.text !== "string") refuse(action, "has no revision and text")
  const file = value as Record<string, unknown> & { revision: string; text: string }
  return { revision: file.revision, text: file.text }
}

export const decodeReadAnswer = (value: unknown): FilesReadAnswer => savedFileOf(value, "filesRead")

export function decodeSaveAnswer(value: unknown): FilesSaveAnswer {
  if (isRecord(value) && value.kind === "saved" && typeof value.revision === "string" && value.revision.length > 0) return { kind: "saved", revision: value.revision }
  if (isRecord(value) && value.kind === "conflict") return { kind: "conflict", saved: savedFileOf(value.saved, "filesSave") }
  return refuse("filesSave", "is neither saved nor conflict")
}

export function decodeCompleteAnswer(value: unknown): FilesCompleteAnswer {
  if (!isRecord(value) || !Number.isSafeInteger(value.version) || !Array.isArray(value.items)) refuse("filesComplete", "has no version and items")
  const answer = value as Record<string, unknown> & { version: number; items: unknown[] }
  const items = answer.items.map((item): FilesCompleteItem => {
    if (!isRecord(item) || typeof item.label !== "string" || typeof item.text !== "string" || !isPosition(item.start) || !isPosition(item.end)) refuse("filesComplete", "holds an item without label, text and positions")
    const named = item as Record<string, unknown> & { label: string; text: string; start: DeskPosition; end: DeskPosition }
    return { label: named.label, text: named.text, start: named.start, end: named.end, ...(typeof named.detail === "string" ? { detail: named.detail } : {}) }
  })
  return { version: answer.version, items }
}
