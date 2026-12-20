import { afterEach, describe, expect, test } from "bun:test";

import type {
  At,
  Json,
  MachineEntry,
} from "../../../../packages/protocol/src/index";
import { FAKE_START, fakeWorld } from "../../../../packages/world/src/fake";
import type { MachineId } from "../../../../packages/world/src/index";
import { fakePipe, type FakePipe } from "../../../../packages/pipe/src/fake";
import { CLOUD_SIGN_IN } from "../../../../packages/pipe/src/ssh";
import {
  manualClock,
  seededRandom,
  type ManualClock,
} from "../../../../packages/world/src/fake";
import {
  AWAY_AFTER_MS,
  link,
  mintLinkCredential,
  serveLink,
  servingNothing,
  type Link,
  type LinkState,
} from "../link/index";
import { openWriter, type PartKey, type Writer } from "../state/index";
import { HEARD, heardKept, heardOver, STOPPED } from "./heard";

const devbox = "devbox" as MachineId;
const laptop = "laptop" as MachineId;
const STATE = "/tend/state";
const reported: string[] = [];
const report = (what: string, error: unknown): void => {
  reported.push(
    `${what}: ${error instanceof Error ? error.message : String(error)}`,
  );
};
const lives: AbortController[] = [];

afterEach(() => {
  lives.splice(0).forEach((life) => life.abort());
  expect(reported).toEqual([]);
  reported.length = 0;
});

const settle = async (): Promise<void> => {
  for (let tick = 0; tick < 30; tick += 1)
    await new Promise((resolve) => {
      setImmediate(resolve);
    });
};

type Flipping = Link & { flip(next: LinkState): void };

const linkIn = (first: LinkState): Flipping => {
  let now = first;
  const watchers = new Set<(state: LinkState) => void>();
  return {
    state: () => now,
    watch: (heard, signal) => {
      watchers.add(heard);
      signal.addEventListener("abort", () => watchers.delete(heard), {
        once: true,
      });
    },
    away: () => {},
    redial: () => {},
    request: async () => ({ kind: "answered", value: null }),
    frames: async function* () {},
    flip: (next) => {
      now = next;
      watchers.forEach((heard) => heard(next));
    },
  };
};

const CONNECTED_AT: At = "2026-11-19T10:00:00.000Z";
const LOST_AT: At = "2026-11-19T10:05:00.000Z";
const BACK_AT: At = "2026-11-19T10:20:00.000Z";

const dialing = (since: At): LinkState => ({ kind: "dialing", since });
const connected = (since: At): LinkState => ({ kind: "connected", since });
const down = (since: At): LinkState => ({
  kind: "down",
  since,
  why: "the pipe to devbox closed",
  cause: "the pipe closed",
  retryAt: since,
});

const writerOf = async (
  world: ReturnType<typeof fakeWorld>["world"],
): Promise<Writer> => {
  const opened = await openWriter(world, STATE, "the heard test");
  if (opened.kind !== "opened") throw new Error(opened.kind);
  return opened.writer;
};

const lifeOf = (): AbortController => {
  const life = new AbortController();
  lives.push(life);
  return life;
};

