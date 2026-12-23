import { expect, test } from "bun:test";

import { TendyId } from "../../../../packages/protocol/src/index";
import { FAKE_START, fakeWorld } from "../../../../packages/world/src/fake";
import { openResources } from "./index";

test("a disk that does not answer is left out after 5 seconds, and the rest of the machine is still told", async () => {
  const { world, clock } = fakeWorld(FAKE_START);
  const reports: string[] = [];
  const resources = openResources({
    world: {
      ...world,
      files: { ...world.files, free: () => new Promise<number>(() => {}) },
    },
    under: "/tend",
    toolkits: () => [],
    hand: () => {
      throw new Error("no toolkit is read");
    },
    inputOf: () => null,
    press: () => {
      throw new Error("nothing is pressed");
    },
    report: (what, error) => void reports.push(`${what}: ${String(error)}`),
  });
  const read = resources.read(TendyId.spelled("t-home"));
  clock.advance(5_000);
  expect(await read).toEqual({
    load: { average: 1, cores: 8 },
    memory: { total: 32 * 2 ** 30, free: 16 * 2 ** 30 },
    disk: null,
    kinds: [],
  });
  expect(reports).toEqual([
    "reading how full this machine's disk is: Error: it did not answer in 5 s",
  ]);
});
