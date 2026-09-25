import { expect, test } from "bun:test";

import { createManagedCommandRunner, type ManagedCommandHost } from "./managed-command";

test("a caller abort retires and reaps its managed subprocess", async () => {
  const host: ManagedCommandHost = {
    manage: async (start) => {
      const work = start();
      try { return await work.result; }
      finally { await work.teardown(); }
    },
  };
  const controller = new AbortController();
  const running = createManagedCommandRunner(host).run([process.execPath, "-e", "setInterval(() => {}, 1000)"], { signal: controller.signal, timeoutMs: 10_000 });
  controller.abort();
  await expect(running).rejects.toThrow("cancelled");
});
