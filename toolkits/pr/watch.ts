import { refusal, text, type ListenerDeclaration, type Outcome, type Tend } from "tend"

import { client, type Client } from "../github/client"
import { markBar } from "./bar"
import { heldBy, type Held } from "./holder"
import { BOT_NUDGE } from "./landing"
import { nudgeOnClock } from "./nudge"
import { fresh, type Found } from "./reads"
import { readRecord } from "./record"
import { rulingsOf } from "./rulings"
import { seenLately } from "./seen"

export const WATCH_LOOK_MS = 15 * 60_000

const SETTLED: Outcome = { kind: "settled" }

const nudgeOf = (tend: Tend): string => {
  const read = tend.setting(BOT_NUDGE, text)
  return read.kind === "value" ? read.value.trim() : ""
}

const factsOf = async (tend: Tend, github: Client, held: Held): Promise<Found> => {
  const lately = await seenLately(tend, held)
  return lately === null ? fresh(github, held) : { kind: "found", facts: lately }
}

const watch = async (tend: Tend, held: Held): Promise<Outcome> => {
  const github = client(tend)
  const found = await factsOf(tend, github, held)
  if (found.kind !== "found") return { kind: "failed", refusal: refusal(found.refusing, found.why) }
  const kept = await readRecord(tend, held)
  if (kept.kind === "refused") return { kind: "failed", refusal: refusal(kept.refusing, kept.why) }
  const ruled = rulingsOf(tend)
  if (ruled.kind === "refused") return { kind: "failed", refusal: ruled.refusal }
  await markBar(tend, held, found.facts, ruled.rulings, kept.record)
  const nudge = nudgeOf(tend)
  return nudge === "" ? SETTLED : nudgeOnClock(tend, github, held, found.facts, kept.record, nudge)
}

export const watching: ListenerDeclaration<Held> = { id: "watch", every: WATCH_LOOK_MS, when: async (tend) => heldBy(tend), then: watch }