describe("the time a link was last heard is kept across a restart", () => {
  test("each flip of a link writes when it was last heard, and a daemon opened again on that state reads it back and shows it the same while the link is not back", async () => {
    const w = fakeWorld(FAKE_START);
    const writer = await writerOf(w.world);
    const before = lifeOf();
    const up = linkIn(connected(CONNECTED_AT));
    const heard = heardOver(
      devbox,
      up,
      () => {},
      before.signal,
      heardKept(writer, report),
      report,
      true,
    );
    up.flip(down(LOST_AT));
    await settle();
    expect(writer.doc().part(HEARD)).toEqual([
      { machine: "devbox", seen: LOST_AT },
    ]);
    const shownBefore = heard.entry();
    before.abort();
    await writer.close();
    const reopened = await writerOf(w.world);
    const after = heardOver(
      devbox,
      linkIn(dialing(BACK_AT)),
      () => {},
      lifeOf().signal,
      heardKept(reopened, report),
      report,
      true,
    );
    expect([after.seen(), after.entry()]).toEqual([
      LOST_AT,
      {
        kind: "notConnected",
        machine: devbox,
        lastConnected: LOST_AT,
        reach: { kind: "trying" },
        redials: true,
      },
    ]);
    expect(shownBefore).toEqual({
      kind: "notConnected",
      machine: devbox,
      lastConnected: LOST_AT,
      reach: {
        kind: "down",
        since: LOST_AT,
        cause: "the pipe closed",
        alerting: false,
      },
      redials: true,
    });
    await reopened.close();
  });

  test("two links heard in the same moment are both kept", async () => {
    const w = fakeWorld(FAKE_START);
    const writer = await writerOf(w.world);
    const kept = heardKept(writer, report);
    await Promise.all([kept.keep(devbox, LOST_AT), kept.keep(laptop, BACK_AT)]);
    expect([
      writer.doc().part(HEARD),
      kept.seen(devbox),
      kept.seen(laptop),
    ]).toEqual([
      [
        { machine: "devbox", seen: LOST_AT },
        { machine: "laptop", seen: BACK_AT },
      ],
      LOST_AT,
      BACK_AT,
    ]);
    await writer.close();
  });

  test("a link that connects again writes the new time, a machine never heard reads as not heard from yet, and one written for another machine is not read for it", async () => {
    const w = fakeWorld(FAKE_START);
    const writer = await writerOf(w.world);
    const kept = heardKept(writer, report);
    const link = linkIn(down(LOST_AT));
    const heard = heardOver(
      devbox,
      link,
      () => {},
      lifeOf().signal,
      kept,
      report,
      true,
    );
    expect(heard.seen()).toBeNull();
    link.flip(connected(BACK_AT));
    await settle();
    const other = heardOver(
      laptop,
      linkIn(dialing(BACK_AT)),
      () => {},
      lifeOf().signal,
      kept,
      report,
      true,
    );
    expect([heard.seen(), kept.seen(devbox), other.entry()]).toEqual([
      BACK_AT,
      BACK_AT,
      {
        kind: "notConnected",
        machine: laptop,
        lastConnected: null,
        reach: { kind: "trying" },
        redials: true,
      },
    ]);
    await writer.close();
  });

  test("a machine no longer linked has its time dropped with it, and the part goes once it holds none", async () => {
    const w = fakeWorld(FAKE_START);
    const writer = await writerOf(w.world);
    const kept = heardKept(writer, report);
    await kept.keep(devbox, LOST_AT);
    await kept.keep(laptop, BACK_AT);
    await kept.keepOnly([laptop]);
    expect([kept.seen(devbox), writer.doc().part(HEARD)]).toEqual([
      null,
      [{ machine: "laptop", seen: BACK_AT }],
    ]);
    await kept.keepOnly([]);
    expect(writer.doc().keys()).not.toContain(HEARD);
    await writer.close();
  });

  test("a part that does not read is reported once and the daemon starts with no time kept for any machine", async () => {
    const w = fakeWorld(FAKE_START);
    const writer = await writerOf(w.world);
    await writer.commit(
      () =>
        new Map<PartKey, Json | null>([
          [HEARD, [{ machine: "devbox", seen: "yesterday" }]],
        ]),
    );
    const kept = heardKept(writer, report);
    expect(kept.seen(devbox)).toBeNull();
    expect(reported.splice(0)).toEqual([
      `the times the links were last heard, kept at machines/heard, do not read, so this daemon starts with none: value[0].seen must be an RFC 3339 time`,
    ]);
    await writer.close();
  });

  test("a flip whose time cannot be written is reported, and the link is still shown as last heard then", async () => {
    const w = fakeWorld(FAKE_START);
    const writer = await writerOf(w.world);
    const kept = heardKept(writer, report);
    const link = linkIn(connected(CONNECTED_AT));
    const heard = heardOver(
      devbox,
      link,
      () => {},
      lifeOf().signal,
      kept,
      report,
      true,
    );
    await writer.close();
    link.flip(down(LOST_AT));
    await settle();
    expect(heard.seen()).toBe(LOST_AT);
    expect(reported.splice(0).map((line) => line.split(":")[0])).toEqual([
      "the time devbox was last heard was not kept, so a restart shows it as not heard from yet",
    ]);
  });
});

const ticks = async (): Promise<void> => {
  for (let tick = 0; tick < 300; tick += 1) await Promise.resolve();
};

const pass = async (clock: ManualClock, ms: number): Promise<void> => {
  for (let gone = 0; gone < ms; gone += 1_000) {
    clock.advance(Math.min(1_000, ms - gone));
    await ticks();
  }
};

type Reaching = {
  readonly clock: ManualClock;
  readonly fake: FakePipe;
  readonly near: Link;
  readonly heard: ReturnType<typeof heardOver>;
  readonly told: MachineEntry[];
};

