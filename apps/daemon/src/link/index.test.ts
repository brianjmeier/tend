import { afterEach, describe, expect, test } from "bun:test";

import { TEND_HAND, type Hand } from "../../../../packages/protocol/src/answer";
import type { Json } from "../../../../packages/protocol/src/decode";
import { TendyId } from "../../../../packages/protocol/src/ids";
import { fakePipe, type FakePipe } from "../../../../packages/pipe/src/fake";
import { CLOUD_SIGN_IN } from "../../../../packages/pipe/src/ssh";
import {
  handMs,
  type Lane,
  type Outgoing,
  type Pipe,
} from "../../../../packages/pipe/src/index";
import {
  FAKE_START,
  manualClock,
  seededRandom,
  seqIds,
  type ManualClock,
} from "../../../../packages/world/src/fake";
import {
  parseMachineId,
  type MachineId,
  sleep,
} from "../../../../packages/world/src/index";
import {
  AWAY_AFTER_MS,
  BULK_AT,
  LISTS_NOTHING,
  PING_LIMIT_MS,
  PING_AFTER_MS,
  PING_WAIT_MS,
  PONG_LIMIT_MS,
  PROOF_LINE_MAX,
  PROVE_WAIT_MS,
  REDIAL_MS,
  farLink,
  handedLinkCredential,
  link,
  linkServing,
  mintLinkCredential,
  serveLink,
  servingNothing,
  type Away,
  type Forwarded,
  type Frame,
  type Link,
  type LinkCredential,
  type LinkState,
  type ListedAt,
  type Served,
} from "./index";

const devbox = parseMachineId("devbox") as MachineId;
const vm = parseMachineId("vm") as MachineId;
const laptop = parseMachineId("laptop") as MachineId;
const person: Hand = { kind: "person" };
const tendy: Hand = { kind: "tendy", tendy: TendyId.spelled("t-ash") };
const encoder = new TextEncoder();
const reported: string[] = [];
const report = (what: string): void => {
  reported.push(what);
};
const ids = seqIds();
const nextId = (): string => ids.mint();
const SAID: ListedAt = { instance: "i-sender", revision: 1 };

afterEach(() => {
  expect(reported).toEqual([]);
  reported.length = 0;
});

const settle = async (): Promise<void> => {
  for (let tick = 0; tick < 300; tick += 1) await Promise.resolve();
};

const pass = async (clock: ManualClock, ms: number): Promise<void> => {
  let gone = 0;
  while (gone < ms) {
    const step = Math.min(1_000, ms - gone);
    clock.advance(step);
    gone += step;
    await settle();
  }
};

type Counted = Pipe & { opens(lane: Lane): number };

const counted = (pipe: Pipe): Counted => {
  const opened: Lane[] = [];
  return {
    hand: (machine, bytes, path, signal) =>
      pipe.hand(machine, bytes, path, signal),
    open: (machine, lane, signal) => {
      opened.push(lane);
      return pipe.open(machine, lane, signal);
    },
    run: (machine, script, signal) => pipe.run(machine, script, signal),
    opens: (lane) => opened.filter((each) => each === lane).length,
  };
};

type Heard = {
  readonly id: string;
  readonly by: Hand;
  readonly procedure: string;
  readonly input: Json;
};

type Far = {
  readonly served: Served;
  readonly heard: Heard[];
  readonly aborted: string[];
  release(procedure: string, value: Json): void;
  show(frame: Frame): void;
};

const far = (): Far => {
  const heard: Heard[] = [];
  const aborted: string[] = [];
  const held = new Map<string, (value: Json) => void>();
  const log: Frame[] = [];
  const wakers = new Set<() => void>();
  const served: Served = {
    call: async (id, by, procedure, input, signal) => {
      heard.push({ id, by, procedure, input });
      signal.addEventListener("abort", () => aborted.push(procedure), {
        once: true,
      });
      if (procedure === "fail")
        return { kind: "failed", why: "the worktree is held by t-birch" };
      if (procedure === "roster") return { kind: "snapshot", value: input };
      if (procedure === "echo") return { kind: "answered", value: input };
      const value = await new Promise<Json>((resolve) =>
        held.set(procedure, resolve),
      );
      return { kind: "answered", value };
    },
    frames: async function* (from, signal) {
      let at = from;
      while (!signal.aborted) {
        const next = log.find((frame) => frame.revision > at);
        if (next === undefined) {
          await new Promise<void>((resolve) => {
            wakers.add(resolve);
            signal.addEventListener("abort", () => resolve(), { once: true });
          });
        }
        if (next !== undefined) {
          at = next.revision;
          yield next;
        }
      }
    },
    listedAt: () => LISTS_NOTHING,
  };
  return {
    served,
    heard,
    aborted,
    release: (procedure, value) => {
      held.get(procedure)?.(value);
      held.delete(procedure);
    },
    show: (frame) => {
      log.push(frame);
      for (const wake of [...wakers]) wake();
      wakers.clear();
    },
  };
};

type Bench = {
  readonly clock: ManualClock;
  readonly fake: FakePipe;
  readonly pipe: Counted;
  readonly credential: LinkCredential;
  readonly far: Far;
  readonly near: Link;
  readonly states: LinkState[];
  readonly life: AbortController;
  readonly served: Promise<void>;
};

const bench = async (setUp: (fake: FakePipe) => void): Promise<Bench> => {
  const clock = manualClock(FAKE_START);
  const fake = fakePipe();
  const pipe = counted(fake);
  const credential = mintLinkCredential({ random: seededRandom(7n) });
  const farEnd = far();
  const life = new AbortController();
  const served = serveLink(
    fake.serve(devbox),
    laptop,
    credential,
    farEnd.served,
    { clock },
    report,
    life.signal,
  );
  setUp(fake);
  const near = link(devbox, pipe, credential, { clock }, report, life.signal);
  const states: LinkState[] = [];
  near.watch((state) => states.push(state), life.signal);
  await settle();
  return {
    clock,
    fake,
    pipe,
    credential,
    far: farEnd,
    near,
    states,
    life,
    served,
  };
};

const up = (): Promise<Bench> => bench(() => undefined);

const settled = async <T>(
  promise: Promise<T>,
): Promise<
  | { readonly kind: "settled"; readonly value: T }
  | { readonly kind: "waiting" }
  | { readonly kind: "rejected" }
> => {
  let found:
    | { readonly kind: "settled"; readonly value: T }
    | { readonly kind: "waiting" }
    | { readonly kind: "rejected" } = { kind: "waiting" };
  promise.then(
    (value) => {
      found = { kind: "settled", value };
    },
    () => {
      found = { kind: "rejected" };
    },
  );
  await settle();
  return found;
};

const answered = (value: Json): Forwarded => ({ kind: "answered", value });

const letsGoAtOnce = (fake: FakePipe): void => {
  void (async () => {
    const reader = fake.serve(devbox).getReader();
    let next = await reader.read();
    while (!next.done) {
      await next.value.channel.outgoing.close();
      next = await reader.read();
    }
  })();
};

const takesAndSaysNothing = (fake: FakePipe): void => {
  void (async () => {
    const reader = fake.serve(devbox).getReader();
    let next = await reader.read();
    while (!next.done) next = await reader.read();
  })();
};

describe("liveness comes from bytes and pings, never from a slow request", () => {
  test("a request that takes ten minutes on a link that keeps answering pings leaves the link connected", async () => {
    const { clock, near, far: farEnd, pipe, states } = await up();
    expect(near.state().kind).toBe("connected");
    const asked = near.request(nextId(), tendy, "slow", "build it", null);
    await pass(clock, 10 * 60_000);
    expect(near.state().kind).toBe("connected");
    expect(states.map((state) => state.kind)).toEqual(["connected"]);
    expect(pipe.opens("control")).toBe(1);
    farEnd.release("slow", "built");
    expect(await asked).toEqual(answered("built"));
  });

  test("a link whose far end goes silent is down within the ping limit, every waiting request answered a fault naming the machine and the procedure", async () => {
    const { clock, fake, near } = await up();
    const first = near.request(nextId(), tendy, "slow", null, null);
    const second = near.request(nextId(), person, "other", null, null);
    await settle();
    fake.stall(devbox);
    await pass(clock, PING_LIMIT_MS - 1_000);
    expect(near.state().kind).toBe("connected");
    await pass(clock, 1_000);
    const state = near.state();
    expect(state.kind).toBe("down");
    if (state.kind === "down")
      expect(state.why).toContain("devbox went silent");
    for (const [asked, procedure] of [
      [first, "slow"],
      [second, "other"],
    ] as const) {
      const answer = await asked;
      expect(answer.kind).toBe("fault");
      if (answer.kind === "fault") {
        expect(answer.fault.machine).toBe(devbox);
        expect(answer.fault.procedure).toBe(procedure);
      }
    }
  });

  test("eight requests their callers drop leave the link connected and dial nothing more", async () => {
    const { clock, near, pipe } = await up();
    const callers = [...Array(8).keys()].map(() => new AbortController());
    const asked = callers.map((caller) =>
      near
        .request(nextId(), tendy, "slow", null, caller.signal)
        .catch(() => "dropped"),
    );
    await settle();
    for (const caller of callers) caller.abort();
    expect(await Promise.all(asked)).toEqual(Array(8).fill("dropped"));
    await pass(clock, 5 * 60_000);
    expect(near.state().kind).toBe("connected");
    expect(pipe.opens("control")).toBe(1);
  });

  test("a link gone silent redials once on its schedule, not before", async () => {
    const { clock, fake, near, pipe } = await up();
    fake.stall(devbox);
    await pass(clock, PING_LIMIT_MS);
    expect(near.state().kind).toBe("down");
    expect(pipe.opens("control")).toBe(1);
    await pass(clock, REDIAL_MS[0] ?? 0);
    expect(pipe.opens("control")).toBe(2);
  });
});

describe("a lane let go of before it says anything is a dial that failed", () => {
  test("the link is down and redials at 1, 2, 4, 8, 16 and then every 30 s", async () => {
    const { clock, near, pipe, states } = await bench(letsGoAtOnce);
    const state = near.state();
    expect(state.kind).toBe("down");
    if (state.kind === "down") {
      expect(state.why).toContain("nothing is serving there");
      expect(Date.parse(state.retryAt) - clock.now()).toBe(1_000);
    }
    const opens = [pipe.opens("control")];
    for (const wait of [1_000, 2_000, 4_000, 8_000, 16_000, 30_000, 30_000]) {
      await pass(clock, wait - 1_000);
      expect(pipe.opens("control")).toBe(opens.length);
      await pass(clock, 1_000);
      opens.push(pipe.opens("control"));
    }
    expect(opens).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    expect(states.some((each) => each.kind === "connected")).toBe(false);
  });

  test("a machine that takes the lane and whose daemon never answers is never read as reached", async () => {
    const { clock, near, states } = await bench(takesAndSaysNothing);
    expect(near.state().kind).toBe("dialing");
    await pass(clock, PING_WAIT_MS);
    const state = near.state();
    expect(state.kind).toBe("down");
    if (state.kind === "down") expect(state.why).toContain("did not answer");
    await pass(clock, 5 * 60_000);
    expect(states.some((each) => each.kind === "connected")).toBe(false);
  });

  test("the person's redial dials at once, past the wait the redials have grown to", async () => {
    const { clock, near, pipe } = await bench(letsGoAtOnce);
    await pass(clock, 31_000);
    const before = pipe.opens("control");
    near.redial();
    await settle();
    expect(pipe.opens("control")).toBe(before + 1);
  });

  test("the person's redial probes a link that is up: a far end gone silent reads down a ping's wait later", async () => {
    const { clock, fake, near } = await up();
    fake.stall(devbox);
    near.redial();
    await pass(clock, PING_WAIT_MS);
    expect(near.state().kind).toBe("down");
  });
});

describe("a request carries an id", () => {
  test("a rejected redial releases a waiting comment and its replay after reconnect does not send it twice", async () => {
    const { clock, fake, near, pipe, far: farEnd, life } = await up();
    const send = () =>
      near.request("comment-1", person, "comments.send", "one note", null);
    const first = send();
    await settle();
    fake.stall(devbox);
    farEnd.release("comments.send", "delivered");
    await settle();
    const open = fake.open;
    fake.open = async () => {
      fake.open = open;
      throw new Error("control transport rejected the open");
    };
    fake.cut(devbox);
    await settle();
    fake.flow(devbox);
    expect(near.state().kind).toBe("down");
    expect(await settled(first)).toMatchObject({
      kind: "settled",
      value: {
        kind: "fault",
        fault: {
          machine: devbox,
          procedure: "comments.send",
          waitMs: REDIAL_MS[0],
        },
      },
    });
    await pass(clock, REDIAL_MS[0]! - 1);
    expect(pipe.opens("control")).toBe(2);
    await pass(clock, 1);
    expect(near.state().kind).toBe("connected");
    expect(await send()).toEqual(answered("delivered"));
    expect(farEnd.heard.map((call) => call.id)).toEqual(["comment-1"]);
    life.abort();
  });

  test("the id is its caller's: the far end hears the call under it, and a request again under an id the far end finished is answered from what it kept, not run again", async () => {
    const { near, far: farEnd } = await up();
    const first = await near.request("call-7", tendy, "echo", "once", null);
    const again = await near.request("call-7", tendy, "echo", "once", null);
    expect([first, again, farEnd.heard]).toEqual([
      answered("once"),
      answered("once"),
      [{ id: "call-7", by: tendy, procedure: "echo", input: "once" }],
    ]);
  });

  test("a request under an id this link has not answered yet is thrown back, and the first is answered as it would have been", async () => {
    const { near, far: farEnd } = await up();
    const first = near.request("call-9", tendy, "slow", "once", null);
    await settle();
    await expect(
      near.request("call-9", tendy, "slow", "once", null),
    ).rejects.toThrow("one id is one call");
    farEnd.release("slow", "ran");
    expect(await first).toEqual(answered("ran"));
    expect(farEnd.heard).toHaveLength(1);
  });

  test("sent again after a reconnect under the same id it is answered once and run once at the far end", async () => {
    const { fake, near, far: farEnd, pipe } = await up();
    const asked = near.request(nextId(), tendy, "slow", "once", null);
    await settle();
    fake.cut(devbox);
    await settle();
    expect(pipe.opens("control")).toBe(2);
    expect(near.state().kind).toBe("connected");
    farEnd.release("slow", "ran");
    expect(await asked).toEqual(answered("ran"));
    expect(farEnd.heard.map((each) => each.procedure)).toEqual(["slow"]);
  });

  test("a call the far end finished while its answer was lost is answered from what it kept, not run again", async () => {
    const { fake, near, far: farEnd } = await up();
    const asked = near.request(nextId(), tendy, "slow", null, null);
    await settle();
    fake.stall(devbox);
    farEnd.release("slow", "kept");
    await settle();
    fake.cut(devbox);
    await settle();
    fake.flow(devbox);
    await settle();
    expect(await asked).toEqual(answered("kept"));
    expect(farEnd.heard).toHaveLength(1);
  });

  test("ids count per authenticated link: the same id on two links runs on each", async () => {
    const clock = manualClock(FAKE_START);
    const fake = fakePipe();
    const credential = mintLinkCredential({ random: seededRandom(3n) });
    const farEnd = far();
    const life = new AbortController();
    void serveLink(
      fake.serve(devbox),
      laptop,
      credential,
      farEnd.served,
      { clock },
      report,
      life.signal,
    );
    void serveLink(
      fake.serve(vm),
      laptop,
      credential,
      farEnd.served,
      { clock },
      report,
      life.signal,
    );
    const toDevbox = link(
      devbox,
      fake,
      credential,
      { clock },
      report,
      life.signal,
    );
    const toVm = link(vm, fake, credential, { clock }, report, life.signal);
    await settle();
    expect(await toDevbox.request(nextId(), tendy, "echo", 1, null)).toEqual(
      answered(1),
    );
    expect(await toVm.request(nextId(), tendy, "echo", 2, null)).toEqual(
      answered(2),
    );
    expect(farEnd.heard.map((each) => each.input)).toEqual([1, 2]);
    life.abort();
  });
});

