import { describe, expect, test } from "bun:test";

import type { TranscriptRow } from "../../../../packages/protocol/src/index";
import rowsOfEveryKind from "../../../../packages/protocol/fixtures/transcript-row.json";
import { FileError, type Files } from "../../../../packages/world/src/index";
import {
  FAKE_START,
  manualClock,
  memFiles,
  seededRandom,
} from "../../../../packages/world/src/fake";
import { KEPT_BYTES, kept } from "./caps";
import { resting, RESTS_AFTER_MS, type Releasable } from "./resting";
import {
  rowLine,
  transcript,
  WHOLES_BYTES,
  type Kept,
  type Transcript,
} from "./transcript";

const PATH = "/tend/turns/t-builder/rows.ndjson";
const AT = new Date(FAKE_START).toISOString();
const SEED = 20261227n;

const said = (words: string): TranscriptRow => ({
  kind: "agent",
  words,
  ended: { kind: "whole" },
});

const bytesOf = (text: string): Uint8Array => new TextEncoder().encode(text);

const linesOf = (from: number, to: number): string =>
  Array.from({ length: to - from }, (_, n) =>
    rowLine(AT, said(`garden ${from + n}`)),
  ).join("");

const cutTool = (whole: string): Kept => {
  const made = kept(whole);
  return {
    row: {
      kind: "tool",
      tool: "read",
      called: { kind: "tend" },
      input: { kind: "unsaid" },
      output: made.text,
      outcome: { kind: "done" },
      cut: made.cut,
      edits: { files: [], cut: { kind: "whole" }, added: 0, removed: 0 },
    },
    wholes: made.whole === null ? [] : [{ part: "output", text: made.whole }],
  };
};

const outcomeOf = (work: Promise<unknown>): Promise<unknown> =>
  work.then(
    (value) => ({ value }),
    (error: unknown) => ({ refused: String(error) }),
  );

describe("the one timer for conversations at rest", () => {
  const bench = () => {
    const clock = manualClock(FAKE_START);
    const life = new AbortController();
    const released: string[] = [];
    const named = (name: string): Releasable => ({
      release: () => released.push(name),
    });
    return { clock, life, released, named, rest: resting(clock, life.signal) };
  };

  test("each is let go once, a full rest after its own last use, and then no timer is left", () => {
    const { clock, released, named, rest } = bench();
    const [first, second] = [named("first"), named("second")];
    rest.used(first);
    clock.advance(RESTS_AFTER_MS / 2);
    rest.used(second);
    clock.advance(RESTS_AFTER_MS / 4);
    rest.used(first);
    expect(clock.pending()).toHaveLength(1);
    clock.advance(RESTS_AFTER_MS * 0.75 - 1);
    expect(released).toEqual([]);
    clock.advance(1);
    expect(released).toEqual(["second"]);
    clock.advance(RESTS_AFTER_MS / 4);
    expect(released).toEqual(["second", "first"]);
    expect(clock.pending()).toEqual([]);
  });

  test("a busy one arms one timer a rest, not one a use", () => {
    const { clock, released, named, rest } = bench();
    const busy = named("busy");
    let armed = 0;
    const counting = resting(
      {
        ...clock,
        setTimeout: (callback, ms) => {
          armed += 1;
          return clock.setTimeout(callback, ms);
        },
      },
      new AbortController().signal,
    );
    for (let use = 0; use < 1_000; use += 1) {
      counting.used(busy);
      rest.used(busy);
      clock.advance(RESTS_AFTER_MS / 100);
    }
    expect(released).toEqual([]);
    expect(armed).toBeLessThanOrEqual(12);
  });

  test("a forgotten one is neither held nor waited for, and nothing is armed once the daemon stops", () => {
    const { clock, life, released, named, rest } = bench();
    const [gone, stays] = [named("gone"), named("stays")];
    rest.used(gone);
    rest.used(stays);
    rest.forget(gone);
    expect(clock.pending()).toHaveLength(1);
    rest.forget(stays);
    expect(clock.pending()).toEqual([]);
    rest.used(stays);
    life.abort();
    expect(clock.pending()).toEqual([]);
    rest.used(stays);
    expect(clock.pending()).toEqual([]);
    clock.advance(2 * RESTS_AFTER_MS);
    expect(released).toEqual([]);
  });
});

type Draw = {
  readonly below: (n: number) => number;
  readonly pick: <T>(from: readonly T[]) => T;
};

const drawing = (seed: bigint): Draw => {
  const random = seededRandom(seed);
  const below = (n: number): number => {
    const bytes = new Uint8Array(4);
    random.fill(bytes);
    return new DataView(bytes.buffer).getUint32(0, true) % n;
  };
  return { below, pick: (from) => from[below(from.length)]! };
};

const ROWS = rowsOfEveryKind as unknown as readonly TranscriptRow[];
const LOOKED = ["query", "the plan", "querry", "slowets", "", "row"] as const;
const PARTS = ["output", "words", "summary", "edits", "code"] as const;

