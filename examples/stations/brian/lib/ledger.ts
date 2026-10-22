
import { appendFile, mkdir, readFile } from "node:fs/promises"
import { dirname } from "node:path"

import type { LedgerRecord } from "./lanes/memory"
import { isMissing, stateRoot } from "./private-state"

export type { LedgerRecord, LedgerSubject } from "./lanes/memory"

export const ledgerPath = (environment: Readonly<Record<string, string | undefined>>, station: string): string => stateRoot(environment, "ledger", `${station}.jsonl`)

const encodeRecord = (record: LedgerRecord): string => `${JSON.stringify(record)}\n`

const identityOf = (record: LedgerRecord): string => JSON.stringify([record.at, record.station, record.lane, record.subject.id, record.stamp, record.session])

export const decodeLedger = (text: string): LedgerRecord[] => {
  const records = text.split("\n").filter((line) => line.trim() !== "").map((line) => JSON.parse(line) as LedgerRecord)
  return [...new Map(records.map((record) => [identityOf(record), record])).values()]
}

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
  return files.flat().filter((record) => record.at >= since).sort((a, b) => a.at - b.at)
}
