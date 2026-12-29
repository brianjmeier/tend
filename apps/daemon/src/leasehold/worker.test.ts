import { expect, test } from "bun:test";
import {
  copyFileSync,
  writeFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import type { Command, World } from "../../../../packages/world/src/index";
import {
  processesForAgents,
  realWorld,
} from "../../../../packages/world/src/real";
import { besideTend } from "../../../../packages/world/src/real-launch";
import { LEASE_WORKER, sdkFilesIn } from "../../../pack/src/index";
import { createDaemonRuntime } from "../scope/daemon-runtime";
import { superviseLeases } from "./worker";

const root = resolve(import.meta.dir, "../../../..");

function withOwn(
  world: World,
  under: string,
  vars: Readonly<Record<string, string>>,
): World {
  const config = join(under, "config");
  mkdirSync(config, { recursive: true });
  const own: Readonly<Record<string, string>> = {
    XDG_CONFIG_HOME: config,
    ...vars,
  };
  return {
    ...world,
    env: { ...world.env, var: (key) => own[key] ?? world.env.var(key) },
  };
}

async function until(done: () => boolean) {
  const end = Date.now() + 5000;
  while (!done()) {
    if (Date.now() >= end) throw new Error("Worker did not stop");
    await Bun.sleep(25);
  }
}

// Only the files in a release archive are present. This also checks the
// TypeScript loader under node_modules and restart after a broken pipe.
test("one private MCP worker for all four toolkits, with lazy startup and recovery", async () => {
  const under = mkdtempSync(join(tmpdir(), "lh-packed-"));
  const code = join(under, "code");
  const world = withOwn(realWorld(), under, {});
  const runtime = createDaemonRuntime();
  try {
    const sdk = await sdkFilesIn(world.files, root);
    expect(
      sdk.kind === "carried" &&
        sdk.paths.some((name) => name.startsWith("node_modules/leasehold/")),
    ).toBe(false);
    for (const name of LEASE_WORKER) {
      const path = join(code, name);
      mkdirSync(dirname(path), { recursive: true });
      copyFileSync(join(root, name), path);
    }
    const launched: string[] = [];
    const launch = Object.assign(
      (cmd: Command) => {
        launched.push(cmd.args.at(-1)!);
        return besideTend(cmd);
      },
      { isForAgents: true as const },
    );
    const worker = superviseLeases(
      { ...world, processes: processesForAgents(launch) },
      runtime.scope("serve"),
      code,
      under,
      () => {},
      (path) => Bun.which("node", { PATH: path }),
    );
    expect(worker.port("other")).toBeUndefined();
    const chrome = worker.port("browsers")!;
    const db = worker.port("databases")!;
    const server = worker.port("servers")!;
    const resources = worker.port("resources")!;
    const ctx = {
      owner: "agent",
      launch: { workspace: under, command: "node dev.mjs" },
      full: null,
    };
    expect(await chrome("held", {}, ctx)).toEqual([]);
    expect(await server("saved", {}, ctx)).toEqual([]);
    // Ending a Tendy that never leased anything must not require Node.
    expect(await server("release", { all: true }, ctx)).toEqual([]);
    expect(worker.pid()).toBeNull();
    writeFileSync(
      join(under, "dev.mjs"),
      "import {createServer} from 'node:http';createServer((q,r)=>r.end('ok')).listen(+process.env.PORT,'127.0.0.1')",
    );
    try {
      const active = await server(
        "lease",
        { variant: "dev", waitMs: 8000 },
        ctx,
      );
      expect(active).toMatchObject({ state: "ready" });
      const first = worker.pid()!;
      expect(first).toBeGreaterThan(1);
      expect(await db("held", {}, ctx)).toEqual([]);
      expect(await chrome("held", {}, ctx)).toEqual([]);
      expect(await server("held", {}, { owner: "other", full: null })).toEqual(
        [],
      );
      const slot = {
        owner: "agent",
        launch: { workspace: "/" },
        limit: 1,
        full: null,
      };
      expect(
        await resources("lease", { variant: "slot", waitMs: 8000 }, slot),
      ).toMatchObject({ state: "ready" });
      await resources("release", { all: true }, slot);
      const turns = worker.port("resources/agents")!;
      const busy = { ...slot, full: { loadPerCore: 0, memoryFreeMb: 0 } };
      expect(
        await turns("lease", { variant: "slot", waitMs: 0 }, busy),
      ).toMatchObject({
        state: "queued",
        lacks: "processor",
      });
      const resumed = await turns(
        "lease",
        { variant: "slot", waitMs: 8000 },
        slot,
      );
      expect(resumed).toMatchObject({ state: "ready" });
      expect(
        await turns(
          "lease",
          { variant: "slot", waitMs: 0 },
          { ...slot, owner: "peer" },
        ),
      ).toMatchObject({ state: "queued" });
      expect(worker.pid()).toBe(first);
      expect(existsSync(under + "/leasehold/leasehold.sock")).toBe(false);
      process.kill(first, "SIGKILL");
      await until(() => worker.pid() === null);
      // What Leasehold wrote down says what each lease was launched with, and reading it starts nothing.
      expect(await server("saved", {}, ctx)).toEqual([
        {
          id: (active as { id: string }).id,
          state: "ready",
          variant: "dev",
          launch: expect.objectContaining(ctx.launch),
        },
      ]);
      expect(await server("saved", {}, { owner: "other", full: null })).toEqual(
        [],
      );
      expect(await chrome("saved", {}, ctx)).toEqual([]);
      expect(worker.pid()).toBeNull();
      const recovered = await server("held", {}, ctx);
      expect(recovered).toMatchObject([
        { id: (active as { id: string }).id, state: "ready" },
      ]);
      expect(worker.pid()).not.toBe(first);
      expect(
        await turns("held", {}, { owner: "board", summary: true, full: null }),
      ).toMatchObject([
        { owner: "agent", state: "ready" },
        { owner: "peer", state: "queued" },
      ]);
      await turns("release", { all: true }, slot);
      await turns("release", { all: true }, { ...slot, owner: "peer" });

      expect(launched).toEqual(["--supervised", "--supervised"]);
    } finally {
      await server("release", { all: true }, ctx);
    }
    expect(await server("saved", {}, ctx)).toEqual([]);
    await runtime.dispose();
    expect(worker.pid()).toBeNull();
    writeFileSync(join(under, "leasehold", "state.json"), "{}");
    await expect(server("saved", {}, ctx)).rejects.toThrow("cannot be read");
    await expect(chrome("held", {}, ctx)).rejects.toThrow("stopping");
  } finally {
    await runtime.dispose();
    rmSync(under, { recursive: true, force: true });
  }
}, 20000);

test("an old Node reports the required version only when a worker is needed", async () => {
  const under = mkdtempSync(join(tmpdir(), "lh-node-"));
  const runtime = createDaemonRuntime();
  const world = realWorld();
  try {
    writeFileSync(
      join(under, "node"),
      '#!/bin/sh\ntouch "$0.used"\nif [ "$1" = "--version" ]; then echo v20.18.0; exit 0; fi\nexit 1\n',
      { mode: 0o700 },
    );
    const worker = superviseLeases(
      {
        ...withOwn(world, under, { PATH: under + ":/usr/bin:/bin" }),
        processes: processesForAgents(besideTend),
      },
      runtime.scope("serve"),
      root,
      under,
      () => {},
      (path) => Bun.which("node", { PATH: path }),
    );
    const server = worker.port("servers")!;
    const owner = { owner: "guest", full: null };
    expect(await server("held", {}, owner)).toEqual([]);
    expect(existsSync(join(under, "node.used"))).toBe(false);
    await expect(server("lease", { variant: "dev" }, owner)).rejects.toThrow(
      "Node.js 22.18 or newer",
    );
  } finally {
    await runtime.dispose();
    rmSync(under, { recursive: true, force: true });
  }
});
