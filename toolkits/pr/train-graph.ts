import { ComponentId, type Json, type ListenerDeclaration, type Outcome, type Tend } from "tend"

import { client } from "../github/client"
import type { PrFacts } from "../github/facts"
import { gates, type GateName } from "./gates"
import { callerOf, holderOf, nameOf } from "./holder"
import { fresh, type PrRef } from "./reads"
import { EMPTY, keyOf, readRecord, type PrRecord } from "./record"
import { rulingsOf, type Rulings } from "./rulings"
import { named } from "./send"
import { readTrain, trainGarden, type Train } from "./train"

export const TRAIN = "train"

export const TRAIN_SOURCE = `pr.${TRAIN}`

export const TRAIN_EVERY_MS = 5 * 60_000

export const TRAIN_NAME = "The merge train"

export const TRAIN_NONE = "No pull request is on this garden's train yet."

const TRAIN_COMPONENT = ComponentId.spelled(TRAIN_SOURCE)

const TRAIN_PROPOSED = `${TRAIN_NAME}: each pull request, what it waits on and where it stands`

const PLACED_PREFIX = "train-placed:"

const MOST_WORDS = 8

const WORD_CHARS = 40

const MODE_WORDS = "· waits for you"

export type Seen = { readonly pull: PrRef; readonly facts: PrFacts | null; readonly record: PrRecord; readonly holder: string | null }

type Tone = "good" | "warn" | "waits" | "plain"

type Stands = readonly [string, Tone]

const wordsOf = (said: string): readonly string[] => said.split(/\s+/).filter((word) => word !== "")

const shortWord = (word: string): string => (word.length > WORD_CHARS ? `${word.slice(0, WORD_CHARS - 1)}…` : word)

const clipped = (said: string, most: number): string => {
  const all = wordsOf(said)
  const kept = all.length <= most ? all : [...all.slice(0, most - 1), `${all[most - 1]}…`]
  return kept.map(shortWord).join(" ")
}

const idOf = (train: Train, pull: PrRef): string => `pr-${train.members.findIndex((one) => keyOf(one.pull) === keyOf(pull)) + 1}`

const sameRepository = (one: PrRef, other: PrRef): boolean => one.owner.toLowerCase() === other.owner.toLowerCase() && one.repo.toLowerCase() === other.repo.toLowerCase()

const ciWords = (facts: PrFacts): Stands => {
  if (facts.ci === "red") return ["CI red", "warn"]
  if (facts.ci === "running") return ["CI running", "plain"]
  return ["no CI yet", "plain"]
}

const GATE_WORDS: { readonly [G in GateName]: (facts: PrFacts) => Stands } = {
  readWhole: () => ["reviews partly read", "plain"],
  approved: () => ["needs approval", "waits"],
  changesAnswered: () => ["changes asked", "warn"],
  ciGreen: ciWords,
  noConflict: (facts) => (facts.mergeable === "CONFLICTING" ? ["conflicts", "warn"] : ["checking conflicts", "plain"]),
  ready: () => ["draft", "plain"],
  unstacked: () => ["stacked", "waits"],
  notAdr: () => ["ADR: yours", "waits"],
}

const mergedIn = (seen: readonly Seen[], one: Seen): readonly number[] => [
  ...(one.record.rules?.merged ?? []),
  ...seen.flatMap((other) => (other.facts?.state === "merged" && sameRepository(other.pull, one.pull) ? [other.pull.number] : [])),
]

const waitsOn = (seen: readonly Seen[], one: Seen): number | null => {
  const merged = mergedIn(seen, one)
  return (one.record.rules?.rules ?? []).flatMap((set) => (set.rule.kind === "after" && !merged.includes(set.rule.pr) ? [set.rule.pr] : []))[0] ?? null
}

const stackedOn = (seen: readonly Seen[], one: Seen, facts: PrFacts): Stands => {
  const base = seen.find((other) => other.facts !== null && sameRepository(other.pull, one.pull) && other.facts.headRef === facts.baseRef)
  return base === undefined ? ["stacked", "waits"] : [`stacked on #${base.pull.number}`, "waits"]
}

