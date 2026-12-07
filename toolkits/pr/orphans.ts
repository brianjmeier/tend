import { actsFor, decodeWith, list, text, valueOf, type ArchivedEntry, type ListenerDeclaration, type Outcome, type Tend, type TendyId } from "tend"

import { client } from "../github/client"
import type { PrFacts } from "../github/facts"
import { allHeld, callerOf, holderOf, holdIfNobody, known, letGoIfNobody, linkOf, nameOf, type Known } from "./holder"
import { atBound, atBoundWords, byPersonWords, nextFixers, OWES_NOTHING } from "./left"
import { findings, lapsedOf } from "./owes"
import { fresh, type PrRef } from "./reads"
import { changeAt, keyOf, type Changed, type Fixers, type Holding, type Left } from "./record"
import { named } from "./send"
import { rulingsOf, type Rulings } from "./rulings"

export const ORPHAN_LOOK_MS = 5 * 60_000

export const NEVER_HELD = "never held"

export const ORPHANS_TOLD = "orphans:told"

const TOLD_AT_MOST = 200

const FIXER = "fixer"

const SETTLED: Outcome = { kind: "settled" }

export type Orphan = { readonly pull: PrRef; readonly orphaning: string; readonly owes: string; readonly owing: string; readonly fixers: Fixers | null }

export type Unheard = { readonly tendy: TendyId; readonly name: string }

export type Tell = { readonly pull: PrRef; readonly owes: string; readonly unheard: Unheard | null }

export type Orphans = { readonly orphans: readonly Orphan[]; readonly tells: readonly Tell[]; readonly faults: readonly string[] }

type Looked = { readonly kind: "orphan"; readonly orphan: Orphan } | { readonly kind: "tell"; readonly tell: Tell } | { readonly kind: "fault"; readonly why: string } | { readonly kind: "none" }

const NONE: Looked = { kind: "none" }

export const orphaningOf = (holding: Holding): string => holding.tendy ?? holding.was ?? NEVER_HELD

export const startKey = (pull: PrRef, orphaning: string): string => `${FIXER} for ${keyOf(pull)} after ${orphaning}`

export const fixerBrief = (pull: PrRef): string => `Nobody holds the pull request ${linkOf(pull)} and it owes something, so it is yours now: read what it owes with \`pr.owes\`, and fix it.`

export const unstartedWords = (pull: PrRef, owes: string, why: string): string => `No Fixer was started for ${linkOf(pull)}, which nobody holds, though ${owes}: ${why}.`

const plural = (count: number, one: string, many: string): string => (count === 1 ? one : `${count} ${many}`)

export const owesWords = (whys: readonly string[], unread: number): string => {
  if (whys.length === 0) return `${plural(unread, "one finding waits", "findings wait")} to be read`
  const first = whys[0]!
  return whys.length === 1 ? `it owes this: ${first}` : `it owes ${whys.length} things, first: ${first}`
}

type Owes = { readonly words: string; readonly owing: string }

const owesOf = (record: Known["record"], facts: PrFacts, rulings: Rulings, now: number): Owes | null => {
  const sorted = findings(facts, rulings, record.verdicts, lapsedOf(record.waits, facts.head, now))
  const debts = sorted.owed.kind === "owed" ? sorted.owed.debts : []
  if (debts.length === 0 && sorted.unread.length === 0) return null
  const owing = [...debts.map((debt) => debt.id), ...sorted.unread.map((one) => one.id)].sort().join(" ")
  return { words: owesWords(debts.map((debt) => debt.why), sorted.unread.length), owing }
}

const leftLook = (pull: PrRef, left: Left, owes: Owes | null): Looked => (left.owes === null ? { kind: "tell", tell: { pull, owes: owes?.words ?? OWES_NOTHING, unheard: null } } : NONE)

const endedByPerson = (tend: Tend, holding: Holding): ArchivedEntry | null => {
  if (holding.tendy === null || holding.left !== null) return null
  return tend.archived().find((one) => one.id === holding.tendy && one.endedBy.kind === "person") ?? null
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
  if (one.holding.left !== null) return leftLook(pull, one.holding.left, owes)
  const unheard = endedByPerson(tend, one.holding)
  if (unheard !== null) return { kind: "tell", tell: { pull, owes: owes?.words ?? OWES_NOTHING, unheard: { tendy: unheard.id, name: unheard.name } } }
  return owes === null ? NONE : { kind: "orphan", orphan: { pull, orphaning: orphaningOf(one.holding), owes: owes.words, owing: owes.owing, fixers: one.holding.fixers } }
}

