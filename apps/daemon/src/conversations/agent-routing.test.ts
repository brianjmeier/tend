import { describe, expect, test } from "bun:test"

import type { FallbackRules, UsageLimit } from "../../../../packages/tend/src/index"
import type { CredentialAvailability } from "../../../../packages/tend/src/program-accounts"
import { freeAt, OUTAGE_HOLD_MS, RATE_LIMIT_HOLD_MS } from "./agent-availability"
import { isExhausted, isSameAccount, type ExhaustionLedger } from "./agent-policy"
import { ALLOW_EVERYTHING, allowed, decide, homeLadderOf, ladderCrossing, ladderNamesWithin, markLeft, pinRefusalOf, refusalRouteOf, soonestFreeAt, type Decision, type Fence, type Ladder, type Mark, type Route, type RoutingEvent, type Standing } from "./agent-routing"

const RULES: FallbackRules = { onWarning: "stay", compactFromPercent: 20, returnOnReset: true, probes: [] }
const BUDGET_AT_MIDNIGHT_UTC: readonly CredentialAvailability[] = [{ kind: "scheduled", window: "budget", at: "00:00", zone: "UTC" }]

const WORK: Route = { program: "claude-code", account: "work", model: { modelId: "claude-opus-5-5" }, effort: "medium" }
const PERSONAL: Route = { program: "claude-code", account: "personal", model: { modelId: "claude-opus-5-5" }, effort: "medium" }
const TEND_BASE: Route = { program: "pi", account: "tend-base", model: { provider: "litellm", modelId: "anthropic/us/claude-opus-5-5" }, effort: "medium" }
const TEND_BACKUP: Route = { program: "pi", account: "tend-backup", model: { provider: "litellm", modelId: "anthropic/us/claude-opus-5-5" }, effort: "medium" }
const WORKERS: Ladder = { rungs: [WORK, PERSONAL, TEND_BASE, TEND_BACKUP], rules: RULES }
const US_ONLY: Ladder = { rungs: [TEND_BASE, TEND_BACKUP], rules: RULES }
const LADDERS: Readonly<Record<string, Ladder>> = { workers: WORKERS, "us-only": US_ONLY }
const WORKERS_HOME = { kind: "ladder", ladder: "workers" } as const

const inBuenosAires = (wall: string): number => Date.parse(`${wall}-03:00`)
const iso = (ms: number): string => new Date(ms).toISOString()

const ledgerOf = (marks: readonly Mark[], nowMs: number): ExhaustionLedger => ({
  at: nowMs,
  marks: marks.map((mark) => ({ program: mark.program, ...(mark.account === undefined ? {} : { account: mark.account }), ...(mark.until === null ? {} : { until: mark.until }), ...(mark.model === undefined ? {} : { model: mark.model }) })),
})

const spent = (window: string, resetsAt?: string): UsageLimit => ({ window, exhausted: true, detail: "rejected", ...(resetsAt === undefined ? {} : { resetsAt }) })

const availabilityOf = (route: Route): readonly CredentialAvailability[] => route.program === "pi" ? BUDGET_AT_MIDNIGHT_UTC : []

