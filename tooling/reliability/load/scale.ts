// macOS. Run outside the sandbox for ps. Every benchmark launch, write,
// signal and cleanup occurs inside a fresh tooling/reliability/confined room.
import assert from "node:assert/strict";
import { loadavg } from "node:os";
import { readFile } from "node:fs/promises";
import { lines } from "../../../packages/programs/src/lines";
import { installUnder } from "../../../packages/world/src/install";
import { usage, checkShutdown } from "../support/processes";
import { REPO, type Daemon } from "../support/daemon";
import { waitForMemory } from "../support/pressure";
import { hostDigest, sameInputs } from "../support/bench-audit";
import { parameters } from "./scale-worker";

async function trial(count: number, waves: number | null, stop: boolean) {
  const pressureBefore = await waitForMemory(count);
  const loadBefore = loadavg()[0];
  const child = Bun.spawn(
    [
      REPO + "/tooling/reliability/confined",
      process.execPath,
      import.meta.dir +
        (count === 0
          ? "/scale-idle.ts"
          : stop
            ? "/fault.ts"
            : "/scale-worker.ts"),
      String(count),
      waves === null ? "60s" : String(waves),
    ],
    {
      env: { ...process.env, TMPDIR: "/tmp" },
      stdin: "pipe",
      stdout: "pipe",
      stderr: "inherit",
    },
  );
  let d: Daemon | undefined;
  let first: Awaited<ReturnType<typeof usage>> | undefined;
  let stats: object | undefined;
  let agents: number[] = [];
  let resources: object | undefined;
  let sampled = new Set<number>();
  const progress: object[] = [];
  try {
    for await (const line of lines(child.stdout)) {
      const m = JSON.parse(line);
      if (m.event === "begin") {
        assert(
          !d &&
            /^\/private\/tmp\/confined\.[A-Za-z0-9]{6}\/p3-[A-Za-z0-9]+\/u$/.test(
              m.under,
            ),
        );
        const { under, pid } = m;
        agents = m.pids;
        assert(agents.length === count && new Set(agents).size === count);
        const { socket } = installUnder(under);
        d = {
          under,
          pid,
          socket,
          app: await readFile(under + "/credentials/app", "utf8"),
          readyMs: 0,
          exited: child.exited,
        };
        first = await usage(d, count);
        sampled = first.pids;
        assert(agents.every((pid) => sampled.has(pid)));
        assert.equal(first.processes, 2 * count + 1);
        assert.equal(first.serviceProcesses, 1);
        child.stdin.write("sampled\n");
        await child.stdin.flush();
      } else if (m.event === "progress") {
        assert(d && first && waves === null && !resources);
        const current = await usage(d, count);
        assert.deepEqual(current.pids, first.pids);
        progress.push({
          wave: m.wave,
          elapsedMs: m.elapsedMs,
          daemonMiB: current.serviceMiB,
          treeMiB: current.treeMiB,
        });
      } else if (m.event === "end") {
        assert(d && first && !resources);
        assert.equal(m.pid, d.pid);
        assert.deepEqual(agents, m.pids);
        const last = await usage(d, count);
        sampled = last.pids;
        assert.deepEqual(first.pids, last.pids);
        assert(agents.every((pid) => sampled.has(pid)));
        assert.equal(last.serviceProcesses, 1);
        assert.equal(last.processes, 2 * count + 1);
        resources = {
          processes: last.processes,
          daemonCpuMs: last.serviceCpuMs - first.serviceCpuMs,
          treeCpuMs: last.treeCpuMs - first.treeCpuMs,
          daemonStartMiB: first.serviceMiB,
          treeStartMiB: first.treeMiB,
          daemonEndMiB: last.serviceMiB,
          treeEndMiB: last.treeMiB,
        };
        child.stdin.write("sampled\n");
        child.stdin.end();
      } else {
        assert(m.event === "complete" && resources && !stats);
        stats = m.sample;
      }
    }
    assert.equal(await child.exited, 0, "Benchmark worker failed");
    assert(stats && resources);
    return {
      agents: count,
      pressureBefore,
      loadBefore,
      loadAfter: loadavg()[0],
      progress,
      ...stats,
      ...resources,
    };
  } finally {
    child.stdin.end();
    await child.exited;
    if (sampled.size) await checkShutdown(sampled);
  }
}
const stop = process.argv[3] === "stop";
const idle =
  process.argv[2] === "0" && process.argv[3] === "idle" && !process.argv[4];
const { count, waves } = idle
  ? { count: 0, waves: 0 }
  : parameters(process.argv[2], stop ? "10" : process.argv[3], process.argv[4]);
if (stop) assert.equal(count, 10);
const report = await sameInputs(() => trial(count, waves, stop), hostDigest);
console.log(JSON.stringify({ bun: Bun.version, ...report }));
