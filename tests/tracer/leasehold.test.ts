import { expect, test } from "bun:test";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { lines } from "../../packages/programs/src/lines";
import { MAIN } from "./daemon";

// A guest can lease before Home exists. After restart there may be no board
// or Tendy to ask for the inventory and wake the worker to reclaim its leases.
test("saved Leasehold state reopens on restart without a Home or any client", async () => {
  const under = await mkdtemp(join(tmpdir(), "lh-restart-"));
  const home = join(under, "leasehold");
  try {
    await mkdir(home, { mode: 0o700 });
    await writeFile(join(under, "tend-daemon-folder"), "");
    await writeFile(join(home, "state.json"), "{}", { mode: 0o600 });
    const daemon = Bun.spawn(
      [
        process.execPath,
        MAIN,
        "--under",
        under,
        "--code",
        resolve(import.meta.dir, "../.."),
        "--build",
        "tracer",
      ],
      {
        env: { HOME: under, PATH: process.env.PATH },
        stdin: "ignore",
        stdout: "pipe",
        stderr: "inherit",
      },
    );
    try {
      const line = await lines(daemon.stdout).next();
      expect(line.value).toContain("listening");
      const deadline = Date.now() + 5000;
      const lock = Bun.file(join(home, "daemon.lock"));
      while (!(await lock.exists()) && Date.now() < deadline)
        await Bun.sleep(25);
      expect(await lock.exists()).toBe(true);
    } finally {
      daemon.kill("SIGTERM");
      await daemon.exited;
    }
  } finally {
    await rm(under, { recursive: true, force: true });
  }
}, 20000);