describe("a Workers conversation's day", () => {
  const walk = () => {
    let standing: Standing = { route: WORK, home: WORKERS_HOME }
    const marks: Mark[] = []
    const at = (nowMs: number, event: RoutingEvent): Decision => {
      if (event.kind === "limit") marks.push(markLeft(standing.route, event.limit, nowMs, availabilityOf(standing.route), false))
      const decision = decide({ standing, event, ladder: WORKERS, fence: ALLOW_EVERYTHING, ledger: ledgerOf(marks, nowMs) })
      if (decision.kind === "move") standing = { ...standing, route: decision.to }
      return decision
    }
    return { at, marks, route: () => standing.route }
  }

  test("work, personal, tend-base, tend-backup, back to work at its five-hour reset, and still on work at 21:00", () => {
    const day = walk()
    expect(day.at(inBuenosAires("2026-10-28T09:00"), { kind: "idle" })).toEqual({ kind: "stay" })
    expect(day.route()).toEqual(WORK)

    const workResets = iso(inBuenosAires("2026-10-28T16:30"))
    expect(day.at(inBuenosAires("2026-10-28T11:30"), { kind: "limit", limit: spent("five_hour", workResets) })).toMatchObject({ kind: "move", to: PERSONAL })
    expect(day.marks.at(-1)).toEqual({ program: "claude-code", account: "work", window: "five_hour", until: workResets })

    const personalResets = iso(inBuenosAires("2026-11-02T02:00"))
    expect(day.at(inBuenosAires("2026-10-28T13:00"), { kind: "limit", limit: spent("seven_day", personalResets) })).toMatchObject({ kind: "move", to: TEND_BASE })

    expect(day.at(inBuenosAires("2026-10-28T15:10"), { kind: "limit", limit: spent("budget") })).toMatchObject({ kind: "move", to: TEND_BACKUP })
    expect(day.marks.at(-1)).toEqual({ program: "pi", account: "tend-base", window: "budget", until: "2026-10-29T00:00:00.000Z" })

    expect(day.at(inBuenosAires("2026-10-28T16:00"), { kind: "idle" })).toEqual({ kind: "stay" })
    expect(day.at(inBuenosAires("2026-10-28T16:30"), { kind: "idle" })).toEqual({ kind: "move", to: WORK, why: { kind: "freed" } })
    expect(day.at(inBuenosAires("2026-10-28T21:00"), { kind: "idle" })).toEqual({ kind: "stay" })
    expect(day.route()).toEqual(WORK)
  })

  test("work spent in two windows is free only once both clear", () => {
    const day = walk()
    day.at(inBuenosAires("2026-10-28T10:00"), { kind: "limit", limit: spent("seven_day", iso(inBuenosAires("2026-10-30T10:00"))) })
    day.marks.push({ program: "claude-code", account: "work", window: "five_hour", until: iso(inBuenosAires("2026-10-28T16:30")) })
    expect(day.at(inBuenosAires("2026-10-28T16:31"), { kind: "idle" })).toEqual({ kind: "stay" })
    expect(day.route()).toEqual(PERSONAL)
  })

  test("a conversation on tend-base whose account 2 frees before account 1 moves up to account 2, then to account 1", () => {
    const standing: Standing = { route: TEND_BASE, home: WORKERS_HOME }
    const marks: Mark[] = [
      { program: "claude-code", account: "work", window: "five_hour", until: iso(inBuenosAires("2026-10-28T18:00")) },
      { program: "claude-code", account: "personal", window: "five_hour", until: iso(inBuenosAires("2026-10-28T16:00")) },
    ]
    const at = (nowMs: number) => decide({ standing, event: { kind: "idle" }, ladder: WORKERS, fence: ALLOW_EVERYTHING, ledger: ledgerOf(marks, nowMs) })
    expect(at(inBuenosAires("2026-10-28T16:05"))).toEqual({ kind: "move", to: PERSONAL, why: { kind: "freed" } })
    expect(decide({ standing: { ...standing, route: PERSONAL }, event: { kind: "idle" }, ladder: WORKERS, fence: ALLOW_EVERYTHING, ledger: ledgerOf(marks, inBuenosAires("2026-10-28T18:05")) }))
      .toEqual({ kind: "move", to: WORK, why: { kind: "freed" } })
  })
})

