
import { createHash } from "node:crypto"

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

export const toPreRenameSpelling: (value: unknown) => unknown = respeller(PRE_RENAME)

export const fromPreRenameSpelling: (value: unknown) => unknown = respeller(STATION)

export const encodePreRename = (value: unknown): string => JSON.stringify(toPreRenameSpelling(value))

export const decodePreRename = (text: string): unknown => fromPreRenameSpelling(JSON.parse(text))

export const preRenameDigest = (value: unknown): string => createHash("sha256").update(encodePreRename(value)).digest("hex")
