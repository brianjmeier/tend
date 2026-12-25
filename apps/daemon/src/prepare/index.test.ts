import { describe, expect, test } from "bun:test";

import { BuildId } from "../../../../packages/protocol/src/index";
import {
  FAKE_START,
  fakeWorld,
  type FakeWorld,
} from "../../../../packages/world/src/fake";
import {
  beforeSlotOf,
  openBuildWriter,
  openWriter,
  parsePartKey,
  type PartKey,
} from "../state/index";
import { oldDocument } from "../test-support/old-state";
import type { Compiler } from "./code";
import type { Upgrade } from "../upgrades/index";
import { DEAD_WORK_MS, prepare, prepareArgs, runPrepare } from "./index";

const UNDER = "/home/someone/tend";
const STATE = `${UNDER}/state`;
const SCRATCH = "/tmp/someone";
const BUILD = BuildId.spelled("0.1.4+0123456789ab");

const key = (text: string): PartKey => {
  const parsed = parsePartKey(text);
  if (typeof parsed !== "string") throw new Error(`${text} is not a part key`);
  return parsed;
};

const written = async (fake: FakeWorld, revisions: number): Promise<void> => {
  const opened = await openWriter(fake.world, STATE, "the daemon before");
  if (opened.kind !== "opened") throw new Error(JSON.stringify(opened));
  for (let revision = 0; revision < revisions; revision += 1)
    await opened.writer.commit(
      () => new Map([[key(`tendies/t${revision}`), { said: revision }]]),
    );
  await opened.writer.close();
};

const bytesUnder = async (
  fake: FakeWorld,
  dir: string,
): Promise<ReadonlyMap<string, string>> => {
  const found = new Map<string, string>();
  const walk = async (at: string): Promise<void> => {
    const kind = await fake.files.kind(at);
    if (kind.kind === "folder")
      for (const one of await fake.files.list(at)) await walk(one);
    if (kind.kind === "file")
      found.set(at, new TextDecoder().decode(await fake.files.read(at)));
  };
  await walk(dir);
  return found;
};

const versioned = (fake: FakeWorld, version: number): void => {
  const database = fake.world.databases.open(`${STATE}/state.db`);
  database.run({ sql: `pragma user_version = ${version}`, parameters: [] });
  database.close();
};

const NO_SDK: Compiler = {
  sdk: { kind: "carried", root: "/nowhere/code", digest: "0" },
  program: "/nowhere/tend-daemon",
  env: [],
};

const prepared = (fake: FakeWorld, upgrades: readonly Upgrade[]) =>
  prepare(fake.world, {
    state: STATE,
    scratch: SCRATCH,
    build: BUILD,
    compiler: NO_SDK,
    against: { kind: "previous", under: UNDER },
    upgrades,
  });

const upgrade = (
  runs: Upgrade["runs"],
  failing: Upgrade["failing"],
  step: Upgrade["step"],
): Upgrade => ({
  runs,
  failing,
  unfinished: "the lists of leases could not be turned",
  step,
});

const breaking = (): Promise<void> =>
  Promise.reject(new Error("a board is not a record"));

