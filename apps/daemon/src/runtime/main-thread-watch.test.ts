import { describe, expect, test } from "bun:test"

import { NOT_SAMPLED, sampleWindows, type HotFrame } from "./cpu-sample"
import { countLoad, watchMainThread } from "./main-thread-watch"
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
    hold: (ms: number) => { now += ms },
    beatAfter: (ms: number) => {
      now += ms
      const fire = beat
      beat = null
      fire?.()
    },
  }
}

describe("the main-thread watch", () => {
  test("a beat that comes more than a second late warns, naming each operation by the time its own step held the thread", async () => {
    const { clock, beatAfter, hold } = fakeClock()
    const warnings: string[] = []
    const watch = watchMainThread({ clock, warn: (line) => warnings.push(line), sampler: NOT_SAMPLED, heapBytes: () => 0, nextTurn: async () => {}, cpuMs: () => 0 })
    await watch.during("the prs loop pass", async () => { hold(400) })
    await watch.during("boards.present", async () => { hold(1_000) })
    await watch.during("the prs loop pass", async () => { hold(50) })
    beatAfter(250)
    expect(warnings).toEqual(["[tend] the main thread was blocked for 1450 ms while boards.present (1000 ms), the prs loop pass (450 ms) ran; no frame was sampled."])
    await watch.during("sessions.archived", async () => { hold(2_000) })
    beatAfter(250)
    expect(warnings.slice(1)).toEqual(["[tend] the main thread was blocked for 2000 ms while sessions.archived (2000 ms) ran; no frame was sampled."])
  })

  test("a timer callback that holds the thread past a second is named by the owner its timers were given to", () => {
    const { clock, beatAfter, hold } = fakeClock()
    const warnings: string[] = []
    const watch = watchMainThread({ clock, warn: (line) => warnings.push(line), sampler: NOT_SAMPLED, heapBytes: () => 0, nextTurn: async () => {}, cpuMs: () => 0 })
    const armed: Array<() => void> = []
    const timers = watch.timers("the sessions timers", { setTimeout: (callback) => { armed.push(callback); return callback }, clearTimeout: () => {} })
    timers.setTimeout(() => { hold(1_200) }, 30_000)
    armed.shift()?.()
    beatAfter(250)
    expect(warnings).toEqual(["[tend] the main thread was blocked for 1200 ms while the sessions timers (1200 ms) ran; no frame was sampled."])
    watch.stop()
  })

  test("a synchronous hold is named, returns its value, and a throw still reaches the caller", () => {
    const { clock, beatAfter, hold } = fakeClock()
    const warnings: string[] = []
    const watch = watchMainThread({ clock, warn: (line) => warnings.push(line), sampler: NOT_SAMPLED, heapBytes: () => 0, nextTurn: async () => {}, cpuMs: () => 0 })
    expect(watch.holding("the state document write", () => { hold(1_100); return 7 })).toBe(7)
    expect(() => watch.holding("the state document write", () => { throw new Error("no") })).toThrow("no")
    beatAfter(250)
    expect(warnings).toEqual(["[tend] the main thread was blocked for 1100 ms while the state document write (1100 ms) ran; no frame was sampled."])
    watch.stop()
  })

  test("a block names only the operation that held the thread, never a long poll left pending", async () => {
    const { clock, beatAfter, hold } = fakeClock()
    const warnings: string[] = []
    const watch = watchMainThread({ clock, warn: (line) => warnings.push(line), sampler: NOT_SAMPLED, heapBytes: () => 0, nextTurn: async () => {}, cpuMs: () => 0 })
    const listen = watch.during("boards.capture.listen", () => new Promise<void>(() => {}))
    beatAfter(250)
    await watch.during("boards.present", async () => { hold(1_300) })
    await watch.during("sessions.agentInfo", async () => { hold(3) })
    beatAfter(250)
    expect(warnings).toEqual(["[tend] the main thread was blocked for 1303 ms while boards.present (1300 ms), sessions.agentInfo (3 ms) ran; no frame was sampled."])
    void listen
  })

  test("a block names the hottest sampled frames with their sample counts", async () => {
    const { clock, beatAfter, hold } = fakeClock()
    const warnings: string[] = []
    const drains: HotFrame[][] = [[
      { frame: "readPart (state-parts.ts:40)", samples: 12 },
      { frame: "presentBoard (boards.ts:120)", samples: 5 },
      { frame: "parse in load (store.ts:9)", samples: 2 },
    ]]
    const sampler = { sampling: () => true, beat: () => {}, hottestFrames: () => drains.shift() ?? [], blocked: () => {}, closedMinute: () => {} }
    const watch = watchMainThread({ clock, warn: (line) => warnings.push(line), sampler, heapBytes: () => 0, nextTurn: async () => {}, cpuMs: () => 0 })
    beatAfter(250)
    await watch.during("tools", async () => { hold(1_100.4) })
    beatAfter(250)
    expect(warnings).toEqual(["[tend] the main thread was blocked for 1100 ms while tools (1100 ms) ran; the hottest frames were readPart (state-parts.ts:40) ×12, presentBoard (boards.ts:120) ×5, parse in load (store.ts:9) ×2."])
    watch.stop()
  })

  test("ordinary beats tell the sampler a beat passed; only a reported block reads its frames", () => {
    const { clock, beatAfter, hold } = fakeClock()
    const calls: string[] = []
    const sampler = { sampling: () => true, beat: () => { calls.push("beat") }, hottestFrames: () => { calls.push("frames"); return [] }, blocked: () => {}, closedMinute: () => {} }
    const watch = watchMainThread({ clock, warn: () => {}, sampler, heapBytes: () => 0, nextTurn: async () => {}, cpuMs: () => 0 })
    beatAfter(250)
    watch.holding("a short hold", () => { hold(150) })
    beatAfter(250)
    watch.holding("a long hold", () => { hold(320) })
    beatAfter(250)
    beatAfter(250)
    expect(calls).toEqual(["beat", "beat", "frames", "beat"])
    watch.stop()
  })

  test("a block over a second asks the sampler to sample the next minute; a shorter one does not", () => {
    const { clock, beatAfter, hold } = fakeClock()
    let blocked = 0
    const sampler = { sampling: () => false, beat: () => {}, hottestFrames: () => [], blocked: () => { blocked += 1 }, closedMinute: () => {} }
    const watch = watchMainThread({ clock, warn: () => {}, sampler, heapBytes: () => 0, nextTurn: async () => {}, cpuMs: () => 0 })
    watch.holding("a hold", () => { hold(900) })
    beatAfter(250)
    expect(blocked).toBe(0)
    watch.holding("a hold", () => { hold(1_100) })
    beatAfter(250)
    expect(blocked).toBe(1)
    watch.stop()
  })

  test("while sampling, a block over 200 ms is reported with its frames; without sampling only a block over a second is", () => {
    const { clock, beatAfter, hold } = fakeClock()
    const warnings: string[] = []
    let sampling = true
    const sampler = { sampling: () => sampling, beat: () => {}, hottestFrames: () => sampling ? [{ frame: "walk (carry.ts:7)", samples: 30 }] : [], blocked: () => {}, closedMinute: () => {} }
    const watch = watchMainThread({ clock, warn: (line) => warnings.push(line), sampler, heapBytes: () => 0, nextTurn: async () => {}, cpuMs: () => 0 })
    watch.holding("a carry walk", () => { hold(320) })
    beatAfter(250)
    watch.holding("a carry walk", () => { hold(150) })
    beatAfter(250)
    sampling = false
    watch.holding("a carry walk", () => { hold(320) })
    beatAfter(250)
    expect(warnings).toEqual(["[tend] the main thread was blocked for 320 ms while a carry walk (320 ms) ran; the hottest frames were walk (carry.ts:7) ×30."])
    watch.stop()
  })

  test("a block during a named start-up phase names the phase and how long it ran within the block", async () => {
    const { clock, beatAfter, hold } = fakeClock()
    const warnings: string[] = []
    const watch = watchMainThread({ clock, warn: (line) => warnings.push(line), sampler: NOT_SAMPLED, heapBytes: () => 0, nextTurn: async () => {}, cpuMs: () => 0 })
    beatAfter(250)
    const loaded = Promise.withResolvers<void>()
    const load = watch.phase("the station load of \"backlog\"", () => loaded.promise)
    const revive = watch.phase("the boot revive of \"sess-a\"", async () => { hold(900) })
    await revive
    watch.holding("a handoff file parse", () => { hold(46) })
    hold(422)
    beatAfter(250)
    loaded.resolve()
    await load
    expect(warnings).toEqual([
      "[tend] the main thread was blocked for 1368 ms while a handoff file parse (46 ms) ran, in the station load of \"backlog\" (1368 ms), the boot revive of \"sess-a\" (900 ms); no frame was sampled.",
    ])
    hold(1_200)
    beatAfter(250)
    expect(warnings.slice(1)).toEqual(["[tend] the main thread was blocked for 1200 ms while no named operation ran; no frame was sampled."])
    watch.stop()
  })

  test("beats on time and a late beat with nothing running stay quiet or say so", () => {
    const { clock, beatAfter } = fakeClock()
    const warnings: string[] = []
    watchMainThread({ clock, warn: (line) => warnings.push(line), sampler: NOT_SAMPLED, heapBytes: () => 0, nextTurn: async () => {}, cpuMs: () => 0 })
    beatAfter(250)
    beatAfter(1_200)
    expect(warnings).toEqual([])
    beatAfter(1_400)
    expect(warnings).toEqual(["[tend] the main thread was blocked for 1150 ms while no named operation ran; no frame was sampled."])
  })

  test("a block during which the heap shrank names the memory garbage collection freed", () => {
    const { clock, beatAfter } = fakeClock()
    const warnings: string[] = []
    const heaps = [1_900_000_000, 1_900_000_000, 1_210_000_000, 1_300_000_000]
    watchMainThread({ clock, warn: (line) => warnings.push(line), sampler: NOT_SAMPLED, heapBytes: () => heaps.shift() ?? 1_300_000_000, nextTurn: async () => {}, cpuMs: () => 0 })
    beatAfter(250)
    beatAfter(1_672)
    beatAfter(1_400)
    expect(warnings).toEqual([
      "[tend] the main thread was blocked for 1422 ms while no named operation ran; no frame was sampled; garbage collection freed 690 MB meanwhile.",
      "[tend] the main thread was blocked for 1150 ms while no named operation ran; no frame was sampled.",
    ])
  })

  test("a thousand timed operations inside one beat read the heap only at the beats", () => {
    const { clock, beatAfter, hold } = fakeClock()
    let reads = 0
    const watch = watchMainThread({ clock, warn: () => {}, sampler: NOT_SAMPLED, heapBytes: () => { reads += 1; return 0 }, nextTurn: async () => {}, cpuMs: () => 0 })
    const atStart = reads
    for (let at = 0; at < 1_000; at += 1) watch.holding("a sessions timer", () => { hold(0) })
    beatAfter(250)
    expect(reads - atStart).toBe(1)
    watch.stop()
  })

  test("a block is named by what the heap lost between the beat before it and the beat after it", () => {
    const { clock, beatAfter, hold } = fakeClock()
    const warnings: string[] = []
    const heaps = [400_000_000, 1_100_000_000, 410_000_000]
    const watch = watchMainThread({ clock, warn: (line) => warnings.push(line), sampler: NOT_SAMPLED, heapBytes: () => heaps.shift() ?? 410_000_000, nextTurn: async () => {}, cpuMs: () => 0 })
    beatAfter(250)
    watch.holding("a handoff file parse", () => { hold(94) })
    beatAfter(1_237)
    expect(warnings).toEqual([
      "[tend] the main thread was blocked for 1081 ms while a handoff file parse (94 ms) ran; no frame was sampled; garbage collection freed 690 MB meanwhile.",
    ])
    watch.stop()
  })

  test("sliced work holds the thread in steps of at most 10 ms under its one name, yielding a turn between holds", async () => {
    const { clock, hold } = fakeClock()
    const turns: string[] = []
    const watch = watchMainThread({ clock, warn: () => {}, sampler: NOT_SAMPLED, heapBytes: () => 0, nextTurn: async () => { turns.push("yield") }, cpuMs: () => 0 })
    let left = 25
    await watch.sliced("a handoff file parse", () => {
      hold(3)
      left -= 1
      return left === 0
    })
    expect(left).toBe(0)
    expect(turns).toHaveLength(6)
    expect(watch.overBudget().size).toBe(0)
    watch.stop()
  })

  test("a single slow step is still one hold, tallied over budget by its name", async () => {
    const { clock, hold } = fakeClock()
    const watch = watchMainThread({ clock, warn: () => {}, sampler: NOT_SAMPLED, heapBytes: () => 0, nextTurn: async () => {}, cpuMs: () => 0 })
    await watch.sliced("a handoff file parse", () => { hold(70); return true })
    expect([...watch.overBudget()]).toEqual([["a handoff file parse", [70]]])
    watch.stop()
  })

  test("an operation that throws at once still rejects, and stop clears the beat", async () => {
    const { clock, beatAfter, cleared } = fakeClock()
    const warnings: string[] = []
    const watch = watchMainThread({ clock, warn: (line) => warnings.push(line), sampler: NOT_SAMPLED, heapBytes: () => 0, nextTurn: async () => {}, cpuMs: () => 0 })
    await expect(watch.during("sessions.draft", () => { throw new Error("no") })).rejects.toThrow("no")
    beatAfter(250)
    beatAfter(1_500)
    expect(warnings).toEqual(["[tend] the main thread was blocked for 1250 ms while no named operation ran; no frame was sampled."])
    watch.stop()
    expect(cleared()).toBe(1)
  })

  test("a busy minute logs one line naming the most called operations, their callers, counts and the reads each caused", async () => {
    const { clock, beatAfter } = fakeClock()
    let cpu = 0
    const warnings: string[] = []
    const watch = watchMainThread({ clock, warn: (line) => warnings.push(line), sampler: NOT_SAMPLED, heapBytes: () => 0, nextTurn: async () => {}, cpuMs: () => cpu })
    for (let call = 0; call < 40; call++) {
      await watch.during('sessions.transcript from station "workers"', async () => {
        await Promise.resolve()
        countLoad("sent-turn reads")
        countLoad("skill-directory opens")
        countLoad("skill-directory opens")
      })
    }
    await watch.during("boards.present", async () => {})
    countLoad("carry walks")
    cpu = 45_000
    for (let beat = 0; beat < 240; beat++) beatAfter(250)
    expect(warnings).toEqual([
      '[tend] the main thread was busy 75% of the last 60 s; no named call held it. Most called: sessions.transcript from station "workers" ×40 (40 sent-turn reads, 80 skill-directory opens), boards.present ×1; outside any call: 1 carry walks; no frame was sampled.',
    ])
    watch.stop()
  })

  test("a quiet minute logs no tally, and its counts do not carry into the next", async () => {
    const { clock, beatAfter } = fakeClock()
    let cpu = 0
    const warnings: string[] = []
    const watch = watchMainThread({ clock, warn: (line) => warnings.push(line), sampler: NOT_SAMPLED, heapBytes: () => 0, nextTurn: async () => {}, cpuMs: () => cpu })
    await watch.during("sessions.transcript", async () => { countLoad("sent-turn reads") })
    cpu = 6_000
    for (let beat = 0; beat < 240; beat++) beatAfter(250)
    expect(warnings).toEqual([])
    await watch.during("boards.present", async () => {})
    cpu = 66_000
    for (let beat = 0; beat < 240; beat++) beatAfter(250)
    expect(warnings).toEqual(["[tend] the main thread was busy 100% of the last 60 s; no named call held it. Most called: boards.present ×1; no frame was sampled."])
    watch.stop()
  })

  test("a hold over the 50 ms budget is tallied by its operation's name and time; a 20 ms hold is not, and the 1 s warning still fires", async () => {
    const { clock, beatAfter, hold } = fakeClock()
    const warnings: string[] = []
    const watch = watchMainThread({ clock, warn: (line) => warnings.push(line), sampler: NOT_SAMPLED, heapBytes: () => 0, nextTurn: async () => {}, cpuMs: () => 0 })
    await watch.during("boards.present", async () => { hold(80) })
    await watch.during("sessions.archived", async () => { hold(20) })
    await watch.during("the backlog loop pass", async () => { hold(1_200) })
    await watch.during("boards.present", async () => { hold(60) })
    expect([...watch.overBudget()]).toEqual([["boards.present", [80, 60]], ["the backlog loop pass", [1_200]]])
    beatAfter(250)
    expect(warnings).toEqual(["[tend] the main thread was blocked for 1360 ms while the backlog loop pass (1200 ms), boards.present (140 ms), sessions.archived (20 ms) ran; no frame was sampled."])
    watch.stop()
  })

  test("each minute with a hold over budget logs one line naming the operations and their longest holds, even when the thread was not busy, and starts a fresh tally", async () => {
    const { clock, beatAfter, hold } = fakeClock()
    const warnings: string[] = []
    const watch = watchMainThread({ clock, warn: (line) => warnings.push(line), sampler: NOT_SAMPLED, heapBytes: () => 0, nextTurn: async () => {}, cpuMs: () => 0 })
    await watch.during("boards.present", async () => { hold(80) })
    await watch.during("boards.present", async () => { hold(120) })
    await watch.during("requests.list", async () => { hold(51) })
    for (let beat = 0; beat < 240; beat++) beatAfter(250)
    expect(warnings).toEqual(["[tend] holds over the 50 ms budget in the last 60 s: boards.present ×2 (longest 120 ms), requests.list ×1 (longest 51 ms)."])
    expect(watch.overBudget().size).toBe(0)
    for (let beat = 0; beat < 240; beat++) beatAfter(250)
    expect(warnings).toHaveLength(1)
    watch.stop()
  })

  test("a busy minute names the call that held the thread longest and its share of the minute, beside all named calls' share", async () => {
    const { clock, beatAfter, hold } = fakeClock()
    let cpu = 0
    const warnings: string[] = []
    const watch = watchMainThread({ clock, warn: (line) => warnings.push(line), sampler: NOT_SAMPLED, heapBytes: () => 0, nextTurn: async () => {}, cpuMs: () => cpu })
    for (let call = 0; call < 30; call++) await watch.during('permissions.judge from station "safety"', async () => { hold(200) })
    for (let call = 0; call < 50; call++) await watch.during("sessions.archived", async () => { hold(12) })
    cpu = 54_000
    for (let beat = 0; beat < 240; beat++) beatAfter(250)
    const busy = warnings.find((line) => line.includes("busy"))
    expect(busy).toBe('[tend] the main thread was busy 90% of the last 60 s; permissions.judge from station "safety" held it 10% of the minute, and named calls 11% in all. Most called: sessions.archived ×50, permissions.judge from station "safety" ×30; no frame was sampled.')
    watch.stop()
  })

  test("a busy minute with no block samples the next one, whose busy line ends with its hottest frames; a calm minute stops the sampling", () => {
    const { clock, beatAfter } = fakeClock()
    let cpu = 0
    let running = false
    const profiler = {
      start: () => { running = true },
      stop: () => { running = false },
      traces: () => running ? [{ frames: [{ name: "measureRow", sourceURL: "/tend/conversation-pages.ts", line: 303 }] }] : [],
    }
    const warnings: string[] = []
    const watch = watchMainThread({ clock, warn: (line) => warnings.push(line), sampler: sampleWindows({ clock, profiler, alwaysOn: false }), heapBytes: () => 0, nextTurn: async () => {}, cpuMs: () => cpu })
    const minute = () => { for (let beat = 0; beat < 240; beat++) beatAfter(250) }
    minute()
    expect(running).toBe(false)
    cpu += 45_000
    minute()
    expect(warnings).toEqual(["[tend] the main thread was busy 75% of the last 60 s; no named call held it. No call ran; no frame was sampled."])
    expect(running).toBe(true)
    cpu += 45_000
    minute()
    expect(warnings.at(-1)).toBe("[tend] the main thread was busy 75% of the last 60 s; no named call held it. No call ran; the hottest frames were measureRow (conversation-pages.ts:303) ×1.")
    expect(running).toBe(true)
    cpu += 6_000
    minute()
    expect(running).toBe(false)
    expect(warnings).toHaveLength(2)
    watch.stop()
  })

  test("a busy minute counts transcript page reads by who asked, naming the three most read sessions, and keeps slices to their held time", async () => {
    const { clock, beatAfter, hold } = fakeClock()
    let cpu = 0
    const warnings: string[] = []
    const watch = watchMainThread({ clock, warn: (line) => warnings.push(line), sampler: NOT_SAMPLED, heapBytes: () => 0, nextTurn: async () => {}, cpuMs: () => cpu })
    for (let read = 0; read < 3; read++) watch.pageRead("sess-x", "relay")
    for (let read = 0; read < 2; read++) watch.pageRead("sess-y", "app")
    watch.pageRead("sess-z", "station")
    watch.pageRead("sess-w", "MCP")
    for (let slice = 0; slice < 40; slice++) watch.slice("a transcript page", () => { hold(10); countLoad("transcript row measures") })
    cpu = 45_000
    for (let beat = 0; beat < 240; beat++) beatAfter(250)
    expect(warnings).toEqual([
      "[tend] the main thread was busy 75% of the last 60 s; a transcript page held it 1% of the minute, and named calls 1% in all. No call ran; transcript page reads ×7 (sess-x ×3 by relay, sess-y ×2 by app, sess-z ×1 by station); held in slices: a transcript page 400 ms (40 transcript row measures); no frame was sampled.",
    ])
    watch.stop()
  })
})
