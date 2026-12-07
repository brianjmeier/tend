import { decodeWith, flag, nullable, struct, text, words, type Tend } from "tend"

import type { PrFacts } from "../github/facts"
import { gates, landBlocks } from "./gates"
import type { PrRef } from "./reads"
import type { PrRecord } from "./record"
import { rulesRefusal } from "./rules"
import type { Rulings } from "./rulings"
import { WAIT_TONES, type Wait, type WaitTone } from "./waits"

export type Stage = "draft" | "checks" | "reviews" | "queue"

export const STAGES: readonly Stage[] = ["draft", "checks", "reviews", "queue"]

export type Stand = { readonly by: string; readonly head: string; readonly title: string; readonly stage: Stage; readonly short: string; readonly tone: WaitTone; readonly yours: boolean }

const standKey = (ref: PrRef): string => `stand:${ref.owner.toLowerCase()}/${ref.repo.toLowerCase()}#${ref.number}`

const kept = nullable(struct<Stand>({ by: text, head: text, title: text, stage: words(STAGES), short: text, tone: words(WAIT_TONES), yours: flag }))

export const readStand = async (tend: Pick<Tend, "store">, ref: PrRef): Promise<Stand | null> => {
  const read = decodeWith(kept, await tend.store.get(standKey(ref)))
  return read.kind === "decoded" ? read.value : null
}

export const markStand = async (tend: Tend, ref: PrRef, stand: Stand | null): Promise<void> => {
  if (JSON.stringify(await readStand(tend, ref)) === JSON.stringify(stand)) return
  await (stand === null ? tend.store.remove(standKey(ref)) : tend.store.put(standKey(ref), stand))
}

export const READY: Pick<Wait, "short" | "tone"> = { short: "ready to merge", tone: "waits" }

const RULES: Pick<Wait, "short" | "tone"> = { short: "merge rules unmet", tone: "plain" }

export const atBar = (facts: PrFacts, rulings: Rulings, record: PrRecord): boolean =>
  facts.state === "open" && landBlocks(facts, rulings, true).length === 0 && rulesRefusal(facts.number, record.rules, facts.head) === null && record.gates.length === 0 && record.held === null

const CHECKING = new Set(["ciGreen", "noConflict"])

const stageOf = (facts: PrFacts, rulings: Rulings, reached: boolean): Stage => {
  if (facts.draft) return "draft"
  if (facts.queuePosition !== null || reached) return "queue"
  return gates(facts, rulings).gates.some((one) => !one.holds && CHECKING.has(one.gate)) ? "checks" : "reviews"
}

export const standOf = (by: string, facts: PrFacts, rulings: Rulings, record: PrRecord, waits: readonly Wait[]): Stand | null => {
  if (facts.state !== "open") return null
  const reached = atBar(facts, rulings, record)
  const said = waits[0] ?? (reached ? READY : RULES)
  return { by, head: facts.head, title: facts.title, stage: stageOf(facts, rulings, reached), short: said.short, tone: said.tone, yours: waits.length === 0 ? reached : waits.some((one) => one.who === "you") }
}
