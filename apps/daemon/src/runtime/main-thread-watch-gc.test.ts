import { expect, test } from "bun:test"

import { NOT_SAMPLED } from "./cpu-sample"
import { watchMainThread } from "./main-thread-watch"
import type { Clock } from "./timers"

const MB = 1_000_000

test("a block during which the heap dropped by 300 MB names what garbage collection freed between the beats around it", () => {
  let now = 0
  let beat: (() => void) | null = null
  const clock: Clock = {
    now: () => now,
    setTimeout: (callback) => { beat = callback; return callback },
    clearTimeout: () => { beat = null },
  }
  const fire = (ms: number) => {
    now += ms
    const pending = beat
    beat = null
    pending?.()
  }
  let heap = 900 * MB
  const warnings: string[] = []
  const watch = watchMainThread({ clock, warn: (line) => warnings.push(line), sampler: NOT_SAMPLED, heapBytes: () => heap, nextTurn: async () => {}, cpuMs: () => 0 })
  fire(250)
  watch.holding("a handoff file parse", () => { now += 94; heap = 600 * MB })
  fire(1_237)
  watch.stop()
  expect(warnings).toEqual(["[tend] the main thread was blocked for 1081 ms while a handoff file parse (94 ms) ran; no frame was sampled; garbage collection freed 300 MB meanwhile."])
})
