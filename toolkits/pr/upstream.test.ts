import { describe, expect, test } from "bun:test";

import { ONE } from "./fixtures";
import { EMPTY, NOT_BLOCKED, setOf, type Block, type PrRecord } from "./record";
import { LIFTED_WITHIN_MS, upstreamPromised } from "./upstream";

const AT = Date.parse("2026-01-05T10:00:00.000Z");

const MINUTE = 60_000;

const waitingUntil = (at: number, lifted: boolean): PrRecord => {
  const block: Block = { kind: "until", at };
  return {
    ...EMPTY,
    blocked: {
      ...NOT_BLOCKED,
      blocks: lifted
        ? []
        : [
            setOf(block, [
              { kind: "hand", by: "tendy:t-fern", at: at - 60 * MINUTE },
            ]),
          ],
      unmet: lifted ? [] : [block],
    },
  };
};

describe("a time its tender waits until is promised past that time", () => {
  test("a past time still standing is promised until pr lifts its wait or two of pr's looks have passed, and then no more", () => {
    const standing = waitingUntil(AT, false);
    expect([
      upstreamPromised(ONE, standing, AT + MINUTE)?.within,
      upstreamPromised(ONE, standing, AT + LIFTED_WITHIN_MS),
      upstreamPromised(ONE, waitingUntil(AT, true), AT + MINUTE),
    ]).toEqual([LIFTED_WITHIN_MS - MINUTE, null, null]);
  });
});
