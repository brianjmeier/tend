import { afterEach, describe, expect, test } from "bun:test"
import { Chunk, Clock, Duration, Effect, Exit, Fiber, Option, TestClock, TestContext } from "effect"
import { mkdtempSync, rmSync } from "node:fs"
import { readdir, readFile, stat, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"

import {
  bootIdentity,
  hostProcessGroupSignals,
  processGroupLedger,
  reapProcessGroups,
  retireProcessGroup,
  type ProcessGroupSignals,
} from "./process-groups"

import { alive, spawnDetachedGroup } from "./test-support/detached-group"

/* The real groups' grace: seconds, of which a group that leaves on its
   signal uses almost none. */
const budget = { termGraceMs: 2_000, killGraceMs: 3_000 }
/* The fake-group cases run on the TestClock and advance it past the whole
   budget themselves. None of it is real, but the TestClock yields to the
   real event loop around every sleep it wakes, so a case costs one real
   turn per 50 ms poll in its budget: a hundred polls in the seconds above
   cost half a second alone and passed five on a loaded machine. They carry
   a budget of a few polls — the windows' order and outcome is what they
   assert, not their length. */
const clockBudget = { termGraceMs: 200, killGraceMs: 300 }
/** Runs `effect` on the TestClock to its end. The clock moves only to a
 *  sleep the effect has registered; while the effect is on real work — the
 *  reaper reads its ledger from disk before it sleeps — the driver yields
 *  to the real event loop instead. One adjust over the whole budget raced
 *  that read: on a loaded machine the read outlasted the adjust, the
 *  reaper then slept on a clock nothing moved, and the case hung. */
const onTestClock = <A, E>(effect: Effect.Effect<A, E>): Promise<A> => Effect.runPromise(Effect.gen(function* () {
  const fiber = yield* Effect.fork(effect)
  while (Option.isNone(yield* Fiber.poll(fiber))) {
    const wakes = Chunk.toReadonlyArray(yield* TestClock.sleeps())
    if (wakes.length > 0) yield* TestClock.adjust(Duration.millis(Math.min(...wakes) - (yield* Clock.currentTimeMillis)))
    else yield* Effect.promise(() => new Promise<void>((resolve) => setTimeout(resolve, 0)))
  }
  return yield* Fiber.join(fiber)
}).pipe(Effect.provide(TestContext.TestContext)))

/** A pretend group: which signal empties it, and the log of what it got. */
const fakeGroup = (diesOn: "SIGTERM" | "SIGKILL" | "never") => {
  const sent: (NodeJS.Signals | 0)[] = []
  let present = true
  const signals: ProcessGroupSignals = { signal: (_pgid, signal) => {
    if (signal !== 0) sent.push(signal)
    if (signal === diesOn) present = false
    return present
  } }
  return { signals, sent: () => sent.filter(signal => signal !== 0) }
}

const directories: string[] = []
const scratch = () => { const directory = mkdtempSync(join(tmpdir(), "tend-process-groups-")); directories.push(directory); return directory }
const groups: { end(): void }[] = []
const detachedGroup = async () => { const group = await spawnDetachedGroup(); groups.push(group); return group }
afterEach(() => {
  for (const group of groups.splice(0)) group.end()
  for (const directory of directories.splice(0)) rmSync(directory, { recursive: true, force: true })
})

const THIS_BOOT = 1_000_000

describe("retireProcessGroup", () => {
  test("a group that leaves on SIGTERM is gone without a SIGKILL", async () => {
    const group = fakeGroup("SIGTERM")
    expect(await onTestClock(retireProcessGroup(42, group.signals, clockBudget))).toBe("gone")
    expect(group.sent()).toEqual(["SIGTERM"])
  })

  test("a group that ignores SIGTERM is SIGKILLed after the grace window", async () => {
    const group = fakeGroup("SIGKILL")
    expect(await onTestClock(retireProcessGroup(42, group.signals, clockBudget))).toBe("gone")
    expect(group.sent()).toEqual(["SIGTERM", "SIGKILL"])
  })

  test("a group still present after both windows survived", async () => {
    const group = fakeGroup("never")
    expect(await onTestClock(retireProcessGroup(42, group.signals, clockBudget))).toBe("survived")
    expect(group.sent()).toEqual(["SIGTERM", "SIGKILL"])
  })

  test("a closing owner interrupts the wait instead of sitting out the budget", async () => {
    const group = fakeGroup("never")
    const outcome = await Effect.runPromise(Effect.gen(function* () {
      const fiber = yield* Effect.fork(retireProcessGroup(42, group.signals, clockBudget))
      yield* TestClock.adjust(Duration.millis(50))
      return yield* Fiber.interrupt(fiber)
    }).pipe(Effect.provide(TestContext.TestContext)))
    expect(Exit.isInterrupted(outcome)).toBe(true)
    expect(group.sent()).toEqual(["SIGTERM"])
  })

  test("the host's signals end a real detached group, loop included", async () => {
    const { leader, loop } = await detachedGroup()
    expect(hostProcessGroupSignals.signal(leader, 0)).toBe(true)
    expect(alive(loop)).toBe(true)
    expect(await Effect.runPromise(retireProcessGroup(leader, hostProcessGroupSignals, budget))).toBe("gone")
    expect(hostProcessGroupSignals.signal(leader, 0)).toBe(false)
    expect(alive(leader)).toBe(false)
    expect(alive(loop)).toBe(false)
  })

  test("the host refuses a pgid that is not a group", () => {
    expect(() => hostProcessGroupSignals.signal(0, 0)).toThrow(/Not a process group/)
    expect(() => hostProcessGroupSignals.signal(-5, 0)).toThrow(/Not a process group/)
  })
})

describe("the process group ledger", () => {
  test("a boot is the instant minus the uptime, to the second", () => {
    expect(bootIdentity(1_000_400_000, 400)).toBe(1_000_000)
    expect(bootIdentity(1_000_400_000, 399.6)).toBe(1_000_000)
  })

  test("record writes a private note naming the group and this boot; forget removes it", async () => {
    const root = scratch()
    const ledger = processGroupLedger(root, "sess-one", THIS_BOOT)
    await ledger.record(4321)
    const path = join(root, "sess-one.process-group")
    expect((await stat(path)).mode & 0o777).toBe(0o600)
    const note = JSON.parse(await readFile(path, "utf8"))
    expect(note.pgid).toBe(4321)
    expect(note.boot).toBe(THIS_BOOT)
    await ledger.forget()
    await ledger.forget()
    expect(await readdir(root)).toEqual([])
  })

  test("the ledger refuses a session identity it cannot name a file by", () => {
    expect(() => processGroupLedger(scratch(), "../escape", THIS_BOOT)).toThrow(/session identity/)
  })

  test("reaping ends noted groups this daemon does not hold and drops their notes", async () => {
    const root = scratch()
    const { leader, loop } = await detachedGroup()
    await processGroupLedger(root, "sess-orphan", THIS_BOOT).record(leader)
    const reports: string[] = []
    const result = await Effect.runPromise(reapProcessGroups(root, new Set(), { budget, boot: THIS_BOOT, report: message => reports.push(message) }))
    expect(result).toEqual({ reaped: [leader], survived: [] })
    expect(alive(leader)).toBe(false)
    expect(alive(loop)).toBe(false)
    expect(await readdir(root)).toEqual([])
    expect(reports).toEqual([])
  })

  test("a retained session's note is left alone; another boot's note is dropped unsignalled; a stray file is ignored", async () => {
    const root = scratch()
    const group = fakeGroup("SIGTERM")
    await processGroupLedger(root, "sess-held", THIS_BOOT).record(77)
    await writeFile(join(root, "sess-rebooted.process-group"), JSON.stringify({ pgid: 88, boot: THIS_BOOT - 10_000 }))
    await writeFile(join(root, "sess-garbage.process-group"), "not json")
    await writeFile(join(root, "unrelated.txt"), "keep")
    const result = await onTestClock(reapProcessGroups(root, new Set(["sess-held"]), { signals: group.signals, budget: clockBudget, boot: THIS_BOOT }))
    expect(result).toEqual({ reaped: [], survived: [] })
    expect(group.sent()).toEqual([])
    expect((await readdir(root)).sort()).toEqual(["sess-held.process-group", "unrelated.txt"])
  })

  test("a survivor is reported and its note kept for the next boot", async () => {
    const root = scratch()
    const group = fakeGroup("never")
    await processGroupLedger(root, "sess-stuck", THIS_BOOT).record(99)
    const reports: string[] = []
    const result = await onTestClock(reapProcessGroups(root, new Set(), { signals: group.signals, budget: clockBudget, boot: THIS_BOOT, report: message => reports.push(message) }))
    expect(result).toEqual({ reaped: [], survived: [99] })
    expect(reports).toHaveLength(1)
    expect(reports[0]).toContain("99")
    expect(reports[0]).toContain("sess-stuck")
    expect(await readdir(root)).toEqual(["sess-stuck.process-group"])
  })

  test("a missing conversations directory reaps nothing", async () => {
    expect(await Effect.runPromise(reapProcessGroups(join(scratch(), "absent"), new Set(), { budget, boot: THIS_BOOT }))).toEqual({ reaped: [], survived: [] })
  })
})
