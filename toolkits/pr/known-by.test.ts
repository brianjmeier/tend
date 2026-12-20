import { describe, expect, test } from "bun:test";

import { planted } from "./fixtures";
import { KNOWN_BY_EVERY_MS, KNOWN_BY_SOURCE } from "./known-by";

const LINK = "https://github.com/o/r/pull/1";

const SOURCE = `pr.${KNOWN_BY_SOURCE}`;

describe("a Tendy is known by the pull requests it holds", () => {
  test("the Tendy that takes a pull request is known by its number and its link", async () => {
    const g = planted("t0ken");
    const fixer = g.wear("fixer");
    await fixer.call("pr.take", { owner: "o", repo: "r", number: 1 });
    if (fixer.caller.who.kind !== "tendy")
      throw new Error("the Fixer is not a Tendy");
    await g.advance(KNOWN_BY_EVERY_MS);
    expect(g.published(SOURCE)).toEqual([
      { tendy: fixer.caller.who.tendy, knownBy: ["Tends o/r #1", LINK] },
    ]);
  });

  test("once its holder ends, nobody is known by it", async () => {
    const g = planted("t0ken");
    const fixer = g.wear("fixer");
    await fixer.call("pr.take", { owner: "o", repo: "r", number: 1 });
    if (fixer.caller.who.kind !== "tendy")
      throw new Error("the Fixer is not a Tendy");
    await g.leave(fixer.caller.who.tendy, { kind: "tendy", tendy: g.home });
    await g.advance(KNOWN_BY_EVERY_MS);
    expect(g.published(SOURCE)).toEqual([]);
  });
});
