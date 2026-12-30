import { describe, expect, test } from "bun:test";

import { HOLD_PATHS } from "../../../../packages/protocol/src/index";
import {
  manualClock,
  type ManualClock,
} from "../../../../packages/world/src/fake";
import type { Arrived, Served } from "../../../../packages/world/src/index";
import {
  ANOTHER_HOLD,
  ENDED_BEFORE_SETTLED,
  FENCED,
  HOLD_WAIT_MS,
  holdDoor,
  NO_LONGER_HELD,
  NOT_SETTLED,
  startingOn,
  updates,
  type Held,
  type Lease,
} from "./index";

type Work = {
  tendies: number;
  linked: number;
  placing: string | null;
  compactionsDue: number;
};

const made = () => {
  const work: Work = {
    tendies: 0,
    linked: 0,
    placing: null,
    compactionsDue: 0,
  };
  const clock = manualClock(0);
  let minted = 0;
  const owner = updates(
    {
      tendies: () => work.tendies,
      linked: () => work.linked,
      placing: () => work.placing,
      hastenCompactions: () => {
        work.tendies += work.compactionsDue;
        work.compactionsDue = 0;
      },
    },
    clock,
    { mint: () => `lease-${(minted += 1)}` },
  );
  return { work, clock, owner };
};

const leaseOf = (held: Held): Lease => {
  if (held.kind === "postponed") throw new Error(held.why);
  return held.lease;
};

const settle = async (clock: ManualClock, ms: number): Promise<void> => {
  for (let at = 0; at < ms; at += 50) {
    clock.advance(50);
    await Bun.sleep(0);
  }
};

test("an update waits for a machine being asked or started, not for a build on its way there: the update puts its own in place of that one", () => {
  const placing = { kind: "placing", build: "b1" as never } as const;
  expect(
    [
      { kind: "asking" } as const,
      { kind: "starting" } as const,
      { ...placing, step: { kind: "fetching" } as const },
      {
        ...placing,
        step: { kind: "sending", arrived: 1, bytes: 9 } as const,
      },
      { kind: "steady" } as const,
    ].map((start) => startingOn([{ machine: "devbox", start }])),
  ).toEqual(["devbox", "devbox", null, null, null]);
});

