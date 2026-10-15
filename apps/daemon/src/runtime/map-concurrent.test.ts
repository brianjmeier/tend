import { expect, test } from "bun:test"

import { mapConcurrent } from "./map-concurrent"

test("results keep the order of their items while up to the bound are read at once and later items finish first", async () => {
  let inFlight = 0
  let mostInFlight = 0
  const finished: number[] = []
  const mapped = await mapConcurrent([1, 2, 3, 4, 5], 2, async (item) => {
    inFlight += 1
    mostInFlight = Math.max(mostInFlight, inFlight)
    for (let turn = 0; turn < 6 - item; turn += 1) await Promise.resolve()
    inFlight -= 1
    finished.push(item)
    return item * 10
  })
  expect(mapped).toEqual([10, 20, 30, 40, 50])
  expect(finished).not.toEqual([1, 2, 3, 4, 5])
  expect(mostInFlight).toBe(2)
})

test("a failed item rejects the whole map and no further item is started", async () => {
  const started: number[] = []
  await expect(mapConcurrent([1, 2, 3, 4], 1, async (item) => {
    started.push(item)
    if (item === 2) throw new Error("unreadable")
    return item
  })).rejects.toThrow("unreadable")
  expect(started).toEqual([1, 2])
})