describe("a request its caller drops", () => {
  test("sends a cancel for its id: the far end's call sees its signal abort, and the link stays up", async () => {
    const { clock, near, far: farEnd } = await up();
    const caller = new AbortController();
    const asked = near.request(nextId(), tendy, "slow", null, caller.signal);
    await settle();
    caller.abort();
    expect(await settled(asked)).toEqual({ kind: "rejected" });
    await settle();
    expect(farEnd.aborted).toEqual(["slow"]);
    await pass(clock, 2 * PING_LIMIT_MS);
    expect(near.state().kind).toBe("connected");
    expect(await near.request(nextId(), tendy, "echo", "still", null)).toEqual(
      answered("still"),
    );
  });
});

describe("the credential", () => {
  test("a lane that cannot prove it is dropped before any call is read", async () => {
    const { fake, far: farEnd } = await up();
    const opened = await fake.open(devbox, "control", null);
    if (opened.kind !== "opened") throw new Error("no lane");
    const call = JSON.stringify({
      kind: "call",
      id: "x-1",
      procedure: "echo",
      input: null,
      by: { kind: "person" },
      listed: SAID,
    });
    await opened.channel.outgoing.send(
      encoder.encode(`not-the-credential\n${call}\n`),
    );
    const reader = opened.channel.incoming.getReader();
    expect((await settled(reader.read())).kind).toBe("settled");
    expect(farEnd.heard).toHaveLength(0);
  });

  test("a lane that sends more than a credential's length with no line end is dropped at once, long before the proving wait is out", async () => {
    const { fake } = await up();
    const opened = await fake.open(devbox, "control", null);
    if (opened.kind !== "opened") throw new Error("no lane");
    const reader = opened.channel.incoming.getReader();
    const read = reader.read();
    await opened.channel.outgoing.send(
      encoder.encode("x".repeat(PROOF_LINE_MAX)),
    );
    await settle();
    expect((await settled(read)).kind).toBe("waiting");
    await opened.channel.outgoing.send(encoder.encode("x"));
    await settle();
    expect(await read).toEqual({ done: true, value: undefined });
  });

  test("a lane that says nothing is dropped once the proving wait is out", async () => {
    const { clock, fake } = await up();
    const opened = await fake.open(devbox, "control", null);
    if (opened.kind !== "opened") throw new Error("no lane");
    const reader = opened.channel.incoming.getReader();
    const read = reader.read();
    await settle();
    await pass(clock, PROVE_WAIT_MS - 1_000);
    expect((await settled(read)).kind).toBe("waiting");
    await pass(clock, 1_000);
    expect(await read).toEqual({ done: true, value: undefined });
  });

  test("a link holding another credential never reads connected", async () => {
    const clock = manualClock(FAKE_START);
    const fake = fakePipe();
    const life = new AbortController();
    void serveLink(
      fake.serve(devbox),
      laptop,
      mintLinkCredential({ random: seededRandom(1n) }),
      far().served,
      { clock },
      report,
      life.signal,
    );
    const near = link(
      devbox,
      fake,
      mintLinkCredential({ random: seededRandom(2n) }),
      { clock },
      report,
      life.signal,
    );
    await settle();
    expect(near.state().kind).toBe("down");
    life.abort();
  });

  test("it proves only its own line, and never shows that line when written out", () => {
    const credential = mintLinkCredential({ random: seededRandom(9n) });
    const line = credential.line();
    expect(line).toMatch(/^[0-9a-f]{64}$/);
    expect(credential.proves(encoder.encode(line))).toBe(true);
    expect(credential.proves(encoder.encode(line.slice(0, 63)))).toBe(false);
    expect(credential.proves(encoder.encode(`${line}0`))).toBe(false);
    expect(
      credential.proves(
        encoder.encode(`${line.slice(0, 63)}${line.endsWith("0") ? "1" : "0"}`),
      ),
    ).toBe(false);
    expect(JSON.stringify(credential)).not.toContain(line);
    expect(mintLinkCredential({ random: seededRandom(10n) }).line()).not.toBe(
      line,
    );
  });

  test("a credential handed on a line proves what the one minted for it proves, and a line that is not one is refused", () => {
    const minted = mintLinkCredential({ random: seededRandom(11n) });
    const handed = handedLinkCredential(minted.line());
    if (handed === null) throw new Error("the minted line was refused");
    expect(handed.line()).toBe(minted.line());
    expect(handed.proves(encoder.encode(minted.line()))).toBe(true);
    expect(
      handed.proves(
        encoder.encode(
          mintLinkCredential({ random: seededRandom(12n) }).line(),
        ),
      ),
    ).toBe(false);
    expect(JSON.stringify(handed)).not.toContain(minted.line());
    expect([
      handedLinkCredential(""),
      handedLinkCredential(minted.line().slice(1)),
      handedLinkCredential(`${minted.line()}\n`),
      handedLinkCredential(minted.line().toUpperCase().replace(/[0-9]/g, "A")),
    ]).toEqual([null, null, null, null]);
  });
});

const said = async (b: Bench, call: Json): Promise<readonly Json[]> => {
  const opened = await b.fake.open(devbox, "control", null);
  if (opened.kind !== "opened") throw new Error("no lane");
  const reader = opened.channel.incoming.getReader();
  await opened.channel.outgoing.send(
    encoder.encode(`${b.credential.line()}\n${JSON.stringify(call)}\n`),
  );
  const heard: Json[] = [];
  let read = await settled(reader.read());
  while (read.kind === "settled" && !read.value.done) {
    heard.push(
      ...new TextDecoder()
        .decode(read.value.value)
        .split("\n")
        .filter((line) => line !== "")
        .map((line) => JSON.parse(line) as Json),
    );
    read = await settled(reader.read());
  }
  return heard;
};

describe("a forwarded call carries the hand it was made in", () => {
  test("the person, a Tendy and Tend arrive as the near end sent them, never a hand the input names", async () => {
    const { near, far: farEnd } = await up();
    await near.request(nextId(), person, "echo", null, null);
    await near.request(nextId(), tendy, "echo", null, null);
    await near.request(
      nextId(),
      { kind: "tend" },
      "echo",
      { hand: { kind: "person" } },
      null,
    );
    expect(farEnd.heard.map((each) => each.by)).toEqual([
      person,
      tendy,
      { kind: "tend" },
    ]);
  });

  test("a split multi-byte character and a following call in the same chunk both arrive intact", async () => {
    const b = await up();
    const lane = await b.fake.open(devbox, "bulk", null);
    if (lane.kind !== "opened") throw new Error("no lane");
    const call = (input: string) =>
      JSON.stringify({
        kind: "call",
        id: nextId(),
        procedure: "echo",
        input,
        by: person,
        listed: SAID,
      });
    const first = "oak".repeat(1000) + "🌱";
    const wire = encoder.encode(
      [b.credential.line(), call(first), call("elm"), ""].join("\n"),
    );
    const split = wire.indexOf(0xf0) + 1;
    for (const part of [
      wire.subarray(0, 100),
      wire.subarray(100, split),
      wire.subarray(split),
    ])
      await lane.channel.outgoing.send(part);
    await settle();
    expect(b.far.heard.map(({ input }) => input)).toEqual([first, "elm"]);
    b.life.abort();
  });

  test("a frame in no hand, or in a hand that does not read, is refused in words and nothing hears it", async () => {
    const b = await up();
    const none = await said(b, {
      kind: "call",
      id: "x-1",
      procedure: "echo",
      input: 1,
      by: null,
      listed: SAID,
    });
    const machine = await said(b, {
      kind: "call",
      id: "x-2",
      procedure: "echo",
      input: 1,
      by: { kind: "machine", machine: "vm" },
      listed: SAID,
    });
    expect([none, machine]).toEqual([
      [
        {
          kind: "failed",
          id: "x-1",
          why: "echo came over the link in no hand: a call states the person's hand, a Tendy's or Tend's",
        },
      ],
      [
        {
          kind: "failed",
          id: "x-2",
          why: expect.stringContaining(
            "echo came over the link in a hand that does not read",
          ),
        },
      ],
    ]);
    expect(b.far.heard).toEqual([]);
  });

  test("Tend's hand stated on the wire arrives as Tend's", async () => {
    const b = await up();
    expect(
      await said(b, {
        kind: "call",
        id: "x-1",
        procedure: "echo",
        input: 1,
        by: { kind: "tend" },
        listed: SAID,
      }),
    ).toEqual([{ kind: "answer", id: "x-1", value: 1 }]);
    expect(b.far.heard.map((each) => each.by)).toEqual([{ kind: "tend" }]);
  });

  test("a call with the old person flag and no hand is not read, and nothing hears it", async () => {
    const b = await up();
    expect(
      await said(b, {
        kind: "call",
        id: "x-1",
        procedure: "echo",
        input: 1,
        listed: SAID,
        person: true,
      }),
    ).toEqual([]);
    expect(
      await said(b, {
        kind: "call",
        id: "x-2",
        procedure: "echo",
        input: 1,
        by: null,
        listed: SAID,
        person: true,
      }),
    ).toEqual([]);
    expect(b.far.heard).toEqual([]);
  });
});

describe("a large request", () => {
  test("travels on the bulk lane and never queues in front of the control lane's calls", async () => {
    const { near, far: farEnd, pipe } = await up();
    const large = near.request(
      nextId(),
      tendy,
      "slow",
      "x".repeat(BULK_AT),
      null,
    );
    await settle();
    expect(pipe.opens("bulk")).toBe(1);
    expect(await near.request(nextId(), tendy, "echo", "small", null)).toEqual(
      answered("small"),
    );
    expect((await settled(large)).kind).toBe("waiting");
    farEnd.release("slow", "large done");
    expect(await large).toEqual(answered("large done"));
  });

  test("a large request its caller drops is cancelled at the far end", async () => {
    const { near, far: farEnd } = await up();
    const caller = new AbortController();
    const large = near.request(
      nextId(),
      tendy,
      "slow",
      "x".repeat(BULK_AT),
      caller.signal,
    );
    await settle();
    caller.abort();
    expect(await settled(large)).toEqual({ kind: "rejected" });
    expect(farEnd.aborted).toEqual(["slow"]);
  });
});

