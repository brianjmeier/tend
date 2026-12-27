import { describe, expect, test } from "bun:test";

import {
  compareMatches,
  exactIdentity,
  labelParts,
  searchScorer,
} from "./search-match";

const rankOrder = (query: string, titles: readonly string[]): string[] => {
  const score = searchScorer(query);
  return titles
    .map((title) => ({ title, match: score(title, "", []) }))
    .flatMap(({ title, match }) => (match === null ? [] : [{ title, match }]))
    .sort((a, b) => compareMatches(a.match, b.match))
    .map(({ title }) => title);
};

describe("a query word's match class", () => {
  test("a short word matches only at a word start: 'del' finds delete and Delegate…, never model", () => {
    const score = searchScorer("del");
    expect(score("model", "", [])).toBeNull();
    expect(score("delete", "", [])).not.toBeNull();
    expect(score("Delegate…", "", [])).not.toBeNull();
  });

  test("a word start outranks a mid-word hit: 'mole' ranks silver-mole above guacamole", () => {
    expect(rankOrder("mole", ["guacamole", "silver-mole"])).toEqual([
      "silver-mole",
      "guacamole",
    ]);
  });

  test("a camelCase hump starts a word", () => {
    expect(searchScorer("del")("useModelDelete", "", [])).not.toBeNull();
  });

  test("one typo finds a word start only as a fallback", () => {
    const score = searchScorer("silvr");
    expect(score("silver-mole", "", [])).not.toBeNull();
    expect(score("guacamole", "", [])).toBeNull();
    expect(rankOrder("silvr", ["silver-mole", "silvr box"])).toEqual([
      "silvr box",
      "silver-mole",
    ]);
  });

  test("a number matches exactly, as the whole number or its prefix, never one digit off (R-714)", () => {
    const titles = [
      "#4459 docs(arch): blueprint",
      "#3455 a session",
      "#4455 feat(db): overview",
      "v14455 build",
      "#44550 later",
    ];
    expect(rankOrder("4455", titles)).toEqual([
      "#4455 feat(db): overview",
      "#44550 later",
    ]);
    expect(rankOrder("#4455", titles)).toEqual([
      "#4455 feat(db): overview",
      "#44550 later",
    ]);
    expect(rankOrder("445", titles)).toEqual([
      "#4459 docs(arch): blueprint",
      "#4455 feat(db): overview",
      "#44550 later",
    ]);
    expect(
      searchScorer("4455")("PRs by @fern-lark", "Filter by author · 4456 PRs", [
        "fern-lark",
        "author",
      ]),
    ).toBeNull();
  });

  test("a short word gets no typo fallback", () => {
    expect(searchScorer("slv")("silver-mole", "", [])).toBeNull();
  });

  test("a title match outranks the same match in metadata", () => {
    const score = searchScorer("mole");
    expect(
      compareMatches(
        score("silver-mole", "", [])!,
        score("Fix it", "silver-mole", [])!,
      ),
    ).toBeLessThan(0);
  });

  test("the row ranks by its weakest word", () => {
    expect(
      rankOrder("silver mo", ["silver guacamole", "silver-mole notes"]),
    ).toEqual(["silver-mole notes"]);
    expect(
      rankOrder("silver mole", ["silver guacamole", "silver-mole notes"]),
    ).toEqual(["silver-mole notes", "silver guacamole"]);
  });

  test("accents and @ are read through", () => {
    expect(searchScorer("alan")("@Álan's notes", "", [])).not.toBeNull();
  });

  test("a match only in the subtitle or the keywords still finds the row", () => {
    expect(
      searchScorer("status")("Fix it", "waiting on status", []),
    ).not.toBeNull();
    expect(
      searchScorer("callsign")("Fix it", "", ["callsign-one"]),
    ).not.toBeNull();
  });
});

describe("matched ranges", () => {
  test("a capital starts a word after a lowercase letter but not after a digit", () => {
    expect(searchScorer("bc 12 e")("aBc_12-dEf", "", [])).toEqual({
      rank: 4,
      score: 12,
      ranges: [
        [1, 3],
        [4, 6],
        [8, 9],
      ],
    });
    expect(searchScorer("bc")("a1Bc", "", [])).toBeNull();
  });

  test("adjacent rows use their own subtitle even when some repeat", () => {
    const score = searchScorer("note");
    expect(score("one", "Notes", [])?.ranges).toEqual([]);
    expect(score("Note keeper", "Notes", [])?.ranges).toEqual([[0, 4]]);
    expect(score("three", "Tasks", [])).toBeNull();
    expect(score("four", "Notes", [])?.ranges).toEqual([]);
  });

  test("removed punctuation counts towards the original title offsets", () => {
    const score = searchScorer("cd");
    for (const removed of ["@", "#", "^", "`", "·"]) {
      expect(score(`ab${removed}Cd`, "", [])?.ranges).toEqual([[3, 5]]);
      expect(score(`ab${removed}cd`, "", [])).toBeNull();
    }
  });

  test("'sil mo' on silver-mole marks [0,3) and [7,9)", () => {
    expect(searchScorer("sil mo")("silver-mole", "", [])?.ranges).toEqual([
      [0, 3],
      [7, 9],
    ]);
  });

  test("ranges index the original title through accents and @", () => {
    expect(searchScorer("alan")("@Álan's notes", "", [])?.ranges).toEqual([
      [1, 5],
    ]);
  });

  test("a match only in metadata marks nothing in the title", () => {
    expect(
      searchScorer("status")("Fix it", "waiting on status", [])?.ranges,
    ).toEqual([]);
    expect(
      searchScorer("callsign")("Fix it", "", ["callsign-one"])?.ranges,
    ).toEqual([]);
  });

  test("a typo's range covers the word it was taken for", () => {
    expect(searchScorer("silvr")("big silver-mole", "", [])?.ranges).toEqual([
      [4, 10],
    ]);
  });

  test("a label is cut into the letters that matched and those that did not", () => {
    expect(
      labelParts(
        "Assess Deadline",
        searchScorer("assess dead")("Assess Deadline", "", [])!.ranges,
      ),
    ).toEqual([
      { text: "Assess", matched: true },
      { text: " ", matched: false },
      { text: "Dead", matched: true },
      { text: "line", matched: false },
    ]);
  });
});

describe("titles with characters outside the basic plane", () => {
  test("an emoji before a word still lets the word start match", () => {
    expect(searchScorer("xy")("😀 Xylo", "", [])).not.toBeNull();
  });

  test("an emoji before a word neither throws nor shifts the bold letters", () => {
    expect(searchScorer("x")("😀 Xylo", "", [])).toMatchObject({
      ranges: [[3, 4]],
    });
  });

  test("every query letter typed against an emoji title answers without throwing", () => {
    ["s", "sa", "saf", "x", ">", "#4", "zz"].forEach((query) =>
      expect(() =>
        searchScorer(query)("🐻 sandy-bear · 😀 x", "", []),
      ).not.toThrow(),
    );
  });
});

describe("an exact identity", () => {
  test("is a query that spells one of the names whole, case and accents aside", () => {
    const named = exactIdentity("Tawny-Puma");
    expect(named(["Spec RBAC", "tawny-puma"])).toBe(true);
    expect(named(["tawny-pumas"])).toBe(false);
    expect(exactIdentity(" ")(["", " "])).toBe(false);
  });
});
