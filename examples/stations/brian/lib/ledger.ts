
import { appendFile, mkdir, readFile } from "node:fs/promises"
import { dirname } from "node:path"

import { ledgerIdentityOf, type LedgerRecord } from "./lanes/memory"
import { isMissing, stateRoot } from "./private-state"

export type { LedgerRecord, LedgerSubject } from "./lanes/memory"

export const ledgerPath = (environment: Readonly<Record<string, string | undefined>>, station: string): string => stateRoot(environment, "ledger", `${station}.jsonl`)

const encodeRecord = (record: LedgerRecord): string => `${JSON.stringify(record)}\n`

export const decodeLedger = (text: string): LedgerRecord[] =>
  text.split("\n").filter((line) => line.trim() !== "").map((line) => JSON.parse(line) as LedgerRecord)

export const appendLedger = async (path: string, record: LedgerRecord): Promise<void> => {
  await mkdir(dirname(path), { recursive: true })
  await appendFile(path, encodeRecord(record), "utf8")
}

const readOne = async (path: string): Promise<LedgerRecord[]> => {
  try { return decodeLedger(await readFile(path, "utf8")) }
  catch (error) {
    if (isMissing(error)) return []
    throw error
  }
}

export const readLedger = async (stations: readonly string[], since: number, environment: Readonly<Record<string, string | undefined>>): Promise<LedgerRecord[]> => {
  const files = await Promise.all(stations.map((station) => readOne(ledgerPath(environment, station))))
  const recent = files.flat().filter((record) => record.at >= since)
  return [...new Map(recent.map((record) => [ledgerIdentityOf(record), record])).values()].sort((a, b) => a.at - b.at)
}
