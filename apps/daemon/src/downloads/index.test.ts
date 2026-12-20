import { afterEach, describe, expect, test } from "bun:test";

import {
  GIVE_MOST_BYTES,
  TendyId,
  type Download,
  type Given,
} from "../../../../packages/protocol/src/index";
import { fakeWorld, type FakeWorld } from "../../../../packages/world/src/fake";
import type { Files } from "../../../../packages/world/src/index";
import type { Entry } from "../diagnostics/index";
import { FREE_FLOOR_BYTES } from "../attached/index";
import { gives, type Gives } from "../gives/index";
import { openWriter, type Writer } from "../state/index";
import {
  downloads,
  localSource,
  nameAt,
  remoteSource,
  RETRY_DELAYS_MS,
  safeName,
  STOPPED_BEFORE,
  whenEnded,
  type Asking,
  type Downloads,
  type Own,
  type Source,
  type Sources,
} from "./index";

const START = Date.UTC(2026, 10, 19, 10);
const HERON = TendyId.spelled("t-quiet-heron");
const ROOT = "/home/person/Downloads/Tend";
const XATTR = "/usr/bin/xattr";

const bytes = (words: string): Uint8Array => new TextEncoder().encode(words);
const words = (held: Uint8Array): string => new TextDecoder().decode(held);

const drained = async (): Promise<void> => {
  for (let tick = 0; tick < 400; tick += 1) await Promise.resolve();
};

const stops: AbortController[] = [];

afterEach(() => {
  stops.splice(0).forEach((stop) => stop.abort());
});

const owning: Own = (_what, work) => {
  const stop = new AbortController();
  stops.push(stop);
  work(stop.signal).catch(() => undefined);
};

const writerOf = async (fake: FakeWorld, at: string): Promise<Writer> => {
  const opened = await openWriter(fake.world, at, "the downloads test");
  if (opened.kind !== "opened")
    throw new Error(`the state did not open: ${opened.kind}`);
  return opened.writer;
};

type Far = { readonly fake: FakeWorld; readonly kept: Gives };

const farMachine = async (): Promise<Far> => {
  const fake = fakeWorld(START);
  const kept = gives({
    world: fake.world,
    under: "/far/conversations",
    writer: await writerOf(fake, "/far/state"),
  });
  await kept.start();
  return { fake, kept };
};

type Pipe = {
  readonly reads: number[];
  cut: (offset: number) => boolean;
  more: (data: string) => string;
  down: (() => string) | null;
};

const asking = (far: Far, pipe: Pipe): Asking => ({
  given: async (_machine, after, waitMs, signal) => {
    if (pipe.down !== null) throw new Error(pipe.down());
    return far.kept.waitFor(after, waitMs, signal);
  },
  read: async (_machine, id, offset, length) => {
    pipe.reads.push(offset);
    if (pipe.cut(offset)) throw new Error("The link to devbox closed.");
    const read = await far.kept.read(id, offset, length);
    if (read.kind === "refused") throw new Error(read.why);
    return pipe.more(Buffer.from(read.bytes).toString("base64"));
  },
  back: (_machine, signal) => whenEnded(signal),
});

const freshPipe = (): Pipe => ({
  reads: [],
  cut: () => false,
  more: (data) => data,
  down: null,
});

type Here = {
  readonly fake: FakeWorld;
  readonly writer: Writer;
  readonly shelf: Downloads;
  readonly logged: Entry[];
  readonly local: Gives;
  readonly nudge: () => void;
};

const nudged = () => {
  const waiting = new Set<() => void>();
  return {
    nudge: () => [...waiting].forEach((wake) => wake()),
    rewatch: (signal: AbortSignal): Promise<unknown> =>
      new Promise((resolve) => {
        const wake = (): void => {
          waiting.delete(wake);
          resolve(null);
        };
        waiting.add(wake);
        signal.addEventListener("abort", wake, { once: true });
      }),
  };
};

