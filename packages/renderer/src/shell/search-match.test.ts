import { describe, expect, test } from "bun:test"

import { compareMatches, searchScorer } from "./search-match"

const rankOrder = (query: string, titles: readonly string[]): string[] => {
  const score = searchScorer(query)
  return titles
    .map((title) => ({ title, match: score(title) }))
    .filter((entry) => entry.match !== null)
    .sort((a, b) => compareMatches(a.match!, b.match!))
    .map((entry) => entry.title)
}

describe("a query word's match class", () => {
  test("a short word matches only at a word start: 'del' finds delete and Delegate…, never model", () => {
    const score = searchScorer("del")
    expect(score("model")).toBeNull()
    expect(score("delete")).not.toBeNull()
    expect(score("Delegate…")).not.toBeNull()
  })

  test("a word start outranks a mid-word hit: 'mole' ranks silver-mole above guacamole", () => {
    expect(rankOrder("mole", ["guacamole", "silver-mole"])).toEqual(["silver-mole", "guacamole"])
  })

  test("a camelCase hump starts a word", () => {
    expect(searchScorer("del")("useModelDelete")?.ranges).toEqual([[8, 11]])
  })

  test("one typo finds a word start only as a fallback", () => {
    const score = searchScorer("silvr")
    expect(score("silver-mole")?.ranges).toEqual([[0, 6]])
    expect(score("guacamole")).toBeNull()
    expect(score("silvr then silver-mole")?.ranges).toEqual([[0, 5]])
    expect(rankOrder("silvr", ["silver-mole", "silvr box"])).toEqual(["silvr box", "silver-mole"])
  })

  test("a number matches exactly, as the whole number or its prefix, never one digit off (R-714)", () => {
    const titles = ["#4459 docs(arch): blueprint", "#3455 a session", "#4455 feat(db): overview", "v14455 build", "#44550 later"]
    expect(rankOrder("4455", titles)).toEqual(["#4455 feat(db): overview", "#44550 later"])
    expect(rankOrder("#4455", titles)).toEqual(["#4455 feat(db): overview", "#44550 later"])
    expect(rankOrder("445", titles)).toEqual(["#4459 docs(arch): blueprint", "#4455 feat(db): overview", "#44550 later"])
    expect(searchScorer("4455")("PRs by @kcharvi", "Filter by author · 4456 PRs", ["kcharvi", "author"])).toBeNull()
  })

  test("a short word gets no typo fallback", () => {
    expect(searchScorer("slv")("silver-mole")).toBeNull()
  })

  test("a title match outranks the same match in metadata", () => {
    const score = searchScorer("mole")
    expect(compareMatches(score("silver-mole")!, score("Fix it", "silver-mole")!)).toBeLessThan(0)
  })

  test("the row ranks by its weakest word", () => {
    expect(rankOrder("silver mo", ["silver guacamole", "silver-mole notes"])).toEqual(["silver-mole notes"])
    expect(rankOrder("silver mole", ["silver guacamole", "silver-mole notes"])).toEqual(["silver-mole notes", "silver guacamole"])
  })
})

describe("matched ranges", () => {
  test("'sil mo' on silver-mole marks [0,3) and [7,9)", () => {
    expect(searchScorer("sil mo")("silver-mole")?.ranges).toEqual([[0, 3], [7, 9]])
  })

  test("ranges index the original title through accents and @", () => {
    expect(searchScorer("alan")("@Álan's notes")?.ranges).toEqual([[1, 5]])
  })

  test("a match only in metadata names the field and marks nothing in the title", () => {
    expect(searchScorer("status")("Fix it", "waiting on status")).toMatchObject({ ranges: [], fields: ["subtitle"] })
    expect(searchScorer("callsign")("Fix it", undefined, ["callsign-one"])).toMatchObject({ ranges: [], fields: ["keywords"] })
    expect(searchScorer("fix")("Fix it", "fix")).toMatchObject({ fields: [] })
  })
})

describe("titles with characters outside the basic plane", () => {
  test("an emoji before a word neither throws nor shifts the bold letters", () => {
    const match = searchScorer("x")("😀 Xylo")
    expect(match).toMatchObject({ ranges: [[3, 4]] })
  })
  test("every query letter typed against an emoji title answers without throwing", () => {
    for (const query of ["s", "sa", "saf", "x", ">", "#4", "zz"]) expect(() => searchScorer(query)("🐻 sandy-bear · 😀 x")).not.toThrow()
  })
})
