import { describe, expect, test } from "bun:test";

import { decodeWith } from "./decode";
import { PROCEDURES } from "./procedures";
import {
  personLine,
  transcriptRow,
  wholeAt,
  wholeSegment,
  type TranscriptRow,
} from "./transcript";

const decoded = (row: unknown) => decodeWith(transcriptRow, row);

const tool = (outcome: unknown): unknown => ({
  kind: "tool",
  tool: "Bash",
  called: {
    kind: "program",
    does: "shell",
    title: "Bash",
    gist: "ls",
    served: null,
  },
  input: { kind: "said", input: { command: "ls" } },
  output: "a.ts",
  outcome,
  cut: { kind: "whole" },
  edits: { files: [], cut: { kind: "whole" }, added: 0, removed: 0 },
});

describe("how the person said a line", () => {
  const pressed = {
    label: "Approve",
    tool: "messages.mail",
    input: { to: "t-moss", body: "ship it" },
    region: "canvas",
    drawnBy: { kind: "tendy", tendy: "t-moss" },
    at: "2026-01-05T09:00:00.000Z",
  };

  test("a person's row is typed or pressed with the record it came from, and one kept before rows said how reads as typed, from a place not known", () => {
    const typed = {
      kind: "person",
      words: "ship it",
      id: null,
      files: [],
      pointed: [],
      how: { kind: "typed", from: "here" },
    };
    const fromPress = { ...typed, how: { kind: "pressed", pressed } };
    const before = { kind: "person", words: "ship it", id: null, files: [] };
    expect([
      decodeWith(transcriptRow, typed),
      decodeWith(transcriptRow, fromPress),
      decodeWith(transcriptRow, before),
    ]).toEqual([
      { kind: "decoded", value: typed as TranscriptRow },
      { kind: "decoded", value: fromPress as TranscriptRow },
      {
        kind: "decoded",
        value: {
          ...typed,
          how: { kind: "typed", from: "unknown" },
        } as TranscriptRow,
      },
    ]);
  });

  test("a person's row keeps the cards it pointed at, and one kept before rows pointed reads as pointing at none", () => {
    const pointing = {
      kind: "person",
      words: "these",
      id: null,
      files: [],
      pointed: ["Plan", "Notes, drawn by Moss"],
      how: { kind: "typed", from: "here" },
    };
    const before = {
      kind: "person",
      words: "these",
      id: null,
      files: [],
      how: { kind: "typed", from: "here" },
    };
    expect([
      decodeWith(transcriptRow, pointing),
      decodeWith(transcriptRow, before),
    ]).toEqual([
      { kind: "decoded", value: pointing as TranscriptRow },
      { kind: "decoded", value: { ...before, pointed: [] } as TranscriptRow },
    ]);
  });

  test("a line the person said, and a line told to a Tendy, read as typed, from a place not known, when they say nothing of how", () => {
    const told = PROCEDURES["tendies.told"].answer;
    const line = {
      line: "ship it",
      answered: null,
      at: "2026-01-05T09:00:00.000Z",
    };
    const toldBefore = decodeWith(told, {
      kind: "told",
      told: { brief: null, said: [line] },
    });
    expect([decodeWith(personLine, line), toldBefore]).toEqual([
      {
        kind: "decoded",
        value: { ...line, how: { kind: "typed", from: "unknown" } },
      },
      {
        kind: "decoded",
        value: {
          kind: "told",
          told: {
            brief: null,
            said: [{ ...line, how: { kind: "typed", from: "unknown" } }],
            pressed: [],
          },
        },
      },
    ]);
  });
});

