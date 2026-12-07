import { decodeWith, flag, nullable, struct, text, words, type Json, type Tend } from "tend"

import type { PrFacts } from "../github/facts"
import { gates, landBlocks } from "./gates"
import { allHeld } from "./holder"
import { short } from "./landing"
import { leftLine, PULL_REQUESTS, WAITS_ON_YOU } from "./left"
import type { PrRef } from "./reads"
import { decodeRecord, keyOf, RECORD_PREFIX, type PrRecord } from "./record"
import { rulesRefusal } from "./rules"
import { rulingsOf, type Rulings } from "./rulings"
import { WAIT_TONES, type Wait, type WaitTone } from "./waits"

export const PIPELINE = "pipeline"

export type Stage = "draft" | "checks" | "reviews" | "queue"

const STAGES: readonly Stage[] = ["draft", "checks", "reviews", "queue"]

export type Stand = { readonly head: string; readonly title: string; readonly stage: Stage; readonly short: string; readonly tone: WaitTone; readonly yours: boolean }

const STAND_PREFIX = "stand:"

const standKey = (ref: PrRef): string => `${STAND_PREFIX}${ref.owner.toLowerCase()}/${ref.repo.toLowerCase()}#${ref.number}`

const keptStand = nullable(struct<Stand>({ head: text, title: text, stage: words(STAGES), short: text, tone: words(WAIT_TONES), yours: flag }))

export const readStand = async (tend: Pick<Tend, "store">, ref: PrRef): Promise<Stand | null> => {
  const read = decodeWith(keptStand, await tend.store.get(standKey(ref)))
  return read.kind === "decoded" ? read.value : null
}

export const READ_AS_NOTHING = "Read as needing nothing"

export const STAGE_NAMES: { readonly [S in Stage]: string } = { draft: "Draft", checks: "Checks", reviews: "Reviews", queue: "Queue" }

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

export const standOf = (facts: PrFacts, rulings: Rulings, record: PrRecord, waits: readonly Wait[]): Stand | null => {
  if (facts.state !== "open") return null
  const reached = atBar(facts, rulings, record)
  const first = waits[0] ?? null
  const said = first ?? (reached ? READY : RULES)
  return { head: facts.head, title: facts.title, stage: stageOf(facts, rulings, reached), short: said.short, tone: said.tone, yours: first === null ? reached : first.who === "you" }
}

export const markStand = async (tend: Tend, ref: PrRef, stand: Stand | null): Promise<void> => {
  if (JSON.stringify(await readStand(tend, ref)) === JSON.stringify(stand)) return
  await (stand === null ? tend.store.remove(standKey(ref)) : tend.store.put(standKey(ref), stand))
}

const leftOf = async (tend: Tend, key: string): Promise<readonly Json[]> => {
  const read = decodeRecord(key, await tend.store.get(key))
  if (read.kind === "refused") return []
  const holding = read.record.holding
  return holding !== null && holding.left !== null ? [leftLine(holding.pull, holding.left.why, holding.left.owes)] : []
}

const standingOf = async (tend: Tend, ref: PrRef): Promise<readonly Json[]> => {
  const stand = await readStand(tend, ref)
  if (stand === null) return []
  return [{ id: keyOf(ref).slice(RECORD_PREFIX.length), title: stand.title, end: short(stand.head), word: stand.short, tone: stand.tone, group: stand.yours ? WAITS_ON_YOU : STAGE_NAMES[stand.stage], tags: [], progress: null }]
}

const nothingOf = async (tend: Tend, key: string, held: ReadonlySet<string>): Promise<readonly Json[]> => {
  if (!held.has(key)) return []
  const read = decodeRecord(key, await tend.store.get(key))
  if (read.kind === "refused") return []
  const pull = key.slice(RECORD_PREFIX.length)
  return read.record.verdicts
    .filter((one) => one.verdict === "nothing")
    .map((one) => ({ id: `${pull} ${one.finding}`, title: `${one.to} on ${pull}`, end: "", word: one.why, tone: "plain", group: READ_AS_NOTHING, tags: [], progress: null }))
}

export const PIPELINE_GROUPS: readonly Json[] = [{ name: WAITS_ON_YOU, waits: true }, ...STAGES.map((stage) => ({ name: STAGE_NAMES[stage], waits: false }))]

export const pipelineOf = (lines: readonly Json[], nothing: readonly Json[] = []): Json => ({
  from: PULL_REQUESTS,
  groups: nothing.length === 0 ? PIPELINE_GROUPS : [...PIPELINE_GROUPS, { name: READ_AS_NOTHING, waits: false }],
  items: [...lines, ...nothing],
})

export const pipeline = async (tend: Tend): Promise<Json> => {
  const pulls = (await allHeld(tend)).map((one) => one.held)
  const held = new Set(pulls.map(keyOf))
  const keys = (await tend.store.keys()).filter((key) => key.startsWith(RECORD_PREFIX)).sort()
  const left = (await Promise.all(keys.map((key) => leftOf(tend, key)))).flat()
  const standing = (await Promise.all([...pulls].sort((one, other) => keyOf(one).localeCompare(keyOf(other))).map((pull) => standingOf(tend, pull)))).flat()
  const ruled = rulingsOf(tend)
  const reading = ruled.kind === "rulings" && ruled.rulings.readFirst
  const nothing = reading ? (await Promise.all(keys.map((key) => nothingOf(tend, key, held)))).flat() : []
  return pipelineOf([...left, ...standing], nothing)
}
