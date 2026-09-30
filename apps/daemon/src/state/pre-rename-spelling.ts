/**
 * Records written before the station rename spell the station `contextId`,
 * `expectedContextId`, `{ kind: "context" }`, `"contexts-root-children"` and
 * `"expected-context"`. Source publication grants, custody and load journals
 * hash and store that text — grant ids and stored digests are hashes of it —
 * so for them the spelling is part of the format: they hash with
 * `preRenameDigest` and store with `encodePreRename`/`decodePreRename`, which
 * keep key order, so the bytes are the ones a pre-rename build wrote. Other
 * stores read old files through `fromPreRenameSpelling` and write the station
 * spelling.
 */

import { createHash } from "node:crypto"

/** One key renamed where it stands. A record already carrying the new key is
 *  left as it is, for its strict decoder to refuse: two spellings of one field
 *  never resolve by a silent winner. */
export const renameKey = (record: Record<string, unknown>, from: string, to: string): Record<string, unknown> =>
  !Object.hasOwn(record, from) || Object.hasOwn(record, to)
    ? record
    : Object.fromEntries(Object.entries(record).map(([key, value]) => [key === from ? to : key, value]))

type Spelling = {
  readonly keys: Readonly<Record<string, string>>
  readonly values: Readonly<Record<string, Readonly<Record<string, string>>>>
}

const PRE_RENAME: Spelling = {
  keys: { stationId: "contextId", expectedStationId: "expectedContextId" },
  values: {
    kind: { station: "context", "stations-root-children": "contexts-root-children" },
    reason: { "expected-station": "expected-context" },
  },
}

const invert = (table: Readonly<Record<string, string>>): Record<string, string> =>
  Object.fromEntries(Object.entries(table).map(([from, to]) => [to, from]))

const STATION: Spelling = {
  keys: invert(PRE_RENAME.keys),
  values: Object.fromEntries(Object.entries(PRE_RENAME.values).map(([key, table]) => [key, invert(table)])),
}

/** Copy on write: a value with nothing to respell comes back as itself, so
 *  hashing a large manifest allocates nothing it did not need. */
const respeller = ({ keys, values }: Spelling) => {
  const respellValue = (key: string, entry: unknown): unknown => {
    const table = values[key]
    return typeof entry === "string" && table !== undefined && Object.hasOwn(table, entry) ? table[entry] : walk(entry)
  }
  const walk = (value: unknown): unknown => {
    if (Array.isArray(value)) {
      const mapped = value.map(walk)
      return mapped.some((entry, index) => entry !== value[index]) ? mapped : value
    }
    if (value === null || typeof value !== "object") return value
    const entries = Object.entries(value)
    const respelled = entries.map(([key, entry]): [string, unknown] => {
      const target = keys[key]
      const isRenamed = target !== undefined && !Object.hasOwn(value, target)
      return [isRenamed ? target : key, respellValue(key, entry)]
    })
    const isUnchanged = respelled.every(([key, entry], index) => key === entries[index]![0] && entry === entries[index]![1])
    return isUnchanged ? value : Object.fromEntries(respelled)
  }
  return walk
}

/** The pre-rename spelling of a value. */
export const toPreRenameSpelling: (value: unknown) => unknown = respeller(PRE_RENAME)

/** The station spelling, from either. */
export const fromPreRenameSpelling: (value: unknown) => unknown = respeller(STATION)

/** A record's stored text, in the pre-rename spelling. */
export const encodePreRename = (value: unknown): string => JSON.stringify(toPreRenameSpelling(value))

/** A stored record, read in the station spelling. */
export const decodePreRename = (text: string): unknown => fromPreRenameSpelling(JSON.parse(text))

/** The sha256 of a value's pre-rename text: what grant ids and stored digests were taken over. */
export const preRenameDigest = (value: unknown): string => createHash("sha256").update(encodePreRename(value)).digest("hex")
