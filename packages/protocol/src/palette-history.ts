export type PaletteRunRecord = { readonly row: string; readonly query: string; readonly at: number }

export type PaletteRowUse = { readonly row: string; readonly uses: readonly number[] }

export type PalettePick = { readonly query: string; readonly row: string; readonly at: number }

export type PaletteHistory = {
  readonly rows: readonly PaletteRowUse[]
  readonly picks: readonly PalettePick[]
}

export const NO_PALETTE_HISTORY: PaletteHistory = Object.freeze({ rows: [], picks: [] })

export const PALETTE_HISTORY_BOUNDS = Object.freeze({ runs: 500, row: 400, query: 200 })

export const paletteQueryKey = (query: string): string => query.trim().toLowerCase()

export const paletteHistoryOf = (runs: readonly PaletteRunRecord[]): PaletteHistory => {
  const newestFirst = [...runs].sort((a, b) => b.at - a.at)
  const rows = new Map<string, number[]>()
  const picks = new Map<string, PalettePick>()
  for (const run of newestFirst) {
    const uses = rows.get(run.row) ?? []
    uses.push(run.at)
    rows.set(run.row, uses)
    const query = paletteQueryKey(run.query)
    if (query.length > 0 && !picks.has(query)) picks.set(query, { query, row: run.row, at: run.at })
  }
  return {
    rows: [...rows].map(([row, uses]) => ({ row, uses })),
    picks: [...picks.values()],
  }
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value)

export const decodePaletteRow = (value: unknown, refuse: (detail: string) => never): string =>
  typeof value === "string" && value.length > 0 && value.length <= PALETTE_HISTORY_BOUNDS.row
    ? value
    : refuse(`A ⌘K run names its row in 1 to ${PALETTE_HISTORY_BOUNDS.row} characters.`)

export const decodePaletteQuery = (value: unknown, refuse: (detail: string) => never): string =>
  typeof value === "string" && value.length <= PALETTE_HISTORY_BOUNDS.query
    ? value
    : refuse(`A ⌘K run keeps its query in at most ${PALETTE_HISTORY_BOUNDS.query} characters.`)

const decodeAt = (value: unknown, refuse: (detail: string) => never): number =>
  typeof value === "number" && Number.isFinite(value) ? value : refuse("A ⌘K run is not stamped with a time.")

export const decodePaletteRunRecord = (value: unknown, refuse: (detail: string) => never): PaletteRunRecord => {
  if (!isRecord(value)) return refuse("A ⌘K run is not a row, query and time.")
  return { row: decodePaletteRow(value.row, refuse), query: decodePaletteQuery(value.query, refuse), at: decodeAt(value.at, refuse) }
}

const refuseAnswer = (detail: string): never => {
  throw new Error(`The daemon's ⌘K history does not read: ${detail}`)
}

const decodeList = <Item>(value: unknown, item: (held: unknown) => Item): Item[] =>
  Array.isArray(value) ? value.map(item) : refuseAnswer("it is not a list.")

export const decodePaletteHistoryAnswer = (value: unknown): PaletteHistory => {
  if (!isRecord(value) || !isRecord(value.history)) return refuseAnswer("it answered something other than {history}.")
  const { rows, picks } = value.history
  return {
    rows: decodeList(rows, (held) => {
      if (!isRecord(held)) return refuseAnswer("a row is not a row and its uses.")
      return { row: decodePaletteRow(held.row, refuseAnswer), uses: decodeList(held.uses, (at) => decodeAt(at, refuseAnswer)) }
    }),
    picks: decodeList(picks, (held) => {
      if (!isRecord(held)) return refuseAnswer("a pick is not a query, row and time.")
      return { query: decodePaletteQuery(held.query, refuseAnswer), row: decodePaletteRow(held.row, refuseAnswer), at: decodeAt(held.at, refuseAnswer) }
    }),
  }
}
