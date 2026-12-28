import { afterEach, expect, test } from "bun:test";

import type { Json } from "../../../packages/protocol/src/index";
import { NONE } from "../../../packages/programs/src/index";
import {
  FAKE_START,
  manualClock,
  resting,
} from "../../../packages/world/src/fake";
import type { Output } from "../../../packages/world/src/index";
import { HOLDS } from "../../../toolkits/commands/index";
import { fakeSecretStore } from "./settings/fake";
import { lineOf } from "./test-support/commands-line";
import {
  cleanupScratch,
  homeOf,
  linesOf,
  postedInWorld,
  rpc,
  scratch,
  setHomeAutomations,
  startUnder,
  staticRealRolesCode,
  tendyToken,
  until,
} from "./test-support/compose-harness";

afterEach(cleanupScratch);

const NOTHING_RUNS: Output = {
  exit: { kind: "code", code: 0 },
  stdout: new Uint8Array(),
  stderr: new Uint8Array(),
};

const started = async (asked: { readonly held: boolean | null }) => {
  const manual = manualClock(FAKE_START);
  const clock = resting(manual, manual.advance, 5_000);
  const line = lineOf(0);
  const reached: string[] = [];
  const daemon = await postedInWorld(
    await scratch(),
    await scratch(),
    manual,
    NONE,
    await staticRealRolesCode(),
    fakeSecretStore(),
    (world) =>
      clock.world({
        ...world,
        clock,
        processes: {
          ...world.processes,
          // Nothing runs on this machine, and it says so without a look at the real one.
          run: (cmd, signal) =>
            cmd.program === "ps"
              ? (reached.push("ps"), Promise.resolve(NOTHING_RUNS))
              : world.processes.run(cmd, signal),
        },
      }),
    (toolkit) =>
      toolkit === "commands"
        ? (name, ...asked) => {
            reached.push(name);
            return line.client(name, ...asked);
          }
        : undefined,
  );
  const home = await homeOf(daemon);
  await setHomeAutomations(daemon, "on");
  if (asked.held !== null)
    await rpc(daemon, "settings.write", daemon.app, {
      tendy: home,
      id: HOLDS,
      path: [],
      value: asked.held,
    });
  const agent = await startUnder(daemon, "agent", home);
  const token = tendyToken(daemon, daemon.program.launches().length - 1);
  const builds = async (as = token): Promise<Json> =>
    (
      await rpc(daemon, "gate.judge", as, {
        tool: "Bash",
        input: { command: "bun run build" },
        call: "command",
        subject: "bun run build",
        cwd: daemon.under,
      })
    ).body as Json;
  return { clock, line, reached, daemon, agent, builds };
};

const inLine = async () => {
  const { clock, line, daemon, agent, builds } = await started({ held: true });
  const first = builds();
  await clock.passes(45_000);
  const refused = await first;
  const stateNow = async (): Promise<string> =>
    (await linesOf(daemon)).find((one) => one.id === agent)!.state.kind;
  expect(await stateNow()).toBe("waits");
  return {
    clock,
    line,
    daemon,
    agent,
    builds,
    refused,
    stateNow,
    letters: () =>
      daemon.program
        .deliveries()
        .map((one) => one.text)
        .filter((words) => words.includes("bun run build")),
  };
};

test("until the person turns it on, no command is held and neither Leasehold nor the list of processes is asked for anything", async () => {
  const d = await started({ held: null });
  const first = await d.builds();
  await d.clock.passes(60_000);
  const second = await d.builds();
  await d.daemon.stop();
  expect([first, second, d.reached]).toEqual([
    { kind: "allow" },
    { kind: "allow" },
    [],
  ]);
});

test("turned on for one garden alone, only the commands in it are held", async () => {
  const d = await started({ held: null });
  await rpc(d.daemon, "settings.write", d.daemon.app, {
    tendy: d.agent,
    id: HOLDS,
    path: [],
    value: true,
  });
  await startUnder(d.daemon, "agent", await homeOf(d.daemon));
  const beside = tendyToken(d.daemon, d.daemon.program.launches().length - 1);
  const inIt = d.builds();
  await d.clock.passes(45_000);
  const seen = [
    ((await inIt) as { readonly kind: string }).kind,
    await d.builds(beside),
  ];
  await d.daemon.stop();
  expect(seen).toEqual(["refuse", { kind: "allow" }]);
});

test("a Tendy whose build finds the machine full is told its place, waits past its promise, is told once it is its turn, and then builds", async () => {
  const d = await inLine();
  await d.clock.passes(25 * 60_000);
  const waits = [await d.stateNow(), d.letters()];
  d.line.hasRoomFor(1);
  await d.clock.passes(15_000);
  const told = await until(
    async () => d.letters(),
    (words) => words.length > 0,
  );
  const again = await d.builds();
  await d.daemon.stop();
  expect(d.refused).toEqual({
    kind: "refuse",
    reason: expect.stringContaining("It is number 1 in line") as never,
  });
  expect(waits).toEqual(["waits", []]);
  expect(told).toEqual([expect.stringContaining("run `bun run build` now")]);
  expect(again).toEqual({ kind: "allow" });
});

test("a Tendy the person stops while it waits in line leaves it, and nothing wakes it", async () => {
  const d = await inLine();
  await rpc(d.daemon, "tendies.stop", d.daemon.app, { tendy: d.agent });
  d.line.hasRoomFor(1);
  await d.clock.passes(5 * 60_000);
  const seen = [await d.stateNow(), d.letters(), d.line.stands()];
  await d.daemon.stop();
  expect(seen).toEqual(["idle", [], []]);
});
