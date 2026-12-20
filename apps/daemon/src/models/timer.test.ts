import { describe, expect, test } from "bun:test";
import { ProgramName, TendyId } from "../../../../packages/protocol/src/index";
import { CredentialName } from "../../../../packages/programs/src/index";
import { FAKE_START, manualClock } from "../../../../packages/world/src/fake";
import { stampOf, type Account } from "./ledger";
import { RELEASED_AT_ONCE, timer, type Woken } from "./timer";

const ONE = TendyId.spelled("t-one");
const TWO = TendyId.spelled("t-two");
const account = (name: string): Account => ({
  program: ProgramName.spelled("claude-code"),
  credential: { kind: "home", name: CredentialName.spelled(name) },
});
const after = (ms: number): string => stampOf(FAKE_START + ms);

const bench = () => {
  const clock = manualClock(FAKE_START);
  const heard: Woken[][] = [];
  return {
    clock,
    heard,
    kept: timer(clock, (woken) => heard.push([...woken])),
  };
};

const settle = (): Promise<void> =>
  new Promise((resolve) => {
    setImmediate(resolve);
  });

describe("the one timer", () => {
  test("a held Tendy is woken at the time its hold ends, not before", () => {
    const { clock, heard, kept } = bench();
    kept.at(ONE, "wake", after(60_000));
    clock.advance(59_999);
    const before = heard.length;
    clock.advance(1);
    expect([before, heard]).toEqual([0, [[{ tendy: ONE, wake: "wake" }]]]);
  });

  test("a due retry rings at its time as a retry", () => {
    const { clock, heard, kept } = bench();
    kept.at(ONE, "retry", after(15_000));
    clock.advance(15_000);
    expect(heard).toEqual([[{ tendy: ONE, wake: "retry" }]]);
  });

  test("however many Tendies wait, one clock timeout is armed, at the earliest, and each rings once at its own time", () => {
    const { clock, heard, kept } = bench();
    kept.at(ONE, "wake", after(30_000));
    kept.at(TWO, "retry", after(10_000));
    kept.at(ONE, "retry", after(20_000));
    const armed = clock.pending();
    clock.advance(30_000);
    expect(armed).toEqual([10_000]);
    expect(heard).toEqual([
      [{ tendy: TWO, wake: "retry" }],
      [{ tendy: ONE, wake: "retry" }],
      [{ tendy: ONE, wake: "wake" }],
    ]);
  });

  test("a Tendy's wake set again replaces the one before, and a cleared or forgotten Tendy is never woken", () => {
    const { clock, heard, kept } = bench();
    kept.at(ONE, "wake", after(10_000));
    kept.at(ONE, "wake", after(40_000));
    kept.at(TWO, "retry", after(20_000));
    kept.at(TWO, "wake", after(20_000));
    kept.clear(TWO, "retry");
    kept.forget(ONE);
    clock.advance(60_000);
    expect([heard, clock.pending()]).toEqual([
      [[{ tendy: TWO, wake: "wake" }]],
      [],
    ]);
  });

  test("a time already past rings at once", () => {
    const { clock, heard, kept } = bench();
    kept.at(ONE, "wake", after(-5_000));
    clock.advance(0);
    expect(heard).toEqual([[{ tendy: ONE, wake: "wake" }]]);
  });

  test("a stopped timer arms nothing and rings for no one", () => {
    const { clock, heard, kept } = bench();
    kept.at(ONE, "wake", after(1_000));
    kept.stop();
    kept.at(TWO, "wake", after(1_000));
    clock.advance(5_000);
    expect([heard, clock.pending()]).toEqual([[], []]);
  });
});

describe("moves are released through one queue per target credential", () => {
  test("two at a time: the third move to a credential waits until one of the first two lands, in the order they were asked", async () => {
    const { kept } = bench();
    const lands = [
      Promise.withResolvers<void>(),
      Promise.withResolvers<void>(),
      Promise.withResolvers<void>(),
    ];
    const began: number[] = [];
    const moves = lands.map((land, at) =>
      kept.release(account("one"), async () => {
        began.push(at);
        await land.promise;
        return at;
      }),
    );
    await settle();
    const first = [...began];
    lands[1]!.resolve();
    await settle();
    lands[0]!.resolve();
    lands[2]!.resolve();
    expect([RELEASED_AT_ONCE, first, began, await Promise.all(moves)]).toEqual([
      2,
      [0, 1],
      [0, 1, 2],
      [0, 1, 2],
    ]);
  });

  test("a move to another credential never waits behind a full queue", async () => {
    const { kept } = bench();
    const held = Promise.withResolvers<void>();
    const began: string[] = [];
    const move = (to: string) =>
      kept.release(account(to), async () => {
        began.push(to);
        await held.promise;
      });
    const moves = [move("one"), move("one"), move("one"), move("two")];
    await settle();
    const seen = [...began];
    held.resolve();
    await Promise.all(moves);
    expect(seen).toEqual(["one", "one", "two"]);
  });

  test("a move that fails frees its place for the next", async () => {
    const { kept } = bench();
    const held = Promise.withResolvers<void>();
    const failing = kept.release(account("one"), async () => {
      throw new Error("refused");
    });
    const second = kept.release(account("one"), () => held.promise);
    const third = kept.release(account("one"), async () => "went");
    await expect(failing).rejects.toThrow("refused");
    expect(await third).toBe("went");
    held.resolve();
    await second;
  });
});