const reaching = async (
  first: Parameters<FakePipe["refuse"]>[1],
  stopped: At | null,
): Promise<Reaching> => {
  const clock = manualClock(FAKE_START);
  const fake = fakePipe();
  const life = lifeOf();
  const credential = mintLinkCredential({ random: seededRandom(5n) });
  serveLink(
    fake.serve(devbox),
    laptop,
    credential,
    servingNothing(laptop),
    { clock },
    report,
    life.signal,
  );
  fake.refuse(devbox, first);
  const writer = await writerOf(fakeWorld(FAKE_START).world);
  life.signal.addEventListener("abort", () => void writer.close(), {
    once: true,
  });
  const near = link(devbox, fake, credential, { clock }, report, life.signal);
  const kept = heardKept(writer, report);
  if (stopped !== null) await kept.markStopped(devbox, stopped);
  const told: MachineEntry[] = [];
  const heard: ReturnType<typeof heardOver> = heardOver(
    devbox,
    near,
    () => told.push(heard.entry()),
    life.signal,
    kept,
    report,
    true,
  );
  await ticks();
  return { clock, fake, near, heard, told };
};

const START: At = new Date(FAKE_START).toISOString();

const reachIn = (entry: MachineEntry): unknown =>
  entry.kind === "notConnected" ? entry.reach : entry.kind;

describe("a machine out of reach", () => {
  test("a machine whose redials keep failing is out of reach from its first failure, and alerting from 10 minutes, with the latest cause", async () => {
    const { clock, fake, heard, told } = await reaching(
      { kind: "unreachable" },
      null,
    );
    expect(heard.entry()).toEqual({
      kind: "notConnected",
      machine: devbox,
      lastConnected: null,
      reach: {
        kind: "down",
        since: START,
        cause: "no connection could be opened",
        alerting: false,
      },
      redials: true,
    });
    fake.refuse(devbox, { kind: "refused", why: "devbox runs another build." });
    await pass(clock, AWAY_AFTER_MS - 1_000);
    expect(reachIn(heard.entry())).toEqual({
      kind: "down",
      since: START,
      cause: "it refused the connection: devbox runs another build",
      alerting: false,
    });
    await pass(clock, 1_000);
    expect(reachIn(heard.entry())).toEqual({
      kind: "down",
      since: START,
      cause: "it refused the connection: devbox runs another build",
      alerting: true,
    });
    expect(told.map(reachIn).at(-1)).toEqual(reachIn(heard.entry()));
  });

  test("a reconnect clears it, and the next absence counts its ten minutes again", async () => {
    const { clock, fake, near, heard } = await reaching(
      { kind: "unreachable" },
      null,
    );
    await pass(clock, AWAY_AFTER_MS);
    expect(reachIn(heard.entry())).toMatchObject({ alerting: true });
    fake.admit(devbox);
    near.redial();
    await ticks();
    expect(heard.entry()).toEqual({ kind: "connected", machine: devbox });
    const dropped = new Date(clock.now()).toISOString();
    fake.refuse(devbox, { kind: "unreachable" });
    fake.cut(devbox);
    await ticks();
    expect(reachIn(heard.entry())).toEqual({
      kind: "down",
      since: dropped,
      cause: "no connection could be opened",
      alerting: false,
    });
  });

  test("a brief drop that reconnects in 2 minutes never alerts", async () => {
    const { clock, fake, heard, told } = await reaching(
      { kind: "unreachable" },
      null,
    );
    await pass(clock, 2 * 60_000);
    fake.admit(devbox);
    await pass(clock, 30_000);
    expect(heard.entry()).toEqual({ kind: "connected", machine: devbox });
    await pass(clock, AWAY_AFTER_MS);
    expect(
      told.filter(
        (entry) =>
          entry.kind === "notConnected" &&
          (entry.reach.kind === "down" || entry.reach.kind === "signedOut") &&
          entry.reach.alerting,
      ),
    ).toEqual([]);
  });

  test("a link that waits for a sign-in says so at once, with its cause, and alerts from ten minutes too", async () => {
    const { clock, heard } = await reaching(
      { kind: "signed-out", cure: CLOUD_SIGN_IN },
      null,
    );
    expect(reachIn(heard.entry())).toEqual({
      kind: "signedOut",
      since: START,
      cause: "its sign-in has run out",
      alerting: false,
    });
    await pass(clock, AWAY_AFTER_MS);
    expect(reachIn(heard.entry())).toEqual({
      kind: "signedOut",
      since: START,
      cause: "its sign-in has run out",
      alerting: true,
    });
  });
});

