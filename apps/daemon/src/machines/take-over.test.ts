import { describe, expect, test } from "bun:test"

import { fakeWorld, FAKE_START, seededRandom, type FakeWorld } from "../../../../packages/world/src/fake"
import type { MachineId } from "../../../../packages/world/src/index"
import { mintLinkCredential } from "../link/index"
import { daemonHolder, holderLine } from "../state/holder"
import { openWriter, type Opened, type Writer } from "../state/index"
import type { ThisMachine } from "./here"
import { openHere, TAKE_OVER_MS, takeOver, type TakenOver } from "./take-over"

const STATE = "/far/state"

const BEFORE = daemonHolder(7, FAKE_START - 90 * 60_000)

const settle = async (): Promise<void> => {
  for (let tick = 0; tick < 50; tick += 1) await Promise.resolve()
}

const held = async (fake: FakeWorld): Promise<Writer> => {
  const opened = await openWriter(fake.world, STATE, holderLine(BEFORE))
  if (opened.kind !== "opened") throw new Error(opened.kind)
  return opened.writer
}

const opening = (fake: FakeWorld) => (): Promise<Opened> => openWriter(fake.world, STATE, holderLine(daemonHolder(8, FAKE_START)))

const taking = (fake: FakeWorld, asked: number[], logged: string[], stops: (pid: number) => void): Promise<TakenOver> =>
  takeOver(opening(fake), (pid) => {
    asked.push(pid)
    stops(pid)
  }, (entry) => logged.push(entry.words), fake.clock)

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

const linkedOnShed = (takes: "over" | "if-free", asked: number[]): ThisMachine => ({ kind: "linked", machine: "shed" as MachineId, credential: mintLinkCredential({ random: seededRandom(2n) }), askToStop: (pid) => { asked.push(pid) }, own: null, takes })

describe("a daemon handed a credential takes its folder over from the one running there", () => {
  test("the holder named in the lock is asked to stop once, the folder opens as soon as it lets go, and the log says whom it took over from and how long that one had run", async () => {
    const fake = fakeWorld(FAKE_START)
    const before = await held(fake)
    const asked: number[] = []
    const logged: string[] = []
    const over = taking(fake, asked, logged, () => { fake.clock.setTimeout(() => { void before.close() }, 2_000) })
    const taken = await passing(fake, TAKE_OVER_MS, over)
    expect([taken.kind, asked]).toEqual(["opened", [7]])
    expect(fake.clock.now() - FAKE_START).toBeLessThan(3_000)
    expect(logged).toEqual(["this daemon took its folder over from the tend daemon with pid 7, which had run for 1 hour 30 minutes, and let go 2 s after it was asked to stop"])
  })

  test("a holder that lets go within a second let go at once", async () => {
    const fake = fakeWorld(FAKE_START)
    const before = await held(fake)
    const logged: string[] = []
    const taken = await passing(fake, TAKE_OVER_MS, taking(fake, [], logged, () => { void before.close() }))
    expect([taken.kind, logged]).toEqual(["opened", ["this daemon took its folder over from the tend daemon with pid 7, which had run for 1 hour 30 minutes, and let go at once"]])
  })

  test("a holder that does not let go within 30 s is named, and the folder is not taken", async () => {
    const fake = fakeWorld(FAKE_START)
    await held(fake)
    const asked: number[] = []
    const logged: string[] = []
    const taken = await passing(fake, TAKE_OVER_MS + 1_000, taking(fake, asked, logged, () => {}))
    expect([taken, asked, logged]).toEqual([{ kind: "still-held", holder: holderLine(BEFORE) }, [7], []])
    expect(fake.clock.now() - FAKE_START).toBeGreaterThanOrEqual(TAKE_OVER_MS)
  })

  test("a folder no one holds opens at once, no one is asked to stop, and nothing is written", async () => {
    const fake = fakeWorld(FAKE_START)
    const asked: number[] = []
    const logged: string[] = []
    const taken = await taking(fake, asked, logged, () => {})
    expect([taken.kind, asked, logged]).toEqual(["opened", [], []])
  })
})

describe("a daemon started only if no daemon holds its folder", () => {
  test("a folder held by a live daemon is left to it: no one is asked to stop, and the log says the start left it running", async () => {
    const fake = fakeWorld(FAKE_START)
    await held(fake)
    const asked: number[] = []
    const logged: string[] = []
    const opened = await openHere(linkedOnShed("if-free", asked), opening(fake), (entry) => logged.push(entry.words), fake.clock)
    expect([opened.kind, asked, logged]).toEqual(["held", [], ["a start found the folder held by the tend daemon with pid 7, which has run for 1 hour 30 minutes, and left it running"]])
  })

  test("a folder no one holds is opened at once and nothing is written", async () => {
    const fake = fakeWorld(FAKE_START)
    const asked: number[] = []
    const logged: string[] = []
    const opened = await openHere(linkedOnShed("if-free", asked), opening(fake), (entry) => logged.push(entry.words), fake.clock)
    expect([opened.kind, asked, logged]).toEqual(["opened", [], []])
  })
})
