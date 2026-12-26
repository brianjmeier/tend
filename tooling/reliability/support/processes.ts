import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { sender } from "../../../tests/tracer/daemon";
import type { Daemon } from "./daemon";

const snapshot = () => {
  const ps = Bun.spawnSync(["/bin/ps", "-A", "-o", "pid=,ppid=,rss=,time="]);
  if (!ps.success) throw new Error(ps.stderr.toString());
  return ps.stdout
    .toString()
    .trim()
    .split("\n")
    .map((line) => {
      const [pid, parent, rss, time] = line.trim().split(/\s+/);
      const cpuMs =
        1000 *
        time!
          .split(":")
          .reduce((total, field) => total * 60 + Number(field), 0);
      return {
        pid: Number(pid),
        parent: Number(parent),
        rssKiB: Number(rss),
        cpuMs,
      };
    });
};

export async function usage(
  { socket, app, under, pid }: Daemon,
  count: number,
) {
  const rows = snapshot();
  const roster = await sender(socket)("POST", "/v1/rpc/tendies.list", app, {});
  const agents = (roster.body as { id: string; role: string }[]).filter(
    (t) => t.role === "agent",
  );
  assert.equal(agents.length, count);
  const ids = await Promise.all(
    agents.map(async (agent) =>
      Number(await readFile(`${under}/work/${agent.id}/pid`, "utf8")),
    ),
  );
  return sample(rows, pid, ids);
}

function descendants(rows: ReturnType<typeof snapshot>, roots: number[]) {
  const found = new Set(roots);
  for (const parent of found)
    for (const row of rows) if (row.parent === parent) found.add(row.pid);
  return found;
}

export function sample(
  rows: ReturnType<typeof snapshot>,
  pid: number,
  agents: number[],
) {
  const pids = descendants(rows, [pid]);
  const tree = rows.filter((r) => pids.has(r.pid));
  assert.equal(tree.length, pids.size, "daemon missing from process sample");
  assert(tree.every((r) => Number.isFinite(r.cpuMs) && r.rssKiB > 0));
  assert.equal(new Set(agents).size, agents.length);
  for (const id of agents) {
    assert.equal(
      tree.find((child) => child.pid === id)?.parent,
      pid,
      "Unexpected Tendy process owner",
    );
  }
  // Service includes a Bun host if present. Tree includes the stand-ins and
  // their MCP helpers too. RSS double counts shared pages. The CPU sum covers
  // only the processes still running when the transcript checks complete.
  const workers = descendants(rows, agents);
  const service = tree.filter((row) => !workers.has(row.pid));
  return {
    pids,
    processes: tree.length,
    serviceProcesses: service.length,
    serviceMiB: service.reduce((sum, r) => sum + r.rssKiB, 0) / 1024,
    serviceCpuMs: Math.round(service.reduce((sum, r) => sum + r.cpuMs, 0)),
    treeMiB: tree.reduce((sum, r) => sum + r.rssKiB, 0) / 1024,
    treeCpuMs: Math.round(tree.reduce((sum, r) => sum + r.cpuMs, 0)),
  };
}

export async function checkShutdown(pids: Set<number>) {
  const deadline = performance.now() + 3000;
  while (snapshot().some((row) => pids.has(row.pid))) {
    if (performance.now() > deadline)
      throw new Error("A sampled process remained after shutdown");
    await Bun.sleep(30);
  }
}