describe("the bulk lane for upload pieces", () => {
  const data = btoa("x".repeat(BULK_AT));
  const intercept = (
    fake: FakePipe,
    target: Lane,
    change: (outgoing: Outgoing, signal: AbortSignal | null) => Outgoing,
  ): void => {
    const open = fake.open;
    fake.open = async (machine, lane, signal) => {
      const opened = await open(machine, lane, signal);
      if (lane !== target || opened.kind !== "opened") return opened;
      const { incoming, outgoing } = opened.channel;
      return {
        kind: "opened",
        channel: { incoming, outgoing: change(outgoing, signal) },
      };
    };
  };

  const piece = (offset: number) => ({ upload: "u-one", offset, data });
  const requestPiece = (
    b: Bench,
    offset: number,
    signal: AbortSignal | null = null,
  ) => b.near.request(nextId(), person, "files.append", piece(offset), signal);

  const append = async (
    b: Bench,
    offset: number,
    signal: AbortSignal | null = null,
  ): Promise<void> => {
    const asked = requestPiece(b, offset, signal);
    await settle();
    const reply = { received: offset + BULK_AT };
    b.far.release("files.append", reply);
    expect(await asked).toEqual(answered(reply));
  };

  test("sequential pieces share one lane, independent of earlier callers and unrelated large requests", async () => {
    const b = await up();
    const opening: (AbortSignal | null)[] = [];
    intercept(b.fake, "bulk", (outgoing, signal) => {
      opening.push(signal);
      return outgoing;
    });
    const caller = new AbortController();
    await append(b, 0, caller.signal);
    caller.abort();
    expect(opening[0]?.aborted).toBe(false);
    await append(b, BULK_AT);
    expect(b.pipe.opens("bulk")).toBe(1);
    expect(await b.near.request(nextId(), person, "echo", data, null)).toEqual(
      answered(data),
    );
    await append(b, 2 * BULK_AT);
    expect(b.pipe.opens("bulk")).toBe(2);
    b.life.abort();
  });

  test("concurrent calls have separate lanes and a cancelled piece leaves the other calls alone", async () => {
    const b = await up();
    await append(b, 0);
    const caller = new AbortController();
    const first = requestPiece(b, BULK_AT, caller.signal);
    const second = b.near.request(
      nextId(),
      person,
      "shares.append",
      piece(0),
      null,
    );
    await settle();
    expect(b.pipe.opens("bulk")).toBe(2);
    expect(
      await b.near.request(nextId(), person, "echo", "small", null),
    ).toEqual(answered("small"));
    caller.abort();
    expect(await settled(first)).toEqual({ kind: "rejected" });
    expect(b.far.aborted).toEqual(["files.append"]);
    b.far.release("shares.append", 1);
    expect(await second).toEqual(answered(1));
    await append(b, BULK_AT);
    expect(b.pipe.opens("bulk")).toBe(2);
    b.life.abort();
  });

  test("a blocked write on a reused lane is interrupted by the current caller", async () => {
    const b = await up();
    let blocked = false;
    intercept(b.fake, "bulk", (outgoing, signal) => ({
      ...outgoing,
      send: (bytes) => {
        if (!blocked) return outgoing.send(bytes);
        return new Promise((resolve) =>
          signal?.addEventListener(
            "abort",
            () => resolve({ kind: "unreachable" }),
            { once: true },
          ),
        );
      },
    }));
    await append(b, 0);
    blocked = true;
    const caller = new AbortController();
    const lost = requestPiece(b, BULK_AT, caller.signal);
    await settle();
    caller.abort();
    expect(await settled(lost)).toEqual({ kind: "rejected" });
    blocked = false;
    await append(b, BULK_AT);
    expect(b.pipe.opens("bulk")).toBe(2);
    b.life.abort();
  });

  test("a reply from before a control reconnect cannot supply the new connection's idle lane", async () => {
    let disconnect = async (): Promise<void> => {};
    const b = await bench((fake) =>
      intercept(fake, "control", (outgoing) => {
        disconnect = outgoing.close;
        return outgoing;
      }),
    );
    const first = requestPiece(b, 0);
    await settle();
    await disconnect();
    await settle();
    expect(b.pipe.opens("control")).toBe(2);
    b.far.release("files.append", 1);
    expect(await first).toEqual(answered(1));
    await append(b, BULK_AT);
    expect(b.pipe.opens("bulk")).toBe(2);
    b.life.abort();
  });

  test.each(["timeout", "EOF", "reconnect", "shutdown"])(
    "an idle lane is released on %s",
    async (how) => {
      const b = await up();
      let closes = 0;
      let drop = async (): Promise<void> => {};
      intercept(b.fake, "bulk", (outgoing) => {
        drop = outgoing.close;
        return {
          ...outgoing,
          close: () => {
            closes += 1;
            return outgoing.close();
          },
        };
      });
      await append(b, 0);
      expect(closes).toBe(0);
      if (how === "timeout") await pass(b.clock, 5000);
      if (how === "EOF") await drop();
      if (how === "reconnect") b.fake.cut(devbox);
      if (how === "shutdown") b.life.abort();
      await settle();
      expect(closes).toBe(1);
      if (how !== "shutdown") {
        await append(b, BULK_AT);
        expect(b.pipe.opens("bulk")).toBe(2);
        b.life.abort();
      }
    },
  );

  test("a failure the far end answers on a borrowed lane stands", async () => {
    const b = await up();
    await append(b, 0);
    b.far.served.call = async () => ({ kind: "failed", why: "upload stopped" });
    const answer = await requestPiece(b, BULK_AT);
    expect(answer).toMatchObject({
      kind: "fault",
      fault: { reason: "upload stopped" },
    });
    expect(b.pipe.opens("bulk")).toBe(1);
    b.life.abort();
  });

  test.each(["files.append", "shares.append"])(
    "%s recovers a lost reply by joining the same call on a fresh lane",
    async (procedure) => {
      const b = await up();
      let drop = async (): Promise<void> => {};
      intercept(b.fake, "bulk", (outgoing) => {
        drop = outgoing.close;
        return outgoing;
      });
      await append(b, 0);
      const id = nextId();
      const asked = b.near.request(id, person, procedure, piece(BULK_AT), null);
      await settle();
      await drop();
      await settle();
      const reply = { received: 2 * BULK_AT };
      b.far.release(procedure, reply);
      expect(await asked).toEqual(answered(reply));
      expect(b.far.heard.filter((call) => call.id === id)).toHaveLength(1);
      expect(b.pipe.opens("bulk")).toBe(2);
      b.life.abort();
    },
  );

  test.each(["before", "after"])(
    "a reused lane that fails %s delivery sends the identical piece on one fresh lane",
    async (when) => {
      const b = await up();
      const lines: Uint8Array[] = [];
      intercept(b.fake, "bulk", (outgoing) => ({
        ...outgoing,
        send: async (bytes) => {
          if (bytes.length >= BULK_AT) {
            lines.push(bytes.slice());
            if (lines.length === 2) {
              if (when === "after") {
                await outgoing.send(bytes);
                await settle();
                b.far.release("files.append", { received: 2 * BULK_AT });
                await settle();
              }
              return { kind: "unreachable" };
            }
          }
          return outgoing.send(bytes);
        },
      }));
      await append(b, 0);
      await append(b, BULK_AT);
      expect(lines).toHaveLength(3);
      expect(lines[2]).toEqual(lines[1]);
      expect(b.far.heard.map(({ input }) => input)).toEqual([
        piece(0),
        piece(BULK_AT),
      ]);
      expect(b.pipe.opens("bulk")).toBe(2);
      b.life.abort();
    },
  );

  test.each(["unreachable", "signed-out", "refused"])(
    "a send marked %s stops after at most one fresh lane",
    async (why) => {
      const b = await up();
      let fail = false;
      intercept(b.fake, "bulk", (outgoing) => ({
        ...outgoing,
        send: async (bytes) => {
          if (!fail) return outgoing.send(bytes);
          if (why === "signed-out")
            return { kind: "signed-out", cure: CLOUD_SIGN_IN };
          if (why === "refused") return { kind: "refused", why: "refused" };
          return { kind: "unreachable" };
        },
      }));
      await append(b, 0);
      fail = true;
      const lost = requestPiece(b, BULK_AT);
      expect(await settled(lost)).toMatchObject({
        kind: "settled",
        value: { kind: "fault" },
      });
      expect(b.pipe.opens("bulk")).toBe(why === "unreachable" ? 2 : 1);
      expect(b.far.heard).toHaveLength(1);
      b.life.abort();
    },
  );

  test.each(["before", "during"])(
    "a control reconnect %s the replacement open prevents resending a borrowed piece",
    async (when) => {
      let disconnect = async (): Promise<void> => {};
      const b = await bench((fake) =>
        intercept(fake, "control", (outgoing) => {
          disconnect = outgoing.close;
          return outgoing;
        }),
      );
      let drop = async (): Promise<void> => {};
      intercept(b.fake, "bulk", (outgoing) => {
        drop = outgoing.close;
        return outgoing;
      });
      await append(b, 0);
      const asked = requestPiece(b, BULK_AT);
      await settle();
      const opening = Promise.withResolvers<void>();
      const open = b.fake.open;
      b.fake.open = async (machine, lane, signal) => {
        if (lane === "bulk") await opening.promise;
        return open(machine, lane, signal);
      };
      if (when === "during") {
        await drop();
        await settle();
      }
      await disconnect();
      await settle();
      if (when === "before") await drop();
      opening.resolve();
      expect(await settled(asked)).toMatchObject({
        kind: "settled",
        value: { kind: "fault" },
      });
      expect(b.pipe.opens("bulk")).toBe(when === "before" ? 1 : 2);
      expect(b.pipe.opens("control")).toBe(2);
      b.life.abort();
    },
  );
});

describe("a request whose answer may be large", () => {
  const large = "y".repeat(BULK_AT);

  test("opens its lane alongside the control lane, and its answer holds up nothing on that one", async () => {
    const { near, far: farEnd, pipe, life } = await bench(() => undefined);
    let arrived = 0;
    const asked = near.request(nextId(), tendy, "slow", null, null, () => {
      arrived += 1;
    });
    await settle();
    expect([pipe.opens("control"), pipe.opens("bulk")]).toEqual([1, 1]);
    expect(await near.request(nextId(), tendy, "echo", "small", null)).toEqual(
      answered("small"),
    );
    expect(arrived).toBe(0);
    farEnd.release("slow", large);
    expect(await asked).toEqual(answered(large));
    expect(arrived).toBeGreaterThan(0);
    life.abort();
  });

  test("asked while the link still dials, it does not wait for the control lane", async () => {
    const clock = manualClock(FAKE_START);
    const fake = fakePipe();
    const credential = mintLinkCredential({ random: seededRandom(41n) });
    const life = new AbortController();
    void serveLink(
      fake.serve(devbox),
      laptop,
      credential,
      far().served,
      { clock },
      report,
      life.signal,
    );
    const pipe: Pipe = {
      ...fake,
      open: (machine, lane, signal) =>
        lane === "control"
          ? new Promise(() => {})
          : fake.open(machine, lane, signal),
    };
    const near = link(devbox, pipe, credential, { clock }, report, life.signal);
    const asked = near.request(
      nextId(),
      tendy,
      "echo",
      large,
      null,
      () => undefined,
    );
    expect([await asked, near.state().kind]).toEqual([
      answered(large),
      "dialing",
    ]);
    life.abort();
  });

  test.each(["is refused", "cannot be opened", "drops before the answer"])(
    "is answered over the control lane when its own lane %s, and runs once",
    async (how) => {
      const clock = manualClock(FAKE_START);
      const fake = fakePipe();
      const credential = mintLinkCredential({ random: seededRandom(42n) });
      const life = new AbortController();
      const farEnd = far();
      void serveLink(
        fake.serve(devbox),
        laptop,
        credential,
        farEnd.served,
        { clock },
        report,
        life.signal,
      );
      let drop = async (): Promise<void> => undefined;
      const pipe: Pipe = {
        ...fake,
        open: async (machine, lane, signal) => {
          if (lane === "bulk" && how === "is refused")
            return { kind: "refused", why: "no more lanes" };
          if (lane === "bulk" && how === "cannot be opened")
            throw new Error("no process could start");
          const opened = await fake.open(machine, lane, signal);
          if (lane !== "bulk" || opened.kind !== "opened") return opened;
          const reader = opened.channel.incoming.getReader();
          const dropped = Promise.withResolvers<void>();
          drop = async () => dropped.resolve();
          return {
            kind: "opened",
            channel: {
              outgoing: opened.channel.outgoing,
              incoming: new ReadableStream<Uint8Array>({
                start: (to) => void dropped.promise.then(() => to.close()),
                cancel: () => reader.cancel(),
              }),
            },
          };
        },
      };
      const near = link(
        devbox,
        pipe,
        credential,
        { clock },
        report,
        life.signal,
      );
      await settle();
      const asked = near.request(
        nextId(),
        tendy,
        "slow",
        null,
        null,
        () => undefined,
      );
      await settle();
      await drop();
      await settle();
      farEnd.release("slow", large);
      expect(await asked).toEqual(answered(large));
      expect(farEnd.heard.map((one) => one.procedure)).toEqual(["slow"]);
      life.abort();
    },
  );

  test("a refusal in its answer stands, and is not asked again over the control lane", async () => {
    const { near, far: farEnd, life } = await up();
    const asked = await near.request(
      nextId(),
      tendy,
      "fail",
      null,
      null,
      () => undefined,
    );
    expect(asked.kind === "fault" && asked.fault.reason).toBe(
      "the worktree is held by t-birch",
    );
    expect(farEnd.heard).toHaveLength(1);
    life.abort();
  });

  test("one its caller drops is cancelled at the far end, and is not asked again", async () => {
    const { near, far: farEnd, life } = await up();
    const caller = new AbortController();
    const asked = near.request(
      nextId(),
      tendy,
      "slow",
      null,
      caller.signal,
      () => undefined,
    );
    await settle();
    caller.abort();
    expect(await settled(asked)).toEqual({ kind: "rejected" });
    expect([farEnd.aborted, farEnd.heard.length]).toEqual([["slow"], 1]);
    life.abort();
  });
});

describe("a fault", () => {
  test("a far end's refusal crosses with machine, procedure and reason, and no wait", async () => {
    const { near } = await up();
    expect(await near.request(nextId(), tendy, "fail", null, null)).toEqual({
      kind: "fault",
      fault: {
        machine: devbox,
        procedure: "fail",
        reason: "the worktree is held by t-birch",
        waitMs: null,
      },
    });
  });

  test("a request to a link that is down is answered at once with why and the wait before the next try", async () => {
    const { clock, near } = await bench((fake) =>
      fake.refuse(devbox, { kind: "refused", why: "the host key changed" }),
    );
    await pass(clock, 500);
    expect(await near.request(nextId(), tendy, "echo", null, null)).toEqual({
      kind: "fault",
      fault: {
        machine: devbox,
        procedure: "echo",
        reason: "devbox refused the connection: the host key changed",
        waitMs: 500,
      },
    });
  });
});

const DROPS_AT_MOST = 60;

const flapping = async (b: Bench): Promise<{ steady(): void }> => {
  const flaps = new AbortController();
  let left = DROPS_AT_MOST;
  b.near.watch((state) => {
    if (state.kind !== "connected") return;
    left -= 1;
    if (left > 0) b.fake.cut(devbox);
  }, flaps.signal);
  b.fake.cut(devbox);
  await settle();
  return { steady: () => flaps.abort() };
};

const crashable = async () => {
  const clock = manualClock(FAKE_START);
  const fake = fakePipe();
  const pipe = counted(fake);
  const credential = mintLinkCredential({ random: seededRandom(7n) });
  const life = new AbortController();
  const ran: string[] = [];
  const start = (): void => {
    const daemon = new AbortController();
    void serveLink(
      fake.serve(devbox),
      laptop,
      credential,
      {
        ...servingNothing(laptop),
        call: async (_id, _by, procedure, input) => {
          ran.push(procedure);
          if (procedure === "crash" && ran.length < DROPS_AT_MOST) {
            daemon.abort();
            fake.cut(devbox);
            start();
          }
          return { kind: "answered", value: input };
        },
      },
      { clock },
      report,
      AbortSignal.any([life.signal, daemon.signal]),
    );
  };
  start();
  const near = link(devbox, pipe, credential, { clock }, report, life.signal);
  await settle();
  return { clock, life, near, pipe, ran };
};

const DROPS = "devbox drops the connection as soon as it is made";

