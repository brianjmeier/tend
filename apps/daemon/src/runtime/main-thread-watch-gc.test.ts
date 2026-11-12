import { expect, test } from "bun:test"
import { heapSize } from "bun:jsc"

import { NOT_SAMPLED } from "./cpu-sample"
import { watchMainThread } from "./main-thread-watch"
import type { Clock } from "./timers"

const garbage = (megabytes: number): Array<{ at: number; text: string }> =>
  Array.from({ length: megabytes * 1_000 }, (_, at) => ({ at, text: `row ${String(at)} `.repeat(40) }))

test("a forced garbage collection that frees what a named hold made is named on the blocked beat", () => {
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
  Bun.gc(true)
  const warnings: string[] = []
  const watch = watchMainThread({ clock, warn: (line) => warnings.push(line), sampler: NOT_SAMPLED, heapBytes: heapSize, nextTurn: async () => {}, cpuMs: () => 0 })
  fire(250)
  let rows: unknown[] | null = watch.holding("a handoff file parse", () => { now += 94; return garbage(600) })
  expect(rows).toHaveLength(600_000)
  rows = null
  Bun.gc(true)
  fire(1_237)
  watch.stop()
  expect(warnings).toHaveLength(1)
  expect(warnings[0]).toMatch(/^\[tend\] the main thread was blocked for 1081 ms while a handoff file parse \(94 ms\) ran; no frame was sampled; garbage collection freed \d+ MB meanwhile\.$/)
})
