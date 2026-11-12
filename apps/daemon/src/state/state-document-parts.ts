import { createHash } from "node:crypto"
import { lstat, mkdir, readdir, readFile, unlink } from "node:fs/promises"
import { join } from "node:path"

import { isRecord } from "../../../../packages/protocol/src/wire-vocabulary"
import { archiveIndexOf } from "./archive-index"
import type { ArchivedSessionRecord, StateDocument } from "./state-document"
import { syncOwnerDirectory, writeOwnerFile } from "./owner-file"

export const STATE_PARTS_DIRECTORY = "state-parts"
export const STATE_PARTS_LAYOUT = "parts-v3"
const NESTED_SESSIONS_LAYOUT = "parts-v2"
const WHOLE_ARCHIVE_LAYOUT = "parts-v1"

const PART_FILE = /^([0-9a-f]{64})\.json$/
const PART_TEMPORARY = /^[0-9a-f]{64}\.json\.[0-9a-f-]{36}\.tmp$/

type Encoded = { readonly hash: string; readonly text: string }

export type SplitStateDocument = {
  readonly spine: Record<string, unknown>
  readonly parts: ReadonlyMap<string, string>
}

const hashOf = (text: string): string => createHash("sha256").update(text).digest("hex")

const refuse = (detail: string): never => {
  throw new Error(`The state document parts are invalid: ${detail}.`)
}

export type StatePartEncoder = {
  uncached(document: StateDocument): readonly object[]
  encode(value: object): void
  split(document: StateDocument): SplitStateDocument
}

export const createStatePartEncoder = (): StatePartEncoder => {
  const cache = new WeakMap<object, Encoded>()
  const encode = (value: unknown): Encoded => {
    const cacheable = typeof value === "object" && value !== null
    const known = cacheable ? cache.get(value) : undefined
    if (known !== undefined) return known
    const text = JSON.stringify(value)
    const encoded = { hash: hashOf(text), text }
    if (cacheable) cache.set(value, encoded)
    return encoded
  }
  const indexes = new WeakMap<readonly ArchivedSessionRecord[], readonly object[]>()
  const partValuesOf = (document: StateDocument): unknown[] => [
    ...document.stations.map((station) => station.draw),
    ...document.tendies.map((held) => held.session),
    ...document.archived,
    document.invocations,
  ]
  return {
    uncached: (document) => partValuesOf(document)
      .filter((value): value is object => typeof value === "object" && value !== null && !cache.has(value)),
    encode: (value) => { encode(value) },
    split: (document) => {
      const parts = new Map<string, string>()
      const named = (value: unknown): string => {
        const { hash, text } = encode(value)
        parts.set(hash, text)
        return hash
      }
      const archiveNamed = (archived: readonly ArchivedSessionRecord[]): string => {
        const records = archived.map(named)
        const known = indexes.get(archived)
        if (known !== undefined) return named(known)
        const index = archiveIndexOf(archived).entries.map((entry, at) => ({ ...entry, record: records[at]! }))
        indexes.set(archived, index)
        return named(index)
      }
      const { stations, tendies, archived, invocations, ...rest } = document
      return {
        spine: {
          ...rest,
          stations: stations.map(({ draw, ...station }) => ({ ...station, draw: named(draw) })),
          tendies: tendies.map(({ stationId, session }) => ({ stationId, session: named(session) })),
          archived: archiveNamed(archived),
          invocations: named(invocations),
        },
        parts,
      }
    },
  }
}

const hashAt = (value: unknown, where: string): string =>
  typeof value === "string" && /^[0-9a-f]{64}$/.test(value) ? value : refuse(`${where} must name a part`)

const stationsAt = (raw: Record<string, unknown>): readonly Record<string, unknown>[] => {
  if (!Array.isArray(raw.stations)) refuse("stations must be an array")
  return (raw.stations as unknown[]).map((station, index) => isRecord(station) ? station : refuse(`stations[${index}] must be an object`))
}

const sessionsAt = (station: Record<string, unknown>, index: number): readonly unknown[] =>
  Array.isArray(station.sessions) ? station.sessions : refuse(`stations[${index}].sessions must be an array`)

const tendiesAt = (raw: Record<string, unknown>): readonly Record<string, unknown>[] => {
  if (!Array.isArray(raw.tendies)) refuse("tendies must be an array")
  return (raw.tendies as unknown[]).map((tendy, index) => isRecord(tendy) ? tendy : refuse(`tendies[${index}] must be an object`))
}

export const isSplitStateDocument = (raw: unknown): raw is Record<string, unknown> =>
  isRecord(raw) && (raw.layout === STATE_PARTS_LAYOUT || raw.layout === NESTED_SESSIONS_LAYOUT || raw.layout === WHOLE_ARCHIVE_LAYOUT)

const keepsArchiveIndex = (raw: Record<string, unknown>): boolean => raw.layout !== WHOLE_ARCHIVE_LAYOUT

const nestsSessions = (raw: Record<string, unknown>): boolean => raw.layout !== STATE_PARTS_LAYOUT

