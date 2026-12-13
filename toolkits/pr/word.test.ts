import { describe, expect, test } from "bun:test"
import type { Garden } from "tend/testing"

import { problemsIn } from "../../packages/kit/src/check"
import { answer, detailOf, head, pull, TEND, type Pull } from "../github/fixtures"
import { planted } from "./fixtures"
import { WATCH_LOOK_MS } from "./watch"

const holding = async (): Promise<Garden> => {
  const g = planted("t0ken")
  await g.wear("fixer").call("pr.take", { owner: "o", repo: "r", number: 1 })
  return g
}

const looked = async (g: Garden, shown: Pull): Promise<void> => {
  answer(g.world.http, detailOf(shown, { login: TEND }))
  await g.advance(WATCH_LOOK_MS)
  await g.acted()
}

describe("a pull request's number says where it stands, wherever it is written", () => {
  test("#1 in a message, once the watch has read it, is a chip of the first thing it waits on, and its card draws in the kit", async () => {
    const g = await holding()
    await looked(g, pull(1, 1))
    const { found } = await g.liveWords(g.home, ["Moss says #1 is close."])
    expect(found.map((one) => [one.said, one.chip])).toEqual([["#1", { words: "ready to merge", tone: "waits" }]])
    expect(found[0]?.card).toContain(`o/r#1 · ${pull(1, 1).headRefName} at ${head(1, 1).slice(0, 7)} · read just now`)
    expect(problemsIn(found[0]?.card ?? "")).toEqual([])
    expect(found[0]?.card).toContain('stages = Stack("row", [Badge("out of draft", "good"), Badge("checks pass", "good"), Badge("reviewed", "good"), Badge("queue: ready to merge", "waits")])')
  })

  test("the pull request's GitHub link is the same chip as its number", async () => {
    const g = await holding()
    await looked(g, pull(1, 1))
    const { found } = await g.liveWords(g.home, ["see https://github.com/o/r/pull/1"])
    expect(found.map((one) => [one.said, one.chip.words])).toEqual([["https://github.com/o/r/pull/1", "ready to merge"]])
  })

  test("a number no Tendy holds, a number in a word, and one not yet read stay as written", async () => {
    const g = await holding()
    const unread = await g.liveWords(g.home, ["#1 before its first look"])
    await looked(g, pull(1, 1))
    const { found } = await g.liveWords(g.home, ["#9 and abc#1 and issue/#1"])
    expect([unread.found, found]).toEqual([[], []])
  })

  test("a pull request says where it stands only in the garden that holds it: a sibling's garden shows its number as written", async () => {
    const g = planted("t0ken")
    const fixer = g.wear("fixer")
    const sibling = g.wear("fixer")
    await fixer.call("pr.take", { owner: "o", repo: "r", number: 1 })
    await looked(g, pull(1, 1))
    if (fixer.caller.who.kind !== "tendy" || sibling.caller.who.kind !== "tendy") throw new Error("the Fixers are not Tendies")
    const own = await g.liveWords(fixer.caller.who.tendy, ["#1"])
    const beside = await g.liveWords(sibling.caller.who.tendy, ["#1"])
    expect([own.found.map((one) => one.said), beside]).toEqual([["#1"], { found: [], plain: ["#1"] }])
  })
})
