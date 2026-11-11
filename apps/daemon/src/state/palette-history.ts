import { readFile } from "node:fs/promises"

import {
  decodePaletteRunRecord,
  paletteHistoryOf,
  type PaletteHistory,
  type PaletteRunRecord,
} from "../../../../packages/protocol/src/palette-history"
import type { DaemonScope } from "../runtime/daemon-runtime"
import { createDurableDocument } from "./durable-document"
import { writeOwnerFile } from "./owner-file"

const VERSION = 1

export type PaletteHistoryFiles = {
  readonly read: (path: string) => Promise<string | null>
  readonly write: (path: string, text: string) => Promise<void>
}

export const nodePaletteHistoryFiles: PaletteHistoryFiles = {
  read: (path) => readFile(path, "utf8").catch((error: NodeJS.ErrnoException) => {
    if (error.code === "ENOENT") return null
    throw error
  }),
  write: (path, text) => writeOwnerFile(path, text, 0o600),
}

export type PaletteHistoryStore = {
  readonly read: () => PaletteHistory
  readonly record: (row: string, query: string) => Promise<void>
  readonly close: () => Promise<void>
}

type Runs = readonly PaletteRunRecord[]

class PaletteHistoryUnreadable extends Error {}

const refuseAt = (path: string) => (detail: string): never => {
  throw new PaletteHistoryUnreadable(`The ⌘K history at ${path} does not read: ${detail}`)
}

const decodeRuns = (text: string, path: string): Runs => {
  const refuse = refuseAt(path)
  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch {
    return refuse("it is not JSON.")
  }
  if (typeof raw !== "object" || raw === null || (raw as { version?: unknown }).version !== VERSION) return refuse(`it is not version ${VERSION}.`)
  const runs = (raw as { runs?: unknown }).runs
  if (!Array.isArray(runs)) return refuse("it holds no runs.")
  return runs.map((run) => decodePaletteRunRecord(run, refuse))
}

const encodeRuns = (runs: Runs): string => `${JSON.stringify({ version: VERSION, runs })}\n`

export const openPaletteHistory = async (options: {
  readonly path: string
  readonly files: PaletteHistoryFiles
  readonly scope: DaemonScope
  readonly clock: { readonly now: () => number }
  readonly limit: number
}): Promise<PaletteHistoryStore> => {
  const { path, files, clock, limit } = options
  let unreadable: string | null = null
  let initial: Runs = []
  const text = await files.read(path)
  if (text !== null) {
    try {
      initial = decodeRuns(text, path)
    } catch (error) {
      if (!(error instanceof PaletteHistoryUnreadable)) throw error
      unreadable = error.message
    }
  }
  const document = createDurableDocument<Runs>({ scope: options.scope, initial, save: (next) => files.write(path, encodeRuns(next)) })
  const readable = (): void => {
    if (unreadable !== null) throw new Error(`${unreadable} Move it aside to start over; Tend leaves it as it is.`)
  }
  return {
    read: () => {
      readable()
      return paletteHistoryOf(document.current())
    },
    record: async (row, query) => {
      readable()
      await document.update((current) => [...current, { row, query, at: clock.now() }].slice(-limit))
    },
    close: () => document.close(),
  }
}
