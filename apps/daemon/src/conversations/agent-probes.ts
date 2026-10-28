import { Effect } from "effect"

import type { FallbackProbe } from "../../../../packages/tend/src/index"
import type { DaemonScope } from "../runtime/daemon-runtime"
import { foreignPromise, sleepOn } from "../runtime/foreign-work"
import type { Report } from "../runtime/report"
import type { Timers } from "../runtime/timers"
import type { ExhaustionEntry } from "./agent-accounts"
import { isSameAccount } from "./agent-policy"

export type ProbeOutcome = "answered" | "refused"

export type ProbeChoice = Omit<FallbackProbe, "effort" | "everyMinutes"> & { readonly effort?: string }

export type ProbeTurn = (probe: ProbeChoice, signal: AbortSignal) => Promise<ProbeOutcome>

export type AgentProbes = {
  wake(): void
  probeNow(probe: ProbeChoice): Promise<ProbeOutcome>
}

const MINUTE_MS = 60_000

const keyOf = (probe: FallbackProbe): string => `${probe.program}\u0000${probe.account ?? ""}`

export const startAgentProbes = (options: {
  readonly scope: DaemonScope
  readonly timers: Timers
  readonly now: () => number
  readonly probes: () => readonly FallbackProbe[]
  readonly accounts: {
    exhaustedAt(at: Date): readonly ExhaustionEntry[]
    clearExhausted(program: string, account: string | undefined): Promise<void>
  }
  readonly probeTurn: ProbeTurn
  readonly onCleared: (probe: ProbeChoice) => void
  readonly report: Report
}): AgentProbes => {
  const { scope, timers, now } = options
  const dueAt = new Map<string, number>()
  let isLooping = false

  const waiting = (): readonly FallbackProbe[] => {
    const spent = options.accounts.exhaustedAt(new Date(now()))
    return options.probes().filter(probe => spent.some(entry => isSameAccount(entry, probe)))
  }

  const settle = async (probe: ProbeChoice, signal: AbortSignal): Promise<ProbeOutcome> => {
    const outcome = await options.probeTurn(probe, signal)
    if (outcome !== "answered" || !scope.accepting) return outcome
    await options.accounts.clearExhausted(probe.program, probe.account)
    options.onCleared(probe)
    return outcome
  }

  const probeOnce = (probe: FallbackProbe): Effect.Effect<void, unknown> => foreignPromise(async (signal) => {
    try {
      await settle(probe, signal)
    } catch (error) {
      if (!signal.aborted) options.report(`[tend] the probe on ${probe.program} did not finish:`, error)
    }
  }, "settled")

  const nextWaitOf = (probes: readonly FallbackProbe[]): number => {
    const at = now()
    const kept = new Set(probes.map(keyOf))
    for (const key of [...dueAt.keys()].filter(key => !kept.has(key))) dueAt.delete(key)
    for (const probe of probes.filter(probe => !dueAt.has(keyOf(probe)))) dueAt.set(keyOf(probe), at + probe.everyMinutes * MINUTE_MS)
    return Math.max(0, Math.min(...dueAt.values()) - at)
  }

  const isDue = (probe: FallbackProbe, at: number): boolean => {
    const due = dueAt.get(keyOf(probe))
    return due !== undefined && due <= at
  }

  const loop = Effect.gen(function*() {
    for (let probes = waiting(); probes.length > 0 && scope.accepting; probes = waiting()) {
      yield* sleepOn(timers, nextWaitOf(probes))
      const at = now()
      for (const probe of waiting().filter(probe => isDue(probe, at))) {
        dueAt.set(keyOf(probe), at + probe.everyMinutes * MINUTE_MS)
        yield* probeOnce(probe)
      }
    }
  })

  const wake = (): void => {
    if (isLooping || !scope.accepting) return
    isLooping = true
    scope.runFork(loop.pipe(Effect.ensuring(Effect.sync(() => {
      isLooping = false
      dueAt.clear()
    }))))
  }

  const probeNow = async (probe: ProbeChoice): Promise<ProbeOutcome> => {
    const controller = new AbortController()
    const running = scope.child(() => { controller.abort(new Error("The daemon is stopping.")) })
    try {
      return await settle(probe, controller.signal)
    } finally {
      void running.close().catch((error: unknown) => { options.report(`[tend] the probe on ${probe.program} did not close:`, error) })
    }
  }

  return { wake, probeNow }
}
