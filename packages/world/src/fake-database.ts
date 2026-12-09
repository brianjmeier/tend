import { Database as Sqlite } from "bun:sqlite"

import type { Databases } from "./index"
import { sqliteDatabase } from "./sqlite"

export type HeldBytes = {
  peek(path: string): Uint8Array | null
  place(path: string, bytes: Uint8Array): void
}

const opened = (bytes: Uint8Array | null): Sqlite => (bytes === null || bytes.length === 0 ? new Sqlite(":memory:", { strict: true }) : Sqlite.deserialize(bytes, { strict: true }))

export const memDatabases = (held: HeldBytes): Databases => ({
  open: (path) => {
    const sqlite = opened(held.peek(path))
    if (held.peek(path) === null) held.place(path, sqlite.serialize())
    return sqliteDatabase(path, sqlite, {
      landed: (landed) => held.place(path, landed.serialize()),
      copy: (copied, to) => held.place(to, copied.serialize()),
    })
  },
})