const here = async (
  sources: (fake: FakeWorld, local: Gives) => Sources,
  files: (fake: FakeWorld) => Files,
): Promise<Here> => {
  const fake = fakeWorld(START);
  await fake.files.writeProgram(XATTR, bytes("#!/bin/sh"));
  fake.processes.script(XATTR, {
    kind: "ends",
    output: {
      exit: { kind: "code", code: 0 },
      stdout: new Uint8Array(),
      stderr: new Uint8Array(),
    },
  });
  const writer = await writerOf(fake, "/mac/state");
  const local = gives({
    world: fake.world,
    under: "/mac/conversations",
    writer,
  });
  await local.start();
  const logged: Entry[] = [];
  const { nudge, rewatch } = nudged();
  const shelf = downloads({
    world: { ...fake.world, files: files(fake) },
    writer,
    root: ROOT,
    sources: sources(fake, local),
    own: owning,
    log: (entry) => logged.push(entry),
    report: () => {},
    touched: () => {},
    rewatch,
  });
  await shelf.start();
  return { fake, writer, shelf, logged, local, nudge };
};

const plain = (fake: FakeWorld): Files => fake.files;

const devbox =
  (far: Far, pipe: Pipe) =>
  (fake: FakeWorld): Sources => ({
    machines: () => ["devbox"],
    of: (machine) =>
      machine === "devbox"
        ? remoteSource("devbox", asking(far, pipe), fake.files)
        : null,
  });

const only = (shelf: Downloads): Download => {
  const all = shelf.list();
  if (all.length !== 1)
    throw new Error(`there are ${all.length} downloads, not one`);
  return all[0]!;
};

const given = async (
  far: Far,
  name: string,
  content: Uint8Array,
): Promise<void> => {
  await far.fake.files.writeAtomic(`/work/${name}`, content);
  const answer = await far.kept.give(
    HERON,
    "quiet heron",
    `/work/${name}`,
    "The numbers",
  );
  if (answer.kind !== "done")
    throw new Error(`the give was refused: ${JSON.stringify(answer)}`);
};

const PIECE = 1024 * 1024;

