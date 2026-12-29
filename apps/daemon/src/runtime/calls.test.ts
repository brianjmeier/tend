import { describe, expect, test } from "bun:test";

import { TendyId, type Json } from "../../../../packages/protocol/src/index";
import { fakeWorld, FAKE_START } from "../../../../packages/world/src/fake";
import { nowAt } from "../../../../packages/world/src/index";
import {
  CALLS_PER_TENDY,
  type RecentCall,
} from "../../../../packages/tend/src/ports";
import { openWriter, type Writer } from "../state/index";
import {
  CALL_NAME_MAX_BYTES,
  CALLS_KEPT_MAX_BYTES,
  CALLS_WRITTEN_EVERY_MS,
  OUTCOME_WORDS_MAX_BYTES,
  RECENT_CALLS,
  openRecentCalls,
} from "./calls";

const encoder = new TextEncoder();

const counted = (
  writer: Writer,
): { readonly writer: Writer; writes(): number } => {
  let writes = 0;
  return {
    writer: {
      ...writer,
      commit: (change) => {
        if (change(writer.doc()).has(RECENT_CALLS)) writes += 1;
        return writer.commit(change);
      },
    },
    writes: () => writes,
  };
};

const everyone = () => ({ has: () => true });

const flushed = async (writer: Writer): Promise<void> => {
  await writer.commit(() => new Map());
};

