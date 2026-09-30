/**
 * Records written before the station rename spell the station `contextId`,
 * `expectedContextId`, `{ kind: "context" }`, `"contexts-root-children"` and
 * `"expected-context"`. Source publication grants and load journals hash that
 * text — grant ids and stored digests are hashes of it — so for them the
 * spelling is part of the format: every hash, stored record and sent body goes
 * through `toPreRenameSpelling`, which keeps key order, so the bytes are the
 * ones a pre-rename build wrote. Other stores read old files through
 * `fromPreRenameSpelling` and write the station spelling.
 */

const WIRE_KEYS: Readonly<Record<string, string>> = { stationId: "contextId", expectedStationId: "expectedContextId" }
const WIRE_VALUES: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  kind: { station: "context", "stations-root-children": "contexts-root-children" },
  reason: { "expected-station": "expected-context" },
}

const invert = (table: Readonly<Record<string, string>>): Record<string, string> =>
  Object.fromEntries(Object.entries(table).map(([from, to]) => [to, from]))
const CODE_KEYS = invert(WIRE_KEYS)
const CODE_VALUES = Object.fromEntries(Object.entries(WIRE_VALUES).map(([key, table]) => [key, invert(table)]))

const respell = (
  value: unknown,
  keys: Readonly<Record<string, string>>,
  values: Readonly<Record<string, Readonly<Record<string, string>>>>,
): unknown => {
  if (Array.isArray(value)) return value.map((entry) => respell(entry, keys, values))
  if (value === null || typeof value !== "object") return value
  const out: Record<string, unknown> = {}
  for (const [key, entry] of Object.entries(value)) {
    const table = values[key]
    const renamed = typeof entry === "string" && table !== undefined && Object.hasOwn(table, entry) ? table[entry] : respell(entry, keys, values)
    out[Object.hasOwn(keys, key) ? keys[key]! : key] = renamed
  }
  return out
}

/** What is hashed, stored or sent: the pre-rename spelling. */
export const toPreRenameSpelling = (value: unknown): unknown => respell(value, WIRE_KEYS, WIRE_VALUES)

/** What the code reads: the station spelling, from either. */
export const fromPreRenameSpelling = (value: unknown): unknown => respell(value, CODE_KEYS, CODE_VALUES)
