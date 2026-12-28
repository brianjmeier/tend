import { afterEach, describe, expect, test } from "bun:test";

import type {
  Answer,
  Json,
  TendyId,
} from "../../../packages/protocol/src/index";
import { NONE } from "../../../packages/programs/src/index";
import type { Step } from "../../../packages/programs/src/fake";
import {
  FAKE_START,
  manualClock,
  resting,
} from "../../../packages/world/src/fake";
import { realWorld } from "../../../packages/world/src/real";
import { partKey } from "./runtime/stores";
import { fakeSecretStore } from "./settings/fake";
import { openWriter } from "./state/index";
import {
  cleanupScratch,
  homeOf,
  linesOf,
  postedInWorld,
  raiseAsk,
  rpc,
  rpcAnswer,
  sayOf,
  scratch,
  setHomeAutomations,
  SHELF,
  startAs,
  startUnder,
  staticRealRolesCode,
  tendyToken,
  until,
  type Restarting,
} from "./test-support/compose-harness";
import { leaseholdStandIn } from "./test-support/leasehold-stand-in";

afterEach(cleanupScratch);

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;

const written = async (
  daemon: Restarting,
  tendy: TendyId,
  id: string,
  value: Json,
): Promise<void> => {
  const answer = await rpcAnswer(daemon, "settings.write", daemon.app, {
    tendy,
    id,
    path: [],
    value,
  });
  if (answer.kind !== "done") throw new Error(JSON.stringify(answer));
};

const leaseDaemon = async (toolkit: "databases" | "servers" = "databases") => {
  const manual = manualClock(FAKE_START);
  const clock = resting(manual, manual.advance, MINUTE_MS);
  const leasehold = leaseholdStandIn(
    clock,
    toolkit === "databases" ? "stops" : "ends",
  );
  const daemon = await postedInWorld(
    await scratch(),
    await scratch(),
    manual,
    NONE,
    await staticRealRolesCode(),
    fakeSecretStore(),
    (world) => clock.world({ ...world, clock }),
    (asked) => (asked === toolkit ? leasehold.client : undefined),
  );
  const home = await homeOf(daemon);
  await written(daemon, home, "repository", SHELF);
  await written(daemon, home, "roles.carry", [{ role: "builder", toolkit }]);
  await rpcAnswer(daemon, "settings.writeHere", daemon.app, {
    id: `resources.${toolkit}.idleLimit`,
    path: [],
    value: 20 * MINUTE_MS,
  });
  await setHomeAutomations(daemon, "on");
  const builder = await startUnder(daemon, "builder", home);
  const says = async (words: string, turn: readonly Step[]) => {
    daemon.program.play(turn);
    await rpc(daemon, "tendies.say", daemon.app, {
      tendy: builder,
      words,
      id: sayOf(words),
      goes: "now",
      files: [],
      pointed: [],
    });
  };
  const state = async (): Promise<string> =>
    (await linesOf(daemon)).find((one) => one.id === builder)!.state.kind;
  const becomes = (kind: string): Promise<string> =>
    until(state, (now) => now === kind);
  // With no turn open it reads idle, or missed once Tend has asked again for its result.
  const rests = (): Promise<string> =>
    until(state, (now) => ["idle", "missed"].includes(now));
  const token = tendyToken(daemon, daemon.program.launches().length - 1);
  const calls = (call: string, input: Json): Promise<Answer> =>
    rpcAnswer(daemon, "tools.call", token, { call, input });
  const leased = async (): Promise<Json> => {
    const answer = await calls(
      `${toolkit}.lease`,
      toolkit === "databases" ? { needs: "db" } : { name: "web" },
    );
    return answer.kind === "done"
      ? (answer.done.lease as { kind: string; connect: { dbUrl: string } })
      : (answer as unknown as Json);
  };
  return {
    clock,
    leasehold,
    daemon,
    home,
    builder,
    token,
    says,
    rests,
    becomes,
    calls,
    leased,
    stands: () =>
      leasehold.leases().map(({ id, state }) => [id, state] as const),
  };
};

const ready = (id: string) =>
  expect.objectContaining({
    kind: "ready",
    connect: { needs: "db", dbUrl: `postgres://localhost/${id}` },
  });

test("a garden cannot set a limit of its own, and the machine's counts in every garden", async () => {
  const d = await leaseDaemon();
  const MOST = "resources.databases.maxRunning";
  const refused = await rpcAnswer(d.daemon, "settings.write", d.daemon.app, {
    tendy: d.builder,
    id: MOST,
    path: [],
    value: 1,
  });
  const machines = async () =>
    (await rpcAnswer(d.daemon, "settings.listHere", d.daemon.app, {}))
      .filter((one) => one.setting.id === MOST)
      .map((one) => [one.setting.value, one.chosen]);
  const before = await machines();
  await rpcAnswer(d.daemon, "settings.writeHere", d.daemon.app, {
    id: MOST,
    path: [],
    value: 2,
  });
  await d.leased();
  const after = await machines();
  await d.daemon.stop();
  expect([refused.kind, before, after, d.leasehold.limits()]).toEqual([
    "refused",
    [[8, false]],
    [[2, true]],
    [2],
  ]);
});

