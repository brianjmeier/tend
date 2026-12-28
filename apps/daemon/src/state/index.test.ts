import { describe, expect, spyOn, test } from "bun:test";

import { BuildId, type Json } from "../../../../packages/protocol/src/index";
import {
  FAKE_START,
  fakeWorld,
  type FakeWorld,
} from "../../../../packages/world/src/fake";
import {
  DatabaseError,
  type Database,
  type Databases,
  type Files,
} from "../../../../packages/world/src/index";
import { diagnostics } from "../diagnostics/index";
import {
  beforeSlotOf,
  directKeysUnder,
  fellBackWords,
  importedWords,
  keysWithPrefix,
  namedLandings,
  openBuildWriter,
  openBuildWriterThrough,
  openLinkedWriter,
  openWriter,
  parsePartKey,
  dataBuild,
  readState,
  sectionVersion,
  type Change,
  type Doc,
  type FellBack,
  type Opened,
  type PartKey,
  type Writer,
} from "./index";
import { WAL_KEPT_BYTES, type Step } from "./store";
import { oldDocument } from "../test-support/old-state";

const DIR = "/home/someone/tend/state";
const DB = `${DIR}/state.db`;
const STAMP = "aside-2026-01-05T09-00-00.000Z";

const A = BuildId.spelled("0.1.0+aaaaaaa");
const B = BuildId.spelled("0.1.1+bbbbbbb");
const C = BuildId.spelled("0.1.2+ccccccc");

const key = (text: string): PartKey => {
  const parsed = parsePartKey(text);
  if (typeof parsed !== "string") throw new Error(`${text} is not a part key`);
  return parsed;
};

const put = (entries: readonly (readonly [string, Json | null])[]): Change =>
  new Map(entries.map(([text, value]) => [key(text), value]));

type Failing = { readonly databases: Databases; failNextLanding(): void };

const failing = (inner: Databases): Failing => {
  let fails = false;
  return {
    failNextLanding: () => {
      fails = true;
    },
    databases: {
      open: (path) => {
        const database = inner.open(path);
        return {
          ...database,
          atomically: (work) => {
            if (!fails) return database.atomically(work);
            fails = false;
            database.atomically(() => {
              work();
              throw new DatabaseError("other", path, "the disk is full");
            });
          },
        };
      },
    },
  };
};

type Place = {
  readonly files: Files;
  readonly clock: FakeWorld["clock"];
  readonly databases: Databases;
};

type Bench = {
  readonly fake: FakeWorld;
  readonly disk: Failing;
  readonly place: Place;
};

const bench = (): Bench => {
  const fake = fakeWorld(FAKE_START);
  const disk = failing(fake.world.databases);
  return {
    fake,
    disk,
    place: { files: fake.files, clock: fake.clock, databases: disk.databases },
  };
};

type Open = Extract<Opened, { readonly kind: "opened" }>;

const openedOf = (answer: Opened): Open => {
  if (answer.kind !== "opened")
    throw new Error(`the state folder did not open: ${JSON.stringify(answer)}`);
  return answer;
};

const opened = async (place: Place, holder: string): Promise<Open> =>
  openedOf(await openWriter(place, DIR, holder));

const asBuild = async (place: Place, build: BuildId): Promise<Open> =>
  openedOf(await openBuildWriter(place, DIR, `build ${build}`, build));

const partsOf = (doc: Doc): Record<string, Json | null> =>
  Object.fromEntries(doc.keys().map((at) => [at, doc.part(at)]));

const reopened = async (place: Place): Promise<Doc> => {
  const { writer } = await opened(place, "the reader");
  const doc = writer.doc();
  await writer.close();
  return doc;
};

const committed = async (
  writer: Writer,
  changes: readonly (readonly (readonly [string, Json | null])[])[],
): Promise<void> => {
  for (const change of changes) await writer.commit(() => put(change));
};

const writtenBy = async (
  place: Place,
  build: BuildId,
  values: readonly number[],
): Promise<void> => {
  const { writer } = await asBuild(place, build);
  await committed(
    writer,
    values.map((value) => [
      ["notes/a", value],
      [`notes/by-${value}`, value],
    ]),
  );
  await writer.close();
};

const keptAs = async (
  place: Place,
  build: BuildId,
  value: number,
): Promise<void> => {
  const answer = openedOf(
    await openBuildWriter(
      place,
      beforeSlotOf(DIR, build),
      `the keeper of ${build}`,
      build,
    ),
  );
  await answer.writer.commit(() => put([["notes/a", value]]));
  await answer.writer.close();
};

const named = async (files: Files, under: string): Promise<readonly string[]> =>
  (await files.list(under)).map((path) => path.slice(under.length + 1));

const bytesOf = (text: string): Uint8Array => new TextEncoder().encode(text);

describe("part keys", () => {
  test("lower-case segments joined by a slash are keys, however long; anything a path could misread is refused", () => {
    expect(parsePartKey("tendies/t-builder/brief")).toBe(
      key("tendies/t-builder/brief"),
    );
    expect(parsePartKey(`starts/${"x".repeat(4096)}`)).toBe(
      key(`starts/${"x".repeat(4096)}`),
    );
    for (const text of [
      "",
      "Upper",
      "a//b",
      "/a",
      "a/",
      "a/../b",
      "..",
      ".hidden",
      "a b",
      "a\\b",
    ]) {
      expect(parsePartKey(text)).toEqual({
        kind: "refused",
        name: "part key",
        text,
      });
    }
  });
});