describe("the dry run of a start", () => {
  test("kept state opens on a copy: exit 0, and the real folder is untouched", async () => {
    const fake = fakeWorld(FAKE_START);
    await written(fake, 5);
    const before = await bytesUnder(fake, UNDER);
    expect(await prepared(fake, [])).toEqual({
      kind: "opens",
      said: `${STATE} opens under build ${BUILD} as it is.`,
    });
    expect(await bytesUnder(fake, UNDER)).toEqual(before);
    expect(
      (await fake.files.kind(SCRATCH)).kind === "folder"
        ? await fake.files.list(SCRATCH)
        : [],
    ).toEqual([]);
  });

  test("a copy a dry run killed at its limit left behind is swept by the next dry run, and a live one beside it is not", async () => {
    const fake = fakeWorld(FAKE_START);
    await written(fake, 5);
    const dead = `${SCRATCH}/tend-prepare-${FAKE_START - DEAD_WORK_MS - 1}-killed`;
    const live = `${SCRATCH}/tend-prepare-${FAKE_START}-running`;
    const other = `${SCRATCH}/someone-else`;
    for (const folder of [dead, live, other])
      await fake.files.writePrivate(
        `${folder}/state/state.db`,
        new Uint8Array(8),
      );
    await prepared(fake, []);
    expect((await fake.files.list(SCRATCH)).sort()).toEqual(
      [other, live].sort(),
    );
  });

  test("a leftover the sweep cannot remove does not refuse the dry run", async () => {
    const fake = fakeWorld(FAKE_START);
    await written(fake, 5);
    const stuck = `${SCRATCH}/tend-prepare-${FAKE_START - DEAD_WORK_MS - 1}-held`;
    await fake.files.writePrivate(`${stuck}/state/state.db`, new Uint8Array(8));
    const world = {
      ...fake.world,
      files: {
        ...fake.world.files,
        remove: (path: string) =>
          path === stuck
            ? Promise.reject(new Error("operation not permitted"))
            : fake.world.files.remove(path),
      },
    };
    expect(
      await prepare(world, {
        state: STATE,
        scratch: SCRATCH,
        build: BUILD,
        compiler: NO_SDK,
        against: { kind: "previous", under: UNDER },
        upgrades: [],
      }),
    ).toEqual({
      kind: "opens",
      said: `${STATE} opens under build ${BUILD} as it is.`,
    });
  });

  test("state an older build wrote opens on the copy, and no before-slot is kept in the real folder or anywhere", async () => {
    const fake = fakeWorld(FAKE_START);
    const older = await openBuildWriter(
      fake.world,
      STATE,
      "the older build",
      BuildId.spelled("0.1.3+aaaaaaa"),
    );
    if (older.kind !== "opened") throw new Error(JSON.stringify(older));
    await older.writer.commit(
      () => new Map([[key("tendies/t0"), { said: 0 }]]),
    );
    await older.writer.close();
    const before = await bytesUnder(fake, UNDER);
    expect(await prepared(fake, [])).toEqual({
      kind: "opens",
      said: `${STATE} opens under build ${BUILD} as it is.`,
    });
    expect(await bytesUnder(fake, UNDER)).toEqual(before);
    expect([...(await bytesUnder(fake, SCRATCH)).keys()]).toEqual([]);
  });

  test("an upgrade step that would refuse the start refuses the update in its words, before the switch", async () => {
    const fake = fakeWorld(FAKE_START);
    await written(fake, 2);
    const before = await bytesUnder(fake, UNDER);
    expect(
      await prepared(fake, [
        upgrade(
          "once the roster opens, where Home is",
          "refuses the start",
          breaking,
        ),
      ]),
    ).toEqual({
      kind: "refused",
      why: `${STATE} would not finish upgrading under build ${BUILD}: the lists of leases could not be turned: a board is not a record`,
    });
    expect(await bytesUnder(fake, UNDER)).toEqual(before);
  });

  test("an upgrade step a start would only retry lets the update go on, and says it will be left unfinished", async () => {
    const fake = fakeWorld(FAKE_START);
    await written(fake, 2);
    expect(
      await prepared(fake, [
        upgrade("as the state opens", "waits for the next start", breaking),
      ]),
    ).toEqual({
      kind: "opens",
      said: `${STATE} opens under build ${BUILD} as it is. Build ${BUILD} will start with these upgrades unfinished, and try them again at each start: the lists of leases could not be turned (a board is not a record).`,
    });
  });

  test("every upgrade step runs on the copy, Home's too, and the real folder is untouched", async () => {
    const fake = fakeWorld(FAKE_START);
    await written(fake, 2);
    const before = await bytesUnder(fake, UNDER);
    const saw: string[] = [];
    const marking =
      (name: string): Upgrade["step"] =>
      async (writer) => {
        await writer.commit(() => new Map([[key(`upgrades/${name}`), true]]));
        saw.push(`${name} on a copy with ${writer.doc().keys().length} parts`);
      };
    expect(
      await prepared(fake, [
        upgrade(
          "as the state opens",
          "waits for the next start",
          marking("lists"),
        ),
        upgrade(
          "once Home's writes are gated, where Home is",
          "refuses the start",
          marking("automations"),
        ),
      ]),
    ).toEqual({
      kind: "opens",
      said: `${STATE} opens under build ${BUILD} as it is.`,
    });
    expect(saw).toEqual([
      "lists on a copy with 3 parts",
      "automations on a copy with 4 parts",
    ]);
    expect(await bytesUnder(fake, UNDER)).toEqual(before);
  });

  test("state a newer build wrote is refused: exit 1 with the refusal's sentence", async () => {
    const fake = fakeWorld(FAKE_START);
    await written(fake, 1);
    versioned(fake, 2);
    const before = await bytesUnder(fake, UNDER);
    expect(await prepared(fake, [])).toEqual({
      kind: "refused",
      why: `${STATE} was written by a newer daemon (state version 2)`,
    });
    expect(await bytesUnder(fake, UNDER)).toEqual(before);
  });

  test("state that does not read is refused, and nothing is set aside in the real folder", async () => {
    const fake = fakeWorld(FAKE_START);
    await written(fake, 2);
    await fake.files.writePrivate(
      `${STATE}/state.db`,
      new TextEncoder().encode(
        "these bytes were never a database, and no page of them reads",
      ),
    );
    const before = await bytesUnder(fake, UNDER);
    expect((await prepared(fake, [])).kind).toBe("refused");
    expect(await bytesUnder(fake, UNDER)).toEqual(before);
  });

  test("a lost document and an unreadable one are refused for different causes", async () => {
    const unreadable = fakeWorld(FAKE_START);
    await written(unreadable, 2);
    await unreadable.files.writePrivate(
      `${STATE}/state.db`,
      new TextEncoder().encode(
        "these bytes were never a database, and no page of them reads",
      ),
    );
    const lost = fakeWorld(FAKE_START);
    const kept = await openBuildWriter(
      lost.world,
      beforeSlotOf(STATE, BUILD),
      "the keeper",
      BUILD,
    );
    if (kept.kind !== "opened") throw new Error(JSON.stringify(kept));
    await kept.writer.commit(() => new Map([[key("tendies/t0"), { said: 0 }]]));
    await kept.writer.close();
    const [one, other] = [
      await prepared(unreadable, []),
      await prepared(lost, []),
    ];
    expect([one.kind, other.kind]).toEqual(["refused", "refused"]);
    expect(one).not.toEqual(other);
  });

  test("a state directory with no document has nothing to open", async () => {
    const fake = fakeWorld(FAKE_START);
    expect(await prepared(fake, [])).toEqual({
      kind: "opens",
      said: `No kept state in ${STATE}; nothing to open.`,
    });
    expect((await fake.files.kind(STATE)).kind).toBe("missing");
  });

  test("a folder still on the document from before SQLite opens on the copy through an import, and the real folder is untouched", async () => {
    const fake = fakeWorld(FAKE_START);
    await oldDocument(fake.world.files, STATE, "state.json", 4, null, [
      ["tendies/t0", { said: 0 }],
    ]);
    const before = await bytesUnder(fake, UNDER);
    expect(await prepared(fake, [])).toEqual({
      kind: "opens",
      said: `${STATE} opens under build ${BUILD} as it is.`,
    });
    expect(await bytesUnder(fake, UNDER)).toEqual(before);
  });

  test("a document from before SQLite that does not read is refused, as a start would begin empty", async () => {
    const fake = fakeWorld(FAKE_START);
    await fake.files.writePrivate(
      `${STATE}/state.json`,
      new TextEncoder().encode("{ not json"),
    );
    expect(await prepared(fake, [])).toEqual({
      kind: "refused",
      why: `${STATE} holds a state document from before SQLite that does not read: a start would begin empty`,
    });
  });

  test("a dry run beside a running daemon reads past its lock and leaves it held", async () => {
    const fake = fakeWorld(FAKE_START);
    await written(fake, 1);
    const running = await openWriter(fake.world, STATE, "the daemon that runs");
    expect(running.kind).toBe("opened");
    expect((await prepared(fake, [])).kind).toBe("opens");
    expect((await openWriter(fake.world, STATE, "another")).kind).toBe("held");
  });

  test("an older shell's --under alone and a newer shell's --under with --against are read; anything else is refused before anything is read", () => {
    const RUNNING = "/Applications/Running.app/Contents/Resources/code";
    expect(prepareArgs(["--under", UNDER])).toEqual({
      under: UNDER,
      against: { kind: "previous", under: UNDER },
    });
    expect(prepareArgs(["--under", UNDER, "--against", RUNNING])).toEqual({
      under: UNDER,
      against: { kind: "against", code: RUNNING },
    });
    const missingRoot = [
      [],
      ["--under", "tend"],
      ["--under"],
      ["--under", "tend", "--against", RUNNING],
      ["--against", RUNNING, "--under", UNDER],
    ];
    for (const args of missingRoot)
      expect(prepareArgs(args)).toBe(
        `tend-daemon --prepare needs an absolute --under <data folder>, not ${args.join(" ") || "nothing"}`,
      );
    const wrong: readonly (readonly string[])[] = [
      ["--under", UNDER, "--against"],
      ["--under", UNDER, "--against", "code"],
      ["--under", UNDER, "--against", ""],
      ["--under", UNDER, "--code", RUNNING],
      ["--under", UNDER, "--against", RUNNING, "--against", RUNNING],
      ["--under", UNDER, UNDER],
    ];
    for (const args of wrong)
      expect(prepareArgs(args)).toBe(
        `tend-daemon --prepare accepts --against <absolute path to the running SDK> after the data folder, not ${args.slice(2).join(" ")}`,
      );
  });

  test("the run says the sentence and exits 0 when the state opens, 1 when it is refused and 2 when it is asked wrong", async () => {
    const fake = fakeWorld(FAKE_START);
    const said: string[] = [];
    const say = (to: "out" | "err", text: string): void => {
      said.push(`${to}: ${text}`);
    };
    await written(fake, 1);
    const opens = await runPrepare(
      fake.world,
      ["--under", UNDER],
      BUILD,
      NO_SDK,
      SCRATCH,
      say,
    );
    versioned(fake, 3);
    const refused = await runPrepare(
      fake.world,
      ["--under", UNDER],
      BUILD,
      NO_SDK,
      SCRATCH,
      say,
    );
    const asked = await runPrepare(
      fake.world,
      ["--under"],
      BUILD,
      NO_SDK,
      SCRATCH,
      say,
    );
    const against = await runPrepare(
      fake.world,
      ["--under", UNDER, "--against", "relative"],
      BUILD,
      NO_SDK,
      SCRATCH,
      say,
    );
    expect([opens, refused, asked, against]).toEqual([0, 1, 2, 2]);
    expect(said).toEqual([
      `out: ${STATE} opens under build ${BUILD} as it is.\n`,
      `err: ${STATE} was written by a newer daemon (state version 3)\n`,
      "err: tend-daemon --prepare needs an absolute --under <data folder>, not --under\n",
      "err: tend-daemon --prepare accepts --against <absolute path to the running SDK> after the data folder, not --against relative\n",
    ]);
  });
});
