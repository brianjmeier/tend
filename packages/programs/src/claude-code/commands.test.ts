import { expect, test } from "bun:test";
import { command } from "../../../world/src/index";
import { realWorld } from "../../../world/src/real";
import { commandRuns } from "./commands";

const runs = async (script: string): Promise<boolean> => {
  const world = realWorld();
  const started = await world.processes.pipe({
    ...command("bash", ["-c", script], "/"),
    env: Object.entries(world.env.vars()),
  });
  if (started.kind !== "started") throw new Error(started.kind);
  const { group, output } = started.piped;
  try {
    await output.getReader().read();
    return await commandRuns(world, group.id, new AbortController().signal);
  } finally {
    await group.kill();
  }
};

test("a command in a process group of its own runs; a server in the program's own group is no command", async () => {
  expect(
    await Promise.all([
      runs("set -m; sleep 5 >/dev/null & echo up; read -r; kill %1"),
      runs("sleep 5 >/dev/null & echo up; read -r"),
    ]),
  ).toEqual([true, false]);
});