describe("a line that connects and drops", () => {
  test.each([
    { stood: 0, runs: 2 },
    { stood: 1_000, runs: 3 },
  ])(
    "a call that crashes the far daemon after the line stood $stood ms runs $runs times, and its caller is told",
    async ({ stood, runs }) => {
      const { clock, life, near, pipe, ran } = await crashable();
      await pass(clock, stood);
      const asked = near.request(nextId(), tendy, "crash", null, null);
      expect(await settled(asked)).toEqual({
        kind: "settled",
        value: {
          kind: "fault",
          fault: {
            machine: devbox,
            procedure: "crash",
            reason: DROPS,
            waitMs: 1_000,
          },
        },
      });
      expect(near.state().kind).toBe("dialing");
      await pass(clock, 60_000);
      expect(ran).toEqual(Array(runs).fill("crash"));
      expect(near.state().kind).toBe("connected");
      expect(pipe.opens("control")).toBe(runs + 1);
      life.abort();
    },
  );

  test.each(["after a second", "at a press"])(
    "a call made while the line waits, once another crashed the far daemon, is answered %s and runs once",
    async (when) => {
      const { clock, life, near, ran } = await crashable();
      const crashed = near.request(nextId(), tendy, "crash", null, null);
      await settle();
      const asked = near.request(nextId(), tendy, "echo", "hello", null);
      expect((await settled(asked)).kind).toBe("waiting");
      if (when === "at a press") near.redial();
      else await pass(clock, 1_000);
      expect(await settled(asked)).toEqual({
        kind: "settled",
        value: answered("hello"),
      });
      expect((await settled(crashed)).kind).toBe("settled");
      expect(ran.filter((each) => each === "echo")).toHaveLength(1);
      life.abort();
    },
  );

  test("a call in flight through a drop and one quick drop after it is answered once and runs once", async () => {
    const { clock, fake, far: farEnd, life, near, pipe } = await up();
    await pass(clock, 1_000);
    const asked = near.request(nextId(), tendy, "slow", null, null);
    await settle();
    for (const opens of [2, 3]) {
      fake.cut(devbox);
      await settle();
      expect(pipe.opens("control")).toBe(opens);
    }
    farEnd.release("slow", "ran");
    expect(await settled(asked)).toEqual({
      kind: "settled",
      value: answered("ran"),
    });
    expect(farEnd.heard).toHaveLength(1);
    life.abort();
  });

  test("a line that dropped once, or stopped dropping before ten minutes, is never reported", async () => {
    const b = await up();
    const { clock, fake, life, near } = b;
    const reported: Away[] = [];
    near.away((away) => reported.push(away), life.signal);
    fake.cut(devbox);
    await pass(clock, 2 * AWAY_AFTER_MS);
    const flaps = await flapping(b);
    await pass(clock, AWAY_AFTER_MS - 60_000);
    flaps.steady();
    await pass(clock, 2 * AWAY_AFTER_MS);
    expect(near.state().kind).toBe("connected");
    expect(reported).toEqual([]);
    life.abort();
  });

  test("a press while it waits longer dials at once, and stopping then leaves no timer", async () => {
    const b = await up();
    const { clock, life, near, pipe, served } = b;
    const flaps = await flapping(b);
    await pass(clock, 40_000);
    expect(near.state().kind).toBe("down");
    const before = pipe.opens("control");
    near.redial();
    await settle();
    expect(pipe.opens("control")).toBe(before + 1);
    expect(near.state().kind).toBe("down");
    flaps.steady();
    near.redial();
    await settle();
    expect(pipe.opens("control")).toBe(before + 2);
    expect(near.state().kind).toBe("connected");
    life.abort();
    expect((await settled(served)).kind).toBe("settled");
    expect(clock.pending()).toEqual([]);
  });

  test("stopping while it is down leaves no timer", async () => {
    const b = await up();
    await flapping(b);
    await pass(b.clock, 40_000);
    expect(b.near.state().kind).toBe("down");
    b.life.abort();
    expect((await settled(b.served)).kind).toBe("settled");
    expect(b.clock.pending()).toEqual([]);
  });

  test("a quick drop, a long outage and another quick drop is dialed at once both times", async () => {
    const { clock, fake, life, near, pipe } = await up();
    fake.refuse(devbox, { kind: "unreachable" });
    fake.cut(devbox);
    await settle();
    expect(near.state().kind).toBe("down");
    await pass(clock, 5 * 60_000);
    fake.admit(devbox);
    near.redial();
    await settle();
    const before = pipe.opens("control");
    fake.cut(devbox);
    await settle();
    expect(pipe.opens("control")).toBe(before + 1);
    expect(near.state().kind).toBe("connected");
    life.abort();
  });

  test.each(["down", "signed-out"])(
    "stopping when the link goes %s leaves no retry",
    async (kind) => {
      const { clock, fake, life, near, served } = await up();
      near.watch((state) => {
        if (state.kind === kind) life.abort();
      }, life.signal);
      fake.refuse(
        devbox,
        kind === "down"
          ? { kind: "unreachable" }
          : { kind: "signed-out", cure: CLOUD_SIGN_IN },
      );
      fake.cut(devbox);
      await settle();
      expect(life.signal.aborted).toBe(true);
      expect((await settled(served)).kind).toBe("settled");
      expect(clock.pending()).toEqual([]);
    },
  );

  test("a reader stopped while its lane opens finishes without waiting for the link to stop", async () => {
    const { life, near } = await up();
    const reader = new AbortController();
    const frames = near.frames(0, reader.signal)[Symbol.asyncIterator]();
    const first = frames.next();
    reader.abort();
    await settle();
    const result = await settled(first);
    life.abort();
    expect(result.kind).toBe("settled");
    expect((await first).done).toBe(true);
  });

  test("stopping during simultaneous retries leaves no reader or timer behind", async () => {
    // Stop at each turn of the opening handshake on both lanes.
    for (let offset = 0; offset <= 30; offset++) {
      const { clock, fake, life, near, served, far: peer } = await up();
      const frames = (async () => {
        for await (const frame of near.frames(0, life.signal))
          expect(frame.revision).toBeGreaterThan(0);
      })();
      await settle();
      for (const revision of [1, 2]) {
        peer.show({ revision, body: null });
        await settle();
        fake.cut(devbox);
        await settle();
      }
      clock.advance(1_000);
      for (let i = 0; i < offset; i++) await Promise.resolve();
      life.abort();
      await settle();
      expect((await settled(served)).kind).toBe("settled");
      expect((await settled(frames)).kind).toBe("settled");
      expect(clock.pending()).toEqual([]);
    }
  });

  test("stopping as the second quick drop is reported clears the retry timer", async () => {
    const { fake, near, life, served, clock } = await up();
    fake.cut(devbox);
    await settle();
    near.watch((state) => {
      if (state.kind === "dialing") life.abort();
    }, life.signal);
    fake.cut(devbox);
    await settle();
    expect(life.signal.aborted).toBe(true);
    expect((await settled(served)).kind).toBe("settled");
    expect(clock.pending()).toEqual([]);
  });

  test("is dialed at once after one drop, then a second later, then on the waits of a dial that fails", async () => {
    const { clock, life, near, pipe } = await bench((fake) => {
      let lanes = 0;
      void (async () => {
        for await (const { lane, channel } of fake.serve(devbox)) {
          if (lane !== "control") continue;
          lanes += 1;
          await channel.outgoing.send(encoder.encode('{"kind":"pong"}\n'));
          // Holding the last lane lets a link that never waits fail its count instead of spinning.
          if (lanes < 40) await channel.outgoing.close();
        }
      })();
    });
    expect(pipe.opens("control")).toBe(2);
    expect(near.state().kind).toBe("dialing");
    let opens = 2;
    for (const wait of [1_000, ...REDIAL_MS, 30_000]) {
      await pass(clock, wait - 1);
      expect(pipe.opens("control")).toBe(opens);
      await pass(clock, 1);
      opens += 1;
      expect(pipe.opens("control")).toBe(opens);
    }
    const armed = clock.pending();
    expect(armed).toContain(30_000);
    life.abort();
    expect(clock.pending()).not.toContain(30_000);
  });

  test("answers what was asked while it waits once it is back, and runs it once", async () => {
    const { clock, fake, far: farEnd, life, near, pipe } = await up();
    fake.cut(devbox);
    await settle();
    expect(pipe.opens("control")).toBe(2);
    fake.cut(devbox);
    await settle();
    expect(pipe.opens("control")).toBe(2);
    const asked = near.request(nextId(), tendy, "echo", "hello", null);
    expect((await settled(asked)).kind).toBe("waiting");
    await pass(clock, 1_000);
    expect(near.state().kind).toBe("connected");
    expect(await asked).toEqual(answered("hello"));
    expect(farEnd.heard.map((one) => one.procedure)).toEqual(["echo"]);
    life.abort();
  });

  test("a press dials at once while it waits", async () => {
    const { fake, life, near, pipe } = await up();
    fake.cut(devbox);
    await settle();
    fake.cut(devbox);
    await settle();
    near.redial();
    await settle();
    expect(pipe.opens("control")).toBe(3);
    expect(near.state().kind).toBe("connected");
    life.abort();
  });

  test.each([
    [999, "waiting for its next dial", 3],
    [1_000, "connected", 4],
  ] as const)(
    "a line that dropped quickly twice and then stood %i ms is %s after one more drop",
    async (stood, _then, opens) => {
      const { clock, fake, life, near, pipe } = await up();
      for (let cut = 0; cut < 2; cut += 1) {
        fake.cut(devbox);
        await settle();
      }
      await pass(clock, 1_000);
      expect(pipe.opens("control")).toBe(3);
      const asked = near.request(nextId(), tendy, "slow", null, null);
      await pass(clock, stood);
      fake.cut(devbox);
      await settle();
      expect(pipe.opens("control")).toBe(opens);
      expect((await settled(asked)).kind).toBe(
        stood < 1_000 ? "settled" : "waiting",
      );
      life.abort();
    },
  );

  test("one that stood a second is dialed at once again, however it dropped before", async () => {
    const { clock, fake, life, pipe } = await up();
    for (let cut = 2; cut <= 6; cut += 1) {
      await pass(clock, 1_000);
      fake.cut(devbox);
      await settle();
      expect(pipe.opens("control")).toBe(cut);
    }
    life.abort();
  });
});

describe("the stream", () => {
  test("resumes from a revision after a drop: no frame is missed and none is repeated", async () => {
    const { fake, near, far: farEnd, pipe, life } = await up();
    const reading = near.frames(0, life.signal)[Symbol.asyncIterator]();
    const seen: number[] = [];
    const take = async (count: number): Promise<void> => {
      for (let each = 0; each < count; each += 1) {
        const next = await reading.next();
        if (!next.done) seen.push(next.value.revision);
      }
    };
    for (const revision of [1, 2, 3])
      farEnd.show({ revision, body: { revision } });
    await take(3);
    fake.cut(devbox);
    await settle();
    for (const revision of [4, 5, 6])
      farEnd.show({ revision, body: { revision } });
    await take(3);
    expect(seen).toEqual([1, 2, 3, 4, 5, 6]);
    expect(pipe.opens("streams")).toBe(2);
  });

  const LANES_AT_MOST = 40;

  const frameLine = (revision: number): string =>
    `${JSON.stringify({ kind: "frame", revision, body: null })}\n`;

  type LaneSays = { readonly text: string; readonly then: "drops" | "holds" };

  const followed = async (says: (lane: number) => LaneSays) => {
    const made = await bench((fake) => {
      let lanes = 0;
      void (async () => {
        for await (const { lane, channel } of fake.serve(devbox)) {
          if (lane !== "streams") continue;
          lanes += 1;
          const { text, then } = says(lanes);
          await channel.outgoing.send(encoder.encode(text));
          // Holding the last lane lets a link that never waits fail its count instead of spinning.
          if (then === "drops" && lanes < LANES_AT_MOST)
            await channel.outgoing.close();
        }
      })();
    });
    const armedBefore = made.clock.pending();
    const reader = new AbortController();
    const seen: number[] = [];
    const ended = (async () => {
      for await (const { revision } of made.near.frames(0, reader.signal))
        seen.push(revision);
    })();
    await settle();
    return {
      ...made,
      armedBefore,
      reader,
      seen,
      ended,
      opens: () => made.pipe.opens("streams"),
    };
  };

  test.each([
    ["words that are not JSON", "Last login: Monday\n"],
    ["JSON that is no message", '{"kind":"weather"}\n'],
    ["a message that is not a frame", '{"kind":"pong"}\n'],
    ["a frame cut short of its line end", frameLine(9).trimEnd()],
  ])(
    "a lane that says only %s and drops is opened again at 1, 2, 4, 8, 16 and then every 30 s",
    async (_what, text) => {
      const { clock, life, opens, seen } = await followed(() => ({
        text,
        then: "drops",
      }));
      expect(opens()).toBe(1);
      let expected = 1;
      for (const wait of [...REDIAL_MS, REDIAL_MS.at(-1)!]) {
        await pass(clock, wait - 1);
        expect(opens()).toBe(expected);
        await pass(clock, 1);
        expected += 1;
        expect(opens()).toBe(expected);
      }
      expect(seen).toEqual([]);
      life.abort();
    },
  );

  test("a lane that repeats what was already heard and drops waits longer each time", async () => {
    const { clock, life, opens, seen } = await followed((lane) => ({
      text: lane === 1 ? frameLine(5) : frameLine(3) + frameLine(5),
      then: "drops",
    }));
    expect(opens()).toBe(2);
    await pass(clock, 1_000);
    expect(opens()).toBe(3);
    await pass(clock, 1_999);
    expect(opens()).toBe(3);
    await pass(clock, 1);
    expect(opens()).toBe(4);
    await pass(clock, 4_000);
    expect(opens()).toBe(5);
    expect(seen).toEqual([5]);
    life.abort();
  });

  test("lanes that each bring one newer frame and drop are opened once a second after the first retry, and every frame is given once and in order", async () => {
    const { clock, life, opens, seen } = await followed((lane) => ({
      text: frameLine(lane - 1) + frameLine(lane),
      then: "drops",
    }));
    expect(opens()).toBe(2);
    for (let second = 1; second <= 20; second += 1) {
      await pass(clock, 999);
      expect(opens()).toBe(second + 1);
      await pass(clock, 1);
      expect(opens()).toBe(second + 2);
    }
    expect(seen).toEqual([...Array(22).keys()].map((each) => each + 1));
    life.abort();
  });

  test("a lane that lasted a second before it dropped is opened again at once, and so is the next one to drop early", async () => {
    const { clock, fake, life, opens, seen } = await followed((lane) => ({
      text: frameLine(lane),
      then: lane === 1 || lane === 3 ? "drops" : "holds",
    }));
    expect(opens()).toBe(2);
    await pass(clock, 1_000);
    expect(opens()).toBe(2);
    fake.cut(devbox);
    await settle();
    expect(opens()).toBe(4);
    expect(seen).toEqual([1, 2, 3, 4]);
    life.abort();
  });

  test("the time a lane takes to open is not counted as time it lasted", async () => {
    const { clock, credential, fake, life } = await bench((at) => {
      let lanes = 0;
      void (async () => {
        for await (const { lane, channel } of at.serve(devbox)) {
          if (lane !== "streams") continue;
          lanes += 1;
          await channel.outgoing.send(encoder.encode(frameLine(lanes)));
          await channel.outgoing.close();
        }
      })();
    });
    const slow: Pipe = {
      ...fake,
      open: async (machine, lane, signal) => {
        if (lane === "streams") await sleep(clock, 1_500, signal);
        return fake.open(machine, lane, signal);
      },
    };
    const near = link(devbox, slow, credential, { clock }, report, life.signal);
    const seen: number[] = [];
    const ended = (async () => {
      for await (const { revision } of near.frames(0, life.signal))
        seen.push(revision);
    })();
    for (let half = 0; half < 16; half += 1) await pass(clock, 500);
    expect(seen).toEqual([1, 2, 3, 4]);
    life.abort();
    await ended;
  });

  test("after a noisy spell one newer frame puts the waits back to the start", async () => {
    const { clock, fake, life, opens, seen } = await followed((lane) =>
      lane === 4
        ? { text: frameLine(1), then: "holds" }
        : { text: "noise\n", then: "drops" },
    );
    await pass(clock, 1_000 + 2_000 + 4_000);
    expect(opens()).toBe(4);
    await pass(clock, 5_000);
    fake.cut(devbox);
    await settle();
    expect(opens()).toBe(5);
    await pass(clock, 999);
    expect(opens()).toBe(5);
    await pass(clock, 1);
    expect(opens()).toBe(6);
    expect(seen).toEqual([1]);
    life.abort();
  });

  test.each([
    ["noise", (): string => "noise\n", 1],
    ["a newer frame each time", frameLine, 2],
  ])(
    "a reader that stops while it waits after %s ends, and leaves no timer armed",
    async (_what, text, lanes) => {
      const { clock, armedBefore, reader, ended, life, opens } = await followed(
        (lane) => ({ text: text(lane), then: "drops" }),
      );
      expect(clock.pending()).toEqual([1_000, ...armedBefore]);
      reader.abort();
      expect((await settled(ended)).kind).toBe("settled");
      expect(clock.pending()).toEqual(armedBefore);
      await pass(clock, 5_000);
      expect(opens()).toBe(lanes);
      life.abort();
    },
  );
});

