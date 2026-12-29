// Opt-in integration run. Uses a temporary Tend home, a local Git fixture,
// a stand-in program and real Chrome, Docker, Supabase, Auth and REST.
import { Client } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { resolve } from "node:path";
import {
  GATE_SAFETY,
  GATE_WORDS,
  startedBy,
  type Answer,
  type Json,
} from "../packages/protocol/src/index";
import { limitId } from "../packages/tend/src/leases/kinds";
import {
  DAEMON_ENV,
  MAIN,
  PROGRAM,
  programmed,
  sender,
  standingIn,
} from "../tests/tracer/daemon";

const root = resolve(import.meta.dir, "..");
const temp = mkdtempSync("/tmp/tend-leasehold-");
const under = temp + "/u";
const project = temp + "/project";
const socket = under + "/daemon.sock";
const noDaemon = temp + "/no-daemon";
const clients: Client[] = [];
let workerPid: number | undefined;
function workerOf(pid: number) {
  const rows = execFileSync("ps", ["-axo", "pid=,ppid=,command="], {
    encoding: "utf8",
  })
    .trim()
    .split("\n");
  const found = rows.flatMap((line) => {
    const match = /^\s*(\d+)\s+(\d+)\s+(.+)$/.exec(line);
    return match &&
      Number(match[2]) === pid &&
      match[3]!.endsWith("/leasehold/bin/run.mjs mcp --supervised")
      ? [Number(match[1])]
      : [];
  });
  assert.equal(
    found.length,
    1,
    "expected one supervised Leasehold child of Tend",
  );
  return found[0]!;
}
const gone = (pid: number) => {
  try {
    process.kill(pid, 0);
    return false;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === "ESRCH";
  }
};
const until = async (
  label: string,
  ready: () => Promise<boolean> | boolean,
) => {
  const end = Date.now() + 180000;
  while (!(await ready())) {
    if (Date.now() > end) throw new Error("Timed out waiting for " + label);
    await Bun.sleep(500);
  }
};

type Lease = {
  id: string;
  state: string;
  position: number | null;
  outputs: Record<string, string>;
};
async function connect(token?: string) {
  const client = new Client({ name: "leasehold-test", version: "1" });
  clients.push(client);
  await client.connect(
    new StdioClientTransport({
      command: resolve(root, "node_modules/.bin/leasehold"),
      args: ["mcp", "--tend"],
      cwd: project,
      env: {
        PATH: process.env.PATH!,
        LEASEHOLD_TEND_SOCKET: socket,
        LEASEHOLD_HOME: noDaemon,
        ...(token ? { TEND_TENDY_TOKEN: token } : {}),
      },
    }),
  );
  return {
    close: () => client.close(),
    call: async (name: string, args: Record<string, unknown>) => {
      const result = await client.callTool(
        { name, arguments: args },
        { timeout: 200000 },
      );
      assert.ok(!result.isError, "tool failed: " + name);
      return (result.structuredContent as { result: Lease }).result;
    },
  };
}

function seed() {
  mkdirSync(project);
  const run = (binary: string, ...args: string[]) =>
    execFileSync(binary, args, { cwd: project, stdio: "ignore" });
  run("supabase", "init", "--yes");
  mkdirSync(project + "/supabase/migrations", { recursive: true });
  writeFileSync(
    project + "/supabase/migrations/20261220000000_smoke.sql",
    `
    create table public.leasehold_test(id int primary key,value text);
    insert into public.leasehold_test values(1,'shared');
    grant select on public.leasehold_test to service_role;
  `,
  );
  writeFileSync(
    project + "/dev.mjs",
    "import {createServer} from 'node:http';createServer((q,r)=>r.end('leased')).listen(+process.env.PORT,'127.0.0.1')",
  );
  run("git", "init", "-b", "main");
  run("git", "add", "supabase/config.toml", "supabase/migrations", "dev.mjs");
  run(
    "git",
    "-c",
    "user.name=Test",
    "-c",
    "user.email=test@example.invalid",
    "-c",
    "commit.gpgsign=false",
    "commit",
    "-m",
    "fixture",
  );
  run("git", "clone", "--bare", project, temp + "/fixture.git");
  writeFileSync(temp + "/program", PROGRAM, { mode: 0o700 });
}

