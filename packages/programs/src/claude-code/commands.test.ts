import { expect, test } from "bun:test";
import { command } from "../../../world/src/index";
import { realWorld } from "../../../world/src/real";
import { commandsNow, type Commands } from "./commands";

const found = async (script: string): Promise<Commands> => {
  const world = realWorld();
  const started = await world.processes.pipe({
    ...command("bash", ["-c", script], "/"),
    env: Object.entries(world.env.vars()),
  });
  if (started.kind !== "started") throw new Error(started.kind);
  const { group, output } = started.piped;
  try {
    await output.getReader().read();
    return await commandsNow(world, group.id, new AbortController().signal);
  } finally {
    await group.kill();
  }
};

const DETACHED = "set -m; sleep 5 >/dev/null & echo up; wait";

test("a command the program started in a process group of its own runs; a server in the program's group, and what that server detached, are no commands", async () => {
  expect(
    await Promise.all([
      found(DETACHED),
      found("sleep 5 >/dev/null & echo up; wait"),
      found(`bash -c '${DETACHED}' & wait`),
    ]),
  ).toEqual(["running", "gone", "gone"]);
});
