import { describe, expect, test } from "bun:test"

import { testClock } from "../../../../packages/protocol/src/test-clock"
import { FIRST_PASS_STAGGER_MS, staggerFirstPasses } from "./first-passes"

const queue = () => {
  const clock = testClock({ startsAt: 0 })
  const passes = staggerFirstPasses(clock.timers)
  const admitted: string[] = []
  const releases = new Map<string, () => void>()
  const take = (name: string, signal = new AbortController().signal) => {
    passes.turn(signal, (release) => {
      admitted.push(name)
      releases.set(name, release)
    })
  }
  return { clock, admitted, take, release: (name: string) => releases.get(name)!() }
}

describe("staggered first passes", () => {
  test("the first pass starts at once; the next starts only when it ends", async () => {
    const { admitted, take, release } = queue()
    take("pr-station")
    take("linear")
    expect(admitted).toEqual(["pr-station"])
    release("pr-station")
    await Promise.resolve()
    await Promise.resolve()
    expect(admitted).toEqual(["pr-station", "linear"])
  })

  test("a first pass that runs past the stagger lets the next one start", async () => {
    const { clock, admitted, take } = queue()
    take("pr-station")
    take("linear")
    await clock.advance(FIRST_PASS_STAGGER_MS - 1)
    expect(admitted).toEqual(["pr-station"])
    await clock.advance(1)
    expect(admitted).toEqual(["pr-station", "linear"])
  })

  test("a station stopped while it waits gives its turn to the next", async () => {
    const { admitted, take, release } = queue()
    const stopped = new AbortController()
    take("pr-station")
    take("linear", stopped.signal)
    take("upkeep")
    stopped.abort()
    release("pr-station")
    for (let turn = 0; turn < 6; turn += 1) await Promise.resolve()
    expect(admitted).toEqual(["pr-station", "upkeep"])
  })

  test("a station stopped mid-pass releases its turn", async () => {
    const { admitted, take } = queue()
    const stopped = new AbortController()
    take("pr-station", stopped.signal)
    take("linear")
    stopped.abort()
    for (let turn = 0; turn < 3; turn += 1) await Promise.resolve()
    expect(admitted).toEqual(["pr-station", "linear"])
  })
})
