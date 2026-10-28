import { afterEach, beforeEach, describe, expect, test } from "bun:test"

import type { FallbackProbe } from "../../../../packages/tend/src/index"
import { MINUTE, testClock, type TestClock } from "../../../../packages/protocol/src/test-clock"
import { createDaemonRuntime, type DaemonRuntime } from "../runtime/daemon-runtime"
import type { ExhaustionEntry } from "./agent-accounts"
import { startAgentProbes, type ProbeOutcome } from "./agent-probes"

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
  const asked: { probe: FallbackProbe; at: number }[] = []
  const cleared: FallbackProbe[] = []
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

  test("leaves alone an account with a reset time, one no probe watches, and a probe whose account is not spent", async () => {
    const timed = world({ marks: [{ ...SPENT_UNTIL_PROBED, until: "2026-10-08T19:00:00.000Z" }] })
    timed.probes.wake()
    const unwatched = world({ marks: [{ ...SPENT_UNTIL_PROBED, program: "codex" }] })
    unwatched.probes.wake()
    const idle = world({ marks: [] })
    idle.probes.wake()
    await clock.advance(60 * MINUTE)
    expect([...timed.asked, ...unwatched.asked, ...idle.asked]).toEqual([])
    expect(clock.armed()).toBe(0)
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
