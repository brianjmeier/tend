import { expect, test } from "bun:test"

import { mapConcurrent } from "./map-concurrent"

test("results keep the order of their items while up to the bound are read at once", async () => {
  const pending: Array<() => void> = []
  let inFlight = 0
  let mostInFlight = 0
  const mapped = mapConcurrent([1, 2, 3, 4, 5], 2, async (item) => {
    inFlight += 1
    mostInFlight = Math.max(mostInFlight, inFlight)
    await new Promise<void>((resolve) => pending.push(resolve))
    inFlight -= 1
    return item * 10
  })
  while (pending.length > 0 || inFlight > 0) {
    await Promise.resolve()
    pending.pop()?.()
    await Promise.resolve()
  }
  expect(await mapped).toEqual([10, 20, 30, 40, 50])
  expect(mostInFlight).toBe(2)
})

test("a failed item rejects the whole map", async () => {
  await expect(mapConcurrent([1, 2, 3], 3, async (item) => {
    if (item === 2) throw new Error("unreadable")
    return item
  })).rejects.toThrow("unreadable")
})
