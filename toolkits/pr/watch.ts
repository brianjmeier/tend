import { refusal, type ListenerDeclaration, type Outcome, type Tend } from "tend"

import { client } from "../github/client"
import type { PrFacts } from "../github/facts"
import { askAgain } from "./asking"
import { callerOf, tendedByCaller, type Tended } from "./tender"
import { BOT_NUDGE } from "./landing"
import { askOnClock, BOT_ASK, nudgeOnClock, settingOf } from "./nudge"
import { fresh } from "./reads"
import { readRecord, type PrRecord } from "./record"
import { endStale, staleReadings, type Stale } from "./reading"
import { rulingsOf } from "./rulings"
import { markStand, standOf } from "./stand"
import { waitsNow } from "./waits"
import { finishWord } from "./word-status"

export const WATCH_LOOK_MS = 15 * 60_000

const SETTLED: Outcome = { kind: "settled" }

const asksOnClock = (tend: Tend, tended: Tended, facts: PrFacts, record: PrRecord): Promise<Outcome> => {
  const ask = settingOf(tend, BOT_ASK)
  const resolve = settingOf(tend, BOT_NUDGE)
  if (ask !== "") return askOnClock(tend, tended, facts, record, ask, resolve)
  return resolve === "" ? Promise.resolve(SETTLED) : nudgeOnClock(tend, tended, facts, record, resolve)
}

const watch = async (tend: Tend, tended: Tended): Promise<Outcome> => {
  const found = await fresh(client(tend), tended)
  if (found.kind !== "found") return found.missingPull ? SETTLED : { kind: "failed", refusal: refusal(found.refusing, found.why) }
  const kept = await readRecord(tend, tended)
  if (kept.kind === "refused") return { kind: "failed", refusal: refusal(kept.refusing, kept.why) }
  const ruled = rulingsOf(tend)
  if (ruled.kind === "refused") return { kind: "failed", refusal: ruled.refusal }
  const outcomes = [await asksOnClock(tend, tended, found.facts, kept.record), await askAgain(tend, tended, found.facts)]
  const now = await readRecord(tend, tended)
  const me = callerOf(tend)
  if (now.kind === "kept" && me !== null) {
    if (found.facts.state === "open") await markStand(tend, tended, standOf(me, tend.world.clock.now(), found.facts, ruled.rulings, await waitsNow(tend, tended, found.facts, now.record, ruled.rulings)))
    else await finishWord(tend, tended, now.record.tending, found.facts.state)
  }
  return outcomes.find((outcome) => outcome.kind !== "settled") ?? SETTLED
}

const watchAll = async (tend: Tend, tended: readonly Tended[]): Promise<Outcome> => {
  const outcomes: Outcome[] = []
  for (const one of tended) outcomes.push(await watch(tend, one))
  return outcomes.find((outcome) => outcome.kind !== "settled") ?? SETTLED
}

type Watched = { readonly tended: readonly Tended[]; readonly stale: readonly Stale[] }

const watchedNow = async (tend: Tend): Promise<Watched | null> => {
  const tended = await tendedByCaller(tend)
  const stale = await staleReadings(tend)
  return tended.length === 0 && stale.length === 0 ? null : { tended, stale }
}

const watchThen = async (tend: Tend, watched: Watched): Promise<Outcome> => {
  const outcomes = [await endStale(tend, watched.stale), await watchAll(tend, watched.tended)]
  return outcomes.find((outcome) => outcome.kind !== "settled") ?? SETTLED
}

export const watching: ListenerDeclaration<Watched> = { id: "watch", every: WATCH_LOOK_MS, when: watchedNow, then: watchThen }
