// No prompts or agents. Keep a decoded app stream open on an empty Home.
import assert from "node:assert/strict";
import { setup, withDaemon, follow } from "../support/daemon";
import { inGarden } from "../support/recovery";
import { rpcFor } from "../support/client";
import { processCheck, distribution } from "./scale-worker";

const sample = processCheck();
await inGarden(async (home) => {
  const idle = await withDaemon(
    "bun",
    home,
    async (d) => {
      await setup(home, d);
      const stream = await follow(d);
      const reads: number[] = [];
      const rpc = rpcFor(d);
      try {
        await stream.next();
        await Bun.sleep(1000);
        await sample("begin", d.pid, d.under, []);
        const start = performance.now();
        while (performance.now() - start < 3_000) {
          const t = performance.now();
          const roster = await rpc("tendies.list", {});
          reads.push(performance.now() - t);
          assert(!roster.some((r) => r.role === "agent"));
          await Bun.sleep(20);
        }
        const elapsedMs = performance.now() - start;
        await sample("end", d.pid, d.under, []);
        return {
          scenario: "idle",
          readyMs: d.readyMs,
          elapsedMs,
          publicReadMs: distribution(reads),
        };
      } finally {
        stream.close();
      }
    },
    { timeoutMs: 30_000 },
  );
  console.log(JSON.stringify({ event: "complete", sample: idle }));
});