describe("the state writer", () => {
  test("a committed change is read back by the next writer on the same folder, same parts and revision", async () => {
    const { place } = bench();
    const { writer } = await opened(place, "daemon 1");
    const landed = await writer.commit(() =>
      put([
        ["gardens/home", { name: "Home" }],
        ["tendies/t-1", [1, "two", null, true]],
      ]),
    );
    await writer.close();

    const read = await reopened(place);
    expect([read.revision, landed.revision]).toEqual([1, 1]);
    expect(partsOf(read)).toEqual({
      "gardens/home": { name: "Home" },
      "tendies/t-1": [1, "two", null, true],
    });
  });

  test("commits asked in one turn land in one transaction, in call order, each seeing the last, and watch hears the landing once", async () => {
    const { place } = bench();
    const { writer } = await opened(place, "daemon 1");
    const heard: number[] = [];
    const stopped: number[] = [];
    const stop = new AbortController();
    writer.watch(
      (doc) => heard.push(doc.revision),
      new AbortController().signal,
    );
    writer.watch((doc) => stopped.push(doc.revision), stop.signal);
    const count = (doc: Doc): number =>
      (doc.part(key("count")) as number | null) ?? 0;
    const seen: number[] = [];
    const bump = (doc: Doc): Change => {
      seen.push(count(doc));
      return put([["count", count(doc) + 1]]);
    };
    const first = writer.commit(bump);
    const second = writer.commit(bump);
    stop.abort();
    const third = writer.commit(bump);
    const docs = await Promise.all([first, second, third]);

    expect(seen).toEqual([0, 1, 2]);
    expect(docs.map((doc) => [doc.revision, count(doc)])).toEqual([
      [1, 3],
      [1, 3],
      [1, 3],
    ]);
    expect(count(writer.doc())).toBe(3);
    expect([heard, stopped]).toEqual([[1], []]);
    await writer.close();
  });

  test("commits awaited one at a time each land their own revision", async () => {
    const { place } = bench();
    const { writer } = await opened(place, "daemon 1");
    const revisions: number[] = [];
    for (const value of [1, 2, 3])
      revisions.push(
        (await writer.commit(() => put([["notes/a", value]]))).revision,
      );
    expect(revisions).toEqual([1, 2, 3]);
    await writer.close();
  });

  test("inside a change, the writer's doc already holds the changes asked before it in the same landing", async () => {
    const { place } = bench();
    const { writer } = await opened(place, "daemon 1");
    const seen: (Json | null)[] = [];
    const first = writer.commit(() => put([["notes/a", "first"]]));
    const second = writer.commit(() => {
      seen.push(writer.doc().part(key("notes/a")));
      return put([["notes/b", "second"]]);
    });
    await Promise.all([first, second]);
    expect(seen).toEqual(["first"]);
    await writer.close();
  });

  test("a change that is empty, or that sets what is there, keeps the revision and wakes no watcher", async () => {
    const { place } = bench();
    const { writer } = await opened(place, "daemon 1");
    await writer.commit(() => put([["notes/a", 1]]));
    const heard: number[] = [];
    writer.watch(
      (doc) => heard.push(doc.revision),
      new AbortController().signal,
    );

    const revisions = [
      (await writer.commit(() => new Map())).revision,
      (
        await writer.commit(() =>
          put([
            ["notes/a", 1],
            ["notes/never", null],
          ]),
        )
      ).revision,
    ];
    await writer.close();
    expect([revisions, heard, (await reopened(place)).revision]).toEqual([
      [1, 1],
      [],
      1,
    ]);
  });

  test("a part added and removed in one landing is not there after it", async () => {
    const { place } = bench();
    const { writer } = await opened(place, "daemon 1");
    const added = writer.commit(() =>
      put([
        ["notes/passing", 1],
        ["notes/kept", 1],
      ]),
    );
    const removed = writer.commit(() => put([["notes/passing", null]]));
    await Promise.all([added, removed]);
    await writer.close();
    expect(partsOf(await reopened(place))).toEqual({ "notes/kept": 1 });
  });

  test("a removed part is gone from the next revision", async () => {
    const { place } = bench();
    const { writer } = await opened(place, "daemon 1");
    await committed(writer, [
      [
        ["notes/a", 1],
        ["notes/b", 2],
      ],
      [["notes/a", null]],
    ]);
    await writer.close();

    expect(partsOf(await reopened(place))).toEqual({ "notes/b": 2 });
  });

  test("a change that throws refuses its own commit only; the others in its landing land", async () => {
    const { place } = bench();
    const { writer } = await opened(place, "daemon 1");
    const first = writer.commit(() => put([["notes/a", 1]]));
    const refused = writer.commit(() => {
      throw new Error("not this one");
    });
    const third = writer.commit(() => put([["notes/b", 1]]));
    const settled = await Promise.allSettled([first, refused, third]);
    expect(settled.map((one) => one.status)).toEqual([
      "fulfilled",
      "rejected",
      "fulfilled",
    ]);
    expect(partsOf(writer.doc())).toEqual({ "notes/a": 1, "notes/b": 1 });
    await writer.close();
  });

  test("a landing the disk refuses refuses its commits and leaves the last complete revision, in memory and on disk", async () => {
    const { place, disk } = bench();
    const { writer } = await opened(place, "daemon 1");
    await writer.commit(() =>
      put([
        ["notes/a", 1],
        ["notes/b", 1],
      ]),
    );
    disk.failNextLanding();

    await expect(
      writer.commit(() =>
        put([
          ["notes/a", 2],
          ["notes/b", 2],
        ]),
      ),
    ).rejects.toThrow("the disk is full");
    expect([writer.doc().revision, partsOf(writer.doc())]).toEqual([
      1,
      { "notes/a": 1, "notes/b": 1 },
    ]);
    expect((await writer.commit(() => put([["notes/c", 3]]))).revision).toBe(2);
    await writer.close();

    const read = await reopened(place);
    expect([read.revision, partsOf(read)]).toEqual([
      2,
      { "notes/a": 1, "notes/b": 1, "notes/c": 3 },
    ]);
  });

  test("a change that throws part way leaves none of its parts, and the others in its landing land", async () => {
    const { place } = bench();
    const { writer } = await opened(place, "daemon 1");
    const first = writer.commit(() => put([["notes/a", 1]]));
    const half = writer.commit(() =>
      put([
        ["notes/b", 1],
        ["notes/c", 10n as never],
      ]),
    );
    const settled = await Promise.allSettled([first, half]);
    expect([settled.map((one) => one.status), partsOf(writer.doc())]).toEqual([
      ["fulfilled", "rejected"],
      { "notes/a": 1 },
    ]);
    await writer.close();
    expect(partsOf(await reopened(place))).toEqual({ "notes/a": 1 });
  });

  test("a watcher that throws refuses the commits of the landing it heard; every watcher still hears it, and the writer goes on", async () => {
    const { place } = bench();
    const { writer } = await opened(place, "daemon 1");
    const life = new AbortController();
    const heard: number[] = [];
    writer.watch(() => {
      throw new Error("the watcher broke");
    }, life.signal);
    writer.watch((doc) => {
      heard.push(doc.revision);
    }, life.signal);
    const landing = await Promise.allSettled([
      writer.commit(() => put([["notes/a", 1]])),
    ]);
    life.abort();
    await writer.commit(() => put([["notes/b", 2]]));
    expect([landing.map((one) => one.status), heard]).toEqual([
      ["rejected"],
      [1],
    ]);
    await writer.close();
    expect(partsOf(await reopened(place))).toEqual({
      "notes/a": 1,
      "notes/b": 2,
    });
  });

  test("a database made new is in its folder's listing before the writer answers, so a power cut keeps what landed", async () => {
    const { place, fake } = bench();
    const { writer } = await opened(place, "daemon 1");
    await writer.commit(() => put([["notes/a", 1]]));
    await writer.close();
    fake.files.cut();
    expect(partsOf(await reopened(place))).toEqual({ "notes/a": 1 });
  });

  test("a writer that let go refuses later commits", async () => {
    const { place } = bench();
    const { writer } = await opened(place, "daemon 1");
    await writer.close();
    await expect(writer.commit(() => put([["notes/a", 1]]))).rejects.toThrow(
      "let go",
    );
  });

  test("commits asked before the writer let go are written, though it lets go before their turn comes", async () => {
    const { place } = bench();
    const { writer } = await opened(place, "daemon 1");
    const first = writer.commit(() => put([["notes/a", 1]]));
    const second = writer.commit(() => put([["notes/b", 1]]));
    const closed = writer.close();

    expect(
      (await Promise.allSettled([first, second, closed])).map(
        (one) => one.status,
      ),
    ).toEqual(["fulfilled", "fulfilled", "fulfilled"]);
    expect(partsOf(await reopened(place))).toEqual({
      "notes/a": 1,
      "notes/b": 1,
    });
    await expect(writer.commit(() => put([["notes/c", 1]]))).rejects.toThrow(
      "let go",
    );
  });

  test("the first request for shared keys reads the requesting revision's map", async () => {
    const { place } = bench();
    const { writer } = await opened(place, "daemon 1");
    const first = await writer.commit(() => put([["notes/a", 1]]));
    const replacement = put([["notes/a", 2]]);
    const second = await writer.commit(() => replacement);
    await writer.close();

    // A shared listing that reads the first map keeps every replaced value alive.
    using reads = spyOn(Map.prototype, "keys");
    const keys = second.keys();
    expect(first.keys()).toBe(keys);
    expect(reads.mock.contexts).toEqual([replacement]);
    expect(first.part(key("notes/a"))).toBe(1);
    expect(second.part(key("notes/a"))).toBe(2);
  });

  test("a landing that changes only values hands on the same sorted key list, and one that adds or removes keys lists them in order", async () => {
    const { place } = bench();
    const { writer } = await opened(place, "daemon 1");
    await committed(writer, [
      [
        ["notes/m", 1],
        ["notes/c", 1],
        ["notes/x", 1],
      ],
    ]);
    const first = writer.doc().keys();
    await committed(writer, [
      [
        ["notes/m", 2],
        ["notes/c", 3],
      ],
    ]);
    const valuesOnly = writer.doc().keys();
    await committed(writer, [
      [
        ["notes/a", 1],
        ["notes/n", 1],
        ["notes/z", 1],
        ["notes/x", null],
      ],
    ]);
    const merged = writer.doc().keys();
    await committed(writer, [[["notes/b", 1]], [["notes/m", null]]]);
    const unasked = writer.doc().keys();
    expect([valuesOnly === first, first, merged, unasked]).toEqual([
      true,
      ["notes/c", "notes/m", "notes/x"].map(key),
      ["notes/a", "notes/c", "notes/m", "notes/n", "notes/z"].map(key),
      ["notes/a", "notes/b", "notes/c", "notes/n", "notes/z"].map(key),
    ]);
    await writer.close();
  });

  test("the database cuts its journal back to WAL_KEPT_BYTES after a checkpoint", async () => {
    const fake = fakeWorld(FAKE_START);
    const databases: Database[] = [];
    const kept: Databases = {
      open: (path) => {
        const database = fake.world.databases.open(path);
        databases.push(database);
        return database;
      },
    };
    const { writer } = await opened(
      { files: fake.files, clock: fake.clock, databases: kept },
      "daemon 1",
    );
    expect(
      databases
        .at(-1)
        ?.rows({ sql: "pragma journal_size_limit", parameters: [] }),
    ).toEqual([{ journal_size_limit: WAL_KEPT_BYTES }]);
    await writer.close();
  });

  test("a landing that blocks the main thread is named in the diagnostics as the state landing, with its time", async () => {
    const fake = fakeWorld(FAKE_START);
    const lines: string[] = [];
    const watch = diagnostics({
      clock: fake.clock,
      gauges: fake.gauges,
      write: (line) => {
        lines.push(line);
      },
    });
    let slowMs = 0;
    const slow: Databases = {
      open: (path) => {
        const database = fake.world.databases.open(path);
        return {
          ...database,
          atomically: (work) => {
            database.atomically(work);
            fake.clock.hold(slowMs);
          },
        };
      },
    };
    const { writer } = await opened(
      {
        files: fake.files,
        clock: fake.clock,
        databases: namedLandings(slow, watch.held),
      },
      "daemon 1",
    );
    watch.watch(new AbortController().signal);
    slowMs = 1_500;
    await writer.commit(() => put([["notes/a", 1]]));
    fake.clock.advance(0);
    expect(lines).toEqual([
      "the main thread was blocked for 1250 ms while the state landing (1500 ms) ran; garbage collection freed 0 MB meanwhile",
    ]);
    await writer.close();
  });
});

