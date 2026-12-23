import { describe, expect, test } from "bun:test";

import {
  ProgramName,
  TendyId,
  type Row,
  type TranscriptRow,
} from "../../../../packages/protocol/src/index";
import { turnTimesOf, atWords } from "./turn-time";

const row = (n: number, at: string, transcriptRow: TranscriptRow): Row => ({
  n,
  at,
  row: transcriptRow,
});

describe("turnTimesOf", () => {
  test("each turn is stamped once where it opens: the person's words, then the agent's first answer", () => {
    const times = turnTimesOf([
      row(1, "2026-10-08T09:00:00Z", {
        kind: "person",
        words: "hi",
        id: null,
        files: [],
        pointed: [],
        how: { kind: "typed", from: "here" },
      }),
      row(2, "2026-10-08T09:00:05Z", {
        kind: "agent",
        words: "ok",
        ended: { kind: "whole" },
      }),
      row(3, "2026-10-08T09:00:20Z", {
        kind: "agent",
        words: "ok",
        ended: { kind: "whole" },
      }),
      row(4, "2026-10-08T09:05:00Z", {
        kind: "mail",
        from: { kind: "tendy", tendy: TendyId.spelled("t-fern") },
        words: "hi",
        about: { kind: "nothing" },
      }),
      row(5, "2026-10-08T09:05:02Z", {
        kind: "agent",
        words: "ok",
        ended: { kind: "whole" },
      }),
    ]);
    expect([...times.keys()]).toEqual([1, 2, 4, 5]);
  });

  test("a turn the agent opens with a tool call is stamped on the call, and its words after it are the same turn", () => {
    const times = turnTimesOf([
      row(1, "2026-10-08T09:00:00Z", {
        kind: "person",
        words: "hi",
        id: null,
        files: [],
        pointed: [],
        how: { kind: "typed", from: "here" },
      }),
      row(2, "2026-10-08T09:00:05Z", {
        kind: "tool",
        tool: "shelf.put",
        called: { kind: "tend" },
        input: { kind: "unsaid" },
        output: "",
        outcome: { kind: "done" },
        cut: { kind: "whole" },
        edits: { files: [], cut: { kind: "whole" }, added: 0, removed: 0 },
      }),
      row(3, "2026-10-08T09:00:20Z", {
        kind: "agent",
        words: "ok",
        ended: { kind: "whole" },
      }),
      row(4, "2026-10-08T09:00:30Z", {
        kind: "tool",
        tool: "shelf.peek",
        called: { kind: "tend" },
        input: { kind: "unsaid" },
        output: "",
        outcome: { kind: "done" },
        cut: { kind: "whole" },
        edits: { files: [], cut: { kind: "whole" }, added: 0, removed: 0 },
      }),
    ]);
    expect([...times.keys()]).toEqual([1, 2]);
  });
});

describe("a turn opened by thinking", () => {
  test("is stamped on the thinking, and its tool and words after it are the same turn", () => {
    const times = turnTimesOf([
      row(1, "2026-10-08T09:00:00Z", {
        kind: "person",
        words: "hi",
        id: null,
        files: [],
        pointed: [],
        how: { kind: "typed", from: "here" },
      }),
      row(2, "2026-10-08T09:00:02Z", {
        kind: "thinking",
        words: "hm",
        cut: { kind: "whole" },
      }),
      row(3, "2026-10-08T09:00:05Z", {
        kind: "tool",
        tool: "shelf.put",
        called: { kind: "tend" },
        input: { kind: "unsaid" },
        output: "",
        outcome: { kind: "done" },
        cut: { kind: "whole" },
        edits: { files: [], cut: { kind: "whole" }, added: 0, removed: 0 },
      }),
      row(4, "2026-10-08T09:00:20Z", {
        kind: "agent",
        words: "ok",
        ended: { kind: "whole" },
      }),
    ]);
    expect([...times.keys()]).toEqual([1, 2]);
  });
});

describe("a turn opened by a move to another program", () => {
  test("is stamped on the move, and the work after it is the same turn", () => {
    const on = {
      program: ProgramName.spelled("pi"),
      credential: null,
      model: null,
      modelShown: null,
      effort: null,
    };
    const times = turnTimesOf([
      row(1, "2026-10-08T09:00:00Z", {
        kind: "person",
        words: "hi",
        id: null,
        files: [],
        pointed: [],
        how: { kind: "typed", from: "here" },
      }),
      row(2, "2026-10-08T09:00:01Z", {
        kind: "switched",
        from: on,
        to: on,
        why: "pinned",
        frees: null,
        said: null,
        handed: null,
        caveats: [],
      }),
      row(3, "2026-10-08T09:00:02Z", {
        kind: "thinking",
        words: "hm",
        cut: { kind: "whole" },
      }),
      row(4, "2026-10-08T09:00:20Z", {
        kind: "agent",
        words: "ok",
        ended: { kind: "whole" },
      }),
    ]);
    expect([...times.keys()]).toEqual([1, 2]);
  });
});

describe("atWords", () => {
  const NOW = Date.parse("2026-10-08T15:00:00Z");

  test("today's turn prints the hour in the viewer's own zone, not the daemon's", () => {
    expect(
      atWords("2026-10-08T14:32:00Z", NOW, {
        timeZone: "UTC",
        locale: "en-US",
      }),
    ).toBe("2:32 PM");
    expect(
      atWords("2026-10-08T14:32:00Z", NOW, {
        timeZone: "America/New_York",
        locale: "en-US",
      }),
    ).toBe("10:32 AM");
  });

  test("an earlier day's turn carries its day", () => {
    expect(
      atWords("2026-10-06T14:32:00Z", NOW, {
        timeZone: "UTC",
        locale: "en-US",
      }),
    ).toBe("Oct 6 2:32 PM");
  });
});
