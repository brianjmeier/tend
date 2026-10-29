import { expect, test } from "bun:test"

import type { Timers } from "../runtime/timers"
import { watchToolList } from "./tool-list-feed"

const feedOf = (answers: (() => Promise<string>)[]) => {
  const armed: { delayMs: number; run: () => void; cleared: boolean }[] = []
  const timers: Timers = {
    setTimeout: (run, delayMs) => {
      const timer = { delayMs, run, cleared: false }
      armed.push(timer)
      return timer
    },
    clearTimeout: (handle) => { (handle as { cleared: boolean }).cleared = true },
  }
  let inputs = "first"
  let changes = 0
  const reports: string[] = []
  const feed = watchToolList({
    readList: () => answers.shift()!(),
    inputs: () => inputs,
    changed: () => { changes += 1 },
    report: (message) => { reports.push(message) },
    timers,
  })
  const settle = () => new Promise<void>((resolve) => setTimeout(resolve, 0))
  const fire = async () => {
    const timer = armed.find((each) => !each.cleared)!
    timer.cleared = true
    timer.run()
    await settle()
  }
  return { feed, armed, reports, settle, fire, changes: () => changes, inputsAre: (next: string) => { inputs = next } }
}

const list = (text: string) => () => Promise.resolve(text)
const unreadable = () => Promise.reject(new Error("capability owner changed"))

test("a read that fails after a change keeps the change pending and retries on the timer; the list it then reads announces", async () => {
  const f = feedOf([list("a"), unreadable, list("b")])
  await f.settle()
  f.inputsAre("second")
  f.feed.poke()
  await f.settle()
  expect(f.changes()).toBe(1)
  expect(f.feed.revision()).toBe("a")
  expect(f.reports).toHaveLength(1)
  expect(f.armed.filter((each) => !each.cleared)).toHaveLength(1)
  await f.fire()
  expect(f.changes()).toBe(2)
  expect(f.feed.revision()).toBe("b")
  expect(f.armed.filter((each) => !each.cleared)).toEqual([])
})

test("a first read that fails retries with a growing, capped delay, and the first list it reads announces", async () => {
  const f = feedOf([unreadable, unreadable, unreadable, list("b")])
  await f.settle()
  await f.fire()
  await f.fire()
  expect(f.changes()).toBe(0)
  await f.fire()
  expect(f.changes()).toBe(1)
  const delays = f.armed.map((each) => each.delayMs)
  expect(delays).toHaveLength(3)
  expect(delays[1]!).toBeGreaterThan(delays[0]!)
  expect(delays[2]!).toBeGreaterThan(delays[1]!)
  expect(f.reports).toHaveLength(1)
})

test("the first list read announces its revision, and an unchanged list after it announces nothing and arms nothing", async () => {
  const f = feedOf([list("a"), list("a")])
  expect(f.feed.revision()).toBeUndefined()
  await f.settle()
  expect(f.changes()).toBe(1)
  expect(f.feed.revision()).toBe("a")
  f.inputsAre("second")
  f.feed.poke()
  await f.settle()
  expect(f.changes()).toBe(1)
  expect(f.armed).toEqual([])
})

test("stop clears a pending retry", async () => {
  const f = feedOf([unreadable])
  await f.settle()
  f.feed.stop()
  expect(f.armed.every((each) => each.cleared)).toBe(true)
})