describe("one writer per folder", () => {
  test("a second open while one writer holds the folder answers held, naming the holder; after close it opens", async () => {
    const { place } = bench();
    const { writer } = await opened(place, "daemon 41 since 09:00");

    expect(await openWriter(place, DIR, "daemon 42")).toEqual({
      kind: "held",
      holder: "daemon 41 since 09:00",
    });
    await writer.close();

    const next = await openWriter(place, DIR, "daemon 42");
    expect(next.kind).toBe("opened");
    if (next.kind === "opened") await next.writer.close();
  });
});

describe("a database the writer cannot read", () => {
  test("bytes that are no database are set aside under a name that says when, and the writer opens on an empty document", async () => {
    const { place, fake } = bench();
    await fake.files.writePrivate(
      DB,
      bytesOf("these bytes were never a database, and no page of them reads"),
    );

    const { writer, fellBack } = await opened(place, "daemon 1");

    expect(fellBack).toEqual({
      lost: {
        kind: "unreadable",
        folder: `${DIR}/${STAMP}`,
        documents: ["state.db"],
      },
      started: { kind: "empty" },
    });
    expect([writer.doc().revision, writer.doc().keys()]).toEqual([0, []]);
    expect(
      new TextDecoder().decode(
        await fake.files.read(`${DIR}/${STAMP}/state.db`),
      ),
    ).toStartWith("these bytes");
    await writer.close();
  });

  test("a second database set aside in the same instant gets its own folder", async () => {
    const { place, fake } = bench();
    await fake.files.writePrivate(
      DB,
      bytesOf("first, and never a database at all, not one page of it"),
    );
    await (await opened(place, "daemon 1")).writer.close();
    await fake.files.writePrivate(
      DB,
      bytesOf("second, and never a database at all, not one page of it"),
    );

    const again = await opened(place, "daemon 2");

    expect(again.fellBack?.lost).toEqual({
      kind: "unreadable",
      folder: `${DIR}/${STAMP}-2`,
      documents: ["state.db"],
    });
    await again.writer.close();
  });

  test("a part that is not JSON makes the database unreadable, not half read", async () => {
    const { place, fake } = bench();
    const { writer } = await opened(place, "daemon 1");
    await writer.commit(() => put([["notes/a", 1]]));
    await writer.close();
    const raw = fake.world.databases.open(DB);
    raw.run({
      sql: "update part set value = ? where key = ?",
      parameters: ["{ not json", "notes/a"],
    });
    raw.close();

    const again = await opened(place, "daemon 2");
    expect([again.fellBack?.lost.kind, again.writer.doc().keys()]).toEqual([
      "unreadable",
      [],
    ]);
    await again.writer.close();
  });

  test("a database that lost its document row is unreadable, not read as fresh", async () => {
    const { place, fake } = bench();
    const { writer } = await opened(place, "daemon 1");
    await writer.commit(() => put([["notes/a", 1]]));
    await writer.close();
    const raw = fake.world.databases.open(DB);
    raw.run({ sql: "delete from document", parameters: [] });
    raw.close();

    const again = await opened(place, "daemon 2");
    expect([again.fellBack?.lost.kind, again.writer.doc().keys()]).toEqual([
      "unreadable",
      [],
    ]);
    await again.writer.close();
  });

  test("when the database cannot be read and the copy kept before a newer build reads whole, that copy boots and its slot stays", async () => {
    const { place, fake } = bench();
    await writtenBy(place, A, [1, 2]);
    await writtenBy(place, B, [3, 4, 5, 6]);
    const slot = await fake.files.read(`${beforeSlotOf(DIR, A)}/state.db`);
    await fake.files.writePrivate(
      DB,
      bytesOf("these bytes were never a database, and no page of them reads"),
    );

    const answer = await asBuild(place, B);
    const aside: FellBack = {
      lost: {
        kind: "unreadable",
        folder: `${DIR}/${STAMP}`,
        documents: ["state.db"],
      },
      started: { kind: "before", build: A, slot: beforeSlotOf(DIR, A) },
    };
    expect([
      answer.fellBack,
      answer.kept,
      partsOf(answer.writer.doc()),
    ]).toEqual([
      aside,
      null,
      { "notes/a": 2, "notes/by-1": 1, "notes/by-2": 2 },
    ]);
    expect(fellBackWords(aside)).toBe(
      `Set aside the state that could not be read (state.db) in ${DIR}/${STAMP}, and started on the copy written by build ${A}, kept in ${beforeSlotOf(DIR, A)}, instead; everything done after that copy was made is gone.`,
    );
    await answer.writer.commit(() => put([["notes/a", 7]]));
    await answer.writer.close();
    expect(await fake.files.read(`${beforeSlotOf(DIR, A)}/state.db`)).toEqual(
      slot,
    );
    const again = await asBuild(place, B);
    expect([again.fellBack, partsOf(again.writer.doc())]).toEqual([
      null,
      { "notes/a": 7, "notes/by-1": 1, "notes/by-2": 2 },
    ]);
    await again.writer.close();
  });

  test("when the database and the kept copy both fail to read, the writer opens empty and says it set the state aside", async () => {
    const { place, fake } = bench();
    await writtenBy(place, A, [1]);
    await writtenBy(place, B, [2]);
    await fake.files.writePrivate(
      `${beforeSlotOf(DIR, A)}/state.db`,
      bytesOf("the kept copy, broken, and no page of it reads as a database"),
    );
    await fake.files.writePrivate(
      DB,
      bytesOf("these bytes were never a database, and no page of them reads"),
    );

    const answer = await asBuild(place, B);
    expect([
      answer.fellBack?.started,
      answer.writer.doc().revision,
      answer.writer.doc().keys(),
    ]).toEqual([{ kind: "empty" }, 0, []]);
    expect(fellBackWords(answer.fellBack!)).toBe(
      `Set aside the state that could not be read (state.db) in ${DIR}/${STAMP}, and started on an empty document instead, as no older copy could be read.`,
    );
    await answer.writer.close();
  });

  test("with the database missing, a kept copy is newer than the document before SQLite, so the copy boots and nothing is imported", async () => {
    const { place, fake } = bench();
    await keptAs(place, A, 1);
    await oldDocument(fake.files, DIR, "state.json", 7, null, [
      ["notes/old", 1],
    ]);

    const answer = await asBuild(place, B);
    expect([
      answer.fellBack?.started,
      answer.imported,
      partsOf(answer.writer.doc()),
    ]).toEqual([
      { kind: "before", build: A, slot: beforeSlotOf(DIR, A) },
      null,
      { "notes/a": 1 },
    ]);
    await answer.writer.close();
  });

  test("a database copied in from a kept copy is in its folder's listing before the writer answers, so a power cut keeps it", async () => {
    const { place, fake } = bench();
    await keptAs(place, A, 1);
    const first = await asBuild(place, B);
    await first.writer.close();
    fake.files.cut();

    const again = await asBuild(place, B);
    expect([again.fellBack, partsOf(again.writer.doc())]).toEqual([
      null,
      { "notes/a": 1 },
    ]);
    await again.writer.close();
  });

  test("with two kept copies whole, the copy of the newest build boots, though its name sorts last", async () => {
    const { place, fake } = bench();
    await keptAs(place, A, 1);
    await keptAs(place, B, 2);
    await fake.files.writePrivate(
      DB,
      bytesOf("these bytes were never a database, and no page of them reads"),
    );

    const answer = await asBuild(place, C);
    expect([answer.fellBack?.started, partsOf(answer.writer.doc())]).toEqual([
      { kind: "before", build: B, slot: beforeSlotOf(DIR, B) },
      { "notes/a": 2 },
    ]);
    await answer.writer.close();
  });

  test("a kept copy written at a newer state version is refused as newer, and nothing is copied in", async () => {
    const { place, fake } = bench();
    await keptAs(place, A, 1);
    const kept = fake.world.databases.open(`${beforeSlotOf(DIR, A)}/state.db`);
    kept.run({ sql: "pragma user_version = 2", parameters: [] });
    kept.close();
    await fake.files.writePrivate(
      DB,
      bytesOf("these bytes were never a database, and no page of them reads"),
    );

    expect(await openBuildWriter(place, DIR, "build C", C)).toEqual({
      kind: "newer",
      version: 2,
    });
    expect((await fake.files.kind(DB)).kind).toBe("missing");
  });

  test("with the database missing and a whole kept copy beside it, the start is no first run: the copy boots and the start says so", async () => {
    const { place } = bench();
    await keptAs(place, A, 1);

    const answer = await asBuild(place, B);
    const fell: FellBack = {
      lost: { kind: "missing", folder: DIR },
      started: { kind: "before", build: A, slot: beforeSlotOf(DIR, A) },
    };
    expect([answer.fellBack, partsOf(answer.writer.doc())]).toEqual([
      fell,
      { "notes/a": 1 },
    ]);
    expect(fellBackWords(fell)).toBe(
      `Found no state document in ${DIR}, though it has held one before, and started on the copy written by build ${A}, kept in ${beforeSlotOf(DIR, A)}, instead; everything done after that copy was made is gone.`,
    );
    await answer.writer.close();
  });

  test("a folder of state an earlier start set aside is no loss: with no database and no kept copy, the start opens empty as a first run", async () => {
    const { place, fake } = bench();
    await fake.files.writePrivate(`${DIR}/${STAMP}/state.db`, new Uint8Array());

    const answer = await asBuild(place, B);
    expect([answer.fellBack, answer.writer.doc().keys()]).toEqual([null, []]);
    await answer.writer.close();
  });

  test("a first start with nothing on disk sets nothing aside, keeps nothing and imports nothing", async () => {
    const { place } = bench();
    const answer = await asBuild(place, B);
    expect([answer.fellBack, answer.kept, answer.imported]).toEqual([
      null,
      null,
      null,
    ]);
    await answer.writer.close();
  });
});

