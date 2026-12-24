import { describe, expect, test } from "bun:test";

import { fakeWorld, FAKE_START } from "../../../../packages/world/src/fake";
import type { Database } from "../../../../packages/world/src/index";
import { readiedThrough, type Step } from "./store";

const PATH = "/home/someone/tend/state/state.db";

const VERSION = { sql: "pragma user_version", parameters: [] };

const versionOf = (database: Database): unknown =>
  database.rows(VERSION)[0]?.["user_version"];

const PART = {
  sql: "insert into part (key, value) values (?, ?)",
  parameters: ["notes/a", "1"],
};

const STEPPED = {
  sql: "select word from stepped order by rowid",
  parameters: [],
};

const stepNamed =
  (word: string): Step =>
  (database) => {
    database.run({
      sql: "create table if not exists stepped (word text)",
      parameters: [],
    });
    database.run({
      sql: "insert into stepped (word) values (?)",
      parameters: [word],
    });
  };

const STEPS: readonly Step[] = [
  stepNamed("1 to 2"),
  stepNamed("2 to 3"),
  stepNamed("3 to 4"),
];

const atVersion = (version: number): Database => {
  const database = fakeWorld(FAKE_START).world.databases.open(PATH);
  readiedThrough(STEPS.slice(0, version - 1), () => {})(database);
  database.run(PART);
  return database;
};

describe("the state database's numbered steps", () => {
  test("a database at each older version reaches the newest, every missing step applied once and in order", () => {
    const reached = [1, 2, 3, 4].map((version) => {
      const database = atVersion(version);
      const readied = readiedThrough(STEPS, () => {})(database);
      const once = readiedThrough(STEPS, () => {})(database);
      return {
        version: versionOf(database),
        steps: database.rows(STEPPED).map((row) => row["word"]),
        parts: readied.kind === "stored" ? readied.stored.parts : readied,
        again: once.kind,
      };
    });
    const parts = [{ key: "notes/a", value: "1" }];
    expect(reached).toEqual([
      {
        version: 4,
        steps: ["1 to 2", "2 to 3", "3 to 4"],
        parts,
        again: "stored",
      },
      {
        version: 4,
        steps: ["1 to 2", "2 to 3", "3 to 4"],
        parts,
        again: "stored",
      },
      {
        version: 4,
        steps: ["1 to 2", "2 to 3", "3 to 4"],
        parts,
        again: "stored",
      },
      {
        version: 4,
        steps: ["1 to 2", "2 to 3", "3 to 4"],
        parts,
        again: "stored",
      },
    ]);
  });

  test("a new database starts at the first version and climbs every step", () => {
    const database = fakeWorld(FAKE_START).world.databases.open(PATH);
    readiedThrough(STEPS, () => {})(database);
    expect([
      versionOf(database),
      database.rows(STEPPED).map((row) => row["word"]),
    ]).toEqual([4, ["1 to 2", "2 to 3", "3 to 4"]]);
  });

  test("a step that fails leaves the database as it was, and opening it is refused in words that name the step", () => {
    const database = atVersion(2);
    const failing = [
      ...STEPS.slice(0, 2),
      () => {
        throw new Error("the disk is full");
      },
    ];
    expect(() => readiedThrough(failing, () => {})(database)).toThrow(
      new Error(
        "the state database could not be brought from state version 2 to 4: its step from 3 to 4 failed: the disk is full",
      ),
    );
    expect([
      versionOf(database),
      database.rows(STEPPED).map((row) => row["word"]),
    ]).toEqual([2, ["1 to 2"]]);
  });

  test("a database newer than every step is refused as newer, and no step runs", () => {
    const database = atVersion(4);
    expect(readiedThrough(STEPS.slice(0, 1), () => {})(database)).toEqual({
      kind: "newer",
      version: 4,
    });
    expect(database.rows(STEPPED).length).toBe(3);
  });
});
