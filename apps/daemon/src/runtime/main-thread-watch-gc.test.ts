import { expect, test } from "bun:test"

import { NOT_SAMPLED, type MainThreadSampler } from "./cpu-sample"
import { heapBytesOf } from "./heap-bytes"
import { mainThreadCpuMs } from "./main-thread-cpu"
import { watchMainThread } from "./main-thread-watch"
import type { Clock } from "./timers"

const MB = 1_000_000
const HOUR_MS = 3_600_000

const fakeClock = () => {
  let now = 0
  let beat: (() => void) | null = null
  const clock: Clock = {
    now: () => now,
    setTimeout: (callback) => { beat = callback; return callback },
    clearTimeout: () => { beat = null },
  }
  return {
    clock,
    hold: (ms: number) => { now += ms },
    armed: () => beat !== null,
    fire: (ms: number) => {
      now += ms
      const pending = beat
      beat = null
      pending?.()
    },
  }
}

const UNREADABLE_HEAP = "[tend] the heap size could not be read; blocked-beat lines leave out what garbage collection freed until it can be."
const UNREADABLE_CPU = "[tend] the main thread's CPU time could not be read; the busy-minute line is left out until it can be."

const framed: MainThreadSampler = { ...NOT_SAMPLED, sampling: () => true, hottestFrames: () => [{ frame: "parse (state.ts:9)", samples: 4 }] }

test("a block during which the heap dropped by 300 MB names what garbage collection freed between the beats around it", () => {
  const { clock, fire, hold } = fakeClock()
  let heap = 900 * MB
  const warnings: string[] = []
  const watch = watchMainThread({ clock, warn: (line) => warnings.push(line), sampler: NOT_SAMPLED, heapBytes: () => heap, nextTurn: async () => {}, cpuMs: () => 0 })
  fire(250)
  watch.holding("a handoff file parse", () => { hold(94); heap = 600 * MB })
  fire(1_237)
  watch.stop()
  expect(warnings).toEqual(["[tend] the main thread was blocked for 1081 ms while a handoff file parse (94 ms) ran; no frame was sampled; garbage collection freed 300 MB meanwhile."])
})

test("a beat whose heap read fails keeps beating, reports the block with its holders and frames but no freed note, and compares the next beat with the last known heap", () => {
  const { clock, fire, hold, armed } = fakeClock()
  let heap: number | null = 900 * MB
  const warnings: string[] = []
  const watch = watchMainThread({ clock, warn: (line) => warnings.push(line), sampler: framed, heapBytes: () => heap, nextTurn: async () => {}, cpuMs: () => 0 })
  fire(250)
  watch.holding("a handoff file parse", () => { hold(400); heap = null })
  expect(() => { fire(250) }).not.toThrow()
  expect(armed()).toBe(true)
  watch.holding("a handoff file parse", () => { hold(400); heap = 600 * MB })
  fire(250)
  watch.stop()
  expect(warnings).toEqual([
    UNREADABLE_HEAP,
    "[tend] the main thread was blocked for 400 ms while a handoff file parse (400 ms) ran; the hottest frames were parse (state.ts:9) ×4.",
    "[tend] the main thread was blocked for 400 ms while a handoff file parse (400 ms) ran; the hottest frames were parse (state.ts:9) ×4; garbage collection freed 300 MB meanwhile.",
  ])
})

test("a heap read that keeps failing warns once, and again only after an hour", () => {
  const { clock, fire } = fakeClock()
  const warnings: string[] = []
  const watch = watchMainThread({ clock, warn: (line) => warnings.push(line), sampler: NOT_SAMPLED, heapBytes: () => null, nextTurn: async () => {}, cpuMs: () => 0 })
  fire(250)
  fire(250)
  expect(warnings).toEqual([UNREADABLE_HEAP])
  for (let beat = 0; beat < HOUR_MS / 250 - 3; beat += 1) fire(250)
  expect(warnings).toEqual([UNREADABLE_HEAP])
  fire(250)
  expect(warnings.filter((line) => line === UNREADABLE_HEAP)).toHaveLength(2)
  watch.stop()
})

test("a minute whose CPU read fails leaves out the busy line, keeps beating, and warns once an hour", () => {
  const { clock, fire, armed } = fakeClock()
  let cpu: number | null = 0
  const warnings: string[] = []
  const watch = watchMainThread({ clock, warn: (line) => warnings.push(line), sampler: NOT_SAMPLED, heapBytes: () => 0, nextTurn: async () => {}, cpuMs: () => cpu })
  cpu = null
  for (let beat = 0; beat < 240; beat += 1) fire(250)
  expect(armed()).toBe(true)
  cpu = 60_000
  for (let beat = 0; beat < 240; beat += 1) fire(250)
  cpu = 120_000
  for (let beat = 0; beat < 240; beat += 1) fire(250)
  watch.stop()
  expect(warnings).toEqual([UNREADABLE_CPU, "[tend] the main thread was busy 100% of the last 60 s; no named call held it. No call ran; no frame was sampled."])
})

test("a block during which the process's used heap dropped by 300 MB names what garbage collection freed", () => {
  const { clock, fire, hold } = fakeClock()
  let heapUsed = 900 * MB
  const warnings: string[] = []
  const watch = watchMainThread({ clock, warn: (line) => warnings.push(line), sampler: NOT_SAMPLED, heapBytes: heapBytesOf({ memoryUsage: () => ({ heapUsed }) }), nextTurn: async () => {}, cpuMs: () => 0 })
  fire(250)
  watch.holding("a handoff file parse", () => { hold(94); heapUsed = 600 * MB })
  fire(1_237)
  watch.stop()
  expect(warnings).toEqual(["[tend] the main thread was blocked for 1081 ms while a handoff file parse (94 ms) ran; no frame was sampled; garbage collection freed 300 MB meanwhile."])
})

test("a CPU reading that throws answers null instead", () => {
  expect(mainThreadCpuMs({ cpuUsage: () => { throw new Error("getrusage failed") } })()).toBeNull()
})
