
import { boundedLine, isRecord } from "./lib/decode"
import { loadDurableFile, saveDurableFile } from "./lib/durable-file"

export type Filing = { key: string; asker: string; isWithdrawn: boolean }
export const FILED_AT_MOST = 1_000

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
