import { limitKindWords, MODEL_FACT, type At, type Fact, type LimitShown } from "../../../../packages/protocol/src/index"
import type { RingShown, RingTone } from "../kit/usage-ring"
import { instantWords, type ViewerClock } from "../transcript/turn-time"

export type PrintLine = { readonly facts: readonly string[]; readonly rings: readonly RingShown[] }

export const NO_PRINT_LINE: PrintLine = { facts: [], rings: [] }

export const USAGE_NEAR = 0.8

export const CONTEXT_NEAR = 0.9

export type Teller = { readonly name: string; readonly program: string; readonly account: string | null; readonly fallbacks: boolean }

const PLAIN_VALUE: ReadonlySet<string> = new Set(["cost", "outputRate"])

const factWords = (fact: Fact): string => (PLAIN_VALUE.has(fact.id) ? fact.value : `${fact.label} ${fact.value}`)

const tokens = (count: number): string => {
  if (count < 1000) return String(count)
  const [size, unit] = count < 1_000_000 ? [count / 1000, "k"] : [count / 1_000_000, "M"]
  return `${size >= 100 ? Math.round(size) : Number(size.toFixed(1))}${unit}`
}

const usageTone = (share: number): RingTone => (share >= USAGE_NEAR ? "near" : "calm")

const contextRing = (fact: Fact, who: Teller): RingShown | null => {
  const gauge = fact.gauge
  if (gauge === null) return null
  const share = gauge.percent / 100
  const near = share >= CONTEXT_NEAR
  return {
    kind: "context",
    share,
    tone: near ? "near" : "calm",
    says: near ? `${who.name}'s memory of this conversation is nearly full. Soon it will let go of the oldest parts.` : `${who.name} has used ${gauge.percent}% of what it can keep in mind.`,
    detail: gauge.used === null || gauge.size === null ? `${gauge.percent}% of its context` : `${tokens(gauge.used)} of ${tokens(gauge.size)} tokens`,
  }
}

const ALLOWANCE: Readonly<Record<string, string>> = { "weekly limit": "weekly allowance", "five-hour window": "five-hour allowance" }

const allowanceOf = (window: string, reason: string | null): string => {
  const kind = limitKindWords(window, reason)
  return ALLOWANCE[kind] ?? kind
}

const whenOf = (at: At, now: number, clock: ViewerClock): string => instantWords(Date.parse(at), now, clock)

const usageRing = (limit: LimitShown, who: Teller, now: number, clock: ViewerClock): RingShown => {
  const account = who.account ?? who.program
  if (limit.kind === "warning") {
    const share = limit.utilization
    const percent = Math.round(share * 100)
    const low = share >= USAGE_NEAR ? ", so it's getting low" : ""
    const refills = limit.resets === null ? "" : ` It refills at ${whenOf(limit.resets, now, clock)}.`
    return { kind: "usage", share, tone: usageTone(share), says: `${who.program}'s ${allowanceOf(limit.window, null)} is ${percent}% used${low}.${refills}`, detail: account }
  }
  if (limit.then.kind === "moved") return { kind: "usage", share: 1, tone: usageTone(1), says: `${who.program}'s ${allowanceOf(limit.limit, limit.reason)} is used up, so this conversation moved to ${limit.then.to}.`, detail: limit.account }
  const back = limit.frees === null ? " No time is known for one to come back." : ` ${who.program}'s comes back at ${whenOf(limit.frees, now, clock)}.`
  return { kind: "usage", share: 1, tone: "out", says: `Every allowance is used up, so nothing can run.${back}`, detail: who.fallbacks ? `${limit.account}, and every fallback after it` : limit.account }
}

export const printLineOf = (facts: readonly Fact[], limit: LimitShown | null, who: Teller, now: number, clock: ViewerClock): PrintLine => {
  const context = facts.find((fact) => fact.id === "context") ?? null
  const ring = context === null ? null : contextRing(context, who)
  return {
    facts: facts.filter((fact) => fact.id !== MODEL_FACT && (ring === null || fact !== context)).map(factWords),
    rings: [...(ring === null ? [] : [ring]), ...(limit === null ? [] : [usageRing(limit, who, now, clock)])],
  }
}