describe("a Tendy's database is in use while the Tendy is at work", () => {
  test("one that waits on an ask past the idle limit is asked for its database, which stops with its data kept and comes back when the Tendy asks", async () => {
    const d = await leaseDaemon();
    const first = await d.leased();
    await raiseAsk(d.daemon, d.token);
    await d.becomes("waitingOnYou");
    await d.clock.passes(25 * MINUTE_MS);
    const asked = [d.leasehold.asked(), d.stands()];
    await d.clock.passes(10 * MINUTE_MS);
    const freed = d.stands();
    const again = await d.leased();
    await d.daemon.stop();
    expect([first, asked, freed, again]).toEqual([
      ready("l-1"),
      [1, [["l-1", "ready"]]],
      [["l-1", "stopped"]],
      ready("l-1"),
    ]);
  });

  test("a server the person was asked to look at still runs when they answer hours later, and ends once the question is closed and nobody uses it", async () => {
    const d = await leaseDaemon("servers");
    await d.leased();
    const asked = await raiseAsk(d.daemon, d.token);
    await d.becomes("waitingOnYou");
    await d.clock.passes(3 * HOUR_MS);
    const open = d.stands();
    await rpc(d.daemon, "asks.answer", d.daemon.app, {
      ask: asked.id,
      version: 1,
      replies: [{ kind: "picked", labels: ["No"], words: "" }],
    });
    await d.rests();
    await d.clock.passes(HOUR_MS);
    const closed = d.stands();
    await d.daemon.stop();
    expect([open, closed]).toEqual([[["l-1", "ready"]], [["l-1", "released"]]]);
  });

  for (const waits of ["nothing", "a Tendy it started"] as const)
    test(`one that waits for ${waits} and whose server ended is not woken for it, and reads at the start of its next turn not to use the address`, async () => {
      const d = await leaseDaemon("servers");
      await d.leased();
      await d.clock.passes(MINUTE_MS);
      await d.rests();
      if (waits !== "nothing") {
        const started = await startAs(d.daemon, d.token, d.builder);
        if (started.kind !== "done") throw new Error(JSON.stringify(started));
        await d.becomes("waits");
      }
      const reads = () =>
        d.daemon.program
          .deliveries()
          .map((one) => one.text)
          .filter((words) => words.includes("Your server has ended."));
      await d.clock.passes(HOUR_MS);
      const ended = [d.stands(), reads()];
      await d.says("go on", [{ kind: "say", text: "I ask for a new one" }]);
      const told = await until(
        async () => reads(),
        (one) => one.length > 0,
      );
      await d.daemon.stop();
      expect(ended).toEqual([[["l-1", "released"]], []]);
      expect(told).toEqual([
        expect.stringContaining(
          "Do not use its saved address: another Tendy can be given it.",
        ),
      ]);
    });

  for (const automations of ["on", "off"] as const)
    test(`one that works for hours without touching its database keeps it, with automations ${automations}`, async () => {
      const d = await leaseDaemon();
      await d.leased();
      await setHomeAutomations(d.daemon, automations);
      await d.says("write the long report", [{ kind: "pause" }]);
      await d.becomes("working");
      await d.clock.passes(3 * HOUR_MS);
      const seen = [d.leasehold.asked(), d.stands()];
      await d.daemon.stop();
      expect(seen).toEqual([0, [["l-1", "ready"]]]);
    });

  test("one whose turn ended while its tests still run in the background keeps it, also when it asked the person something meanwhile", async () => {
    const d = await leaseDaemon();
    await d.leased();
    await d.says("run the tests", [
      { kind: "tell", event: { kind: "background", work: "running" } },
      { kind: "say", text: "the tests run in the background" },
    ]);
    await d.becomes("waits");
    await raiseAsk(d.daemon, d.token);
    await d.becomes("waitingOnYou");
    await d.clock.passes(HOUR_MS);
    const seen = [d.leasehold.asked(), d.stands()];
    await d.daemon.stop();
    expect(seen).toEqual([0, [["l-1", "ready"]]]);
  });
});

describe("a Tendy whose accepted end is carried through after a restart gives its database back then", () => {
  const releasedAfterRestart = async (
    d: Awaited<ReturnType<typeof leaseDaemon>>,
  ) => {
    const before = d.stands();
    d.leasehold.fails(null);
    const again = await d.daemon.restart();
    const after = await until(
      async () => d.stands(),
      ([one]) => one?.[1] === "released",
    );
    await again.stop();
    return [before, after];
  };
  const RELEASED = [
    [["l-1", "ready"] as const],
    [["l-1", "released"] as const],
  ];

  test("when Leasehold did not answer before Tend stopped", async () => {
    const d = await leaseDaemon();
    await d.leased();
    d.leasehold.fails("Connection closed");
    await rpc(d.daemon, "tendies.end", d.daemon.app, {
      tendy: d.builder,
      why: "done",
    });
    d.leasehold.fails(null);
    await d.daemon.stop();
    expect(await releasedAfterRestart(d)).toEqual(RELEASED);
  });

  test("when Tend was killed with only the end kept", async () => {
    const d = await leaseDaemon();
    await d.leased();
    await d.daemon.stop();
    const opened = await openWriter(
      realWorld(),
      `${d.daemon.under}/state`,
      "the lease test",
    );
    if (opened.kind !== "opened") throw new Error("the state did not open");
    await opened.writer.commit(
      () =>
        new Map([
          [
            partKey(["ending", d.builder]),
            {
              by: { kind: "person" },
              why: "done",
              at: new Date(FAKE_START).toISOString(),
              gave: null,
              failed: null,
            },
          ],
        ]),
    );
    await opened.writer.close();
    expect(await releasedAfterRestart(d)).toEqual(RELEASED);
  });
});