const openStands = (seen: readonly Seen[], one: Seen, facts: PrFacts, rulings: Rulings): Stands => {
  const waiting = waitsOn(seen, one)
  const failing = gates(facts, rulings).gates.find((gate) => !gate.holds)
  if (one.record.held !== null) return ["held by you", "waits"]
  if (one.record.gates.length > 0) return ["gated", "waits"]
  if (waiting !== null) return [`waits on #${waiting}`, "waits"]
  if (facts.defaultBranch !== null && facts.baseRef !== facts.defaultBranch) return stackedOn(seen, one, facts)
  if (facts.queuePosition !== null) return ["in merge queue", "plain"]
  return failing === undefined ? ["ready to merge", "waits"] : GATE_WORDS[failing.gate](facts)
}

const standsOf = (seen: readonly Seen[], one: Seen, rulings: Rulings): Stands => {
  if (one.facts === null) return ["cannot be read", "warn"]
  if (one.facts.state === "merged") return ["merged", "good"]
  if (one.facts.state === "closed") return ["closed unmerged", "warn"]
  return openStands(seen, one, one.facts, rulings)
}

const titleOf = (one: Seen): string => (one.facts === null ? named(one.pull) : clipped(`#${one.pull.number} ${one.facts.title}`, MOST_WORDS))

const lineOf = (one: Seen): string => `${clipped(one.holder ?? "nobody", MOST_WORDS - wordsOf(MODE_WORDS).length - 1)} holds ${MODE_WORDS}`

export const drawTrain = (train: Train, seen: readonly Seen[], rulings: Rulings): Json => ({
  name: TRAIN_NAME,
  none: TRAIN_NONE,
  nodes: seen.map((one) => [idOf(train, one.pull), titleOf(one), lineOf(one), [...standsOf(seen, one, rulings)], ""]),
  edges: train.edges.map((one) => [idOf(train, one.from), idOf(train, one.to), one.kind]),
})

const seenOf = async (tend: Tend, pull: PrRef): Promise<Seen> => {
  const found = await fresh(client(tend), pull)
  const kept = await readRecord(tend, pull)
  const record = kept.kind === "kept" ? kept.record : EMPTY
  const holder = holderOf(tend, record.holding)
  return { pull, facts: found.kind === "found" ? found.facts : null, record, holder: holder === null ? null : nameOf(tend, holder) }
}

export const trainGraph = async (tend: Tend): Promise<Json> => {
  const read = await readTrain(tend)
  const ruled = rulingsOf(tend)
  if (read.kind === "refused") throw new Error(read.why)
  if (ruled.kind === "refused") throw new Error(`the pr rulings could not be read: ${ruled.refusal.why}`)
  const seen: Seen[] = []
  for (const one of read.train.members) seen.push(await seenOf(tend, one.pull))
  return drawTrain(read.train, seen, ruled.rulings)
}

const placedKey = (tend: Tend): string => `${PLACED_PREFIX}${trainGarden(tend)}`

const headsAlone = (tend: Tend): boolean => {
  const me = callerOf(tend)
  return me !== null && me === trainGarden(tend)
}

export const placeTrain = async (tend: Tend): Promise<void> => {
  const me = callerOf(tend)
  const key = placedKey(tend)
  if (me === null || !headsAlone(tend) || (await tend.store.get(key)) !== null) return
  const board = tend.board(me)
  if (board.kind === "refused") return
  const row = Math.max(1, ...board.regions.map((region) => region.area.row + region.area.rows))
  const proposed = await tend.propose({ kind: "add", region: { id: TRAIN, title: TRAIN_PROPOSED, area: { column: 1, row, columns: 12, rows: 1 }, component: TRAIN_COMPONENT } })
  if (proposed.kind === "done") await tend.store.update(key, () => true)
}

const unplaced = async (tend: Tend): Promise<true | null> => {
  if (!headsAlone(tend) || (await tend.store.get(placedKey(tend))) !== null) return null
  const read = await readTrain(tend)
  return read.kind === "train" && read.train.members.length > 0 ? true : null
}

const SETTLED: Outcome = { kind: "settled" }

export const placing: ListenerDeclaration<true> = {
  id: "place-train",
  every: TRAIN_EVERY_MS,
  when: unplaced,
  then: async (tend) => {
    await placeTrain(tend)
    return SETTLED
  },
}
