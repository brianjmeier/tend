import { expect, test } from "bun:test";
import { FAKE_START, fakeWorld } from "../../../../packages/world/src/fake";
import { createDaemonRuntime } from "../scope/daemon-runtime";
import { FULL } from "./full";
import { superviseLeases } from "./worker";

test("an enabled queue reports missing Node even with no saved leases, and recovers without starting a worker", async () => {
  const { world } = fakeWorld(FAKE_START);
  const runtime = createDaemonRuntime();
  let node: string | null = null;
  const worker = superviseLeases(
    {
      ...world,
      env: { ...world.env, var: () => "/tools" },
      processes: {
        ...world.processes,
        words: Object.assign(
          () => {
            throw new Error("an inventory must not start a worker");
          },
          { isForAgents: true as const },
        ),
      },
    },
    runtime.scope("serve"),
    "/code",
    "/tend",
    () => {},
    () => node,
  );
  const read = (full: typeof FULL | null) =>
    worker.port("resources")!("held", {}, { owner: "board", full });
  try {
    expect(await read(null)).toEqual([]);
    await expect(read(FULL)).rejects.toThrow("need Node.js 22.18 or newer");
    node = "/tools/node";
    expect(await read(FULL)).toEqual([]);
    expect(worker.pid()).toBeNull();
  } finally {
    await runtime.dispose();
  }
});