describe("the state version", () => {
  test("a database written at a newer state version is refused with its version and left untouched", async () => {
    const { place, fake } = bench();
    await (await opened(place, "daemon 1")).writer.close();
    const raw = fake.world.databases.open(DB);
    raw.run({ sql: "pragma user_version = 2", parameters: [] });
    raw.close();
    const before = await fake.files.read(DB);

    expect(await openWriter(place, DIR, "an older daemon")).toEqual({
      kind: "newer",
      version: 2,
    });
    expect(await fake.files.read(DB)).toEqual(before);
  });
});

describe("the state version's steps", () => {
  const VERSION = { sql: "pragma user_version", parameters: [] };
  const versionAt = (place: Place, path: string): unknown => {
    const database = place.databases.open(path);
    const [row] = database.rows(VERSION);
    database.close();
    return row?.["user_version"];
  };
  const STEPPED = "select word from stepped";
  const stepped =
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
  const wordsIn = (place: Place, path: string): unknown => {
    const database = place.databases.open(path);
    const words = database
      .rows({ sql: STEPPED, parameters: [] })
      .map((row) => row["word"]);
    database.close();
    return words;
  };

  test("a newer build climbs an older build's database through every step once, and keeps the copy from before the climb for the older build", async () => {
    const { place } = bench();
    await writtenBy(place, A, [1]);
    const climbing = openBuildWriterThrough([
      stepped("1 to 2"),
      stepped("2 to 3"),
    ]);

    const answer = openedOf(await climbing(place, DIR, `build ${B}`, B));
    expect([answer.kept, partsOf(answer.writer.doc())]).toEqual([
      { build: A, slot: beforeSlotOf(DIR, A) },
      { "notes/a": 1, "notes/by-1": 1 },
    ]);
    await answer.writer.close();
    const again = openedOf(await climbing(place, DIR, `build ${B}`, B));
    await again.writer.close();

    expect([
      versionAt(place, DB),
      wordsIn(place, DB),
      versionAt(place, `${beforeSlotOf(DIR, A)}/state.db`),
    ]).toEqual([3, ["1 to 2", "2 to 3"], 1]);
  });

  test("a step that fails refuses the start in its words, leaves the database unclimbed and not set aside, and the older build's copy is already kept", async () => {
    const { place, fake } = bench();
    await writtenBy(place, A, [1]);
    const failing = openBuildWriterThrough([
      () => {
        throw new Error("the disk is full");
      },
    ]);

    await expect(failing(place, DIR, `build ${B}`, B)).rejects.toThrow(
      "the state database could not be brought from state version 1 to 2: its step from 1 to 2 failed: the disk is full",
    );
    expect([
      versionAt(place, DB),
      (await fake.files.list(DIR))
        .map((path) => path.slice(DIR.length + 1))
        .filter(
          (name) =>
            name.startsWith("before-") ||
            name.startsWith("keeping-") ||
            name.startsWith("aside-"),
        ),
      versionAt(place, `${beforeSlotOf(DIR, A)}/state.db`),
      partsOf(await reopened(place)),
    ]).toEqual([1, [`before-${A}`], 1, { "notes/a": 1, "notes/by-1": 1 }]);
  });

  test("a copy left half-made by a start that was cut off is replaced, and the next start keeps a fresh one", async () => {
    const { place } = bench();
    await writtenBy(place, A, [1]);
    const raw = place.databases.open(DB);
    raw.copyTo("/home/someone/earlier/state.db");
    raw.close();
    await writtenBy(place, A, [2]);
    const earlier = place.databases.open("/home/someone/earlier/state.db");
    earlier.copyTo(`${DIR}/keeping-before/state.db`);
    earlier.close();
    const climbing = openBuildWriterThrough([stepped("1 to 2")]);

    const answer = openedOf(await climbing(place, DIR, `build ${B}`, B));
    await answer.writer.close();
    const kept = openedOf(
      await openBuildWriter(place, beforeSlotOf(DIR, A), "a reader", A),
    );
    expect(partsOf(kept.writer.doc())).toEqual({
      "notes/a": 2,
      "notes/by-1": 1,
      "notes/by-2": 2,
    });
    await kept.writer.close();
  });

  const cutting = (
    fake: FakeWorld,
    how: "stops the start" | "seems to finish" | "reports damage",
  ): Databases => ({
    open: (path) => {
      const database = fake.world.databases.open(path);
      return {
        ...database,
        copyTo: (to) => {
          if (!to.includes("keeping-before")) return database.copyTo(to);
          if (how === "reports damage")
            throw new DatabaseError(
              "unreadable",
              to,
              "database disk image is malformed",
            );
          const whole = `/scratch/${fake.world.ids.mint()}.db`;
          database.copyTo(whole);
          const bytes = fake.files.peek(whole)!;
          fake.files.place(to, bytes.slice(0, bytes.length / 2));
          if (how === "stops the start")
            throw new Error("the machine went off");
        },
      };
    },
  });

  test("a copy cut off halfway is never kept: the next start copies again, whole", async () => {
    const { place, fake } = bench();
    await writtenBy(place, A, [1, 2]);
    const cut = { ...place, databases: cutting(fake, "stops the start") };
    await expect(openBuildWriter(cut, DIR, `build ${B}`, B)).rejects.toThrow(
      "the machine went off",
    );

    const answer = await asBuild(place, B);
    await answer.writer.close();
    const kept = openedOf(
      await openBuildWriter(place, beforeSlotOf(DIR, A), "a reader", A),
    );
    expect([answer.kept, partsOf(kept.writer.doc())]).toEqual([
      { build: A, slot: beforeSlotOf(DIR, A) },
      { "notes/a": 2, "notes/by-1": 1, "notes/by-2": 2 },
    ]);
    await kept.writer.close();
  });

  test("a copy that does not read back refuses the start before any step, and nothing is kept", async () => {
    const { place, fake } = bench();
    await writtenBy(place, A, [1]);
    const cut = { ...place, databases: cutting(fake, "seems to finish") };
    const climbing = openBuildWriterThrough([stepped("1 to 2")]);

    await expect(climbing(cut, DIR, `build ${B}`, B)).rejects.toThrow(
      `the copy of ${DB} kept for build ${A} does not read back as it was written, so this build does not start over it`,
    );
    expect([
      versionAt(place, DB),
      (await fake.files.list(DIR))
        .map((path) => path.slice(DIR.length + 1))
        .filter(
          (name) => name.startsWith("before-") || name.startsWith("keeping-"),
        ),
    ]).toEqual([1, []]);
  });

  const damaged = async (place: Place): Promise<void> => {
    await keptAs(place, A, 7);
    await writtenBy(place, A, [1]);
    const raw = place.databases.open(DB);
    raw.run({
      sql: "insert into part (key, value) values ('notes/torn', 'not json')",
      parameters: [],
    });
    raw.close();
  };

  test("a database whose copy reports damage goes to the start's recovery, not a refusal", async () => {
    const { place, fake } = bench();
    await damaged(place);
    const torn = { ...place, databases: cutting(fake, "reports damage") };

    const answer = openedOf(await openBuildWriter(torn, DIR, `build ${B}`, B));
    expect([answer.fellBack?.started, partsOf(answer.writer.doc())]).toEqual([
      { kind: "before", build: A, slot: beforeSlotOf(DIR, A) },
      { "notes/a": 7 },
    ]);
    await answer.writer.close();
  });

  test("a database with a part that does not read never replaces a good copy for the same build", async () => {
    const { place } = bench();
    await damaged(place);

    const answer = await asBuild(place, B);
    expect([answer.fellBack?.started, partsOf(answer.writer.doc())]).toEqual([
      { kind: "before", build: A, slot: beforeSlotOf(DIR, A) },
      { "notes/a": 7 },
    ]);
    await answer.writer.close();
  });

  test("copies left half-made under an earlier name are cleared too", async () => {
    const { place, fake } = bench();
    await writtenBy(place, A, [1]);
    const raw = place.databases.open(DB);
    raw.copyTo(`${DIR}/keeping-before-${A}/state.db`);
    raw.close();

    await (await asBuild(place, B)).writer.close();
    expect(
      (await fake.files.list(DIR))
        .map((path) => path.slice(DIR.length + 1))
        .filter((name) => name.startsWith("keeping-")),
    ).toEqual([]);
  });

  test("a copy kept before a start that failed gives way to the older build's later writes", async () => {
    const { place } = bench();
    await writtenBy(place, A, [1]);
    const failing = openBuildWriterThrough([
      () => {
        throw new Error("the disk is full");
      },
    ]);
    await expect(failing(place, DIR, `build ${B}`, B)).rejects.toThrow();
    await writtenBy(place, A, [2]);

    const answer = await asBuild(place, C);
    await answer.writer.close();
    const kept = openedOf(
      await openBuildWriter(place, beforeSlotOf(DIR, A), "a reader", A),
    );
    expect([answer.kept, partsOf(kept.writer.doc())]).toEqual([
      { build: A, slot: beforeSlotOf(DIR, A) },
      { "notes/a": 2, "notes/by-1": 1, "notes/by-2": 2 },
    ]);
    await kept.writer.close();
  });

  test("with the database unreadable, an older build's kept copy is climbed once it is copied in", async () => {
    const { place, fake } = bench();
    await keptAs(place, A, 7);
    await fake.files.writePrivate(
      DB,
      bytesOf("these bytes were never a database, and no page of them reads"),
    );
    const climbing = openBuildWriterThrough([stepped("1 to 2")]);

    const answer = openedOf(await climbing(place, DIR, `build ${B}`, B));
    expect([answer.fellBack?.started, partsOf(answer.writer.doc())]).toEqual([
      { kind: "before", build: A, slot: beforeSlotOf(DIR, A) },
      { "notes/a": 7 },
    ]);
    await answer.writer.close();
    expect([
      versionAt(place, DB),
      versionAt(place, `${beforeSlotOf(DIR, A)}/state.db`),
    ]).toEqual([2, 1]);
  });
});

