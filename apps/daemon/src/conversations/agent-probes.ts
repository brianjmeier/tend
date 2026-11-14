import { Effect } from "effect"

import { SIGNED_OUT_WINDOW } from "../../../../packages/tend/src/handle"
import type { AgentModel } from "../../../../packages/tend/src/agent-model"
import type { AgentLadder, FallbackProbe } from "../../../../packages/tend/src/index"
import { OWN_ACCOUNT } from "../../../../packages/tend/src/program-accounts"
import type { DaemonScope } from "../runtime/daemon-runtime"
import { foreignPromise, sleepOn } from "../runtime/foreign-work"
import type { Report } from "../runtime/report"
import type { Timers } from "../runtime/timers"
import type { ExhaustionEntry } from "./agent-accounts"
import { isSameAccount, probeOf } from "./agent-policy"

export type ProbeOutcome = "answered" | "refused"

export type ProbeChoice = Omit<FallbackProbe, "effort" | "everyMinutes"> & { readonly effort?: string }

export type ProbeTurn = (probe: ProbeChoice, signal: AbortSignal) => Promise<ProbeOutcome>

export type ProbeAccount = { readonly program: string; readonly account: string }

export type AgentProbes = {
  wake(): void
  probeNow(probe: ProbeChoice): Promise<ProbeOutcome>
  nextTryOf(program: string, account: string): number | undefined
}

export const DEFAULT_PROBE_MINUTES = 15

const MINUTE_MS = 60_000

type SpentAccount = ProbeAccount & { readonly freedAt: number }

const keyOf = (account: { readonly program: string; readonly account?: string }): string => `${account.program}\u0000${account.account ?? OWN_ACCOUNT}`

const freedAtOf = (entry: ExhaustionEntry): number => entry.until === null ? Number.POSITIVE_INFINITY : Date.parse(entry.until)

const spentAccountsOf = (entries: readonly ExhaustionEntry[]): readonly SpentAccount[] => {
  const signedOut = new Set(entries.filter(entry => entry.window === SIGNED_OUT_WINDOW).map(keyOf))
  const spent = new Map<string, SpentAccount>()
  for (const entry of entries.filter(each => each.model === undefined && !signedOut.has(keyOf(each)))) {
    const freedAt = Math.max(freedAtOf(entry), spent.get(keyOf(entry))?.freedAt ?? 0)
    spent.set(keyOf(entry), { program: entry.program, account: entry.account, freedAt })
  }
  return [...spent.values()]
}

export const createProbeChoices = (source: {
  readonly ladders: () => readonly AgentLadder[]
  readonly catalogModelOf: (program: string) => Promise<AgentModel | undefined>
}) => async (account: ProbeAccount): Promise<ProbeChoice | undefined> => {
  const ladders = source.ladders()
  const named = probeOf(ladders.flatMap(ladder => ladder.rules.probes), account)
  if (named !== undefined) return named
  const rung = ladders.flatMap(ladder => ladder.rungs).find(candidate => isSameAccount(candidate, account) && candidate.model !== undefined)
  if (rung?.model !== undefined) return { program: account.program, model: rung.model, ...(rung.account === undefined ? {} : { account: rung.account }), ...(rung.effort === undefined ? {} : { effort: rung.effort }) }
  const model = await source.catalogModelOf(account.program)
  return model === undefined ? undefined : { program: account.program, account: account.account, model }
}

export const startAgentProbes = (options: {
  readonly scope: DaemonScope
  readonly timers: Timers
  readonly now: () => number
  readonly probes: () => readonly FallbackProbe[]
  readonly choiceOf: (account: ProbeAccount) => Promise<ProbeChoice | undefined>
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

  const spentAt = (at: number): readonly SpentAccount[] => spentAccountsOf(options.accounts.exhaustedAt(new Date(at)))

  const spentThrough = (at: number): readonly SpentAccount[] => spentAccountsOf(options.accounts.exhaustedAt(new Date(at - 1)))

  const cadenceOf = (account: ProbeAccount): number =>
    (probeOf(options.probes(), account)?.everyMinutes ?? DEFAULT_PROBE_MINUTES) * MINUTE_MS

  const nextDueOf = (account: SpentAccount, at: number): number =>
    account.freedAt > at ? Math.min(at + cadenceOf(account), account.freedAt) : at + cadenceOf(account)

  const settle = async (probe: ProbeChoice, signal: AbortSignal): Promise<ProbeOutcome> => {
    const outcome = await options.probeTurn(probe, signal)
    if (outcome !== "answered" || !scope.accepting) return outcome
    await options.accounts.clearExhausted(probe.program, probe.account)
    options.onCleared(probe)
    return outcome
  }

  const probeOnce = (account: ProbeAccount): Effect.Effect<void, unknown> => foreignPromise(async (signal) => {
    try {
      const choice = await options.choiceOf(account)
      if (choice === undefined) options.report(`[tend] no model is known to try ${account.program} ${account.account} with; it stays spent.`)
      else await settle(choice, signal)
    } catch (error) {
      if (!signal.aborted) options.report(`[tend] the probe on ${account.program} did not finish:`, error)
    }
  }, "settled")

  const nextWaitOf = (spent: readonly SpentAccount[]): number => {
    const at = now()
    const kept = new Set(spent.map(keyOf))
    for (const key of [...dueAt.keys()].filter(key => !kept.has(key))) dueAt.delete(key)
    for (const account of spent.filter(account => !dueAt.has(keyOf(account)))) dueAt.set(keyOf(account), nextDueOf(account, at))
    return Math.max(0, Math.min(...dueAt.values()) - at)
  }

  const isDue = (account: SpentAccount, at: number): boolean => {
    const due = dueAt.get(keyOf(account))
    return due !== undefined && due <= at
  }

  const loop = Effect.gen(function*() {
    for (let spent = spentAt(now()); spent.length > 0 && scope.accepting; spent = spentAt(now())) {
      yield* sleepOn(timers, nextWaitOf(spent))
      const at = now()
      for (const account of spentThrough(at).filter(account => isDue(account, at))) {
        dueAt.set(keyOf(account), nextDueOf(account, at))
        yield* probeOnce(account)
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

  const nextTryOf = (program: string, account: string): number | undefined => dueAt.get(keyOf({ program, account }))

  return { wake, probeNow, nextTryOf }
}