describe("signed out", () => {
  test("a machine that answers signed out reads signed-out with the reason and the sign-in that ends it, and a press tries again at once", async () => {
    const { fake, near } = await bench((at) =>
      at.refuse(devbox, { kind: "signed-out", cure: CLOUD_SIGN_IN }),
    );
    const state = near.state();
    expect(state).toMatchObject({ kind: "signed-out", cure: CLOUD_SIGN_IN });
    if (state.kind === "signed-out")
      expect(state.why).toContain("sign in to devbox again");
    fake.admit(devbox);
    near.redial();
    await settle();
    expect(near.state().kind).toBe("connected");
  });

  test("a signed-out link tries again on its own every 30 s, reading signed out to those who watch it between tries, and connects with no press once a try gets through", async () => {
    const { clock, fake, near, pipe } = await bench((at) =>
      at.refuse(devbox, { kind: "signed-out", cure: CLOUD_SIGN_IN }),
    );
    const seen: string[] = [];
    const watching = new AbortController();
    near.watch((state) => void seen.push(state.kind), watching.signal);
    await pass(clock, 30_000 - 1);
    const before = pipe.opens("control");
    await pass(clock, 1);
    const refusedAgain = [pipe.opens("control"), near.state().kind];
    fake.admit(devbox);
    await pass(clock, 30_000);
    watching.abort();
    expect([before, refusedAgain, near.state().kind]).toEqual([
      1,
      [2, "signed-out"],
      "connected",
    ]);
    expect(seen.slice(0, -1).every((kind) => kind === "signed-out")).toBe(true);
  });
});

describe("out of reach", () => {
  test("unreachable says why", async () => {
    const clock = manualClock(FAKE_START);
    const near = link(
      devbox,
      fakePipe(),
      mintLinkCredential({ random: seededRandom(4n) }),
      { clock },
      report,
      new AbortController().signal,
    );
    await settle();
    const state = near.state();
    expect(state.kind).toBe("down");
    if (state.kind === "down")
      expect(state.why).toBe("no connection to devbox could be opened");
  });

  test("a machine out of reach for ten minutes is reported once, with the cause", async () => {
    const { clock, near, life } = await bench(letsGoAtOnce);
    const reported: Away[] = [];
    near.away((away) => reported.push(away), life.signal);
    await pass(clock, AWAY_AFTER_MS - 1_000);
    expect(reported).toHaveLength(0);
    await pass(clock, 1_000);
    expect(reported).toEqual([
      {
        machine: devbox,
        since: new Date(FAKE_START).toISOString(),
        why: "devbox let the connection go before its daemon answered: nothing is serving there",
      },
    ]);
    await pass(clock, AWAY_AFTER_MS);
    expect(reported).toHaveLength(1);
  });
});

describe("stopping", () => {
  test("ends both ends with no timer left armed and every waiting request answered", async () => {
    const { clock, near, far: farEnd, life, served } = await up();
    const small = near.request(nextId(), tendy, "slow", null, null);
    const frames = near.frames(0, new AbortController().signal);
    const reading = frames[Symbol.asyncIterator]();
    const frame = reading.next();
    await settle();
    life.abort();
    await settle();
    const answer = await small;
    expect(answer.kind).toBe("fault");
    if (answer.kind === "fault")
      expect(answer.fault.reason).toBe("the link to devbox was stopped");
    expect((await frame).done).toBe(true);
    expect(farEnd.aborted).toEqual(["slow"]);
    expect((await settled(served)).kind).toBe("settled");
    expect(clock.pending()).toEqual([]);
  });

  test("a large request waiting when the link stops is answered too", async () => {
    const { near, life } = await up();
    const large = near.request(
      nextId(),
      tendy,
      "slow",
      "x".repeat(BULK_AT),
      null,
    );
    await settle();
    life.abort();
    const answer = await large;
    expect(answer.kind).toBe("fault");
  });
});

type HomeHeard = {
  readonly from: MachineId;
  readonly procedure: string;
  readonly input: Json;
};

type HomeProcedure = (
  from: MachineId,
  input: Json,
  signal: AbortSignal,
) => ReturnType<Served["call"]>;

const servedOf = (serves: Readonly<Record<string, HomeProcedure>>): Served => ({
  call: (_id, _by, procedure, input, signal, from) => {
    const one = Object.hasOwn(serves, procedure)
      ? serves[procedure]
      : undefined;
    return one === undefined
      ? Promise.resolve({
          kind: "failed",
          why: `the machine you sit at serves no ${procedure} over its link to ${from}: it serves ${Object.keys(serves).join(", ")}`,
        })
      : one(from, input, signal);
  },
  frames: async function* () {},
  listedAt: () => LISTS_NOTHING,
});

type HomeEnd = {
  readonly serves: Served;
  readonly heard: HomeHeard[];
  readonly aborted: string[];
  readonly written: Json[];
  release(procedure: string, value: Json): void;
};

const homeEnd = (): HomeEnd => {
  const heard: HomeHeard[] = [];
  const aborted: string[] = [];
  const written: Json[] = [];
  const held = new Map<string, (value: Json) => void>();
  const hold = (procedure: string): Promise<Json> =>
    new Promise<Json>((resolve) => held.set(procedure, resolve));
  const heardAs =
    (
      procedure: string,
      answer: (input: Json) => ReturnType<Served["call"]>,
    ): HomeProcedure =>
    async (from, input, signal) => {
      heard.push({ from, procedure, input });
      signal.addEventListener("abort", () => aborted.push(procedure), {
        once: true,
      });
      return answer(input);
    };
  return {
    serves: servedOf({
      roster: heardAs("roster", async (input) => ({
        kind: "snapshot",
        value: input,
      })),
      echo: heardAs("echo", async (input) => ({
        kind: "answered",
        value: input,
      })),
      fail: heardAs("fail", async () => ({
        kind: "failed",
        why: "the shelf is full",
      })),
      slow: heardAs("slow", async () => ({
        kind: "answered",
        value: await hold("slow"),
      })),
      big: heardAs("big", async () => ({
        kind: "answered",
        value: "y".repeat(BULK_AT),
      })),
      write: heardAs("write", async (input) => {
        await hold("write");
        written.push(input);
        return { kind: "answered", value: written.length };
      }),
    }),
    heard,
    aborted,
    written,
    release: (procedure, value) => {
      held.get(procedure)?.(value);
      held.delete(procedure);
    },
  };
};

type UpBench = {
  readonly clock: ManualClock;
  readonly fake: FakePipe;
  readonly pipe: Counted;
  readonly home: HomeEnd;
  readonly near: Link;
  readonly toHome: Link;
  readonly life: AbortController;
};

const upBench = async (over: (fake: FakePipe) => Pipe): Promise<UpBench> => {
  const clock = manualClock(FAKE_START);
  const fake = fakePipe();
  const pipe = counted(over(fake));
  const credential = mintLinkCredential({ random: seededRandom(13n) });
  const home = homeEnd();
  const life = new AbortController();
  const toHome = farLink(
    fake.serve(devbox),
    laptop,
    credential,
    far().served,
    { clock },
    report,
    life.signal,
  ).link;
  const near = linkServing(
    devbox,
    pipe,
    credential,
    home.serves,
    { clock },
    report,
    life.signal,
  );
  await settle();
  return { clock, fake, pipe, home, near, toHome, life };
};

const upAnd = (): Promise<UpBench> => upBench((fake) => fake);

const buffered = async (
  mode: "flush" | "silent" | "unreachable" | "no EOF",
) => {
  const events: string[] = [];
  const queued: Uint8Array[] = [];
  let send: Outgoing["send"] | null = null;
  const bench = await upBench((fake) => ({
    ...fake,
    open: async (machine, lane, signal) => {
      const opened = await fake.open(machine, lane, signal);
      if (lane !== "bulk" || opened.kind !== "opened") return opened;
      const { outgoing, incoming } = opened.channel;
      send = outgoing.send;
      const remote = incoming.getReader();
      let first = true;
      return {
        kind: "opened",
        channel: {
          outgoing: {
            send: async (bytes) => {
              if (first) {
                first = false;
                return outgoing.send(bytes);
              }
              if (mode === "unreachable") return { kind: "unreachable" };
              queued.push(bytes);
              return { kind: "sent" };
            },
            close: async () => {
              events.push("closed");
              await outgoing.close();
            },
          },
          incoming: new ReadableStream<Uint8Array>({
            pull: async (to) => {
              const part = await remote.read();
              if (!part.done) to.enqueue(part.value);
              else if (mode !== "no EOF") to.close();
            },
            cancel: () => {
              events.push("cancelled");
              queued.length = 0;
              return remote.cancel();
            },
          }),
        },
      };
    },
  }));
  const flush = async () => {
    if (send === null) throw new Error("No bulk channel");
    for (const bytes of queued.splice(0)) await send(bytes);
    await settle();
  };
  return { ...bench, events, flush };
};

const talkingOneWay = async () => {
  type Kept = { readonly line: string; send(): Promise<unknown> };
  const kept: Kept[] = [];
  let opens = 0;
  let deaf = false;
  let pings = 0;
  const made = await upBench((fake) => ({
    ...fake,
    open: async (machine, lane, signal) => {
      const opened = await fake.open(machine, lane, signal);
      if (lane !== "control" || opened.kind !== "opened") return opened;
      const { incoming, outgoing } = opened.channel;
      opens += 1;
      const goesDeaf = opens === 1;
      return {
        kind: "opened",
        channel: {
          incoming,
          outgoing: {
            close: () => outgoing.close(),
            send: async (bytes) => {
              const line = new TextDecoder().decode(bytes);
              if (line === '{"kind":"ping"}\n') pings += 1;
              if (!deaf || !goesDeaf) return outgoing.send(bytes);
              kept.push({ line, send: () => outgoing.send(bytes) });
              return { kind: "sent" };
            },
          },
        },
      };
    },
  }));
  const talk = async (ms: number): Promise<void> => {
    for (let gone = 0; gone < ms; gone += 1_000) {
      void made.toHome.request(nextId(), TEND_HAND, "echo", gone, null);
      await pass(made.clock, 1_000);
    }
  };
  const states: string[] = [];
  made.near.watch((state) => void states.push(state.kind), made.life.signal);
  return {
    ...made,
    states,
    talk,
    pings: () => pings,
    deafen: () => {
      deaf = true;
    },
    hearsOne: async (line: string) => {
      const at = kept.findIndex((one) => one.line === line);
      await kept.splice(at, 1)[0]?.send();
      await settle();
    },
    hears: async () => {
      deaf = false;
      for (const { send } of kept.splice(0)) await send();
      await settle();
    },
  };
};

describe("a far end that talks but hears nothing", () => {
  test("is dialed again once it has answered no ping for a minute, saying so, and calls waiting either way are answered over the new lane", async () => {
    const { deafen, near, pipe, talk, toHome, life } = await talkingOneWay();
    deafen();
    const down = near.request(nextId(), person, "echo", "down", null);
    const up = toHome.request(nextId(), TEND_HAND, "echo", "up", null);
    await talk(PING_AFTER_MS + PONG_LIMIT_MS - 1_000);
    const before = [near.state().kind, pipe.opens("control")];
    await talk(1_000);
    expect([before, near.state().kind, pipe.opens("control")]).toEqual([
      ["connected", 1],
      "connected",
      2,
    ]);
    expect([await down, await up]).toEqual([answered("down"), answered("up")]);
    expect(reported.splice(0)).toEqual([
      "devbox answered no ping, so it is dialed again",
    ]);
    life.abort();
  });

  test("keeps its link through a pause in the middle of an answer, though a ping waits behind it", async () => {
    const { clock, deafen, hears, near, pipe, talk, life } =
      await talkingOneWay();
    deafen();
    await talk(PING_AFTER_MS + 5_000);
    await pass(clock, PING_LIMIT_MS - 2_000);
    await hears();
    expect([near.state().kind, pipe.opens("control")]).toEqual([
      "connected",
      1,
    ]);
    life.abort();
  });

  test("keeps its link through a pause that starts just as a ping goes out, for as long as one that starts before it", async () => {
    const { clock, deafen, hears, near, pipe, states, talk, life } =
      await talkingOneWay();
    await talk(PING_AFTER_MS - 1_000);
    deafen();
    await pass(clock, PING_LIMIT_MS - 1_000);
    const before = near.state().kind;
    await hears();
    await pass(clock, PING_LIMIT_MS);
    expect([before, near.state().kind, pipe.opens("control"), states]).toEqual([
      "connected",
      "connected",
      1,
      [],
    ]);
    life.abort();
  });

  test("is dialed again a ping's wait after the person asks, though it talks on and an earlier ping is still out", async () => {
    const { clock, deafen, near, pipe, talk, life } = await talkingOneWay();
    deafen();
    const waiting = near.request(nextId(), person, "echo", "down", null);
    await talk(PING_AFTER_MS + 5_000);
    near.redial();
    await talk(PING_WAIT_MS - 1_000);
    near.redial();
    const before = pipe.opens("control");
    await talk(1_000);
    expect([before, pipe.opens("control"), near.state().kind]).toEqual([
      1,
      2,
      "connected",
    ]);
    expect(await waiting).toEqual(answered("down"));
    expect(reported.splice(0)).toEqual([
      "devbox answered no ping, so it is dialed again",
    ]);
    await pass(clock, PING_LIMIT_MS);
    expect(pipe.opens("control")).toBe(2);
    life.abort();
  });

  test("answers the person only by the ping they asked for, not by its answer to an earlier one", async () => {
    const { clock, deafen, hearsOne, near, pipe, talk, life } =
      await talkingOneWay();
    deafen();
    await talk(PING_AFTER_MS + 1_000);
    near.redial();
    await hearsOne('{"kind":"ping"}\n');
    await talk(PING_WAIT_MS - 1_000);
    const before = pipe.opens("control");
    await talk(1_000);
    expect([before, pipe.opens("control")]).toEqual([1, 2]);
    reported.splice(0);
    await pass(clock, PING_LIMIT_MS);
    life.abort();
  });

  test("keeps its link when it answers the ping the person asked for in time", async () => {
    const { deafen, hears, near, pipe, talk, life } = await talkingOneWay();
    deafen();
    await talk(PING_AFTER_MS + 1_000);
    near.redial();
    await talk(PING_WAIT_MS - 1_000);
    await hears();
    await talk(2 * PONG_LIMIT_MS);
    expect([near.state().kind, pipe.opens("control")]).toEqual([
      "connected",
      1,
    ]);
    life.abort();
  });

  test("that then falls quiet is down a ping's wait after the person asks, though a ping is already out, saying how long it was quiet", async () => {
    const { clock, deafen, near, talk, life } = await talkingOneWay();
    await talk(PING_AFTER_MS - 1_000);
    deafen();
    await pass(clock, 2_000);
    near.redial();
    await pass(clock, PING_WAIT_MS - 1_000);
    const before = near.state().kind;
    await pass(clock, 1_000);
    const state = near.state();
    expect([before, state.kind, state.kind === "down" && state.why]).toEqual([
      "connected",
      "down",
      "devbox went silent: nothing came back for 17 s, though it was pinged",
    ]);
    life.abort();
  });

  test("is dialed again when this machine wakes with a ping out, and a call that waited through the sleep is answered", async () => {
    const { clock, deafen, near, pipe, states, talk, life } =
      await talkingOneWay();
    await talk(PING_AFTER_MS - 1_000);
    deafen();
    const waiting = near.request(nextId(), person, "echo", "down", null);
    await pass(clock, 2_000);
    clock.stepWall(10 * PONG_LIMIT_MS);
    await pass(clock, PING_LIMIT_MS);
    expect(await waiting).toEqual(answered("down"));
    expect([near.state().kind, pipe.opens("control"), states]).toEqual([
      "connected",
      2,
      ["dialing", "connected"],
    ]);
    expect(reported.splice(0)).toEqual([
      "devbox answered no ping, so it is dialed again",
    ]);
    life.abort();
  });

  test("is pinged every fifteen seconds while it talks, not at every word", async () => {
    const { pings, talk, life } = await talkingOneWay();
    const before = pings();
    await talk(4 * PING_AFTER_MS);
    expect(pings() - before).toBe(4);
    life.abort();
  });

  test("keeps its link when its answer to a ping is only late, however long it then talks", async () => {
    const { deafen, hears, near, pipe, talk, life } = await talkingOneWay();
    deafen();
    await talk(PONG_LIMIT_MS);
    await hears();
    await talk(3 * PONG_LIMIT_MS);
    expect([near.state().kind, pipe.opens("control")]).toEqual([
      "connected",
      1,
    ]);
    life.abort();
  });
});

