import { describe, expect, test } from "bun:test";

import { REOPEN_LADDER_MS, reopenDelay } from "../bootstrap/reconnect.js";

describe("the remembered Tend reconnect ladder", () => {
  test("climbs quickly, then keeps using its last rung", () => {
    expect(REOPEN_LADDER_MS.map((_, rung) => reopenDelay(rung))).toEqual([
      1000,
      2000,
      4000,
      8000,
      16000,
    ]);
    expect(reopenDelay(REOPEN_LADDER_MS.length)).toBe(16000);
    expect(reopenDelay(REOPEN_LADDER_MS.length + 10)).toBe(16000);
  });
});
