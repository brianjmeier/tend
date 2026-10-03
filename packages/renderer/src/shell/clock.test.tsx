
import "../../test-support/test-dom"

import { afterEach, describe, expect, test } from "bun:test"
import { act, cleanup, render } from "../../test-support/render"

import { ageOf } from "../../../kit/src/index"
import { ClockContext, makeMinuteClock, MINUTE_MS, useNow } from "./clock"
import { manualTimers } from "./manual-timers.test-support"

afterEach(cleanup)

const START = Date.parse("2026-09-09T12:00:00Z")

const fakeClock = () => {
  const timers = manualTimers({ startsAt: 0 })
  let stamp = START
  const clock = makeMinuteClock({ timers: timers.timers, read: () => stamp, period: MINUTE_MS })
  return {
    clock,
    pending: timers.pending,
    tick: async () => {
      stamp += MINUTE_MS
      await act(async () => {
        await timers.next()
      })
    },
  }
}

describe("the shell's minute clock", () => {
  test("one timer serves every listener, and each tick re-reads the stamp", async () => {
    const { clock, pending, tick } = fakeClock()
    expect(pending()).toEqual([])
    let first = 0
    let second = 0
    const drop = [clock.subscribe(() => (first += 1)), clock.subscribe(() => (second += 1))]
    expect(pending()).toEqual([MINUTE_MS])
    expect(clock.now()).toBe(START)

    await tick()
    expect([first, second]).toEqual([1, 1])
    expect(clock.now()).toBe(START + MINUTE_MS)
    expect(pending()).toEqual([MINUTE_MS])

    for (const stop of drop) stop()
    expect(pending()).toEqual([])
  })

  test("an idle board's age word moves: '2m' becomes '3m' with no other render", async () => {
    const { clock, tick } = fakeClock()
    const since = new Date(START - 2 * MINUTE_MS).toISOString()
    function Age() {
      return <span data-age="">{ageOf(since, useNow())}</span>
    }
    const view = render(
      <ClockContext.Provider value={clock}>
        <Age />
      </ClockContext.Provider>,
    )
    expect(view.container.querySelector("[data-age]")?.textContent).toBe("2m")
    await tick()
    expect(view.container.querySelector("[data-age]")?.textContent).toBe("3m")
  })
})
