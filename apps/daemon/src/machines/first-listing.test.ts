import { afterEach, describe, expect, test } from "bun:test";

import {
  HOLDS_NOTHING,
  NO_NOTE_FACTS,
  RoleId,
  TendyId,
  type Json,
} from "../../../../packages/protocol/src/index";
import { fakePipe } from "../../../../packages/pipe/src/fake";
import {
  HAND_FLOOR_MS,
  type Lane,
  type Pipe,
} from "../../../../packages/pipe/src/index";
import {
  FAKE_START,
  fakeWorld,
  manualClock,
  seededRandom,
  seqIds,
  type ManualClock,
} from "../../../../packages/world/src/fake";
import type { MachineId } from "../../../../packages/world/src/index";
import {
  link,
  LISTS_NOTHING,
  mintLinkCredential,
  REDIAL_MS,
  serveLink,
  type Link,
  type Served,
} from "../link/index";
import { pulse } from "../serve/pulse";
import { openWriter } from "../state/index";
import { ticksOf } from "./far";
import { listingsSent } from "./listing-changes";
import {
  FAR_LISTED,
  listingFor,
  listings,
  LISTED_WAIT_MS,
  READ_AGAIN_MS,
  READS,
  type FarListing,
  type FarTendy,
} from "./listings";

const devbox = "devbox" as MachineId;
const home = "local" as MachineId;
const AT = new Date(FAKE_START).toISOString();
const SLOW_LANE = 40_000;
const LARGE = 3_000_000;

const reported: string[] = [];
afterEach(() => {
  expect(reported.splice(0)).toEqual([]);
});

const settle = async (): Promise<void> => {
  for (let tick = 0; tick < 300; tick += 1) await Promise.resolve();
};

const pass = async (clock: ManualClock, seconds: number): Promise<void> => {
  for (let gone = 0; gone < seconds; gone += 1) {
    clock.advance(1_000);
    await settle();
  }
};

const tendy = (name: string, line: string): FarTendy => ({
  id: TendyId.spelled(`t-${name}`),
  name,
  role: RoleId.spelled("builder"),
  parent: TendyId.spelled("t-garden"),
  machine: devbox,
  helping: null,
  reach: "all",
  kept: { kind: "none" },
  state: { kind: "idle" },
  turns: 0,
  result: null,
  line,
  standing: { kind: "none" },
  startedAt: AT,
  activeAt: AT,
  board: {
    places: [],
    template: { id: "garden", regions: [] },
    proposals: [],
  },
  troubles: [],
  components: [],
  holds: HOLDS_NOTHING,
  readings: [],
  knownBy: [],
  notes: NO_NOTE_FACTS,
});

const listingWith = (revision: number, line: string): FarListing => ({
  live: [tendy("ash", line)],
  archived: [],
  settings: [],
  asks: [],
  answered: [],
  drawn: [],
  pages: [],
  threads: [],
  descriptions: [],
  views: [],
  roles: [],
  offered: { roles: [], toolkits: [], boards: [] },
  relayed: null,
  backyard: null,
  snoozes: [],
  listed: { instance: "i-devbox", revision },
});

// Each lane brings back this many bytes a second, in the order they were sent.
const heldTo = (
  pipe: Pipe,
  clock: ManualClock,
  rate: number,
  loses: (lane: Lane) => boolean,
): Pipe => ({
  ...pipe,
  open: async (machine, lane, signal) => {
    const opened = await pipe.open(machine, lane, signal);
    if (opened.kind !== "opened") return opened;
    const reader = opened.channel.incoming.getReader();
    let free = clock.now();
    const incoming = new ReadableStream<Uint8Array>({
      start: (to) => {
        const later = (sent: Uint8Array | null): void => {
          free =
            Math.max(free, clock.now()) + ((sent?.length ?? 0) / rate) * 1_000;
          clock.setTimeout(() => {
            if (loses(lane)) return;
            try {
              if (sent === null) to.close();
              else to.enqueue(sent);
            } catch {
              return;
            }
          }, free - clock.now());
        };
        void (async () => {
          let read = await reader.read();
          while (!read.done) {
            for (let at = 0; at < read.value.length; at += rate)
              later(read.value.subarray(at, at + rate));
            read = await reader.read();
          }
          later(null);
        })();
      },
      cancel: () => reader.cancel(),
    });
    return {
      kind: "opened",
      channel: { incoming, outgoing: opened.channel.outgoing },
    };
  },
});

