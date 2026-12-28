import { describe, expect, test } from "bun:test";

import { refusal, type Call } from "../../../../packages/client/src/index";
import {
  STORED_FOLLOWS,
  type InputOf,
  type StoredChange,
} from "../../../../packages/protocol/src/index";
import { FAKE_START, fakeWorld } from "../../../../packages/world/src/fake";
import { computer } from "../../test-support/stored";
import { ANSWER_PATIENCE_MS } from "../retry";
import { becomes, stays, storedOver, type StoredRead } from "./stored";

type Waited = InputOf<"stored.next">;

type Answered = StoredChange | ReturnType<typeof refusal>;

const WAITING = new Promise<Answered>(() => {});

const over = (answer: (asked: Waited) => Answered | Promise<Answered>) => {
  const asked: Waited[] = [];
  const call = (async (name: string, input: Waited) => {
    if (name !== "stored.next") throw new Error(`${name} was not expected`);
    asked.push(input);
    return answer(input);
  }) as Call;
  const clock = fakeWorld(FAKE_START).clock;
  return { asked, clock, stored: storedOver(call, clock, "window one") };
};

const settled = async (): Promise<void> => {
  for (let tick = 0; tick < 6; tick += 1) await Promise.resolve();
};

describe("following the person's stored facts over a line", () => {
  test("a refusal that is not a cut ends every follow, each listener hears it once, and nothing is asked again", async () => {
    const { asked, clock, stored } = over(() =>
      refusal("invalid", "stored.next is not one a phone may call"),
    );
    const heard: StoredRead[][] = [[], [], []];
    stored.follow("seen", (read) => heard[0]!.push(read));
    stored.follow("seen", (read) => heard[1]!.push(read));
    stored.follow("folded", (read) => heard[2]!.push(read));
    await settled();
    const refused: StoredRead = {
      kind: "refused",
      why: "stored.next is not one a phone may call",
    };
    expect([heard, asked.length, clock.pending()]).toEqual([
      [[refused], [refused], [refused]],
      2,
      [],
    ]);
  });

  test("a cut line is asked again at a paced interval, and the first answer is heard", async () => {
    let cut = true;
    const { asked, clock, stored } = over((input) => {
      if (cut) return refusal("unreachable", "The line to Tend is down.");
      if (input.held[0]!.heard.kind === "nothing")
        return { kind: "changed", key: "folded", value: true };
      return WAITING;
    });
    const heard: StoredRead[] = [];
    stored.follow("folded", (read) => heard.push(read));
    await settled();
    clock.advance(999);
    await settled();
    const before = asked.length;
    clock.advance(1);
    await settled();
    clock.advance(2_000);
    await settled();
    const paced = asked.length;
    cut = false;
    clock.advance(4_000);
    await settled();
    expect([before, paced, heard[0], asked[0]]).toEqual([
      1,
      3,
      { kind: "read", value: true },
      {
        follower: "window one",
        held: [{ key: "folded", heard: { kind: "nothing" } }],
      },
    ]);
  });

  test("the last stop of a fact drops it from the next wait, and a stop of everything frees the wait", async () => {
    const { asked, stored } = over((input) =>
      input.held.length === 0 ? { kind: "unchanged" } : { kind: "replaced" },
    );
    const stopSeen = stored.follow("seen", () => {});
    const stopFolded = stored.follow("folded", () => {});
    const stopFoldedAgain = stored.follow("folded", () => {});
    stopFolded();
    const keptWhileHeld = asked.length;
    stopFoldedAgain();
    stopSeen();
    await settled();
    expect([
      keptWhileHeld,
      asked.map((one) => one.held.map((held) => held.key)),
    ]).toEqual([2, [["seen"], ["seen", "folded"], ["seen"], []]]);
  });
});

test("many mounted questions use separate bounded waits and keep a shared listener together", () => {
  const { asked, stored } = over(() => WAITING);
  const stop = stored.follow("seen", () => {});
  for (let n = 0; n < STORED_FOLLOWS; n++)
    stored.follow("question" + n, () => {});
  const overflow = asked.at(-1)!;
  expect(overflow.follower).not.toBe(asked[0]?.follower);
  expect(overflow.held).toHaveLength(1);
  stop();
  const n = asked.length;
  stored.follow("question" + (STORED_FOLLOWS - 1), () => {});
  expect(asked).toHaveLength(n);
  expect(asked.every((one) => one.held.length <= STORED_FOLLOWS)).toBe(true);
});

describe("changing a stored fact over a line", () => {
  const adding = (one: string) => (value: unknown) =>
    becomes([...((value as string[] | null) ?? []), one]);

  test("two changes asked for at once both stand, as the second reads what the first wrote", async () => {
    const facts = computer();
    const { stored } = facts.line("one", fakeWorld(FAKE_START).clock);
    await Promise.all([
      stored.change("marks", adding("first"), "once"),
      stored.change("marks", adding("second"), "once"),
    ]);
    expect(facts.at("marks")).toEqual(["first", "second"]);
  });

  test("a change on a line that is down says so when it is tried once, and is made from the newest value when it waits", async () => {
    const facts = computer();
    const clock = fakeWorld(FAKE_START).clock;
    const line = facts.line("one", clock);
    line.cut();
    const once = await line.stored.change("marks", adding("once"), "once");
    const waits = line.stored.change(
      "marks",
      adding("waited"),
      new AbortController().signal,
    );
    await settled();
    facts.put("marks", ["theirs"]);
    line.mend();
    clock.advance(1_000);
    expect([once === null, await waits, facts.at("marks")]).toEqual([
      false,
      null,
      ["theirs", "waited"],
    ]);
  });

  test("ending the wait ends the change, lets the next one for that fact go, and leaves no timer", async () => {
    const facts = computer();
    const clock = fakeWorld(FAKE_START).clock;
    const line = facts.line("one", clock);
    line.cut();
    const gone = new AbortController();
    const waits = line.stored.change("marks", adding("gone"), gone.signal);
    const next = line.stored.change("marks", adding("next"), "once");
    await settled();
    line.mend();
    gone.abort();
    expect([
      (await waits) === null,
      await next,
      facts.at("marks"),
      clock.pending(),
    ]).toEqual([false, null, ["next"], []]);
  });

  test("a fact that stays, or would be written as it is, is not written", async () => {
    const facts = computer();
    facts.put("told", true);
    const line = facts.line("one", fakeWorld(FAKE_START).clock);
    const said = [
      await line.stored.change("told", () => stays("Not now."), "once"),
      await line.stored.change("told", () => becomes(true), "once"),
    ];
    expect([said, line.asked.map((one) => one.name)]).toEqual([
      ["Not now.", null],
      ["stored.read", "stored.read"],
    ]);
  });

  test("a computer that hangs does not hold up the next change of a fact for ever", async () => {
    const facts = computer();
    const clock = fakeWorld(FAKE_START).clock;
    const { call } = facts.line("one", clock);
    let hangs = true;
    const stored = storedOver(
      ((name: never, input: never) =>
        hangs ? new Promise(() => {}) : call(name, input)) as Call,
      clock,
      "one",
    );
    const first = stored.change("marks", adding("first"), "once");
    const second = stored.change("marks", adding("second"), "once");
    await settled();
    hangs = false;
    clock.advance(ANSWER_PATIENCE_MS);
    expect([(await first) === null, await second, facts.at("marks")]).toEqual([
      false,
      null,
      ["second"],
    ]);
  });
});
