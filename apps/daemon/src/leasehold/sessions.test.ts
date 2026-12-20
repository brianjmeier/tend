import { expect, test } from "bun:test";
import { done } from "../../../../packages/tend/src/answers";
import { FAKE_START, fakeWorld } from "../../../../packages/world/src/fake";
import type { BoundPool, Pool } from "./pools";
import { guestSessions } from "./sessions";

const chrome = { kind: "lease", needs: "headless" } as const;
const success = done("lease", { kind: "building" });

function latch() {
  let release!: () => void;
  const promise = new Promise<void>((resolve) => {
    release = resolve;
  });
  return { promise, release };
}

function fixture(driver: (name: Pool) => BoundPool) {
  const { world, clock } = fakeWorld(FAKE_START);
  const jobs = new Set<Promise<void>>();
  const errors: unknown[] = [];
  const stop = new AbortController();
  const sessions = guestSessions(
    {
      world,
      report: (_, error) => errors.push(error),
      own: (_, work) => {
        const task = work(stop.signal).catch((error) => {
          if (!stop.signal.aborted) errors.push(error);
        });
        jobs.add(task);
        void task.finally(() => jobs.delete(task));
      },
    },
    {
      pools: () => [{ name: "chrome", variants: ["headless"] }],
      withPool: (name, work) => work(driver(name)),
    },
  );
  const ticket = sessions.open("/workspace");
  const session = sessions.resume(ticket)!;
  async function advance(ms: number) {
    clock.advance(ms);
    await new Promise<void>((resolve) => setImmediate(resolve));
  }
  return {
    sessions,
    session,
    ticket,
    advance,
    async dispose() {
      stop.abort();
      await Promise.all(jobs);
      expect(errors).toEqual([]);
    },
  };
}

test("only requests for the same guest and pool wait for one another", async () => {
  const entered = latch(),
    proceed = latch();
  const order: string[] = [];
  const f = fixture((name) => ({
    owners: async () => [],
    tick: async () => "active",
    call: async (_, action) => {
      order.push(name + "." + action.kind);
      if (action.kind === "lease") {
        entered.release();
        await proceed.promise;
      }
      return success;
    },
  }));
  try {
    const request = f.sessions.call(f.session, "chrome", chrome);
    await entered.promise;
    const next = f.sessions.call(f.session, "chrome", {
      kind: "keep",
      kept: true,
    });
    await f.sessions.call(f.session, "supabase", { kind: "held" });
    expect(order).toEqual(["chrome.lease", "supabase.held"]);
    proceed.release();
    await Promise.all([request, next]);
    expect(order.at(-1)).toBe("chrome.keep");
  } finally {
    proceed.release();
    await f.dispose();
  }
});

test("close during admission releases the late write and the worker retires", async () => {
  const entered = latch(),
    proceed = latch();
  const order: string[] = [];
  const f = fixture(() => ({
    owners: async () => [],
    tick: async () => {
      order.push("tick");
      return "finished";
    },
    call: async (_, action) => {
      if (action.kind === "lease") {
        entered.release();
        await proceed.promise;
      }
      order.push(action.kind);
      return success;
    },
  }));
  try {
    const request = f.sessions.call(f.session, "chrome", chrome);
    await entered.promise;
    f.sessions.close(f.ticket);
    expect(f.sessions.resume(f.ticket)).toBeNull();
    proceed.release();
    await request;
    await f.advance(1000);
    await f.advance(5000);
    expect(order).toEqual(["lease", "release", "tick"]);
  } finally {
    proceed.release();
    await f.dispose();
  }
});

test("restart cleans an orphan and retries removal without reissuing release", async () => {
  const order: string[] = [];
  const orphan = "mcp-" + "1".repeat(24);
  let attempts = 0;
  const f = fixture(() => ({
    owners: async () => [orphan],
    tick: async () => (++attempts === 1 ? "active" : "finished"),
    call: async ({ owner }, action) => {
      order.push(owner + "." + action.kind);
      return success;
    },
  }));
  try {
    await f.advance(0);
    await f.advance(1000);
    await f.advance(1000);
    expect(order).toEqual([orphan + ".release"]);
    expect(attempts).toBe(2);
  } finally {
    await f.dispose();
  }
});
