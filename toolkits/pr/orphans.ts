import { decodeWith, getTendy, list, text, valueOf, type ListenerDeclaration, type Outcome, type Tend, type TendyId } from "tend"

import { client } from "../github/client"
import type { PrFacts } from "../github/facts"
import { allHeld, callerOf, holdIfNobody, known, letGoIfNobody, linkOf, nameOf, type Known } from "./holder"
import { findings, lapsedOf } from "./owes"
import { fresh, type PrRef } from "./reads"
import { keyOf, type Holding } from "./record"
import { rulingsOf, type Rulings } from "./rulings"

export const ORPHAN_LOOK_MS = 5 * 60_000

export const NEVER_HELD = "never held"

export const ORPHANS_TOLD = "orphans:told"

const TOLD_AT_MOST = 200

const FIXER = "fixer"

const SETTLED: Outcome = { kind: "settled" }

export type Orphan = { readonly pull: PrRef; readonly orphaning: string; readonly owes: string }

export type Orphans = { readonly orphans: readonly Orphan[]; readonly faults: readonly string[] }

type Looked = { readonly kind: "orphan"; readonly orphan: Orphan } | { readonly kind: "fault"; readonly why: string } | { readonly kind: "none" }

const NONE: Looked = { kind: "none" }

export const orphaningOf = (holding: Holding): string => holding.tendy ?? holding.was ?? NEVER_HELD

export const startKey = (pull: PrRef, orphaning: string): string => `${FIXER} for ${keyOf(pull)} after ${orphaning}`

export const fixerBrief = (pull: PrRef): string => `Nobody holds the pull request ${linkOf(pull)} and it owes something, so it is yours now: read what it owes with \`pr.owes\`, and fix it.`

export const startedWords = (pull: PrRef, name: string, owes: string): string => `${name}, a Fixer, was started for ${linkOf(pull)}: nobody held it, and ${owes}.`

export const unstartedWords = (pull: PrRef, owes: string, why: string): string => `No Fixer was started for ${linkOf(pull)}, which nobody holds, though ${owes}: ${why}.`

const plural = (count: number, one: string, many: string): string => (count === 1 ? one : `${count} ${many}`)

export const owesWords = (whys: readonly string[], unread: number): string => {
  if (whys.length === 0) return `${plural(unread, "one finding waits", "findings wait")} to be read`
  const first = whys[0]!
  return whys.length === 1 ? `it owes this: ${first}` : `it owes ${whys.length} things, first: ${first}`
}

const owesOf = (record: Known["record"], facts: PrFacts, rulings: Rulings, now: number): string | null => {
  const sorted = findings(facts, rulings, record.verdicts, lapsedOf(record.waits, facts.head, now))
  const whys = sorted.owed.kind === "owed" ? sorted.owed.debts.map((debt) => debt.why) : []
  return whys.length === 0 && sorted.unread.length === 0 ? null : owesWords(whys, sorted.unread.length)
}

const lookAt = async (tend: Tend, one: Known, rulings: Rulings): Promise<Looked> => {
  const pull = one.holding.pull
  const found = await fresh(client(tend), pull)
  if (found.kind === "refused" && found.refusing !== "gone") return { kind: "fault", why: `${linkOf(pull)} could not be read: ${found.why}` }
  if (found.kind === "refused" || found.facts.state !== "open") {
    const dropped = await letGoIfNobody(tend, one.key)
    return dropped === null ? NONE : { kind: "fault", why: dropped.why }
  }
  const owes = owesOf(one.record, found.facts, rulings, tend.world.clock.now())
  return owes === null ? NONE : { kind: "orphan", orphan: { pull, orphaning: orphaningOf(one.holding), owes } }
}

const orphansIn = async (tend: Tend): Promise<Orphans | null> => {
  const me = callerOf(tend)
  if (me === null) return null
  const held = new Set((await allHeld(tend)).map((one) => keyOf(one.held)))
  const unheld = (await known(tend)).filter((one) => one.holding.garden === me && !held.has(one.key))
  if (unheld.length === 0) return null
  const ruled = rulingsOf(tend)
  if (ruled.kind === "refused") return { orphans: [], faults: [ruled.refusal.why] }
  const looked: Looked[] = []
  for (const one of unheld) looked.push(await lookAt(tend, one, ruled.rulings))
  const orphans = looked.flatMap((one) => (one.kind === "orphan" ? [one.orphan] : []))
  const faults = looked.flatMap((one) => (one.kind === "fault" ? [one.why] : []))
  return orphans.length === 0 && faults.length === 0 ? null : { orphans, faults }
}

const toldOf = async (tend: Tend): Promise<readonly string[]> => {
  const kept = decodeWith(list(text), await tend.store.get(ORPHANS_TOLD))
  return kept.kind === "decoded" ? kept.value : []
}

const tellOnce = async (tend: Tend, me: TendyId, entry: string, words: string): Promise<string | null> => {
  if ((await toldOf(tend)).includes(entry)) return null
  const mailed = await tend.mail(me, words)
  if (mailed.kind !== "done") return `${words} was not said in the conversation: ${mailed.kind === "refused" ? mailed.refusal.why : "the letter waits to be let through"}`
  const kept = await tend.store.update(ORPHANS_TOLD, (now) => {
    const was = decodeWith(list(text), now)
    return [...(was.kind === "decoded" ? was.value : []), entry].slice(-TOLD_AT_MOST)
  })
  return kept.kind === "written" ? null : `${words} was said, and pr could not keep that it was`
}

const adopt = async (tend: Tend, me: TendyId, orphan: Orphan): Promise<string | null> => {
  const told = `${keyOf(orphan.pull)} after ${orphan.orphaning}`
  const started = await tend.startOnce(startKey(orphan.pull, orphan.orphaning), FIXER, fixerBrief(orphan.pull), "inside")
  const fixer = valueOf(started, "started", text)
  if (fixer.kind !== "value") return tellOnce(tend, me, `${told}: unstarted`, unstartedWords(orphan.pull, orphan.owes, fixer.kind === "refused" ? fixer.refusal.why : "the start waits to be let through"))
  const tendy = fixer.value as TendyId
  const held = await holdIfNobody(tend, orphan.pull, me, tendy, "given")
  if (held.kind === "refused") return `${linkOf(orphan.pull)}: ${held.why}`
  if (held.kind === "taken") {
    const ended = await tend.end(tendy, `${nameOf(tend, held.by)} took ${linkOf(orphan.pull)} before you started`)
    return ended.kind === "refused" ? `${linkOf(orphan.pull)}: ${ended.refusal.why}` : null
  }
  return tellOnce(tend, me, `${told}: started`, startedWords(orphan.pull, getTendy(tend.roster(), tendy)?.name ?? tendy, orphan.owes))
}

const adoptAll = async (tend: Tend, seen: Orphans): Promise<Outcome> => {
  const me = callerOf(tend)
  if (me === null) return SETTLED
  const faults = [...seen.faults]
  for (const orphan of seen.orphans) {
    const fault = await adopt(tend, me, orphan)
    if (fault !== null) faults.push(fault)
  }
  if (faults.length > 0) throw new Error(faults.join("; "))
  return SETTLED
}

export const orphans: ListenerDeclaration<Orphans> = { id: "orphans", every: ORPHAN_LOOK_MS, when: orphansIn, then: adoptAll }
