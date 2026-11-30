import type { Json, Tend } from "tend"

import type { PrFacts } from "../github/facts"
import { landBlocks } from "./gates"
import { leftLine, PULL_REQUESTS } from "./left"
import { allHeld } from "./holder"
import { short } from "./landing"
import type { PrRef } from "./reads"
import { change, decodeRecord, keyOf, RECORD_PREFIX, type PrRecord } from "./record"
import { rulesRefusal } from "./rules"
import type { Rulings } from "./rulings"

export const LANDABLE = "landable"

export { PULL_REQUESTS }

export const BAR_WORDS = "every gate and merge rule holds at this head: it may merge"

export const atBar = (facts: PrFacts, rulings: Rulings, record: PrRecord): boolean =>
  facts.state === "open" && landBlocks(facts, rulings, true).length === 0 && rulesRefusal(facts.number, record.rules, facts.head) === null && record.gates.length === 0 && record.held === null

export const markBar = async (tend: Tend, ref: PrRef, facts: PrFacts, rulings: Rulings, record: PrRecord): Promise<void> => {
  const reached = atBar(facts, rulings, record)
  if (reached && record.bar?.head === facts.head) return
  if (!reached && record.bar === null) return
  const bar = reached ? { head: facts.head, title: facts.title } : null
  await change(tend, ref, (now) => ({ record: { ...now, bar }, value: null }))
}

const lineOf = async (tend: Tend, key: string, held: ReadonlySet<string>): Promise<readonly Json[]> => {
  const read = decodeRecord(key, await tend.store.get(key))
  if (read.kind === "refused") return []
  const holding = read.record.holding
  if (holding !== null && holding.left !== null) return [leftLine(holding.pull, holding.left.why, holding.left.owes)]
  if (read.record.bar === null || !held.has(key)) return []
  return [{ id: key.slice(RECORD_PREFIX.length), title: read.record.bar.title, end: short(read.record.bar.head), word: BAR_WORDS, tone: "ok", group: PULL_REQUESTS, tags: [], progress: null }]
}

export const landable = async (tend: Tend): Promise<Json> => {
  const held = new Set((await allHeld(tend)).map((one) => keyOf(one.held)))
  const keys = (await tend.store.keys()).filter((key) => key.startsWith(RECORD_PREFIX)).sort()
  return { from: PULL_REQUESTS, groups: [{ name: PULL_REQUESTS, waits: false }], items: (await Promise.all(keys.map((key) => lineOf(tend, key, held)))).flat() }
}
