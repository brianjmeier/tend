import { afterAll, describe, expect, test } from "bun:test";
import { mkdtemp, readFile, rm } from "node:fs/promises";

import { lines } from "../../packages/programs/src/lines";
import { BuildId, type Json } from "../../packages/protocol/src/index";
import { exchangeDirectories, realWorld } from "../../packages/world/src/real";
import type { Output, Processes } from "../../packages/world/src/index";
import { installForHome } from "../../packages/world/src/install";
import { infoPlist } from "../../apps/pack/src/app";
import {
  beforeSlotOf,
  keptWords,
  openBuildWriter,
  parsePartKey,
  readState,
  type PartKey,
} from "../../apps/daemon/src/state/index";
import { rollback, type RollbackAsked } from "../../apps/install/src/rollback";
import { CODE, DAEMON_ENV, homeStarted, MAIN, sender } from "./daemon";

const A = BuildId.spelled("0.1.0+aaaaaaa");
const B = BuildId.spelled("0.1.1+bbbbbbb");
const CONF = { name: "Tend", identifier: "dev.tend.window" };
const REPO = `${import.meta.dir}/../..`;

const roots: string[] = [];

afterAll(async () => {
  await Promise.all(
    roots.map((root) => rm(root, { recursive: true, force: true })),
  );
});

type Ran = {
  readonly said: readonly string[];
  readonly roster: readonly unknown[];
};

const ranAs = async (
  under: string,
  build: BuildId,
  work: (socket: string, app: string) => Promise<void>,
): Promise<Ran> => {
  const socket = `${under}/daemon.sock`;
  const daemon = Bun.spawn(
    [
      process.execPath,
      MAIN,
      "--under",
      under,
      "--code",
      CODE,
      "--build",
      build,
    ],
    { env: DAEMON_ENV, stdin: "ignore", stdout: "pipe", stderr: "pipe" },
  );
  const said: string[] = [];
  const reading = lines(daemon.stdout);
  for (
    let next = await reading.next();
    !next.done;
    next = await reading.next()
  ) {
    said.push(next.value);
    if (next.value.includes(socket)) break;
  }
  if (!said.some((line) => line.includes(socket)))
    throw new Error(
      `build ${build} did not listen on ${socket}: ${said.join("\n")}${await new Response(daemon.stderr).text()}`,
    );
  const app = await readFile(`${under}/credentials/app`, "utf8");
  await work(socket, app);
  const roster = (await sender(socket)("POST", "/v1/rpc/tendies.list", app, {}))
    .body as readonly unknown[];
  daemon.kill("SIGTERM");
  await daemon.exited;
  return {
    said: [...said, ...(await new Response(daemon.stderr).text()).split("\n")],
    roster,
  };
};

const partsIn = async (
  state: string,
): Promise<{
  readonly build: unknown;
  readonly parts: Record<string, Json>;
}> => {
  const read = await readState(realWorld(), state);
  if (read === null) throw new Error(`${state} does not read`);
  return { build: read.build, parts: Object.fromEntries(read.values) };
};

const ended = (code: number): Output => ({
  exit: { kind: "code", code },
  stdout: new Uint8Array(),
  stderr: new Uint8Array(),
});

describe("going back a build, end to end with two daemons from source (no launchd, no window)", () => {
  test("a document written by build A, opened and written by build B, is returned by the command's file steps and opens under A with A's content", async () => {
    const root = await mkdtemp("/tmp/tend-rollback-");
    roots.push(root);
    const home = `${root}/home`;
    const placed = installForHome(home, "macos");
    if (placed.kind !== "placed") throw new Error(placed.why);
    const under = placed.install.dataDir;
    const state = `${under}/state`;

    const underA = await ranAs(under, A, async (socket, app) => {
      await homeStarted(socket, app, "local");
    });
    const asA = await partsIn(state);
    expect(asA.build).toBe(A);

    const underB = await ranAs(under, B, async () => {});
    expect(
      underB.said.some((line) =>
        line.includes(keptWords({ build: A, slot: beforeSlotOf(state, A) })),
      ),
    ).toBe(true);
    const writing = await openBuildWriter(
      realWorld(),
      state,
      "build B, writing",
      B,
    );
    if (writing.kind !== "opened") throw new Error(JSON.stringify(writing));
    await writing.writer.commit(
      () => new Map([[parsePartKey("notes/by-b") as PartKey, "written by B"]]),
    );
    await writing.writer.close();
    expect((await partsIn(state)).build).toBe(B);

    const apps = `${root}/Applications`;
    await Bun.write(`${apps}/Tend.app/Contents/Info.plist`, infoPlist(CONF, B));
    await Bun.write(
      `${under}/installs/previous/Tend.app/Contents/Info.plist`,
      infoPlist(CONF, A),
    );
    const world = realWorld();
    const commands: string[] = [];
    const processes: Processes = {
      ...world.processes,
      run: async (cmd) => {
        commands.push([cmd.program, ...cmd.args].join(" "));
        return cmd.args[0] === "print" ? ended(113) : ended(0);
      },
    };
    const asked: RollbackAsked = {
      repo: REPO,
      applications: apps,
      machine: { platform: "darwin", arch: "arm64", uid: 501, home },
      tools: {
        launchctl: "launchctl",
        pgrep: "pgrep",
        ditto: "ditto",
        osascript: "osascript",
        open: "open",
      },
      env: [],
    };
    const out: string[] = [];
    const code = await rollback(
      {
        files: { ...world.files, exchange: exchangeDirectories },
        processes,
        http: world.http,
        clock: world.clock,
        databases: world.databases,
      },
      asked,
      ["--yes"],
      (to, line) => {
        out.push(`${to}: ${line}`);
      },
    );
    expect({
      code,
      errors: out.filter((line) => line.startsWith("err: ")),
    }).toEqual({ code: 0, errors: [] });
    expect(commands.map((one) => one.split(" ")[0])).toEqual([
      "osascript",
      "launchctl",
      "launchctl",
      "open",
    ]);

    expect(await partsIn(state)).toEqual(asA);
    const backUnderA = await ranAs(under, A, async () => {});
    expect(backUnderA.roster).toEqual(underA.roster);
    expect(
      backUnderA.said.some((line) =>
        line.startsWith("Kept the state document"),
      ),
    ).toBe(false);
    expect(await readFile(`${apps}/Tend.app/Contents/Info.plist`, "utf8")).toBe(
      infoPlist(CONF, A),
    );
  }, 60_000);
});
