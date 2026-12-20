import {
  Database as Sqlite,
  SQLiteError,
  type SQLQueryBindings,
} from "bun:sqlite";

import {
  DatabaseError,
  type Database,
  type SqlRow,
  type SqlStatement,
} from "./index";

const UNREADABLE: ReadonlySet<string> = new Set([
  "SQLITE_NOTADB",
  "SQLITE_CORRUPT",
]);

const named = (path: string, error: unknown): unknown =>
  error instanceof SQLiteError
    ? new DatabaseError(
        UNREADABLE.has(error.code ?? "") ? "unreadable" : "other",
        path,
        error.message,
      )
    : error;

const bindings = (statement: SqlStatement): SQLQueryBindings[] =>
  statement.parameters as SQLQueryBindings[];

export type Landing = {
  landed(sqlite: Sqlite): void;
  copy(sqlite: Sqlite, to: string): void;
};

export const sqliteDatabase = (
  path: string,
  sqlite: Sqlite,
  landing: Landing,
): Database => {
  const guarded = <T>(work: () => T): T => {
    try {
      return work();
    } catch (error) {
      throw named(path, error);
    }
  };
  const runAtomically = sqlite.transaction((work: () => void) => {
    work();
  });
  return {
    rows: (statement) =>
      guarded(
        () =>
          sqlite.query(statement.sql).all(...bindings(statement)) as SqlRow[],
      ),
    run: (statement) =>
      guarded(() => {
        sqlite.query(statement.sql).run(...bindings(statement));
        if (!sqlite.inTransaction) landing.landed(sqlite);
      }),
    atomically: (work) =>
      guarded(() => {
        runAtomically(work);
        landing.landed(sqlite);
      }),
    copyTo: (to) => guarded(() => landing.copy(sqlite, to)),
    close: () => sqlite.close(),
  };
};
