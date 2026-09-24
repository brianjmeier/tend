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

test("the actual child exit remains joinable when managed work settles before teardown", async () => {
  let retire!: () => Promise<void>;
  const host: ManagedCommandHost = {
    manage: async (start) => {
      const work = start();
      retire = async () => { await work.teardown(); };
      throw new Error("the activation retired before teardown finished");
    },
  };
  let reaped: Promise<void> | undefined;
  const running = createManagedCommandRunner(host).run([process.execPath, "-e", "setInterval(() => {}, 1000)"], {
    onReaped: (completion) => { reaped = completion; },
  });
  try {
    await expect(running).rejects.toThrow("activation retired");
    expect(reaped).toBeDefined();
  } finally { await retire(); }
  await reaped;
});
