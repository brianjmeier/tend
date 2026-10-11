import { decoderWith, type Refuse } from "./decode"

/** What a file looked like when it was read: the next read names it, and an
 *  untouched file answers `unchanged` instead of its bytes again. */
export type SessionFileStamp = { readonly size: number; readonly modifiedMs: number }

export type SessionFolderEntry = { readonly name: string; readonly kind: "folder" | "file" }

type Placed = { readonly root: string; readonly path: string }

/** A folder of the session's working folder; `path` is relative to it, "" is
 *  the working folder itself. `root` is its absolute path on the machine. */
export type SessionFolderListing =
  | Placed & { readonly kind: "folder"; readonly entries: readonly SessionFolderEntry[]; readonly omitted: number }
  | Placed & { readonly kind: "missing" }

export type SessionFileReading =
  | Placed & { readonly kind: "text"; readonly text: string; readonly stamp: SessionFileStamp }
  | Placed & { readonly kind: "binary"; readonly stamp: SessionFileStamp }
  | Placed & { readonly kind: "large"; readonly stamp: SessionFileStamp }
  | Placed & { readonly kind: "unchanged" }
  | Placed & { readonly kind: "missing" }

export const SESSION_FOLDER_ENTRIES_MAX = 2000
export const SESSION_FILE_TEXT_MAX_BYTES = 1024 * 1024

const decodeStamp = (value: unknown, where: string, refuse: Refuse): SessionFileStamp => {
  const d = decoderWith(refuse)
  const record = d.expectExactRecord(value, ["size", "modifiedMs"], where)
  return { size: d.expectNonNegativeInteger(record.size, `${where}.size`), modifiedMs: d.expectNonNegativeInteger(record.modifiedMs, `${where}.modifiedMs`) }
}

export const decodeSessionFolderListing = (value: unknown, where: string, refuse: Refuse): SessionFolderListing => {
  const d = decoderWith(refuse)
  const record = d.expectRecord(value, where)
  const kind = d.expectOneOf(record.kind, ["folder", "missing"] as const, `${where}.kind`)
  if (kind === "missing") {
    d.expectExactKeys(record, ["kind", "root", "path"], where)
    return { kind, root: d.expectString(record.root, `${where}.root`), path: d.expectString(record.path, `${where}.path`) }
  }
  d.expectExactKeys(record, ["kind", "root", "path", "entries", "omitted"], where)
  if (!Array.isArray(record.entries)) refuse(`${where}.entries must be an array`)
  return {
    kind,
    root: d.expectString(record.root, `${where}.root`),
    path: d.expectString(record.path, `${where}.path`),
    entries: record.entries.map((entry: unknown, index: number) => {
      const at = `${where}.entries[${index}]`
      const fields = d.expectExactRecord(entry, ["name", "kind"], at)
      return { name: d.expectNonEmptyString(fields.name, `${at}.name`), kind: d.expectOneOf(fields.kind, ["folder", "file"] as const, `${at}.kind`) }
    }),
    omitted: d.expectNonNegativeInteger(record.omitted, `${where}.omitted`),
  }
}

export const decodeSessionFileReading = (value: unknown, where: string, refuse: Refuse): SessionFileReading => {
  const d = decoderWith(refuse)
  const record = d.expectRecord(value, where)
  const kind = d.expectOneOf(record.kind, ["text", "binary", "large", "unchanged", "missing"] as const, `${where}.kind`)
  const root = d.expectString(record.root, `${where}.root`)
  const path = d.expectString(record.path, `${where}.path`)
  if (kind === "text") {
    d.expectExactKeys(record, ["kind", "root", "path", "text", "stamp"], where)
    return { kind, root, path, text: d.expectString(record.text, `${where}.text`), stamp: decodeStamp(record.stamp, `${where}.stamp`, refuse) }
  }
  if (kind === "binary" || kind === "large") {
    d.expectExactKeys(record, ["kind", "root", "path", "stamp"], where)
    const stamp = decodeStamp(record.stamp, `${where}.stamp`, refuse)
    return kind === "binary" ? { kind, root, path, stamp } : { kind, root, path, stamp }
  }
  d.expectExactKeys(record, ["kind", "root", "path"], where)
  return kind === "missing" ? { kind, root, path } : { kind, root, path }
}

export const decodeSessionFileStamp = decodeStamp