async function verify() {
  const appFile = under + "/credentials/app";
  await until("Tend", () => existsSync(appFile));
  const app = readFileSync(appFile, "utf8");
  const send = sender(socket);
  const appCall = async (name: string, body: Json) =>
    (await send("POST", "/v1/rpc/" + name, app, body)).body;
  await programmed(socket, app, standingIn(temp + "/program", ["local"]));
  const entries = (await appCall("tendies.list", {})) as {
    id: string;
    parent: string | null;
  }[];
  const home = entries.find((entry) => entry.parent === null)!.id;
  // Test-only settings on the freshly created, private daemon.
  for (const [id, value] of [
    ["repository", "file://" + temp + "/fixture.git"],
    ["gate.safety", "yolo"],
    ["roles.carry", [{ role: "builder", toolkit: "databases" }]],
    ["automations", "on"],
    ["servers.command", "node dev.mjs"],
    [
      "databases.checkout",
      {
        envFile: ".env.leasehold-test",
        env: { DATABASE_URL: "{dbUrl}" },
        seed: [
          "sh",
          "-c",
          'test -n "$DATABASE_URL" && echo seeded >> .leasehold-seed',
        ],
        seedNeeds: "db",
        seedRequires: "",
      },
    ],
  ] as const)
    assert.equal(
      (
        (await appCall("settings.write", {
          id,
          value,
          tendy: home,
          path: [],
          ...(id === GATE_SAFETY && value === "yolo"
            ? { typed: GATE_WORDS }
            : {}),
        })) as Answer
      ).kind,
      "done",
      id,
    );
  for (const kind of ["browsers", "databases"] as const) {
    const id = limitId(kind, "maxRunning");
    const written = await appCall("settings.writeHere", {
      id,
      value: 1,
      path: [],
    });
    assert.equal((written as Answer).kind, "done", id);
  }
  const builder = startedBy(
    (await appCall("tendies.start", {
      name: null,
      role: "builder",
      parent: home,
      brief: "test resource pools",
      machine: "local",
      route: null,
      works: { kind: "garden" },
      once: null,
      reads: { kind: "tip" },
      tells: "nobody",
      reach: "all",
    })) as Answer,
  );
  assert.ok(builder);
  const tokenFile = under + "/worktrees/" + builder + "/token";
  await until("the stand-in", () => existsSync(tokenFile));
  const token = readFileSync(tokenFile, "utf8");
  const native = async (call: string, input: Json = {}) => {
    const result = (
      await send("POST", "/v1/rpc/tools.call", token, { call, input })
    ).body as Answer;
    assert.equal(result.kind, "done", call);
    return result.done.lease as
      { kind: string; connect: Record<string, string> } | undefined;
  };
  const external = await connect();
  const attached = await connect(token);
  const dev = await native("servers.lease", { name: "dev" });
  assert.ok(dev);
  try {
    await until(
      "native server",
      async () => (await native("servers.held"))?.kind === "ready",
    );
    const url = (await native("servers.held"))!.connect.url!;
    assert.equal(await (await fetch(url)).text(), "leased");
    const same = await attached.call("lease", { pool: "server" });
    assert.equal(same.outputs.URL, url);
    workerPid = workerOf(daemon.pid);
    console.log("Development server and attached client used the same URL");
  } finally {
    await native("servers.release");
  }
  for (const [tool, pool, variant] of [
    ["browsers", "chrome", "headless"],
    ["databases", "supabase", "full"],
  ] as const) {
    await native(tool + ".lease", { needs: variant });
    try {
      await until("native " + pool, async () => {
        const state = (await native(tool + ".held"))?.kind;
        assert.notEqual(state, "failed");
        return state === "ready";
      });
      const ready = (await native(tool + ".held"))!.connect;
      const worker = workerOf(daemon.pid);
      workerPid ??= worker;
      assert.equal(worker, workerPid);
      assert.ok(existsSync(under + "/leasehold/state.json"));
      const current = await attached.call("lease", { pool });
      assert.equal(current.state, "ready");
      if (pool === "chrome")
        assert.ok(current.outputs.CDP_WS_ENDPOINT === ready.wsEndpoint);
      else assert.ok(current.outputs.DATABASE_URL === ready.dbUrl);
      const queued = await external.call("lease", { pool, variant, waitMs: 0 });
      assert.equal(queued.state, "queued");
      assert.equal(queued.position, 1);
      console.log(
        pool,
        "reused the Tendy connection and queued an independent client",
      );
      const checkout: string = under + "/worktrees/" + builder;
      if (pool === "supabase") {
        const env: string = readFileSync(
          checkout + "/.env.leasehold-test",
          "utf8",
        );
        assert.ok(
          env.includes("DATABASE_URL=" + ready.dbUrl),
          "native checkout URL mismatch",
        );
        assert.equal(
          readFileSync(checkout + "/.leasehold-seed", "utf8"),
          "seeded\n",
        );
        await attached.close();
        assert.equal((await native("databases.held"))?.kind, "ready");
      }
      await native(tool + ".release");
      const next = await external.call("lease_wait", {
        lease: queued.id,
        waitMs: 180000,
      });
      assert.equal(next.state, "ready");
      if (pool === "chrome")
        assert.ok((await fetch(next.outputs.CDP_URL + "/json/version")).ok);
      else {
        assert.ok(
          next.outputs.DATABASE_URL !== ready.dbUrl,
          "a different holder must have private credentials",
        );
        assert.ok(
          !existsSync(project + "/.env.leasehold-test") &&
            !existsSync(project + "/.leasehold-seed"),
          "guest inherited the native checkout",
        );
        assert.ok(
          !existsSync(checkout + "/.env.leasehold-test"),
          "native env was not cleaned up",
        );
        await verifySupabase(next);
      }
      const again = await external.call("lease", { pool, variant });
      assert.equal(again.id, next.id);
      assert.ok(JSON.stringify(again.outputs) === JSON.stringify(next.outputs));
      if (pool === "supabase")
        await external.call("release", { lease: next.id });
    } finally {
      if ((await native(tool + ".held"))?.kind !== "none")
        await native(tool + ".release");
    }
  }
  assert.equal(workerOf(daemon.pid), workerPid);
  assert.ok(!existsSync(under + "/leasehold/leasehold.sock"));
  assert.ok(!existsSync(noDaemon + "/daemon.log"));
}

