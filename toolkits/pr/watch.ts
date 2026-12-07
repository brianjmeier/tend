import { refusal, type ListenerDeclaration, type Outcome, type Tend } from "tend"

import { client } from "../github/client"
import type { PrFacts } from "../github/facts"
import { askAgain } from "./asking"
import { callerOf, heldByCaller, type Held } from "./holder"
import { BOT_NUDGE } from "./landing"
import { askOnClock, BOT_ASK, nudgeOnClock, settingOf } from "./nudge"
import { fresh } from "./reads"
import { readRecord, type PrRecord } from "./record"
import { rulingsOf } from "./rulings"
import { markStand, standOf } from "./stand"
import { waitsNow } from "./waits"

export const WATCH_LOOK_MS = 15 * 60_000

const SETTLED: Outcome = { kind: "settled" }

const asksOnClock = (tend: Tend, held: Held, facts: PrFacts, record: PrRecord): Promise<Outcome> => {
  const ask = settingOf(tend, BOT_ASK)
  const resolve = settingOf(tend, BOT_NUDGE)
  if (ask !== "") return askOnClock(tend, held, facts, record, ask, resolve)
  return resolve === "" ? Promise.resolve(SETTLED) : nudgeOnClock(tend, held, facts, record, resolve)
}

const watch = async (tend: Tend, held: Held): Promise<Outcome> => {
  const found = await fresh(client(tend), held)
  if (found.kind !== "found") return { kind: "failed", refusal: refusal(found.refusing, found.why) }
  const kept = await readRecord(tend, held)
  if (kept.kind === "refused") return { kind: "failed", refusal: refusal(kept.refusing, kept.why) }
  const ruled = rulingsOf(tend)
  if (ruled.kind === "refused") return { kind: "failed", refusal: ruled.refusal }
  const outcomes = [await asksOnClock(tend, held, found.facts, kept.record), await askAgain(tend, held, found.facts)]
  const now = await readRecord(tend, held)
  const me = callerOf(tend)
  if (now.kind === "kept" && me !== null) await markStand(tend, held, standOf(me, found.facts, ruled.rulings, now.record, await waitsNow(tend, held, found.facts, now.record, ruled.rulings)))
  return outcomes.find((outcome) => outcome.kind !== "settled") ?? SETTLED
}

const watchAll = async (tend: Tend, held: readonly Held[]): Promise<Outcome> => {
  const outcomes: Outcome[] = []
  for (const one of held) outcomes.push(await watch(tend, one))
  return outcomes.find((outcome) => outcome.kind !== "settled") ?? SETTLED
}

const heldNow = async (tend: Tend): Promise<readonly Held[] | null> => {
  const held = await heldByCaller(tend)
  return held.length === 0 ? null : held
}

export const watching: ListenerDeclaration<readonly Held[]> = { id: "watch", every: WATCH_LOOK_MS, when: heldNow, then: watchAll }
