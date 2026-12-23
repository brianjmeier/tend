import { afterAll, describe, expect, test } from "bun:test";
import { mkdtemp, readdir, readFile, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { realWorld } from "../../../../packages/world/src/real";
import { BuildId } from "../../../../packages/protocol/src/index";
import {
  beforeSlotOf,
  openBuildWriter,
  openWriter,
  parsePartKey,
  readState,
  type PartKey,
} from "./index";
import { oldDocument } from "../test-support/old-state";

const folders: string[] = [];

afterAll(async () => {
  await Promise.all(
    folders.map((folder) => rm(folder, { recursive: true, force: true })),
  );
});

const temporary = async (): Promise<string> => {
  const folder = await mkdtemp(join(tmpdir(), "tend-state-"));
  folders.push(folder);
  return join(folder, "state");
};

const key = (text: string): PartKey => parsePartKey(text) as PartKey;

const INDEX = JSON.stringify(join(import.meta.dir, "index.ts"));
const REAL = JSON.stringify(
  join(import.meta.dir, "../../../../packages/world/src/real.ts"),
);

const HOLDS = `
import { openWriter } from ${INDEX}
import { realWorld } from ${REAL}
const answer = await openWriter(realWorld(), process.argv[1], "process " + process.pid)
console.log(answer.kind === "opened" ? "opened" : answer.kind + " " + JSON.stringify(answer))
if (answer.kind === "opened") setInterval(() => answer.writer.doc(), 60_000)
`;

const DIES_BETWEEN = `
import { openWriter, parsePartKey } from ${INDEX}
import { realWorld } from ${REAL}
const answer = await openWriter(realWorld(), process.argv[1], "process " + process.pid)
if (answer.kind !== "opened") throw new Error(answer.kind)
const at = parsePartKey("notes/a")
for (const value of [1, 2, 3, 4, 5]) await answer.writer.commit(() => new Map([[at, value]]))
void answer.writer.commit(() => new Map([[at, 6]]))
process.kill(process.pid, "SIGKILL")
`;

const run = (
  script: string,
  dir: string,
): Bun.Subprocess<"ignore", "pipe", "inherit"> =>
  Bun.spawn([process.execPath, "-e", script, dir], {
    stdin: "ignore",
    stdout: "pipe",
    stderr: "inherit",
  });

const holder = async (
  dir: string,
): Promise<{
  readonly pid: number;
  readonly said: string;
  readonly child: Bun.Subprocess<"ignore", "pipe", "inherit">;
}> => {
  const child = run(HOLDS, dir);
  const reader = child.stdout.getReader();
  const { value } = await reader.read();
  reader.releaseLock();
  return {
    pid: child.pid,
    said: new TextDecoder().decode(value ?? new Uint8Array()).trim(),
    child,
  };
};

const modes = async (path: string): Promise<Record<string, number>> => {
  const found = await stat(path);
  const own = { [path]: found.mode & 0o777 };
  if (!found.isDirectory()) return own;
  const nested = await Promise.all(
    (await readdir(path)).map((name) => modes(join(path, name))),
  );
  return Object.assign(own, ...nested);
};

const expectPrivate = async (path: string): Promise<readonly string[]> => {
  const found = await modes(path);
  for (const [at, mode] of Object.entries(found)) {
    expect({ at, mode }).toEqual({
      at,
      mode: (await stat(at)).isDirectory() ? 0o700 : 0o600,
    });
  }
  return Object.keys(found).map((at) => at.slice(path.length + 1));
};

describe("the state writer on real files", () => {
  test("one process holds the folder, another is refused naming it, and after a SIGKILL the next open succeeds", async () => {
    const dir = await temporary();
    const first = await holder(dir);
    expect(first.said).toBe("opened");

    const refused = await openWriter(realWorld(), dir, "the test");
    expect(refused).toEqual({ kind: "held", holder: `process ${first.pid}` });
    const second = await holder(dir);
    expect(second.said).toBe(
      `held ${JSON.stringify({ kind: "held", holder: `process ${first.pid}` })}`,
    );
    await second.child.exited;

    first.child.kill("SIGKILL");
    await first.child.exited;
    const after = await openWriter(realWorld(), dir, "the test");
    expect(after.kind).toBe("opened");
    if (after.kind === "opened") await after.writer.close();
  });

  test("a process killed between commits leaves the last landed revision whole, and the commit it had only asked for is not there", async () => {
    const dir = await temporary();
    const child = run(DIES_BETWEEN, dir);
    expect(await child.exited).not.toBe(0);

    const state = await readState(realWorld(), dir);
    expect([state?.revision, state?.values.get(key("notes/a"))]).toEqual([
      5, 5,
    ]);
  });

  test("the folder, the database and its journal files, and any state set aside are private to the owner", async () => {
    const dir = await temporary();
    const world = realWorld();
    await world.files.writePrivate(
      join(dir, "state.db"),
      new TextEncoder().encode(
        "these bytes were never a database, and no page of them reads",
      ),
    );
    const answer = await openWriter(world, dir, "the test");
    if (answer.kind !== "opened")
      throw new Error("the state folder did not open");
    for (const value of [1, 2, 3, 4, 5])
      await answer.writer.commit(() => new Map([[key("notes/a"), value]]));

    const written = await expectPrivate(dir);
    expect(
      written.filter((name) => name.startsWith("state.db")).sort(),
    ).toEqual(["state.db", "state.db-shm", "state.db-wal"]);
    expect(
      written.some(
        (name) => name.startsWith("aside-") && name.endsWith("/state.db"),
      ),
    ).toBe(true);
    await answer.writer.close();
  });

  test("the words of a part deleted or replaced are in no file of the state once it is closed, nor in the copy a newer build keeps", async () => {
    const dir = await temporary();
    const older = BuildId.spelled("0.1.0+aaaaaaa");
    const newer = BuildId.spelled("0.1.1+bbbbbbb");
    const words = "Told to nobody else";
    const committing = async (
      build: BuildId,
      valueOf: (n: number) => string | null,
    ) => {
      const answer = await openBuildWriter(realWorld(), dir, "words", build);
      if (answer.kind !== "opened")
        throw new Error("the state folder did not open");
      await answer.writer.commit(
        () =>
          new Map(
            Array.from({ length: 40 }, (_, n) => [
              key(`machines/kept/devbox/live.t-${n}`),
              valueOf(n),
            ]),
          ),
      );
      await answer.writer.close();
    };
    const heldIn = async (folder: string): Promise<number> => {
      const files = (await readdir(folder)).filter((name) =>
        name.startsWith("state.db"),
      );
      const texts = await Promise.all(
        files.map((name) => readFile(join(folder, name), "latin1")),
      );
      return texts.join("").split(words).length - 1;
    };
    await committing(older, () => `${words} ${"x".repeat(2_000)}`);
    const before = await heldIn(dir);
    await committing(older, (n) => (n % 2 === 0 ? null : "replaced"));
    const after = await heldIn(dir);
    await committing(newer, () => null);
    expect([before, after, await heldIn(beforeSlotOf(dir, older))]).toEqual([
      40, 0, 0,
    ]);
  });

  test("a newer build keeps an older build's database once as a private before-slot that opens on its own, and the older build is refused", async () => {
    const dir = await temporary();
    const world = realWorld();
    const older = BuildId.spelled("0.1.0+aaaaaaa");
    const newer = BuildId.spelled("0.1.1+bbbbbbb");
    const asBuild = async (build: BuildId, values: readonly number[]) => {
      const answer = await openBuildWriter(world, dir, `build ${build}`, build);
      if (answer.kind !== "opened")
        throw new Error("the state folder did not open");
      for (const value of values)
        await answer.writer.commit(() => new Map([[key("notes/a"), value]]));
      await answer.writer.close();
      return answer.kept;
    };
    expect(await asBuild(older, [1])).toBeNull();
    expect(await asBuild(newer, [2, 3, 4, 5])).toEqual({
      build: older,
      slot: beforeSlotOf(dir, older),
    });
    expect(await asBuild(newer, [])).toBeNull();
    expect(await openBuildWriter(world, dir, "the older build", older)).toEqual(
      { kind: "newer-build", build: newer },
    );
    expect(
      (await readdir(dir)).filter((name) => name.startsWith("before-")),
    ).toEqual([`before-${older}`]);
    await expectPrivate(beforeSlotOf(dir, older));
    const slot = await openWriter(
      world,
      beforeSlotOf(dir, older),
      "the reader",
    );
    if (slot.kind !== "opened") throw new Error("the slot did not open");
    expect(slot.writer.doc().part(key("notes/a"))).toBe(1);
    await slot.writer.close();
  });

  test("a database lost beside a journal it never folded in starts from what is there, and the journal is set aside, never replayed onto it", async () => {
    const dir = await temporary();
    const world = realWorld();
    const child = run(DIES_BETWEEN, dir);
    expect(await child.exited).not.toBe(0);
    expect((await stat(join(dir, "state.db-wal"))).size).toBeGreaterThan(0);
    await rm(join(dir, "state.db"));
    await oldDocument(world.files, dir, "state.json", 9, null, [
      ["notes/b", 2],
    ]);

    const answer = await openWriter(world, dir, "the test");
    if (answer.kind !== "opened")
      throw new Error("the state folder did not open");
    expect(
      Object.fromEntries(
        answer.writer
          .doc()
          .keys()
          .map((at) => [at, answer.writer.doc().part(at)]),
      ),
    ).toEqual({ "notes/b": 2 });
    await answer.writer.close();
    const aside = (await readdir(dir)).filter((name) =>
      name.startsWith("aside-"),
    );
    expect([
      aside.length,
      (await readdir(join(dir, aside[0]!))).includes("state.db-wal"),
    ]).toEqual([1, true]);
  });
});
