import { afterEach, describe, expect, test } from "bun:test";

import { fakePipe, type FakePipe } from "../../../../packages/pipe/src/fake";
import { CLOUD_SIGN_IN } from "../../../../packages/pipe/src/ssh";
import {
  FAKE_START,
  manualClock,
  seededRandom,
  type ManualClock,
} from "../../../../packages/world/src/fake";
import {
  stampOf,
  type MachineId,
  type Output,
} from "../../../../packages/world/src/index";
import {
  LISTS_NOTHING,
  link,
  mintLinkCredential,
  PING_WAIT_MS,
  serveLink,
  type Link,
  type LinkCredential,
  type LinkState,
  type Served,
} from "../link/index";
import { done, refused } from "../../../../packages/tend/src/answers";
import type { Answer } from "../../../../packages/protocol/src/index";
import {
  keepStarted,
  lookFar,
  next,
  RETRY_MOST_MS,
  START_PATIENCE_MS,
  startFar,
  startScript,
  type Decision,
  type Event,
  type FarCommand,
  type Started,
  type Starts,
  type Watch,
} from "./start";
import { parking } from "./stop";

const devbox = "devbox" as MachineId;
const home = "local" as MachineId;
const decoder = new TextDecoder();
const reported: string[] = [];
const report = (what: string, error: unknown): void => {
  reported.push(
    `${what}: ${error instanceof Error ? error.message : String(error)}`,
  );
};

afterEach(() => {
  expect(reported).toEqual([]);
  reported.length = 0;
});

const FAR: FarCommand = {
  helper: ["/opt/bun", "/tend/apps/helper/src/main.ts"],
  daemon: [
    "/opt/bun",
    "/tend/apps/daemon/src/main.ts",
    "--under",
    "/home/far/.tend",
  ],
  log: "/home/far/.tend/daemon.log",
};

