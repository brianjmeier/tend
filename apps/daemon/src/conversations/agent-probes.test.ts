import { afterEach, beforeEach, describe, expect, test } from "bun:test"

import type { FallbackProbe } from "../../../../packages/tend/src/index"
import { MINUTE, testClock, type TestClock } from "../../../../packages/protocol/src/test-clock"
import { createDaemonRuntime, type DaemonRuntime } from "../runtime/daemon-runtime"
import type { ExhaustionEntry } from "./agent-accounts"
import { startAgentProbes, type ProbeChoice, type ProbeOutcome } from "./agent-probes"

const PROBE: FallbackProbe = { program: "pi", account: "tend-base", model: { provider: "litellm", modelId: "cheap" }, effort: "off", everyMinutes: 15 }

let runtime: DaemonRuntime
let clock: TestClock

beforeEach(() => {
  runtime = createDaemonRuntime()
  clock = testClock({ startsAt: Date.parse("2026-10-08T16:40:00Z") })
})

afterEach(async () => {
  await runtime.dispose()
})

const world = (options: { readonly marks: ExhaustionEntry[]; readonly probes?: readonly FallbackProbe[] }) => {
  let marks = options.marks
  const answers: ProbeOutcome[] = []
  const asked: { probe: ProbeChoice; at: number }[] = []
  const cleared: ProbeChoice[] = []
  const reported: string[] = []
  const signals: AbortSignal[] = []
  let shouldHold = false
  const probes = startAgentProbes({
    scope: runtime.scope("services"),
    timers: clock.timers,
    now: clock.now,
    probes: () => options.probes ?? [PROBE],
    accounts: {
      exhaustedAt: () => marks,
      clearExhausted: async (program, account) => {
        marks = marks.filter(mark => !(mark.program === program && mark.account === (account ?? "own")))
      },
    },
    probeTurn: async (probe, signal) => {
      asked.push({ probe, at: clock.now() })
      signals.push(signal)
      if (shouldHold) await new Promise((_resolve, reject) => { signal.addEventListener("abort", () => { reject(signal.reason) }) })
      return answers.shift() ?? "refused"
    },
    onCleared: (probe) => { cleared.push(probe) },
    report: (message) => { reported.push(message) },
  })
  return {
    probes,
    asked,
    cleared,
    reported,
    signals,
    answer: (outcome: ProbeOutcome) => { answers.push(outcome) },
    hold: () => { shouldHold = true },
    marks: () => marks,
  }
}

const SPENT_UNTIL_PROBED: ExhaustionEntry = { program: "pi", account: "tend-base", window: "usage", until: null }