const homeFault = (
  procedure: string,
  reason: string,
  waitMs: number | null,
): Forwarded => ({
  kind: "fault",
  fault: { machine: laptop, procedure, reason, waitMs },
});

const unreachableSince = (at: number): string =>
  `the machine you sit at is unreachable: it has not reached this machine since ${new Date(at).toISOString()}`;

describe("a call from the far side to Home", () => {
  test("is answered by the procedure Home serves under that name, which is given the link's machine", async () => {
    const { home, toHome } = await upAnd();
    expect(
      await toHome.request(nextId(), TEND_HAND, "echo", "hello", null),
    ).toEqual(answered("hello"));
    expect(home.heard).toEqual([
      { from: devbox, procedure: "echo", input: "hello" },
    ]);
  });

  test("a refusal crosses naming Home, the procedure and the reason, with no wait", async () => {
    const { toHome } = await upAnd();
    expect(
      await toHome.request(nextId(), TEND_HAND, "fail", null, null),
    ).toEqual(homeFault("fail", "the shelf is full", null));
  });

  test("a name Home does not serve is refused in words, naming what it serves", async () => {
    const { home, toHome } = await upAnd();
    expect(
      await toHome.request(nextId(), TEND_HAND, "tools.burn", null, null),
    ).toEqual(
      homeFault(
        "tools.burn",
        "the machine you sit at serves no tools.burn over its link to devbox: it serves roster, echo, fail, slow, big, write",
        null,
      ),
    );
    expect(home.heard).toEqual([]);
  });

  test("a link made with nothing to serve refuses every name in words", async () => {
    const clock = manualClock(FAKE_START);
    const fake = fakePipe();
    const credential = mintLinkCredential({ random: seededRandom(14n) });
    const life = new AbortController();
    const toHome = farLink(
      fake.serve(devbox),
      laptop,
      credential,
      far().served,
      { clock },
      report,
      life.signal,
    ).link;
    link(devbox, fake, credential, { clock }, report, life.signal);
    await settle();
    expect(
      await toHome.request(nextId(), TEND_HAND, "tools.call", null, null),
    ).toEqual(
      homeFault(
        "tools.call",
        "the machine you sit at serves no tools.call over its link to devbox: it serves nothing",
        null,
      ),
    );
    life.abort();
  });

  test("a cancel its caller sends reaches the running procedure, and the link stays up", async () => {
    const { clock, near, home, toHome } = await upAnd();
    const caller = new AbortController();
    const asked = toHome.request(
      nextId(),
      TEND_HAND,
      "slow",
      null,
      caller.signal,
    );
    await settle();
    caller.abort();
    expect(await settled(asked)).toEqual({ kind: "rejected" });
    await settle();
    expect(home.aborted).toEqual(["slow"]);
    await pass(clock, 2 * PING_LIMIT_MS);
    expect(near.state().kind).toBe("connected");
    expect(
      await toHome.request(nextId(), TEND_HAND, "echo", "still", null),
    ).toEqual(answered("still"));
  });

  test("a large input travels on the bulk lane, and a small call is answered meanwhile", async () => {
    const { pipe, home, toHome } = await upAnd();
    const large = toHome.request(
      nextId(),
      TEND_HAND,
      "slow",
      "x".repeat(BULK_AT),
      null,
    );
    await settle();
    expect(pipe.opens("bulk")).toBe(1);
    expect(home.heard.map((each) => each.input)).toEqual(["x".repeat(BULK_AT)]);
    expect(
      await toHome.request(nextId(), TEND_HAND, "echo", "small", null),
    ).toEqual(answered("small"));
    expect((await settled(large)).kind).toBe("waiting");
    home.release("slow", "large done");
    expect(await large).toEqual(answered("large done"));
  });

  test("a large answer travels on the bulk lane", async () => {
    const { pipe, toHome } = await upAnd();
    expect(
      await toHome.request(nextId(), TEND_HAND, "big", null, null),
    ).toEqual(answered("y".repeat(BULK_AT)));
    expect(pipe.opens("bulk")).toBe(1);
  });

  test("a large reply can still be in the local pipe after write returns; the peer receives it before the lane closes", async () => {
    const { toHome, life, clock, events, flush } = await buffered("flush");
    const big = toHome.request(nextId(), TEND_HAND, "big", null, null);
    await settle();
    expect(events).toEqual([]);
    expect(
      await toHome.request(nextId(), TEND_HAND, "echo", "small", null),
    ).toEqual(answered("small"));
    await flush();
    expect(await settled(big)).toEqual({
      kind: "settled",
      value: answered("y".repeat(BULK_AT)),
    });
    expect(events).toEqual(["closed"]);
    life.abort();
    await settle();
    expect(clock.pending()).toEqual([]);
  });

  test("a failed bulk open answers the caller on the live control lane without running its call again", async () => {
    const { fake, toHome, home, life } = await upAnd();
    fake.refuse(devbox, { kind: "unreachable" });
    const answer = toHome.request(nextId(), TEND_HAND, "big", null, null);
    await settle();
    expect(await settled(answer)).toMatchObject({
      kind: "settled",
      value: { kind: "fault", fault: { procedure: "big" } },
    });
    expect(home.heard).toHaveLength(1);
    expect(
      await toHome.request(nextId(), TEND_HAND, "echo", "still", null),
    ).toEqual(answered("still"));
    life.abort();
  });

  test.each(["silent", "unreachable"] as const)(
    "when the bulk lane is %s, a healthy control lane delivers a failure",
    async (mode) => {
      const { clock, toHome, events, home, life } = await buffered(mode);
      const reply = toHome.request(nextId(), TEND_HAND, "big", null, null);
      await settle();
      if (mode === "silent") {
        await pass(clock, handMs(BULK_AT) - 1);
        expect((await settled(reply)).kind).toBe("waiting");
        await pass(clock, 1001);
      }
      expect(await settled(reply)).toMatchObject({
        kind: "settled",
        value: { kind: "fault", fault: { procedure: "big" } },
      });
      expect(events).toContain("closed");
      expect(home.heard).toHaveLength(1);
      expect(toHome.state().kind).toBe("connected");
      life.abort();
      await settle();
      expect(clock.pending()).toEqual([]);
    },
  );

  test("a peer that receives the reply but never closes the lane gets its answer once and is given only a bounded drain", async () => {
    const { toHome, events, clock, life, flush, home } =
      await buffered("no EOF");
    const reply = toHome.request(nextId(), TEND_HAND, "big", null, null);
    await settle();
    await flush();
    expect((await reply).kind).toBe("answered");
    expect(events).toEqual(["closed"]);
    await pass(clock, PING_WAIT_MS);
    expect(events).toEqual(["closed", "cancelled"]);
    expect(home.heard).toHaveLength(1);
    expect(
      await toHome.request(nextId(), TEND_HAND, "echo", "still", null),
    ).toEqual(answered("still"));
    life.abort();
    await settle();
    expect(clock.pending()).toEqual([]);
  });

  test("a repeat request while the previous bulk lane drains still gets the same reply without rerunning the call", async () => {
    const { toHome, life, flush, home } = await buffered("no EOF");
    const id = nextId();
    for (let attempt = 0; attempt < 2; attempt++) {
      const reply = toHome.request(id, TEND_HAND, "big", null, null);
      await settle();
      await flush();
      expect(await settled(reply)).toMatchObject({
        kind: "settled",
        value: { kind: "answered" },
      });
    }
    expect(home.heard).toHaveLength(1);
    life.abort();
  });

  test("each side replays the latest snapshot, refuses superseded data and still remembers other calls", async () => {
    const { near, toHome, life } = await upAnd();
    for (const side of [near, toHome]) {
      const read = (id: string, input: string) =>
        side.request(id, TEND_HAND, "roster", input, null);
      const once = (input: string) =>
        side.request("other", TEND_HAND, "echo", input, null);
      expect(await once("original")).toEqual(answered("original"));
      expect(await read("first", "oak")).toEqual(answered("oak"));
      expect(await read("last", "birch")).toEqual(answered("birch"));
      expect((await read("first", "ash")).kind).toBe("fault");
      expect(await read("last", "ash")).toEqual(answered("birch"));
      expect(await once("duplicate")).toEqual(answered("original"));
    }
    life.abort();
  });

  test("a control reconnect resends the buffered reply on the next lane without running its call again", async () => {
    const { toHome, events, clock, life, flush, home, fake } =
      await buffered("flush");
    const reply = toHome.request(nextId(), TEND_HAND, "big", null, null);
    await settle();
    fake.cut(devbox);
    await settle();
    await flush();
    expect((await reply).kind).toBe("answered");
    expect(home.heard).toHaveLength(1);
    expect(events).toContain("closed");
    life.abort();
    await settle();
    expect(clock.pending()).toEqual([]);
  });

  test("cancelling an upward request ends its buffered reply without waiting for a deadline", async () => {
    const { toHome, events, clock, life } = await buffered("silent");
    const caller = new AbortController();
    const reply = toHome.request(
      nextId(),
      TEND_HAND,
      "big",
      null,
      caller.signal,
    );
    await settle();
    expect(events).toEqual([]);
    caller.abort();
    expect((await settled(reply)).kind).toBe("rejected");
    await settle();
    expect(events).toContain("cancelled");
    life.abort();
    await settle();
    expect(clock.pending()).toEqual([]);
  });

  test("a large call its caller drops is cancelled at Home", async () => {
    const { home, toHome } = await upAnd();
    const caller = new AbortController();
    const large = toHome.request(
      nextId(),
      TEND_HAND,
      "slow",
      "x".repeat(BULK_AT),
      caller.signal,
    );
    await settle();
    caller.abort();
    expect(await settled(large)).toEqual({ kind: "rejected" });
    await settle();
    expect(home.aborted).toEqual(["slow"]);
  });

  test("a call made while the link is down is sent once Home dials back, and answered", async () => {
    const { clock, fake, home, toHome } = await upAnd();
    fake.refuse(devbox, { kind: "unreachable" });
    fake.cut(devbox);
    await settle();
    const asked = toHome.request(nextId(), TEND_HAND, "echo", "later", null);
    await settle();
    expect((await settled(asked)).kind).toBe("waiting");
    fake.admit(devbox);
    await pass(clock, REDIAL_MS[0] ?? 0);
    expect(await asked).toEqual(answered("later"));
    expect(home.heard).toHaveLength(1);
  });

  test("once Home has been gone a ping's wait, a waiting call and every new one is answered naming Home unreachable and when it tries again", async () => {
    const { clock, fake, home, toHome } = await upAnd();
    fake.refuse(devbox, { kind: "unreachable" });
    const lost = clock.now();
    fake.cut(devbox);
    await settle();
    const waiting = toHome.request(nextId(), TEND_HAND, "echo", "waits", null);
    await pass(clock, PING_WAIT_MS - 1_000);
    expect((await settled(waiting)).kind).toBe("waiting");
    await pass(clock, 1_000);
    expect(await waiting).toEqual(
      homeFault("echo", unreachableSince(lost), 16_000),
    );
    expect(
      await toHome.request(nextId(), TEND_HAND, "fail", null, null),
    ).toEqual(homeFault("fail", unreachableSince(lost), 16_000));
    await pass(clock, 3_000);
    expect(
      await toHome.request(nextId(), TEND_HAND, "echo", null, null),
    ).toEqual(homeFault("echo", unreachableSince(lost), 13_000));
    expect(home.heard).toEqual([]);
  });

  test("a call Home was sent before it was lost for a ping's wait is answered naming Home unreachable, though Home may have run it", async () => {
    const { clock, fake, home, toHome } = await upAnd();
    const asked = toHome.request(
      nextId(),
      TEND_HAND,
      "write",
      "the shelf item",
      null,
    );
    await settle();
    fake.refuse(devbox, { kind: "unreachable" });
    const lost = clock.now();
    fake.cut(devbox);
    await settle();
    home.release("write", null);
    await pass(clock, PING_WAIT_MS);
    expect(await asked).toEqual(
      homeFault("write", unreachableSince(lost), 16_000),
    );
    expect(home.written).toEqual(["the shelf item"]);
  });

  test("a call resent after a redial runs once at Home", async () => {
    const { fake, pipe, home, toHome } = await upAnd();
    const asked = toHome.request(nextId(), TEND_HAND, "slow", "once", null);
    await settle();
    fake.cut(devbox);
    await settle();
    expect(pipe.opens("control")).toBe(2);
    home.release("slow", "ran");
    expect(await asked).toEqual(answered("ran"));
    expect(home.heard.map((each) => each.procedure)).toEqual(["slow"]);
  });

  test("a write Home finished while its answer was lost is answered from what Home kept, and lands once", async () => {
    const { fake, home, toHome } = await upAnd();
    const asked = toHome.request(
      nextId(),
      TEND_HAND,
      "write",
      "the shelf item",
      null,
    );
    await settle();
    fake.stall(devbox);
    home.release("write", null);
    await settle();
    fake.cut(devbox);
    await settle();
    fake.flow(devbox);
    await settle();
    expect(await asked).toEqual(answered(1));
    expect(home.written).toEqual(["the shelf item"]);
    expect(home.heard).toHaveLength(1);
  });

  test("stopping answers every waiting call and leaves no timer armed", async () => {
    const { clock, fake, home, toHome, life } = await upAnd();
    const running = toHome.request(nextId(), TEND_HAND, "slow", null, null);
    await settle();
    fake.refuse(devbox, { kind: "unreachable" });
    fake.cut(devbox);
    await settle();
    const waiting = toHome.request(nextId(), TEND_HAND, "echo", null, null);
    await settle();
    life.abort();
    await settle();
    expect(await running).toEqual(
      homeFault(
        "slow",
        "the link from the machine you sit at was stopped",
        null,
      ),
    );
    expect(await waiting).toEqual(
      homeFault(
        "echo",
        "the link from the machine you sit at was stopped",
        null,
      ),
    );
    expect(
      await toHome.request(nextId(), TEND_HAND, "echo", null, null),
    ).toEqual(
      homeFault(
        "echo",
        "the link from the machine you sit at was stopped",
        null,
      ),
    );
    expect(home.aborted).toEqual(["slow"]);
    expect(clock.pending()).toEqual([]);
  });
});

