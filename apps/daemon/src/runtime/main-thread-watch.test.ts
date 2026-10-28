import { describe, expect, test } from "bun:test"

import { watchMainThread } from "./main-thread-watch"
import type { Clock } from "./timers"

const fakeClock = () => {
  let now = 0
  let beat: (() => void) | null = null
  let cleared = 0
  const clock: Clock = {
    now: () => now,
    setTimeout: (callback) => { beat = callback; return callback },
    clearTimeout: () => { beat = null; cleared += 1 },
  }
  return {
    clock,
    cleared: () => cleared,
    beatAfter: (ms: number) => {
      now += ms
      const fire = beat
      beat = null
      fire?.()
    },
  }
}

describe("the main-thread watch", () => {
  test("a beat that comes more than a second late warns, naming each operation that was running", async () => {
    const { clock, beatAfter } = fakeClock()
    const warnings: string[] = []
    const watch = watchMainThread({ clock, warn: (line) => warnings.push(line) })
    let finish = () => {}
    const pass = watch.during("the prs loop pass", () => new Promise<void>((resolve) => { finish = resolve }))
    const present = watch.during("boards.present", () => new Promise<void>(() => {}))
    beatAfter(250)
    beatAfter(1_700)
    expect(warnings).toEqual(["[tend] the main thread was blocked for 1450 ms while the prs loop pass, boards.present ran."])
    finish()
    await pass
    beatAfter(250)
    await watch.during("sessions.archived", async () => {})
    beatAfter(2_250)
    expect(warnings.slice(1)).toEqual(["[tend] the main thread was blocked for 2000 ms while boards.present, sessions.archived ran."])
    void present
  })

  test("beats on time and a late beat with nothing running stay quiet or say so", () => {
    const { clock, beatAfter } = fakeClock()
    const warnings: string[] = []
    watchMainThread({ clock, warn: (line) => warnings.push(line) })
    beatAfter(250)
    beatAfter(1_200)
    expect(warnings).toEqual([])
    beatAfter(1_400)
    expect(warnings).toEqual(["[tend] the main thread was blocked for 1150 ms while no named operation ran."])
  })

  test("an operation that throws still leaves the running set, and stop clears the beat", async () => {
    const { clock, beatAfter, cleared } = fakeClock()
    const warnings: string[] = []
    const watch = watchMainThread({ clock, warn: (line) => warnings.push(line) })
    await expect(watch.during("sessions.draft", async () => { throw new Error("no") })).rejects.toThrow("no")
    beatAfter(250)
    beatAfter(1_500)
    expect(warnings).toEqual(["[tend] the main thread was blocked for 1250 ms while no named operation ran."])
    watch.stop()
    expect(cleared()).toBe(1)
  })
})