const recordsIn = (index: unknown): readonly string[] => {
  if (!Array.isArray(index)) refuse("the archive index must be an array")
  return (index as unknown[]).map((entry, at) =>
    hashAt(isRecord(entry) ? entry.record : undefined, `the archive index[${at}].record`))
}

export const archiveIndexHashOf = (raw: Record<string, unknown>): string | undefined =>
  keepsArchiveIndex(raw) ? hashAt(raw.archived, "archived") : undefined

export const archiveRecordsIn = (indexText: string): readonly string[] => recordsIn(JSON.parse(indexText))

export const partsNamedBy = (raw: Record<string, unknown>, archiveRecords: readonly string[] = []): ReadonlySet<string> => {
  const named = new Set<string>([hashAt(raw.archived, "archived"), hashAt(raw.invocations, "invocations"), ...archiveRecords])
  stationsAt(raw).forEach((station, index) => {
    named.add(hashAt(station.draw, `stations[${index}].draw`))
    if (nestsSessions(raw)) sessionsAt(station, index).forEach((session, at) => named.add(hashAt(session, `stations[${index}].sessions[${at}]`)))
  })
  if (!nestsSessions(raw)) tendiesAt(raw).forEach((tendy, index) => named.add(hashAt(tendy.session, `tendies[${index}].session`)))
  return named
}

export const joinStateDocument = async (
  raw: Record<string, unknown>,
  read: (hash: string) => Promise<string>,
): Promise<Record<string, unknown>> => {
  const values = new Map<string, Promise<unknown>>()
  const part = (hash: string): Promise<unknown> => {
    const known = values.get(hash)
    if (known !== undefined) return known
    const reading = read(hash).then((text) => {
      if (hashOf(text) !== hash) refuse(`the part ${hash} does not match its name`)
      return JSON.parse(text) as unknown
    })
    values.set(hash, reading)
    return reading
  }
  const { layout: _layout, ...rest } = raw
  const nested = nestsSessions(raw)
  const stations = await Promise.all(stationsAt(raw).map(async (station, index) => ({
    ...station,
    draw: await part(hashAt(station.draw, `stations[${index}].draw`)),
    ...(nested
      ? {
          sessions: await Promise.all(sessionsAt(station, index).map((session, at) =>
            part(hashAt(session, `stations[${index}].sessions[${at}]`)))),
        }
      : {}),
  })))
  const tendies = nested
    ? {}
    : {
        tendies: await Promise.all(tendiesAt(raw).map(async (tendy, index) => ({
          ...tendy,
          session: await part(hashAt(tendy.session, `tendies[${index}].session`)),
        }))),
      }
  return {
    ...rest,
    stations,
    ...tendies,
    archived: keepsArchiveIndex(raw)
      ? await Promise.all(recordsIn(await part(hashAt(raw.archived, "archived"))).map(part))
      : await part(hashAt(raw.archived, "archived")),
    invocations: await part(hashAt(raw.invocations, "invocations")),
  }
}

const isMissing = (error: unknown): boolean =>
  typeof error === "object" && error !== null && "code" in error && error.code === "ENOENT"

export type StatePartShelf = {
  read(hash: string): Promise<string>
  keep(parts: ReadonlyMap<string, string>): Promise<void>
  collect(named: ReadonlySet<string>): Promise<void>
}

const skipDirectorySync = async (): Promise<void> => {}

export const openStatePartShelf = async (stateDirectory: string): Promise<StatePartShelf> => {
  const directory = join(stateDirectory, STATE_PARTS_DIRECTORY)
  const onDisk = new Set<string>()
  let names: string[] = []
  try {
    names = await readdir(directory)
  } catch (error) {
    if (!isMissing(error)) throw error
  }
  for (const name of names) {
    const part = PART_FILE.exec(name)
    if (part !== null) onDisk.add(part[1]!)
    else if (PART_TEMPORARY.test(name)) await unlink(join(directory, name))
  }
  const pathOf = (hash: string): string => join(directory, `${hash}.json`)
  const prepared = async (): Promise<void> => {
    try {
      const standing = await lstat(directory)
      if (!standing.isDirectory()) throw new Error(`${directory} is not a directory.`)
      return
    } catch (error) {
      if (!isMissing(error)) throw error
    }
    await mkdir(directory, { mode: 0o700 })
    await syncOwnerDirectory(stateDirectory)
  }
  return {
    read: (hash) => readFile(pathOf(hash), "utf8"),
    keep: async (parts) => {
      const missing = [...parts].filter(([hash]) => !onDisk.has(hash))
      if (missing.length === 0) return
      await prepared()
      await Promise.all(missing.map(([hash, text]) => writeOwnerFile(pathOf(hash), text, 0o600, skipDirectorySync)))
      await syncOwnerDirectory(directory)
      for (const [hash] of missing) onDisk.add(hash)
    },
    collect: async (named) => {
      const unnamed = [...onDisk].filter((hash) => !named.has(hash))
      for (const hash of unnamed) onDisk.delete(hash)
      await Promise.all(unnamed.map(async (hash) => {
        try {
          await unlink(pathOf(hash))
        } catch (error) {
          if (!isMissing(error)) throw error
        }
      }))
    },
  }
}
