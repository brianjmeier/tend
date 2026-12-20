import { describe, expect, test } from "bun:test";

import { decodeWith } from "./decode";
import { ModelId, ProgramName } from "./ids";
import {
  landing,
  modelChoiceWords,
  PROGRAMS_OWN_CHOICE,
  untilWords,
  USAGE_LIMIT_DETAIL,
  usageLimitNote,
  type Landing,
  type UsageLimitNote,
} from "./landing";

const choice = (program: string, model: string | null) => ({
  program: ProgramName.spelled(program),
  model: model === null ? null : ModelId.spelled(model),
});
const NOW = "2026-10-28T13:00:00Z";
const LA = "America/Los_Angeles";

describe("where a model choice landed", () => {
  test('Landing.until tells an at-time from "no end known" and "until you sign in"; an at-time renders on the person\'s clock', () => {
    expect(untilWords({ kind: "checking" }, NOW, LA)).toBe("no end known");
    expect(untilWords({ kind: "signIn", account: "moss" }, NOW, LA)).toBe(
      "until you sign in",
    );
    expect(
      untilWords({ kind: "at", at: "2026-10-28T14:10:00Z" }, NOW, "UTC"),
    ).toBe("free again at 14:10");
    expect(
      untilWords({ kind: "at", at: "2026-10-28T14:10:00Z" }, NOW, LA),
    ).toBe("free again at 07:10");
    expect(
      untilWords({ kind: "at", at: "2026-10-29T14:10:00Z" }, NOW, "Asia/Tokyo"),
    ).toBe("free again Oct 29 at 23:10");
    expect(
      untilWords({ kind: "at", at: "2026-10-29T06:30:00Z" }, NOW, LA),
    ).toBe("free again at 23:30");
    expect(
      untilWords({ kind: "at", at: "2026-10-29T08:30:00Z" }, NOW, LA),
    ).toBe("free again Oct 29 at 01:30");
    expect(
      [
        { kind: "checking" },
        { kind: "signIn", account: "moss" },
        { kind: "at", at: "2026-10-28T14:10:00Z" },
      ].map(
        (until) =>
          decodeWith(landing, {
            requested: choice("pi", "kimi-k3"),
            landed: choice("pi", "kimi-k3"),
            reason: "asAsked",
            until,
          }).kind,
      ),
    ).toEqual(["decoded", "decoded", "decoded"]);
    expect(
      decodeWith(landing, {
        requested: choice("pi", "kimi-k3"),
        landed: choice("pi", "kimi-k3"),
        reason: "asAsked",
        until: { kind: "at", at: "half past two" },
      }).kind,
    ).toBe("refused");
  });

  test("a hold until a sign-in names the account it waits on; one from a build before that names none reads as an account", () => {
    const untilOf = (until: unknown): unknown => {
      const decoded = decodeWith(landing, {
        requested: choice("pi", "kimi-k3"),
        landed: choice("pi", "kimi-k3"),
        reason: "signedOut",
        until,
      });
      return decoded.kind === "decoded" ? decoded.value.until : decoded.why;
    };
    expect([
      untilOf({ kind: "signIn", account: "moss" }),
      untilOf({ kind: "signIn" }),
    ]).toEqual([
      { kind: "signIn", account: "moss" },
      { kind: "signIn", account: "an account" },
    ]);
  });

  test("a choice that names no model is the program's own choice, in its words and in the record; no model name stands in for it", () => {
    const own = choice("pi", null);
    expect([PROGRAMS_OWN_CHOICE, modelChoiceWords(own, "Pi", [])]).toEqual([
      "the program's own choice",
      "Pi (the program's own choice)",
    ]);
    const moved: Landing = {
      requested: choice("claude-code", null),
      landed: own,
      reason: "rateLimited",
      until: { kind: "checking" },
    };
    expect(decodeWith(landing, moved)).toEqual({
      kind: "decoded",
      value: moved,
    });
    expect(
      decodeWith(landing, { ...moved, landed: { program: "pi" } }).kind,
    ).toBe("refused");
  });
});

describe("a usage limit's note", () => {
  test("A usage limit's note names the account, the provider's reason and what Tend did", () => {
    expect(USAGE_LIMIT_DETAIL).toBe("usageLimit");
    const note: UsageLimitNote = {
      account: "work",
      limit: "five-hour usage limit",
      reason: "You've hit your limit",
      then: { kind: "held", until: { kind: "at", at: "2026-10-28T14:10:00Z" } },
    };
    expect(decodeWith(usageLimitNote, note)).toEqual({
      kind: "decoded",
      value: note,
    });
  });
});
