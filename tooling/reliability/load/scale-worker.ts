// Runs only inside tooling/reliability/confined. No credentials are logged.
import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { join } from "node:path";
import { runAgents, WAVES } from "../../bench-agents";
import { observed } from "../support/bench";
import { withDaemon, bounded } from "../support/daemon";
import { rpcFor } from "../support/client";
import { audit } from "../support/bench-audit";
import { inGarden } from "../support/recovery";
import { lines } from "../../../packages/programs/src/lines";

export function distribution(values: readonly number[]) {
  assert(
    values.length && values.every((n) => Number.isFinite(n) && n >= 0),
    "Missing or invalid timing",
  );
  const sorted = values.slice().sort((a, b) => a - b);
  const nearest = (pct: number) => sorted[Math.ceil(pct * sorted.length) - 1]!;
  return {
    samples: sorted.length,
    p50: nearest(0.5),
    p95: nearest(0.95),
    p99: nearest(0.99),
    max: nearest(1),
  };
}

// Called only after the transcript audit has checked all row kinds, IDs and text.
export function spans(rows: { at: string }[]) {
  assert(rows.length >= 10 && rows.length % 5 === 0);
  const result: number[] = [];
  for (let i = 5; i < rows.length; i += 5) {
    const value = Date.parse(rows[i + 4]!.at) - Date.parse(rows[i]!.at);
    assert(value >= 0 && Number.isFinite(value));
    result.push(value);
  }
  return result;
}

export function parameters(
  agents: string | undefined,
  cycles: string | undefined,
  extra: string | undefined,
) {
  const count = Number(agents),
    waves = cycles === "60s" ? null : Number(cycles ?? 20);
  assert(
    !extra && (waves !== null || count >= 50),
    "Use 60s only with 50–100 Tendies",
  );
  assert(
    Number.isSafeInteger(count) &&
      count > 0 &&
      count <= 100 &&
      (waves === null ||
        (Number.isSafeInteger(waves) && waves >= WAVES && waves <= 256)),
  );
  return { count, waves };
}

export function processCheck() {
  const ack = lines(Bun.stdin.stream());
  return async (
    event: "begin" | "end",
    pid: number,
    under: string,
    pids: readonly number[],
  ) => {
    console.log(JSON.stringify({ event, pid, under, pids }));
    const reply = await bounded(ack.next(), 15_000);
    assert.equal(reply.value, "sampled");
  };
}

async function worker(count: number, target: number | null) {
  const snapshot = processCheck();
  await inGarden(async (home) => {
    const under = join(home, "u");
    const report = await withDaemon(
      "bun",
      home,
      async (d) => {
        let wave = WAVES;
        const reads: number[] = [];
        let latency: ReturnType<typeof distribution> | undefined;
        let timedAt = 0;
        let sampleAt = 10_000;
        let pressureMax = 1;
        let lastPressure = 0;
        let probeFailure: unknown;
        let done = false;
        const rpc = rpcFor(d);
        // Sample one independent, serial public roster read at a time.
        async function probe() {
          while (!done) {
            const start = performance.now();
            const roster = await rpc("tendies.list", {});
            reads.push(performance.now() - start);
            assert.equal(
              roster.filter((t) => t.role === "agent").length,
              count,
            );
            await Bun.sleep(20);
          }
        }
        let probing: Promise<void> | undefined;
        const stats = await observed(d, async (started) => {
          try {
            return await runAgents(
              home,
              under,
              count,
              false,
              count,
              () => {
                started();
                timedAt = performance.now();
                probing = probe().catch((err: unknown) => {
                  probeFailure = err;
                });
              },
              () => {
                if (probeFailure) throw probeFailure;
                if (performance.now() - lastPressure >= 2000) {
                  const check = Bun.spawnSync([
                    "/usr/sbin/sysctl",
                    "-n",
                    "kern.memorystatus_vm_pressure_level",
                  ]);
                  assert(check.success);
                  pressureMax = Math.max(
                    pressureMax,
                    Number(check.stdout.toString()),
                  );
                  assert(pressureMax <= 2, "Critical memory pressure");
                  lastPressure = performance.now();
                }
                const elapsedMs = performance.now() - timedAt;
                if (
                  target === null &&
                  elapsedMs >= sampleAt &&
                  elapsedMs < 60_000
                ) {
                  console.log(
                    JSON.stringify({ event: "progress", elapsedMs, wave }),
                  );
                  sampleAt += 10_000;
                }
                if (target === null ? elapsedMs < 60_000 : wave < target) {
                  wave++;
                  return true;
                }
                done = true;
                return false;
              },
              {
                checkProcesses: (event, pids) =>
                  snapshot(event, d.pid, under, pids),
                latencies(values) {
                  latency = distribution(values);
                },
              },
            );
          } finally {
            done = true;
            await probing;
          }
        });
        if (probeFailure) throw probeFailure;
        assert.equal(stats.waves, wave);
        const elapsedMs = (count * stats.waves * 1000) / stats.perSecond;
        if (target === null) assert(elapsedMs >= 59_995);
        assert(latency);
        assert.equal(latency.samples, count * wave);
        assert.equal(latency.p95, stats.p95Ms);
        return {
          readyMs: d.readyMs,
          elapsedMs,
          pressureMax,
          ...stats,
          publicReadMs: distribution(reads),
          turnMs: latency,
          stopping: performance.now(),
        };
      },
      { timeoutMs: 165_000 },
    );
    const { stopping, ...stats } = report;
    const shutdownMs = performance.now() - stopping;
    const waves = stats.waves;
    await audit(under, count, waves);
    const root = join(under, "conversations");
    const timings: number[] = [];
    for (const entry of await readdir(root, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      const path = join(root, entry.name, "rows.ndjson");
      if (!(await Bun.file(path).exists())) continue;
      const rows = (await readFile(path, "utf8"))
        .trimEnd()
        .split("\n")
        .map((s) => JSON.parse(s));
      timings.push(...spans(rows));
    }
    assert.equal(timings.length, count * waves);
    const sample = {
      ...stats,
      shutdownMs,
      openToEndMs: distribution(timings),
      verifiedRows: 5 * (waves + 1) * count,
    };
    console.log(JSON.stringify({ event: "complete", sample }));
  });
}
if (import.meta.main) {
  const { count, waves } = parameters(
    process.argv[2],
    process.argv[3],
    process.argv[4],
  );
  await worker(count, waves);
}
