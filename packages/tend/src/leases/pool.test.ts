import { describe, expect, test, spyOn } from "bun:test";

import {
  struct,
  text,
  whole,
  type Answer,
  type Json,
  type TendyId,
} from "../../../protocol/src/index";
import { defineRole } from "../role";
import type { Tend } from "../tend";
import { garden } from "../testing/garden";
import {
  ANSWER_WITHIN_MS,
  ASK_AFTER_MS,
  BUILD_LOOK_MS,
  defineLeasePool,
  IDLE_LOOK_MS,
  LIVE_WAIT_MS,
  MINUTE,
  type ResourceDriver,
} from "./index";

type CacheSpec = { readonly tier: string };
type CacheConnect = {
  readonly tier: string;
  readonly port: number;
  readonly id: string;
};
type CacheBuilt = { readonly id: string; readonly port: number };

const makeCacheToolkit = () => {
  const started: string[] = [];
  const removed: string[] = [];
  const live = new Set<string>();
  let seq = 0;

  const driver: ResourceDriver<CacheSpec, CacheConnect, CacheBuilt> = {
    label: { singular: "cache", plural: "caches", group: "Caches" },
    blocks: 8,
    idlePolicy: "release",
    defaultMaxRunning: 2,
    defaultIdleLimitMs: 10 * MINUTE,
    sweepGraceMs: 2 * MINUTE,
    specDecoder: struct<CacheSpec>({ tier: text }),
    connectDecoder: struct<CacheConnect>({ tier: text, port: whole, id: text }),
    builtDecoder: struct<CacheBuilt>({ id: text, port: whole }),
    inspect: async (_ctx, _entry, spec) => ({ kind: "ok", wanted: spec.tier }),
    bringUp: async (_ctx, lease, block) => {
      seq += 1;
      const id = `cache-${seq}`;
      const port = 16_379 + block;
      started.push(id);
      live.add(id);
      return {
        kind: "ready",
        connect: { tier: lease.spec.tier, port, id },
        built: { id, port },
        envFile: null,
      };
    },
    verify: async (_ctx, lease) =>
      lease.built !== null && live.has(lease.built.id)
        ? { kind: "serving" }
        : { kind: "missing", why: "cache exited" },
    probe: async () => ({ activeCount: 0, rssBytes: null }),
    remove: async (_ctx, lease) => {
      if (lease.built !== null) {
        live.delete(lease.built.id);
        removed.push(lease.built.id);
      }
    },
    listLive: async () => [...live],
    ownerKeyOf: (lease) => lease.built?.id ?? lease.tendy,
    sweepOrphan: async (_ctx, orphanId) => {
      live.delete(orphanId);
      removed.push(orphanId);
    },
    describeSpec: (spec) => `${spec.tier} cache`,
    addressOf: (connect) => `127.0.0.1:${connect.port}`,
  };

  const toolkit = defineLeasePool({
    id: "caches",
    name: "Caches",
    needs: "Needs nothing beside it.",
    settings: [],
    leaseInput: { tier: "string" },
    leaseSays: "Leases an isolated cache instance.",
    specOf: (input) => ({ tier: input.tier }),
    driver,
    buildsWithin: MINUTE,
  });

  return { toolkit, started, removed, live };
};

const CALLS = [
  "caches.lease",
  "caches.held",
  "caches.release",
  "caches.keep",
  "caches.using",
  "caches.releaseFor",
];

