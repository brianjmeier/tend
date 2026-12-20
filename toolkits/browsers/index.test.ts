import { describe, expect, test } from "bun:test";

import {
  BUILD_LOOK_MS,
  defineRole,
  IDLE_LOOK_MS,
  MINUTE,
  SWEEP_LOOK_MS,
  type Answer,
  type Json,
  type Tend,
  type TendyId,
} from "tend";
import { garden } from "tend/testing";

import browsers from "./index";

const CALLS = [
  "browsers.lease",
  "browsers.held",
  "browsers.release",
  "browsers.releaseFor",
  "browsers.keep",
  "browsers.using",
];

const worker = defineRole({
  id: "worker",
  tools: CALLS,
  listens: [],
  skills: [],
  settings: [],
  secrets: [],
  board: "board.garden",
  helpers: [],
  carries: [],
  worksIn: { kind: "folder" },
  programTools: "all",
  palette: "role-1",
  offeredFirst: false,
});

const CHROME = "/usr/bin/chromium";
const enc = (text: string): Uint8Array => new TextEncoder().encode(text);
const okJson = (value: unknown) =>
  ({
    kind: "response",
    status: 200,
    headers: [["content-type", "application/json"]],
    body: enc(JSON.stringify(value)),
  }) as const;
const ends = (code: number, stdout: string, stderr = "") =>
  ({
    kind: "ends",
    output: {
      exit: { kind: "code", code },
      stdout: enc(stdout),
      stderr: enc(stderr),
    },
  }) as const;

const leaseOf = (answer: Answer): Record<string, Json> => {
  if (answer.kind !== "done")
    throw new Error(`expected done, got ${JSON.stringify(answer)}`);
  return answer.done.lease as Record<string, Json>;
};

const idOf = (tend: Tend): TendyId => {
  if (tend.caller.who.kind !== "tendy") throw new Error("not a Tendy");
  return tend.caller.who.tendy;
};

const look = async (
  g: ReturnType<typeof garden>,
  ms: number,
): Promise<void> => {
  await g.advance(ms);
  await g.acted();
};

const respondCdp = (
  g: ReturnType<typeof garden>,
  port: number,
  times = 15,
): void => {
  for (let i = 0; i < times; i += 1) {
    g.world.http.respond(
      "GET",
      `http://127.0.0.1:${port}/json/version`,
      okJson({
        webSocketDebuggerUrl: `ws://127.0.0.1:${port}/devtools/browser/1`,
      }),
    );
    g.world.http.respond(
      "GET",
      `http://127.0.0.1:${port}/json/list`,
      okJson([{ id: "tab-1" }]),
    );
  }
};

const setup = async (overrides: Record<string, Json> = {}) => {
  const g = garden({ toolkits: [browsers], roles: [worker] });
  await g.world.files.writeAtomic(CHROME, enc("#!/bin/sh\n"));
  g.choose("browsers.cli", CHROME);
  for (const [k, v] of Object.entries(overrides)) g.choose(k, v);
  g.world.processes.script(CHROME, { kind: "runs" });
  g.world.processes.script("ps", ends(0, "102400\n"));
  respondCdp(g, 19222);
  return g;
};

