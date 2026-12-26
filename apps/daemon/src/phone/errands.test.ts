import { describe, expect, test } from "bun:test";

import {
  ERRAND_WAIT_MS,
  TendyId,
  type Answer,
  type Errand,
  type Hand,
  type PhoneErrands,
} from "../../../../packages/protocol/src/index";
import { HEARD_WAIT_MS } from "../../../../packages/protocol/src/overlay";
import { done, refused } from "../../../../packages/tend/src/answers";
import {
  FAKE_START,
  manualClock,
  seqIds,
} from "../../../../packages/world/src/fake";
import { PAGE_GONE_MS } from "../overlay/page";
import {
  ERRAND_GONE,
  ERRANDS_FULL,
  ERRANDS_MOST,
  errandsOn,
  HOME_ALONE_ASKS,
  PHONE_AWAY,
  PHONE_DECLINED,
  PHONE_SILENT,
  PHONE_STOPPED,
} from "./errands";

const HOME = TendyId.spelled("t-home");
const AS_HOME: Hand = { kind: "tendy", tendy: HOME };
const TEA: Errand = { kind: "timer", seconds: 600, label: "Tea" };
const MAPS: Errand = { kind: "app", name: "Maps" };

const NEVER = new AbortController().signal;

const bench = () => {
  const clock = manualClock(FAKE_START);
  const errands = errandsOn({ root: () => HOME, clock, ids: seqIds() });
  const settled: Answer[] = [];
  const ask = (errand: Errand, signal: AbortSignal = NEVER): void => {
    void errands.ask(AS_HOME, errand, signal).then((answer) => {
      settled.push(answer);
    });
  };
  const polled: PhoneErrands[] = [];
  const poll = (
    seen: readonly string[],
    signal = NEVER,
    shown = true,
  ): void => {
    void errands.next({ seen, shown }, signal).then((read) => {
      polled.push(read);
    });
  };
  const turn = async (): Promise<void> => {
    for (let at = 0; at < 5; at++) await Promise.resolve();
  };
  return { clock, errands, ask, settled, poll, polled, turn };
};

const idsOf = (read: PhoneErrands | undefined): readonly string[] =>
  (read?.errands ?? []).map((one) => one.id);

describe("what Home asks of the person's phone", () => {
  test("a waiting phone is told at once, its press answers Home, and the next read shows nothing left", async () => {
    const { errands, ask, settled, poll, polled, turn } = bench();
    poll([]);
    ask(TEA);
    await turn();
    const [id] = idsOf(polled[0]);
    expect(polled[0]).toEqual({ errands: [{ id: id!, errand: TEA }] });
    expect(settled).toEqual([]);
    expect(errands.ended({ id: id!, outcome: { kind: "done" } })).toEqual(
      done("errand", id!),
    );
    poll([id!]);
    await turn();
    expect([settled, polled[1]]).toEqual([
      [done("phone", "timer")],
      { errands: [] },
    ]);
  });

  test("a no and a phone that could not are told apart, and neither can be answered twice", async () => {
    const { errands, ask, settled, poll, polled, turn } = bench();
    poll([]);
    ask(TEA);
    ask(MAPS);
    await turn();
    poll(["stale"]);
    await turn();
    const [tea, maps] = idsOf(polled[1]);
    errands.ended({ id: tea!, outcome: { kind: "declined" } });
    errands.ended({
      id: maps!,
      outcome: { kind: "failed", why: "No app called Maps is here." },
    });
    await turn();
    expect([
      settled,
      errands.ended({ id: tea!, outcome: { kind: "done" } }),
    ]).toEqual([
      [
        refused("denied", PHONE_DECLINED),
        refused(
          "unreachable",
          "The phone could not do it: No app called Maps is here.",
        ),
      ],
      refused("gone", ERRAND_GONE),
    ]);
  });

  test("with no phone open Home hears so at once; one that just hung up counts as open until it is overdue", async () => {
    const { clock, ask, settled, poll, turn } = bench();
    ask(TEA);
    await turn();
    expect(settled).toEqual([refused("unreachable", PHONE_AWAY)]);
    poll([]);
    clock.advance(HEARD_WAIT_MS);
    await turn();
    clock.advance(PAGE_GONE_MS - 1);
    ask(TEA);
    await turn();
    expect(settled).toHaveLength(1);
    clock.advance(1);
    ask(MAPS);
    await turn();
    expect(settled.at(-1)).toEqual(refused("unreachable", PHONE_AWAY));
  });

  test("no press in time, and a call stopped before one, both take the question off the phone", async () => {
    const { clock, ask, settled, poll, polled, turn } = bench();
    poll([]);
    ask(TEA);
    await turn();
    clock.advance(ERRAND_WAIT_MS);
    await turn();
    poll(idsOf(polled[0]));
    const stop = new AbortController();
    await turn();
    poll([]);
    ask(MAPS, stop.signal);
    await turn();
    stop.abort();
    await turn();
    poll(idsOf(polled[2]));
    await turn();
    expect([settled, polled.map((read) => read.errands.length)]).toEqual([
      [refused("unreachable", PHONE_SILENT), refused("gone", PHONE_STOPPED)],
      [1, 0, 1, 0],
    ]);
  });

  test("only Home asks, and only so many things wait at once", async () => {
    const { errands, ask, settled, poll, turn } = bench();
    poll([]);
    const others: readonly Hand[] = [
      { kind: "person" },
      { kind: "tendy", tendy: TendyId.spelled("t-builder-1") },
    ];
    expect(
      await Promise.all(others.map((by) => errands.ask(by, TEA, NEVER))),
    ).toEqual(others.map(() => refused("denied", HOME_ALONE_ASKS)));
    for (let at = 0; at <= ERRANDS_MOST; at++) ask(TEA);
    await turn();
    expect(settled).toEqual([refused("unreachable", ERRANDS_FULL)]);
  });

  test("a phone with Tend behind another app is not open, and one that closed its read is gone at once", async () => {
    const { ask, settled, poll, turn } = bench();
    const behind = new AbortController();
    poll([], behind.signal, false);
    ask(TEA);
    await turn();
    behind.abort();
    const closing = new AbortController();
    poll([], closing.signal);
    closing.abort();
    await turn();
    ask(MAPS);
    await turn();
    expect(settled).toEqual([
      refused("unreachable", PHONE_AWAY),
      refused("unreachable", PHONE_AWAY),
    ]);
  });
});
