import { describe, expect, test } from "bun:test";

import { decodeWith } from "./decode";
import { BuildId, BUILD_GRAMMAR, daemonReport } from "./health";
import { TendyId } from "./ids";

describe("a build's name", () => {
  test("is letters, digits, '.', '-', '_' and '+', at most 64 characters", () => {
    expect(
      ["next-2026.11.16_a", "7", "x".repeat(64), "0.1.4+0123456789ab"].map(
        (text) => BuildId.parse(text).kind,
      ),
    ).toEqual(["id", "id", "id", "id"]);
    expect(
      ["", "has space", "a/b", "x".repeat(65), "build:3", "ünï"].map(
        (text) => BuildId.parse(text).kind,
      ),
    ).toEqual([
      "refused",
      "refused",
      "refused",
      "refused",
      "refused",
      "refused",
    ]);
  });

  test("a refusal names the text and the grammar in words", () => {
    expect(BUILD_GRAMMAR).toBe("1 to 64 letters, digits, '.', '-', '_' or '+'");
    expect(decodeWith(BuildId, "a b")).toEqual({
      kind: "refused",
      why: `value: not a build's name: "a b" (${BUILD_GRAMMAR})`,
    });
  });
});

describe("a daemon report from a machine on an older build", () => {
  test("a worktree row without what it holds still reads, as not looked at: no repository named and the look not finished, so a press keeps it", () => {
    const read = decodeWith(daemonReport, {
      build: "tend-2026.11.11-b4",
      startedAt: "2026-11-11T09:15:00.000Z",
      phases: [],
      groups: [
        {
          kind: "worktree",
          reason: "unknown",
          subject: "/work/tendies/t-moss",
          words: "No Tendy here owns this worktree.",
          count: 1,
          firstSeen: "2026-11-11T09:20:00.000Z",
          lastSeen: "2026-11-11T09:20:00.000Z",
          giveUp: { owner: "t-moss" },
        },
      ],
    });

    expect(
      read.kind === "decoded" ? read.value.groups[0]?.giveUp : read,
    ).toEqual({ owner: TendyId.spelled("t-moss"), holds: [], whole: false });
  });
});