describe("browsers lease pool", () => {
  test("leases a headless browser, starts it in a process group, mails its CDP URL, and releases cleanly", async () => {
    const g = await setup();
    const w = g.wear("worker");
    const asked = leaseOf(
      await w.call("browsers.lease", { needs: "headless" }),
    );
    expect(asked.kind).toBe("building");

    await look(g, BUILD_LOOK_MS);
    const held = leaseOf(await w.call("browsers.held", {}));
    expect(held.kind).toBe("ready");
    const connect = held.connect as Record<string, Json>;
    expect(connect.cdpUrl).toBe("http://127.0.0.1:19222");
    expect(connect.wsEndpoint).toBe("ws://127.0.0.1:19222/devtools/browser/1");
    expect(
      g.record().mails.some((m) => m.body.includes("chromium.connectOverCDP")),
    ).toBe(true);

    await w.call("browsers.release", {});
    await look(g, BUILD_LOOK_MS);
    expect(leaseOf(await w.call("browsers.held", {})).kind).toBe("none");
  });

  test("the shared Chrome launcher preserves the Tend owner and isolates headed profiles", async () => {
    const g = await setup();
    const worker = g.wear("worker");
    await worker.call("browsers.lease", { needs: "headed" });
    await look(g, BUILD_LOOK_MS);
    const args = g.world.processes
      .ran()
      .find((cmd) => cmd.program === CHROME)!.args;
    expect(args).toContain("--remote-debugging-address=127.0.0.1");
    expect(args).toContain("--remote-debugging-port=19222");
    expect(args).toContain(`--tend-browser-lease=${idOf(worker)}`);
    expect(
      args.some(
        (arg) => arg.startsWith("--user-data-dir=") && arg.endsWith("/profile"),
      ),
    ).toBe(true);
    expect(args.some((arg) => arg.startsWith("--headless"))).toBe(false);
  });

  test("auto-detects Playwright's bundled Chromium when browsers.cli is empty", async () => {
    const g = garden({ toolkits: [browsers], roles: [worker] });
    const pwChrome =
      "/home/dev/.cache/ms-playwright/chromium-1148/chrome-linux/chrome";
    g.world.env.set("HOME", "/home/dev");
    await g.world.files.writeAtomic(pwChrome, enc("#!/bin/sh\n"));
    g.world.processes.script(pwChrome, { kind: "runs" });
    g.world.processes.script("ps", ends(0, "102400\n"));
    respondCdp(g, 19222);

    const w = g.wear("worker");
    await w.call("browsers.lease", { needs: "headless" });
    await look(g, BUILD_LOOK_MS);
    expect(leaseOf(await w.call("browsers.held", {})).kind).toBe("ready");
    expect(g.world.processes.ran().some((c) => c.program === pwChrome)).toBe(
      true,
    );
  });

  test("wraps Chromium in systemd-run --user --scope with MemoryMax on Linux systemd hosts", async () => {
    const g = await setup({ "browsers.maxMemoryMb": 1536 });
    g.world.env.set("XDG_RUNTIME_DIR", "/run/user/1000");
    await g.world.files.writeAtomic("/usr/bin/systemd-run", enc("#!/bin/sh\n"));
    await g.world.files.createDirAll("/run/systemd/system");
    g.world.processes.script("/usr/bin/systemd-run", { kind: "runs" });

    const w = g.wear("worker");
    await w.call("browsers.lease", { needs: "headless" });
    await look(g, BUILD_LOOK_MS);
    expect(leaseOf(await w.call("browsers.held", {})).kind).toBe("ready");
    const launch = g.world.processes
      .ran()
      .find((c) => c.program === "/usr/bin/systemd-run");
    expect(launch?.args.slice(0, 7)).toEqual([
      "--user",
      "--scope",
      "-p",
      "MemoryMax=1536M",
      "-p",
      "MemorySwapMax=0",
      "--",
    ]);
    expect(launch?.args[7]).toBe(CHROME);
  });

  test("falls back to direct process group when systemd-run fails", async () => {
    const g = await setup();
    g.world.env.set("XDG_RUNTIME_DIR", "/run/user/1000");
    await g.world.files.writeAtomic("/usr/bin/systemd-run", enc("#!/bin/sh\n"));
    await g.world.files.createDirAll("/run/systemd/system");
    g.world.processes.script(
      "/usr/bin/systemd-run",
      ends(1, "", "Failed to connect to bus"),
    );

    const w = g.wear("worker");
    await w.call("browsers.lease", { needs: "headless" });
    await look(g, BUILD_LOOK_MS);
    expect(leaseOf(await w.call("browsers.held", {})).kind).toBe("ready");
    expect(g.world.processes.ran().some((c) => c.program === CHROME)).toBe(
      true,
    );
  });

  test("enforces maxRunning concurrency cap and starts the waiter once the holder releases", async () => {
    const g = await setup({ "browsers.maxRunning": 1 });
    const first = g.wear("worker");
    const second = g.wear("worker");
    await first.call("browsers.lease", { needs: "headless" });
    await look(g, BUILD_LOOK_MS);
    expect(leaseOf(await first.call("browsers.held", {})).kind).toBe("ready");

    await second.call("browsers.lease", { needs: "headless" });
    await look(g, BUILD_LOOK_MS);
    const waiting = leaseOf(await second.call("browsers.held", {}));
    expect(waiting.kind).toBe("building");
    expect(waiting.waits).not.toBeNull();

    await first.call("browsers.release", {});
    await look(g, BUILD_LOOK_MS);
    await look(g, BUILD_LOOK_MS);
    expect(leaseOf(await first.call("browsers.held", {})).kind).toBe("none");
    expect(leaseOf(await second.call("browsers.held", {})).kind).toBe("ready");
  });

  test("auto-releases an idle browser after browsers.idleLimit", async () => {
    const g = await setup({ "browsers.idleLimit": 2 * MINUTE });
    const w = g.wear("worker");
    await w.call("browsers.lease", { needs: "headless" });
    await look(g, BUILD_LOOK_MS);
    expect(leaseOf(await w.call("browsers.held", {})).kind).toBe("ready");

    await look(g, 2 * MINUTE + IDLE_LOOK_MS);
    await look(g, BUILD_LOOK_MS);
    expect(leaseOf(await w.call("browsers.held", {})).kind).toBe("none");
  });

  test("stops a browser that exceeds browsers.maxMemoryMb and mails the holder", async () => {
    const g = await setup({ "browsers.maxMemoryMb": 512 });
    const w = g.wear("worker");
    await w.call("browsers.lease", { needs: "headless" });
    await look(g, BUILD_LOOK_MS);
    expect(leaseOf(await w.call("browsers.held", {})).kind).toBe("ready");

    // Simulate 800 MB RSS (819200 KB)
    g.world.processes.script("ps", ends(0, "819200\n"));
    await look(g, IDLE_LOOK_MS);
    const after = leaseOf(await w.call("browsers.held", {}));
    expect(after.kind).toBe("failed");
    expect(String(after.why)).toContain("512 MB memory limit");
  });

  test("sweeps orphaned Chrome processes carrying --tend-browser-lease after the grace period", async () => {
    const g = await setup();
    g.wear("worker");
    g.world.processes.scriptArgs(
      "ps",
      ["-ax", "-o", "pgid=,command="],
      ends(0, "4242 /usr/bin/chromium --tend-browser-lease=t-orphan\n"),
    );
    g.world.processes.scriptArgs("kill", ["-9", "-4242"], ends(0, ""));
    await look(g, SWEEP_LOOK_MS);
    await look(g, SWEEP_LOOK_MS);
    const killed = g.world.processes
      .ran()
      .filter((c) => c.program === "kill" && c.args.includes("-4242"));
    expect(killed.length).toBe(1);
  });

  test("immediately tears down a Tendy's browser when the Tendy ends, even with no other Tendy running", async () => {
    const g = await setup();
    const w = g.wear("worker");
    const id = idOf(w);
    await w.call("browsers.lease", { needs: "headless" });
    await look(g, BUILD_LOOK_MS);
    expect(leaseOf(await w.call("browsers.held", {})).kind).toBe("ready");

    await g.leave(id, { kind: "person" });
    const published = g.published("browsers.leases") as {
      readonly items: readonly unknown[];
    } | null;
    expect(published?.items ?? []).toEqual([]);
  });
});
