import { generationOf, onRoute, type Ledger } from "../rules-engine"
import { isRecord } from "../decode"
import type { Head } from "./facts"
import type { BotRounds } from "./memory"

export const BOT_ONLY_ROUND = "bot-only-round"

/** What a person said about a PR's bot findings: the fix round a press cleared the count from, what was dismissed, the rulings, whether the fixer paused at its limit until Brian chooses, and whether the lead heard of that pause. */
export type KeptBotRounds = { resetFrom: number; dismissed: readonly string[]; rulings: readonly string[]; paused: boolean; told: boolean }
export const NO_KEPT_BOT_ROUNDS: KeptBotRounds = { resetFrom: 0, dismissed: [], rulings: [], paused: false, told: false }

export const botRoundsPath = (statePath: string) => `${statePath}.bot-rounds.json`
export const botRoundsText = (kept: ReadonlyMap<number, KeptBotRounds>) => JSON.stringify({ version: 2, prs: Object.fromEntries(kept) })

const isStrings = (value: unknown): value is readonly string[] => Array.isArray(value) && value.every((each) => typeof each === "string")
const isKept = (value: unknown): value is KeptBotRounds =>
  isRecord(value) && typeof value.resetFrom === "number" && isStrings(value.dismissed) && isStrings(value.rulings) && typeof value.paused === "boolean" && typeof value.told === "boolean"
const isFirstKept = (value: unknown): value is { resetFrom: number; dismissed: { ids: readonly string[] } | null; rulings: readonly string[] } =>
  isRecord(value) && typeof value.resetFrom === "number" && (value.dismissed === null || (isRecord(value.dismissed) && isStrings(value.dismissed.ids))) && isStrings(value.rulings)
const keptOf = (version: unknown, value: unknown): KeptBotRounds | null => {
  if (version === 2) return isKept(value) ? value : null
  if (version !== 1 || !isFirstKept(value)) return null
  return { resetFrom: value.resetFrom, dismissed: value.dismissed?.ids ?? [], rulings: value.rulings, paused: false, told: false }
}

export const readBotRounds = (text: string | null): Map<number, KeptBotRounds> => {
  if (text === null) return new Map()
  const value: unknown = JSON.parse(text)
  if (!isRecord(value) || !isRecord(value.prs)) throw new Error("Invalid PR bot rounds file.")
  const kept = new Map<number, KeptBotRounds>()
  for (const [key, each] of Object.entries(value.prs)) {
    const pr = Number(key)
    const read = keptOf(value.version, each)
    if (!Number.isSafeInteger(pr) || pr <= 0 || read === null) throw new Error("Invalid PR bot rounds file.")
    kept.set(pr, read)
  }
  return kept
}

/** The bot-only rounds finished in a row on a PR's fix route, newest first: a round owed for anything else ends the run, one still going or abandoned adds nothing. */
const botOnlyRoundsOf = (ledger: Ledger, route: string, resetFrom: number): number => {
  const newestFirst = onRoute(ledger, route).assignments.slice(resetFrom).filter((assignment) => assignment.status !== "abandoned").reverse()
  const ended = newestFirst.findIndex((assignment) => !assignment.ids.includes(BOT_ONLY_ROUND))
  return (ended === -1 ? newestFirst : newestFirst.slice(0, ended)).filter((assignment) => assignment.status === "completed").length
}

const isSameList = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((each, index) => each === b[index])
export const isSameBotRounds = (a: BotRounds, b: BotRounds): boolean =>
  a.count === b.count && a.limit === b.limit && isSameList(a.credited, b.credited) && isSameList(a.dismissed, b.dismissed) && isSameList(a.rulings, b.rulings)

export const fixRoundsOn = (ledger: Ledger, route: string): number => onRoute(ledger, route).assignments.length

export const botRoundsFrom = (ledger: Ledger, route: string, head: Head, kept: KeptBotRounds, limit: number): BotRounds => {
  const generation = generationOf(ledger, route)
  const credited = onRoute(ledger, route).receipts.filter((receipt) => receipt.generation === generation && receipt.scope === head).map((receipt) => receipt.id)
  const count = botOnlyRoundsOf(ledger, route, kept.resetFrom)
  return { count, limit, isPaused: kept.paused || count >= limit, credited, dismissed: kept.dismissed, rulings: kept.rulings }
}