describe("a conversation pinned to a named ladder", () => {
  const walkOn = (pinned: string | undefined) => {
    let standing: Standing = { route: TEND_BASE, home: undefined }
    const marks: Mark[] = [{ program: "claude-code", account: "work", window: "five_hour", until: iso(inBuenosAires("2026-10-28T16:30")) }]
    const walked = homeLadderOf({ pinned, station: "workers", ladders: LADDERS })!
    const at = (nowMs: number, event: RoutingEvent): Decision => {
      if (event.kind === "limit") marks.push(markLeft(standing.route, event.limit, nowMs, availabilityOf(standing.route), false))
      const decision = decide({ standing, event, ladder: walked.ladder, fence: ALLOW_EVERYTHING, ledger: ledgerOf(marks, nowMs) })
      if (decision.kind === "move") standing = { route: decision.to, home: { kind: "ladder", ladder: walked.name } }
      return decision
    }
    return { at, route: () => standing.route, ladder: walked.name }
  }

  test("pinned to us-only on tend-base: a budget 429 moves it to tend-backup, the reset brings it back, and freed Claude work leaves it on tend-base", () => {
    const day = walkOn("us-only")
    expect(day.ladder).toBe("us-only")
    expect(day.at(inBuenosAires("2026-10-28T15:10"), { kind: "limit", limit: spent("budget") })).toMatchObject({ kind: "move", to: TEND_BACKUP })
    expect(day.at(inBuenosAires("2026-10-28T20:00"), { kind: "idle" })).toEqual({ kind: "stay" })
    expect(day.at(inBuenosAires("2026-10-28T21:01"), { kind: "idle" })).toEqual({ kind: "move", to: TEND_BASE, why: { kind: "freed" } })
    expect(day.at(inBuenosAires("2026-10-28T21:30"), { kind: "idle" })).toEqual({ kind: "stay" })
    expect(day.route()).toEqual(TEND_BASE)
  })

  test("unpinned, the same conversation walks its station's ladder: a 429 leaves for Claude, and it climbs to freed Claude work", () => {
    const day = walkOn(undefined)
    expect(day.ladder).toBe("workers")
    expect(day.at(inBuenosAires("2026-10-28T15:10"), { kind: "limit", limit: spent("budget") })).toMatchObject({ kind: "move", to: PERSONAL })
    expect(day.at(inBuenosAires("2026-10-28T16:31"), { kind: "idle" })).toEqual({ kind: "move", to: WORK, why: { kind: "freed" } })
  })

  test("a conversation off its home ladder moves onto that ladder's best free rung at the next idle, even under rules that do not go back", () => {
    const stays: Ladder = { ...US_ONLY, rules: { ...RULES, returnOnReset: false } }
    expect(decide({ standing: { route: WORK, home: { kind: "ladder", ladder: "us-only" } }, event: { kind: "idle" }, ladder: stays, fence: ALLOW_EVERYTHING, ledger: ledgerOf([], Date.parse("2026-10-28T12:00:00.000Z")) }))
      .toEqual({ kind: "move", to: TEND_BASE, why: { kind: "freed" } })
  })

  test("the walk names its pin, else its station's ladder, and none when the name is unknown", () => {
    expect(homeLadderOf({ pinned: "us-only", station: "workers", ladders: LADDERS })).toEqual({ name: "us-only", ladder: US_ONLY })
    expect(homeLadderOf({ pinned: undefined, station: "workers", ladders: LADDERS })).toEqual({ name: "workers", ladder: WORKERS })
    expect(homeLadderOf({ pinned: undefined, station: undefined, ladders: LADDERS })).toBeUndefined()
  })

  test("a pin to a ladder outside the station's fence is refused, naming the fence", () => {
    const piOnly: Fence = { programs: ["pi"] }
    expect(pinRefusalOf({ ladder: "workers", ladders: LADDERS, station: "sensitive", fence: piOnly }))
      .toBe('The ladder "workers" crosses the fence of the station "sensitive": its rung 1 crosses it: the agent "claude-code" is outside its fence.')
    expect(pinRefusalOf({ ladder: "us-only", ladders: LADDERS, station: "sensitive", fence: piOnly })).toBeUndefined()
    expect(pinRefusalOf({ ladder: "eu-only", ladders: LADDERS, station: "sensitive", fence: piOnly }))
      .toBe('There is no ladder named "eu-only"; the ladders are "workers", "us-only".')
    expect(ladderNamesWithin(LADDERS, piOnly)).toEqual(["us-only"])
  })
})

