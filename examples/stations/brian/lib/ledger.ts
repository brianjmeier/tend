// ledger.ts — the agents' landings and holds, one line each, appended to a file per station under the state root (`$XDG_STATE_HOME/tend/ledger/<station>.jsonl`) and read back for the retrospective. Imports lib/lanes/memory (the record's shape), lib/private-state (the root). Reaches node: never import from a view bundle.

import { appendFile, mkdir, readFile } from "node:fs/promises"
import { dirname } from "node:path"

import type { LedgerRecord } from "./lanes/memory"
import { isMissing, stateRoot } from "./private-state"

export type { LedgerRecord, LedgerSubject } from "./lanes/memory"

export const ledgerPath = (environment: Readonly<Record<string, string | undefined>>, station: string): string => stateRoot(environment, "ledger", `${station}.jsonl`)

const encodeRecord = (record: LedgerRecord): string => `${JSON.stringify(record)}\n`

/** Every record on the file, in the order written; a blank line is nothing. */
export const decodeLedger = (text: string): LedgerRecord[] =>
  text.split("\n").filter((line) => line.trim() !== "").map((line) => JSON.parse(line) as LedgerRecord)

/** One record more, at the end: the file is never rewritten, so two stations and a crash between them lose nothing already written. */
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

/** The records of these stations since a moment, oldest first; a station that never landed anything reads as none. */
export const readLedger = async (stations: readonly string[], since: number, environment: Readonly<Record<string, string | undefined>> = process.env): Promise<LedgerRecord[]> => {
  const files = await Promise.all(stations.map((station) => readOne(ledgerPath(environment, station))))
  return files.flat().filter((record) => record.at >= since).sort((a, b) => a.at - b.at)
}
