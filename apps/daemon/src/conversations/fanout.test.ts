import { describe, expect, test } from "bun:test"

import { createFanout, REPLAY_MAX_BYTES, REPLAY_MAX_ITEMS, ReplayRefusal } from "./fanout"

const thrown = (run: () => void): unknown => {
  try { run() } catch (error) { return error }
  throw new Error("expected the call to throw")
}

describe("the replay fan-out", () => {
  test("a first subscriber replays more than a thousand buffered items whole and in order", () => {
    const fanout = createFanout<number>()
    for (let item = 0; item < 5_000; item += 1) expect(fanout.push(item)).toBeUndefined()
    const seen: number[] = []
    fanout.subscribe(item => seen.push(item))
    expect(seen).toEqual(Array.from({ length: 5_000 }, (_, index) => index))
  })

  test("the production budget is named: 100000 items and 64 MiB", () => {
    expect(REPLAY_MAX_ITEMS).toBe(100_000)
    expect(REPLAY_MAX_BYTES).toBe(64 * 1024 * 1024)
  })

  test("the item bound is exact: the bound is accepted, the next item refuses, and no partial transcript replays", () => {
    const fanout = createFanout<string>({ maxItems: 3 })
    expect(fanout.push("one")).toBeUndefined()
    expect(fanout.push("two")).toBeUndefined()
    expect(fanout.push("three")).toBeUndefined()
    const refusal = fanout.push("four")
    expect(refusal).toBeInstanceOf(ReplayRefusal)
    expect(refusal?.limit).toBe("items")
    expect(refusal?.message).toContain("3-item bound")
    expect(thrown(() => fanout.subscribe(() => {}))).toBe(refusal)
  })

  test("the byte bound is exact: the bound is accepted, the next item refuses, and no partial transcript replays", () => {
    const fanout = createFanout<string>({ maxBytes: 12 })
    expect(fanout.push("abcd")).toBeUndefined()
    expect(fanout.push("efgh")).toBeUndefined()
    const refusal = fanout.push("ijkl")
    expect(refusal).toBeInstanceOf(ReplayRefusal)
    expect(refusal?.limit).toBe("bytes")
    expect(refusal?.message).toContain("12-byte bound")
    expect(thrown(() => fanout.subscribe(() => {}))).toBe(refusal)
  })

  test("an item that does not serialise is a refusal, not an unbounded buffer", () => {
    const fanout = createFanout<unknown>()
    const refusal = fanout.push(1n)
    expect(refusal).toBeInstanceOf(ReplayRefusal)
    expect(refusal?.limit).toBe("serialisation")
    expect(thrown(() => fanout.subscribe(() => {}))).toBe(refusal)
  })

  test("the latched refusal stands after clear and is answered to every later subscriber", () => {
    const fanout = createFanout<number>({ maxItems: 1 })
    fanout.push(0)
    const refusal = fanout.push(1)
    fanout.clear()
    expect(fanout.push(2)).toBe(refusal)
    const seen: number[] = []
    expect(thrown(() => fanout.subscribe(item => seen.push(item)))).toBe(refusal)
    expect(seen).toEqual([])
  })

  test("live delivery after the first subscriber costs no weighing and is not bounded", () => {
    const fanout = createFanout<unknown>({ maxItems: 1, maxBytes: 100 })
    fanout.push("buffered")
    const seen: unknown[] = []
    fanout.subscribe(item => seen.push(item))
    expect(fanout.push(1n)).toBeUndefined()
    expect(fanout.push({ big: "x".repeat(10_000) })).toBeUndefined()
    expect(seen).toEqual(["buffered", 1n, { big: "x".repeat(10_000) }])
  })

  test("one listener's throw is isolated; the rest and the pusher go on", () => {
    const fanout = createFanout<number>()
    fanout.subscribe(() => { throw new Error("listener bug") })
    const seen: number[] = []
    fanout.subscribe(item => seen.push(item))
    expect(fanout.push(7)).toBeUndefined()
    fanout.push(8)
    expect(seen).toEqual([7, 8])
  })

  test("only the first subscriber drains the buffer; a later one sees live items alone", () => {
    const fanout = createFanout<number>()
    fanout.push(1)
    const first: number[] = []
    const second: number[] = []
    fanout.subscribe(item => first.push(item))
    fanout.subscribe(item => second.push(item))
    fanout.push(2)
    expect(first).toEqual([1, 2])
    expect(second).toEqual([2])
  })

  test("a disposer stops delivery and clear drops the buffer without refusing", () => {
    const fanout = createFanout<number>()
    const seen: number[] = []
    const dispose = fanout.subscribe(item => seen.push(item))
    fanout.push(1)
    dispose()
    fanout.push(2)
    expect(seen).toEqual([1])
    fanout.clear()
    expect(fanout.push(3)).toBeUndefined()
    const later: number[] = []
    fanout.subscribe(item => later.push(item))
    fanout.push(4)
    expect(later).toEqual([4])
  })
})
