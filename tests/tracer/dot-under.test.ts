import { afterAll, beforeAll, expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";

import { lines } from "../../packages/programs/src/lines";
import { installForHome } from "../../packages/world/src/install";
import { CODE, DAEMON_ENV, MAIN } from "./daemon";

let root = "";

beforeAll(async () => {
  root = await mkdtemp("/tmp/tdu-");
});

afterAll(async () => {
  await rm(root, { recursive: true, force: true });
});

test("a daemon kept where a Linux home keeps data starts when it is told the worktree folder that home's install names", async () => {
  const placed = installForHome(root, "other");
  if (placed.kind === "refused") throw new Error(placed.why);
  const { dataDir, worktrees, socket } = placed.install;
  const daemon = Bun.spawn(
    [
      process.execPath,
      MAIN,
      "--under",
      dataDir,
      "--worktrees",
      worktrees,
      "--code",
      CODE,
      "--build",
      "tracer",
    ],
    { env: DAEMON_ENV, stdin: "ignore", stdout: "pipe", stderr: "pipe" },
  );
  try {
    const first = await lines(daemon.stdout).next();
    expect(
      first.value ?? `it ended: ${await new Response(daemon.stderr).text()}`,
    ).toContain(socket);
  } finally {
    daemon.kill("SIGTERM");
    await daemon.exited;
  }
}, 60_000);
