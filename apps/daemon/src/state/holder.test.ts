import { describe, expect, test } from "bun:test";

import {
  decodeWith,
  struct,
  text,
  whole,
} from "../../../../packages/protocol/src/index";
import { fakeWorld, FAKE_START } from "../../../../packages/world/src/fake";
import { daemonHolder, holderLine, holderOf, holderWords } from "./holder";
import { openWriter } from "./index";

const EARLIER_BUILDS = struct<{ readonly pid: number; readonly words: string }>(
  { pid: whole, words: text },
);

describe("the state's holder, as the lock records it", () => {
  test("a second open reads the holder's process and words back from the lock, as the first recorded them", async () => {
    const { world } = fakeWorld(FAKE_START);
    const first = await openWriter(
      world,
      "/under/state",
      holderLine(daemonHolder(4242)),
    );
    expect(first.kind).toBe("opened");
    const second = await openWriter(
      world,
      "/under/state",
      holderLine(daemonHolder(4343)),
    );
    if (second.kind !== "held") throw new Error(second.kind);
    expect([
      JSON.parse(second.holder),
      holderOf(second.holder)?.pid,
      holderWords(second.holder),
    ]).toEqual([
      { pid: 4242, words: "the tend daemon with pid 4242" },
      4242,
      "the tend daemon with pid 4242",
    ]);
  });

  test("a holder line this build writes is read by the builds before it, so a rolled-back daemon can still take the folder over", () => {
    expect(
      decodeWith(EARLIER_BUILDS, JSON.parse(holderLine(daemonHolder(4242)))),
    ).toEqual({
      kind: "decoded",
      value: { pid: 4242, words: "the tend daemon with pid 4242" },
    });
  });

  test("a holder recorded in words alone names no process, and its words are read as they are", () => {
    expect([
      holderOf("the tend daemon with pid 4242"),
      holderWords("the tend daemon with pid 4242"),
    ]).toEqual([null, "the tend daemon with pid 4242"]);
    expect(
      holderOf(JSON.stringify({ pid: -1, words: "a negative process" })),
    ).toBeNull();
  });
});