describe("decide", () => {
  const NOW = Date.parse("2026-10-28T12:00:00.000Z")

  test("a conversation with no home stays where it was put, even when a higher rung is free", () => {
    expect(decide({ standing: { route: TEND_BASE, home: undefined }, event: { kind: "idle" }, ladder: WORKERS, fence: ALLOW_EVERYTHING, ledger: ledgerOf([], NOW) })).toEqual({ kind: "stay" })
  })

  test("rules that do not go back never move a conversation up", () => {
    const ladder: Ladder = { ...WORKERS, rules: { ...RULES, returnOnReset: false } }
    expect(decide({ standing: { route: TEND_BASE, home: WORKERS_HOME }, event: { kind: "idle" }, ladder, fence: ALLOW_EVERYTHING, ledger: ledgerOf([], NOW) })).toEqual({ kind: "stay" })
  })

  test("nothing free holds until the first rung frees, or until a probe or a sign-in tells when no rung has a time", () => {
    const marks: Mark[] = [
      { program: "claude-code", account: "work", window: "five_hour", until: iso(NOW + 3_600_000) },
      { program: "claude-code", account: "personal", window: "five_hour", until: iso(NOW + 600_000) },
      { program: "pi", account: "tend-base", window: "budget", until: null },
      { program: "pi", account: "tend-backup", window: "budget", until: iso(NOW + 7_200_000) },
    ]
    expect(decide({ standing: { route: TEND_BACKUP, home: WORKERS_HOME }, event: { kind: "limit", limit: spent("budget") }, ladder: WORKERS, fence: ALLOW_EVERYTHING, ledger: ledgerOf(marks, NOW) }))
      .toEqual({ kind: "hold", until: NOW + 600_000 })
    const untimed = marks.map((mark) => ({ ...mark, until: null }))
    expect(decide({ standing: { route: TEND_BACKUP, home: WORKERS_HOME }, event: { kind: "wake" }, ladder: WORKERS, fence: ALLOW_EVERYTHING, ledger: ledgerOf(untimed, NOW) }))
      .toEqual({ kind: "hold", until: null })
  })

  test("a held conversation whose own rung frees first stays and goes on; one whose higher rung frees moves there", () => {
    const marks: Mark[] = [{ program: "claude-code", account: "work", window: "five_hour", until: iso(NOW + 600_000) }]
    expect(decide({ standing: { route: PERSONAL, home: WORKERS_HOME }, event: { kind: "wake" }, ladder: { ...WORKERS, rungs: [WORK, PERSONAL] }, fence: ALLOW_EVERYTHING, ledger: ledgerOf(marks, NOW) }))
      .toEqual({ kind: "stay" })
    expect(decide({ standing: { route: PERSONAL, home: WORKERS_HOME }, event: { kind: "wake" }, ladder: { ...WORKERS, rungs: [WORK, PERSONAL] }, fence: ALLOW_EVERYTHING, ledger: ledgerOf(marks, NOW + 600_001) }))
      .toEqual({ kind: "move", to: WORK, why: { kind: "freed" } })
  })

  test("a warning offers the next free rung; whether it moves is the strategy's", () => {
    const warned: UsageLimit = { window: "seven_day", exhausted: false, detail: "allowed_warning" }
    expect(decide({ standing: { route: WORK, home: undefined }, event: { kind: "limit", limit: warned }, ladder: WORKERS, fence: ALLOW_EVERYTHING, ledger: ledgerOf([], NOW) }))
      .toEqual({ kind: "move", to: PERSONAL, why: { kind: "left", limit: warned } })
    expect(decide({ standing: { route: WORK, home: undefined }, event: { kind: "limit", limit: warned }, ladder: { ...WORKERS, rungs: [WORK] }, fence: ALLOW_EVERYTHING, ledger: ledgerOf([], NOW) }))
      .toEqual({ kind: "stay" })
  })

  test("a fence keeps a conversation off the rungs it crosses", () => {
    const piOnly: Fence = { programs: ["pi"] }
    expect(allowed(piOnly, WORK)).toBe('the agent "claude-code" is outside its fence')
    expect(allowed(piOnly, TEND_BASE)).toBeUndefined()
    expect(allowed(ALLOW_EVERYTHING, WORK)).toBeUndefined()
    expect(decide({ standing: { route: TEND_BACKUP, home: WORKERS_HOME }, event: { kind: "idle" }, ladder: WORKERS, fence: piOnly, ledger: ledgerOf([], NOW) }))
      .toEqual({ kind: "move", to: TEND_BASE, why: { kind: "freed" } })
  })

  test("a walk skips the rungs whose credential kind or provider the fence forbids", () => {
    const PI_OWN: Route = { program: "pi", model: { provider: "openai-codex", modelId: "gpt-6-luna" } }
    const tagsOnly: Fence = { programs: ["pi"], credentials: { pi: ["tag"] } }
    expect(allowed(tagsOnly, PI_OWN)).toBe("pi on its own sign-in is outside its fence")
    expect(allowed(tagsOnly, TEND_BASE)).toBeUndefined()
    const noLiteLLM: Fence = { programs: ["claude-code", "pi"], providers: { deny: ["litellm"] } }
    expect(allowed(noLiteLLM, TEND_BASE)).toBe('the provider "litellm" is outside its fence')
    expect(allowed(noLiteLLM, PI_OWN)).toBeUndefined()
    const ladder: Ladder = { rungs: [WORK, TEND_BASE, PI_OWN], rules: RULES }
    const spentWork = ledgerOf([{ program: "claude-code", account: "work", window: "five_hour", until: null }], NOW)
    expect(decide({ standing: { route: WORK, home: undefined }, event: { kind: "limit", limit: spent("five_hour") }, ladder, fence: noLiteLLM, ledger: spentWork }))
      .toEqual({ kind: "move", to: PI_OWN, why: { kind: "left", limit: spent("five_hour") } })
  })

  test("a ladder crosses a fence at its first forbidden rung or its refusal route", () => {
    const tagsOnly: Fence = { programs: ["pi"], credentials: { pi: ["tag"] } }
    expect(ladderCrossing(tagsOnly, WORKERS)).toBe('its rung 1 crosses it: the agent "claude-code" is outside its fence')
    expect(ladderCrossing(tagsOnly, { rungs: [TEND_BASE] })).toBeUndefined()
    expect(ladderCrossing(tagsOnly, { rungs: [TEND_BASE], onRefusal: { program: "pi", account: "own" } })).toBe("its refusal route crosses it: pi on its own sign-in is outside its fence")
  })

  test("a refusal route naming no credential keeps the current one on the same program, so it stays inside the fence its rungs do", () => {
    const tagsOnly: Fence = { programs: ["pi"], credentials: { pi: ["tag"] } }
    const kimi: Route = { program: "pi", model: { provider: "litellm", modelId: "modal/us/kimi-k3" } }
    expect(refusalRouteOf(kimi, TEND_BASE)).toEqual({ ...kimi, account: TEND_BASE.account })
    expect(refusalRouteOf(kimi, WORK)).toEqual(kimi)
    expect(refusalRouteOf({ ...kimi, account: "own" }, TEND_BASE)).toEqual({ ...kimi, account: "own" })
    expect(ladderCrossing(tagsOnly, { rungs: [TEND_BASE], onRefusal: kimi })).toBeUndefined()
  })
})

