import { describe, expect, test } from "bun:test";

import { decodeWith } from "./decode";
import {
  LadderName,
  ModelId,
  SettingId,
  SkillName,
  TendyId,
  idKind,
  passes,
} from "./ids";

describe("an id", () => {
  test("passes one grammar: 1 to 128 letters, digits, '.', '_', ':' or '-', starting with a letter or digit", () => {
    expect(TendyId.parse("t-quiet-heron")).toEqual({
      kind: "id",
      id: "t-quiet-heron" as TendyId,
    });
    expect(
      ["", "-lead", ".hidden", "has space", "a/b", "x".repeat(129)].map(
        (text) => TendyId.parse(text).kind,
      ),
    ).toEqual([
      "refused",
      "refused",
      "refused",
      "refused",
      "refused",
      "refused",
    ]);
    expect(TendyId.parse("x".repeat(128)).kind).toBe("id");
  });

  test("a refusal names the kind of id, the text and the grammar", () => {
    expect(TendyId.parse("a b")).toEqual({
      kind: "refused",
      refusal: {
        kind: "TendyId",
        text: "a b",
        grammar:
          "1 to 128 letters, digits, '.', '_', ':' or '-', starting with a letter or digit",
      },
    });
    expect(decodeWith(TendyId, "a b")).toEqual({
      kind: "refused",
      why: "value: not a TendyId: \"a b\" (1 to 128 letters, digits, '.', '_', ':' or '-', starting with a letter or digit)",
    });
    expect(decodeWith(TendyId, 7).kind).toBe("refused");
  });

  test("a model joins ids by a slash, as a program names it", () => {
    expect(ModelId.parse("anthropic/claude-sonnet").kind).toBe("id");
    expect(
      ["anthropic/", "/claude", "a//b"].map((text) => ModelId.parse(text).kind),
    ).toEqual(["refused", "refused", "refused"]);
    expect(TendyId.parse("anthropic/claude-sonnet").kind).toBe("refused");
  });

  test("a model's name may hold square brackets, as Claude Code writes a wider window", () => {
    expect(ModelId.parse("claude-sonnet-5-5[1m]")).toEqual({
      kind: "id",
      id: ModelId.spelled("claude-sonnet-5-5[1m]"),
    });
    expect(ModelId.parse("anthropic/claude-sonnet-5-5[1m]").kind).toBe("id");
    expect(
      ["[1m]", "a/[1m]", "a b[1m]"].map((text) => ModelId.parse(text).kind),
    ).toEqual(["refused", "refused", "refused"]);
    expect(TendyId.parse("Fern[1]").kind).toBe("refused");
  });

  test("a skill's name is one lowercase path segment", () => {
    expect(SkillName.parse("review-pr").kind).toBe("id");
    expect(
      ["Review", "a:b", "..", "a/b"].map((text) => SkillName.parse(text).kind),
    ).toEqual(["refused", "refused", "refused", "refused"]);
  });

  test("a setting holds room for a fence before the longest role id", () => {
    expect(SettingId.parse(`fence.${"r".repeat(128)}`).kind).toBe("id");
    expect(SettingId.parse(`fence.${"r".repeat(129)}`).kind).toBe("refused");
  });

  test("an id spelled in the source that breaks the grammar throws where it is spelled", () => {
    expect(TendyId.spelled("home")).toBe("home" as TendyId);
    expect(() => TendyId.spelled("no home")).toThrow("not a TendyId");
  });

  test("another module's id kind shares the grammar", () => {
    const ToolId = idKind<string & { readonly tool: true }>(
      "ToolId",
      "the id grammar",
      passes,
    );
    expect(ToolId.parse("pr").kind).toBe("id");
    expect(ToolId.parse("p r")).toEqual({
      kind: "refused",
      refusal: { kind: "ToolId", text: "p r", grammar: "the id grammar" },
    });
  });

  test("a fallback map's name may hold spaces between words", () => {
    expect(LadderName.parse("Meadow accounts")).toEqual({
      kind: "id",
      id: LadderName.spelled("Meadow accounts"),
    });
    expect(
      [
        " Meadow",
        "Meadow ",
        "Meadow  accounts",
        "Meadow .accounts",
        "work/map",
        "-work",
      ].map((text) => LadderName.parse(text).kind),
    ).toEqual([
      "refused",
      "refused",
      "refused",
      "refused",
      "refused",
      "refused",
    ]);
  });
});
