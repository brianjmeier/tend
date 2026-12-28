import { afterEach, expect, test } from "bun:test";

import type { Json } from "../../../packages/protocol/src/index";
import { NONE } from "../../../packages/programs/src/index";
import {
  FAKE_START,
  manualClock,
  resting,
} from "../../../packages/world/src/fake";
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

test("a Tendy whose build finds the machine full is told its place, waits, is told once it is its turn, and then builds", async () => {
  const manual = manualClock(FAKE_START);
  const clock = resting(manual, manual.advance, 1_000);
  const line = lineOf(0);
  const daemon = await postedInWorld(
    await scratch(),
    await scratch(),
    manual,
    NONE,
    await staticRealRolesCode(),
    fakeSecretStore(),
    (world) => clock.world({ ...world, clock }),
    (toolkit) => (toolkit === "commands" ? line.client : undefined),
  );
  const home = await homeOf(daemon);
  await setHomeAutomations(daemon, "on");
  const agent = await startUnder(daemon, "agent", home);
  const token = tendyToken(daemon, daemon.program.launches().length - 1);
  const builds = async (): Promise<Json> =>
    (
      await rpc(daemon, "gate.judge", token, {
        tool: "Bash",
        input: { command: "bun run build" },
        call: "command",
        subject: "bun run build",
        cwd: daemon.under,
      })
    ).body as Json;

  const first = builds();
  await clock.passes(45_000);
  const refused = await first;
  const waits = (await linesOf(daemon)).find((one) => one.id === agent)!.state;
  line.hasRoomFor(1);
  await clock.passes(15_000);
  const told = await until(
    async () =>
      daemon.program
        .deliveries()
        .map((one) => one.text)
        .filter((words) => words.includes("It is your turn")),
    (words) => words.length > 0,
  );
  const again = await builds();
  await daemon.stop();
  expect(refused).toEqual({
    kind: "refuse",
    reason: expect.stringContaining("It is number 1 in line") as never,
  });
  expect(waits.kind).toBe("waits");
  expect(told).toEqual([expect.stringContaining("run `bun run build` now")]);
  expect(again).toEqual({ kind: "allow" });
});
