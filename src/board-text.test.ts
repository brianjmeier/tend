import { describe, expect, test } from "bun:test"

import { wrapBoardText } from "./board-text"

describe("wrapBoardText", () => {
  test("keeps explicit breaks and blank lines, and splits a word wider than the box", () => {
    expect(wrapBoardText("alpha beta\ngamma", 35)).toEqual(["alpha", "beta", "gamma"])
    expect(wrapBoardText("alpha\n\nbeta", 100)).toEqual(["alpha", "", "beta"])
    expect(wrapBoardText("abcdefghijk", 35)).toEqual(["abcde", "fghij", "k"])
  })
})
