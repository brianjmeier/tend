import { afterEach, beforeEach, describe, expect, test } from "bun:test"

import type { FallbackProbe } from "../../../../packages/tend/src/index"
import { MINUTE, testClock, type TestClock } from "../../../../packages/protocol/src/test-clock"
import { createDaemonRuntime, type DaemonRuntime } from "../runtime/daemon-runtime"
import type { ExhaustionEntry } from "./agent-accounts"
import { DEFAULT_PROBE_MINUTES, startAgentProbes, type ProbeChoice, type ProbeOutcome } from "./agent-probes"
import { probeOf } from "./agent-policy"

const PROBE: FallbackProbe = { program: "pi", account: "tend-base", model: { provider: "litellm", modelId: "cheap" }, effort: "off", everyMinutes: 15 }
const CATALOG_MODEL = { modelId: "catalog-default" }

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
    choiceOf: async (account) => probeOf(options.probes ?? [PROBE], account) ?? { program: account.program, account: account.account, model: CATALOG_MODEL },
    accounts: {
      exhaustedAt: (at) => marks.filter(mark => mark.until === null || Date.parse(mark.until) > at.getTime()),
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

  test("a key with only a missing model marked is never probed: probing the key cannot bring the model back", async () => {
    const missing = world({ marks: [{ program: "pi", account: "tend-base", window: "model_missing", until: null, model: "litellm/gone" }] })
    missing.probes.wake()
    await clock.advance(60 * MINUTE)
    expect(missing.asked).toEqual([])
    expect(clock.armed()).toBe(0)
  })

  test("an idle ledger arms nothing, and a signed-out account waits for sign-in, never tried", async () => {
    const signedOut = world({ marks: [{ program: "claude-code", account: "work", window: "signed_out", until: null }], probes: [] })
    signedOut.probes.wake()
    const idle = world({ marks: [] })
    idle.probes.wake()
    await clock.advance(60 * MINUTE)
    expect([...signedOut.asked, ...idle.asked]).toEqual([])
    expect(clock.armed()).toBe(0)
  })

  test("a spent account no ladder names is tried at its reset with the catalog's model, and the loop ends once the reset passes", async () => {
    const reset = new Date(clock.now() + 5 * MINUTE).toISOString()
    const codex: ExhaustionEntry = { program: "codex", account: "own", window: "usage", until: reset }
    const probed = world({ marks: [codex], probes: [] })
    probed.probes.wake()
    await clock.whenPending(pending => pending.length === 1)
    expect(probed.probes.nextTryOf("codex", "own")).toBe(Date.parse(reset))
    await clock.advance(60 * MINUTE)
    expect(probed.asked.map(each => (each.at - clock.at(0)) / MINUTE)).toEqual([5])
    expect(probed.asked[0]!.probe).toEqual({ program: "codex", account: "own", model: CATALOG_MODEL })
    expect(clock.armed()).toBe(0)
  })

  test("a spent account no ladder names with no known reset is tried every default cadence while refused", async () => {
    const codex: ExhaustionEntry = { program: "codex", account: "own", window: "usage", until: null }
    const probed = world({ marks: [codex], probes: [] })
    probed.probes.wake()
    await clock.advance(3 * DEFAULT_PROBE_MINUTES * MINUTE)
    expect(probed.asked.map(each => (each.at - clock.at(0)) / MINUTE)).toEqual([1, 2, 3].map(times => times * DEFAULT_PROBE_MINUTES))
    expect(probed.marks()).toEqual([codex])
    expect(probed.probes.nextTryOf("codex", "own")).toBe(clock.now() + DEFAULT_PROBE_MINUTES * MINUTE)
  })

  test("a dated account is tried every cadence before its reset and once more at it", async () => {
    const reset = new Date(clock.now() + 40 * MINUTE).toISOString()
    const codex: ExhaustionEntry = { program: "codex", account: "own", window: "usage", until: reset }
    const probed = world({ marks: [codex], probes: [] })
    probed.probes.wake()
    await clock.advance(90 * MINUTE)
    expect(probed.asked.map(each => (each.at - clock.at(0)) / MINUTE)).toEqual([15, 30, 40])
    expect(clock.armed()).toBe(0)
  })

  test("an answered try on an unnamed account clears its mark and wakes the waiting once", async () => {
    const codex: ExhaustionEntry = { program: "codex", account: "own", window: "usage", until: null }
    const probed = world({ marks: [codex], probes: [] })
    probed.answer("answered")
    probed.probes.wake()
    await clock.advance(3 * DEFAULT_PROBE_MINUTES * MINUTE)
    expect(probed.asked.map(each => each.at - clock.at(0))).toEqual([DEFAULT_PROBE_MINUTES * MINUTE])
    expect(probed.marks()).toEqual([])
    expect(probed.cleared).toEqual([{ program: "codex", account: "own", model: CATALOG_MODEL }])
    expect(probed.probes.nextTryOf("codex", "own")).toBeUndefined()
    expect(clock.armed()).toBe(0)
  })

  test("a ladder's everyMinutes sets the cadence of its account over the default", async () => {
    const fiveMinutes: FallbackProbe = { ...PROBE, everyMinutes: 5 }
    const probed = world({ marks: [SPENT_UNTIL_PROBED], probes: [fiveMinutes] })
    probed.probes.wake()
    await clock.advance(15 * MINUTE)
    expect(probed.asked.map(each => (each.at - clock.at(0)) / MINUTE)).toEqual([5, 10, 15])
    expect(probed.asked[0]!.probe).toEqual(fiveMinutes)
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

describe("the ChatGPT subscription", () => {
  test("a spent pi·chatgpt is tried on its own openai-codex model every cadence, and an answer clears it and wakes the waiting", async () => {
    const sol: FallbackProbe = { program: "pi", account: "chatgpt", model: { provider: "openai-codex", modelId: "gpt-6.1-sol" }, effort: "xhigh", everyMinutes: DEFAULT_PROBE_MINUTES }
    const spent: ExhaustionEntry = { program: "pi", account: "chatgpt", window: "usage", until: null }
    const probed = world({ marks: [spent], probes: [sol] })
    probed.answer("answered")
    probed.probes.wake()
    await clock.advance(DEFAULT_PROBE_MINUTES * MINUTE)
    expect(probed.asked.map(each => each.probe.model)).toEqual([sol.model])
    expect(probed.marks()).toEqual([])
    expect(probed.cleared).toEqual([sol])
  })
})
