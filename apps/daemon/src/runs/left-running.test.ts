import { afterAll, expect, test } from "bun:test";
import { mkdtemp, readdir, rm, writeFile } from "node:fs/promises";

import { FAKE_START, fakeWorld } from "../../../../packages/world/src/fake";
import {
  command,
  groupIdText,
  type Group,
  type Processes,
  type World,
} from "../../../../packages/world/src/index";
import { realWorld } from "../../../../packages/world/src/real";
import { createDaemonRuntime } from "../scope/daemon-runtime";
import { endingLeftRunning } from "./left-running";

const PROGRAM = "/bin/program";
const FOLDER = "/under/programs";
const AT_NOON = "Sun Dec 27 12:00:00 2026";
const A_MINUTE_LATER = "Sun Dec 27 12:01:00 2026";

const daemonOver = (world: World, folder: string) => {
  const runtime = createDaemonRuntime();
  const reported: string[] = [];
  const processes = endingLeftRunning(
    world,
    folder,
    runtime.scope("runs"),
    (what, error) => reported.push(`${what}: ${String(error)}`),
  );
  return { processes, reported, stop: () => runtime.dispose() };
};

const startedOn = async (
  processes: Processes,
  program: string,
  args: readonly string[],
): Promise<Group> => {
  const started = await processes.pipe(command(program, args, "/"));
  if (started.kind !== "started") throw new Error(started.kind);
  return started.piped.group;
};

const scriptedPs = (printed: string) => ({
  kind: "ends" as const,
  output: {
    exit: { kind: "code" as const, code: 0 },
    stdout: new TextEncoder().encode(printed),
    stderr: new Uint8Array(),
  },
});

const restartedOver = async (firstPs: string, laterPs: string) => {
  const fake = fakeWorld(FAKE_START);
  fake.processes.script(PROGRAM, { kind: "runs" });
  fake.processes.script("ps", scriptedPs(firstPs));
  const left = await startedOn(
    daemonOver(fake.world, FOLDER).processes,
    PROGRAM,
    [],
  );
  fake.processes.script("ps", scriptedPs(laterPs));
  const next = daemonOver(fake.world, FOLDER);
  const fresh = await startedOn(next.processes, PROGRAM, []);
  const live = fake.processes.live();
  return {
    left: live.includes(left.id),
    fresh: live.includes(fresh.id),
    reported: next.reported,
  };
};

const rowOf = (pid: number, group: number, started: string): string =>
  `${pid} ${group} ${started}\n`;

test("a program an earlier daemon left running is ended before the next one starts any", async () => {
  expect(
    await restartedOver(rowOf(1, 1, AT_NOON), rowOf(1, 1, AT_NOON)),
  ).toEqual({
    left: false,
    fresh: true,
    reported: [],
  });
});

test("a process that took the id of a program that ended is never signalled: it started at another time, or it leads no group", async () => {
  for (const later of [rowOf(1, 1, A_MINUTE_LATER), rowOf(1, 77, AT_NOON), ""])
    expect(await restartedOver(rowOf(1, 1, AT_NOON), later)).toEqual({
      left: true,
      fresh: true,
      reported: [],
    });
});

test("a program that could not be ended is reported and ended by the next daemon that can, and does not keep the others running", async () => {
  const fake = fakeWorld(FAKE_START);
  fake.processes.script(PROGRAM, { kind: "runs" });
  fake.processes.script(
    "ps",
    scriptedPs(rowOf(1, 1, AT_NOON) + rowOf(2, 2, AT_NOON)),
  );
  const first = daemonOver(fake.world, FOLDER);
  const stubborn = await startedOn(first.processes, PROGRAM, []);
  const other = await startedOn(first.processes, PROGRAM, []);
  const refusing: World = {
    ...fake.world,
    processes: {
      ...fake.world.processes,
      kill: (id) =>
        id.pgid !== stubborn.id.pgid && fake.world.processes.kill(id),
    },
  };
  const second = daemonOver(refusing, FOLDER);
  await startedOn(second.processes, PROGRAM, []);
  const live = fake.processes.live();
  expect([live.includes(stubborn.id), live.includes(other.id)]).toEqual([
    true,
    false,
  ]);
  expect(second.reported).toEqual([
    "ending process 1, which an earlier daemon left running: Error: it was not ended, so the next start tries again",
  ]);
  const third = daemonOver(fake.world, FOLDER);
  await startedOn(third.processes, PROGRAM, []);
  expect(fake.processes.live().includes(stubborn.id)).toBe(false);
});

