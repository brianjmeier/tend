import { list, refined, struct, text, whole, type Shaped } from "./decode";

export type PaletteRunRecord = {
  readonly row: string;
  readonly query: string;
  readonly at: number;
};

export type PaletteRowUse = {
  readonly row: string;
  readonly uses: readonly number[];
};

export type PalettePick = {
  readonly query: string;
  readonly row: string;
  readonly at: number;
};

export type PaletteHistory = {
  readonly rows: readonly PaletteRowUse[];
  readonly picks: readonly PalettePick[];
};

export type PaletteRun = { readonly row: string; readonly query: string };

export const NO_PALETTE_HISTORY: PaletteHistory = Object.freeze({
  rows: [],
  picks: [],
});

export const PALETTE_HISTORY_BOUNDS = Object.freeze({
  runs: 500,
  row: 400,
  query: 200,
});

export const PALETTE_RUNS_KEPT = PALETTE_HISTORY_BOUNDS.runs;

export const paletteQueryKey = (query: string): string =>
  query.trim().toLowerCase();

export const withRun = (
  runs: readonly PaletteRunRecord[],
  run: PaletteRunRecord,
): readonly PaletteRunRecord[] => [...runs, run].slice(-PALETTE_RUNS_KEPT);

export const paletteHistoryOf = (
  runs: readonly PaletteRunRecord[],
): PaletteHistory => {
  const newestFirst = [...runs].sort((a, b) => b.at - a.at);
  const rows = new Map<string, number[]>();
  const picks = new Map<string, PalettePick>();
  for (const run of newestFirst) {
    const uses = rows.get(run.row) ?? [];
    uses.push(run.at);
    rows.set(run.row, uses);
    const query = paletteQueryKey(run.query);
    if (query.length > 0 && !picks.has(query))
      picks.set(query, { query, row: run.row, at: run.at });
  }
  return {
    rows: [...rows].map(([row, uses]) => ({ row, uses })),
    picks: [...picks.values()],
  };
};

const paletteRow = refined(text, (row) =>
  row.length > 0 && row.length <= PALETTE_HISTORY_BOUNDS.row
    ? null
    : `a ⌘K run names its row in 1 to ${PALETTE_HISTORY_BOUNDS.row} characters`,
);

const paletteQuery = refined(text, (query) =>
  query.length <= PALETTE_HISTORY_BOUNDS.query
    ? null
    : `a ⌘K run keeps its query in at most ${PALETTE_HISTORY_BOUNDS.query} characters`,
);

export const paletteRun: Shaped<PaletteRun> = struct<PaletteRun>({
  row: paletteRow,
  query: paletteQuery,
});

export const paletteRunRecord: Shaped<PaletteRunRecord> =
  struct<PaletteRunRecord>({ row: paletteRow, query: paletteQuery, at: whole });

export const paletteRuns: Shaped<readonly PaletteRunRecord[]> = refined(
  list(paletteRunRecord),
  (runs) =>
    runs.length <= PALETTE_HISTORY_BOUNDS.runs
      ? null
      : `the ⌘K history keeps at most ${PALETTE_HISTORY_BOUNDS.runs} runs`,
);

export const paletteHistory: Shaped<PaletteHistory> = struct<PaletteHistory>({
  rows: list(struct<PaletteRowUse>({ row: paletteRow, uses: list(whole) })),
  picks: list(
    struct<PalettePick>({ query: paletteQuery, row: paletteRow, at: whole }),
  ),
});
