import { expect, test } from "bun:test";
import { TendyId } from "../../../../packages/protocol/src/index";
import { NONE } from "../../../../packages/programs/src/index";
import { fakeWorld, FAKE_START } from "../../../../packages/world/src/fake";
import { lineOf } from "../test-support/commands-line";
import { saying, settle, talking } from "../turns/test-support/busy";
import { automaticTurns } from "./turns";

const FERN = TendyId.spelled("t-fern");
const MOSS = TendyId.spelled("t-moss");
const mail = () => saying({ kind: "tendy", tendy: MOSS }, "read");
const person = () => saying({ kind: "person" }, "now");

const bench = async (room: number, limit = 1, fernReads?: Promise<void>) => {
  const { world, clock } = fakeWorld(FAKE_START);
  const life = new AbortController();
  const line = lineOf(room);
  let on = true;
  let busy = () => false;
  let backyard = () => false;
  const talks = talking(
    world,
    () => {},
    (id) => backyard() || turns.paced(id),
  );
  const turns = automaticTurns({
    clock,
    client: line.client,
    enabled: () => on,
    most: () => limit,
    talk: (id) => talks.kept.of(id),
    report: () => {},
  });
  const fern = await talks.open(FERN, NONE, async () => {
    await fernReads;
    return busy() ? { kind: "busy" } : { kind: "taken" };
  });
  const moss = await talks.open(MOSS, NONE);
  const running = turns.follow(life.signal);
  const pass = async () => {
    await settle();
    clock.advance(5000);
    await settle();
  };
  const finish = async () => {
    await fern.feed([{ kind: "turn-started" }, { kind: "turn-ended" }]);
    await pass();
  };
  return {
    line,
    pass,
    finish,
    fern: fern.conversation,
    moss: moss.conversation,
    refuses: (held: () => boolean) => {
      busy = held;
    },
    gate: (closed: () => boolean) => {
      backyard = closed;
    },
    on: () => {
      on = true;
    },
    off: () => {
      on = false;
    },
    close: async () => {
      life.abort();
      talks.stop();
      await running;
    },
  };
};

test("automatic turns share the machine's line and return their place when finished", async () => {
  const b = await bench(3);
  try {
    await b.fern.deliver(mail());
    await b.moss.deliver(mail());
    await b.pass();
    expect([b.fern.pace().kind, b.moss.pace().kind]).toEqual(["runs", "waits"]);
    await b.finish();
    await b.pass();
    expect(b.moss.pace().kind).toBe("runs");
  } finally {
    await b.close();
  }
});

test("the person can talk while mail waits, and Stop cancels a waiting turn", async () => {
  const b = await bench(0);
  try {
    await b.fern.deliver(mail());
    await b.moss.deliver(mail());
    await b.pass();
    expect(b.fern.pace().kind).toBe("waits");
    await b.fern.deliver(person());
    expect(b.fern.pace().kind).toBe("runs");
    await b.moss.stop({ kind: "person" });
    await b.pass();
    b.line.hasRoomFor(2);
    await b.pass();
    expect(b.moss.pace().kind).toBe("none");
    expect(b.line.stands()).toEqual([]);
  } finally {
    await b.close();
  }
});

for (const change of ["off", "disconnected", "hung"] as const)
  test(`waiting mail runs when the queue is ${change}`, async () => {
    const b = await bench(0);
    try {
      await b.fern.deliver(mail());
      await b.pass();
      expect(b.fern.pace().kind).toBe("waits");
      if (change === "off") b.off();
      if (change === "disconnected") b.line.fails(true);
      if (change === "hung") b.line.hangs(true);
      await b.pass();
      await b.pass();
      expect(b.fern.pace().kind).toBe("runs");
    } finally {
      await b.close();
    }
  });

test("shutdown does not wait for an unresponsive worker", async () => {
  const b = await bench(1);
  b.line.hangs(true);
  await b.fern.deliver(mail());
  await settle();
  await b.close();
});

test("a turn still running after the switch goes off and on keeps its place", async () => {
  const b = await bench(3);
  try {
    await b.fern.deliver(mail());
    await b.pass();
    b.off();
    await b.pass();
    b.on();
    await b.moss.deliver(mail());
    await b.pass();
    expect([b.fern.pace().kind, b.moss.pace().kind]).toEqual(["runs", "waits"]);
    await b.finish();
    await b.pass();
    expect(b.moss.pace().kind).toBe("runs");
  } finally {
    await b.close();
  }
});

test("work let through during a worker failure still counts when the worker recovers", async () => {
  const b = await bench(2);
  try {
    b.line.fails(true);
    await b.fern.deliver(mail());
    await b.pass();
    b.line.fails(false);
    await b.moss.deliver(mail());
    await b.pass();
    expect([b.fern.pace().kind, b.moss.pace().kind]).toEqual(["runs", "waits"]);
    await b.finish();
    await b.pass();
    expect(b.moss.pace().kind).toBe("runs");
  } finally {
    await b.close();
  }
});

test("another automatic turn starts while a program has not acknowledged its mail", async () => {
  const slow = Promise.withResolvers<void>();
  const b = await bench(2, 2, slow.promise);
  try {
    await b.fern.deliver(mail());
    await b.pass();
    await b.moss.deliver(mail());
    await b.pass();
    expect(b.moss.pace().kind).toBe("runs");
  } finally {
    slow.resolve();
    await b.close();
  }
});

test("a turn paused by the Backyard gives back its grant until the Backyard wakes it", async () => {
  const b = await bench(0);
  try {
    await b.fern.deliver(mail());
    await b.pass();
    // Bound the failing case: a second retry without a wake would loop forever.
    let stops = 0;
    b.gate(() => ++stops < 3);
    b.line.hasRoomFor(1);
    await b.pass();
    await b.pass();
    expect([b.fern.pace().kind, b.line.stands()]).toEqual(["waits", []]);
    b.gate(() => false);
    await b.fern.carry();
    await b.pass();
    expect(b.fern.pace().kind).toBe("runs");
  } finally {
    await b.close();
  }
});

test("a personal turn following an automatic one does not keep its slot", async () => {
  const b = await bench(2);
  try {
    await b.fern.deliver(mail());
    await b.pass();
    await b.moss.deliver(mail());
    await b.fern.deliver({ ...person(), goes: "after" });
    await b.finish();
    await b.pass();
    expect([b.fern.pace().kind, b.moss.pace().kind]).toEqual(["runs", "runs"]);
  } finally {
    await b.close();
  }
});

test("a busy program waits before another attempt to deliver the same mail", async () => {
  const b = await bench(1);
  try {
    let attempts = 0;
    b.refuses(() => ++attempts < 3);
    await b.fern.deliver(mail());
    await settle();
    expect(b.fern.pace().kind).toBe("waits");
    await b.pass();
    expect(b.fern.pace().kind).toBe("waits");
    await b.pass();
    expect(b.fern.pace().kind).toBe("runs");
  } finally {
    await b.close();
  }
});
