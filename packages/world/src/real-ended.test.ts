import { describe, expect, test } from "bun:test";
import { realpath } from "node:fs/promises";
import { tmpdir } from "node:os";

import { realWorld } from "./real";

const world = realWorld();
const ROOT = await realpath(tmpdir());
const at = {
  program: "/usr/bin/true",
  args: [],
  cwd: ROOT,
  env: [["PATH", "/usr/bin:/bin"]] as [string, string][],
  stdin: new Uint8Array(),
};

describe("a program that ends at once, the first this process starts", () => {
  test("is seen to end, in a group and piped", async () => {
    const group = await world.processes.group(at);
    if (group.kind !== "started") throw new Error(JSON.stringify(group));
    const piped = await world.processes.pipe(at);
    if (piped.kind !== "started") throw new Error(JSON.stringify(piped));
    await piped.piped.input.close();
    expect([
      await group.group.wait(),
      await piped.piped.group.wait(),
      await new Response(piped.piped.output).bytes(),
    ]).toEqual([
      { kind: "code", code: 0 },
      { kind: "code", code: 0 },
      new Uint8Array(),
    ]);
  }, 1_000);
});
