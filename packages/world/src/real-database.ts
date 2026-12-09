import { Database as Sqlite } from "bun:sqlite"
import { chmodSync, rmSync, statSync } from "node:fs"

import { DatabaseError, type Databases } from "./index"
import { sqliteDatabase } from "./sqlite"

const OWNER_ONLY = 0o600

const clearedFor = (to: string): void => {
  const found = statSync(to, { throwIfNoEntry: false })
  if (found === undefined) return
  if (found.size > 0) throw new DatabaseError("other", to, "a copy goes over an empty file or none, and this one holds bytes")
  rmSync(to)
}

export const realDatabases: Databases = {
  open: (path) =>
    sqliteDatabase(path, new Sqlite(path, { create: true, strict: true }), {
      landed: () => undefined,
      copy: (sqlite, to) => {
        clearedFor(to)
        sqlite.query("vacuum into ?").run(to)
        chmodSync(to, OWNER_ONLY)
      },
    }),
}
