import { describe, expect, test } from "bun:test"

import { hottestFramesOf, sampleWindows, type SampledTrace } from "./cpu-sample"

const at = (name: string, file: string, line: number) => ({ name, sourceURL: `/tend/apps/daemon/src/${file}`, line })
const native = (name: string) => ({ name, sourceURL: null, line: 4_294_967_295 })

describe("the hottest sampled frames", () => {
  test("names the most sampled places with their counts, crediting a native leaf to the code that called it", () => {
    const parse = { frames: [native("parse"), at("readPart", "state-parts.ts", 40), at("load", "store.ts", 9)] }
    const present = { frames: [at("presentBoard", "boards.ts", 120)] }
    const walk = { frames: [at("walk", "carry.ts", 7)] }
    const idle = { frames: [native("")] }
    expect(hottestFramesOf([present, parse, walk, parse, present, parse, walk, idle, { frames: [at("list", "tree.ts", 3)] }])).toEqual([
      { frame: "parse in readPart (state-parts.ts:40)", samples: 3 },
      { frame: "presentBoard (boards.ts:120)", samples: 2 },
      { frame: "walk (carry.ts:7)", samples: 2 },
    ])
  })

  test("an empty sample names nothing", () => {
    expect(hottestFramesOf([])).toEqual([])
    expect(hottestFramesOf([{ frames: [] }])).toEqual([])
  })
})

const MINUTE = 60_000

const world = (alwaysOn = false) => {
  let now = 0
  let running = false
  let reads = 0
  const calls: string[] = []
  let pending: SampledTrace[] = []
  const profiler = {
    start: () => { running = true; calls.push("start") },
    stop: () => { running = false; pending = []; calls.push("stop") },
    traces: () => { reads += 1; const drained = pending; pending = []; return drained },
  }
  const sampler = sampleWindows({ clock: { now: () => now }, profiler, alwaysOn })
  return {
    sampler, calls,
    reads: () => reads,
    running: () => running,
    advance: (ms: number) => { now += ms },
    sample: (trace: SampledTrace) => { if (running) pending.push(trace) },
  }
}

describe("sampling windows", () => {
  test("ordinary beats never read the traces; a block reads them once", () => {
    const { sampler, reads, advance, sample } = world()
    for (let beat = 0; beat < 40; beat += 1) {
      sample({ frames: [at("idle", "loop.ts", 1)] })
      advance(250)
      sampler.beat()
    }
    expect(reads()).toBe(0)
    sample({ frames: [at("readLadders", "store.ts", 453)] })
    advance(1_200)
    expect(sampler.hottestFrames()).toEqual([
      { frame: "idle (loop.ts:1)", samples: 40 },
      { frame: "readLadders (store.ts:453)", samples: 1 },
    ])
    expect(reads()).toBe(1)
  })

  test("a block's frames come from its most recent traces only", () => {
    const { sampler, advance, sample } = world()
    for (let count = 0; count < 1_000; count += 1) sample({ frames: [at("old", "old.ts", 1)] })
    for (let count = 0; count < 300; count += 1) sample({ frames: [at("recent", "recent.ts", 2)] })
    advance(250)
    expect(sampler.hottestFrames()).toEqual([{ frame: "recent (recent.ts:2)", samples: 300 }])
  })

  test("sampling runs for the first minute after start-up with no setting, and stops after", () => {
    const { sampler, running, advance, sample, calls } = world()
    expect(running()).toBe(true)
    expect(sampler.sampling()).toBe(true)
    sample({ frames: [at("bootReconcile", "conversation-host.ts", 6093)] })
    advance(MINUTE - 1)
    expect(sampler.hottestFrames()).toEqual([{ frame: "bootReconcile (conversation-host.ts:6093)", samples: 1 }])
    sampler.beat()
    expect(running()).toBe(true)
    advance(1)
    sampler.beat()
    expect(running()).toBe(false)
    expect(sampler.sampling()).toBe(false)
    sample({ frames: [at("late", "late.ts", 1)] })
    advance(MINUTE)
    expect(sampler.hottestFrames()).toEqual([])
    expect(calls).toEqual(["start", "stop"])
  })

  test("a block over a second turns sampling on for the next 60 s", () => {
    const { sampler, running, advance, sample } = world()
    advance(MINUTE)
    sampler.beat()
    expect(running()).toBe(false)
    sampler.blocked()
    expect(running()).toBe(true)
    advance(30_000)
    sampler.blocked()
    sample({ frames: [at("writeState", "state-writer.ts", 80)] })
    advance(59_000)
    expect(sampler.hottestFrames()).toEqual([{ frame: "writeState (state-writer.ts:80)", samples: 1 }])
    expect(running()).toBe(true)
    advance(1_000)
    sampler.beat()
    expect(running()).toBe(false)
  })

  test("a block during the start-up window keeps sampling on 60 s past the block when that is later", () => {
    const { sampler, running, advance } = world()
    advance(MINUTE / 2)
    sampler.blocked()
    advance(MINUTE - 1)
    sampler.beat()
    expect(running()).toBe(true)
    advance(1)
    sampler.beat()
    expect(running()).toBe(false)
  })

  test("a minute that closes busy keeps sampling on past its windows, and the next calm minute stops it", () => {
    const { sampler, running, advance, sample } = world()
    advance(MINUTE)
    sampler.beat()
    expect(running()).toBe(false)
    sampler.closedMinute(true)
    expect(running()).toBe(true)
    advance(3 * MINUTE)
    sampler.beat()
    expect(running()).toBe(true)
    sample({ frames: [at("measureRow", "conversation-pages.ts", 303)] })
    expect(sampler.hottestFrames()).toEqual([{ frame: "measureRow (conversation-pages.ts:303)", samples: 1 }])
    sampler.closedMinute(true)
    expect(running()).toBe(true)
    sampler.closedMinute(false)
    expect(running()).toBe(false)
    expect(sampler.sampling()).toBe(false)
  })

  test("a calm minute does not cut short the start-up or block window", () => {
    const { sampler, running, advance } = world()
    advance(MINUTE / 2)
    sampler.closedMinute(false)
    expect(running()).toBe(true)
    advance(MINUTE / 2)
    sampler.blocked()
    sampler.closedMinute(false)
    expect(running()).toBe(true)
    advance(MINUTE)
    sampler.beat()
    expect(running()).toBe(false)
  })

  test("always-on sampling never stops", () => {
    const { sampler, running, advance } = world(true)
    advance(60 * MINUTE)
    sampler.beat()
    expect(running()).toBe(true)
    expect(sampler.sampling()).toBe(true)
  })
})
