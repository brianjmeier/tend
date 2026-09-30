/**
 * What the file actions answer, checked before it is believed: the desk
 * dispatches `filesList` / `filesRead` / `filesSave` / `filesComplete` /
 * `filesStatus` / `filesIndex` / `filesGrep` / `filesSymbols` and trusts
 * nothing of the reply's shape (backend-contract.md).
 */

import { isRecord, isStringArray } from "../lib/decode"
import type {
  DeskPosition,
  FileChange,
  FileChangeKind,
  FileSymbol,
  FileSymbolKind,
  FilesCompleteAnswer,
  FilesCompleteItem,
  FilesGrepAnswer,
  FilesGrepHit,
  FilesIndexAnswer,
  FilesListAnswer,
  FilesListEntry,
  FilesReadAnswer,
  FilesSaveAnswer,
  FilesStatusAnswer,
  FilesSymbolsAnswer,
} from "../lib/desk-types"

const isPosition = (value: unknown): value is DeskPosition =>
  isRecord(value) && Number.isSafeInteger(value.line) && Number.isSafeInteger(value.column)
const refuse = (action: string, why: string): never => {
  throw new Error(`The ${action} answer ${why}`)
}

/** The record-with-a-list prologue every answer shares: the record, the
 *  array under `key`, and each item as a record — or the refusal. */
const itemsOf = (value: unknown, action: string, key: string): { readonly answer: Record<string, unknown>; readonly items: readonly Record<string, unknown>[] } => {
  if (!isRecord(value) || !Array.isArray(value[key])) refuse(action, `has no ${key}`)
  const answer = value as Record<string, unknown>
  const items = (answer[key] as unknown[]).map((item) => {
    if (!isRecord(item)) refuse(action, `holds a ${key.replace(/s$/, "")} that is not a record`)
    return item as Record<string, unknown>
  })
  return { answer, items }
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

const CHANGE_KINDS: readonly FileChangeKind[] = ["modified", "added", "deleted", "renamed", "untracked", "conflict"]

export function decodeStatusAnswer(value: unknown): FilesStatusAnswer {
  if (isRecord(value) && value.kind === "none") return { kind: "none", reason: typeof value.reason === "string" ? value.reason : "Not a git repository." }
  const { answer, items } = itemsOf(value, "filesStatus", "changes")
  if (answer.kind !== "git" || typeof answer.fingerprint !== "string" || typeof answer.head !== "string") refuse("filesStatus", "is neither git nor none")
  const changes = items.map((change): FileChange => {
    if (typeof change.path !== "string" || !CHANGE_KINDS.includes(change.kind as FileChangeKind)) refuse("filesStatus", "holds a change without a path and a kind")
    return { path: change.path as string, kind: change.kind as FileChangeKind, staged: change.staged === true, ...(typeof change.from === "string" ? { from: change.from } : {}) }
  })
  return { kind: "git", branch: typeof answer.branch === "string" ? answer.branch : null, head: answer.head as string, changes, truncated: answer.truncated === true, fingerprint: answer.fingerprint as string }
}

export function decodeIndexAnswer(value: unknown): FilesIndexAnswer {
  if (!isRecord(value) || !isStringArray(value.paths)) refuse("filesIndex", "has no paths")
  const answer = value as Record<string, unknown> & { paths: string[] }
  const rows = Array.isArray(answer.rows) ? answer.rows.map((row) => {
    if (!isRecord(row) || typeof row.path !== "string" || (row.kind !== "file" && row.kind !== "directory")) refuse("filesIndex", "holds an invalid typed row")
    return { path: row.path as string, kind: row.kind as "file" | "directory" }
  }) : answer.paths.map((path) => ({ path, kind: "file" as const }))
  const partialReasons = Array.isArray(answer.partialReasons) ? answer.partialReasons.map((reason) => {
    if (!isRecord(reason) || typeof reason.kind !== "string") refuse("filesIndex", "holds an invalid partial reason")
    if (reason.kind === "row-limit" || reason.kind === "byte-limit") return { kind: reason.kind }
    if ((reason.kind === "depth-limit" || reason.kind === "directory-list-limit") && typeof reason.path === "string") return { kind: reason.kind, path: reason.path }
    return refuse("filesIndex", "holds an unknown partial reason")
  }) : answer.truncated === true ? [{ kind: "row-limit" as const }] : []
  return { rows, paths: answer.paths, partialReasons, truncated: answer.truncated === true || partialReasons.length > 0, source: answer.source === "git" ? "git" : "walk" }
}

export function decodeGrepAnswer(value: unknown): FilesGrepAnswer {
  const { answer, items } = itemsOf(value, "filesGrep", "hits")
  const hits = items.map((hit): FilesGrepHit => {
    if (typeof hit.path !== "string" || !Number.isSafeInteger(hit.line) || !Number.isSafeInteger(hit.column) || typeof hit.text !== "string") refuse("filesGrep", "holds a hit without path, line, column and text")
    return { path: hit.path as string, line: hit.line as number, column: hit.column as number, text: hit.text as string }
  })
  return { hits, truncated: answer.truncated === true }
}

const SYMBOL_KINDS: readonly FileSymbolKind[] = ["function", "method", "class", "interface", "type", "enum", "variable", "constant", "property", "other"]

export function decodeSymbolsAnswer(value: unknown): FilesSymbolsAnswer {
  const { answer, items } = itemsOf(value, "filesSymbols", "symbols")
  const symbols = items.map((symbol): FileSymbol => {
    if (typeof symbol.name !== "string" || typeof symbol.path !== "string" || !Number.isSafeInteger(symbol.line) || !Number.isSafeInteger(symbol.column)) refuse("filesSymbols", "holds a symbol without name, path, line and column")
    const kind = SYMBOL_KINDS.includes(symbol.kind as FileSymbolKind) ? (symbol.kind as FileSymbolKind) : "other"
    return { name: symbol.name as string, kind, path: symbol.path as string, line: symbol.line as number, column: symbol.column as number, ...(typeof symbol.container === "string" ? { container: symbol.container } : {}) }
  })
  return { symbols, truncated: answer.truncated === true }
}
