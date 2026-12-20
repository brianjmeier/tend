import { describe, expect, test } from "bun:test";

import {
  KIT_NUMBERED,
  signatureProblems,
  type Gone,
  type Signed,
} from "./signature";

const recorded: Signed = [
  ["word", 1],
  ["glyph", 1],
  ["does", 1],
];

const checked = (
  now: readonly string[],
  signed: Signed,
  version: number,
  gone: Gone,
) =>
  signatureProblems(
    [
      {
        name: "Press",
        folder: "press",
        signed,
        gone,
        now,
        shapes: [],
        shapesNow: [],
      },
    ],
    version,
    KIT_NUMBERED,
  );

describe("a part's props, held against its signature record", () => {
  test("the same props in the same order pass", () => {
    expect(checked(["word", "glyph", "does"], recorded, 1, [])).toEqual([]);
  });

  test("a prop removed fails", () => {
    expect(checked(["word", "does"], recorded, 1, []).join("\n")).toContain(
      'Press: "glyph" was removed',
    );
  });

  test("the last prop removed fails", () => {
    expect(checked(["word", "glyph"], recorded, 1, []).join("\n")).toContain(
      'Press: "does" was removed',
    );
  });

  test("props reordered fail", () => {
    expect(
      checked(["glyph", "word", "does"], recorded, 1, []).join("\n"),
    ).toContain('Press: "glyph" moved');
  });

  test("a prop put in before the end fails", () => {
    expect(
      checked(["word", "tone", "glyph", "does"], recorded, 1, []).join("\n"),
    ).toContain('Press: "tone" was put in before the end');
  });

  test("a prop appended and not yet recorded fails, and says to record it and raise the kit version", () => {
    const said = checked(
      ["word", "glyph", "does", "tone"],
      recorded,
      1,
      [],
    ).join("\n");
    expect(said).toContain('Press grew "tone"');
    expect(said).toContain('["tone", 2]');
    expect(said).toContain("parts/press/press.signature.ts");
    expect(said).toContain(
      "raise KIT_VERSION in packages/kit/src/version.ts to 2",
    );
  });

  test("a prop appended, recorded, and the kit version raised passes", () => {
    expect(
      checked(
        ["word", "glyph", "does", "tone"],
        [...recorded, ["tone", 2]],
        2,
        [],
      ),
    ).toEqual([]);
  });

  test("a prop recorded at a version the kit has not reached fails", () => {
    expect(
      checked(
        ["word", "glyph", "does", "tone"],
        [...recorded, ["tone", 2]],
        1,
        [],
      ).join("\n"),
    ).toContain("raise KIT_VERSION in packages/kit/src/version.ts to 2");
  });

  test("a prop recorded at an earlier version than the one before it fails", () => {
    const signed: Signed = [
      ["word", 2],
      ["glyph", 1],
    ];
    expect(checked(["word", "glyph"], signed, 2, []).join("\n")).toContain(
      'Press: "glyph" is recorded at 1, after a prop recorded at 2',
    );
  });

  test("a kit version no prop arrived in fails", () => {
    expect(
      checked(["word", "glyph", "does"], recorded, 2, []).join("\n"),
    ).toContain("KIT_VERSION is 2, but no prop arrived in it");
  });

  test("a prop recorded as gone may leave, and the version it left in counts as the latest", () => {
    expect(checked(["word", "does"], recorded, 2, [["glyph", 1, 2]])).toEqual(
      [],
    );
  });

  test("a prop recorded as gone that is still there fails", () => {
    expect(
      checked(["word", "glyph", "does"], recorded, 2, [["glyph", 1, 2]]).join(
        "\n",
      ),
    ).toContain(
      'Press: "glyph" is recorded as gone at 2, but it is still there',
    );
  });

  test("a prop recorded as gone at a version the kit has not reached fails", () => {
    expect(
      checked(["word", "does"], recorded, 1, [["glyph", 1, 2]]).join("\n"),
    ).toContain(
      'Press: "glyph" is recorded as gone at 2, so raise KIT_VERSION in packages/kit/src/version.ts to 2',
    );
  });

  test("a name recorded as gone that was never signed fails, and does not count toward the latest version", () => {
    expect(
      checked(["word", "glyph", "does"], recorded, 2, [["nope", 1, 2]]),
    ).toEqual([
      'Press: "nope" is recorded as gone at 2, but it was never signed: take it out of the gone record',
      "KIT_VERSION is 2, but no prop arrived in it; it rises only when a signature grows.",
    ]);
  });

  test("a prop recorded as gone with a since other than its signed one fails", () => {
    expect(checked(["word", "does"], recorded, 2, [["glyph", 0, 2]])).toEqual([
      'Press: "glyph" is recorded as gone at 2, arriving at 0, but it was signed at 1: a gone prop keeps the version it arrived in',
    ]);
  });

  test("a prop recorded as gone in the version it arrived in fails", () => {
    expect(
      checked(["word", "does"], recorded, 1, [["glyph", 1, 1]]).join("\n"),
    ).toContain(
      'Press: "glyph" is recorded as gone at 1, the version it arrived in',
    );
  });
});