describe("a tool row", () => {
  test("keeps what it was asked and what it answered, and closes done, failed or blocked with why, or stopped, and no other way", () => {
    const outcomes = [
      { kind: "done" },
      { kind: "failed", why: "exit 1" },
      { kind: "blocked", why: "the gate refused it" },
      { kind: "stopped" },
    ];
    expect(outcomes.map((outcome) => decoded(tool(outcome)).kind)).toEqual([
      "decoded",
      "decoded",
      "decoded",
      "decoded",
    ]);
    expect(decoded(tool({ kind: "crashed" })).kind).toBe("refused");
    expect(decoded(tool({ kind: "failed" })).kind).toBe("refused");
    expect(decoded(tool("done")).kind).toBe("refused");
  });

  test("says when its program never gave its arguments, and how much of it was left out when it was cut", () => {
    const unsaid: TranscriptRow = {
      kind: "tool",
      tool: "shelf.put",
      called: { kind: "tend" },
      input: { kind: "unsaid" },
      output: "",
      outcome: { kind: "stopped" },
      cut: {
        kind: "cut",
        bytes: 9_000,
        lines: 120,
        rest: { kind: "kept", bytes: 13_096 },
      },
      edits: { files: [], cut: { kind: "whole" }, added: 0, removed: 0 },
    };
    expect(decoded(unsaid)).toEqual({ kind: "decoded", value: unsaid });
  });

  test("names what kind of call it was, one of a known few, and one kept before rows named it reads as some other call with no gist", () => {
    const { called: _, ...before } = tool({ kind: "done" }) as {
      readonly called: unknown;
    };
    expect(decoded(before)).toMatchObject({
      kind: "decoded",
      value: {
        tool: "Bash",
        called: {
          kind: "program",
          does: "other",
          title: "Bash",
          gist: "",
          served: null,
        },
      },
    });
    expect(
      decoded({
        ...(tool({ kind: "done" }) as object),
        called: {
          kind: "program",
          does: "teleport",
          title: "Bash",
          gist: "",
          served: null,
        },
      }).kind,
    ).toBe("refused");
  });

  test("counts the lines its edits added and removed, and one kept before rows counted them reads with them counted", () => {
    const files = [
      {
        kind: "numbered",
        path: "a.ts",
        diff: "--- a.ts\n+++ a.ts\n@@ -1,2 +1,3 @@\n keep\n-old\n+new\n+more",
      },
      { kind: "unnumbered", path: "b.ts", diff: "-gone\n+here" },
    ];
    const before = {
      ...(tool({ kind: "done" }) as object),
      edits: { files, cut: { kind: "whole" } },
    };
    expect(decoded(before)).toMatchObject({
      kind: "decoded",
      value: { edits: { files, added: 3, removed: 2 } },
    });
  });

  test("of the old shape, with a word for its outcome and nothing it was asked, is not read", () => {
    expect(
      decoded({ kind: "tool", tool: "command", outcome: "done" }).kind,
    ).toBe("refused");
  });
});

describe("an agent's and a thinking row", () => {
  test("an agent row says how its words ended: whole, stopped, or failed with why", () => {
    const ended = [
      { kind: "whole" },
      { kind: "stopped" },
      { kind: "failed", why: "the connection dropped" },
    ];
    expect(
      ended.map(
        (how) => decoded({ kind: "agent", words: "Jam is", ended: how }).kind,
      ),
    ).toEqual(["decoded", "decoded", "decoded"]);
    expect(decoded({ kind: "agent", words: "Jam is" }).kind).toBe("refused");
  });

  test("a thinking row keeps its words and how much of them was left out", () => {
    const thinking: TranscriptRow = {
      kind: "thinking",
      words: "The shelf is full.",
      cut: { kind: "whole" },
    };
    expect(decoded(thinking)).toEqual({ kind: "decoded", value: thinking });
    expect(
      decoded({ kind: "thinking", words: "x", cut: { kind: "cut", bytes: 1 } })
        .kind,
    ).toBe("refused");
  });
});

describe("a cut text", () => {
  test("says whether Tend kept the whole of it to read, and in words why not when it did not", () => {
    const cutTo = (rest: unknown): unknown => ({
      kind: "thinking",
      words: "x",
      cut: { kind: "cut", bytes: 9_000, lines: 3, rest },
    });
    expect(
      [
        cutTo({ kind: "kept", bytes: 13_096 }),
        cutTo({ kind: "lost", why: "it is past what Tend keeps of one text" }),
      ].map((row) => decoded(row).kind),
    ).toEqual(["decoded", "decoded"]);
    expect(
      [
        cutTo({ kind: "kept" }),
        cutTo(null),
        {
          kind: "thinking",
          words: "x",
          cut: { kind: "cut", bytes: 9_000, lines: 3 },
        },
      ].map((row) => decoded(row).kind),
    ).toEqual(["refused", "refused", "refused"]);
  });

  test("is read by its row's number, which of its texts, and a byte to start from, and answers a segment and the next byte or null", () => {
    expect(
      decodeWith(wholeAt, { tendy: "t-1", row: 4, part: "output", from: 0 })
        .kind,
    ).toBe("decoded");
    expect(
      [
        { tendy: "t-1", row: 4, part: "input", from: 0 },
        { tendy: "t-1", row: 4, part: "output" },
        { tendy: "t-1", row: -1, part: "words", from: 0 },
      ].map((one) => decodeWith(wholeAt, one).kind),
    ).toEqual(["refused", "refused", "refused"]);
    expect(
      [
        { text: "abc", next: 3 },
        { text: "", next: null },
      ].map((one) => decodeWith(wholeSegment, one).kind),
    ).toEqual(["decoded", "decoded"]);
    expect(decodeWith(wholeSegment, { text: "abc" }).kind).toBe("refused");
  });
});

