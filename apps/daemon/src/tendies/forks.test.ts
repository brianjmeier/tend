import { describe, expect, test } from "bun:test";

import { TendyId, type Json } from "../../../../packages/protocol/src/index";
import type { Doc, PartKey } from "../state/index";
import { forkIn, forkKey } from "./forks";

const STARTER = TendyId.spelled("t-starter");
const FORK = TendyId.spelled("t-fork");

const docWith = (parts: ReadonlyMap<PartKey, Json>): Doc => ({
  revision: 1,
  part: (key) => parts.get(key) ?? null,
  keys: () => [...parts.keys()],
});

describe("which Tendy a fork waits on", () => {
  test("a Tendy with no fork part waits on no one", () => {
    expect(forkIn(docWith(new Map()), FORK)).toBeNull();
  });

  test("a Tendy whose fork part names its starter waits on that starter", () => {
    expect(
      forkIn(docWith(new Map([[forkKey(FORK), { of: STARTER }]])), FORK),
    ).toBe(STARTER);
  });

  test("a Tendy whose fork part cannot be read waits on no one", () => {
    expect(
      forkIn(docWith(new Map([[forkKey(FORK), { of: 7 }]])), FORK),
    ).toBeNull();
  });
});
