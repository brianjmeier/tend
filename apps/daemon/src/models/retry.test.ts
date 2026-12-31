import { describe, expect, test } from "bun:test";
import { WindowName } from "../../../../packages/programs/src/index";
import { seededRandom } from "../../../../packages/world/src/fake";
import { JITTER_MS, jitterOf, RETRIES_PER_TURN, retryOf } from "./retry";

const NOW = "2026-01-05T09:00:00.000Z";

describe("the retry rule", () => {
  test("an overload backs off doubling from fifteen seconds", () => {
    const ats = [0, 1, 2, 3].map((retried) =>
      retryOf({ kind: "overloaded" }, retried, NOW, 0),
    );
    expect(ats).toEqual([
      { kind: "at", at: "2026-01-05T09:00:15.000Z" },
      { kind: "at", at: "2026-01-05T09:00:30.000Z" },
      { kind: "at", at: "2026-01-05T09:01:00.000Z" },
      { kind: "at", at: "2026-01-05T09:02:00.000Z" },
    ]);
  });

  test("a server error starts at one minute", () => {
    expect(retryOf({ kind: "server-error" }, 0, NOW, 0)).toEqual({
      kind: "at",
      at: "2026-01-05T09:01:00.000Z",
    });
    expect(retryOf({ kind: "server-error" }, 1, NOW, 0)).toEqual({
      kind: "at",
      at: "2026-01-05T09:02:00.000Z",
    });
  });

  test("a subscription limit retries just after the reset the provider reports, by the jitter drawn", () => {
    const spent = {
      kind: "spent",
      window: WindowName.spelled("five_hour"),
      resets: "2026-01-05T11:00:00.000Z",
      reason: null,
    } as const;
    expect(retryOf(spent, 0, NOW, 7_000)).toEqual({
      kind: "at",
      at: "2026-01-05T11:00:07.000Z",
    });
  });

  test("at most four retries per turn", () => {
    expect(RETRIES_PER_TURN).toBe(4);
    expect(retryOf({ kind: "overloaded" }, 4, NOW, 0)).toEqual({
      kind: "never",
      why: "it was asked again 4 times this turn",
    });
  });

  test("a credit or spend limit defers to the budget check", () => {
    expect(retryOf({ kind: "spend-limit" }, 0, NOW, 0)).toEqual({
      kind: "never",
      why: "the provider named no reset, so the next budget check decides when to retry",
    });
  });

  test("a limit with no reported reset, a sign-out and a refused request are not retried", () => {
    const spent = {
      kind: "spent",
      window: WindowName.spelled("five_hour"),
      resets: null,
      reason: null,
    } as const;
    for (const refusal of [
      spent,
      { kind: "signed-out" },
      { kind: "content-refused" },
    ] as const)
      expect(retryOf(refusal, 0, NOW, 0).kind).toBe("never");
  });

  test("the jitter is drawn from the random source, inside the jitter window", () => {
    const random = seededRandom(7n);
    const drawn = Array.from({ length: 50 }, () => jitterOf(random));
    expect(drawn.every((jitter) => jitter >= 0 && jitter < JITTER_MS)).toBe(
      true,
    );
    expect(new Set(drawn).size).toBe(50);
    expect(jitterOf(seededRandom(7n))).toBe(drawn[0]!);
  });
});