describe("markLeft", () => {
  const NOW = Date.parse("2026-10-28T17:20:00.000Z")

  test("marks the window it was told, until its reported reset, else the credential's schedule", () => {
    expect(markLeft(WORK, spent("five_hour", "2026-10-28T19:30:00.000Z"), NOW, [], false)).toEqual({ program: "claude-code", account: "work", window: "five_hour", until: "2026-10-28T19:30:00.000Z" })
    expect(markLeft(TEND_BASE, spent("budget"), NOW, BUDGET_AT_MIDNIGHT_UTC, false)).toEqual({ program: "pi", account: "tend-base", window: "budget", until: "2026-10-29T00:00:00.000Z" })
  })

  test("a reported reset that has already passed is not yet effective: a short hold", () => {
    expect(markLeft(WORK, spent("seven_day", "2026-10-28T17:00:00.000Z"), NOW, [], false).until).toBe(iso(NOW + RATE_LIMIT_HOLD_MS))
  })
})

describe("over any day of reasons and resets", () => {
  const seeded = (seed: number) => {
    let state = seed >>> 0
    return (bound: number): number => {
      state = (state + 0x6d2b79f5) >>> 0
      let mixed = Math.imul(state ^ (state >>> 15), 1 | state)
      mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)
      return (((mixed ^ (mixed >>> 14)) >>> 0) % bound)
    }
  }
  const WINDOWS = ["five_hour", "seven_day", "budget", "rate_limited"] as const
  const FENCES: readonly Fence[] = [ALLOW_EVERYTHING, { programs: ["pi"] }, { programs: ["claude-code"] }]

  test("after every idle the conversation is on the best free allowed rung, or held until the first rung frees", () => {
    const random = seeded(303)
    for (let day = 0; day < 200; day += 1) {
      const fence = FENCES[random(FENCES.length)]!
      const rungs = WORKERS.rungs.filter((rung) => allowed(fence, rung) === undefined)
      let nowMs = Date.parse("2026-10-28T12:00:00.000Z")
      let standing: Standing = { route: rungs[0]!, home: WORKERS_HOME }
      let isHeld = false
      const marks: Mark[] = []
      for (let step = 0; step < 40; step += 1) {
        const roll = random(3)
        if (roll === 0 && !isHeld) {
          const window = WINDOWS[random(WINDOWS.length)]!
          const resetsAt = random(2) === 0 ? undefined : iso(nowMs + (1 + random(600)) * 1000)
          const limit = spent(window, resetsAt)
          marks.push(markLeft(standing.route, limit, nowMs, availabilityOf(standing.route), false))
          const decision = decide({ standing, event: { kind: "limit", limit }, ladder: WORKERS, fence, ledger: ledgerOf(marks, nowMs) })
          if (decision.kind === "move") standing = { ...standing, route: decision.to }
          isHeld = decision.kind === "hold"
          continue
        }
        if (roll === 1) {
          nowMs += (1 + random(900)) * 1000
          continue
        }
        const ledger = ledgerOf(marks, nowMs)
        const decision = decide({ standing, event: isHeld ? { kind: "wake" } : { kind: "idle" }, ladder: WORKERS, fence, ledger })
        if (decision.kind === "move") standing = { ...standing, route: decision.to }
        isHeld = decision.kind === "hold"
        const best = rungs.find((rung) => !isExhausted(rung, ledger))
        expect(allowed(fence, standing.route)).toBeUndefined()
        if (decision.kind === "hold") {
          expect(best).toBeUndefined()
          const ends = rungs.flatMap((rung) => isExhausted(rung, ledger) ? [freeAt(rung, ledger)] : []).filter((end): end is number => end !== null)
          expect(decision.until).toBe(ends.length === 0 ? null : Math.min(...ends))
          expect(soonestFreeAt(rungs, ledger)).toBe(decision.until)
        } else {
          expect(best).toBeDefined()
          expect(isSameAccount(standing.route, best!)).toBe(true)
        }
      }
    }
  })
})

