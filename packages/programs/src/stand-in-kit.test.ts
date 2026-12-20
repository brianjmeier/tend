import { describe, expect, test } from "bun:test";

import { runLine } from "./stand-in-kit";

describe("a command a stand-in runs", () => {
  test("is ended whole by its kill, a compound command's later parts included", async () => {
    const ran = runLine("sleep 30 & echo started; wait; echo done");
    const reader = ran.stdout.getReader();
    const first = new TextDecoder().decode((await reader.read()).value);
    ran.kill();
    const rest = await reader.read();
    expect([first, rest.done, (await ran.exited) !== 0]).toEqual([
      "started\n",
      true,
      true,
    ]);
  });
});
