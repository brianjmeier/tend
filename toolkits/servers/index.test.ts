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

import servers from "./index";

const CALLS = [
  "servers.lease",
  "servers.held",
  "servers.release",
  "servers.releaseFor",
  "servers.keep",
  "servers.using",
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

const enc = (text: string): Uint8Array => new TextEncoder().encode(text);
const okHtml = {
  kind: "response",
  status: 200,
  headers: [["content-type", "text/html"]],
  body: enc("ok"),
} as const;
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

const withWorktree = (g: ReturnType<typeof garden>, tend: Tend): void => {
  const id = idOf(tend);
  const entry = g.roster.roster().entries.find((one) => one.id === id)!;
  g.roster.put({ ...entry, worktree: `/work/${id}` });
};

const setup = (overrides: Record<string, Json> = {}) => {
  const g = garden({ toolkits: [servers], roles: [worker] });
  g.choose("servers.command", "bun run dev --port {{port}}");
  for (const [k, v] of Object.entries(overrides)) g.choose(k, v);
  g.world.processes.script("sh", { kind: "runs" });
  g.world.processes.script("ps", ends(0, "65536\n"));
  for (let i = 0; i < 15; i += 1)
    g.world.http.respond("GET", "http://127.0.0.1:14000/", okHtml);
  return g;
};

describe("servers lease pool", () => {
  test("leases a dev server on an isolated port, expands {{port}}, and releases cleanly", async () => {
    const g = setup();
    const w = g.wear("worker");
    withWorktree(g, w);
    expect(leaseOf(await w.call("servers.lease", { name: "web" })).kind).toBe(
      "building",
    );

    await look(g, BUILD_LOOK_MS);
    const held = leaseOf(await w.call("servers.held", {}));
    expect(held.kind).toBe("ready");
    const connect = held.connect as Record<string, Json>;
    expect(connect.port).toBe(14000);
    expect(connect.url).toBe("http://127.0.0.1:14000");

    const started = g.world.processes.ran().find((c) => c.program === "sh");
    expect(started?.args).toEqual(["-c", "bun run dev --port 14000"]);
    expect(started?.env).toContainEqual(["PORT", "14000"]);

    await w.call("servers.release", {});
    await look(g, BUILD_LOOK_MS);
    expect(leaseOf(await w.call("servers.held", {})).kind).toBe("none");
  });

  test("refuses when servers.command is not configured", async () => {
    const g = setup({ "servers.command": "" });
    const w = g.wear("worker");
    withWorktree(g, w);
    const answer = await w.call("servers.lease", { name: "web" });
    expect(answer.kind).toBe("refused");
  });

  test("auto-releases an idle dev server after servers.idleLimit", async () => {
    const g = setup({ "servers.idleLimit": 2 * MINUTE });
    const w = g.wear("worker");
    withWorktree(g, w);
    await w.call("servers.lease", { name: "web" });
    await look(g, BUILD_LOOK_MS);
    expect(leaseOf(await w.call("servers.held", {})).kind).toBe("ready");

    await look(g, 2 * MINUTE + IDLE_LOOK_MS);
    await look(g, BUILD_LOOK_MS);
    expect(leaseOf(await w.call("servers.held", {})).kind).toBe("none");
  });

  test("stops a dev server that exceeds servers.maxMemoryMb", async () => {
    const g = setup({ "servers.maxMemoryMb": 512 });
    const w = g.wear("worker");
    withWorktree(g, w);
    await w.call("servers.lease", { name: "web" });
    await look(g, BUILD_LOOK_MS);
    expect(leaseOf(await w.call("servers.held", {})).kind).toBe("ready");

    g.world.processes.script("ps", ends(0, "819200\n"));
    await look(g, IDLE_LOOK_MS);
    const after = leaseOf(await w.call("servers.held", {}));
    expect(after.kind).toBe("failed");
    expect(String(after.why)).toContain("512 MB memory limit");
  });

  test("immediately tears down a Tendy's server when the Tendy ends", async () => {
    const g = setup();
    const w = g.wear("worker");
    withWorktree(g, w);
    const id = idOf(w);
    await w.call("servers.lease", { name: "web" });
    await look(g, BUILD_LOOK_MS);
    expect(leaseOf(await w.call("servers.held", {})).kind).toBe("ready");

    await g.leave(id, { kind: "person" });
    const published = g.published("servers.leases") as {
      readonly items: readonly unknown[];
    } | null;
    expect(published?.items ?? []).toEqual([]);
  });

  test("sweeps orphaned server folders with stale group.txt after the grace period", async () => {
    const g = setup();
    g.wear("worker");
    const folder = "/machines/mac/toolkits/servers";
    await g.world.files.writeAtomic(
      `${folder}/t-orphan/group.txt`,
      enc("9999@1"),
    );
    await look(g, SWEEP_LOOK_MS);
    await look(g, SWEEP_LOOK_MS);
    expect((await g.world.files.kind(`${folder}/t-orphan`)).kind).toBe(
      "missing",
    );
  });
});