type RawFar = {
  send(message: Json): Promise<void>;
  say(words: string): Promise<void>;
  readonly heard: Json[];
};

const rawFar = (fake: FakePipe): RawFar => {
  const heard: Json[] = [];
  let control: Outgoing | null = null;
  const ready = Promise.withResolvers<void>();
  void (async () => {
    const lanes = fake.serve(devbox).getReader();
    const first = await lanes.read();
    if (first.done) return;
    control = first.value.channel.outgoing;
    ready.resolve();
    const reader = first.value.channel.incoming.getReader();
    const decoder = new TextDecoder();
    let held = "";
    let proofSkipped = false;
    let bytes = await reader.read();
    while (!bytes.done) {
      held += decoder.decode(bytes.value, { stream: true });
      const whole = held.split("\n");
      held = whole.pop() ?? "";
      for (const line of whole.slice(proofSkipped ? 0 : 1))
        heard.push(JSON.parse(line) as Json);
      proofSkipped ||= whole.length > 0;
      bytes = await reader.read();
    }
  })();
  const say = async (words: string): Promise<void> => {
    await ready.promise;
    await control?.send(encoder.encode(words));
    await settle();
  };
  return {
    say,
    send: (message) => say(`${JSON.stringify(message)}\n`),
    heard,
  };
};

describe("the person asks for a link while one long answer still arrives on it", () => {
  const answering = async () => {
    const clock = manualClock(FAKE_START);
    const fake = fakePipe();
    const pipe = counted(fake);
    const stub = rawFar(fake);
    const life = new AbortController();
    const near = link(
      devbox,
      pipe,
      mintLinkCredential({ random: seededRandom(16n) }),
      { clock },
      report,
      life.signal,
    );
    await stub.send({ kind: "pong" });
    const asked = near.request("big-1", person, "big", null, null);
    await stub.say('{"kind":"answer","id":"big-1","value":"');
    near.redial();
    const arrives = async (seconds: number): Promise<void> => {
      for (let gone = 0; gone < seconds; gone += 1) {
        await stub.say("x");
        await pass(clock, 1_000);
      }
    };
    return { arrives, asked, clock, life, near, pipe, stub };
  };

  test("the link is kept while the answer grows, and the answer is given", async () => {
    const { arrives, asked, life, near, pipe, stub } = await answering();
    await arrives(40);
    await stub.say('"}\n');
    await stub.send({ kind: "pong" });
    expect(await asked).toEqual(answered("x".repeat(40)));
    expect([near.state().kind, pipe.opens("control")]).toEqual([
      "connected",
      1,
    ]);
    life.abort();
  });

  test("the link is replaced a ping's wait after the answer stops growing", async () => {
    const { arrives, clock, life, pipe } = await answering();
    await arrives(20);
    await pass(clock, PING_WAIT_MS - 2_000);
    const before = pipe.opens("control");
    await pass(clock, 2_000);
    expect([before, pipe.opens("control")]).toEqual([1, 2]);
    expect(reported.splice(0)).toEqual([
      "devbox answered no ping, so it is dialed again",
    ]);
    life.abort();
  });
});

describe("who Home hears a far call from", () => {
  test("a frame cannot name another machine: Home gives the procedure the link's machine, and a frame with a field of its own is not run", async () => {
    const clock = manualClock(FAKE_START);
    const fake = fakePipe();
    const credential = mintLinkCredential({ random: seededRandom(15n) });
    const home = homeEnd();
    const life = new AbortController();
    const stub = rawFar(fake);
    linkServing(
      devbox,
      fake,
      credential,
      home.serves,
      { clock },
      report,
      life.signal,
    );
    await stub.send({ kind: "pong" });
    const claims = { machine: "vm", by: { kind: "machine", machine: "vm" } };
    await stub.send({
      kind: "call",
      id: "c-1",
      procedure: "echo",
      input: claims,
      by: person,
      listed: SAID,
    });
    await stub.send({
      kind: "call",
      id: "c-2",
      procedure: "echo",
      input: null,
      by: person,
      listed: SAID,
      machine: "vm",
    });
    await settle();
    expect(home.heard).toEqual([
      { from: devbox, procedure: "echo", input: claims },
    ]);
    expect(
      stub.heard.filter((each) =>
        JSON.stringify(each).startsWith('{"kind":"answer"'),
      ),
    ).toEqual([{ kind: "answer", id: "c-1", value: claims }]);
    life.abort();
  });

  test("Home answers a call it already ran from what it kept, for the last 4096 far calls and no more", async () => {
    const clock = manualClock(FAKE_START);
    const fake = fakePipe();
    const credential = mintLinkCredential({ random: seededRandom(16n) });
    const home = homeEnd();
    const life = new AbortController();
    const stub = rawFar(fake);
    linkServing(
      devbox,
      fake,
      credential,
      home.serves,
      { clock },
      report,
      life.signal,
    );
    await stub.send({ kind: "pong" });
    await stub.send({
      kind: "call",
      id: "c-first",
      procedure: "echo",
      input: "first",
      by: person,
      listed: SAID,
    });
    await stub.send({
      kind: "call",
      id: "c-first",
      procedure: "echo",
      input: "first",
      by: person,
      listed: SAID,
    });
    await settle();
    expect(home.heard).toHaveLength(1);
    for (let at = 0; at < 4096; at += 1)
      await stub.send({
        kind: "call",
        id: `c-${at}`,
        procedure: "echo",
        input: at,
        by: person,
        listed: SAID,
      });
    await settle();
    await stub.send({
      kind: "call",
      id: "c-first",
      procedure: "echo",
      input: "first",
      by: person,
      listed: SAID,
    });
    await settle();
    expect(home.heard.filter((each) => each.input === "first")).toHaveLength(2);
    life.abort();
  });
});

type Judging = { readonly served: Served; readonly heard: string[] };

const refusingFirst = (refusals: number): Judging => {
  const heard: string[] = [];
  return {
    heard,
    served: {
      call: async (id, _by, _procedure, input) => {
        heard.push(id);
        return heard.length <= refusals
          ? { kind: "notRun", why: "it is still starting" }
          : { kind: "answered", value: input };
      },
      frames: async function* () {},
      listedAt: () => LISTS_NOTHING,
    },
  };
};

type Asker = Pick<Link, "request" | "watch">;

const linkedBy = (
  asking: "the machine you sit at" | "the far machine",
  judging: Judging,
): { readonly asker: Asker; readonly life: AbortController } => {
  const clock = manualClock(FAKE_START);
  const fake = fakePipe();
  const credential = mintLinkCredential({ random: seededRandom(21n) });
  const life = new AbortController();
  const down = asking === "the machine you sit at";
  const quiet = refusingFirst(0).served;
  const up = farLink(
    fake.serve(devbox),
    laptop,
    credential,
    down ? judging.served : quiet,
    { clock },
    report,
    life.signal,
  );
  const near = linkServing(
    devbox,
    fake,
    credential,
    down ? quiet : judging.served,
    { clock },
    report,
    life.signal,
  );
  return { asker: down ? near : up.link, life };
};

describe.each(["the machine you sit at", "the far machine"] as const)(
  "a call from %s that the other end refuses before any of it runs",
  (asking) => {
    test("is judged again when it is asked again under its id, and once it has run it is answered from what was kept", async () => {
      const judging = refusingFirst(1);
      const { asker, life } = linkedBy(asking, judging);
      await settle();
      const early = await asker.request("say-1", person, "echo", 1, null);
      const later = await asker.request("say-1", person, "echo", 1, null);
      const again = await asker.request("say-1", person, "echo", 1, null);
      life.abort();
      expect([
        early.kind === "fault" ? early.fault.reason : early.value,
        later,
        again,
        judging.heard,
      ]).toEqual([
        "it is still starting",
        answered(1),
        answered(1),
        ["say-1", "say-1"],
      ]);
    });

    test("is put on the link once when it is made as the link connects, so it is not also run after it was refused", async () => {
      const judging = refusingFirst(1);
      const { asker, life } = linkedBy(asking, judging);
      const asked: Promise<Forwarded>[] = [];
      asker.watch((state) => {
        if (state.kind === "connected")
          asked.push(asker.request("say-1", person, "echo", 1, null));
      }, life.signal);
      await settle();
      const answers = await Promise.all(asked);
      life.abort();
      expect([answers.map((one) => one.kind), judging.heard]).toEqual([
        ["fault"],
        ["say-1"],
      ]);
    });
  },
);

describe("the hand a call up to Home carries", () => {
  test("the id of a call up to Home is its caller's, and a request again under an id Home finished is answered from what Home kept, not run again", async () => {
    const clock = manualClock(FAKE_START);
    const fake = fakePipe();
    const credential = mintLinkCredential({ random: seededRandom(20n) });
    const life = new AbortController();
    const heard: string[] = [];
    const up = farLink(
      fake.serve(devbox),
      laptop,
      credential,
      far().served,
      { clock },
      report,
      life.signal,
    );
    linkServing(
      devbox,
      fake,
      credential,
      {
        call: async (id, _by, _procedure, input) => {
          heard.push(id);
          return { kind: "answered", value: input };
        },
        frames: async function* () {},
        listedAt: () => LISTS_NOTHING,
      },
      { clock },
      report,
      life.signal,
    );
    await settle();
    const answers = [
      await up.link.request("up-3", TEND_HAND, "echo", 1, null),
      await up.link.request("up-3", TEND_HAND, "echo", 1, null),
    ];
    life.abort();
    expect([answers, heard]).toEqual([[answered(1), answered(1)], ["up-3"]]);
  });

  test("a request up to Home under an id Home has not answered yet is thrown back, and the first is answered as it would have been", async () => {
    const clock = manualClock(FAKE_START);
    const fake = fakePipe();
    const credential = mintLinkCredential({ random: seededRandom(21n) });
    const life = new AbortController();
    const heard: string[] = [];
    const released = Promise.withResolvers<void>();
    const up = farLink(
      fake.serve(devbox),
      laptop,
      credential,
      far().served,
      { clock },
      report,
      life.signal,
    );
    linkServing(
      devbox,
      fake,
      credential,
      {
        call: async (id, _by, _procedure, input) => {
          heard.push(id);
          await released.promise;
          return { kind: "answered", value: input };
        },
        frames: async function* () {},
        listedAt: () => LISTS_NOTHING,
      },
      { clock },
      report,
      life.signal,
    );
    await settle();
    const first = up.link.request("up-4", TEND_HAND, "echo", 1, null);
    await settle();
    await expect(
      up.link.request("up-4", TEND_HAND, "echo", 1, null),
    ).rejects.toThrow("one id is one call");
    released.resolve();
    const answer = await first;
    life.abort();
    expect([answer, heard]).toEqual([answered(1), ["up-4"]]);
  });

  test("the far side's link to Home sends the person's hand, a Tendy's and Tend's as stated", async () => {
    const clock = manualClock(FAKE_START);
    const fake = fakePipe();
    const credential = mintLinkCredential({ random: seededRandom(17n) });
    const life = new AbortController();
    const hands: Hand[] = [];
    const up = farLink(
      fake.serve(devbox),
      laptop,
      credential,
      far().served,
      { clock },
      report,
      life.signal,
    );
    linkServing(
      devbox,
      fake,
      credential,
      {
        call: async (_id, by, _procedure, input) => {
          hands.push(by);
          return { kind: "answered", value: input };
        },
        frames: async function* () {},
        listedAt: () => LISTS_NOTHING,
      },
      { clock },
      report,
      life.signal,
    );
    await settle();
    const answers = [
      await up.link.request(nextId(), person, "echo", 1, null),
      await up.link.request(nextId(), tendy, "echo", 2, null),
      await up.link.request(nextId(), { kind: "tend" }, "echo", 3, null),
    ];
    life.abort();
    expect(answers).toEqual([answered(1), answered(2), answered(3)]);
    expect(hands).toEqual([person, tendy, { kind: "tend" }]);
  });

  test("a frame up to Home in no hand, or in a hand that does not read, is refused in words and Home hears nothing", async () => {
    const clock = manualClock(FAKE_START);
    const fake = fakePipe();
    const credential = mintLinkCredential({ random: seededRandom(18n) });
    const hands: Hand[] = [];
    const life = new AbortController();
    const stub = rawFar(fake);
    linkServing(
      devbox,
      fake,
      credential,
      {
        call: async (_id, by, _procedure, input) => {
          hands.push(by);
          return { kind: "answered", value: input };
        },
        frames: async function* () {},
        listedAt: () => LISTS_NOTHING,
      },
      { clock },
      report,
      life.signal,
    );
    await stub.send({ kind: "pong" });
    await stub.send({
      kind: "call",
      id: "c-none",
      procedure: "echo",
      input: null,
      by: null,
      listed: SAID,
    });
    await stub.send({
      kind: "call",
      id: "c-machine",
      procedure: "echo",
      input: null,
      by: { kind: "machine", machine: "vm" },
      listed: SAID,
    });
    await settle();
    life.abort();
    expect([
      hands,
      stub.heard.filter((each) =>
        JSON.stringify(each).startsWith('{"kind":"failed"'),
      ),
    ]).toEqual([
      [],
      [
        {
          kind: "failed",
          id: "c-none",
          why: "echo came over the link in no hand: a call states the person's hand, a Tendy's or Tend's",
        },
        {
          kind: "failed",
          id: "c-machine",
          why: expect.stringContaining(
            "echo came over the link in a hand that does not read",
          ),
        },
      ],
    ]);
  });

  test("a frame that says it is in Tend's hand arrives at Home as Tend's", async () => {
    const clock = manualClock(FAKE_START);
    const fake = fakePipe();
    const credential = mintLinkCredential({ random: seededRandom(18n) });
    const hands: Hand[] = [];
    const life = new AbortController();
    const stub = rawFar(fake);
    linkServing(
      devbox,
      fake,
      credential,
      {
        call: async (_id, by, _procedure, input) => {
          hands.push(by);
          return { kind: "answered", value: input };
        },
        frames: async function* () {},
        listedAt: () => LISTS_NOTHING,
      },
      { clock },
      report,
      life.signal,
    );
    await stub.send({ kind: "pong" });
    await stub.send({
      kind: "call",
      id: "c-tend",
      procedure: "echo",
      input: null,
      by: { kind: "tend" },
      listed: SAID,
    });
    await settle();
    life.abort();
    expect([
      hands,
      stub.heard.filter((each) =>
        JSON.stringify(each).startsWith('{"kind":"answer"'),
      ),
    ]).toEqual([
      [{ kind: "tend" }],
      [{ kind: "answer", id: "c-tend", value: null }],
    ]);
  });

  test("the far side's link reads dialing, then connected while Home holds its lane, then down once Home is gone, and tells a watcher each change", async () => {
    const clock = manualClock(FAKE_START);
    const fake = fakePipe();
    const credential = mintLinkCredential({ random: seededRandom(19n) });
    const life = new AbortController();
    const up = farLink(
      fake.serve(devbox),
      laptop,
      credential,
      far().served,
      { clock },
      report,
      life.signal,
    );
    const before = up.link.state().kind;
    const heard: string[] = [];
    up.link.watch((state) => heard.push(state.kind), life.signal);
    linkServing(
      devbox,
      fake,
      credential,
      servedOf({}),
      { clock },
      report,
      life.signal,
    );
    await settle();
    const reached = up.link.state().kind;
    fake.refuse(devbox, { kind: "unreachable" });
    fake.cut(devbox);
    await settle();
    const lost = up.link.state();
    life.abort();
    await settle();
    expect([before, reached, lost.kind, heard]).toEqual([
      "dialing",
      "connected",
      "down",
      ["connected", "down"],
    ]);
  });
});