const ran = (code: number, stderr: string): Output => ({
  exit: { kind: "code", code },
  stdout: new Uint8Array(),
  stderr: new TextEncoder().encode(stderr),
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

const answering: Served = {
  call: async (_id, _by, _procedure, input) => ({
    kind: "answered",
    value: input,
  }),
  frames: async function* () {},
  listedAt: () => LISTS_NOTHING,
};

describe("the script that starts a machine's daemon", () => {
  test("it runs the helper's start job with the daemon's command, telling the daemon its machine, and hands the credential only on the job's input", () => {
    const credential = mintLinkCredential({ random: seededRandom(1n) });
    const script = decoder.decode(startScript(devbox, FAR, credential, null));
    const lines = script.split("\n");
    expect(lines[0]).toBe(
      "exec '/opt/bun' '/tend/apps/helper/src/main.ts' 'start' '--log' '/home/far/.tend/daemon.log' '--' '/opt/bun' '/tend/apps/daemon/src/main.ts' '--under' '/home/far/.tend' '--machine' 'devbox' '--link-credential-on-input' <<'TEND'",
    );
    expect(lines.slice(1)).toEqual([credential.line(), "TEND", ""]);
  });

  test("a start that takes the folder only if no daemon holds it tells the helper which state folder to look at", () => {
    const credential = mintLinkCredential({ random: seededRandom(1n) });
    const [first] = decoder
      .decode(startScript(devbox, FAR, credential, "/home/far/.tend/state"))
      .split("\n");
    expect(first).toBe(
      "exec '/opt/bun' '/tend/apps/helper/src/main.ts' 'start' '--log' '/home/far/.tend/daemon.log' '--if-free' '/home/far/.tend/state' '--' '/opt/bun' '/tend/apps/daemon/src/main.ts' '--under' '/home/far/.tend' '--machine' 'devbox' '--link-credential-on-input' <<'TEND'",
    );
  });

  test("a start whose helper found the folder held answers that it was left", async () => {
    const pipe = fakePipe();
    pipe.shell(devbox, () => ({
      exit: { kind: "code", code: 0 },
      stdout: new TextEncoder().encode("left\n"),
      stderr: new Uint8Array(),
    }));
    expect(
      await lookFar(
        pipe,
        devbox,
        FAR,
        mintLinkCredential({ random: seededRandom(1n) }),
        manualClock(FAKE_START),
        new AbortController().signal,
      ),
    ).toEqual({ kind: "left" });
  });

  test("a start that ran is done; one the machine refused says what it said; a lost connection may have run", async () => {
    const clock = manualClock(FAKE_START);
    const credential = mintLinkCredential({ random: seededRandom(1n) });
    const pipe = fakePipe();
    const heard: string[] = [];
    pipe.shell(devbox, (script) => {
      heard.push(decoder.decode(script));
      return ran(0, "");
    });
    expect(
      await startFar(
        pipe,
        devbox,
        FAR,
        credential,
        clock,
        new AbortController().signal,
      ),
    ).toEqual(done("started", "devbox"));
    expect(heard).toEqual([
      decoder.decode(startScript(devbox, FAR, credential, null)),
    ]);

    pipe.shell(devbox, () =>
      ran(1, "the daemon did not start: the far ends socket is taken\n"),
    );
    expect(
      await startFar(
        pipe,
        devbox,
        FAR,
        credential,
        clock,
        new AbortController().signal,
      ),
    ).toEqual({
      kind: "refused",
      refusal: {
        kind: { kind: "invalid" },
        why: "devbox refused the start: the daemon did not start: the far ends socket is taken",
      },
    });

    pipe.refuse(devbox, { kind: "unreachable" });
    const lost = await startFar(
      pipe,
      devbox,
      FAR,
      credential,
      clock,
      new AbortController().signal,
    );
    expect(lost).toEqual({
      kind: "refused",
      refusal: {
        kind: {
          kind: "machine",
          fault: {
            id: "devbox",
            procedure: "the start",
            reason: { kind: "deadline" },
            waited: 0,
          },
        },
        why: "devbox did not answer within 0 s; it may have run",
      },
    });

    pipe.refuse(devbox, { kind: "signed-out", cure: CLOUD_SIGN_IN });
    const out = await startFar(
      pipe,
      devbox,
      FAR,
      credential,
      clock,
      new AbortController().signal,
    );
    expect(out.kind === "refused" ? out.refusal.kind : null).toEqual({
      kind: "machine",
      fault: {
        id: "devbox",
        procedure: "the start",
        reason: { kind: "signedOut" },
        waited: 0,
      },
    });
  });
});

type Machine = {
  readonly clock: ManualClock;
  readonly pipe: FakePipe;
  readonly near: Link;
  readonly starts: () => number;
  kill(): void;
  life: AbortController;
  keeping: AbortController;
};

const machine = (serves: () => boolean): Machine => {
  const clock = manualClock(FAKE_START);
  const pipe = fakePipe();
  const credential: LinkCredential = mintLinkCredential({
    random: seededRandom(3n),
  });
  const life = new AbortController();
  let daemon = new AbortController();
  let starts = 0;
  pipe.shell(devbox, () => {
    starts += 1;
    if (serves()) {
      daemon.abort();
      daemon = new AbortController();
      void serveLink(
        pipe.serve(devbox),
        home,
        credential,
        answering,
        { clock },
        report,
        daemon.signal,
      );
    }
    return ran(0, "");
  });
  const near = link(devbox, pipe, credential, { clock }, report, life.signal);
  const keeping = new AbortController();
  void keepStarted(
    devbox,
    near,
    {
      start: (signal) => startFar(pipe, devbox, FAR, credential, clock, signal),
      look: (signal) => lookFar(pipe, devbox, FAR, credential, clock, signal),
      starting: () => false,
    },
    parking(false),
    clock,
    () => {},
    report,
    AbortSignal.any([life.signal, keeping.signal]),
  );
  return {
    clock,
    pipe,
    near,
    starts: () => starts,
    kill: () => {
      daemon.abort();
      pipe.cut(devbox);
    },
    life,
    keeping,
  };
};

describe("a linked machine's daemon is kept started", () => {
  test("it is started once when linked, and not again while its link stays connected", async () => {
    const { clock, near, starts, life } = machine(() => true);
    await settle();
    await pass(clock, 2_000);
    expect(near.state().kind).toBe("connected");
    await pass(clock, 10 * 60_000);
    expect(starts()).toBe(1);
    life.abort();
  });

  test("a start that does not connect within a minute is started again", async () => {
    const { clock, starts, life } = machine(() => false);
    await settle();
    expect(starts()).toBe(1);
    await pass(clock, START_PATIENCE_MS - 1_000);
    expect(starts()).toBe(1);
    await pass(clock, 1_000);
    expect(starts()).toBe(2);
    life.abort();
  });

  test("a link that was up and stays down past its patience has its daemon started again, and reconnects", async () => {
    const { clock, near, starts, kill, life } = machine(() => true);
    await pass(clock, 2_000);
    expect(near.state().kind).toBe("connected");
    kill();
    await settle();
    await pass(clock, PING_WAIT_MS - 1_000);
    expect(starts()).toBe(1);
    expect(near.state().kind).not.toBe("connected");
    await pass(clock, 1_000);
    expect(starts()).toBe(2);
    await pass(clock, 30_000);
    expect(near.state().kind).toBe("connected");
    life.abort();
  });

  test("a link that drops and connects again within its patience is not started again", async () => {
    const { clock, pipe, near, starts, life } = machine(() => true);
    await pass(clock, 2_000);
    pipe.cut(devbox);
    await pass(clock, 3_000);
    expect(near.state().kind).toBe("connected");
    await pass(clock, 60_000);
    expect(starts()).toBe(1);
    life.abort();
  });

  test("once it is no longer kept, nothing is started for it again", async () => {
    const { clock, starts, kill, keeping, life } = machine(() => true);
    await pass(clock, 2_000);
    keeping.abort();
    kill();
    await pass(clock, 5 * 60_000);
    expect(starts()).toBe(1);
    life.abort();
  });
});

const shed = "shed" as MachineId;

const standing = (clock: ManualClock) => {
  let now: LinkState = { kind: "connected", since: stampOf(clock.now()) };
  const watchers = new Set<(state: LinkState) => void>();
  const become = (next: LinkState): void => {
    now = next;
    for (const heard of [...watchers]) heard(next);
  };
  return {
    state: () => now,
    watch: (heard: (state: LinkState) => void, signal: AbortSignal): void => {
      watchers.add(heard);
      signal.addEventListener("abort", () => watchers.delete(heard), {
        once: true,
      });
    },
    dialing: () => become({ kind: "dialing", since: stampOf(clock.now()) }),
    down: (why: string) =>
      become({
        kind: "down",
        since: stampOf(clock.now()),
        why,
        cause: why,
        retryAt: stampOf(clock.now() + 1_000),
      }),
    connected: () => become({ kind: "connected", since: stampOf(clock.now()) }),
  };
};

const MINUTE = 60_000;

const WAITING: Watch = { kind: "waiting" };

const STARTED: Watch = { kind: "started" };

const alive = (since: number, last: number): Watch => ({
  kind: "alive",
  since,
  last,
});

const due = (starting: boolean): Event => ({ kind: "due", starting });

const answered = (decision: Decision, answer: Started["kind"]): Event => ({
  kind: "answered",
  decision,
  answer,
});

describe("the restart decision", () => {
  test.each<[string, Watch, Event, number, Watch, Decision]>([
    [
      "nothing of Home's runs there yet: start",
      WAITING,
      due(false),
      0,
      WAITING,
      "start",
    ],
    [
      "a start in flight elsewhere: nothing",
      WAITING,
      due(true),
      0,
      WAITING,
      "nothing",
    ],
    [
      "Home's daemon ran and the link is down: look",
      STARTED,
      due(false),
      0,
      STARTED,
      "look",
    ],
    [
      "found alive and the link still down: look",
      alive(0, 0),
      due(false),
      MINUTE,
      alive(0, 0),
      "look",
    ],
    [
      "a start that never ran: still waiting",
      WAITING,
      answered("start", "refused"),
      0,
      WAITING,
      "nothing",
    ],
    [
      "a start that ran",
      WAITING,
      answered("start", "done"),
      0,
      STARTED,
      "nothing",
    ],
    [
      "a dead daemon's free folder: the look started one",
      STARTED,
      answered("look", "done"),
      0,
      STARTED,
      "nothing",
    ],
    [
      "the first look that finds it alive counts from then",
      STARTED,
      answered("look", "left"),
      5 * MINUTE,
      alive(5 * MINUTE, 5 * MINUTE),
      "nothing",
    ],
    [
      "alive under five minutes: nothing",
      alive(0, 3 * MINUTE),
      answered("look", "left"),
      4 * MINUTE,
      alive(0, 4 * MINUTE),
      "nothing",
    ],
    [
      "alive five minutes: replace",
      alive(0, 4 * MINUTE),
      answered("look", "left"),
      5 * MINUTE,
      alive(0, 5 * MINUTE),
      "replace",
    ],
    [
      "a gap of two looks or more, as a sleeping Mac makes, counts from now",
      alive(0, MINUTE),
      answered("look", "left"),
      60 * MINUTE,
      alive(60 * MINUTE, 60 * MINUTE),
      "nothing",
    ],
    [
      "a look that did not come back starts the count over",
      alive(0, 4 * MINUTE),
      answered("look", "refused"),
      5 * MINUTE,
      STARTED,
      "nothing",
    ],
    [
      "a replace that failed keeps the count",
      alive(0, 5 * MINUTE),
      answered("replace", "refused"),
      5 * MINUTE,
      alive(0, 5 * MINUTE),
      "nothing",
    ],
    [
      "a replace that ran",
      alive(0, 5 * MINUTE),
      answered("replace", "done"),
      5 * MINUTE,
      STARTED,
      "nothing",
    ],
    [
      "a link that connects",
      alive(0, 4 * MINUTE),
      { kind: "connected" },
      4 * MINUTE,
      STARTED,
      "nothing",
    ],
  ])("%s", (_, watch, event, now, after, decision) => {
    expect(next(watch, event, now)).toEqual({ watch: after, decision });
  });
});

type Asked = "start" | "look";

const keptBy = (
  elsewhere: { now: boolean },
  look: () => Started,
  start: () => Answer,
) => {
  const clock = manualClock(FAKE_START);
  const near = standing(clock);
  const life = new AbortController();
  const asked: Asked[] = [];
  const decided: string[] = [];
  const said: string[] = [];
  const starts: Starts = {
    start: async () => {
      asked.push("start");
      return start();
    },
    look: async () => {
      asked.push("look");
      return look();
    },
    starting: () => elsewhere.now,
  };
  void keepStarted(
    shed,
    near,
    starts,
    parking(false),
    clock,
    (entry) => {
      decided.push(entry.reason);
      said.push(entry.words);
    },
    report,
    life.signal,
  );
  return { clock, near, asked, decided, said, life };
};

const LEFT = (): Started => ({ kind: "left" });

const STARTS = (): Answer => done("started", shed);

const UNREACHED = (): Answer => refused("invalid", "shed could not be reached");

const SILENT = "shed went silent";

describe("a far daemon that is only slow is not started over", () => {
  test("a link down for a dial's allowance looks, the log says why the link is down, and a live daemon is left running", async () => {
    const { clock, near, asked, decided, said, life } = keptBy(
      { now: false },
      LEFT,
      STARTS,
    );
    await settle();
    near.down(SILENT);
    await settle();
    await pass(clock, PING_WAIT_MS - 1_000);
    expect(asked).toEqual(["start"]);
    await pass(clock, 1_000);
    expect([asked, decided, said.at(-1)?.includes(SILENT)]).toEqual([
      ["start", "look"],
      ["start", "look"],
      true,
    ]);
    life.abort();
  });

  test("a hung daemon whose looks keep finding it alive is replaced once they have for five minutes, not sooner, and the next pass looks again", async () => {
    const { clock, near, asked, decided, life } = keptBy(
      { now: false },
      LEFT,
      STARTS,
    );
    await settle();
    near.down(SILENT);
    await settle();
    await pass(clock, PING_WAIT_MS + 5 * MINUTE - 1_000);
    expect(decided).not.toContain("replace");
    await pass(clock, 1_000);
    expect([asked.slice(-2), decided.at(-1)]).toEqual([
      ["look", "start"],
      "replace",
    ]);
    await pass(clock, START_PATIENCE_MS);
    expect(asked.at(-1)).toBe("look");
    life.abort();
  });

  test("an hour Home was asleep is not silence: five more minutes of looks that find it alive replace it", async () => {
    const { clock, near, decided, life } = keptBy({ now: false }, LEFT, STARTS);
    await settle();
    near.down(SILENT);
    await settle();
    await pass(clock, PING_WAIT_MS);
    clock.hold(60 * MINUTE);
    await pass(clock, 1_000);
    await pass(clock, 4 * MINUTE);
    expect(decided).not.toContain("replace");
    await pass(clock, START_PATIENCE_MS);
    expect(decided.at(-1)).toBe("replace");
    life.abort();
  });

  test("looks that never come back never replace the daemon", async () => {
    const { clock, near, decided, life } = keptBy(
      { now: false },
      UNREACHED,
      STARTS,
    );
    await settle();
    near.down(SILENT);
    await settle();
    await pass(clock, 60 * MINUTE);
    expect(decided).not.toContain("replace");
    expect(reported.splice(0).length).toBeGreaterThan(0);
    life.abort();
  });

  test("a start that never ran is started again, not looked at", async () => {
    const { clock, near, asked, life } = keptBy(
      { now: false },
      LEFT,
      UNREACHED,
    );
    near.dialing();
    await settle();
    await pass(clock, START_PATIENCE_MS);
    expect(asked).toEqual(["start", "start"]);
    life.abort();
    expect(reported.splice(0).length).toBe(2);
  });

  test("while a start is in flight elsewhere, a link down past Home's patience starts nothing more", async () => {
    const elsewhere = { now: false };
    const { clock, near, asked, life } = keptBy(elsewhere, LEFT, STARTS);
    await settle();
    elsewhere.now = true;
    near.down(SILENT);
    await settle();
    await pass(clock, PING_WAIT_MS + 2 * START_PATIENCE_MS);
    expect(asked).toEqual(["start"]);
    elsewhere.now = false;
    await pass(clock, START_PATIENCE_MS);
    expect(asked).toEqual(["start", "look"]);
    life.abort();
  });

  test("refused looks back off exponentially up to RETRY_MOST_MS, and reset once the link connects", async () => {
    const { clock, near, asked, life } = keptBy(
      { now: false },
      UNREACHED,
      STARTS,
    );
    await settle();
    near.down(SILENT);
    await settle();
    await pass(clock, PING_WAIT_MS);
    expect(asked).toEqual(["start", "look"]);
    await pass(clock, START_PATIENCE_MS - 1_000);
    expect(asked.length).toBe(2);
    await pass(clock, 1_000);
    expect(asked.length).toBe(3);
    await pass(clock, 2 * START_PATIENCE_MS - 1_000);
    expect(asked.length).toBe(3);
    await pass(clock, 1_000);
    expect(asked.length).toBe(4);
    await pass(clock, 4 * START_PATIENCE_MS - 1_000);
    expect(asked.length).toBe(4);
    await pass(clock, 1_000);
    expect(asked.length).toBe(5);
    await pass(clock, 8 * START_PATIENCE_MS);
    expect(asked.length).toBe(6);
    await pass(clock, RETRY_MOST_MS - 1_000);
    expect(asked.length).toBe(6);
    await pass(clock, 1_000);
    expect(asked.length).toBe(7);
    near.connected();
    await settle();
    near.down(SILENT);
    await settle();
    await pass(clock, PING_WAIT_MS);
    expect(asked.length).toBe(8);
    await pass(clock, START_PATIENCE_MS);
    expect(asked.length).toBe(9);
    life.abort();
    expect(reported.splice(0).length).toBe(8);
  });
});
