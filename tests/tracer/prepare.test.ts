import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve } from "node:path";

import {
  openWriter,
  parsePartKey,
  type PartKey,
} from "../../apps/daemon/src/state/index";
import {
  built,
  hostTarget,
  planOf,
  PROGRAM,
  type Packed,
} from "../../apps/pack/src/index";
import { realWorld } from "../../packages/world/src/real";

const HOST = hostTarget(process.platform, process.arch)!;
const REPO = resolve(import.meta.dir, "../..");
const PATH = process.env.PATH ?? "/usr/bin:/bin";

const key = (text: string): PartKey => {
  const parsed = parsePartKey(text);
  if (typeof parsed !== "string") throw new Error(text);
  return parsed;
};

const bytesUnder = async (
  dir: string,
): Promise<ReadonlyMap<string, string>> => {
  const found = new Map<string, string>();
  for (const one of await readdir(dir, {
    recursive: true,
    withFileTypes: true,
  })) {
    if (one.isFile() && !one.name.endsWith("-shm"))
      found.set(
        `${one.parentPath}/${one.name}`,
        (await readFile(`${one.parentPath}/${one.name}`)).toString("base64"),
      );
  }
  return found;
};

type Ran = {
  readonly code: number | null;
  readonly out: string;
  readonly err: string;
};

describe("the compiled tend-daemon --prepare", () => {
  let root = "";
  let packed: Packed;
  const prepared = (under: string, ...comparison: string[]): Ran => {
    if (packed.kind !== "packed") throw new Error(packed.why);
    const ran = Bun.spawnSync(
      [
        `${packed.at}/${HOST.folder}/${PROGRAM}`,
        "--prepare",
        "--under",
        under,
        ...comparison,
      ],
      {
        env: { PATH, HOME: `${root}/home`, TMPDIR: `${root}/tmp` },
        stdout: "pipe",
        stderr: "pipe",
      },
    );
    return {
      code: ran.exitCode,
      out: ran.stdout.toString().trim(),
      err: ran.stderr.toString().trim(),
    };
  };

  beforeAll(async () => {
    root = await mkdtemp(`${tmpdir()}/tend-prepare-`);
    await Bun.write(`${root}/tmp/.keep`, "");
    const world = realWorld();
    const planned = await planOf(world, {
      repo: REPO,
      out: `${root}/out`,
      bun: process.execPath,
      dirty: true,
      named: "by-source",
    });
    if (planned.kind === "refused") {
      packed = planned;
      return;
    }
    const hostCompile = planned.plan.compiles.filter(
      (one) => one.folder === HOST.folder,
    );
    packed = await built(world, {
      ...planned.plan,
      compiles: hostCompile,
      copies: [],
    });
  }, 240_000);

  afterAll(async () => {
    await rm(root, { recursive: true, force: true });
  });

  test("against kept state a newer daemon wrote, it exits 1 with the sentence, and the folder is unchanged but for the -shm index any SQLite reader rewrites", async () => {
    const under = `${root}/newer`;
    const written = await openWriter(
      realWorld(),
      `${under}/state`,
      "a newer daemon",
    );
    if (written.kind !== "opened") throw new Error(written.kind);
    await written.writer.close();
    const newer = realWorld().databases.open(`${under}/state/state.db`);
    newer.run({ sql: "pragma user_version = 2", parameters: [] });
    newer.close();
    const before = await bytesUnder(under);
    expect(prepared(under)).toEqual({
      code: 1,
      out: "",
      err: `${under}/state was written by a newer daemon (state version 2)`,
    });
    expect(await bytesUnder(under)).toEqual(before);
  });

  test("against good kept state it exits 0, says it opens under this build, and leaves every byte as it was but the -shm index any SQLite reader rewrites", async () => {
    const under = `${root}/good`;
    const opened = await openWriter(
      realWorld(),
      `${under}/state`,
      "the daemon before",
    );
    if (opened.kind !== "opened") throw new Error(JSON.stringify(opened));
    for (let at = 0; at < 4; at += 1)
      await opened.writer.commit(
        () => new Map([[key(`tendies/t${at}`), { said: at }]]),
      );
    await opened.writer.close();
    const before = await bytesUnder(under);
    const ran = prepared(under);
    expect(ran).toEqual({
      code: 0,
      out: `${under}/state opens under build ${packed.kind === "packed" ? packed.manifest.build : ""} as it is.`,
      err: "",
    });
    expect(prepared(under, "--against", `${root}/unused-sdk`)).toEqual(ran);
    expect(await bytesUnder(under)).toEqual(before);
    expect(await readdir(`${root}/tmp`)).toEqual([".keep"]);
  });

  test("asked wrong it exits 2 and reads nothing", () => {
    expect(prepared("relative")).toEqual({
      code: 2,
      out: "",
      err: "tend-daemon --prepare needs an absolute --under <data folder>, not --under relative",
    });
    expect(prepared(`${root}/good`, "--against", "relative")).toEqual({
      code: 2,
      out: "",
      err: "tend-daemon --prepare accepts --against <absolute path to the running SDK> after the data folder, not --against relative",
    });
  });
});
