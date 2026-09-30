// filed.ts — the tickets Backlog filed on another station's ask (`file-ticket`, `file-and-spec`), each with the station that asked and whether it was since withdrawn: the record that makes `withdraw-ticket` an `if` — Backlog takes back only a ticket this file says it filed for the asker. One durable file beside the memories, the newest FILED_AT_MOST kept. Imports lib/decode, lib/durable-file.

import { boundedLine, isRecord } from "./lib/decode"
import { loadDurableFile, saveDurableFile } from "./lib/durable-file"

export type Filing = { key: string; asker: string; isWithdrawn: boolean }
export const FILED_AT_MOST = 1_000

/** What a key Backlog never filed reads as: filed for no one. */
export const NO_FILING: Filing = { key: "", asker: "", isWithdrawn: false }

const isFiling = (value: unknown): value is Filing =>
  isRecord(value) && boundedLine(value.key, 64) && boundedLine(value.asker, 200) && typeof value.isWithdrawn === "boolean"

const decodeFiled = (value: unknown): Filing[] => {
  if (!isRecord(value) || !Array.isArray(value.filed) || !value.filed.every(isFiling)) throw new Error("Not Backlog's filed tickets.")
  return value.filed.map(({ key, asker, isWithdrawn }) => ({ key, asker, isWithdrawn }))
}

export type FiledRecord = ReturnType<typeof filedRecord>

export const filedRecord = (path: string) => {
  const load = async (): Promise<Filing[]> => {
    const loaded = await loadDurableFile(path, { decode: decodeFiled, missing: () => [] })
    if (!loaded.ok) throw new Error("Backlog cannot read which tickets it filed for other stations.")
    return loaded.value
  }
  const save = (filings: Filing[]) => saveDurableFile(path, { filed: filings.slice(-FILED_AT_MOST) })
  return {
    file: async (key: string, asker: string) => save([...(await load()).filter((filing) => filing.key !== key), { key, asker, isWithdrawn: false }]),
    filingOf: async (key: string): Promise<Filing> => (await load()).find((filing) => filing.key === key) ?? NO_FILING,
    withdraw: async (key: string) => save((await load()).map((filing) => (filing.key === key ? { ...filing, isWithdrawn: true } : filing))),
  }
}