describe("a download", () => {
  test("a remote file given on the devbox arrives byte for byte under Downloads/Tend/<name>/, with progress rising to done", async () => {
    const far = await farMachine();
    const content = Uint8Array.from(
      { length: PIECE * 2 + 10 },
      (_, n) => n % 251,
    );
    const pipe = freshPipe();
    const seen: number[] = [];
    const watched: Downloads[] = [];
    pipe.more = (data) => {
      const record = watched[0]?.list()[0];
      if (record?.kind === "downloading") seen.push(record.doneBytes);
      return data;
    };
    const { fake, shelf } = await here(devbox(far, pipe), plain);
    watched.push(shelf);
    await given(far, "sheet.bin", content);
    await drained();
    const record = only(shelf);
    expect(record.kind === "done" ? record.path : record).toBe(
      `${ROOT}/quiet heron/sheet.bin`,
    );
    expect(await fake.files.read(`${ROOT}/quiet heron/sheet.bin`)).toEqual(
      content,
    );
    expect(pipe.reads).toEqual([0, PIECE, PIECE * 2]);
    expect(seen).toEqual([0, PIECE, PIECE * 2]);
    expect(await fake.files.list(`${ROOT}/quiet heron`)).toEqual([
      `${ROOT}/quiet heron/sheet.bin`,
    ]);
  });

  test("every file is marked as downloaded from its machine before it takes its name, so macOS asks before running it", async () => {
    const far = await farMachine();
    const { fake, shelf } = await here(devbox(far, freshPipe()), plain);
    await given(far, "run.sh", bytes("echo hi"));
    await drained();
    const marked = fake.processes.ran().filter((one) => one.program === XATTR);
    expect(marked.map((one) => one.args.slice(0, 3))).toEqual([
      [
        "-w",
        "com.apple.quarantine",
        `0081;${Math.floor(START / 1000).toString(16)};Tend;devbox quiet heron`,
      ],
    ]);
    expect(marked[0]?.args[3]).toMatch(/\/\.run\.sh\..+\.tend-part$/);
    expect(only(shelf).kind).toBe("done");
  });

  test("a file that cannot be marked never shows under its name, and fails with Retry", async () => {
    const far = await farMachine();
    const { fake, shelf } = await here(devbox(far, freshPipe()), plain);
    fake.processes.script(XATTR, {
      kind: "ends",
      output: {
        exit: { kind: "code", code: 1 },
        stdout: new Uint8Array(),
        stderr: bytes("not permitted"),
      },
    });
    await given(far, "run.sh", bytes("echo hi"));
    for (const delay of RETRY_DELAYS_MS) {
      await drained();
      fake.clock.advance(delay);
    }
    await drained();
    const record = only(shelf);
    expect(record.kind === "failed" ? record.cause : record).toBe(
      "Tend could not mark the file as downloaded from devbox quiet heron, so it does not show it: not permitted",
    );
    expect(await fake.files.list(`${ROOT}/quiet heron`)).toEqual([]);
  });

  test("a machine without the marker lands the file unmarked", async () => {
    const far = await farMachine();
    const { fake, shelf } = await here(devbox(far, freshPipe()), plain);
    await fake.files.remove(XATTR);
    await given(far, "notes.txt", bytes("hi"));
    await drained();
    expect([only(shelf).kind, fake.processes.ran().length]).toEqual([
      "done",
      0,
    ]);
  });

  test("a machine that sends more than the file's declared bytes is stopped, and nothing shows", async () => {
    const far = await farMachine();
    const pipe = {
      ...freshPipe(),
      more: (data: string) =>
        Buffer.from([...Buffer.from(data, "base64"), 0]).toString("base64"),
    };
    const { fake, shelf } = await here(devbox(far, pipe), plain);
    await given(far, "sheet.csv", bytes("abc"));
    for (const delay of RETRY_DELAYS_MS) {
      await drained();
      fake.clock.advance(delay);
    }
    await drained();
    const record = only(shelf);
    expect(record.kind === "failed" ? record.cause : record).toBe(
      "devbox sent more of sheet.csv than its 3 bytes.",
    );
    expect(await fake.files.list(`${ROOT}/quiet heron`)).toEqual([]);
  });

  test("a download that would leave this machine under its free-storage floor reads nothing from the other machine, and fails with Retry", async () => {
    const far = await farMachine();
    const pipe = freshPipe();
    const { fake, shelf } = await here(devbox(far, pipe), plain);
    fake.files.spare(FREE_FLOOR_BYTES + 2);
    await given(far, "sheet.csv", bytes("abc"));
    for (const delay of RETRY_DELAYS_MS) {
      await drained();
      fake.clock.advance(delay);
    }
    await drained();
    const record = only(shelf);
    expect(record.kind === "failed" ? record.cause : record).toBe(
      "This machine is too low on free storage to download sheet.csv: free some space, then press Retry.",
    );
    expect([pipe.reads, await fake.files.list(`${ROOT}/quiet heron`)]).toEqual([
      [],
      [],
    ]);
  });

  test("a machine that lists a file over 1 GB is read nothing of it, and nothing shows", async () => {
    const fetched: string[] = [];
    const huge: Given = {
      id: "g-1",
      name: "disk.img",
      bytes: GIVE_MOST_BYTES + 1,
      tendy: HERON,
      named: "quiet heron",
      label: null,
      at: new Date(START).toISOString(),
    };
    const listing: Source = {
      given: (after, signal) =>
        after === -1
          ? Promise.resolve({ revision: 1, files: [huge] })
          : new Promise((resolve) =>
              signal.addEventListener(
                "abort",
                () => resolve({ revision: 1, files: [huge] }),
                { once: true },
              ),
            ),
      fetch: async (file) => {
        fetched.push(file.name);
      },
      back: whenEnded,
    };
    const { fake, shelf } = await here(
      () => ({ machines: () => ["devbox"], of: () => listing }),
      plain,
    );
    for (const delay of RETRY_DELAYS_MS) {
      await drained();
      fake.clock.advance(delay);
    }
    await drained();
    const record = only(shelf);
    expect(record.kind === "failed" ? record.cause : record).toBe(
      "devbox lists disk.img as 1073741825 bytes, over the 1 GB a given file can be.",
    );
    expect(fetched).toEqual([]);
  });

  test("a machine that answers an empty piece is stopped, and nothing shows", async () => {
    const far = await farMachine();
    const { fake, shelf } = await here(
      devbox(far, { ...freshPipe(), more: () => "" }),
      plain,
    );
    await given(far, "sheet.csv", bytes("abc"));
    for (const delay of RETRY_DELAYS_MS) {
      await drained();
      fake.clock.advance(delay);
    }
    await drained();
    const record = only(shelf);
    expect(record.kind === "failed" ? record.cause : record).toBe(
      "devbox answered no bytes at offset 0 of sheet.csv.",
    );
    expect(await fake.files.list(`${ROOT}/quiet heron`)).toEqual([]);
  });

  test('a name already taken gets " (2)" and leaves the first file alone', async () => {
    const far = await farMachine();
    const { fake, shelf } = await here(devbox(far, freshPipe()), plain);
    await fake.files.writeAtomic(
      `${ROOT}/quiet heron/sheet.csv`,
      bytes("mine"),
    );
    await given(far, "sheet.csv", bytes("theirs"));
    await drained();
    const record = only(shelf);
    expect(record.kind === "done" ? record.path : record).toBe(
      `${ROOT}/quiet heron/sheet (2).csv`,
    );
    expect([
      words(await fake.files.read(`${ROOT}/quiet heron/sheet.csv`)),
      words(await fake.files.read(`${ROOT}/quiet heron/sheet (2).csv`)),
    ]).toEqual(["mine", "theirs"]);
  });

  test("a transfer cut halfway leaves no partial file, retries at 1 s, 4 s and 15 s, then shows failed until Retry", async () => {
    const far = await farMachine();
    const pipe = { ...freshPipe(), cut: (offset: number) => offset > 0 };
    const { fake, shelf } = await here(devbox(far, pipe), plain);
    await given(far, "big.bin", new Uint8Array(PIECE + 1));
    await drained();
    expect(fake.clock.pending()).toEqual(
      expect.arrayContaining([RETRY_DELAYS_MS[0]!]),
    );
    expect(await fake.files.list(`${ROOT}/quiet heron`)).toEqual([]);
    for (const delay of RETRY_DELAYS_MS) {
      expect(only(shelf).kind).toBe("downloading");
      fake.clock.advance(delay);
      await drained();
    }
    expect(pipe.reads).toEqual([0, PIECE, 0, PIECE, 0, PIECE, 0, PIECE]);
    const record = only(shelf);
    expect(record.kind === "failed" ? record.cause : record).toBe(
      "The link to devbox closed.",
    );
    expect(await fake.files.list(`${ROOT}/quiet heron`)).toEqual([]);
    pipe.cut = () => false;
    expect((await shelf.again(record.id)).kind).toBe("download");
    expect((await shelf.retry(record.id)).kind).toBe("download");
    await drained();
    expect(shelf.list().map((one) => one.kind)).toEqual(["done", "done"]);
  });

  test("Retry takes only a failed download, and Download again pulls the kept copy once more into a fresh name", async () => {
    const far = await farMachine();
    const { fake, shelf } = await here(devbox(far, freshPipe()), plain);
    await given(far, "sheet.csv", bytes("abc"));
    await drained();
    const first = only(shelf);
    expect(await shelf.retry(first.id)).toEqual({
      kind: "refused",
      why: "sheet.csv is done; only a failed download takes Retry.",
    });
    const again = await shelf.again(first.id);
    expect(again.kind === "download" ? again.download.id : again).not.toBe(
      first.id,
    );
    await drained();
    expect(
      shelf.list().map((one) => (one.kind === "done" ? one.path : one.kind)),
    ).toEqual([
      `${ROOT}/quiet heron/sheet.csv`,
      `${ROOT}/quiet heron/sheet (2).csv`,
    ]);
    expect(await fake.files.read(`${ROOT}/quiet heron/sheet (2).csv`)).toEqual(
      bytes("abc"),
    );
    expect(await shelf.retry("d-none")).toEqual({
      kind: "refused",
      why: "That download is gone: its Tendy was forgotten.",
    });
  });

  test("Download again is refused while the download still runs", async () => {
    const far = await farMachine();
    const pipe = { ...freshPipe(), cut: () => true };
    const { shelf } = await here(devbox(far, pipe), plain);
    await given(far, "sheet.csv", bytes("abc"));
    await drained();
    expect(await shelf.again(only(shelf).id)).toEqual({
      kind: "refused",
      why: "sheet.csv is still downloading.",
    });
  });

  test("forgetting the Tendy drops its records; the downloaded file stays", async () => {
    const far = await farMachine();
    const { fake, shelf } = await here(devbox(far, freshPipe()), plain);
    await given(far, "sheet.csv", bytes("abc"));
    await drained();
    await far.fake.files.remove(`/far/conversations/${HERON}`);
    await far.kept.forgotten(HERON);
    await drained();
    expect(shelf.list()).toEqual([]);
    expect(await fake.files.read(`${ROOT}/quiet heron/sheet.csv`)).toEqual(
      bytes("abc"),
    );
  });

  test("a local Tendy's file is copied, and its records survive a restart of the daemon", async () => {
    const local = (fake: FakeWorld, kept: Gives): Sources => ({
      machines: () => ["local"],
      of: (machine) =>
        machine === "local" ? localSource(kept, fake.files) : null,
    });
    const { fake, writer, shelf, local: kept } = await here(local, plain);
    await fake.files.writeAtomic("/work/sheet.csv", bytes("abc"));
    await kept.give(HERON, "quiet heron", "/work/sheet.csv", null);
    await drained();
    expect(await fake.files.read(`${ROOT}/quiet heron/sheet.csv`)).toEqual(
      bytes("abc"),
    );
    await writer.close();
    const reopened = await writerOf(fake, "/mac/state");
    const again = downloads({
      world: fake.world,
      writer: reopened,
      root: ROOT,
      sources: { machines: () => [], of: () => null },
      own: owning,
      log: () => {},
      report: () => {},
      touched: () => {},
      rewatch: nudged().rewatch,
    });
    await again.start();
    expect(again.list()).toEqual(shelf.list());
  });

  test("a download a restart cut off is failed with the old words", async () => {
    const far = await farMachine();
    const pipe = { ...freshPipe(), cut: () => true };
    const { fake, writer, shelf } = await here(devbox(far, pipe), plain);
    await given(far, "sheet.csv", bytes("abc"));
    await drained();
    expect(only(shelf).kind).toBe("downloading");
    await writer.close();
    const again = downloads({
      world: fake.world,
      writer: await writerOf(fake, "/mac/state"),
      root: ROOT,
      sources: { machines: () => [], of: () => null },
      own: owning,
      log: () => {},
      report: () => {},
      touched: () => {},
      rewatch: nudged().rewatch,
    });
    await again.start();
    const record = only(again);
    expect(record.kind === "failed" ? record.cause : record).toBe(
      STOPPED_BEFORE,
    );
  });
});

