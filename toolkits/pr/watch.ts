import { refusal, text, type ListenerDeclaration, type Outcome, type Tend } from "tend"

import { client } from "../github/client"
import { markBar } from "./bar"
import { heldByCaller, type Held } from "./holder"
import { BOT_NUDGE } from "./landing"
import { nudgeOnClock } from "./nudge"
import { fresh } from "./reads"
import { readRecord } from "./record"
import { rulingsOf } from "./rulings"

export const WATCH_LOOK_MS = 15 * 60_000

const SETTLED: Outcome = { kind: "settled" }

const nudgeOf = (tend: Tend): string => {
  const read = tend.setting(BOT_NUDGE, text)
  return read.kind === "value" ? read.value.trim() : ""
}

const watch = async (tend: Tend, held: Held): Promise<Outcome> => {
  const found = await fresh(client(tend), held)
  if (found.kind !== "found") return { kind: "failed", refusal: refusal(found.refusing, found.why) }
  const kept = await readRecord(tend, held)
  if (kept.kind === "refused") return { kind: "failed", refusal: refusal(kept.refusing, kept.why) }
  const ruled = rulingsOf(tend)
  if (ruled.kind === "refused") return { kind: "failed", refusal: ruled.refusal }
  await markBar(tend, held, found.facts, ruled.rulings, kept.record)
  const nudge = nudgeOf(tend)
  return nudge === "" ? SETTLED : nudgeOnClock(tend, held, found.facts, kept.record, nudge)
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
