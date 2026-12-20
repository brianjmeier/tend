import { describe, expect, test } from "bun:test";

import {
  KEPT_BYTES,
  KEPT_HEAD_BYTES,
  WHOLE_BYTES,
  kept,
  trimmed,
} from "./caps";

describe("what a row keeps", () => {
  test("text within the preview size is kept whole", () => {
    const text = "x".repeat(KEPT_BYTES);
    expect(kept(text)).toEqual({ text, cut: { kind: "whole" }, whole: null });
  });

  test("longer text keeps its head and says how many bytes and lines were left out", () => {
    const line = `${"y".repeat(99)}\n`;
    const text = line.repeat(200);
    const made = kept(text);
    expect(made.text.length).toBeLessThanOrEqual(KEPT_HEAD_BYTES);
    expect(made.text.endsWith("y")).toBe(true);
    expect(made.cut).toEqual({
      kind: "cut",
      bytes: text.length - made.text.length,
      lines: 201 - made.text.split("\n").length,
      rest: { kind: "kept", bytes: text.length },
    });
    expect(made.whole).toBe(text);
  });

  test("the preview is the old 8 KiB, its head 4 KiB, and a head whose last line break comes early keeps the whole 4 KiB", () => {
    expect([KEPT_BYTES, KEPT_HEAD_BYTES]).toEqual([8192, 4096]);
    const early = `${"y".repeat(1000)}\n${"z".repeat(9000)}`;
    expect(kept(early).text).toBe(early.slice(0, 4096));
    const late = `${"y".repeat(3000)}\n${"z".repeat(9000)}`;
    expect(kept(late).text).toBe("y".repeat(3000));
  });

  test("a cut never splits a character", () => {
    const text = "é".repeat(KEPT_BYTES);
    const made = kept(text);
    expect(made.text).toBe("é".repeat(KEPT_HEAD_BYTES / 2));
    expect(made.cut).toEqual({
      kind: "cut",
      bytes: KEPT_BYTES * 2 - KEPT_HEAD_BYTES,
      lines: 0,
      rest: { kind: "kept", bytes: KEPT_BYTES * 2 },
    });
  });

  test("a text up to 16 MiB, the most the old daemon held of one conversation, is kept whole beside its row; one past it is cut for good and says so in words", () => {
    expect(WHOLE_BYTES).toBe(16 * 1024 * 1024);
    const within = "w".repeat(WHOLE_BYTES);
    const past = "w".repeat(WHOLE_BYTES + 1);
    const held = kept(within);
    expect([
      held.whole === within,
      held.cut.kind === "cut" ? held.cut.rest : null,
    ]).toEqual([true, { kind: "kept", bytes: WHOLE_BYTES }]);
    const lost = kept(past);
    expect([
      lost.whole,
      lost.cut.kind === "cut" ? lost.cut.rest : null,
    ]).toEqual([
      null,
      {
        kind: "lost",
        why: "it was 16 MiB and more, past the 16 MiB Tend keeps of one text, so the rest was not kept",
      },
    ]);
  });

  test("a tool's arguments keep long strings, deep values, long lists and many keys trimmed", () => {
    const deep = { a: { b: { c: { d: { e: 1 } } } } };
    const many = Object.fromEntries(
      Array.from({ length: 70 }, (_, n) => [`k${n}`, n]),
    );
    const made = trimmed({
      long: "z".repeat(600),
      deep,
      list: Array.from({ length: 40 }, (_, n) => n),
      many,
    });
    expect(made).toEqual({
      long: `${"z".repeat(512)}…`,
      deep: { a: { b: { c: "…" } } },
      list: Array.from({ length: 32 }, (_, n) => n),
      many: Object.fromEntries(
        Array.from({ length: 64 }, (_, n) => [`k${n}`, n]),
      ),
    });
  });
});
