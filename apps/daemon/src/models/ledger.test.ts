import { describe, expect, test } from "bun:test";
import { ProgramName } from "../../../../packages/protocol/src/index";
import {
  CredentialName,
  WindowName,
  type ModelRefusal,
} from "../../../../packages/programs/src/index";
import {
  endedBy,
  FIRST_GUESS_MS,
  freeAt,
  guessAfter,
  isFree,
  markOf,
  parseReset,
  withMark,
  type Account,
  type Mark,
  type Reset,
} from "./ledger";

const NOW = "2026-01-05T09:00:00.000Z";
const claude: Account = {
  program: ProgramName.spelled("claude-code"),
  credential: { kind: "home", name: CredentialName.spelled("work") },
};
const FIVE_HOUR = WindowName.spelled("five_hour");
const WEEKLY = WindowName.spelled("seven_day");

const spent = (window: WindowName, resets: string | null): ModelRefusal => ({
  kind: "spent",
  window,
  resets,
  reason: null,
});

const resetOf = (window: string, at: string, zone: string): Reset => {
  const parsed = parseReset(window, at, zone);
  if (parsed.kind === "refused") throw new Error(parsed.why);
  return parsed.reset;
};

const noonInBerlin = [resetOf("five_hour", "12:00", "Europe/Berlin")];

describe("a mark", () => {
  test("ends at the reset the provider reported", () => {
    expect(
      markOf(
        claude,
        spent(FIVE_HOUR, "2026-01-05T13:00:00.000Z"),
        NOW,
        noonInBerlin,
        FIRST_GUESS_MS,
      )?.until,
    ).toBe("2026-01-05T13:00:00.000Z");
  });

  test("with no reported reset ends at the credential's declared daily reset for that window", () => {
    expect(
      markOf(claude, spent(FIVE_HOUR, null), NOW, noonInBerlin, FIRST_GUESS_MS)
        ?.until,
    ).toBe("2026-01-05T11:00:00.000Z");
    expect(
      markOf(
        claude,
        spent(FIVE_HOUR, null),
        "2026-01-05T12:00:00.000Z",
        noonInBerlin,
        FIRST_GUESS_MS,
      )?.until,
    ).toBe("2026-01-06T11:00:00.000Z");
  });

  test("a spend within ten minutes of the declared reset holds five minutes", () => {
    expect(
      markOf(
        claude,
        spent(FIVE_HOUR, null),
        "2026-01-05T11:06:00.000Z",
        noonInBerlin,
        FIRST_GUESS_MS,
      )?.until,
    ).toBe("2026-01-05T11:11:00.000Z");
  });

  test("the declared reset is read on its zone's clock across a daylight-saving change", () => {
    const newYork = [resetOf("five_hour", "09:00", "America/New_York")];
    expect(
      markOf(
        claude,
        spent(FIVE_HOUR, null),
        "2026-03-07T15:00:00.000Z",
        newYork,
        FIRST_GUESS_MS,
      )?.until,
    ).toBe("2026-03-08T13:00:00.000Z");
  });

  test("with neither a reported nor a declared reset holds to a guessed end one hour on, and a reported or a declared reset is a known end", () => {
    const weeklyAtOne = [resetOf("seven_day", "13:00", "Europe/Berlin")];
    const endOf = (mark: Mark | null) =>
      mark === null ? null : [mark.until, mark.end];
    expect([
      endOf(
        markOf(claude, spent(WEEKLY, null), NOW, noonInBerlin, FIRST_GUESS_MS),
      ),
      endOf(
        markOf(
          claude,
          spent(WEEKLY, "2026-01-09T00:00:00.000Z"),
          NOW,
          noonInBerlin,
          FIRST_GUESS_MS,
        ),
      ),
      endOf(
        markOf(claude, spent(WEEKLY, null), NOW, weeklyAtOne, FIRST_GUESS_MS),
      ),
    ]).toEqual([
      ["2026-01-05T10:00:00.000Z", "guessed"],
      ["2026-01-09T00:00:00.000Z", "known"],
      ["2026-01-05T12:00:00.000Z", "known"],
    ]);
  });

  test("a guess after a guess on the same window that ran out within its own length is twice as long, up to a week; after a known end, none, or one long run out it is an hour again", () => {
    const guessed = markOf(
      claude,
      spent(FIVE_HOUR, null),
      NOW,
      [],
      FIRST_GUESS_MS,
    );
    const known = markOf(
      claude,
      spent(FIVE_HOUR, "2026-01-05T13:00:00.000Z"),
      NOW,
      [],
      FIRST_GUESS_MS,
    );
    const ranOut = "2026-01-05T10:00:00.000Z";
    const hours = (ms: number): number => ms / FIRST_GUESS_MS;
    expect(
      [
        guessAfter(guessed, 2 * FIRST_GUESS_MS, ranOut),
        guessAfter(guessed, 100 * FIRST_GUESS_MS, ranOut),
        guessAfter(guessed, 2 * FIRST_GUESS_MS, "2026-01-05T12:00:00.000Z"),
        guessAfter(known, 4 * FIRST_GUESS_MS, ranOut),
        guessAfter(null, 4 * FIRST_GUESS_MS, ranOut),
      ].map(hours),
    ).toEqual([4, 168, 1, 1, 1]);
  });

  test("a rate limit holds five minutes", () => {
    expect(
      markOf(
        claude,
        { kind: "rate-limited", resets: null },
        NOW,
        [],
        FIRST_GUESS_MS,
      )?.until,
    ).toBe("2026-01-05T09:05:00.000Z");
  });

  test("a reported reset already past is a reset not yet in effect: it holds five minutes", () => {
    expect(
      markOf(
        claude,
        spent(FIVE_HOUR, "2026-01-05T08:00:00.000Z"),
        NOW,
        [],
        FIRST_GUESS_MS,
      )?.until,
    ).toBe("2026-01-05T09:05:00.000Z");
  });

  test("a sign-out needs a sign-in and an undated spend limit uses the next budget check", () => {
    expect(
      markOf(claude, { kind: "signed-out" }, NOW, [], FIRST_GUESS_MS)?.until,
    ).toBeNull();
    expect(
      markOf(claude, { kind: "spend-limit" }, NOW, [], FIRST_GUESS_MS),
    ).toMatchObject({
      window: "spend_limit",
      end: "guessed",
      until: "2026-01-05T10:00:00.000Z",
    });
  });

  test("an overload, a server error and a refused request leave no mark", () => {
    for (const refusal of [
      { kind: "overloaded" },
      { kind: "server-error" },
      { kind: "content-refused" },
    ] as const)
      expect(markOf(claude, refusal, NOW, [], FIRST_GUESS_MS)).toBeNull();
  });
});