const STOPPED_AT: At = "2026-11-19T21:40:00.000Z";

describe("a machine the person stopped", () => {
  test("reads stopped at the time it was marked, never out of reach, and is not redialled from a banner", async () => {
    const w = fakeWorld(FAKE_START);
    const writer = await writerOf(w.world);
    const kept = heardKept(writer, report);
    await kept.keep(devbox, LOST_AT);
    await kept.markStopped(devbox, STOPPED_AT);
    const heard = heardOver(
      devbox,
      linkIn(down(LOST_AT)),
      () => {},
      lifeOf().signal,
      kept,
      report,
      true,
    );
    expect([kept.stopped(devbox), heard.entry()]).toEqual([
      STOPPED_AT,
      {
        kind: "notConnected",
        machine: devbox,
        lastConnected: LOST_AT,
        reach: { kind: "stopped", at: STOPPED_AT },
        redials: false,
      },
    ]);
    await writer.close();
  });

  test("the mark is kept across a restart, and a cleared mark reads as the link reads", async () => {
    const w = fakeWorld(FAKE_START);
    const writer = await writerOf(w.world);
    await heardKept(writer, report).markStopped(devbox, STOPPED_AT);
    expect(writer.doc().part(STOPPED)).toEqual([
      { machine: "devbox", at: STOPPED_AT },
    ]);
    await writer.close();
    const reopened = await writerOf(w.world);
    const kept = heardKept(reopened, report);
    expect(kept.stopped(devbox)).toBe(STOPPED_AT);
    await kept.markStopped(devbox, null);
    const heard = heardOver(
      devbox,
      linkIn(dialing(BACK_AT)),
      () => {},
      lifeOf().signal,
      kept,
      report,
      true,
    );
    expect([
      kept.stopped(devbox),
      reopened.doc().keys().includes(STOPPED),
      reachIn(heard.entry()),
    ]).toEqual([null, false, { kind: "trying" }]);
    await reopened.close();
  });

  test("a machine stopped whose daemon still answers its link reads connected", async () => {
    const w = fakeWorld(FAKE_START);
    const writer = await writerOf(w.world);
    const kept = heardKept(writer, report);
    await kept.markStopped(devbox, STOPPED_AT);
    expect(
      heardOver(
        devbox,
        linkIn(connected(CONNECTED_AT)),
        () => {},
        lifeOf().signal,
        kept,
        report,
        true,
      ).entry(),
    ).toEqual({ kind: "connected", machine: devbox });
    await writer.close();
  });

  test("a machine no longer linked has its mark dropped with it", async () => {
    const w = fakeWorld(FAKE_START);
    const writer = await writerOf(w.world);
    const kept = heardKept(writer, report);
    await kept.markStopped(devbox, STOPPED_AT);
    await kept.markStopped(laptop, STOPPED_AT);
    await kept.keepOnly([laptop]);
    expect([kept.stopped(devbox), kept.stopped(laptop)]).toEqual([
      null,
      STOPPED_AT,
    ]);
    await writer.close();
  });

  test("a link that goes away for ten minutes while stopped never alerts and is never shown out of reach", async () => {
    const { clock, heard, told } = await reaching(
      { kind: "unreachable" },
      STOPPED_AT,
    );
    await pass(clock, AWAY_AFTER_MS + 60_000);
    expect([
      reachIn(heard.entry()),
      told
        .map(reachIn)
        .filter(
          (reach) => (reach as { readonly kind: string }).kind !== "stopped",
        ),
    ]).toEqual([{ kind: "stopped", at: STOPPED_AT }, []]);
  });

  test("marks that do not read are reported once and the daemon starts with no machine stopped", async () => {
    const w = fakeWorld(FAKE_START);
    const writer = await writerOf(w.world);
    await writer.commit(
      () =>
        new Map<PartKey, Json | null>([
          [STOPPED, [{ machine: "devbox", at: "late" }]],
        ]),
    );
    expect(heardKept(writer, report).stopped(devbox)).toBeNull();
    expect(reported.splice(0)).toEqual([
      `the machines you stopped, kept at machines/stopped, do not read, so this daemon starts with none stopped and starts them: value[0].at must be an RFC 3339 time`,
    ]);
    await writer.close();
  });
});