describe("a start over, a switch and a compaction", () => {
  test("are rows of their own: a start over says nothing more, a switch names the route it left and the route it took and its caveats, a compaction its summary or that none was said", () => {
    const route = (
      program: string,
      model: string | null,
      effort: string | null,
    ) => ({ program, credential: null, model, modelShown: model, effort });
    const rows: readonly TranscriptRow[] = [
      { kind: "startedOver" },
      {
        kind: "switched",
        from: route("pi", "deepseek-v4", "low") as never,
        to: route("claude-code", null, null) as never,
        why: "pinned",
        frees: null,
        said: null,
        handed: null,
        caveats: [
          "pi is spent.",
          "claude-code gets the history with the next message.",
        ],
      },
      {
        kind: "compacted",
        summary: {
          kind: "said",
          words: "The shelf holds jam.",
          cut: { kind: "whole" },
        },
      },
      { kind: "compacted", summary: { kind: "unsaid" } },
    ];
    expect(rows.map((row) => decoded(row))).toEqual(
      rows.map((value) => ({ kind: "decoded", value })),
    );
    expect(
      [
        {
          kind: "switched",
          from: route("pi", null, null),
          to: route("pi", null, null),
        },
        { kind: "compacted" },
        { kind: "compacted", summary: { kind: "said", words: "x" } },
      ].map((row) => decoded(row).kind),
    ).toEqual(["refused", "refused", "refused"]);
  });
});

describe("a switch row", () => {
  const route = {
    program: "pi",
    credential: null,
    model: "deepseek-v4",
    modelShown: "DeepSeek V4",
    effort: "low",
  };

  test("says why it moved, when the route it left frees, the provider's own words, and what the new program was handed: in the note's words, or nothing when the program kept its conversation", () => {
    const switched = (fields: object) =>
      decoded({
        kind: "switched",
        from: route,
        to: route,
        caveats: ["Tend moved this conversation."],
        ...fields,
      }).kind;
    const handed =
      "Moved from Claude Code to Pi. Pi gets the handoff Claude Code wrote, not the whole history, with the next message.";
    expect([
      switched({
        why: "spent",
        frees: "2026-11-11T16:30:00.000Z",
        said: "You've hit your limit",
        handed,
      }),
      switched({ why: "pinned", frees: null, said: null, handed: null }),
      switched({ why: "moved", frees: null, said: null, handed: null }),
      switched({ why: "spent", frees: null, said: null, handed: { note: "" } }),
    ]).toEqual(["decoded", "decoded", "refused", "refused"]);
  });

  test("one written before it said why reads as saying nothing of why, when, the provider or a hand-off", () => {
    const before = {
      kind: "switched",
      from: route,
      to: route,
      caveats: ["pi is spent."],
    };
    expect(decoded(before)).toEqual({
      kind: "decoded",
      value: {
        ...before,
        why: null,
        frees: null,
        said: null,
        handed: null,
      } as never,
    });
  });
});

describe("going back to an earlier message", () => {
  test("is a row of its own that names the row the conversation went back before, by its number", () => {
    expect(decoded({ kind: "wentBack", before: 4 })).toEqual({
      kind: "decoded",
      value: { kind: "wentBack", before: 4 },
    });
    expect(
      [
        { kind: "wentBack" },
        { kind: "wentBack", before: -1 },
        { kind: "wentBack", before: "4" },
      ].map((row) => decoded(row).kind),
    ).toEqual(["refused", "refused", "refused"]);
  });
});