test("a machine whose processes cannot be listed still starts programs, ends none, and says so", async () => {
  const refusing = {
    kind: "ends" as const,
    output: {
      exit: { kind: "code" as const, code: 1 },
      stdout: new Uint8Array(),
      stderr: new TextEncoder().encode("ps: bad -o argument 'lstart'"),
    },
  };
  for (const [ps, why] of [
    [null, "no program at ps"],
    [refusing, "ps: bad -o argument 'lstart'"],
  ] as const) {
    const fake = fakeWorld(FAKE_START);
    fake.processes.script(PROGRAM, { kind: "runs" });
    if (ps !== null) fake.processes.script("ps", ps);
    const daemon = daemonOver(fake.world, FOLDER);
    await startedOn(daemon.processes, PROGRAM, []);
    expect([fake.processes.live().length, daemon.reported]).toEqual([
      1,
      [`keeping which process ${PROGRAM} runs as: Error: ${why}`],
    ]);
  }
});

const made: string[] = [];

afterAll(async () => {
  await Promise.all(made.map((one) => rm(one, { recursive: true })));
});

test("on this machine a program left running is killed by the next daemon, and one that ends by itself is forgotten", async () => {
  const folder = await mkdtemp("/tmp/tend-left-running-");
  made.push(folder);
  const world = realWorld();
  const first = daemonOver(world, folder);
  const left = await startedOn(first.processes, "sleep", ["30"]);
  try {
    expect(await readdir(folder)).toHaveLength(1);
    const next = daemonOver(world, folder);
    const brief = await startedOn(next.processes, "sleep", ["0.3"]);
    expect(await left.wait()).toEqual({ kind: "signal", signal: 9 });
    expect((await readdir(folder)).map((name) => name.split("@")[0])).toContain(
      String(brief.id.pgid),
    );
    await brief.wait();
    for (let look = 0; look < 100; look += 1) {
      if ((await readdir(folder)).length === 0) break;
      await Bun.sleep(5);
    }
    expect([await readdir(folder), first.reported, next.reported]).toEqual([
      [],
      [],
      [],
    ]);
  } finally {
    await left.kill();
  }
});

test("a kept id no process here can have is forgotten, and the program kept beside it is still ended", async () => {
  const folder = await mkdtemp("/tmp/tend-left-running-");
  made.push(folder);
  const world = realWorld();
  const first = daemonOver(world, folder);
  const left = await startedOn(first.processes, "sleep", ["30"]);
  try {
    await writeFile(`${folder}/4194000@1`, "1");
    const next = daemonOver(world, folder);
    const fresh = await startedOn(next.processes, "sleep", ["30"]);
    try {
      const gone = await Promise.race([
        left.wait(),
        Bun.sleep(500).then(() => "still running"),
      ]);
      expect([gone, await readdir(folder), next.reported]).toEqual([
        { kind: "signal", signal: 9 },
        [groupIdText(fresh.id)],
        [],
      ]);
    } finally {
      await fresh.kill();
    }
  } finally {
    await left.kill();
  }
});

test("a list of processes that never comes is given up on after five seconds: programs start, and it is reported", async () => {
  const fake = fakeWorld(FAKE_START);
  fake.processes.script(PROGRAM, { kind: "runs" });
  fake.processes.script("ps", scriptedPs(rowOf(1, 1, AT_NOON)));
  const left = await startedOn(
    daemonOver(fake.world, FOLDER).processes,
    PROGRAM,
    [],
  );
  fake.processes.script("ps", { kind: "runs" });
  const next = daemonOver(fake.world, FOLDER);
  let started = false;
  const starting = startedOn(next.processes, PROGRAM, []).then((group) => {
    started = true;
    return group;
  });
  const given = async (ms: number): Promise<boolean> => {
    await Bun.sleep(5);
    fake.clock.advance(ms);
    await Bun.sleep(5);
    return started;
  };
  expect([await given(4_999), await given(1), await given(5_000)]).toEqual([
    false,
    false,
    true,
  ]);
  await starting;
  expect(fake.processes.live().includes(left.id)).toBe(true);
  const late = "Error: ps did not list this machine's processes within 5 s";
  expect(next.reported).toEqual([
    `ending the programs an earlier daemon left running: ${late}`,
    `keeping which process ${PROGRAM} runs as: ${late}`,
  ]);
});

test("a process that ends before ps -p runs is treated as gone, not reported as an error", async () => {
  const fake = fakeWorld(FAKE_START);
  fake.processes.script(PROGRAM, { kind: "runs" });
  fake.processes.script("ps", {
    kind: "ends",
    output: {
      exit: { kind: "code", code: 1 },
      stdout: new Uint8Array(),
      stderr: new Uint8Array(),
    },
  });
  const daemon = daemonOver(fake.world, FOLDER);
  await startedOn(daemon.processes, PROGRAM, []);
  expect([daemon.reported, (await fake.world.files.kind(FOLDER)).kind]).toEqual(
    [[], "missing"],
  );
});

test("on this machine eight quick programs that exit at once report no errors", async () => {
  const folder = await mkdtemp("/tmp/tend-left-running-");
  made.push(folder);
  const daemon = daemonOver(realWorld(), folder);
  const groups = await Promise.all(
    Array.from({ length: 8 }, () => startedOn(daemon.processes, "true", [])),
  );
  await Promise.all(groups.map((group) => group.wait()));
  expect(daemon.reported).toEqual([]);
});