type Far = {
  line: string;
  revision: number;
  asked: Json[];
  answers: (input: Json, whole: FarListing) => Json;
};

const bench = async (over: {
  readonly rate: number | null;
  readonly line: string;
  readonly answers: Far["answers"];
}) => {
  const clock = manualClock(FAKE_START);
  const fake = fakePipe();
  const credential = mintLinkCredential({ random: seededRandom(5n) });
  const life = new AbortController();
  const moved = pulse();
  const far: Far = {
    line: over.line,
    revision: 1,
    asked: [],
    answers: over.answers,
  };
  const report = (what: string, error: unknown): void => {
    reported.push(
      `${what}: ${error instanceof Error ? error.message : String(error)}`,
    );
  };
  void serveLink(
    fake.serve(devbox),
    home,
    credential,
    {
      call: async (_id, _by, procedure, input): ReturnType<Served["call"]> => {
        if (procedure !== FAR_LISTED)
          return { kind: "answered", value: procedure };
        far.asked.push(input);
        return {
          kind: "snapshot",
          value: far.answers(input, listingWith(far.revision, far.line)),
        };
      },
      frames: ticksOf(moved),
      listedAt: () => LISTS_NOTHING,
    },
    { clock },
    report,
    life.signal,
  );
  const opens: Lane[] = [];
  const gate = { stuck: false, loses: false, opensIn: 0 };
  const slowed =
    over.rate === null
      ? fake
      : heldTo(fake, clock, over.rate, (lane) => lane === "bulk" && gate.loses);
  const pipe: Pipe = {
    ...slowed,
    open: async (machine, lane, signal) => {
      opens.push(lane);
      if (lane === "bulk" && gate.stuck)
        await new Promise((_, reject) =>
          signal?.addEventListener("abort", () => reject(signal.reason)),
        );
      if (gate.opensIn > 0)
        await new Promise<void>((resolve) =>
          clock.setTimeout(resolve, gate.opensIn),
        );
      return slowed.open(machine, lane, signal);
    },
  };
  const opened = await openWriter(
    fakeWorld(FAKE_START).world,
    "/home/state",
    "the first listing test",
  );
  if (opened.kind !== "opened") throw new Error(opened.kind);
  const near: Link = link(
    devbox,
    pipe,
    credential,
    { clock },
    report,
    life.signal,
  );
  const made = listings({
    writer: opened.writer,
    clock,
    ids: seqIds(),
    report,
    touched: () => undefined,
    drawing: () => 0,
    stopping: life.signal,
    holdsRoot: () => false,
    answersFor: () => false,
  });
  return {
    clock,
    fake,
    far,
    gate,
    life,
    near,
    listings: made,
    follow: () => made.follow(devbox, near, life.signal),
    opens: (lane: Lane) => opens.filter((one) => one === lane).length,
    lines: () => made.tendies().map((one) => one.line.length),
    moves: async (line: string): Promise<void> => {
      far.line = line;
      far.revision += 1;
      moved.touch();
      await settle();
    },
  };
};

const whatChanged = (): Far["answers"] => {
  const sent = listingsSent("i");
  return (input, whole) =>
    sent.answer(
      home,
      input,
      listingFor(input, whole) as unknown as { readonly [key: string]: Json },
    );
};

const beforeChanges: Far["answers"] = (input, whole) =>
  listingFor(input, whole) as unknown as Json;

const LANDS_WITHIN = LARGE / SLOW_LANE + 5;