describe("the update hold's owner", () => {
  test("a hold is taken only when no Tendy, request of a linked machine or placement is at work", () => {
    const { work, owner } = made();
    work.linked = 1;
    expect(owner.holdIfIdle()).toBeNull();
    work.linked = 0;
    work.placing = "devbox";
    expect(owner.holdIfIdle()).toBeNull();
    expect(owner.waiting()).toEqual({
      tendies: 0,
      linked: 0,
      placing: "devbox",
    });
    work.placing = null;
    work.tendies = 2;
    expect(owner.holdIfIdle()).toBeNull();
    expect(owner.waiting()).toEqual({ tendies: 2, linked: 0, placing: null });
    expect(owner.fence()).toBeNull();
    work.tendies = 0;
    expect(owner.holdIfIdle()?.lease).toBe("lease-1");
  });

  test("planned update admits an idle daemon and fences new words until released", async () => {
    const { owner } = made();
    const lease = leaseOf(await owner.hold(new AbortController().signal));
    expect(owner.fence()).toBe(FENCED);
    expect(lease.close()).toBe(false);
    expect(owner.fence()).toBeNull();
  });

  test("planned update waits for an active turn and releases the fence on refusal", async () => {
    const { work, clock, owner } = made();
    work.tendies = 1;
    const refusing = owner.hold(new AbortController().signal);
    expect(owner.fence()).toBe(FENCED);
    await settle(clock, HOLD_WAIT_MS);
    expect(await refusing).toEqual({ kind: "postponed", why: NOT_SETTLED });
    expect(owner.fence()).toBeNull();
    const waiting = owner.hold(new AbortController().signal);
    await settle(clock, 1_000);
    work.tendies = 0;
    await settle(clock, 200);
    const lease = leaseOf(await waiting);
    expect(owner.fence()).toBe(FENCED);
    expect(lease.close()).toBe(false);
  });

  test("a committed update keeps admission closed until the daemon stops", async () => {
    const { owner } = made();
    const lease = leaseOf(await owner.hold(new AbortController().signal));
    expect(owner.commit(lease.lease)).toEqual({
      kind: "done",
      done: { committed: "lease-1" },
    } as never);
    expect(lease.close()).toBe(true);
    expect(owner.fence()).toBe(FENCED);
    expect(
      await Promise.race([
        owner.committed().then(() => "stopping"),
        Promise.resolve().then(() => "standing"),
      ]),
    ).toBe("stopping");
  });

  test("a forced update fences new words during a turn at once", async () => {
    const { work, owner } = made();
    work.tendies = 1;
    const lease = leaseOf(await owner.holdForced(new AbortController().signal));
    expect([lease.lease, owner.fence()]).toEqual(["lease-1", FENCED]);
  });

  test("releasing a forced update after failed stop resumes admission", async () => {
    const { owner } = made();
    const lease = leaseOf(await owner.holdForced(new AbortController().signal));
    expect(lease.close()).toBe(false);
    expect(owner.fence()).toBeNull();
  });

  test("a committed forced update keeps admission closed so its close drains the daemon", async () => {
    const { owner } = made();
    const lease = leaseOf(await owner.holdForced(new AbortController().signal));
    owner.commit(lease.lease);
    expect(lease.close()).toBe(true);
    expect(owner.fence()).toBe(FENCED);
  });

  test("an update that waits for idle takes no lease while a turn runs and takes it the moment the turn ends", () => {
    const { work, owner } = made();
    work.tendies = 1;
    expect(owner.holdIfIdle()).toBeNull();
    expect(owner.fence()).toBeNull();
    work.tendies = 0;
    const lease = owner.holdIfIdle();
    expect(owner.fence()).toBe(FENCED);
    expect(lease!.close()).toBe(false);
    expect(owner.fence()).toBeNull();
  });

  test("an update that waits for idle has the compactions that are due run first, once nothing else is at work, and takes the lease when they end", () => {
    const { work, owner } = made();
    work.compactionsDue = 2;
    work.tendies = 1;
    expect(owner.holdIfIdle()).toBeNull();
    expect(work.compactionsDue).toBe(2);
    work.tendies = 0;
    expect(owner.holdIfIdle()).toBeNull();
    expect(owner.waiting()).toEqual({ tendies: 2, linked: 0, placing: null });
    expect(owner.fence()).toBeNull();
    work.tendies = 0;
    expect(owner.holdIfIdle()?.lease).toBe("lease-1");
  });

  test("a forced update waits for no compaction", async () => {
    const { work, owner } = made();
    work.compactionsDue = 1;
    leaseOf(await owner.holdForced(new AbortController().signal));
    expect(work.compactionsDue).toBe(1);
  });

  test("an update that waits for idle takes no lease while another hold stands and takes it once that hold is released", async () => {
    const { owner } = made();
    const forced = leaseOf(
      await owner.holdForced(new AbortController().signal),
    );
    expect(owner.holdIfIdle()).toBeNull();
    expect(await owner.hold(new AbortController().signal)).toEqual({
      kind: "postponed",
      why: ANOTHER_HOLD,
    });
    expect(forced.close()).toBe(false);
    const lease = owner.holdIfIdle();
    expect(lease?.lease).toBe("lease-2");
    expect(lease!.close()).toBe(false);
  });

  test("a caller that leaves during the wait releases admission", async () => {
    const { work, clock, owner } = made();
    work.tendies = 1;
    const caller = new AbortController();
    const waiting = owner.hold(caller.signal);
    expect(owner.fence()).toBe(FENCED);
    caller.abort();
    await settle(clock, 100);
    expect(await waiting).toEqual({
      kind: "postponed",
      why: ENDED_BEFORE_SETTLED,
    });
    expect(owner.fence()).toBeNull();
  });

  test("a commit names the standing lease, or is refused in words", async () => {
    const { owner } = made();
    expect(owner.commit("lease-9")).toEqual({
      kind: "refused",
      refusal: { kind: { kind: "gone" }, why: NO_LONGER_HELD },
    });
    const lease = leaseOf(await owner.holdForced(new AbortController().signal));
    expect(owner.commit("lease-9")).toEqual({
      kind: "refused",
      refusal: { kind: { kind: "gone" }, why: NO_LONGER_HELD },
    });
    expect(lease.close()).toBe(false);
  });
});

const arrivedAt = (
  path: string,
  signal: AbortSignal,
  headers: readonly (readonly [string, string])[],
  method: string,
): Arrived => ({ method, path, headers, body: new Uint8Array(), signal });

const reader = (served: Served) => {
  if (served.kind !== "lines") throw new Error(`answered ${served.status}`);
  const lines = served.lines[Symbol.asyncIterator]();
  return async (): Promise<string> => {
    const next = await lines.next();
    return next.done === true
      ? "(ended)"
      : new TextDecoder().decode(next.value).trimEnd();
  };
};

const refusalOf = (served: Served): readonly [number, unknown] => [
  served.status,
  served.kind === "whole"
    ? JSON.parse(new TextDecoder().decode(served.body))
    : null,
];

