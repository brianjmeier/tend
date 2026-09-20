/** Copy-owned publication history; never part of a draft's captured source. */
import { Database } from "bun:sqlite"
import { mkdirSync } from "node:fs"
import { join } from "node:path"
import type { StationLoadInput, StationLoadReceipt } from "tend"

import type { DraftRow } from "./types"

export const MAXIMUM_PUBLICATION_ATTEMPTS = 128

export type PublicationAttempt = {
  readonly draft: Pick<DraftRow, "id" | "title" | "template" | "directory">
  readonly input: StationLoadInput
  readonly digest: string
  readonly receipt: StationLoadReceipt | null
  /** A rejection cannot establish whether the daemon admitted publication. */
  readonly failure: string | null
}

export const publicationHistory = (draftsRoot: string) => {
  const directory = join(draftsRoot, ".builder")
  const database = join(directory, "publications.sqlite")
  const ensureDirectory = () => mkdirSync(directory, { recursive: true, mode: 0o700 })
  const using = <T>(run: (db: Database) => T): T => {
    ensureDirectory()
    const db = new Database(database, { create: true })
    try {
      db.exec("PRAGMA synchronous = EXTRA")
      db.exec("CREATE TABLE IF NOT EXISTS attempts (request_id TEXT PRIMARY KEY, value TEXT NOT NULL)")
      db.exec("CREATE TABLE IF NOT EXISTS discarded (id TEXT PRIMARY KEY)")
      return run(db)
    } finally { db.close() }
  }
  const readAttempt = (db: Database, requestId: string): PublicationAttempt | null => {
    const row = db.query<{ value: string }, [string]>("SELECT value FROM attempts WHERE request_id = ?").get(requestId)
    return row === null ? null : JSON.parse(row.value) as PublicationAttempt
  }

  return {
    read: () => using(db => ({
      attempts: db.query<{ value: string }, []>("SELECT value FROM attempts ORDER BY rowid").all().map(row => JSON.parse(row.value) as PublicationAttempt),
      discarded: new Set(db.query<{ id: string }, []>("SELECT id FROM discarded").all().map(row => row.id)),
    })),
    begin: (attempt: PublicationAttempt) => using(db => db.transaction(() => {
      if (readAttempt(db, attempt.input.requestId) !== null) throw new Error("That publication request id is already in the builder's history.")
      const count = db.query<{ count: number }, []>("SELECT COUNT(*) AS count FROM attempts").get()!.count
      if (count >= MAXIMUM_PUBLICATION_ATTEMPTS) throw new Error(`The builder retains at most ${MAXIMUM_PUBLICATION_ATTEMPTS} publication attempts. No history was removed and no new request was sent.`)
      db.query("INSERT INTO attempts (request_id, value) VALUES (?, ?)").run(attempt.input.requestId, JSON.stringify(attempt))
    })()),
    settle: (requestId: string, outcome: { receipt: StationLoadReceipt } | { failure: string }): PublicationAttempt => using(db => db.transaction(() => {
      const current = readAttempt(db, requestId)
      if (current === null) throw new Error("The publication intent is missing; no outcome was saved.")
      const next = current.receipt !== null ? current : { ...current, ...outcome, ...("receipt" in outcome ? { failure: null } : {}) }
      db.query("UPDATE attempts SET value = ? WHERE request_id = ?").run(JSON.stringify(next), requestId)
      return next
    })()),
    discard: (id: string) => using(db => {
      const retained = db.query("SELECT 1 FROM attempts WHERE json_extract(value, '$.draft.id') = ? LIMIT 1").get(id)
      if (retained !== null) db.query("INSERT OR IGNORE INTO discarded (id) VALUES (?)").run(id)
    }),
    restore: (id: string) => using(db => { db.query("DELETE FROM discarded WHERE id = ?").run(id) }),
    /** JSON history commits separately before dispatch. This second database
     *  supplies exclusion only, released by process death as in delivery/state.ts. */
    async exclusive<T>(run: () => Promise<T>): Promise<T> {
      ensureDirectory()
      const lock = new Database(join(directory, "publication-lock.sqlite"), { create: true })
      try {
        try { lock.exec("BEGIN IMMEDIATE") }
        catch (error) {
          if ((error as { code?: string }).code === "SQLITE_BUSY") throw new Error("Another builder action owns publication recovery. Retry after it settles.")
          throw error
        }
        return await run()
      } finally { lock.close() }
    },
  }
}