describe("recent call tail bounds and persistence", () => {
  test("legacy calls without identities decode beside identified calls, whose identity survives flush and reopen", async () => {
    const world = fakeWorld(FAKE_START).world;
    const opened = await openWriter(world, "/state", "call identities");
    if (opened.kind !== "opened") throw new Error(opened.kind);
    const tendy = TendyId.spelled("t-worker");
    const legacy: RecentCall = {
      call: "echo.say",
      at: nowAt(world.clock),
      outcome: { kind: "done" },
    };
    await opened.writer.commit(
      () =>
        new Map([
          [RECENT_CALLS, [{ tendy, calls: [legacy] }] as unknown as Json],
        ]),
    );
    const reports: string[] = [];
    const calls = openRecentCalls(
      opened.writer,
      world.clock,
      everyone,
      (what) => reports.push(what),
    );
    expect(calls.of(tendy)).toEqual([legacy]);
    const identified: RecentCall = { ...legacy, id: "opaque-invocation" };
    calls.record(tendy, identified);
    expect(calls.of(tendy)).toEqual([legacy, identified]);
    await calls.end();
    await opened.writer.close();
    const reopened = await openWriter(world, "/state", "call identities again");
    if (reopened.kind !== "opened") throw new Error(reopened.kind);
    const after = openRecentCalls(
      reopened.writer,
      world.clock,
      everyone,
      (what) => reports.push(what),
    );
    expect(after.of(tendy)).toEqual([legacy, identified]);
    expect(after.of(tendy)).toEqual([legacy, identified]);
    expect(reports).toEqual([]);
    await reopened.writer.close();
  });

  test("keeps at most CALLS_PER_TENDY calls in order per Tendy, writes them once its end comes, and a reopened writer reads them back", async () => {
    const world = fakeWorld(FAKE_START).world;
    const first = await openWriter(world, "/state", "calls test");
    if (first.kind !== "opened") throw new Error(first.kind);
    const tendy = TendyId.spelled("t-worker");
    const calls = openRecentCalls(
      first.writer,
      world.clock,
      everyone,
      () => {},
    );
    for (let i = 1; i <= CALLS_PER_TENDY + 5; i += 1) {
      calls.record(tendy, {
        call: `echo.call${i}`,
        at: nowAt(world.clock),
        outcome: { kind: "done" },
      });
    }
    const read = calls.of(tendy);
    expect(read).toHaveLength(CALLS_PER_TENDY);
    expect(read[0]?.call).toBe("echo.call6");
    expect(read.at(-1)?.call).toBe(`echo.call${CALLS_PER_TENDY + 5}`);
    await calls.end();
    await first.writer.close();

    const reopened = await openWriter(world, "/state", "calls test again");
    if (reopened.kind !== "opened") throw new Error(reopened.kind);
    const after = openRecentCalls(
      reopened.writer,
      world.clock,
      everyone,
      () => {},
    );
    expect(after.of(tendy)).toEqual(read);
    await reopened.writer.close();
  });

  test("twenty calls inside the interval are written once, when the interval has passed, and nothing before", async () => {
    const faked = fakeWorld(FAKE_START);
    const opened = await openWriter(
      faked.world,
      "/state",
      "calls interval test",
    );
    if (opened.kind !== "opened") throw new Error(opened.kind);
    const { writer, writes } = counted(opened.writer);
    const calls = openRecentCalls(writer, faked.clock, everyone, () => {});
    const tendy = TendyId.spelled("t-worker");
    for (let i = 1; i <= 20; i += 1)
      calls.record(tendy, {
        call: `echo.call${i}`,
        at: nowAt(faked.clock),
        outcome: { kind: "done" },
      });
    await flushed(opened.writer);
    const before = [writes(), opened.writer.doc().part(RECENT_CALLS)];
    faked.clock.advance(CALLS_WRITTEN_EVERY_MS);
    await flushed(opened.writer);
    expect([
      ...before,
      writes(),
      (
        opened.writer.doc().part(RECENT_CALLS) as readonly {
          readonly calls: readonly unknown[];
        }[]
      )[0]?.calls.length,
    ]).toEqual([0, null, 1, 20]);
    await opened.writer.close();
  });

  test("the end writes what the interval has not yet written, and leaves no timer waiting", async () => {
    const faked = fakeWorld(FAKE_START);
    const opened = await openWriter(faked.world, "/state", "calls end test");
    if (opened.kind !== "opened") throw new Error(opened.kind);
    const { writer, writes } = counted(opened.writer);
    const calls = openRecentCalls(writer, faked.clock, everyone, () => {});
    const tendy = TendyId.spelled("t-worker");
    calls.record(tendy, {
      call: "echo.say",
      at: nowAt(faked.clock),
      outcome: { kind: "done" },
    });
    await calls.end();
    expect([
      writes(),
      opened.writer.doc().part(RECENT_CALLS),
      faked.clock.pending(),
    ]).toEqual([1, [{ tendy, calls: calls.of(tendy) }], []]);
    await opened.writer.close();
  });

  test("a Tendy no longer on the roster is left out when the tails are written", async () => {
    const faked = fakeWorld(FAKE_START);
    const opened = await openWriter(faked.world, "/state", "calls roster test");
    if (opened.kind !== "opened") throw new Error(opened.kind);
    const staying = TendyId.spelled("t-staying");
    const leaving = TendyId.spelled("t-leaving");
    const listed = new Set([staying, leaving]);
    const calls = openRecentCalls(
      opened.writer,
      faked.clock,
      () => listed,
      () => {},
    );
    calls.record(staying, {
      call: "echo.say",
      at: nowAt(faked.clock),
      outcome: { kind: "done" },
    });
    calls.record(leaving, {
      call: "echo.say",
      at: nowAt(faked.clock),
      outcome: { kind: "done" },
    });
    listed.delete(leaving);
    await calls.end();
    expect([
      (
        opened.writer.doc().part(RECENT_CALLS) as readonly {
          readonly tendy: string;
        }[]
      ).map((one) => one.tendy),
      calls.of(leaving),
    ]).toEqual([[staying], []]);
    await opened.writer.close();
  });

  test("each timed write checks all tails against one current roster, even when only one Tendy called again", async () => {
    const faked = fakeWorld(FAKE_START);
    const opened = await openWriter(
      faked.world,
      "/state",
      "calls timed roster test",
    );
    if (opened.kind !== "opened") throw new Error(opened.kind);
    const staying = TendyId.spelled("t-staying");
    const leaving = TendyId.spelled("t-leaving");
    let listed = new Set([staying, leaving]);
    let snapshots = 0;
    const calls = openRecentCalls(
      opened.writer,
      faked.clock,
      () => {
        snapshots += 1;
        return listed;
      },
      () => {},
    );
    const record = (id: TendyId) =>
      calls.record(id, {
        call: "echo.say",
        at: nowAt(faked.world.clock),
        outcome: { kind: "done" },
      });
    record(staying);
    record(leaving);
    expect(snapshots).toBe(0);
    faked.clock.advance(CALLS_WRITTEN_EVERY_MS);
    await flushed(opened.writer);
    expect([
      snapshots,
      calls.of(staying).length,
      calls.of(leaving).length,
    ]).toEqual([1, 1, 1]);
    record(staying);
    listed = new Set([staying]);
    faked.clock.advance(CALLS_WRITTEN_EVERY_MS);
    await flushed(opened.writer);
    expect([
      snapshots,
      calls.of(staying).length,
      calls.of(leaving).length,
    ]).toEqual([2, 2, 0]);
    expect(opened.writer.doc().part(RECENT_CALLS)).toEqual([
      { tendy: staying, calls: calls.of(staying) },
    ]);
    await opened.writer.close();
  });

  test("a call name or outcome words past their bound are kept as one whole sentence in their place, and nothing ends in …", async () => {
    const world = fakeWorld(FAKE_START).world;
    const opened = await openWriter(world, "/state", "calls bytes test");
    if (opened.kind !== "opened") throw new Error(opened.kind);
    const calls = openRecentCalls(
      opened.writer,
      world.clock,
      everyone,
      () => {},
    );
    const wide = "🌿".repeat(300);
    const tendy = TendyId.spelled("t-wide");
    const at = nowAt(world.clock);
    calls.record(tendy, {
      call: wide,
      at,
      outcome: { kind: "refused", why: wide },
    });
    calls.record(tendy, {
      call: "echo.say",
      at,
      outcome: { kind: "queued", waitsFor: wide },
    });
    calls.record(tendy, {
      call: "echo.say",
      at,
      outcome: { kind: "failed", why: "x".repeat(OUTCOME_WORDS_MAX_BYTES) },
    });
    calls.record(tendy, {
      call: "e".repeat(CALL_NAME_MAX_BYTES),
      at,
      outcome: { kind: "failed", why: wide },
    });
    await calls.end();
    const words =
      "the words were 1200 bytes long, more than the 512 bytes kept for them, so they were not kept";
    expect(calls.of(tendy)).toEqual([
      {
        call: "the call's name was 1200 bytes long, more than the 128 bytes kept for it, so it was not kept",
        at,
        outcome: { kind: "refused", why: words },
      },
      { call: "echo.say", at, outcome: { kind: "queued", waitsFor: words } },
      {
        call: "echo.say",
        at,
        outcome: { kind: "failed", why: "x".repeat(OUTCOME_WORDS_MAX_BYTES) },
      },
      {
        call: "e".repeat(CALL_NAME_MAX_BYTES),
        at,
        outcome: { kind: "failed", why: words },
      },
    ]);
    expect(
      JSON.stringify(opened.writer.doc().part(RECENT_CALLS)),
    ).not.toContain("…");
    await opened.writer.close();
  });

  test("the whole-size bound drops the oldest calls whole, and the calls it keeps keep their words whole", async () => {
    const world = fakeWorld(FAKE_START).world;
    const opened = await openWriter(world, "/state", "calls size test");
    if (opened.kind !== "opened") throw new Error(opened.kind);
    const calls = openRecentCalls(
      opened.writer,
      world.clock,
      everyone,
      () => {},
    );
    const said = "x".repeat(450);
    const many = Array.from({ length: 20 }, (_, t) =>
      TendyId.spelled(`t-many-${t}`),
    );
    many.forEach((id) => {
      for (let c = 0; c < CALLS_PER_TENDY; c += 1)
        calls.record(id, {
          call: "echo.say",
          at: nowAt(world.clock),
          outcome: { kind: "failed", why: said },
        });
    });
    await calls.end();
    const stored = opened.writer.doc().part(RECENT_CALLS) as readonly {
      readonly tendy: string;
      readonly calls: readonly RecentCall[];
    }[];
    const whys = stored.flatMap((one) =>
      one.calls.map((call) =>
        call.outcome.kind === "failed" ? call.outcome.why : "",
      ),
    );
    expect([
      encoder.encode(JSON.stringify(stored)).byteLength <= CALLS_KEPT_MAX_BYTES,
      stored[0]?.tendy === many[0],
      calls.of(many[19]!).length,
      whys.every((why) => why === said),
    ]).toEqual([true, false, CALLS_PER_TENDY, true]);
    await opened.writer.close();
  });

  test("the whole-size bound keeps all it can: the oldest call it dropped, put back, would pass the bound, whether it ended a Tendy's tail or not", async () => {
    const bytes = (value: unknown): number =>
      encoder.encode(JSON.stringify(value)).byteLength;
    const keptFor = async (
      whyBytes: number,
    ): Promise<
      readonly {
        readonly tendy: string;
        readonly calls: readonly RecentCall[];
      }[]
    > => {
      const world = fakeWorld(FAKE_START).world;
      const opened = await openWriter(world, "/state", "calls tight test");
      if (opened.kind !== "opened") throw new Error(opened.kind);
      const calls = openRecentCalls(
        opened.writer,
        world.clock,
        everyone,
        () => {},
      );
      for (let t = 0; t < 20; t += 1) {
        for (let c = 0; c < CALLS_PER_TENDY; c += 1)
          calls.record(
            TendyId.spelled(`t-tight-${String(t).padStart(2, "0")}`),
            {
              call: "echo.say",
              at: nowAt(world.clock),
              outcome: { kind: "failed", why: "y".repeat(whyBytes) },
            },
          );
      }
      await calls.end();
      const stored = opened.writer.doc().part(RECENT_CALLS) as readonly {
        readonly tendy: string;
        readonly calls: readonly RecentCall[];
      }[];
      await opened.writer.close();
      return stored;
    };
    const midTail = await keptFor(450);
    const [first] = midTail;
    const midBack = [
      { tendy: first!.tendy, calls: [first!.calls[0]!, ...first!.calls] },
      ...midTail.slice(1),
    ];
    const wholeTail = await keptFor(143);
    const dropped = `t-tight-${String(20 - wholeTail.length - 1).padStart(2, "0")}`;
    const wholeBack = [
      { tendy: dropped, calls: [wholeTail[0]!.calls[0]!] },
      ...wholeTail,
    ];
    expect([
      first!.calls.length < CALLS_PER_TENDY,
      bytes(midTail) <= CALLS_KEPT_MAX_BYTES,
      bytes(midBack) > CALLS_KEPT_MAX_BYTES,
    ]).toEqual([true, true, true]);
    expect([
      wholeTail[0]!.calls.length,
      bytes(wholeTail) <= CALLS_KEPT_MAX_BYTES,
      bytes(wholeBack) > CALLS_KEPT_MAX_BYTES,
    ]).toEqual([CALLS_PER_TENDY, true, true]);
  });

  test("reports and starts empty if stored part fails to decode", async () => {
    const world = fakeWorld(FAKE_START).world;
    const opened = await openWriter(world, "/state", "calls corrupt test");
    if (opened.kind !== "opened") throw new Error(opened.kind);
    await opened.writer.commit(
      () => new Map([[RECENT_CALLS, "corrupt" as Json]]),
    );
    const reports: string[] = [];
    const calls = openRecentCalls(
      opened.writer,
      world.clock,
      everyone,
      (what) => reports.push(what),
    );
    expect(calls.of(TendyId.spelled("t-any"))).toEqual([]);
    expect(reports).toHaveLength(1);
    await opened.writer.close();
  });
});