const orphansIn = async (tend: Tend): Promise<Orphans | null> => {
  const me = callerOf(tend)
  if (me === null) return null
  const held = new Set((await allHeld(tend)).map((one) => keyOf(one.held)))
  const unheld = (await known(tend)).filter((one) => one.holding.garden === me && !held.has(one.key))
  if (unheld.length === 0) return null
  const ruled = rulingsOf(tend)
  if (ruled.kind === "refused") return { orphans: [], tells: [], faults: [ruled.refusal.why] }
  const looked: Looked[] = []
  for (const one of unheld) looked.push(await lookAt(tend, one, ruled.rulings))
  const orphans = looked.flatMap((one) => (one.kind === "orphan" ? [one.orphan] : []))
  const tells = looked.flatMap((one) => (one.kind === "tell" ? [one.tell] : []))
  const faults = looked.flatMap((one) => (one.kind === "fault" ? [one.why] : []))
  return orphans.length === 0 && tells.length === 0 && faults.length === 0 ? null : { orphans, tells, faults }
}

const toldOf = async (tend: Tend, book: string): Promise<readonly string[]> => {
  const kept = decodeWith(list(text), await tend.store.get(book))
  return kept.kind === "decoded" ? kept.value : []
}

export const tellOnceIn = async (tend: Tend, book: string, me: TendyId, entry: string, words: string): Promise<string | null> => {
  if ((await toldOf(tend, book)).includes(entry)) return null
  const mailed = await tend.mail(me, words)
  if (mailed.kind !== "done") return `${words} was not said in the conversation: ${mailed.kind === "refused" ? mailed.refusal.why : "the letter waits to be let through"}`
  const kept = await tend.store.update(book, (now) => {
    const was = decodeWith(list(text), now)
    return [...(was.kind === "decoded" ? was.value : []), entry].slice(-TOLD_AT_MOST)
  })
  return kept.kind === "written" ? null : `${words} was said, and pr could not keep that it was`
}

const unkept = (pull: PrRef, changed: Changed<null>): string | null => (changed.kind === "refused" ? `${linkOf(pull)}: ${changed.why}` : null)

const leaveAtBound = async (tend: Tend, orphan: Orphan): Promise<string | null> => {
  const changed = await changeAt(tend, keyOf(orphan.pull), (record) => {
    const holding = record.holding
    if (holding === null || holding.left !== null || holderOf(tend, holding) !== null) return { record, value: null }
    return { record: { ...record, holding: { ...holding, left: { why: atBoundWords, owes: orphan.owes } } }, value: null }
  })
  return unkept(orphan.pull, changed)
}

const toldIn = (holding: Holding | null, told: Tell): Holding | null => {
  if (holding === null) return null
  if (told.unheard !== null && holding.tendy === told.unheard.tendy && holding.left === null) return { ...holding, tendy: null, was: told.unheard.tendy, left: { why: byPersonWords(told.unheard.name), owes: told.owes } }
  if (holding.left === null || holding.left.owes !== null) return holding
  return { ...holding, left: { ...holding.left, owes: told.owes } }
}

const tell = async (tend: Tend, told: Tell): Promise<string | null> => {
  const changed = await changeAt(tend, keyOf(told.pull), (record) => ({ record: { ...record, holding: toldIn(record.holding, told) }, value: null }))
  return unkept(told.pull, changed)
}

const adopt = async (tend: Tend, me: TendyId, orphan: Orphan): Promise<string | null> => {
  if (atBound(orphan.fixers, orphan.owing)) return leaveAtBound(tend, orphan)
  const told = `${keyOf(orphan.pull)} after ${orphan.orphaning}`
  const started = await tend.start({ role: FIXER, parent: actsFor(tend.caller), name: null, brief: fixerBrief(orphan.pull), machine: null, route: null, once: startKey(orphan.pull, orphan.orphaning), reads: { kind: "tip" }, tells: "nobody" })
  const fixer = valueOf(started, "started", text)
  if (fixer.kind !== "value") return tellOnceIn(tend, ORPHANS_TOLD, me, `${told}: unstarted`, unstartedWords(orphan.pull, orphan.owes, fixer.kind === "refused" ? fixer.refusal.why : "the start waits to be let through"))
  const tendy = fixer.value as TendyId
  const held = await holdIfNobody(tend, orphan.pull, me, tendy, (was) => nextFixers(was?.fixers ?? null, orphan.owing), null)
  if (held.kind === "refused") return `${linkOf(orphan.pull)}: ${held.why}`
  if (held.kind === "taken") {
    const ended = await tend.end(tendy, `${nameOf(tend, held.by)} took ${linkOf(orphan.pull)} before you started`)
    return ended.kind === "refused" ? `${linkOf(orphan.pull)}: ${ended.refusal.why}` : null
  }
  return null
}

const adoptAll = async (tend: Tend, seen: Orphans): Promise<Outcome> => {
  const me = callerOf(tend)
  if (me === null) return SETTLED
  const faults = [...seen.faults]
  for (const told of seen.tells) {
    const fault = await tell(tend, told)
    if (fault !== null) faults.push(fault)
  }
  for (const orphan of seen.orphans) {
    const fault = await adopt(tend, me, orphan)
    if (fault !== null) faults.push(fault)
  }
  if (faults.length > 0) throw new Error(faults.join("; "))
  return SETTLED
}

export const orphans: ListenerDeclaration<Orphans> = { id: "orphans", every: ORPHAN_LOOK_MS, when: orphansIn, then: adoptAll }
