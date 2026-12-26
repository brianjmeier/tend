import { Database as Sqlite } from "bun:sqlite";
import {
  chmodSync,
  closeSync,
  existsSync,
  fsyncSync,
  mkdirSync,
  openSync,
  writeFileSync,
} from "node:fs";
import { dirname } from "node:path";

import { DatabaseError, type Databases } from "./index";
import { sqliteDatabase } from "./sqlite";

const OWNER_ONLY = 0o600;

const privateFolderFor = (path: string): void => {
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
  chmodSync(dirname(path), 0o700);
};

export const realDatabases: Databases = {
  open: (path) => {
    if (!existsSync(path)) {
      privateFolderFor(path);
      writeFileSync(path, new Uint8Array(), { mode: OWNER_ONLY, flag: "wx" });
    }
    return sqliteDatabase(path, new Sqlite(path, { strict: true }), {
      landed: () => undefined,
      copy: (sqlite, to) => {
        if (existsSync(to))
          throw new DatabaseError(
            "other",
            to,
            "a copy goes where nothing is, and something is there",
          );
        privateFolderFor(to);
        sqlite.query("vacuum into ?").run(to);
        chmodSync(to, OWNER_ONLY);
        const written = openSync(to, "r");
        try {
          fsyncSync(written);
        } finally {
          closeSync(written);
        }
      },
    });
  },
};