describe("the build that wrote the database", () => {
  test("every landing names the build that wrote it, and a writer that named no build writes none", async () => {
    const { place } = bench();
    await writtenBy(place, A, [1]);
    expect((await readState(place, DIR))?.build).toBe(A);
    const { writer } = await opened(place, "a writer with no build");
    await writer.commit(() => put([["notes/a", 2]]));
    await writer.close();
    expect((await readState(place, DIR))?.build).toBeNull();
  });

  test("which build wrote it is told without opening it for writing, for a later format too, and for no database is nothing", async () => {
    const { place, fake } = bench();
    expect(await dataBuild(place, DIR)).toBeNull();
    await writtenBy(place, A, [1]);
    expect(await dataBuild(place, DIR)).toBe(A);
    const raw = fake.world.databases.open(DB);
    raw.run({ sql: "pragma user_version = 2", parameters: [] });
    raw.close();
    expect(await dataBuild(place, DIR)).toBe(A);
  });

  test("a newer build opening an older build's database keeps a copy of it as the before-slot, once", async () => {
    const { place, fake } = bench();
    await writtenBy(place, A, [1, 2]);

    const first = await asBuild(place, B);
    expect(first.kept).toEqual({ build: A, slot: beforeSlotOf(DIR, A) });
    await first.writer.close();
    const slot = await fake.files.read(`${beforeSlotOf(DIR, A)}/state.db`);

    const again = await asBuild(place, B);
    expect(again.kept).toBeNull();
    await committed(
      again.writer,
      [3, 4, 5].map((value) => [["notes/a", value]]),
    );
    await again.writer.close();
    expect((await asBuild(place, B)).kept).toBeNull();
    expect(await fake.files.read(`${beforeSlotOf(DIR, A)}/state.db`)).toEqual(
      slot,
    );
    expect(await named(fake.files, beforeSlotOf(DIR, A))).toEqual(["state.db"]);

    const back = await readState(place, beforeSlotOf(DIR, A));
    expect([
      back?.build,
      back === null ? null : Object.fromEntries(back.values),
    ]).toEqual([A, { "notes/a": 2, "notes/by-1": 1, "notes/by-2": 2 }]);
  });

  test("the same build, or a writer that named none, keeps nothing", async () => {
    const { place, fake } = bench();
    await writtenBy(place, B, [1]);
    const keptBy = async (answer: Promise<Open>): Promise<Open["kept"]> => {
      const { writer, kept } = await answer;
      await writer.close();
      return kept;
    };
    expect(await keptBy(asBuild(place, B))).toBeNull();
    expect(await keptBy(opened(place, "a writer with no build"))).toBeNull();
    expect(
      (await named(fake.files, DIR)).filter((name) =>
        name.startsWith("before-"),
      ),
    ).toEqual([]);
  });

  test("a build older than the one that wrote the database is refused, writes nothing and lets go of the folder", async () => {
    const { place, fake } = bench();
    await writtenBy(place, B, [1]);
    const before = await fake.files.read(DB);
    const names = await named(fake.files, DIR);
    for (const _ of [1, 2])
      expect(await openBuildWriter(place, DIR, "build A", A)).toEqual({
        kind: "newer-build",
        build: B,
      });
    expect(await fake.files.read(DB)).toEqual(before);
    expect(await named(fake.files, DIR)).toEqual(names);
    await (await asBuild(place, B)).writer.close();
  });

  test("an older build that cannot read what a newer one wrote is refused before anything is set aside or an older copy put back", async () => {
    const { place, fake } = bench();
    await writtenBy(place, A, [1]);
    await writtenBy(place, B, [2]);
    const raw = fake.world.databases.open(DB);
    raw.run({
      sql: "update part set key = 'A key only later builds know' where key = 'notes/a'",
      parameters: [],
    });
    raw.close();
    const before = await fake.files.read(DB);
    const names = await named(fake.files, DIR);
    expect(await openBuildWriter(place, DIR, "build A", A)).toEqual({
      kind: "newer-build",
      build: B,
    });
    expect(await fake.files.read(DB)).toEqual(before);
    expect(await named(fake.files, DIR)).toEqual(names);
  });

  test("with the database lost or broken, an older build leaves a newer build's kept copy for that build to put back", async () => {
    for (const broken of [false, true]) {
      const { place, fake } = bench();
      await keptAs(place, B, 1);
      if (broken)
        await fake.files.writePrivate(DB, bytesOf("no page of this reads"));
      expect(await openBuildWriter(place, DIR, "build A", A)).toEqual({
        kind: "newer-build",
        build: B,
      });
      const again = await asBuild(place, B);
      expect(again.fellBack?.lost.kind).toBe(broken ? "unreadable" : "missing");
      await again.writer.close();
    }
  });

  test("another commit of the same version, a database that names no build and a build that is no version all open", async () => {
    const { place } = bench();
    await writtenBy(place, B, [1]);
    await (
      await asBuild(place, BuildId.spelled("0.1.1+ccccccc"))
    ).writer.close();
    await (await asBuild(place, BuildId.spelled("tracer"))).writer.close();
    const { writer } = await opened(place, "a writer with no build");
    await writer.commit(() => put([["notes/a", 2]]));
    await writer.close();
    await (await asBuild(place, A)).writer.close();
  });

  test("a linked machine's daemon opens a newer build's database, as the machine you sit at chooses its build", async () => {
    const { place } = bench();
    await writtenBy(place, B, [1]);
    const { writer, kept } = openedOf(
      await openLinkedWriter(place, DIR, "build A", A),
    );
    expect([kept, writer.doc().part(key("notes/a"))]).toEqual([null, 1]);
    await writer.close();
  });

  test("keeping a later build's database lets go of the slot an earlier one kept, so one slot stands", async () => {
    const { place, fake } = bench();
    await writtenBy(place, A, [1]);
    await writtenBy(place, B, [2]);
    expect(
      (await named(fake.files, DIR)).filter((name) =>
        name.startsWith("before-"),
      ),
    ).toEqual([`before-${A}`]);
    const answer = await asBuild(place, C);
    expect(answer.kept).toEqual({ build: B, slot: beforeSlotOf(DIR, B) });
    await answer.writer.close();
    expect(
      (await named(fake.files, DIR)).filter((name) =>
        name.startsWith("before-"),
      ),
    ).toEqual([`before-${B}`]);
  });
});

