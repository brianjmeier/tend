import { describe, expect, test } from "bun:test"

import { fakeWorld, FAKE_START, type FakeWorld } from "../../../../packages/world/src/fake"
import { holderLine } from "../state/holder"
import { openWriter, type Writer } from "../state/index"
import { TAKE_OVER_MS, takeOver, type TakenOver } from "./take-over"

const STATE = "/far/state"

const settle = async (): Promise<void> => {
  for (let tick = 0; tick < 50; tick += 1) await Promise.resolve()
}

const held = async (fake: FakeWorld): Promise<Writer> => {
  const opened = await openWriter(fake.world, STATE, holderLine({ pid: 7, words: "the tend daemon with pid 7" }), [])
  if (opened.kind !== "opened") throw new Error(opened.kind)
  return opened.writer
}

const taking = (fake: FakeWorld, asked: number[], stops: (pid: number) => void): Promise<TakenOver> =>
  takeOver(() => openWriter(fake.world, STATE, holderLine({ pid: 8, words: "the tend daemon with pid 8" }), []), (pid) => {
    asked.push(pid)
    stops(pid)
  }, fake.clock)

const passing = async (fake: FakeWorld, ms: number, over: Promise<TakenOver>): Promise<TakenOver> => {
  let answer: TakenOver | null = null
  void over.then((taken) => { answer = taken })
  for (let gone = 0; gone <= ms && answer === null; gone += 100) {
    await settle()
    fake.clock.advance(100)
  }
  await settle()
  if (answer === null) throw new Error("the take-over did not answer")
  return answer
}

describe("a daemon handed a credential takes its folder over from the one running there", () => {
  test("the holder named in the lock is asked to stop once, and the folder opens as soon as it lets go", async () => {
    const fake = fakeWorld(FAKE_START)
    const before = await held(fake)
    const asked: number[] = []
    const over = taking(fake, asked, () => { fake.clock.setTimeout(() => { void before.close() }, 2_000) })
    const taken = await passing(fake, TAKE_OVER_MS, over)
    expect([taken.kind, asked]).toEqual(["opened", [7]])
    expect(fake.clock.now() - FAKE_START).toBeLessThan(3_000)
  })

  test("a holder that does not let go within 30 s is named, and the folder is not taken", async () => {
    const fake = fakeWorld(FAKE_START)
    await held(fake)
    const asked: number[] = []
    const taken = await passing(fake, TAKE_OVER_MS + 1_000, taking(fake, asked, () => {}))
    expect([taken, asked]).toEqual([{ kind: "still-held", holder: holderLine({ pid: 7, words: "the tend daemon with pid 7" }) }, [7]])
    expect(fake.clock.now() - FAKE_START).toBeGreaterThanOrEqual(TAKE_OVER_MS)
  })

  test("a folder no one holds opens at once, and no one is asked to stop", async () => {
    const fake = fakeWorld(FAKE_START)
    const asked: number[] = []
    const taken = await taking(fake, asked, () => {})
    expect([taken.kind, asked]).toEqual(["opened", []])
  })
})