describe("a move between credentials of the same program", () => {
  const SOL = { provider: "litellm", modelId: "openai/us/gpt-6.1-sol" } as const
  const ON_SOL: Route = { ...TEND_BASE, model: SOL, effort: "xhigh" }
  const NOW = Date.parse("2026-11-09T15:00:00.000Z")
  const baseSpent = ledgerOf([{ program: "pi", account: "tend-base", window: "budget", until: "2026-11-10T00:00:00.000Z" }], NOW)

  test("a spent tend-base moves to tend-backup wearing the model and thinking level the conversation runs, not the rung's", () => {
    expect(decide({ standing: { route: ON_SOL, home: { kind: "ladder", ladder: "us-only" } }, event: { kind: "limit", limit: spent("budget") }, ladder: US_ONLY, fence: ALLOW_EVERYTHING, ledger: baseSpent }))
      .toEqual({ kind: "move", to: { ...TEND_BACKUP, model: SOL, effort: "xhigh" }, why: { kind: "left", limit: spent("budget") } })
  })

  test("a spawn asked onto a spent tend-base wakes onto tend-backup with the model and thinking level it asked for", () => {
    expect(decide({ standing: { route: ON_SOL, home: undefined }, event: { kind: "wake" }, ladder: US_ONLY, fence: ALLOW_EVERYTHING, ledger: baseSpent }))
      .toEqual({ kind: "move", to: { ...TEND_BACKUP, model: SOL, effort: "xhigh" }, why: { kind: "freed" } })
  })

  test("the way back to a freed tend-base keeps the model too", () => {
    const onBackup: Route = { ...TEND_BACKUP, model: SOL, effort: "xhigh" }
    expect(decide({ standing: { route: onBackup, home: { kind: "ladder", ladder: "us-only" } }, event: { kind: "idle" }, ladder: US_ONLY, fence: ALLOW_EVERYTHING, ledger: ledgerOf([], NOW) }))
      .toEqual({ kind: "move", to: { ...TEND_BASE, model: SOL, effort: "xhigh" }, why: { kind: "freed" } })
  })

  test("only when tend-backup cannot run the model does it wear the rung's model, keeping the thinking level and saying why", () => {
    const refusalOf = (route: Route): string | undefined =>
      route.account === "tend-backup" && route.model?.modelId === SOL.modelId ? "GPT 6.1 Sol costs $10.00 per 1M input tokens; Workers allows at most $5.00" : undefined
    expect(decide({ standing: { route: ON_SOL, home: undefined }, event: { kind: "limit", limit: spent("budget") }, ladder: US_ONLY, fence: ALLOW_EVERYTHING, ledger: baseSpent, refusalOf }))
      .toEqual({
        kind: "move",
        to: { ...TEND_BACKUP, effort: "xhigh" },
        why: { kind: "left", limit: spent("budget") },
        modelChanged: "pi tend-backup cannot run litellm/openai/us/gpt-6.1-sol (GPT 6.1 Sol costs $10.00 per 1M input tokens; Workers allows at most $5.00), so it runs its rung's litellm/anthropic/us/claude-opus-5-5",
      })
  })

  test("a fence that denies the model's provider on the rung is a reason it cannot run it", () => {
    const ON_KIMI: Route = { ...TEND_BASE, model: { provider: "fireworks", modelId: "kimi-k3" } }
    expect(decide({ standing: { route: ON_KIMI, home: undefined }, event: { kind: "limit", limit: spent("budget") }, ladder: US_ONLY, fence: { providers: { deny: ["fireworks"] } }, ledger: baseSpent }))
      .toMatchObject({ kind: "move", to: TEND_BACKUP, modelChanged: 'pi tend-backup cannot run fireworks/kimi-k3 (the provider "fireworks" is outside its fence), so it runs its rung\'s litellm/anthropic/us/claude-opus-5-5' })
  })

  test("a subscription's model is not carried onto a key: it would spend the subscription the conversation is leaving", () => {
    const sol: Route = { program: "pi", account: "chatgpt", model: { provider: "openai-codex", modelId: "gpt-6.1-sol" }, effort: "xhigh" }
    const subscriptionSpent = ledgerOf([{ program: "pi", account: "chatgpt", window: "five_hour", until: "2026-11-09T20:00:00.000Z" }], NOW)
    expect(decide({ standing: { route: sol, home: undefined }, event: { kind: "limit", limit: spent("five_hour") }, ladder: { ...US_ONLY, rungs: [sol, TEND_BACKUP] }, fence: ALLOW_EVERYTHING, ledger: subscriptionSpent }))
      .toEqual({
        kind: "move",
        to: { ...TEND_BACKUP, effort: "xhigh" },
        why: { kind: "left", limit: spent("five_hour") },
        modelChanged: "pi tend-backup cannot run openai-codex/gpt-6.1-sol (openai-codex models run only on their subscription), so it runs its rung's litellm/anthropic/us/claude-opus-5-5",
      })
  })

  test("a move onto another program wears that rung's model and thinking level", () => {
    const onWork: Route = { ...WORK, model: { modelId: "claude-sonnet-5" }, effort: "high" }
    expect(decide({ standing: { route: onWork, home: WORKERS_HOME }, event: { kind: "limit", limit: spent("seven_day") }, ladder: { ...WORKERS, rungs: [WORK, TEND_BASE] }, fence: ALLOW_EVERYTHING, ledger: ledgerOf([{ program: "claude-code", account: "work", window: "seven_day", until: "2026-11-15T00:00:00.000Z" }], NOW) }))
      .toEqual({ kind: "move", to: TEND_BASE, why: { kind: "left", limit: spent("seven_day") } })
  })
})

