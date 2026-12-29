import { expect, test } from "bun:test";

import { TendyId } from "../../../../packages/protocol/src/index";
import { FAKE_START, manualClock } from "../../../../packages/world/src/fake";
import { leaseholdStandIn } from "../test-support/leasehold-stand-in";
import { SAID_EVERY_MS, sayWhoIsAtWork } from "./at-work";

const BUSY = TendyId.spelled("t-busy");
const RESTS = TendyId.spelled("t-rests");
const ENDED = "t-ended";
const GUEST = "mcp-0123456789abcdef01234567";

const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;

const talking = async (page: "servers" | "browsers" | null = null) => {
  const clock = manualClock(FAKE_START);
  const leasehold = leaseholdStandIn(clock, "stops");
  const working = new Set<string>([BUSY]);
  const pages = leaseholdStandIn(clock, "ends");
  const questions = new Set<string>([RESTS]);
  if (page !== null)
    await pages.client(
      "lease",
      { variant: "page" },
      { owner: RESTS, launch: { idleMs: HOUR_MS } },
    );
  const reports: string[] = [];
  const stop = new AbortController();
  const leased = (owner: string) =>
    leasehold.client(
      "lease",
      { variant: "db" },
      { owner, launch: { idleMs: 2 * HOUR_MS } },
    );
  for (const owner of [BUSY, RESTS, ENDED, GUEST]) await leased(owner);
  const over = sayWhoIsAtWork(
    { clock },
    (toolkit) =>
      toolkit === "databases"
        ? leasehold.client
        : toolkit === page
          ? pages.client
          : undefined,
    {
      living: (owner) =>
        owner === BUSY || owner === RESTS ? TendyId.spelled(owner) : null,
      atWork: (tendy) => working.has(tendy),
      asksThePerson: (tendy) => questions.has(tendy),
    },
    (what, error) => reports.push(`${what}: ${String(error)}`),
    stop.signal,
  );
  const settle = async () => {
    for (let turn = 0; turn < 20; turn += 1) await Promise.resolve();
  };
  await settle();
  return {
    leasehold,
    working,
    questions,
    reports,
    passes: async (ms: number) => {
      for (let left = ms; left > 0; left -= SAID_EVERY_MS) {
        clock.advance(SAID_EVERY_MS);
        await settle();
      }
    },
    stands: () =>
      Object.fromEntries(
        leasehold.leases().map(({ owner, state }) => [owner, state]),
      ),
    stop: async () => {
      stop.abort();
      await over;
    },
  };
};

test("Tend speaks only for a Tendy at work: one that rests, a guest and an owner it does not know are asked for theirs", async () => {
  const t = await talking();
  await t.passes(3 * HOUR_MS);
  const first = t.stands();
  t.working.clear();
  await t.passes(3 * HOUR_MS);
  await t.stop();
  expect([first, t.stands()[BUSY], t.reports]).toEqual([
    {
      [BUSY]: "ready",
      [RESTS]: "stopped",
      [ENDED]: "stopped",
      [GUEST]: "stopped",
    },
    "stopped",
    [],
  ]);
});

test("a stopped database is kept for as long as its Tendy lives, which Tend says every time, and is not started by it, also once the Tendy works again", async () => {
  const t = await talking();
  await t.passes(3 * HOUR_MS);
  t.working.add(RESTS);
  await t.passes(40 * DAY_MS);
  const after = t.stands();
  await t.stop();
  expect(after).toEqual({
    [BUSY]: "ready",
    [RESTS]: "stopped",
    [ENDED]: "released",
    [GUEST]: "released",
  });
});

test("a database that stops while Tend goes round its leases is not started again", async () => {
  const clock = manualClock(FAKE_START);
  const leasehold = leaseholdStandIn(clock, "stops");
  await leasehold.client(
    "lease",
    { variant: "db" },
    { owner: BUSY, launch: { idleMs: HOUR_MS } },
  );
  const stop = new AbortController();
  const over = sayWhoIsAtWork(
    { clock },
    (toolkit) =>
      toolkit !== "databases"
        ? undefined
        : async (name, args, context) => {
            const answer = await leasehold.client(name, args, context);
            if (context.owner === "board") clock.advance(3 * HOUR_MS);
            return answer;
          },
    { living: () => BUSY, atWork: () => true, asksThePerson: () => false },
    () => {},
    stop.signal,
  );
  for (let turn = 0; turn < 20; turn += 1) await Promise.resolve();
  stop.abort();
  await over;
  expect(leasehold.leases().map((one) => one.state)).toEqual(["stopped"]);
});

test("a Leasehold that does not answer is reported once for each reason, and Tend speaks again once it does", async () => {
  const t = await talking();
  t.leasehold.fails("Connection closed");
  await t.passes(3 * SAID_EVERY_MS);
  t.leasehold.fails(null);
  await t.passes(3 * HOUR_MS);
  const stands = t.stands()[BUSY];
  t.leasehold.fails("Connection closed");
  await t.passes(2 * SAID_EVERY_MS);
  await t.stop();
  const said =
    "telling Leasehold which databases are in use: Error: Connection closed";
  expect([stands, t.reports]).toEqual(["ready", [said, said]]);
});

for (const page of ["servers", "browsers"] as const)
  test(`an open question keeps the database behind a page in ${page} ready while its Tendy waits`, async () => {
    const t = await talking(page);
    try {
      await t.passes(3 * HOUR_MS);
      expect(t.stands()[RESTS]).toBe("ready");
      t.questions.clear();
      await t.passes(3 * HOUR_MS);
      expect(t.stands()[RESTS]).toBe("stopped");
      expect(t.reports).toEqual([]);
    } finally {
      await t.stop();
    }
  });