describe("the probe loop", () => {
  test("probes a spent account every everyMinutes; a refusal keeps it spent, an answer clears it and the loop ends", async () => {
    const probed = world({ marks: [SPENT_UNTIL_PROBED] })
    probed.probes.wake()
    await clock.whenPending(pending => pending.length === 1)
    expect(clock.pending()).toEqual([15 * MINUTE])

    await clock.advance(15 * MINUTE)
    expect(probed.asked.map(each => each.at - clock.at(0))).toEqual([15 * MINUTE])
    expect(probed.marks()).toEqual([SPENT_UNTIL_PROBED])
    expect(probed.cleared).toEqual([])

    probed.answer("answered")
    await clock.advance(15 * MINUTE)
    expect(probed.asked.map(each => each.at - clock.at(0))).toEqual([15 * MINUTE, 30 * MINUTE])
    expect(probed.marks()).toEqual([])
    expect(probed.cleared).toEqual([PROBE])
    expect(clock.armed()).toBe(0)
  })

  test("watches a mark with a reset time too: an answer clears it early and wakes the waiting", async () => {
    const tenMinutes: FallbackProbe = { ...PROBE, everyMinutes: 10 }
    const dated: ExhaustionEntry = { ...SPENT_UNTIL_PROBED, window: "budget", until: new Date(clock.now() + 120 * MINUTE).toISOString() }
    const probed = world({ marks: [dated], probes: [tenMinutes] })
    probed.answer("answered")
    probed.probes.wake()
    await clock.advance(10 * MINUTE)
    expect(probed.asked.map(each => each.at - clock.at(0))).toEqual([10 * MINUTE])
    expect(probed.marks()).toEqual([])
    expect(probed.cleared).toEqual([tenMinutes])
    expect(clock.armed()).toBe(0)
  })

  test("a refused probe leaves a dated mark and its reset time as they were", async () => {
    const tenMinutes: FallbackProbe = { ...PROBE, everyMinutes: 10 }
    const dated: ExhaustionEntry = { ...SPENT_UNTIL_PROBED, window: "budget", until: new Date(clock.now() + 120 * MINUTE).toISOString() }
    const probed = world({ marks: [dated], probes: [tenMinutes] })
    probed.probes.wake()
    await clock.advance(10 * MINUTE)
    expect(probed.asked).toHaveLength(1)
    expect(probed.marks()).toEqual([dated])
    expect(probed.cleared).toEqual([])
  })

  test("leaves alone an account no probe watches, and a probe whose account is not spent", async () => {
    const unwatched = world({ marks: [{ ...SPENT_UNTIL_PROBED, program: "codex" }] })
    unwatched.probes.wake()
    const idle = world({ marks: [] })
    idle.probes.wake()
    await clock.advance(60 * MINUTE)
    expect([...unwatched.asked, ...idle.asked]).toEqual([])
    expect(clock.armed()).toBe(0)
  })

  test("probing now runs one turn at once: an answer clears the mark and wakes the waiting, a refusal keeps it", async () => {
    const dated: ExhaustionEntry = { ...SPENT_UNTIL_PROBED, window: "budget", until: new Date(clock.now() + 120 * MINUTE).toISOString() }
    const refused = world({ marks: [dated], probes: [] })
    expect(await refused.probes.probeNow(PROBE)).toBe("refused")
    expect(refused.marks()).toEqual([dated])
    expect(refused.cleared).toEqual([])

    const answered = world({ marks: [dated], probes: [] })
    answered.answer("answered")
    expect(await answered.probes.probeNow(PROBE)).toBe("answered")
    expect(answered.asked.map(each => each.at)).toEqual([clock.now()])
    expect(answered.marks()).toEqual([])
    expect(answered.cleared).toEqual([PROBE])
  })

  test("each probe keeps its own cadence, and a second wake while it runs starts nothing more", async () => {
    const work: FallbackProbe = { program: "claude-code", account: "work", model: { modelId: "haiku" }, effort: "off", everyMinutes: 10 }
    const probed = world({ marks: [SPENT_UNTIL_PROBED, { program: "claude-code", account: "work", window: "usage", until: null }], probes: [PROBE, work] })
    probed.probes.wake()
    probed.probes.wake()
    await clock.whenPending(pending => pending.length === 1)
    expect(clock.armed()).toBe(1)
    await clock.advance(30 * MINUTE)
    expect(probed.asked.map(each => `${each.probe.program}@${String((each.at - clock.at(0)) / MINUTE)}`))
      .toEqual(["claude-code@10", "pi@15", "claude-code@20", "pi@30", "claude-code@30"])
  })

  test("the daemon stopping aborts a probe in flight", async () => {
    const probed = world({ marks: [SPENT_UNTIL_PROBED] })
    probed.hold()
    probed.probes.wake()
    await clock.whenPending(pending => pending.length === 1)
    await clock.advance(15 * MINUTE)
    expect(probed.signals).toHaveLength(1)
    await runtime.dispose()
    expect(probed.signals[0]!.aborted).toBe(true)
    expect(probed.reported).toEqual([])
    expect(probed.marks()).toEqual([SPENT_UNTIL_PROBED])
  })
})