type Act = (store: Transcript) => Promise<unknown>;

const readDrawn = ({ below, pick }: Draw): Act => {
  const n = below(60);
  const point = pick([null, below(60)]);
  const words = pick(LOOKED);
  const part = pick(PARTS);
  return pick<Act>([
    (store) => store.page(null),
    (store) => store.page({ kind: "before", row: n }),
    (store) => store.page({ kind: "after", row: n }),
    (store) => store.mark(),
    (store) => store.upTo(point ?? 60, n),
    (store) => store.saying(words, point),
    (store) => store.near(words, point),
    (store) => store.personLines(),
    (store) => store.standing(),
    (store) => store.every(),
    (store) => store.at(n),
    (store) => store.rows(),
    (store) => store.last(n),
    (store) => store.whole(n, part, 0),
  ]);
};

const writeDrawn = ({ below, pick }: Draw): Act => {
  const rows = Array.from({ length: 1 + below(4) }, () => pick(ROWS));
  const before = below(40);
  const whole = `${pick(LOOKED)} é😀\n`.repeat(KEPT_BYTES / 4 + below(2_000));
  return pick<Act>([
    (store) => store.append(rows),
    (store) => store.append(rows),
    (store) => store.appendAt(AT, rows),
    (store) => store.append([{ kind: "wentBack", before }]),
    (store) => store.keep([cutTool(whole)]),
    (store) => store.keep([{ row: rows[0]!, wholes: [] }, cutTool(whole)]),
    (store) => (before === 0 ? store.dropWholes() : store.append([])),
  ]);
};

const startDrawn = ({ below, pick }: Draw): string => {
  const whole = Array.from({ length: below(12) }, () =>
    pick([
      rowLine(AT, pick(ROWS)),
      `{"at":"${AT}","row":{"kind":"wentBack","before":${below(6)}}}\n`,
      '{"not a row": "wentBack"}\n',
      "not json\n",
      "\n",
    ]),
  ).join("");
  const torn = rowLine(AT, pick(ROWS));
  return whole + pick(["", torn.slice(0, below(torn.length)), torn.trimEnd()]);
};

const everythingIn = async (files: Files): Promise<unknown> => {
  const wholes = await files
    .list("/tend/turns/t-builder/whole")
    .catch(() => []);
  return Promise.all(
    [PATH, ...[...wholes].sort()].map(async (path) => [
      path,
      await files.read(path).then(
        (bytes) => new TextDecoder().decode(bytes),
        () => null,
      ),
    ]),
  );
};