describe("where a download lands", () => {
  test("a name or a folder that the old rule leaves empty, . or .. is refused, and nothing lands outside Downloads/Tend", async () => {
    expect([
      safeName("a/b:c"),
      safeName(".."),
      safeName("."),
      safeName(" / "),
      safeName(""),
    ]).toEqual(["a_b_c", null, null, "_", null]);
    const far = await farMachine();
    const { fake, shelf } = await here(devbox(far, freshPipe()), plain);
    await far.fake.files.writeAtomic("/work/x", bytes("x"));
    await far.kept.give(HERON, "..", "/work/x", null);
    for (const delay of RETRY_DELAYS_MS) {
      await drained();
      fake.clock.advance(delay);
    }
    await drained();
    const record = only(shelf);
    expect(record.kind === "failed" ? record.cause : record).toBe(
      'Tend will not save into a folder named "..": the name leaves nothing once made safe.',
    );
    expect((await fake.files.kind("/home/person/Downloads")).kind).toBe(
      "missing",
    );
  });

  test("a machine that lists a file named .. gets nothing saved, and says so", async () => {
    const listing = {
      revision: 1,
      files: [
        {
          id: "g-1",
          name: "..",
          bytes: 1,
          tendy: HERON,
          named: "quiet heron",
          label: null,
          at: "2026-11-19T10:00:00.000Z",
        },
      ],
    };
    const hostile: Asking = {
      given: async (_machine, after, _waitMs, signal) =>
        after < 1
          ? listing
          : new Promise((resolve) =>
              signal.addEventListener("abort", () => resolve(listing), {
                once: true,
              }),
            ),
      read: async () => Buffer.from("x").toString("base64"),
      back: (_machine, signal) => whenEnded(signal),
    };
    const { fake, shelf } = await here(
      (fake) => ({
        machines: () => ["devbox"],
        of: () => remoteSource("devbox", hostile, fake.files),
      }),
      plain,
    );
    for (const delay of RETRY_DELAYS_MS) {
      await drained();
      fake.clock.advance(delay);
    }
    await drained();
    const record = only(shelf);
    expect(record.kind === "failed" ? record.cause : record).toBe(
      'Tend will not save a file named "..": the name leaves nothing once made safe.',
    );
    expect(await fake.files.list(ROOT).catch(() => [])).toEqual([]);
  });

  test("a folder under Downloads/Tend that leads elsewhere through a symlink is refused", async () => {
    const far = await farMachine();
    const { fake, shelf } = await here(devbox(far, freshPipe()), plain);
    await fake.files.createDirAll("/etc");
    await fake.files.symlink("/etc", `${ROOT}/quiet heron`);
    await given(far, "passwd", bytes("x"));
    for (const delay of RETRY_DELAYS_MS) {
      await drained();
      fake.clock.advance(delay);
    }
    await drained();
    const record = only(shelf);
    expect(record.kind === "failed" ? record.cause : record).toBe(
      `Tend will not save passwd: ${ROOT}/quiet heron leads outside Downloads/Tend.`,
    );
    expect(await fake.files.list("/etc")).toEqual([]);
  });

  test("a taken name counts up before its extension", () => {
    expect([
      nameAt("sheet.csv", 1),
      nameAt("sheet.csv", 2),
      nameAt("archive.tar.gz", 3),
      nameAt(".env", 2),
      nameAt("README", 2),
    ]).toEqual([
      "sheet.csv",
      "sheet (2).csv",
      "archive.tar (3).gz",
      ".env (2)",
      "README (2)",
    ]);
  });
});