const tree = async (
  files: Files,
  path: string,
): Promise<Record<string, string>> => {
  const found = await files.kind(path);
  if (found.kind === "missing") return {};
  if (found.kind === "file")
    return { [path]: new TextDecoder().decode(await files.read(path)) };
  const nested = await Promise.all(
    (await files.list(path)).map((child) => tree(files, child)),
  );
  return Object.assign({}, ...nested);
};

const oldFiles = async (files: Files): Promise<Record<string, string>> =>
  Object.fromEntries(
    Object.entries(await tree(files, DIR)).filter(
      ([path]) => path.includes("/parts/") || path.includes("/state.json"),
    ),
  );

describe("the document before SQLite", () => {
  test("a first start beside an old state.json brings every part and its revision in, says so, and leaves the old files as they were", async () => {
    const { place, fake } = bench();
    await oldDocument(fake.files, DIR, "state.json", 41, A, [
      ["gardens/home", { name: "Home" }],
      ["notes/a", [1, "two", null]],
    ]);
    const before = await oldFiles(fake.files);

    const answer = await asBuild(place, B);
    expect(answer.imported).toEqual({
      kind: "imported",
      document: "state.json",
      revision: 41,
      parts: 2,
    });
    expect(importedWords(answer.imported!, DIR)).toBe(
      `Brought state.json (revision 41, 2 parts) into ${DB}; the old files stay beside it, untouched, as the backup.`,
    );
    expect([
      answer.kept,
      answer.fellBack,
      answer.writer.doc().revision,
      partsOf(answer.writer.doc()),
    ]).toEqual([
      null,
      null,
      41,
      { "gardens/home": { name: "Home" }, "notes/a": [1, "two", null] },
    ]);
    expect(
      (await answer.writer.commit(() => put([["notes/a", "after"]]))).revision,
    ).toBe(42);
    await answer.writer.close();
    expect(await oldFiles(fake.files)).toEqual(before);
    expect((await readState(place, DIR))?.build).toBe(B);

    const again = await asBuild(place, B);
    expect([again.imported, partsOf(again.writer.doc())]).toEqual([
      null,
      { "gardens/home": { name: "Home" }, "notes/a": "after" },
    ]);
    await again.writer.close();
  });

  test("when state.json does not read, the newest older generation that does is brought in", async () => {
    const { place, fake } = bench();
    await oldDocument(fake.files, DIR, "state.json.1", 7, A, [["notes/a", 1]]);
    await fake.files.writePrivate(`${DIR}/state.json`, bytesOf("{ not json"));

    const answer = await asBuild(place, B);
    expect([answer.imported, partsOf(answer.writer.doc())]).toEqual([
      { kind: "imported", document: "state.json.1", revision: 7, parts: 1 },
      { "notes/a": 1 },
    ]);
    await answer.writer.close();
  });

  test("an old document none of whose generations read brings nothing in, starts empty, says so, and is left where it is", async () => {
    const { place, fake } = bench();
    await fake.files.writePrivate(`${DIR}/state.json`, bytesOf("{ not json"));
    await fake.files.writePrivate(`${DIR}/state.json.1`, bytesOf("[]"));

    const answer = await asBuild(place, B);
    expect([answer.imported, answer.writer.doc().keys()]).toEqual([
      { kind: "unreadable", documents: ["state.json", "state.json.1"] },
      [],
    ]);
    expect(importedWords(answer.imported!, DIR)).toBe(
      `Found state.json, state.json.1 in ${DIR} but could not read any of them, so nothing was brought into state.db; they stay where they are, and the state starts empty.`,
    );
    await answer.writer.close();
    expect(
      new TextDecoder().decode(await fake.files.read(`${DIR}/state.json`)),
    ).toBe("{ not json");
  });

  test("an import cut short before it was put in place is made again whole on the next start", async () => {
    const { place, fake } = bench();
    await oldDocument(fake.files, DIR, "state.json", 3, A, [
      ["notes/a", 1],
      ["notes/b", 2],
    ]);
    await fake.files.writePrivate(
      `${DIR}/state.db.importing`,
      bytesOf("half of an import, and no page of it reads as a database"),
    );

    const answer = await asBuild(place, B);
    expect([answer.imported?.kind, partsOf(answer.writer.doc())]).toEqual([
      "imported",
      { "notes/a": 1, "notes/b": 2 },
    ]);
    await answer.writer.close();
    expect(
      (await named(fake.files, DIR)).filter((name) =>
        name.startsWith("state.db"),
      ),
    ).toEqual(["state.db"]);
  });
});