type Stamped = { readonly id: string; readonly listed: ListedAt };

const stamping = (
  sequence: () => number,
  instance: string,
  heard: Stamped[],
): Served => ({
  call: async (id, _by, _procedure, input, _signal, _from, listed) => {
    heard.push({ id, listed });
    return { kind: "answered", value: input };
  },
  frames: async function* () {},
  listedAt: () => ({ instance, revision: sequence() }),
});

describe("a call says how much its sender had listed", () => {
  test("a call down to a far machine carries the near daemon's instance and its change sequence as each frame is written, and the far end hands that pair to what it serves", async () => {
    const clock = manualClock(FAKE_START);
    const fake = fakePipe();
    const credential = mintLinkCredential({ random: seededRandom(31n) });
    const life = new AbortController();
    const heardFar: Stamped[] = [];
    let revision = 3;
    void serveLink(
      fake.serve(devbox),
      laptop,
      credential,
      stamping(() => 0, "i-devbox", heardFar),
      { clock },
      report,
      life.signal,
    );
    const near = linkServing(
      devbox,
      fake,
      credential,
      stamping(() => revision, "i-laptop", []),
      { clock },
      report,
      life.signal,
    );
    await settle();
    await near.request("down-1", person, "echo", 1, null);
    revision = 8;
    await near.request("down-2", person, "echo", 2, null);
    life.abort();
    expect(heardFar).toEqual([
      { id: "down-1", listed: { instance: "i-laptop", revision: 3 } },
      { id: "down-2", listed: { instance: "i-laptop", revision: 8 } },
    ]);
  });

  test("a call up to the machine you sit at carries the far daemon's own pair", async () => {
    const clock = manualClock(FAKE_START);
    const fake = fakePipe();
    const credential = mintLinkCredential({ random: seededRandom(32n) });
    const life = new AbortController();
    const heardHome: Stamped[] = [];
    let revision = 5;
    const up = farLink(
      fake.serve(devbox),
      laptop,
      credential,
      stamping(() => revision, "i-devbox", []),
      { clock },
      report,
      life.signal,
    );
    linkServing(
      devbox,
      fake,
      credential,
      stamping(() => 0, "i-laptop", heardHome),
      { clock },
      report,
      life.signal,
    );
    await settle();
    await up.link.request("up-1", TEND_HAND, "echo", 1, null);
    revision = 6;
    await up.link.request("up-2", TEND_HAND, "echo", 2, null);
    life.abort();
    expect(heardHome).toEqual([
      { id: "up-1", listed: { instance: "i-devbox", revision: 5 } },
      { id: "up-2", listed: { instance: "i-devbox", revision: 6 } },
    ]);
  });

  test("a call frame that does not say how much its sender had listed is not read, either way: nothing runs and nothing answers", async () => {
    const b = await up();
    const down = await said(b, {
      kind: "call",
      id: "x-1",
      procedure: "echo",
      input: 1,
      by: person,
    });
    const clock = manualClock(FAKE_START);
    const fake = fakePipe();
    const credential = mintLinkCredential({ random: seededRandom(33n) });
    const home = homeEnd();
    const life = new AbortController();
    const stub = rawFar(fake);
    linkServing(
      devbox,
      fake,
      credential,
      home.serves,
      { clock },
      report,
      life.signal,
    );
    await stub.send({ kind: "pong" });
    await stub.send({
      kind: "call",
      id: "c-unsaid",
      procedure: "echo",
      input: null,
      by: person,
    });
    await stub.send({
      kind: "call",
      id: "c-half",
      procedure: "echo",
      input: null,
      by: person,
      listed: { instance: "i-far" },
    });
    await settle();
    life.abort();
    b.life.abort();
    expect([
      down,
      b.far.heard,
      home.heard,
      stub.heard.filter((each) => JSON.stringify(each).includes('"id":"c-')),
    ]).toEqual([[], [], [], []]);
  });
});

describe("a machine on main's wire and one on this branch", () => {
  test("exchange a read, a write and a start both ways: each answer is main's frame, and each settles", async () => {
    const clock = manualClock(FAKE_START);
    const fake = fakePipe();
    const credential = mintLinkCredential({ random: seededRandom(34n) });
    const life = new AbortController();
    const stub = rawFar(fake);
    const answering =
      (value: Json): HomeProcedure =>
      async () => ({ kind: "answered", value });
    const home = linkServing(
      devbox,
      fake,
      credential,
      servedOf({
        "tendies.state": answering("idle"),
        "settings.write": answering("written"),
        "tendies.start": answering("started"),
      }),
      { clock },
      report,
      life.signal,
    );
    await stub.send({ kind: "pong" });
    const procedures = ["tendies.state", "settings.write", "tendies.start"];
    for (const [at, procedure] of procedures.entries())
      await stub.send({
        kind: "call",
        id: `up-${at}`,
        procedure,
        input: null,
        by: person,
        listed: SAID,
      });
    const asked = procedures.map((procedure, at) =>
      home.request(`down-${at}`, person, procedure, null, null),
    );
    await settle();
    for (const [at, value] of ["busy", "kept", "begun"].entries())
      await stub.send({ kind: "answer", id: `down-${at}`, value });
    const downs = await Promise.all(asked.map((one) => settled(one)));
    life.abort();
    expect(
      stub.heard.filter((each) =>
        JSON.stringify(each).startsWith('{"kind":"answer"'),
      ),
    ).toEqual([
      { kind: "answer", id: "up-0", value: "idle" },
      { kind: "answer", id: "up-1", value: "written" },
      { kind: "answer", id: "up-2", value: "started" },
    ]);
    expect(downs).toEqual([
      { kind: "settled", value: { kind: "answered", value: "busy" } },
      { kind: "settled", value: { kind: "answered", value: "kept" } },
      { kind: "settled", value: { kind: "answered", value: "begun" } },
    ]);
  });
});

describe("a file piece sent to Home", () => {
  const piece = { kind: "read", answer: { data: "YQ==" } };
  const read = (id: string) => ({
    kind: "call",
    id,
    procedure: "files.read",
    input: null,
    by: TEND_HAND,
    listed: SAID,
  });

  test.each([
    ["files.read", piece],
    ["boards.pageFile", { kind: "read", answer: { data: "YQ==", total: 1 } }],
  ])(
    "%s replays a lost answer on reconnect, then keeps the id without the bytes once Home confirms receipt",
    async (procedure, piece) => {
      const { fake, near, far, life } = await up();
      const id = nextId();
      const asked = near.request(id, TEND_HAND, procedure, null, null);
      await settle();
      fake.stall(devbox);
      far.release(procedure, piece);
      await settle();
      fake.cut(devbox);
      await settle();
      fake.flow(devbox);
      expect(await asked).toEqual(answered(piece));
      expect(
        await near.request(id, TEND_HAND, procedure, null, null),
      ).toMatchObject({
        kind: "fault",
        fault: { reason: "This file piece was received. Request a fresh one." },
      });
      expect((await near.request(id, person, "echo", "other", null)).kind).toBe(
        "fault",
      );
      expect(far.heard).toHaveLength(1);
      life.abort();
    },
  );

  test("an old Home can repeat the same read, and only a matching receipt replaces the kept answer", async () => {
    const b = await up();
    const id = nextId();
    const call = read(id);
    await said(b, call);
    b.far.release("files.read", piece);
    const reply = await said(b, call);
    const receipt = { kind: "pieceReceived", id, number: 1 };
    expect(reply).toEqual([
      { kind: "piece", id, number: 1 },
      { kind: "answer", id, value: piece },
    ]);
    for (const message of [
      { ...receipt, number: 2 },
      { ...receipt, number: "1" },
      { ...receipt, extra: true },
      { ...receipt, id: nextId() },
    ])
      await said(b, message);
    const stale = await b.fake.open(devbox, "control", null);
    const bulk = await b.fake.open(devbox, "bulk", null);
    if (stale.kind !== "opened" || bulk.kind !== "opened")
      throw new Error("no lane");
    await stale.channel.outgoing.send(
      encoder.encode(`${b.credential.line()}\n`),
    );
    expect(await said(b, call)).toEqual(reply);
    await stale.channel.outgoing.send(
      encoder.encode(`${JSON.stringify(receipt)}\n`),
    );
    await bulk.channel.outgoing.send(
      encoder.encode(`${b.credential.line()}\n${JSON.stringify(receipt)}\n`),
    );
    expect(await said(b, call)).toEqual(reply);
    await said(b, receipt);
    await said(b, receipt);
    expect(await said(b, call)).toEqual([
      {
        kind: "failed",
        id,
        why: "This file piece was received. Request a fresh one.",
      },
    ]);
    expect(b.far.heard).toHaveLength(1);
    b.life.abort();
  });

  test("a receipt cannot replace another procedure's answer or a refused read", async () => {
    const b = await up();
    const id = nextId();
    const refused = { kind: "refused", error: "invalid", why: "gone" };
    const first = b.near.request(id, TEND_HAND, "files.read", null, null);
    await settle();
    b.far.release("files.read", refused);
    expect(await first).toEqual(answered(refused));
    const other = nextId();
    expect(await b.near.request(other, person, "echo", piece, null)).toEqual(
      answered(piece),
    );
    for (const key of [id, other])
      await said(b, { kind: "pieceReceived", id: key, number: 1 });
    expect(
      await b.near.request(id, TEND_HAND, "files.read", null, null),
    ).toEqual(answered(refused));
    expect(await b.near.request(other, person, "echo", null, null)).toEqual(
      answered(piece),
    );
    expect(b.far.heard).toHaveLength(2);
    b.life.abort();
  });

  test("receipt keeps the same place in the last 4096 replies and a stale receipt cannot retire a new piece", async () => {
    const b = await up();
    const id = nextId();
    const call = read(id);
    const asked = b.near.request(id, TEND_HAND, "files.read", null, null);
    await settle();
    b.far.release("files.read", piece);
    expect(await asked).toEqual(answered(piece));
    for (let i = 0; i < 4095; i += 1)
      await b.near.request(nextId(), person, "echo", null, null);
    expect((await b.near.request(id, person, "echo", null, null)).kind).toBe(
      "fault",
    );
    await b.near.request(nextId(), person, "echo", null, null);
    await said(b, call);
    b.far.release("files.read", piece);
    const reply = await said(b, call);
    expect(reply).toContainEqual({ kind: "answer", id, value: piece });
    await said(b, { kind: "pieceReceived", id, number: 1 });
    expect(await said(b, call)).toEqual(reply);
    expect(b.far.heard.filter((each) => each.id === id)).toHaveLength(2);
    b.life.abort();
  });

  test("an old machine's reply still settles and a cancelled or unrelated request never confirms a piece", async () => {
    const fake = fakePipe();
    const stub = rawFar(fake);
    const life = new AbortController();
    const near = link(
      devbox,
      fake,
      mintLinkCredential({ random: seededRandom(7n) }),
      { clock: manualClock(FAKE_START) },
      report,
      life.signal,
    );
    await stub.send({ kind: "pong" });
    const id = nextId();
    const old = near.request(id, TEND_HAND, "files.read", null, null);
    await stub.send({ kind: "answer", id, value: piece });
    expect(await old).toEqual(answered(piece));
    const stop = new AbortController();
    const cancelled = nextId();
    const dropped = near.request(
      cancelled,
      TEND_HAND,
      "files.read",
      null,
      stop.signal,
    );
    await stub.send({ kind: "piece", id: cancelled, number: 1 });
    stop.abort();
    expect(await settled(dropped)).toEqual({ kind: "rejected" });
    await stub.send({ kind: "answer", id: cancelled, value: piece });
    const other = nextId();
    const asked = near.request(other, person, "echo", null, null);
    await stub.send({ kind: "piece", id: other, number: 2 });
    await stub.send({ kind: "answer", id: other, value: piece });
    expect(await asked).toEqual(answered(piece));
    expect(
      stub.heard.filter((line) =>
        JSON.stringify(line).includes("pieceReceived"),
      ),
    ).toEqual([]);
    life.abort();
  });
});
