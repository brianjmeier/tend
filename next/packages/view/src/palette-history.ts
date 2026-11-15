export type PaletteRunRecord = { readonly row: string; readonly query: string; readonly at: number }

export type PaletteRowUse = { readonly row: string; readonly uses: readonly number[] }

export type PalettePick = { readonly query: string; readonly row: string; readonly at: number }

export type PaletteHistory = {
  readonly rows: readonly PaletteRowUse[]
  readonly picks: readonly PalettePick[]
}

export const NO_PALETTE_HISTORY: PaletteHistory = Object.freeze({ rows: [], picks: [] })

export const PALETTE_RUNS_KEPT = 500

export const paletteQueryKey = (query: string): string => query.trim().toLowerCase()

export const withRun = (runs: readonly PaletteRunRecord[], run: PaletteRunRecord): readonly PaletteRunRecord[] => [...runs, run].slice(-PALETTE_RUNS_KEPT)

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
