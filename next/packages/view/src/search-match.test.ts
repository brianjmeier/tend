import { describe, expect, test } from "bun:test"

import { compareMatches, exactIdentity, searchScorer } from "./search-match"

const rankOrder = (query: string, titles: readonly string[]): string[] => {
  const score = searchScorer(query)
  return titles
    .map((title) => ({ title, match: score(title, "", []) }))
    .flatMap(({ title, match }) => (match === null ? [] : [{ title, match }]))
    .sort((a, b) => compareMatches(a.match, b.match))
    .map(({ title }) => title)
}

describe("a query word's match class", () => {
  test("a short word matches only at a word start: 'del' finds delete and Delegate…, never model", () => {
    const score = searchScorer("del")
    expect(score("model", "", [])).toBeNull()
    expect(score("delete", "", [])).not.toBeNull()
    expect(score("Delegate…", "", [])).not.toBeNull()
  })

  test("a word start outranks a mid-word hit: 'mole' ranks silver-mole above guacamole", () => {
    expect(rankOrder("mole", ["guacamole", "silver-mole"])).toEqual(["silver-mole", "guacamole"])
  })

  test("a camelCase hump starts a word", () => {
    expect(searchScorer("del")("useModelDelete", "", [])).not.toBeNull()
  })

  test("one typo finds a word start only as a fallback", () => {
    const score = searchScorer("silvr")
    expect(score("silver-mole", "", [])).not.toBeNull()
    expect(score("guacamole", "", [])).toBeNull()
    expect(rankOrder("silvr", ["silver-mole", "silvr box"])).toEqual(["silvr box", "silver-mole"])
  })

  test("a short word gets no typo fallback", () => {
    expect(searchScorer("slv")("silver-mole", "", [])).toBeNull()
  })

  test("a title match outranks the same match in metadata", () => {
    const score = searchScorer("mole")
    expect(compareMatches(score("silver-mole", "", [])!, score("Fix it", "silver-mole", [])!)).toBeLessThan(0)
  })

  test("the row ranks by its weakest word", () => {
    expect(rankOrder("silver mo", ["silver guacamole", "silver-mole notes"])).toEqual(["silver-mole notes"])
    expect(rankOrder("silver mole", ["silver guacamole", "silver-mole notes"])).toEqual(["silver-mole notes", "silver guacamole"])
  })

  test("accents and @ are read through", () => {
    expect(searchScorer("alan")("@Álan's notes", "", [])).not.toBeNull()
  })

  test("a match only in the subtitle or the keywords still finds the row", () => {
    expect(searchScorer("status")("Fix it", "waiting on status", [])).not.toBeNull()
    expect(searchScorer("callsign")("Fix it", "", ["callsign-one"])).not.toBeNull()
  })
})

describe("titles with characters outside the basic plane", () => {
  test("an emoji before a word still lets the word start match", () => {
    expect(searchScorer("xy")("😀 Xylo", "", [])).not.toBeNull()
  })

  test("every query letter typed against an emoji title answers without throwing", () => {
    ;["s", "sa", "saf", "x", ">", "#4", "zz"].forEach((query) => expect(() => searchScorer(query)("🐻 sandy-bear · 😀 x", "", [])).not.toThrow())
  })
})

describe("an exact identity", () => {
  test("is a query that spells one of the names whole, case and accents aside", () => {
    const named = exactIdentity("Tawny-Puma")
    expect(named(["Spec RBAC", "tawny-puma"])).toBe(true)
    expect(named(["tawny-pumas"])).toBe(false)
    expect(exactIdentity(" ")(["", " "])).toBe(false)
  })
})