describe("a conversation whose rows were let go", () => {
  test("answers and writes the same as one that kept them, over drawn conversations with a release between and inside every step", async () => {
    let compared = 0;
    for (let one = 0; one < 60; one += 1) {
      const draw = drawing(SEED + BigInt(one));
      const start = bytesOf(startDrawn(draw));
      const opened = async () => {
        const files = memFiles();
        if (start.length > 0) await files.writePrivate(PATH, start);
        const clock = manualClock(FAKE_START);
        let reads = 0;
        const counting: Files = {
          ...files,
          read: (path) => {
            if (path === PATH) reads += 1;
            return files.read(path);
          },
        };
        const store = transcript(counting, clock, PATH, 5 * KEPT_BYTES);
        return { files, clock, store, reads: () => reads };
      };
      const [kept, released] = [await opened(), await opened()];
      for (let step = 0; step < 30; step += 1) {
        const drawn = draw.below(2) === 0 ? readDrawn : writeDrawn;
        const acts = Array.from({ length: 1 + draw.below(3) }, () =>
          drawn(draw),
        );
        const expected = acts.map((act) => outcomeOf(act(kept.store)));
        released.store.release();
        const found = acts.map((act) => {
          const outcome = outcomeOf(act(released.store));
          released.store.release();
          return outcome;
        });
        for (let turn = draw.below(12); turn > 0; turn -= 1) {
          await Promise.resolve();
          released.store.release();
        }
        expect(await Promise.all(found)).toEqual(await Promise.all(expected));
        kept.clock.advance(1_000);
        released.clock.advance(1_000);
        compared += acts.length;
      }
      expect(await everythingIn(released.files)).toEqual(
        await everythingIn(kept.files),
      );
      expect(kept.reads()).toBe(1);
      expect(released.reads()).toBeGreaterThan(20);
    }
    expect(compared).toBeGreaterThan(3_000);
  });

  test("a release while a read, a search or a write is in flight keeps the rows for it", async () => {
    const files = memFiles();
    await files.writePrivate(PATH, bytesOf(linesOf(0, 1_200)));
    const clock = manualClock(FAKE_START);
    const gate = Promise.withResolvers<void>();
    let reads = 0;
    const store = transcript(
      {
        ...files,
        read: async (path) => {
          reads += 1;
          await gate.promise;
          return files.read(path);
        },
      },
      clock,
      PATH,
      WHOLES_BYTES,
    );
    const page = store.page(null);
    store.release();
    gate.resolve();
    expect((await page).rows.at(-1)?.n).toBe(1_199);

    const near = store.near("gardem", null);
    while (clock.pending().length === 0) await Promise.resolve();
    store.release();
    const written = store.append([said("one more")]);
    store.release();
    expect((await written)[0]?.n).toBe(1_200);
    let found = false;
    void near.finally(() => (found = true));
    while (!found) {
      store.release();
      clock.advance(1);
      await Promise.resolve();
    }
    expect((await near).rows).toHaveLength(1_200);
    expect(reads).toBe(1);

    store.release();
    expect(await store.mark()).toBe(1_201);
    expect(reads).toBe(2);
  });

  test("a release after an append nobody can vouch for neither reads again nor lets a write through", async () => {
    const files = memFiles();
    let reads = 0;
    const store = transcript(
      {
        ...files,
        read: (path) => {
          reads += 1;
          return files.read(path);
        },
        appendPrivate: async (path, bytes) => {
          await files.appendPrivate(path, bytes.slice(0, -5));
          throw new Error("sync failed");
        },
      },
      manualClock(FAKE_START),
      PATH,
      WHOLES_BYTES,
    );
    await expect(store.append([said("half")])).rejects.toThrow("sync failed");
    const before = await store.every();
    expect(reads).toBe(2);
    store.release();
    expect(await store.every()).toEqual(before);
    expect(reads).toBe(2);
    await expect(store.append([said("next")])).rejects.toThrow("reopen");
  });

  test("touches no file as it is let go, so a daemon killed then leaves what a restart reads", async () => {
    const files = memFiles();
    const calls: string[] = [];
    const watched = Object.fromEntries(
      Object.entries(files).map(([name, call]) => [
        name,
        (...args: unknown[]) => {
          calls.push(name);
          return (call as (...given: unknown[]) => unknown)(...args);
        },
      ]),
    ) as unknown as Files;
    const clock = manualClock(FAKE_START);
    const store = transcript(watched, clock, PATH, WHOLES_BYTES);
    await store.append([said("kept"), said("too")]);
    const rows = await store.every();
    calls.length = 0;
    store.release();
    expect(calls).toEqual([]);
    expect(await transcript(files, clock, PATH, WHOLES_BYTES).every()).toEqual(
      rows,
    );
  });

  const changes: Readonly<Record<string, (files: Files) => Promise<void>>> = {
    removed: (files) => files.remove(PATH),
    truncated: (files) =>
      files.writePrivate(PATH, bytesOf(linesOf(0, 60).slice(0, -20))),
    replaced: (files) =>
      files.writePrivate(PATH, bytesOf(`not json\n${linesOf(100, 170)}`)),
  };
  for (const [name, change] of Object.entries(changes)) {
    test(`reads and writes a file ${name} at rest as a restarted daemon does`, async () => {
      const after = async (restarted: boolean) => {
        const files = memFiles();
        await files.writePrivate(PATH, bytesOf(linesOf(0, 120)));
        const open = () =>
          transcript(files, manualClock(FAKE_START), PATH, WHOLES_BYTES);
        const old = open();
        await old.near("gardem", null);
        old.release();
        await change(files);
        const store = restarted ? open() : old;
        return [
          await store.page(null),
          await store.near("gardem", null),
          await store.append([said("after")]),
          await store.every(),
          await everythingIn(files),
        ];
      };
      expect(await after(false)).toEqual(await after(true));
    });
  }

  test("a file removed at rest can reuse row numbers without counting an old whole text against the new ones", async () => {
    const files = memFiles();
    const clock = manualClock(FAKE_START);
    const size = KEPT_BYTES + 1;
    const store = transcript(files, clock, PATH, 2 * size);
    await store.keep([cutTool("a".repeat(size))]);
    store.release();
    await files.remove(PATH);

    const first = "b".repeat(size);
    await store.keep([cutTool(first)]);
    await store.keep([cutTool("c".repeat(size))]);
    expect(await store.whole(0, "output", 0)).toEqual({
      kind: "read",
      segment: { text: first, next: null },
    });
  });

  test("a file that cannot be read after a rest refuses that use alone: the next one reads it, and no row is lost", async () => {
    const files = memFiles();
    await files.writePrivate(PATH, bytesOf(linesOf(0, 3)));
    let refusing = false;
    const store = transcript(
      {
        ...files,
        read: async (path) => {
          if (refusing) throw new FileError("other", path, "too many files");
          return files.read(path);
        },
      },
      manualClock(FAKE_START),
      PATH,
      WHOLES_BYTES,
    );
    await store.mark();
    store.release();
    refusing = true;
    await expect(store.append([said("refused")])).rejects.toThrow("too many");
    await expect(store.page(null)).rejects.toThrow("too many");
    refusing = false;
    expect((await store.append([said("again")]))[0]?.n).toBe(3);
    expect((await store.rows()).at(-1)).toEqual(said("again"));
  });
});
