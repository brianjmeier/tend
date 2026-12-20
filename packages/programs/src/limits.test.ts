import { describe, expect, test } from "bun:test";

import {
  limitOf,
  LIMITS_REPORTED as REPORTED,
  type LimitKind,
} from "../../protocol/src/index";
import type { AdapterKind } from "./index";

const LIMITS_REPORTED: Readonly<Record<AdapterKind, readonly LimitKind[]>> =
  REPORTED;

const SAID: Readonly<Record<keyof typeof LIMITS_REPORTED, readonly string[]>> =
  {
    "claude-code": ["five_hour", "seven_day", "seven_day_opus", "usage"],
    pi: ["budget"],
    opencode: [],
    antigravity: ["usage"],
  };

describe("the usage limits each program can report", () => {
  test("hold every window its adapter names, read as a limit, and a usage limit wherever it reports one", () => {
    const missing = Object.entries(SAID).flatMap(([kind, windows]) =>
      windows
        .filter(
          (window) =>
            !LIMITS_REPORTED[kind as keyof typeof SAID].includes(
              limitOf(window),
            ),
        )
        .map((window) => `${kind} ${window}`),
    );
    const usage = Object.entries(LIMITS_REPORTED).filter(
      ([, limits]) => limits.length > 0 && !limits.includes("usage"),
    );
    expect([missing, usage]).toEqual([[], []]);
  });
});
