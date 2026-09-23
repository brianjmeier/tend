/**
 * The manual clock the kit's tests step: what it runs, in what order, at
 * what stamp — the contract every test that stands it over a tree relies
 * on.
 */

import { describe, expect, test } from "bun:test"

import { manualClock } from "./manual-timers"

describe("a manual clock", () => {
  test("runs what comes due within an advance, soonest first, each at its own stamp, and nothing armed beyond it", () => {
    const clock = manualClock()
    const ran: string[] = []
    clock.timers.setTimeout(() => ran.push(`late@${clock.now()}`), 300)
    clock.timers.setTimeout(() => ran.push(`soon@${clock.now()}`), 100)
    clock.timers.setTimeout(() => ran.push(`never@${clock.now()}`), 1_000)
    expect(clock.pending()).toEqual([100, 300, 1_000])
    clock.advance(300)
    expect(ran).toEqual(["soon@100", "late@300"])
    expect(clock.now()).toBe(300)
    expect(clock.pending()).toEqual([700])
  })

  test("a callback that arms the next timer sees it run in the same window when it is due", () => {
    const clock = manualClock()
    const ran: number[] = []
    clock.timers.setTimeout(() => {
      ran.push(clock.now())
      clock.timers.setTimeout(() => ran.push(clock.now()), 50)
    }, 100)
    clock.advance(149)
    expect(ran).toEqual([100])
    clock.advance(1)
    expect(ran).toEqual([100, 150])
  })

  test("a cleared timer never runs, and a zero delay runs on the next advance", () => {
    const clock = manualClock()
    const ran: string[] = []
    const handle = clock.timers.setTimeout(() => ran.push("cleared"), 10)
    clock.timers.clearTimeout(handle)
    clock.timers.setTimeout(() => ran.push("at once"), 0)
    clock.advance(0)
    expect(ran).toEqual(["at once"])
    expect(clock.pending()).toEqual([])
  })
})