describe("the hold over the daemon's socket", () => {
  test("the update hold is the app's: GET, the app's credential, no query", async () => {
    const { clock, owner } = made();
    const door = holdDoor(owner, clock, new AbortController().signal);
    const signal = new AbortController().signal;
    const refusals: (readonly [number, unknown])[] = [];
    for (const path of Object.values(HOLD_PATHS)) {
      refusals.push(
        refusalOf(await door(arrivedAt(path, signal, [], "GET"), false)),
      );
      refusals.push(
        refusalOf(
          await door(arrivedAt(`${path}?wait=0`, signal, [], "GET"), true),
        ),
      );
      refusals.push(
        refusalOf(await door(arrivedAt(path, signal, [], "POST"), true)),
      );
    }
    expect(new Set(refusals.map((one) => JSON.stringify(one)))).toEqual(
      new Set([
        JSON.stringify([
          403,
          {
            error: {
              kind: "update-hold-private",
              why: "The update hold is the app's, with its own credential.",
            },
          },
        ]),
      ]),
    );
    expect(owner.fence()).toBeNull();
  });

  test("the hold that waits for idle says what it waits for every five seconds and takes the lease once idle", async () => {
    const { work, clock, owner } = made();
    work.tendies = 1;
    work.linked = 2;
    work.placing = "devbox";
    const caller = new AbortController();
    const line = reader(
      await holdDoor(
        owner,
        clock,
        new AbortController().signal,
      )(arrivedAt(HOLD_PATHS.whenIdle, caller.signal, [], "GET"), true),
    );
    expect(await line()).toBe("waiting 1 2 devbox");
    work.linked = 0;
    work.placing = null;
    await settle(clock, 4_700);
    expect(owner.fence()).toBeNull();
    const next = line();
    await settle(clock, 600);
    expect(await next).toBe("waiting 1 0 none");
    work.tendies = 0;
    const ready = line();
    await settle(clock, 300);
    expect(await ready).toBe("ready lease-1");
    expect(owner.fence()).toBe(FENCED);
    const end = line();
    caller.abort();
    expect(await end).toBe("(ended)");
    expect(owner.fence()).toBeNull();
  });

  test("a forced hold waits out a placement on a linked machine and names it, then is ready", async () => {
    const { work, clock, owner } = made();
    work.placing = "devbox";
    const caller = new AbortController();
    const line = reader(
      await holdDoor(
        owner,
        clock,
        new AbortController().signal,
      )(arrivedAt(HOLD_PATHS.forced, caller.signal, [], "GET"), true),
    );
    expect(owner.fence()).toBe(FENCED);
    expect(await line()).toBe("waiting for devbox's deploy");
    work.placing = null;
    const ready = line();
    await settle(clock, 300);
    expect(await ready).toBe("ready lease-1");
    caller.abort();
  });

  test("a released forced hold leaves the daemon standing and never stops it", async () => {
    const { clock, owner } = made();
    const caller = new AbortController();
    const line = reader(
      await holdDoor(
        owner,
        clock,
        new AbortController().signal,
      )(arrivedAt(HOLD_PATHS.forced, caller.signal, [], "GET"), true),
    );
    expect(await line()).toBe("ready lease-1");
    const end = line();
    caller.abort();
    expect(await end).toBe("(ended)");
    expect(owner.fence()).toBeNull();
    expect(
      await Promise.race([
        owner.committed().then(() => "stopping"),
        Bun.sleep(0).then(() => "standing"),
      ]),
    ).toBe("standing");
  });

  test("a committed hold whose stream ends stops the daemon, and keeps the fence", async () => {
    const { clock, owner } = made();
    const caller = new AbortController();
    const line = reader(
      await holdDoor(
        owner,
        clock,
        new AbortController().signal,
      )(arrivedAt(HOLD_PATHS.now, caller.signal, [], "GET"), true),
    );
    expect(await line()).toBe("ready lease-1");
    owner.commit("lease-1");
    const end = line();
    caller.abort();
    expect(await end).toBe("(ended)");
    expect(owner.fence()).toBe(FENCED);
    expect(
      await Promise.race([
        owner.committed().then(() => "stopping"),
        Promise.resolve().then(() => "standing"),
      ]),
    ).toBe("stopping");
  });

  test("a timed hold that cannot settle is refused as postponed, in words", async () => {
    const { work, clock, owner } = made();
    work.tendies = 1;
    const asked = holdDoor(
      owner,
      clock,
      new AbortController().signal,
    )(arrivedAt(HOLD_PATHS.now, new AbortController().signal, [], "GET"), true);
    await settle(clock, HOLD_WAIT_MS);
    expect(refusalOf(await asked)).toEqual([
      409,
      { error: { kind: "update-postponed", why: NOT_SETTLED } },
    ]);
  });
});
