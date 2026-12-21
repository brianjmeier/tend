import { describe, expect, test } from "bun:test";

import { completeMention, mentionQueryOf, mentionRowsOf } from "./mentions";

const TENDIES = [
  { id: "t-1", name: "Moss" },
  { id: "t-2", name: "Moss Tayberry" },
  { id: "t-3", name: "sage" },
  { id: "t-4", name: "rosemary" },
  { id: "t-5", name: "mossy" },
];

describe("the @ rows", () => {
  test("the query starts with @ at a word boundary and ends at the caret", () => {
    expect(mentionQueryOf("@", 1)).toEqual({ start: 0, query: "" });
    expect(mentionQueryOf("ask @mo", 7)).toEqual({ start: 4, query: "mo" });
    expect(mentionQueryOf("ask @MO and", 7)).toEqual({ start: 4, query: "MO" });
    expect(mentionQueryOf("mail me@example.com", 19)).toBeNull();
    expect(mentionQueryOf("ask@mo", 6)).toBeNull();
    expect(mentionQueryOf("ask @mos then", 6)).toBeNull();
    expect(mentionQueryOf("a\n@sa", 5)).toEqual({ start: 2, query: "sa" });
  });

  test("the query spans single spaces, including one just typed, up to the next mention or line break", () => {
    expect(mentionQueryOf("ask @Moss ", 10)).toEqual({
      start: 4,
      query: "Moss ",
    });
    expect(mentionQueryOf("@sage @New Moss Ta", 18)).toEqual({
      start: 6,
      query: "New Moss Ta",
    });
    expect(mentionQueryOf("@ Moss", 6)).toBeNull();
    expect(mentionQueryOf("@Moss  Ta", 9)).toBeNull();
    expect(mentionQueryOf("@Moss\nTa", 8)).toBeNull();
  });

  test("names that start with the query come first, then names that hold it, in any case; never the Tendy typing; at most eight", () => {
    const names = (query: string, own: string) =>
      mentionRowsOf(TENDIES, query, own).map((one) => one.name);
    expect(names("mo", "t-3")).toEqual(["Moss", "Moss Tayberry", "mossy"]);
    expect(names("MO", "t-1")).toEqual(["Moss Tayberry", "mossy"]);
    expect(names("s", "t-9")).toEqual([
      "sage",
      "Moss",
      "Moss Tayberry",
      "rosemary",
      "mossy",
    ]);
    expect(names("", "t-1")).toEqual([
      "Moss Tayberry",
      "sage",
      "rosemary",
      "mossy",
    ]);
    const many = Array.from({ length: 12 }, (_, at) => ({
      id: `t-x${at}`,
      name: `Fern ${at}`,
    }));
    expect(mentionRowsOf(many, "Fern", "t-none")).toHaveLength(8);
  });

  test("completing puts @name and a space where the query stood, the caret after it, a two-word name whole", () => {
    expect(
      completeMention(
        "ask @mo now",
        { start: 4, query: "mo" },
        "Moss Tayberry",
      ),
    ).toEqual({ draft: "ask @Moss Tayberry  now", caret: 19 });
    expect(completeMention("@s", { start: 0, query: "s" }, "sage")).toEqual({
      draft: "@sage ",
      caret: 6,
    });
  });
});