describe("a missing model and a provider outage move a conversation on", () => {
  const NOW = Date.parse("2026-11-13T23:00:00Z")
  const FLASH: Route = { program: "pi", account: "tend-prs", model: { provider: "litellm", modelId: "fireworks/global/deepseek-v4-1-flash" } }
  const LUNA: Route = { ...FLASH, model: { provider: "litellm", modelId: "openai/us/gpt-5.6-luna" } }
  const BACKUP: Route = { ...FLASH, account: "tend-backup" }
  const SAME_KEY: Ladder = { rungs: [FLASH, LUNA, BACKUP], rules: RULES }
  const MISSING = spent("model_missing")

  test("a 404 marks only that model on its key, so another model on the same key is still free", () => {
    const mark = markLeft(FLASH, MISSING, NOW, BUDGET_AT_MIDNIGHT_UTC, true)
    expect(mark).toMatchObject({ program: "pi", account: "tend-prs", window: "model_missing", until: null, model: "litellm/fireworks/global/deepseek-v4-1-flash" })
    const ledger = ledgerOf([mark], NOW)
    expect(isExhausted(FLASH, ledger)).toBe(true)
    expect(isExhausted(LUNA, ledger)).toBe(false)
    expect(decide({ standing: { route: FLASH, home: undefined }, event: { kind: "limit", limit: MISSING }, ladder: SAME_KEY, fence: ALLOW_EVERYTHING, ledger })).toEqual({ kind: "move", to: LUNA, why: { kind: "left", limit: MISSING } })
  })

  test("a missing model is never carried onto the next rung of the same program", () => {
    const ladder: Ladder = { rungs: [FLASH, BACKUP], rules: RULES }
    const odd: Route = { ...FLASH, model: { provider: "litellm", modelId: "fireworks/global/deepseek-v9" } }
    const ledger = ledgerOf([markLeft(odd, MISSING, NOW, [], false)], NOW)
    const decision = decide({ standing: { route: odd, home: undefined }, event: { kind: "limit", limit: MISSING }, ladder, fence: ALLOW_EVERYTHING, ledger })
    expect(decision).toMatchObject({ kind: "move", to: FLASH })
  })

  test("a Workers conversation whose model is missing on work moves to the next rung", () => {
    const ledger = ledgerOf([markLeft(WORK, MISSING, NOW, [], false)], NOW)
    expect(decide({ standing: { route: WORK, home: WORKERS_HOME }, event: { kind: "limit", limit: MISSING }, ladder: WORKERS, fence: ALLOW_EVERYTHING, ledger })).toEqual({ kind: "move", to: PERSONAL, why: { kind: "left", limit: MISSING } })
  })

  test("an outage marks the key for a short window, even on a probed key, and the window expires", () => {
    const OUT = spent("outage")
    const mark = markLeft(FLASH, OUT, NOW, BUDGET_AT_MIDNIGHT_UTC, true)
    expect(mark).toMatchObject({ window: "outage", until: iso(NOW + OUTAGE_HOLD_MS) })
    expect(mark.model).toBeUndefined()
    expect(OUTAGE_HOLD_MS).toBe(5 * 60_000)
    const ladder: Ladder = { rungs: [FLASH, BACKUP], rules: RULES }
    expect(decide({ standing: { route: FLASH, home: undefined }, event: { kind: "limit", limit: OUT }, ladder, fence: ALLOW_EVERYTHING, ledger: ledgerOf([mark], NOW) })).toMatchObject({ kind: "move", to: BACKUP })
    expect(isExhausted(FLASH, ledgerOf([mark], NOW + OUTAGE_HOLD_MS - 1))).toBe(true)
    expect(isExhausted(FLASH, ledgerOf([mark], NOW + OUTAGE_HOLD_MS))).toBe(false)
  })
})
