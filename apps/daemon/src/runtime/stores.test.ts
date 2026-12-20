import { describe, expect, test } from "bun:test";

import type { Json } from "../../../../packages/protocol/src/index";
import type { Doc, PartKey, Writer } from "../state/index";
import { storeOver } from "./stores";

const writerHolding = (): {
  readonly writer: Writer;
  readonly commits: () => number;
} => {
  const parts = new Map<PartKey, Json>();
  let revision = 0;
  const doc = (): Doc => {
    const now = new Map(parts);
    return {
      revision,
      part: (key) => now.get(key) ?? null,
      keys: () => [...now.keys()],
    };
  };
  const writer: Writer = {
    doc,
    commit: async (change) => {
      for (const [key, value] of change(doc())) {
        if (value === null) parts.delete(key);
        else parts.set(key, value);
      }
      revision += 1;
      return doc();
    },
    watch: () => undefined,
    close: async () => undefined,
  };
  return { writer, commits: () => revision };
};

describe("a toolkit's store changes several of its keys in one commit", () => {
  test("transact reads the keys it sees and writes all of its changes as one revision, and another toolkit's keys stay out of sight", async () => {
    const { writer, commits } = writerHolding();
    const pr = storeOver(writer, ["tools", "pr"]);
    const other = storeOver(writer, ["tools", "other"]);
    await pr.put("pr:o/r#1", { waits: [] });
    await other.put("pr:o/r#9", { waits: ["hidden"] });
    const before = commits();
    const seen: string[] = [];
    await pr.transact((now) => {
      seen.push(...now.keys());
      return new Map<string, Json | null>([
        ["pr:o/r#1", null],
        ["pr:o/r#2", { waits: [1] }],
      ]);
    });
    expect([
      seen,
      commits() - before,
      await pr.keys(),
      await pr.get("pr:o/r#2"),
      await other.get("pr:o/r#9"),
    ]).toEqual([
      ["pr:o/r#1"],
      1,
      ["pr:o/r#2"],
      { waits: [1] },
      { waits: ["hidden"] },
    ]);
  });
});