async function verifySupabase(lease: Lease) {
  const values = lease.outputs;
  const url = new URL(values.DATABASE_URL!);
  const result = execFileSync(
    "psql",
    [
      "-X",
      "-Atqc",
      "insert into public.leasehold_test values(2,'verified'); select value from public.leasehold_test where id=1",
    ],
    {
      encoding: "utf8",
      env: {
        PATH: process.env.PATH,
        PGHOST: url.hostname,
        PGPORT: url.port,
        PGUSER: url.username,
        PGPASSWORD: decodeURIComponent(url.password),
        PGDATABASE: "postgres",
      },
    },
  );
  assert.equal(result.trim(), "shared");
  const api = values.SUPABASE_URL!;
  assert.ok(
    (
      await fetch(api + "/auth/v1/health", {
        headers: { apikey: values.SUPABASE_ANON_KEY! },
      })
    ).ok,
  );
  const key = values.SUPABASE_SERVICE_ROLE_KEY!;
  const rest = await fetch(
    api + "/rest/v1/leasehold_test?id=eq.2&select=value",
    { headers: { apikey: key, authorization: "Bearer " + key } },
  );
  assert.equal(rest.status, 200);
  assert.deepEqual(await rest.json(), [{ value: "verified" }]);
  console.log("Supabase migration, direct SQL, Auth and REST passed");
}

seed();
const daemon = Bun.spawn(
  [
    process.execPath,
    MAIN,
    "--under",
    under,
    "--code",
    root,
    "--build",
    "leasehold-test",
  ],
  { env: DAEMON_ENV, stdin: "ignore", stdout: "ignore", stderr: "inherit" },
);
try {
  await verify();
} finally {
  await Promise.allSettled(clients.map((client) => client.close()));
  try {
    await until("resource teardown", () => {
      const file = under + "/leasehold/state.json";
      if (!existsSync(file)) return true;
      const { instances, leases } = JSON.parse(readFileSync(file, "utf8")) as {
        instances: Record<string, { state: string }>;
        leases: Record<string, { state: string }>;
      };
      return (
        Object.values(instances).every(
          (one) => one.state === "stopped" || one.state === "failed",
        ) &&
        Object.values(leases).every(
          (one) => one.state === "released" || one.state === "failed",
        )
      );
    });
  } finally {
    daemon.kill("SIGTERM");
    await daemon.exited;
    if (workerPid)
      await until("worker exit with supervisor", () => gone(workerPid!));
  }
  rmSync(temp, { recursive: true, force: true });
}
console.log(
  "All checks passed. One Leasehold worker served all three pools and exited with Tend.",
);