describe("the first listing of a linked machine", () => {
  test("lands on a lane held to 40 KB/s while pings and calls are answered, with one dial", async () => {
    const b = await bench({
      rate: SLOW_LANE,
      line: "x".repeat(LARGE),
      answers: whatChanged(),
    });
    b.follow();
    await settle();
    const waited: number[] = [];
    for (let gone = 0; gone < LANDS_WITHIN; gone += 5) {
      const from = b.clock.now();
      void b.near
        .request(`chat-${gone}`, { kind: "person" }, "chat", null, null)
        .then(() => waited.push(b.clock.now() - from));
      await pass(b.clock, 5);
    }
    expect(b.lines()).toEqual([LARGE]);
    expect(waited).toHaveLength(LANDS_WITHIN / 5);
    expect(Math.max(...waited)).toBeLessThan(5_000);
    expect([b.near.state().kind, b.opens("control"), b.opens("bulk")]).toEqual([
      "connected",
      1,
      1,
    ]);
    b.life.abort();
  });

  test("of a machine out of reach at first opens its lane as the link dials again, so it lands as soon as the link is up", async () => {
    const b = await bench({ rate: null, line: "", answers: whatChanged() });
    b.fake.refuse(devbox, { kind: "unreachable" });
    b.near.redial();
    await settle();
    b.follow();
    b.fake.cut(devbox);
    await settle();
    expect(b.near.state().kind).toBe("down");
    b.fake.admit(devbox);
    b.gate.opensIn = 4_000;
    await pass(b.clock, REDIAL_MS[0]! / 1_000 + 4);
    expect([b.near.state().kind, b.lines()]).toEqual(["connected", [0]]);
    b.life.abort();
  });

  test("is asked for once, not twice, by a call that waits for it while it still arrives", async () => {
    const b = await bench({
      rate: SLOW_LANE,
      line: "x".repeat(LARGE),
      answers: whatChanged(),
    });
    b.follow();
    await settle();
    void b.listings.caughtUp(
      devbox,
      { instance: "i-devbox", revision: 1 },
      b.life.signal,
    );
    await pass(b.clock, LISTED_WAIT_MS / 1_000);
    expect(b.far.asked).toHaveLength(1);
    b.life.abort();
  });

  test("comes over the control lane in time for a call that waits, when its own lane never opens", async () => {
    const b = await bench({ rate: null, line: "", answers: whatChanged() });
    b.gate.stuck = true;
    b.follow();
    await settle();
    const caughtUp = b.listings.caughtUp(
      devbox,
      { instance: "i-devbox", revision: 1 },
      b.life.signal,
    );
    await pass(b.clock, LISTED_WAIT_MS / 1_000 - 1);
    expect([await caughtUp, b.lines()]).toEqual([true, [0]]);
    b.life.abort();
  });

  test("is asked for again when its lane goes quiet with nothing waiting for it", async () => {
    const b = await bench({ rate: null, line: "", answers: whatChanged() });
    b.gate.stuck = true;
    b.follow();
    await settle();
    b.gate.stuck = false;
    await pass(b.clock, (HAND_FLOOR_MS + READ_AGAIN_MS) / 1_000);
    expect(b.lines()).toEqual([0]);
    b.life.abort();
  });

  test("whose lane goes quiet for a minute comes over the control lane next, and opens no second lane", async () => {
    const b = await bench({ rate: null, line: "", answers: whatChanged() });
    b.gate.stuck = true;
    b.follow();
    await pass(b.clock, (HAND_FLOOR_MS + READ_AGAIN_MS) / 1_000 + 1);
    expect([b.lines(), b.opens("bulk")]).toEqual([[0], 1]);
    b.life.abort();
  });

  test("too large for the control lane still arrives after its own lane hung once", async () => {
    const b = await bench({
      rate: SLOW_LANE,
      line: "x".repeat(LARGE),
      answers: whatChanged(),
    });
    b.gate.stuck = true;
    b.follow();
    await pass(b.clock, (HAND_FLOOR_MS + READ_AGAIN_MS) / 1_000);
    b.gate.stuck = false;
    await pass(
      b.clock,
      (HAND_FLOOR_MS + 2 * READ_AGAIN_MS) / 1_000 + LANDS_WITHIN,
    );
    expect(b.lines()).toEqual([LARGE]);
    // The listing fills the control lane, so a ping there goes unanswered.
    expect(reported.splice(0)).toEqual([
      expect.stringContaining("answered no ping"),
    ]);
    b.life.abort();
  });

  test("of a machine out of reach for minutes still takes a lane of its own once it is back", async () => {
    const b = await bench({ rate: null, line: "", answers: whatChanged() });
    b.fake.refuse(devbox, { kind: "unreachable" });
    b.near.redial();
    await settle();
    b.follow();
    b.fake.cut(devbox);
    await pass(b.clock, (2 * HAND_FLOOR_MS) / 1_000);
    const before = b.opens("bulk");
    b.fake.admit(devbox);
    await pass(b.clock, Math.max(...REDIAL_MS) / 1_000 + 5);
    expect([b.lines(), b.opens("bulk") - before]).toEqual([[0], 1]);
    b.life.abort();
  });

  test("that stops partway is asked for again once nothing more of it has come for a minute", async () => {
    const b = await bench({
      rate: SLOW_LANE,
      line: "x".repeat(10 * SLOW_LANE),
      answers: whatChanged(),
    });
    b.follow();
    await settle();
    await pass(b.clock, 3);
    b.gate.loses = true;
    await pass(b.clock, 20);
    b.gate.loses = false;
    const partway = b.lines();
    await pass(b.clock, (HAND_FLOOR_MS + READ_AGAIN_MS) / 1_000);
    expect([partway, b.lines()]).toEqual([[], [10 * SLOW_LANE]]);
    b.life.abort();
  });

  test("is the only one that takes a lane of its own, from a machine that sends what changed and from one that always sends the whole", async () => {
    const read = async (answers: Far["answers"]) => {
      const b = await bench({ rate: null, line: "", answers });
      b.follow();
      await settle();
      for (const line of ["1", "22", "333"]) {
        await b.moves(line);
        await pass(b.clock, 3);
      }
      const seen = [b.lines(), b.opens("bulk"), b.far.asked.length > 3];
      b.life.abort();
      return seen;
    };
    expect([await read(whatChanged()), await read(beforeChanges)]).toEqual([
      [[3], 1, true],
      [[3], 1, true],
    ]);
  });

  test("that does not read is asked for again over the control lane, so a machine this daemon cannot read opens no lane for each try", async () => {
    const b = await bench({
      rate: null,
      line: "",
      answers: () => ["not a listing"],
    });
    b.follow();
    await settle();
    await pass(b.clock, (3 * READ_AGAIN_MS) / 1_000);
    expect([b.far.asked.length > 3, b.opens("bulk")]).toEqual([true, 1]);
    expect(reported.splice(0)).toHaveLength(1);
    b.life.abort();
  });

  test("after a change that does not fit comes over a lane of its own again", async () => {
    const sent = whatChanged();
    const b = await bench({ rate: null, line: "", answers: sent });
    b.follow();
    await settle();
    b.far.answers = () => ({
      kind: "changed",
      from: "i/99",
      at: "i/100",
      change: { kind: "set", value: null },
    });
    await b.moves("1");
    await pass(b.clock, 3);
    b.far.answers = sent;
    await pass(b.clock, READ_AGAIN_MS / 1_000);
    expect([b.lines(), b.opens("bulk")]).toEqual([[1], 2]);
    expect(reported.splice(0)).toHaveLength(1);
    b.life.abort();
  });

  test("asked for by a daemon from before this is answered whole over the lane it asked on", async () => {
    const b = await bench({ rate: null, line: "", answers: whatChanged() });
    await settle();
    const { listed: _listed, ...rest } = listingWith(1, "");
    const answer = await b.near.request(
      "older-1",
      { kind: "tend" },
      FAR_LISTED,
      READS,
      null,
    );
    expect(answer).toMatchObject({ kind: "answered", value: rest });
    expect(b.opens("bulk")).toBe(0);
    b.life.abort();
  });
});
