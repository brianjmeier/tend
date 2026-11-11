import { createHash } from "node:crypto"

import type { WireSessionRef } from "../../../../packages/protocol/src/wire-vocabulary"
import { cloneRefs, type ArchivedBy, type ArchivedSessionRecord } from "./state-document"

export const ARCHIVE_SUBTITLE_MAX = 80

export type ArchiveIndexEntry = {
  readonly id: string
  readonly callsign: string
  readonly stationId: string
  readonly displayName: string
  readonly subtitle?: string
  readonly refs?: readonly WireSessionRef[]
  readonly machine: string
  readonly createdAt?: string
  readonly lastActiveAt?: string
  readonly boards?: readonly string[]
  readonly archivedAt?: string
  readonly archivedBy?: ArchivedBy
}

export type ArchiveIndex = {
  readonly entries: readonly ArchiveIndexEntry[]
  readonly revision: string
  readonly byId: ReadonlyMap<string, ArchivedSessionRecord>
}

const shortened = (subtitle: string): string =>
  subtitle.length <= ARCHIVE_SUBTITLE_MAX ? subtitle : `${subtitle.slice(0, ARCHIVE_SUBTITLE_MAX - 1)}…`

const boardIdsOf = ({ session }: ArchivedSessionRecord): readonly string[] =>
  session.run?.kind === "conversation" && session.run.boards !== undefined ? Object.keys(session.run.boards) : []

export const archiveIndexEntry = (entry: ArchivedSessionRecord): ArchiveIndexEntry => {
  const { session } = entry
  const boards = boardIdsOf(entry)
  return {
    id: session.id,
    callsign: session.callsign,
    stationId: entry.stationId,
    displayName: session.displayName,
    ...(session.subtitle === undefined ? {} : { subtitle: shortened(session.subtitle) }),
    ...(session.refs === undefined ? {} : { refs: cloneRefs(session.refs) }),
    machine: session.machine,
    ...(session.createdAt === undefined ? {} : { createdAt: session.createdAt }),
    ...(session.lastActiveAt === undefined ? {} : { lastActiveAt: session.lastActiveAt }),
    ...(boards.length === 0 ? {} : { boards }),
    ...(entry.archivedAt === undefined ? {} : { archivedAt: entry.archivedAt }),
    ...(entry.archivedBy === undefined ? {} : { archivedBy: entry.archivedBy }),
  }
}

const entries = new WeakMap<ArchivedSessionRecord, ArchiveIndexEntry>()
const indexes = new WeakMap<readonly ArchivedSessionRecord[], ArchiveIndex>()

const entryOf = (entry: ArchivedSessionRecord): ArchiveIndexEntry => {
  const known = entries.get(entry)
  if (known !== undefined) return known
  const made = archiveIndexEntry(entry)
  entries.set(entry, made)
  return made
}

export const archiveIndexOf = (archived: readonly ArchivedSessionRecord[]): ArchiveIndex => {
  const known = indexes.get(archived)
  if (known !== undefined) return known
  const listed = archived.map(entryOf)
  const index = {
    entries: listed,
    revision: createHash("sha256").update(JSON.stringify(listed)).digest("hex").slice(0, 24),
    byId: new Map(archived.map((entry) => [entry.session.id, entry])),
  }
  indexes.set(archived, index)
  return index
}

export const archivedEntryOf = (
  document: { readonly archived: readonly ArchivedSessionRecord[] },
  id: string,
): ArchivedSessionRecord | undefined => archiveIndexOf(document.archived).byId.get(id)
