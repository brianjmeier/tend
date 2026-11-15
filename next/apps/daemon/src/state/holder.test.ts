import { describe, expect, test } from "bun:test"

import { fakeWorld, FAKE_START } from "../../../../packages/world/src/fake"
import { holderLine, holderOf, holderWords } from "./holder"
import { openWriter } from "./index"

describe("the state's holder, as the lock records it", () => {
  test("a second open reads the holder's process and words back from the lock, as the first recorded them", async () => {
    const { world } = fakeWorld(FAKE_START)
    const first = await openWriter(world, "/under/state", holderLine({ pid: 4242, words: "the tend daemon with pid 4242" }), [])
    expect(first.kind).toBe("opened")
    const second = await openWriter(world, "/under/state", holderLine({ pid: 4343, words: "the tend daemon with pid 4343" }), [])
    if (second.kind !== "held") throw new Error(second.kind)
    expect([holderOf(second.holder), holderWords(second.holder)]).toEqual([{ pid: 4242, words: "the tend daemon with pid 4242" }, "the tend daemon with pid 4242"])
  })

  test("a holder recorded in words alone names no process, and its words are read as they are", () => {
    expect([holderOf("the tend daemon with pid 4242"), holderWords("the tend daemon with pid 4242")]).toEqual([null, "the tend daemon with pid 4242"])
    expect(holderOf(JSON.stringify({ pid: -1, words: "a negative process" }))).toBeNull()
  })
})
