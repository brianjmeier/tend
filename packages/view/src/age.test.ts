import { describe, expect, test } from "bun:test"

import { durationWords, lastedWords } from "./age"

describe("how long something took", () => {
  test("a stretch of work reads in whole seconds, then minutes and seconds, then hours and minutes", () => {
    expect([lastedWords(200), lastedWords(42_000), lastedWords(72_000), lastedWords(3_725_000)]).toEqual(["1s", "42s", "1m 12s", "1h 2m"])
  })

  test("a call reads in milliseconds, then tenths of a second, then minutes and seconds", () => {
    expect([durationWords(340), durationWords(1_500), durationWords(2_000), durationWords(72_900)]).toEqual(["340 ms", "1.5 s", "2 s", "1m 12s"])
  })
})