describe("the ledger", () => {
  const weekly: Mark = {
    account: claude,
    window: WEEKLY,
    until: "2026-01-09T00:00:00.000Z",
    end: "known",
    reason: null,
  };
  const fiveHour: Mark = {
    account: claude,
    window: FIVE_HOUR,
    until: "2026-01-05T14:00:00.000Z",
    end: "known",
    reason: null,
  };

  test("a sign-in ends a sign-out; an answer ends the five-hour, weekly and rate limits but not a guessed budget, on that account", () => {
    const other: Account = {
      ...claude,
      credential: { kind: "home", name: CredentialName.spelled("spare") },
    };
    const passed: Mark = {
      ...fiveHour,
      until: "2026-01-05T08:00:00.000Z",
      end: "guessed",
    };
    const ahead: Mark = {
      ...weekly,
      window: WindowName.spelled("budget"),
      until: "2026-01-05T10:00:00.000Z",
      end: "guessed",
    };
    const rateLimited: Mark = {
      ...fiveHour,
      window: WindowName.spelled("rate_limited"),
    };
    const budget: Mark = { ...fiveHour, window: WindowName.spelled("budget") };
    const signedOut: Mark = {
      account: claude,
      window: WindowName.spelled("signed_out"),
      until: null,
      end: "known",
      reason: null,
    };
    const spendLimit: Mark = {
      ...signedOut,
      window: WindowName.spelled("spend_limit"),
    };
    const marks = [
      passed,
      ahead,
      fiveHour,
      weekly,
      rateLimited,
      budget,
      signedOut,
      spendLimit,
      { ...passed, account: other },
    ];
    expect([
      marks.map(endedBy("answered", claude)),
      marks.map(endedBy("signedIn", claude)),
    ]).toEqual([
      [true, false, true, true, true, false, false, false, false],
      [false, false, false, false, false, false, true, false, false],
    ]);
  });

  test("free_at is the latest end over a credential's marks", () => {
    const ledger = { at: NOW, marks: [fiveHour, weekly] };
    expect(freeAt(ledger, claude)).toEqual({
      at: "2026-01-09T00:00:00.000Z",
      end: "known",
    });
    expect(isFree(ledger, claude)).toBe(false);
    expect(
      isFree(
        { at: "2026-01-09T00:00:00.000Z", marks: [fiveHour, weekly] },
        claude,
      ),
    ).toBe(true);
  });

  test("a guessed end frees the account once it passes, as a known end does", () => {
    const guessed: Mark = {
      ...fiveHour,
      window: WEEKLY,
      until: "2026-01-05T15:00:00.000Z",
      end: "guessed",
    };
    const marks = [fiveHour, guessed];
    expect([
      isFree({ at: NOW, marks }, claude),
      isFree({ at: "2026-01-05T15:00:00.000Z", marks }, claude),
    ]).toEqual([false, true]);
  });

  test("a weekly mark survives a later five-hour mark on the same credential", () => {
    const marks = withMark(withMark([], weekly), fiveHour);
    expect(marks).toEqual([weekly, fiveHour]);
    expect(freeAt({ at: NOW, marks }, claude)).toEqual({
      at: "2026-01-09T00:00:00.000Z",
      end: "known",
    });
  });

  test("a mark on the same window replaces the one before", () => {
    const later: Mark = { ...fiveHour, until: "2026-01-05T15:00:00.000Z" };
    expect(withMark([fiveHour], later)).toEqual([later]);
  });

  test("a credential under a mark with no end has no free time", () => {
    expect(
      freeAt(
        {
          at: NOW,
          marks: [
            {
              account: claude,
              window: WindowName.spelled("spend_limit"),
              until: null,
              end: "known",
              reason: null,
            },
          ],
        },
        claude,
      ),
    ).toBeNull();
  });

  test("another credential's marks do not hold this one", () => {
    const other: Account = {
      ...claude,
      credential: { kind: "tag", name: CredentialName.spelled("work") },
    };
    expect(isFree({ at: NOW, marks: [weekly] }, other)).toBe(true);
  });
});

describe("a declared reset", () => {
  test("refuses a time that is not HH:MM, and a zone that is not one", () => {
    expect(parseReset("five_hour", "7:00", "UTC").kind).toBe("refused");
    expect(parseReset("five_hour", "24:00", "UTC").kind).toBe("refused");
    expect(parseReset("five_hour", "07:00", "Mars/Olympus").kind).toBe(
      "refused",
    );
    expect(parseReset("five hour", "07:00", "UTC").kind).toBe("refused");
  });
});
