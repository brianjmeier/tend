import { decodeWith, flag, list, refusal, text, type Answer, type ListenerDeclaration, type Outcome, type Tend, type TendyId } from "tend"

import { client, type Client } from "../github/client"
import { shape } from "../github/facts"
import { callerOf, lookerOf } from "./holder"
import { namesOf, planned } from "./landing"
import { tellOnceIn } from "./orphans"
import { faultRefusal, fresh, isMissing, repoPath, type PrRef } from "./reads"
import { decodeRecord, keyOf, NO_RULES, RECORD_PREFIX, type PrRecord, type Rules, type SetRule } from "./record"
import { NOTHING_DONE, ruleWords, UNKEPT_METHOD } from "./rules"
import { rulingsOf } from "./rulings"
import { named } from "./send"

export const AFTERS_LOOK_MS = 5 * 60_000

export const AFTERS_TOLD = "afters:told"

const SETTLED: Outcome = { kind: "settled" }

const KEY = /^pr:([^/]+)\/([^#]+)#(\d+)$/

type Looked = { readonly pull: PrRef; readonly record: PrRecord; readonly book: Rules }

const pullOfKey = (key: string): PrRef | null => {
  const found = KEY.exec(key)
  return found === null ? null : { owner: found[1]!, repo: found[2]!, number: Number(found[3]) }
}

const aftersOf = (book: Rules): readonly SetRule[] => book.rules.filter((set) => set.rule.kind === "after")

const numberOf = (set: SetRule): number => (set.rule.kind === "after" ? set.rule.pr : 0)

const kept = (record: PrRecord): boolean => record.rules !== null || record.gates.length > 0

const waitingFor = async (tend: Tend): Promise<readonly Looked[] | null> => {
  const me = callerOf(tend)
  if (me === null) return null
  const keys = (await tend.store.keys()).filter((key) => key.startsWith(RECORD_PREFIX)).sort()
  const looked: Looked[] = []
  for (const key of keys) {
    const pull = pullOfKey(key)
    const read = decodeRecord(key, await tend.store.get(key))
    if (pull !== null && read.kind === "kept" && kept(read.record) && lookerOf(tend, read.record) === me) looked.push({ pull, record: read.record, book: read.record.rules ?? NO_RULES })
  }
  return looked.length === 0 ? null : looked
}

type Stands = { readonly kind: "merged" } | { readonly kind: "open" } | { readonly kind: "closed" } | { readonly kind: "missing" } | { readonly kind: "trouble"; readonly why: string }

const pullState = shape<{ readonly merged: boolean; readonly state: string }>({ merged: flag, state: text })

const standsOf = async (github: Client, pull: PrRef, number: number): Promise<Stands> => {
  const read = await github.rest("GET", `${repoPath(pull)}/pulls/${number}`, null)
  if (read.kind === "fault" && isMissing(read.fault)) return { kind: "missing" }
  if (read.kind === "fault") return { kind: "trouble", why: `#${number} could not be read: ${faultRefusal(read.fault).why}` }
  const decoded = decodeWith(pullState, read.value)
  if (decoded.kind === "refused") return { kind: "trouble", why: `#${number} did not read as a pull request: ${decoded.why}` }
  if (decoded.value.merged) return { kind: "merged" }
  return decoded.value.state === "open" ? { kind: "open" } : { kind: "closed" }
}

const removersOf = (tend: Tend, set: SetRule): string => (set.by === "person" ? "the person" : `the person or ${namesOf(tend)(set.by)}`)

const leftWords = (tend: Tend, pull: PrRef, set: SetRule, number: number, stands: "closed" | "missing"): string => {
  const what = stands === "closed" ? `#${number} closed without merging, so ${named(pull)} still waits on it` : `#${number} cannot be seen: closed, never existed, or out of reach, so ${named(pull)} may wait on it for good`
  return `${what}, and Tend leaves it as it is: ${removersOf(tend, set)} removes "${ruleWords(set.rule)}" with pr.mergeRules.`
}

type Read = { readonly merged: readonly number[]; readonly troubles: readonly string[] }

const readAfters = async (tend: Tend, me: TendyId, github: Client, one: Looked): Promise<Read> => {
  const merged: number[] = [...one.book.merged]
  const troubles: string[] = []
  for (const set of aftersOf(one.book).filter((each) => !one.book.merged.includes(numberOf(each)))) {
    const number = numberOf(set)
    const stands = await standsOf(github, one.pull, number)
    if (stands.kind === "merged") merged.push(number)
    if (stands.kind === "trouble") troubles.push(`${named(one.pull)}: ${stands.why}`)
    if (stands.kind === "closed" || stands.kind === "missing") {
      const told = await tellOnceIn(tend, AFTERS_TOLD, me, `${keyOf(one.pull)} after #${number}: ${stands.kind}`, leftWords(tend, one.pull, set, number, stands.kind))
      if (told !== null) troubles.push(told)
    }
  }
  return { merged, troubles }
}

const recordOwed = (book: Rules, next: Rules | null): boolean => {
  const now = next ?? NO_RULES
  return now.drafted !== book.drafted || now.requeue !== book.requeue || now.requeueMethod !== book.requeueMethod || now.answeredNo.length !== book.answeredNo.length
}

type Owing = { readonly kind: "owes" } | { readonly kind: "owesNothing" } | { readonly kind: "stops"; readonly troubles: readonly string[] }

const owes = async (tend: Tend, me: TendyId, github: Client, one: Looked, merged: readonly number[]): Promise<Owing> => {
  const found = await fresh(github, one.pull)
  if (found.kind === "refused") return { kind: "stops", troubles: [`${named(one.pull)} could not be read: ${found.why}`] }
  if (found.facts.state === "merged") return { kind: "owes" }
  if (found.facts.state === "closed") {
    const told = await tellOnceIn(tend, AFTERS_TOLD, me, `${keyOf(one.pull)}: closed`, `${named(one.pull)} is closed while it still has merge rules: Tend writes nothing to it, and its rules, gates and hold stay for a reopen.`)
    return { kind: "stops", troubles: told === null ? [] : [told] }
  }
  const ruled = rulingsOf(tend)
  if (ruled.kind === "refused") return { kind: "stops", troubles: [`${named(one.pull)}: the pr rulings could not be read: ${ruled.refusal.why}`] }
  const plan = planned(one.record, found.facts, merged, ruled.rulings)
  const owesSome = plan.owed.writes.length > 0 || plan.lifting.length > 0 || recordOwed(one.book, plan.owed.next(one.book, NOTHING_DONE)) || merged.length > one.book.merged.length
  return owesSome ? { kind: "owes" } : { kind: "owesNothing" }
}

const givenUp = async (tend: Tend, me: TendyId, pull: PrRef, kept: Answer): Promise<readonly string[]> => {
  const waits = kept.kind === "done" && Array.isArray(kept.done.waits) ? kept.done.waits : []
  if (!waits.includes(UNKEPT_METHOD)) return []
  const told = await tellOnceIn(tend, AFTERS_TOLD, me, `${keyOf(pull)}: unkept method`, `${named(pull)}: ${UNKEPT_METHOD}.`)
  return told === null ? [] : [told]
}

const answeredShape = list(shape<{ readonly write: string; readonly head: string; readonly says: string }>({ write: text, head: text, says: text }))

const answeredNoOf = async (tend: Tend, me: TendyId, pull: PrRef, kept: Answer): Promise<readonly string[]> => {
  const read = kept.kind === "done" ? decodeWith(answeredShape, kept.done.answeredNo ?? []) : null
  const told: string[] = []
  for (const no of read !== null && read.kind === "decoded" ? read.value : []) {
    const at = no.write === "autoMergeOn" ? "" : ` at ${no.head}`
    const one = await tellOnceIn(tend, AFTERS_TOLD, me, `${keyOf(pull)}: ${no.write} answered no${at}`, `${named(pull)}: ${no.says}.`)
    told.push(...(one === null ? [] : [one]))
  }
  return told
}

const keptOf = async (tend: Tend, me: TendyId, pull: PrRef, kept: Answer): Promise<readonly string[]> => {
  if (kept.kind === "done") return [...(await givenUp(tend, me, pull, kept)), ...(await answeredNoOf(tend, me, pull, kept))]
  if (kept.kind === "refused" && kept.refusal.kind.kind === "unreachable") return [`${named(pull)}: ${kept.refusal.why}`]
  const why = kept.kind === "refused" ? kept.refusal.why : "the call to pr.keepRules waits to be let through"
  const told = await tellOnceIn(tend, AFTERS_TOLD, me, `${keyOf(pull)}: keep refused`, `${named(pull)} was not kept by the clock: ${why}. Tend leaves it as it is until pr.keepRules goes through.`)
  return told === null ? [] : [told]
}

const lookAt = async (tend: Tend, me: TendyId, github: Client, one: Looked): Promise<readonly string[]> => {
  const read = await readAfters(tend, me, github, one)
  const owed = await owes(tend, me, github, one, read.merged)
  if (owed.kind === "stops") return [...read.troubles, ...owed.troubles]
  if (owed.kind === "owesNothing") return read.troubles
  const kept = await tend.call("pr.keepRules", { owner: one.pull.owner, repo: one.pull.repo, number: one.pull.number })
  return [...read.troubles, ...(await keptOf(tend, me, one.pull, kept))]
}

const keepAll = async (tend: Tend, looked: readonly Looked[]): Promise<Outcome> => {
  const me = callerOf(tend)
  if (me === null) return SETTLED
  const github = client(tend)
  const troubles: string[] = []
  for (const one of looked) troubles.push(...(await lookAt(tend, me, github, one)))
  return troubles.length === 0 ? SETTLED : { kind: "failed", refusal: refusal("unreachable", troubles.join("; ")) }
}

export const afters: ListenerDeclaration<readonly Looked[]> = { id: "afters", every: AFTERS_LOOK_MS, when: waitingFor, then: keepAll }
