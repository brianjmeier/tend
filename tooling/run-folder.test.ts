import { afterEach, beforeEach, expect, test } from "bun:test";
import { existsSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";

import { REPO_ROOT } from "./toolchain";

type Ends = "passes" | "fails" | "waits";

const PROFILE = ".left.bun-chrome";
let temp: string;
let asked: Map<string, (temporary: string) => void>;
let server: Bun.Server<undefined>;

beforeEach(async () => {
  temp = mkdtempSync(join(tmpdir(), "runs-"));
  asked = new Map();
  server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch: async (request) => {
      const ends = new URL(request.url).pathname.slice(1);
      asked.get(ends)!(await request.text());
      return ends === "waits"
        ? new Promise<Response>(() => {})
        : new Response();
    },
  });
  await Bun.write(
    join(temp, "browser.test.ts"),
    `import { expect, test } from "bun:test";
     test("leaves a profile, as Chrome does", async () => {
       await Bun.write(process.env.TMPDIR + "/${PROFILE}/Default", "");
       await fetch(process.env.ASKS, { method: "POST", body: process.env.TMPDIR });
       expect(process.env.ASKS).toEndWith("passes");
     });`,
  );
});
afterEach(async () => {
  await server.stop(true);
  rmSync(temp, { recursive: true, force: true });
});

/** A `bun run test` whose one test has left its profile in `folder`. */
const started = async (ends: Ends) => {
  const { promise, resolve } = Promise.withResolvers<string>();
  asked.set(ends, resolve);
  const run = Bun.spawn(
    [
      ...[process.execPath, "tooling/tests.ts", "lane"],
      "--path-ignore-patterns=**/*.lane.test.ts",
      join(temp, "browser.test.ts"),
    ],
    {
      cwd: REPO_ROOT,
      env: { ...process.env, TMPDIR: temp, ASKS: `${server.url}${ends}` },
      stdio: ["ignore", "ignore", "ignore"],
    },
  );
  return { run, folder: await promise };
};

test("a run leaves nothing in the temporary folder, whether its tests pass or fail", async () => {
  for (const ends of ["passes", "fails"] as const) {
    const { run, folder } = await started(ends);
    expect(await run.exited).toBe(ends === "passes" ? 0 : 1);
    expect(folder).toStartWith(`${temp}/`);
    expect(existsSync(folder)).toBe(false);
  }
});

test.each(["SIGINT", "SIGTERM", "SIGHUP"] as const)(
  "a run ended by %s stops its tests and leaves nothing",
  async (signal) => {
    const { run, folder } = await started("waits");
    run.kill(signal);
    expect(await run.exited).not.toBe(0);
    expect(existsSync(folder)).toBe(false);
  },
);

test("the next run removes what a killed one left, and nothing of a run beside it", async () => {
  const beside = await started("waits");
  const killed = await started("waits");
  killed.run.kill("SIGKILL");
  await killed.run.exited;
  expect(existsSync(join(killed.folder, PROFILE))).toBe(true);

  const next = await started("passes");
  expect(await next.run.exited).toBe(0);
  expect(readdirSync(dirname(next.folder))).toEqual([basename(beside.folder)]);
  expect(existsSync(join(beside.folder, PROFILE))).toBe(true);
  beside.run.kill();
  await beside.run.exited;
});
