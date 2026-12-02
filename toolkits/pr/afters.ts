import { decodeWith, flag, refusal, text, type ListenerDeclaration, type Outcome, type Tend, type TendyId } from "tend"

import { client, type Client } from "../github/client"
import { shape } from "../github/facts"
import { callerOf, holderOf } from "./holder"
import { namesOf } from "./landing"
import { tellOnceIn } from "./orphans"
import { faultRefusal, isMissing, repoPath, type PrRef } from "./reads"
import { decodeRecord, keyOf, RECORD_PREFIX, type PrRecord, type SetRule } from "./record"
import { ruleWords } from "./rules"
import { named } from "./send"

export const AFTERS_LOOK_MS = 2 * 60_000

export const AFTERS_TOLD = "afters:told"

const SETTLED: Outcome = { kind: "settled" }

const KEY = /^pr:([^/]+)\/([^#]+)#(\d+)$/

type Waiting = { readonly pull: PrRef; readonly waits: readonly SetRule[] }

const pullOfKey = (key: string): PrRef | null => {
  const found = KEY.exec(key)
  return found === null ? null : { owner: found[1]!, repo: found[2]!, number: Number(found[3]) }
}

const waitsOf = (record: PrRecord): readonly SetRule[] => {
  const book = record.rules
  if (book === null) return []
  return book.rules.filter((set) => set.rule.kind === "after" && !book.merged.includes(set.rule.pr))
}

const TENDY = "tendy:"

const liveSetter = (tend: Tend, waits: readonly SetRule[]): TendyId | null => {
  const setters = waits.flatMap((set) => (set.by.startsWith(TENDY) ? [set.by.slice(TENDY.length)] : []))
  return (tend.roster().entries.find((entry) => setters.includes(entry.id))?.id ?? null) as TendyId | null
}

const lookerOf = (tend: Tend, record: PrRecord, waits: readonly SetRule[]): TendyId | null => holderOf(tend, record.holding) ?? liveSetter(tend, waits)

const waitingFor = async (tend: Tend): Promise<readonly Waiting[] | null> => {
  const me = callerOf(tend)
  if (me === null) return null
  const keys = (await tend.store.keys()).filter((key) => key.startsWith(RECORD_PREFIX)).sort()
  const waiting: Waiting[] = []
  for (const key of keys) {
    const pull = pullOfKey(key)
    const kept = decodeRecord(key, await tend.store.get(key))
    const waits = kept.kind === "kept" ? waitsOf(kept.record) : []
    if (pull !== null && kept.kind === "kept" && waits.length > 0 && lookerOf(tend, kept.record, waits) === me) waiting.push({ pull, waits })
  }
  return waiting.length === 0 ? null : waiting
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

const lookAt = async (tend: Tend, me: TendyId, github: Client, one: Waiting): Promise<readonly string[]> => {
  const troubles: string[] = []
  const merged: number[] = []
  for (const set of one.waits) {
    const number = set.rule.kind === "after" ? set.rule.pr : 0
    const stands = await standsOf(github, one.pull, number)
    if (stands.kind === "merged") merged.push(number)
    if (stands.kind === "trouble") troubles.push(stands.why)
    if (stands.kind === "closed" || stands.kind === "missing") {
      const told = await tellOnceIn(tend, AFTERS_TOLD, me, `${keyOf(one.pull)} after #${number}: ${stands.kind}`, leftWords(tend, one.pull, set, number, stands.kind))
      if (told !== null) troubles.push(told)
    }
  }
  if (merged.length === 0) return troubles
  const kept = await tend.call("pr.keepRules", { owner: one.pull.owner, repo: one.pull.repo, number: one.pull.number })
  if (kept.kind === "refused") return [...troubles, `${named(one.pull)} was not kept: ${kept.refusal.why}`]
  if (kept.kind !== "done") return [...troubles, `${named(one.pull)} was not kept: the call to pr.keepRules waits to be let through`]
  const said = kept.done.troubles
  return [...troubles, ...(Array.isArray(said) ? said.map((trouble) => `${named(one.pull)}: ${String(trouble)}`) : [])]
}

const keepAll = async (tend: Tend, waiting: readonly Waiting[]): Promise<Outcome> => {
  const me = callerOf(tend)
  if (me === null) return SETTLED
  const github = client(tend)
  const troubles: string[] = []
  for (const one of waiting) troubles.push(...(await lookAt(tend, me, github, one)))
  return troubles.length === 0 ? SETTLED : { kind: "failed", refusal: refusal("unreachable", troubles.join("; ")) }
}

export const afters: ListenerDeclaration<readonly Waiting[]> = { id: "afters", every: AFTERS_LOOK_MS, when: waitingFor, then: keepAll }