describe("reading a machine's gives", () => {
  test("a machine linked after the start is read as soon as the daemon's state moves, not at the next 30 s re-sync", async () => {
    const far = await farMachine();
    const linked: string[] = [];
    const { fake, shelf, nudge } = await here(
      (fake) => ({
        machines: () => linked,
        of: (machine) =>
          machine === "devbox"
            ? remoteSource("devbox", asking(far, freshPipe()), fake.files)
            : null,
      }),
      plain,
    );
    await given(far, "sheet.csv", bytes("a,b"));
    await drained();
    const before = shelf.list().length;
    linked.push("devbox");
    nudge();
    await drained();
    expect([before, shelf.list().map((one) => one.kind)]).toEqual([
      0,
      ["done"],
    ]);
    expect(fake.clock.now()).toBe(START);
  });

  test("a read that failed while the link was down asks again the moment the link is back, not after the backoff", async () => {
    const far = await farMachine();
    const pipe = freshPipe();
    pipe.down = () => "The link to devbox is down.";
    const back = Promise.withResolvers<void>();
    let asked = 0;
    const plainly = asking(far, pipe);
    const flaky: Asking = {
      ...plainly,
      given: (machine, after, waitMs, signal) => {
        asked += 1;
        return plainly.given(machine, after, waitMs, signal);
      },
      back: () => back.promise,
    };
    const { fake, shelf } = await here(
      (fake) => ({
        machines: () => ["devbox"],
        of: () => remoteSource("devbox", flaky, fake.files),
      }),
      plain,
    );
    await given(far, "sheet.csv", bytes("a,b"));
    await drained();
    const before = [asked, shelf.list().length];
    pipe.down = null;
    back.resolve();
    await drained();
    expect([
      before,
      shelf.list().map((one) => one.kind),
      fake.clock.now(),
    ]).toEqual([[1, 0], ["done"], START]);
  });

  const failing = async (reason: () => string | null) => {
    const far = await farMachine();
    const tried: number[] = [];
    const held = await here(
      (fake) => ({
        machines: () => ["devbox"],
        of: () => ({
          given: async () => {
            tried.push(fake.clock.now() - START);
            const down = reason();
            if (down !== null) throw new Error(down);
            return far.kept.listing();
          },
          fetch: async () => {},
          back: whenEnded,
        }),
      }),
      plain,
    );
    return { ...held, tried };
  };

  const ranFor = async (fake: FakeWorld, ms: number): Promise<void> => {
    await drained();
    while (fake.clock.now() < START + ms) {
      fake.clock.advance(
        Math.min(...fake.clock.pending(), START + ms - fake.clock.now()),
      );
      await drained();
    }
  };

  const gaps = (tried: readonly number[]): readonly number[] =>
    tried.slice(1).map((at, n) => at - tried[n]!);

  test("many failed reads log one line, and the gaps between them double up to five minutes", async () => {
    const { fake, logged, tried } = await failing(
      () => "The link to devbox is down.",
    );
    await ranFor(fake, 20 * 60_000);
    expect(gaps(tried).slice(0, 8)).toEqual([
      5_000, 10_000, 20_000, 40_000, 80_000, 160_000, 300_000, 300_000,
    ]);
    expect(logged).toEqual([
      {
        kind: "downloads",
        reason: "unreachable",
        subject: "devbox",
        words:
          "Tend cannot read the files devbox gives: The link to devbox is down; it retries with backoff.",
      },
    ]);
  });

  test("a read that succeeds logs one recovery line and the next failure waits the first delay again", async () => {
    const answers: (string | null)[] = [
      "The link to devbox is down.",
      "The link to devbox is down.",
      "The link to devbox is down.",
      null,
    ];
    const { fake, logged, tried } = await failing(() =>
      answers.length > 0 ? answers.shift()! : "The link to devbox is down.",
    );
    await ranFor(fake, 60_000);
    expect(gaps(tried).slice(0, 5)).toEqual([5_000, 10_000, 20_000, 0, 5_000]);
    expect(logged.map((one) => one.reason)).toEqual([
      "unreachable",
      "reached",
      "unreachable",
    ]);
  });

  test("a failure whose reason changes logs once more", async () => {
    const answers = [
      "The link to devbox is down.",
      "The link to devbox is down.",
      "devbox is signed out.",
    ];
    const { fake, logged } = await failing(
      () => answers.shift() ?? "devbox is signed out.",
    );
    await ranFor(fake, 60_000);
    expect(logged.map((one) => one.words)).toEqual([
      "Tend cannot read the files devbox gives: The link to devbox is down; it retries with backoff.",
      "Tend cannot read the files devbox gives: devbox is signed out; it retries with backoff.",
    ]);
  });
});
