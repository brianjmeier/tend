import { generationOf, onRoute, type Ledger } from "./lib/rules-engine"
import { isRecord } from "./lib/decode"
import type { Head } from "./facts"
import type { BotRounds } from "./memory"

export const BOT_ONLY_ROUND = "bot-only-round"

/** What a person said about a PR's bot findings: the fix round a press cleared the count from, what was dismissed at which head, the rulings, and the head the lead last heard of a pause. */
export type KeptBotRounds = { resetFrom: number; dismissed: { head: Head; ids: readonly string[] } | null; rulings: readonly string[]; told: Head | null }
export const NO_KEPT_BOT_ROUNDS: KeptBotRounds = { resetFrom: 0, dismissed: null, rulings: [], told: null }

export const botRoundsPath = (statePath: string) => `${statePath}.bot-rounds.json`
export const botRoundsText = (kept: ReadonlyMap<number, KeptBotRounds>) => JSON.stringify({ version: 1, prs: Object.fromEntries(kept) })

const isStrings = (value: unknown): value is readonly string[] => Array.isArray(value) && value.every((each) => typeof each === "string")
const isDismissed = (value: unknown): value is KeptBotRounds["dismissed"] => value === null || (isRecord(value) && typeof value.head === "string" && isStrings(value.ids))
const isKept = (value: unknown): value is KeptBotRounds =>
  isRecord(value) && typeof value.resetFrom === "number" && isDismissed(value.dismissed) && isStrings(value.rulings) && (value.told === null || typeof value.told === "string")

export const readBotRounds = (text: string | null): Map<number, KeptBotRounds> => {
  if (text === null) return new Map()
  const value: unknown = JSON.parse(text)
  if (!isRecord(value) || value.version !== 1 || !isRecord(value.prs)) throw new Error("Invalid PR bot rounds file.")
  const kept = new Map<number, KeptBotRounds>()
  for (const [key, each] of Object.entries(value.prs)) {
    const pr = Number(key)
    if (!Number.isSafeInteger(pr) || pr <= 0 || !isKept(each)) throw new Error("Invalid PR bot rounds file.")
    kept.set(pr, each)
  }
  return kept
}

/** The bot-only rounds finished in a row on a PR's fix route, newest first: a round owed for anything else ends the run, one still going or abandoned adds nothing. */
const botOnlyRoundsOf = (ledger: Ledger, route: string, resetFrom: number): number => {
  let rounds = 0
  for (const assignment of onRoute(ledger, route).assignments.slice(resetFrom).reverse()) {
    if (assignment.status === "abandoned") continue
    if (!assignment.ids.includes(BOT_ONLY_ROUND)) return rounds
    if (assignment.status === "completed") rounds += 1
  }
  return rounds
}

export const fixRoundsOn = (ledger: Ledger, route: string): number => onRoute(ledger, route).assignments.length

export const botRoundsFrom = (ledger: Ledger, route: string, head: Head, kept: KeptBotRounds, limit: number): BotRounds => {
  const generation = generationOf(ledger, route)
  const credited = onRoute(ledger, route).receipts.filter((receipt) => receipt.generation === generation && receipt.scope === head).map((receipt) => receipt.id)
  return { count: botOnlyRoundsOf(ledger, route, kept.resetFrom), limit, credited, dismissed: kept.dismissed?.head === head ? kept.dismissed.ids : [], rulings: kept.rulings }
}
