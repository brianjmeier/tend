import { afterEach, expect, test } from "bun:test";

import type { Json } from "../../../packages/protocol/src/index";
import { NONE } from "../../../packages/programs/src/index";
import {
  FAKE_START,
  manualClock,
  resting,
} from "../../../packages/world/src/fake";
import type { Output } from "../../../packages/world/src/index";
import { QUEUE } from "../../../packages/tend/src/leases/kinds";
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
  const agents = lineOf(0);
  const reached: string[] = [];
  const full: unknown[] = [];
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
      toolkit === "resources"
        ? (name, args, context) => {
            reached.push(name);
            full.push(context.full);
            return line.client(name, args, context);
          }
        : toolkit === "resources/agents"
          ? agents.client
          : undefined,
  );
  const home = await homeOf(daemon);
  await setHomeAutomations(daemon, "on");
  if (asked.held !== null)
    await rpc(daemon, "settings.writeHere", daemon.app, {
      id: QUEUE,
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
  return { clock, line, reached, full, daemon, agent, builds };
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

test("each call tells Leasehold when this machine is full, and that it no longer matters once the person turned the switch off", async () => {
  const d = await started({ held: true });
  const first = d.builds();
  await d.clock.passes(45_000);
  await first;
  const whileOn = d.full.splice(0);
  await rpc(d.daemon, "settings.writeHere", d.daemon.app, {
    id: QUEUE,
    path: [],
    value: false,
  });
  await d.clock.passes(15_000);
  const onceOff = d.full.splice(0);
  await d.daemon.stop();
  expect(new Set(whileOn)).toEqual(
    new Set([{ loadPerCore: 1.5, memoryFreeMb: 1024 }]),
  );
  expect(new Set(onceOff)).toEqual(new Set([null]));
});

test("Resources shows automatic turns waiting and turning the queue off delivers the mail", async () => {
  const d = await started({ held: true });
  const { daemon, agent, clock } = d;
  try {
    const home = await homeOf(daemon);
    const recipient = await startUnder(daemon, "agent", home);
    const by = tendyToken(
      daemon,
      daemon.program.launches().findIndex((one) => one.cwd.endsWith(agent)),
    );
    const sent = await rpc(daemon, "tools.call", by, {
      call: "messages.mail",
      input: { to: recipient, body: "count the books" },
    });
    expect(sent.body).not.toMatchObject({ kind: "refused" });
    await clock.passes(5_000);
    const inventory = await rpc(daemon, "resources.read", daemon.app, {
      garden: home,
      machine: "local",
    });
    const delivered = () =>
      daemon.program
        .deliveries()
        .filter((one) => one.text.includes("count the books")).length;
    expect(delivered()).toBe(0);
    expect(JSON.stringify(inventory.body)).toContain("Automatic turn");
    await rpc(daemon, "settings.writeHere", daemon.app, {
      id: QUEUE,
      path: [],
      value: false,
    });
    await clock.passes(10_000);
    expect(delivered()).toBe(1);
  } finally {
    await daemon.stop();
  }
});