describe("persistent snapshots, prefix indexing and section versions", () => {
  test("superseded documents keep their historical values, keys and prefix views across overwrites and deletes", async () => {
    const { place } = bench();
    const { writer } = openedOf(await openWriter(place, DIR, "the test"));
    const a = key("notes/a");
    const b = key("notes/b");
    const nested = key("notes/sub/c");
    const other = key("other/x");

    const doc0 = writer.doc();
    const doc1 = await writer.commit(
      () =>
        new Map<PartKey, Json | null>([
          [a, 1],
          [b, 2],
          [nested, 3],
        ]),
    );
    const doc2 = await writer.commit(
      () =>
        new Map<PartKey, Json | null>([
          [a, 10],
          [b, null],
          [other, "ok"],
        ]),
    );
    const doc3 = await writer.commit(
      () =>
        new Map<PartKey, Json | null>([
          [a, null],
          [nested, 30],
        ]),
    );

    expect([
      partsOf(doc0),
      partsOf(doc1),
      partsOf(doc2),
      partsOf(doc3),
    ]).toEqual([
      {},
      { "notes/a": 1, "notes/b": 2, "notes/sub/c": 3 },
      { "notes/a": 10, "notes/sub/c": 3, "other/x": "ok" },
      { "notes/sub/c": 30, "other/x": "ok" },
    ]);
    expect([
      directKeysUnder(doc0, "notes/"),
      directKeysUnder(doc1, "notes/"),
      directKeysUnder(doc2, "notes/"),
      directKeysUnder(doc3, "notes/"),
    ]).toEqual([[], [a, b], [a], []]);
    expect([
      keysWithPrefix(doc0, "notes/"),
      keysWithPrefix(doc1, "notes/"),
      keysWithPrefix(doc2, "notes/"),
      keysWithPrefix(doc3, "notes/"),
      keysWithPrefix(doc3, "missing/"),
    ]).toEqual([[], [a, b, nested], [a, nested], [nested], []]);

    // Inside a staged commit, directKeysUnder sees staged additions and deletions.
    let stagedNotes: readonly PartKey[] = [];
    await writer.commit((working) => {
      stagedNotes = directKeysUnder(working, "notes/");
      return new Map([[b, 20]]);
    });
    expect(stagedNotes).toEqual([]);
    expect(directKeysUnder(writer.doc(), "notes/")).toEqual([b]);

    await writer.close();
  });

  test("sectionVersion tracks 1- and 2-segment prefixes independently on the live document and returns null for superseded ones", async () => {
    const { place } = bench();
    const { writer } = openedOf(await openWriter(place, DIR, "the test"));
    const first = writer.doc();
    const settings0 = sectionVersion(first, "settings/");
    const written0 = sectionVersion(first, "listeners/written/");
    const ran0 = sectionVersion(first, "listeners/ran/");
    expect([settings0, written0, ran0]).toEqual([0, 0, 0]);

    const afterTool = await writer.commit(
      () => new Map([[key("tools/memory/fact-1"), { ok: true }]]),
    );
    expect([
      sectionVersion(first, "settings/"),
      sectionVersion(afterTool, "settings/"),
      sectionVersion(afterTool, "listeners/written/"),
      sectionVersion(afterTool, "tools/"),
    ]).toEqual([null, 0, 0, 1]);

    const afterSetting = await writer.commit(
      () => new Map([[key("settings/home"), { a: 1 }]]),
    );
    const afterWritten = await writer.commit(
      () => new Map([[key("listeners/written/t-1/watch"), { every: 1000 }]]),
    );
    expect([
      sectionVersion(afterSetting, "settings/"),
      sectionVersion(afterWritten, "settings/"),
      sectionVersion(afterWritten, "listeners/written/"),
      sectionVersion(afterWritten, "listeners/ran/"),
    ]).toEqual([null, 1, 1, 0]);

    await writer.close();
  });

  test("holding an old document across many replacements does not retain intermediate replaced values", async () => {
    const { place } = bench();
    const { writer } = openedOf(await openWriter(place, DIR, "the test"));
    const target = key("tools/demo/blob");
    await writer.commit(
      () => new Map([[target, { version: 0, text: "initial" }]]),
    );
    const oldDoc = writer.doc();

    let midRef: WeakRef<object> | null = null;
    for (let i = 1; i <= 150; i += 1) {
      const val = { version: i, text: `v${i}-` + "x".repeat(4096) };
      if (i === 75) midRef = new WeakRef(val);
      await writer.commit(() => new Map([[target, val]]));
    }

    for (
      let round = 0;
      round < 5 && midRef?.deref() !== undefined;
      round += 1
    ) {
      Bun.gc(true);
      await Bun.sleep(5);
    }

    expect([
      oldDoc.part(target),
      (writer.doc().part(target) as { readonly version: number } | null)
        ?.version,
      midRef?.deref(),
    ]).toEqual([{ version: 0, text: "initial" }, 150, undefined]);

    await writer.close();
  });
});
