import { gardenHolds, type LiveWord, type Tend } from "tend"

import { allTended, sameRef } from "./tender"
import { short } from "./landing"
import type { PrRef } from "./reads"
import { readStand, STAGES, type Stage, type Stand } from "./stand"
import { BADGE_TONES } from "./waits"

export const PULL_WORD = String.raw`(?<![\w/#])#\d+\b|https://github\.com/[\w.-]+/[\w.-]+/pull/\d+`

const URL = /^https:\/\/github\.com\/([\w.-]+)\/([\w.-]+)\/pull\/(\d+)$/

const quoted = (said: string): string => JSON.stringify(said)

const readAgo = (at: number, now: number): string => {
  const minutes = Math.floor((now - at) / 60_000)
  if (minutes < 1) return "read just now"
  return minutes === 1 ? "read 1 minute ago" : `read ${minutes} minutes ago`
}

const PASSED: Readonly<Record<Stage, string>> = { draft: "out of draft", checks: "checks pass", reviews: "reviewed", queue: "queued" }

const stageBadge = (stand: Stand, stage: Stage, at: number): string => {
  const here = STAGES.indexOf(stand.stage)
  if (at < here) return `Badge(${quoted(PASSED[stage])}, "good")`
  if (at === here) return `Badge(${quoted(`${stage}: ${stand.short}`)}, ${quoted(BADGE_TONES[stand.tone])})`
  return `Badge(${quoted(`${stage} next`)}, "plain")`
}

export const cardOf = (ref: PrRef, stand: Stand, now: number): string =>
  [
    'root = Stack("stack", [head, title, stages, waits])',
    `head = Text(${quoted(`${ref.owner}/${ref.repo}#${ref.number} · ${stand.branch} at ${short(stand.head)} · ${readAgo(stand.at, now)}`)})`,
    `title = Title(${quoted(stand.title)})`,
    `stages = Stack("row", [${STAGES.map((stage, at) => stageBadge(stand, stage, at)).join(", ")}])`,
    `waits = Records("What it waits on", [${stand.waits.map((one) => `Item(${quoted(one.short)}, ${quoted(one.then === null ? one.line : `${one.line} ${one.then}`)}, [], "above")`).join(", ")}])`,
  ].join("\n")

const refIn = (said: string, held: readonly PrRef[]): PrRef | null => {
  const url = URL.exec(said)
  if (url !== null) return { owner: url[1]!, repo: url[2]!, number: Number(url[3]) }
  const number = Number(said.slice(1))
  const matching = held.filter((one) => one.number === number)
  return matching.length === 1 ? matching[0]! : null
}

export const pullWord = async (tend: Tend, said: string): Promise<LiveWord | null> => {
  const garden = tend.caller.garden
  const roster = tend.roster()
  const tends = (await allTended(tend)).filter((one) => one.tendy === garden || gardenHolds(roster, garden, one.tendy))
  const ref = refIn(said, tends.map((one) => one.tended))
  const tender = ref === null ? undefined : tends.find((one) => sameRef(one.tended, ref))
  if (ref === null || tender === undefined) return null
  const stand = await readStand(tend, ref)
  if (stand === null || stand.by !== tender.tendy) return null
  return { chip: { words: stand.short, tone: stand.tone }, card: cardOf(ref, stand, tend.world.clock.now()) }
}