const workerRole = defineRole({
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

describe("defineLeasePool generic engine", () => {
  test("a busy owner lock leaves the request eligible for the next build", async () => {
    const { toolkit, started } = makeCacheToolkit();
    const g = garden({ toolkits: [toolkit], roles: [workerRole] });
    const worker = g.wear("worker");
    await worker.call("caches.lease", { tier: "small" });
    const lock = spyOn(g.world.files, "lock").mockResolvedValueOnce({
      kind: "held",
      by: "other worker",
    });
    try {
      await look(g, BUILD_LOOK_MS);
      expect(started).toEqual([]);
    } finally {
      lock.mockRestore();
    }
    await look(g, BUILD_LOOK_MS);
    expect(started).toEqual(["cache-1"]);
    expect(leaseOf(await worker.call("caches.held", {})).kind).toBe("ready");
  });

  test("a lease still building is promised to its holder until its ready mail, and one given back while waiting ends the promise with no mail", async () => {
    const { toolkit } = makeCacheToolkit();
    const g = garden({ toolkits: [toolkit], roles: [workerRole] });
    g.choose("caches.maxRunning", 1);
    const first = g.wear("worker");
    const second = g.wear("worker");
    const [one, two] = [idOf(first), idOf(second)];
    await first.call("caches.lease", { tier: "small" });
    await second.call("caches.lease", { tier: "small" });
    const asked = [g.promised(one), g.promised(two)].map((all) =>
      all.map((promise) => promise.words),
    );
    await look(g, BUILD_LOOK_MS);
    await second.call("caches.release", {});
    const mailedTo = g.record().mails.map((mail) => mail.to);
    expect([asked, g.promised(one), g.promised(two), mailedTo]).toEqual([
      [["its cache"], ["its cache"]],
      [],
      [],
      [one],
    ]);
  });

  test("tears down previous instance when rebuilding after a spec change", async () => {
    const { toolkit, started, removed } = makeCacheToolkit();
    const g = garden({ toolkits: [toolkit], roles: [workerRole] });
    const w = g.wear("worker");

    await w.call("caches.lease", { tier: "small" });
    await look(g, BUILD_LOOK_MS);
    expect(started).toEqual(["cache-1"]);

    await w.call("caches.lease", { tier: "large" });
    await look(g, BUILD_LOOK_MS);
    expect(removed).toEqual(["cache-1"]);
    expect(started).toEqual(["cache-1", "cache-2"]);
    expect(
      (leaseOf(await w.call("caches.held", {})).connect as Record<string, Json>)
        .tier,
    ).toBe("large");
  });

  test("kept leases survive idle reclamation until Stop keeping", async () => {
    const { toolkit } = makeCacheToolkit();
    const g = garden({ toolkits: [toolkit], roles: [workerRole] });
    g.choose("caches.idleLimit", 2 * MINUTE);
    const w = g.wear("worker");
    const id = idOf(w);

    await w.call("caches.lease", { tier: "small" });
    await look(g, BUILD_LOOK_MS);
    await w.call("caches.keep", { tendy: id, kept: true });

    await look(g, 5 * MINUTE);
    expect(leaseOf(await w.call("caches.held", {})).kind).toBe("ready");

    await w.call("caches.keep", { tendy: id, kept: false });
    await look(g, 3 * MINUTE);
    await look(g, BUILD_LOOK_MS);
    expect(leaseOf(await w.call("caches.held", {})).kind).toBe("none");
  });

  test("cooperative room-making asks holder, spares on using, offers to person, and keeps waiter FIFO alive past LIVE_WAIT_MS", async () => {
    const { toolkit } = makeCacheToolkit();
    const g = garden({ toolkits: [toolkit], roles: [workerRole] });
    g.choose("caches.maxRunning", 1);
    g.choose("caches.idleLimit", 60 * MINUTE);

    const holder = g.wear("worker");
    const waiter = g.wear("worker");
    const holderId = idOf(holder);

    await holder.call("caches.lease", { tier: "small" });
    await look(g, BUILD_LOOK_MS);
    expect(leaseOf(await holder.call("caches.held", {})).kind).toBe("ready");

    await waiter.call("caches.lease", { tier: "small" });
    // Advance past LIVE_WAIT_MS + ASK_AFTER_MS while build ticks refresh waiter's lookedAt
    for (let i = 0; i < 12; i += 1) await look(g, MINUTE);
    expect(LIVE_WAIT_MS).toBeLessThan(ASK_AFTER_MS);

    // Holder was mailed asking to give it back
    expect(
      g
        .record()
        .mails.some(
          (m) => m.to === holderId && m.body.includes("caches.release"),
        ),
    ).toBe(true);

    // Holder says it is still using it -> spared -> waiter becomes stuck -> person is offered Release/Keep
    await holder.call("caches.using", { tendy: holderId });
    await look(g, IDLE_LOOK_MS);
    await look(g, IDLE_LOOK_MS);
    const waiterId = idOf(waiter);
    const personAsks = g
      .record()
      .asks.filter(
        (ask) => ask.from === waiterId && ask.askedBy === "proposal",
      );
    expect(personAsks.length).toBe(1);

    // Person answers Release -> holder's cache is released and waiter gets the room
    const answered = await g.answer(personAsks[0]!.id, "Release");
    expect(answered.kind).toBe("done");
    await look(g, BUILD_LOOK_MS);
    await look(g, BUILD_LOOK_MS);
    expect(leaseOf(await holder.call("caches.held", {})).kind).toBe("none");
    expect(leaseOf(await waiter.call("caches.held", {})).kind).toBe("ready");
    expect(ANSWER_WITHIN_MS).toBeGreaterThan(0);
  });
});
