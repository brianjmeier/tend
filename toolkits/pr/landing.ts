import { decodeWith, flag, nullable, refusesNothing, stampOf as stamp, whole, type Json, type SettingDeclaration, type Tend } from "tend"

import { client, isAnsweredNo, type Client, type Fault, type Read } from "../github/client"
import { keptFacts, shape, tends, type MergeMethod, type PrFacts } from "../github/facts"
import { commented, NAME, ownWords } from "../garden/voice"
import { draftBlocks, landBlocks } from "./gates"
import { gateInputRefusal, gateRefusal, gatesView, gateWords, liftedFrom, liftedMail, passedGates, withGate, withoutGate, withoutLifted } from "./named-gates"
import { actRefusal, callerOf, lookerOf } from "./holder"
import { madeSinceHead } from "./owes"
import { handOf } from "./progress"
import { fresh, notOpen, repoPath, type PrRef, type Refused } from "./reads"
import { change, NO_RULES, readRecord, type AnsweredNo, type NamedGate, type PrRecord, type ProofKind, type Rule, type Rules, type SetRule } from "./record"
import { rulingsOf, type Rulings } from "./rulings"
import { markStand } from "./stand"
import {
  answeredWords,
  changedNote,
  judge,
  movedNote,
  parseRule,
  owedOf,
  withProof,
  withRules,
  rulesRefusal,
  rulesView,
  unmetAt,
  unmetOf,
  WRITE_WORDS,
  type Done,
  type Judged,
  type Names,
  type Owed,
  type Shown,
  type Note,
  type Write,
} from "./rules"
import { blank, BODY_LIMIT, clipped, commentsPath, denied, invalid, named, pullPath, sentOnce, urlOf, wrote, wroteRefusal, type Wrote } from "./send"

const TENDY = "tendy:"

const MUTATION: { readonly [W in Write]: string } = {
  draft: "mutation($id: ID!) { convertPullRequestToDraft(input: { pullRequestId: $id }) { pullRequest { isDraft } } }",
  ready: "mutation($id: ID!) { markPullRequestReadyForReview(input: { pullRequestId: $id }) { pullRequest { isDraft } } }",
  autoMergeOff: "mutation($id: ID!) { disablePullRequestAutoMerge(input: { pullRequestId: $id }) { pullRequest { number } } }",
  autoMergeOn: "mutation($id: ID!, $method: PullRequestMergeMethod!) { enablePullRequestAutoMerge(input: { pullRequestId: $id, mergeMethod: $method }) { pullRequest { number } } }",
}

export const MERGE_HOWS = ["squash", "merge", "rebase"] as const

export type MergeHow = (typeof MERGE_HOWS)[number]

export const thePerson = (tend: Tend): boolean => tend.caller.kind === "person"

const ownCode = (tend: Tend): boolean => tend.caller.kind === "toolkit" || tend.caller.kind === "supervisor"

const entryOf = (tend: Tend, hand: string) => (hand.startsWith(TENDY) ? (tend.roster().entries.find((entry) => entry.id === hand.slice(TENDY.length)) ?? null) : null)

export const startedBy = (tend: Tend): readonly string[] => {
  const who = tend.caller.who
  if (who.kind !== "tendy") return []
  return tend.roster().entries.flatMap((entry) => (entry.parent === who.tendy ? [`${TENDY}${entry.id}`] : []))
}

export const namesOf =
  (tend: Tend): Names =>
  (hand) => {
    if (hand === "person") return "the person"
    if (!hand.startsWith(TENDY)) return NAME
    return entryOf(tend, hand)?.name ?? `a Tendy that has ended (${hand.slice(TENDY.length)})`
  }

export const short = (head: string): string => head.slice(0, 7)

type Judging = { readonly kind: "judging"; readonly rulings: Rulings; readonly record: PrRecord } | Refused

const judging = async (tend: Tend, ref: PrRef): Promise<Judging> => {
  const read = rulingsOf(tend)
  if (read.kind === "refused") return { kind: "refused", refusing: "invalid", why: read.refusal.why }
  const kept = await readRecord(tend, ref)
  return kept.kind === "refused" ? kept : { kind: "judging", rulings: read.rulings, record: kept.record }
}

const PRESS_METHOD: MergeMethod = "SQUASH"

const variablesOf = (facts: PrFacts, write: Write, method: MergeMethod): Json => (write === "autoMergeOn" ? { id: facts.id, method } : { id: facts.id })

const sendWrite = (tend: Tend, github: Client, facts: PrFacts, write: Write, method: MergeMethod): Promise<Read<Json>> => sentOnce(tend, github, (within) => within.graphql(MUTATION[write], variablesOf(facts, write, method)))

const claimNote = async (tend: Tend, ref: PrRef, id: string): Promise<boolean> => {
  const changed = await change(tend, ref, (record) => {
    if (record.rules === null) return { record, value: true }
    if (record.rules.noted === id) return { record, value: false }
    return { record: { ...record, rules: { ...record.rules, noted: id } }, value: true }
  })
  return changed.kind === "refused" || changed.value
}

const releaseNote = async (tend: Tend, ref: PrRef, id: string, was: string | null): Promise<void> => {
  await change(tend, ref, (record) => ({ record: record.rules === null || record.rules.noted !== id ? record : { ...record, rules: { ...record.rules, noted: was } }, value: null }))
}

const posted = async (tend: Tend, github: Client, ref: PrRef, note: Note): Promise<string | null> => {
  const sent = await sentOnce(tend, github, (within) => within.rest("POST", commentsPath(ref), { body: note.words }))
  return sent.kind === "fault" ? wroteRefusal(sent.fault, ref, "the comment").why : null
}

export const standing = (tend: Tend, record: PrRecord, head: string) => {
  const names = namesOf(tend)
  return {
    rules: rulesView(record.rules, names),
    unmet: record.rules === null ? [] : unmetAt(record.rules, head),
    gates: gatesView(record.gates, names),
    held: record.held === null ? null : { by: "the person", at: stamp(record.held), releases: "the person's own pr.merge press" },
  }
}

type Given = { readonly facts: string | null; readonly open: readonly number[] }

type Seen = { readonly kind: "seen"; readonly facts: PrFacts; readonly open: readonly number[]; readonly from: string } | Refused

const seenOf = async (tend: Tend, github: Client, ref: PrRef, given: Given): Promise<Seen> => {
  if (!ownCode(tend) || given.facts === null) {
    const found = await fresh(github, ref)
    return found.kind === "found" ? { kind: "seen", facts: found.facts, open: [], from: "GitHub, read now" } : found
  }
  const parsed = ((): Json | undefined => {
    try {
      return JSON.parse(given.facts) as Json
    } catch {
      return undefined
    }
  })()
  const read = parsed === undefined ? null : decodeWith(keptFacts, parsed)
  if (read === null || read.kind === "refused") return invalid(`facts must be one pull request's facts as github.pulls answers them, written as JSON${read === null ? "" : ` (${read.why})`}`)
  if (read.value.number !== ref.number || read.value.head === "") return invalid(`the facts given are not ${named(ref)}'s at a head`)
  return { kind: "seen", facts: read.value, open: given.open, from: "the facts given" }
}

const mergedPull = shape<{ readonly merged: boolean }>({ merged: flag })

const mergedOf = async (github: Client, ref: PrRef, number: number): Promise<{ readonly merged: boolean; readonly trouble: string | null }> => {
  const read = await github.rest("GET", `${repoPath(ref)}/pulls/${number}`, null)
  if (read.kind === "fault") return { merged: false, trouble: `#${number} could not be read, so it counts unmerged: ${wroteRefusal(read.fault, { ...ref, number }, "the read").why}` }
  const decoded = decodeWith(mergedPull, read.value)
  return { merged: decoded.kind === "decoded" && decoded.value.merged, trouble: null }
}

const afterNumbers = (book: Rules): readonly number[] => book.rules.flatMap((set) => (set.rule.kind === "after" ? [set.rule.pr] : []))

const mergedSet = async (github: Client, ref: PrRef, book: Rules, open: readonly number[]): Promise<{ readonly merged: readonly number[]; readonly troubles: readonly string[] }> => {
  const merged: number[] = [...book.merged]
  const troubles: string[] = []
  for (const number of afterNumbers(book).filter((one) => !merged.includes(one) && !open.includes(one))) {
    const read = await mergedOf(github, ref, number)
    if (read.merged) merged.push(number)
    if (read.trouble !== null) troubles.push(read.trouble)
  }
  return { merged, troubles }
}

type Failure = { readonly what: string; readonly why: string }

type Lifted = { readonly open: readonly NamedGate[]; readonly lifted: readonly string[]; readonly failed: readonly Failure[] }

const toldOf = async (tend: Tend, ref: PrRef, gate: NamedGate): Promise<string> => {
  const setter = entryOf(tend, gate.by)
  if (setter === null) return gate.by.startsWith(TENDY) ? `${gate.name}: its setter has ended, so nobody was told` : gate.name
  const told = await tend.mail(setter.id, liftedMail(gate, ref.number))
  return told.kind === "refused" ? `${gate.name}: ${setter.name} was not told: ${told.refusal.why}` : `${gate.name}: ${setter.name} was told`
}

const liftPassed = async (tend: Tend, ref: PrRef, gates: readonly NamedGate[], facts: PrFacts): Promise<Lifted> => {
  const lifting = passedGates(gates, facts.passedChecks)
  if (lifting.length === 0) return { open: gates, lifted: [], failed: [] }
  const changed = await change(tend, ref, (record) => {
    const after = withoutLifted(record.gates, lifting)
    return { record: { ...record, gates: after }, value: liftedFrom(record.gates, after) }
  })
  if (changed.kind === "refused") return { open: gates, lifted: [], failed: [{ what: "the passed gates", why: `not lifted: ${changed.why}` }] }
  const lifted: string[] = []
  for (const gate of changed.value) lifted.push(await toldOf(tend, ref, gate))
  return { open: changed.record.gates, lifted, failed: [] }
}

const sameJudging = (now: Rules, judged: Rules): boolean => JSON.stringify([now.rules, now.proofs]) === JSON.stringify([judged.rules, judged.proofs])

const keptAfter = (now: Rules | null, plan: Planned, done: Done, merged: readonly number[]): Rules | null => {
  const base = now ?? NO_RULES
  const next = plan.owed.next(base, done)
  if (next === null) return null
  const cached = [...new Set([...base.merged, ...merged])]
  const same = now !== null && plan.book !== null && sameJudging(now, plan.book)
  return same ? { ...next, merged: cached } : { ...next, unmet: base.unmet, judgedAt: null, merged: cached }
}

type Answered = { readonly write: Write; readonly head: string; readonly says: string }

type Said = { readonly wrote: readonly string[]; readonly answeredNo: readonly Answered[]; readonly lifted: readonly string[]; readonly unmet: readonly string[]; readonly held: boolean; readonly gated: readonly string[]; readonly judgedFrom: string }

export type KeepAnswer =
  | ({ readonly kind: "settled" } & Said)
  | ({ readonly kind: "waits"; readonly waits: readonly string[] } & Said)
  | ({ readonly kind: "failed"; readonly failed: readonly Failure[]; readonly waits: readonly string[]; readonly again: string } & Said)
  | Refused

export const LOOKS_AGAIN = "a look tries again while automations are on in the looker's garden and Safety lets the call through; otherwise call pr.keepRules once the trouble clears"

export const NOBODY_LOOKS = "nothing looks at it again by itself: call pr.keepRules once the trouble clears"

const againOf = (tend: Tend, record: PrRecord): string => (lookerOf(tend, record) === null ? NOBODY_LOOKS : LOOKS_AGAIN)

const answerOf = (tend: Tend, record: PrRecord, said: Said, waits: readonly string[], failed: readonly Failure[]): KeepAnswer => {
  if (failed.length > 0) return { kind: "failed", failed, waits, again: againOf(tend, record), ...said }
  return waits.length === 0 ? { kind: "settled", ...said } : { kind: "waits", waits, ...said }
}

const notOpenKeep = async (tend: Tend, ref: PrRef, record: PrRecord, facts: PrFacts, from: string): Promise<KeepAnswer> => {
  const said = { wrote: [], answeredNo: [], lifted: [], unmet: [], held: record.held !== null, gated: record.gates.map(gateWords) }
  if (facts.state === "closed") return answerOf(tend, record, { ...said, judgedFrom: from }, [`#${ref.number} is closed: nothing is written to it, and its rules, gates and hold stay for a reopen`], [])
  const forgot = await change(tend, ref, (now) => ({ record: forgotten(now), value: null }))
  const failed = forgot.kind === "refused" ? [{ what: "what held it", why: `not forgotten: ${forgot.why}` }] : []
  return answerOf(tend, record, { ...said, judgedFrom: `${from}: #${ref.number} merged, so nothing is written to it and what held it is forgotten` }, [], failed)
}

const shownOf = (facts: PrFacts): Shown => ({ head: facts.head, draft: facts.draft, autoMerge: facts.autoMerge, autoMergeMethod: facts.autoMergeMethod })

export type Planned = { readonly owed: Owed; readonly judged: readonly Judged[]; readonly book: Rules | null; readonly lifting: readonly NamedGate[] }

export const planned = (record: PrRecord, facts: PrFacts, merged: readonly number[], rulings: Rulings): Planned => {
  const lifting = passedGates(record.gates, facts.passedChecks)
  const open = withoutLifted(record.gates, lifting)
  const book = record.rules === null ? null : { ...record.rules, merged }
  const judged = book === null ? [] : judge(book, facts, new Set(merged))
  const blocks = draftBlocks(facts, rulings, false)
  const owed = owedOf(book, judged, shownOf(facts), { held: record.held !== null, gated: open.length > 0, stacked: blocks.some((one) => one.gate === "unstacked"), draftBlocks: blocks.map((one) => one.why) })
  return { owed, judged, book, lifting }
}

type Sent = { readonly accepted: readonly Write[]; readonly answeredNo: readonly AnsweredNo[]; readonly failed: readonly Failure[] }

const written = async (tend: Tend, github: Client, ref: PrRef, facts: PrFacts, plan: Planned): Promise<Sent> => {
  const accepted: Write[] = []
  const answeredNo: AnsweredNo[] = []
  const failed: Failure[] = []
  const state = { noted: plan.book?.noted ?? null }
  const method = plan.book?.requeueMethod ?? PRESS_METHOD
  const readyFirst = plan.owed.writes.includes("ready")
  for (const write of plan.owed.writes) {
    const skipped = write === "autoMergeOn" && readyFirst && !accepted.includes("ready")
    if (skipped && failed.some((one) => one.what === WRITE_WORDS.ready)) failed.push({ what: WRITE_WORDS[write], why: "not sent: the ready before it did not go through" })
    const sent = skipped ? null : await sendWrite(tend, github, facts, write, method)
    if (sent !== null && sent.kind === "fault" && isAnsweredNo(sent.fault)) answeredNo.push({ write, head: facts.head, why: wroteRefusal(sent.fault, ref, WRITE_WORDS[write]).why })
    if (sent !== null && sent.kind === "fault" && !isAnsweredNo(sent.fault)) failed.push({ what: WRITE_WORDS[write], why: wroteRefusal(sent.fault, ref, WRITE_WORDS[write]).why })
    if (sent !== null && sent.kind === "read") {
      accepted.push(write)
      const note = movedNote(plan.judged, write, facts.head, namesOf(tend))
      const ours = note !== null && note.id !== state.noted && (await claimNote(tend, ref, note.id))
      const trouble = note === null || !ours ? null : await posted(tend, github, ref, note)
      if (note !== null && trouble !== null) await releaseNote(tend, ref, note.id, state.noted)
      if (note !== null && ours && trouble === null) state.noted = note.id
      if (trouble !== null) failed.push({ what: "the comment saying why", why: trouble })
    }
  }
  return { accepted, answeredNo, failed }
}

const onRefusedWords = (ref: PrRef, facts: PrFacts, no: AnsweredNo): string =>
  facts.mergeable === "MERGEABLE"
    ? `auto-merge was on before the wait, and GitHub will not turn it back on because ${named(ref)} can merge now: merging it is its holder's or the person's`
    : `auto-merge was on before the wait, and GitHub answered no to turning it back on (${no.why}): Tend leaves it off, and turning it on or merging it is its holder's or the person's`

const saysOf = (ref: PrRef, facts: PrFacts, no: AnsweredNo): string => (no.write === "autoMergeOn" ? onRefusedWords(ref, facts, no) : answeredWords(no))

export const keep = async (tend: Tend, ref: PrRef, given: Given): Promise<KeepAnswer> => {
  const ready = await judging(tend, ref)
  if (ready.kind === "refused") return ready
  const record = ready.record
  const { rules: book, gates, held } = record
  if (book === null && gates.length === 0) return { kind: "settled", wrote: [], answeredNo: [], lifted: [], unmet: [], held: held !== null, gated: [], judgedFrom: "nothing: it has no merge rules or gates" }
  const github = client(tend)
  const seen = await seenOf(tend, github, ref, given)
  if (seen.kind === "refused") return seen
  const facts = seen.facts
  if (facts.state !== "open") return notOpenKeep(tend, ref, record, facts, seen.from)
  const lifted = await liftPassed(tend, ref, gates, facts)
  const afters = book === null ? { merged: [], troubles: [] } : await mergedSet(github, ref, book, seen.open)
  const plan = planned({ ...record, gates: lifted.open }, facts, afters.merged, ready.rulings)
  const sent = await written(tend, github, ref, facts, plan)
  const done: Done = { accepted: sent.accepted, answeredNo: sent.answeredNo }
  const failed: Failure[] = [...lifted.failed, ...afters.troubles.map((why) => ({ what: "a pull request it waits on", why })), ...sent.failed]
  if (plan.book !== null || sent.accepted.length > 0 || sent.answeredNo.length > 0) {
    const stored = await change(tend, ref, (now) => ({ record: { ...now, rules: keptAfter(now.rules, plan, done, afters.merged) }, value: null }))
    if (stored.kind === "refused") failed.push({ what: "what the keep judged", why: `not kept: ${stored.why}` })
  }
  const answered = sent.answeredNo.map((no) => ({ write: no.write, head: no.head, says: saysOf(ref, facts, no) }))
  const said = { wrote: sent.accepted.map((write) => WRITE_WORDS[write]), answeredNo: answered, lifted: lifted.lifted, unmet: unmetOf(plan.judged), held: held !== null, gated: lifted.open.map(gateWords), judgedFrom: seen.from }
  return answerOf(tend, record, said, [...plan.owed.waits, ...answered.map((one) => one.says)], failed)
}

const failedWords = (kept: Extract<KeepAnswer, { readonly kind: "failed" }>): string => {
  const wrote = kept.wrote.length === 0 ? "nothing was written" : `${kept.wrote.join(", ")} went through`
  return `${kept.failed.map((one) => `${one.what}: ${one.why}`).join("; ")}; ${wrote}; ${kept.again}`
}

const unreachable = (why: string): Refused => ({ kind: "refused", refusing: "unreachable", why })

const saidOf = (kept: Exclude<KeepAnswer, Refused>): { readonly [field: string]: Json } => {
  const base = { kept: kept.kind, wrote: kept.wrote, answeredNo: kept.answeredNo, lifted: kept.lifted, unmet: kept.unmet, held: kept.held, gated: kept.gated, judgedFrom: kept.judgedFrom }
  return kept.kind === "settled" ? { ...base, waits: [] } : { ...base, waits: kept.waits }
}

export const keepAnswer = (ref: PrRef, kept: KeepAnswer): Wrote => {
  if (kept.kind === "refused") return kept
  if (kept.kind === "failed") return unreachable(`not kept whole: ${failedWords(kept)}`)
  return wrote(saidOf(kept))
}

export const keepRules = async (tend: Tend, ref: PrRef, given: Given): Promise<Wrote> => keepAnswer(ref, await keep(tend, ref, given))

const rulesAnswer = async (tend: Tend, ref: PrRef, kept: KeepAnswer, more: readonly Failure[]): Promise<Wrote> => {
  const now = await readRecord(tend, ref)
  if (now.kind === "refused") return now
  const rules = rulesView(now.record.rules, namesOf(tend))
  const notes = more.map((one) => `${one.what}: ${one.why}`)
  if (kept.kind === "refused") return unreachable(`the rules are written, but nothing was judged: ${[kept.why, ...notes].join("; ")}; ${againOf(tend, now.record)}`)
  if (kept.kind === "failed") return unreachable(`the rules are written, but not kept whole: ${[failedWords(kept), ...notes].join("; ")}`)
  if (notes.length > 0) return unreachable(`the rules are written and kept, but ${notes.join("; ")}`)
  return wrote({ rules, ...saidOf(kept) })
}

type RulesMoved = { readonly kind: "moved"; readonly before: readonly SetRule[] } | { readonly kind: "refused"; readonly why: string }

export type Moved = { readonly kind: "moved"; readonly answer: Wrote; readonly kept: boolean } | Refused

export const mergeRules = async (tend: Tend, ref: PrRef, written: readonly string[]): Promise<Wrote> => {
  const parsed = written.map((one) => parseRule(one, ref.number))
  const bad = parsed.find((one) => one.kind === "refused")
  if (bad?.kind === "refused") return invalid(bad.why)
  const next = parsed.flatMap((one) => (one.kind === "rule" ? [one.rule] : []))
  const moved = await moveRules(tend, ref, () => next)
  return moved.kind === "moved" ? moved.answer : moved
}

export const moveRules = async (tend: Tend, ref: PrRef, nextOf: (book: Rules) => readonly Rule[]): Promise<Moved> => {
  const by = handOf(tend.caller)
  const at = tend.world.clock.now()
  const names = namesOf(tend)
  const started = startedBy(tend)
  const changed = await change<RulesMoved>(tend, ref, (record) => {
    const book = record.rules ?? NO_RULES
    const result = withRules(book, nextOf(book), { by, person: thePerson(tend), started, at, names })
    if (result.kind === "refused") return { record, value: result }
    return { record: { ...record, rules: result.rules }, value: { kind: "moved", before: book.rules } }
  })
  if (changed.kind === "refused") return changed
  if (changed.value.kind === "refused") return denied(changed.value.why)
  const kept = await keep(tend, ref, { facts: null, open: [] })
  const now = await readRecord(tend, ref)
  if (now.kind === "refused") return now
  const note = changedNote(by, at, changed.value.before, now.record.rules ?? NO_RULES, started, names)
  const trouble = note === null ? null : await posted(tend, client(tend), ref, note)
  const answer = await rulesAnswer(tend, ref, kept, trouble === null ? [] : [{ what: "the comment saying what changed", why: trouble }])
  return { kind: "moved", answer, kept: answer.kind === "done" }
}

const plainLink = (link: string): boolean => !/[\s()<>]/.test(link)

export const ruleMet = async (tend: Tend, ref: PrRef, kind: ProofKind, link: string): Promise<Wrote> => {
  const prefix = `https://github.com/${ref.owner}/${ref.repo}/pull/${ref.number}`
  const into = link === prefix || link.startsWith(`${prefix}#`) || link.startsWith(`${prefix}/`)
  if (!into || !plainLink(link)) return invalid(`the link must point into #${ref.number}, like ${prefix}#issuecomment-123: the comment that records it`)
  const found = await fresh(client(tend), ref)
  if (found.kind !== "found") return found
  const proof = { kind, head: found.facts.head, link, by: handOf(tend.caller), at: tend.world.clock.now() }
  const changed = await change<string | null>(tend, ref, (record) => {
    const result = withProof(record.rules ?? NO_RULES, proof)
    return result.kind === "refused" ? { record, value: result.why } : { record: { ...record, rules: result.rules }, value: null }
  })
  if (changed.kind === "refused") return changed
  if (changed.value !== null) return invalid(`${named(ref)} ${changed.value}`)
  return rulesAnswer(tend, ref, await keep(tend, ref, { facts: null, open: [] }), [])
}

export const setGate = async (tend: Tend, ref: PrRef, name: string, until: { readonly check: string }): Promise<Wrote> => {
  const check = until.check.trim()
  const refusal = gateInputRefusal(name.trim(), check)
  if (refusal !== null) return invalid(refusal)
  const gate = { name: name.trim(), check, by: handOf(tend.caller), at: tend.world.clock.now() }
  const changed = await change<string | null>(tend, ref, (record) => {
    const result = withGate(record.gates, gate, thePerson(tend), ref.number, namesOf(tend))
    return result.kind === "refused" ? { record, value: result.why } : { record: { ...record, gates: result.gates }, value: null }
  })
  if (changed.kind === "refused") return changed
  if (changed.value !== null) return denied(changed.value)
  return wrote({ gated: ref.number, gate: gateWords(gate) })
}

export const liftGate = async (tend: Tend, ref: PrRef, name: string): Promise<Wrote> => {
  if (!thePerson(tend)) return denied(`#${ref.number}'s ${name} gate lifts by itself when its check passes at the head; lifting it by hand is the person's, never a Tendy's`)
  const changed = await change<readonly string[] | null>(tend, ref, (record) => {
    const result = withoutGate(record.gates, name)
    return result.kind === "unknown" ? { record, value: result.names } : { record: { ...record, gates: result.gates }, value: null }
  })
  if (changed.kind === "refused") return changed
  if (changed.value !== null) return invalid(`#${ref.number} has no gate named ${name}${changed.value.length === 0 ? "" : `; its gates are ${changed.value.join(", ")}`}`)
  return wrote({ lifted: name })
}

type Pressing = { readonly kind: "pressing"; readonly rulings: Rulings; readonly record: PrRecord; readonly facts: PrFacts } | Refused

const pressing = async (tend: Tend, github: Client, ref: PrRef): Promise<Pressing> => {
  const ready = await judging(tend, ref)
  if (ready.kind === "refused") return ready
  const found = await fresh(github, ref)
  return found.kind === "found" ? { kind: "pressing", rulings: ready.rulings, record: ready.record, facts: found.facts } : found
}

const holdRefusal = (tend: Tend, ref: PrRef, record: PrRecord): string | null =>
  !thePerson(tend) && record.held !== null ? `the person holds #${ref.number}: their Draft press keeps it from merging or leaving draft until their own Merge press` : null

const blocksRefusal = (ref: PrRef, what: string, whys: readonly string[]): string | null => (whys.length === 0 ? null : `#${ref.number} does not ${what}: ${whys.join("; ")}`)

const firstOf = (refusals: readonly (string | null)[]): string | null => refusals.find((one) => one !== null) ?? null

const holding = async (tend: Tend, ref: PrRef, held: number | null): Promise<string | null> => {
  const changed = await change(tend, ref, (record) => ({ record: { ...record, held }, value: null }))
  return changed.kind === "refused" ? changed.why : null
}

const forgotten = (now: PrRecord): PrRecord => ({ ...now, rules: null, gates: [], held: null, nudged: null, nudgeRefused: null, verdicts: [] })

const QUEUE_LANDS = "GitHub's merge queue lands it with the queue's own method; nothing more to do"

const ENQUEUE = "mutation($id: ID!, $head: GitObjectID!) { enqueuePullRequest(input: { pullRequestId: $id, expectedHeadOid: $head }) { mergeQueueEntry { position } } }"

const enqueuedShape = shape<{ readonly enqueuePullRequest: { readonly mergeQueueEntry: { readonly position: number } | null } }>({
  enqueuePullRequest: shape({ mergeQueueEntry: nullable(shape<{ readonly position: number }>({ position: whole })) }),
})

const queueOnly = (fault: Fault): boolean => (fault.kind === "tried" ? queueOnly(fault.last) : fault.kind === "status" && fault.status === 405)

const enqueued = async (tend: Tend, github: Client, ref: PrRef, facts: PrFacts): Promise<Wrote> => {
  const sent = await sentOnce(tend, github, (within) => within.graphql(ENQUEUE, { id: facts.id, head: facts.head }))
  if (sent.kind === "fault") return wroteRefusal(sent.fault, ref, "adding it to the merge queue")
  const read = decodeWith(enqueuedShape, sent.value)
  const position = read.kind === "decoded" ? (read.value.enqueuePullRequest.mergeQueueEntry?.position ?? null) : null
  return wrote({ queued: ref.number, head: facts.head, position, sent: true, lands: QUEUE_LANDS })
}

export const merge = async (tend: Tend, ref: PrRef, how: MergeHow): Promise<Wrote> => {
  const who = await actRefusal(tend, ref, "merges")
  if (who !== null) return who
  const github = client(tend)
  const press = await pressing(tend, github, ref)
  if (press.kind === "refused") return press
  const { facts, record } = press
  const refusal = firstOf([
    blocksRefusal(ref, "land yet", landBlocks(facts, press.rulings, thePerson(tend)).map((one) => one.why)),
    thePerson(tend) ? null : gateRefusal(ref.number, record.gates),
    holdRefusal(tend, ref, record),
    rulesRefusal(ref.number, record.rules, facts.head),
  ])
  if (refusal !== null) return denied(refusal)
  if (facts.queuePosition !== null) return wrote({ queued: ref.number, head: facts.head, position: facts.queuePosition, sent: false, lands: QUEUE_LANDS })
  const sent = await sentOnce(tend, github, (within) => within.rest("PUT", `${pullPath(ref)}/merge`, { merge_method: how, sha: facts.head }))
  if (sent.kind === "fault" && queueOnly(sent.fault)) return enqueued(tend, github, ref, facts)
  if (sent.kind === "fault") return wroteRefusal(sent.fault, ref, "the merge")
  const forgot = await change(tend, ref, (now) => ({ record: forgotten(now), value: null }))
  await markStand(tend, ref, null)
  return wrote({ merged: ref.number, head: facts.head, how, ...(forgot.kind === "refused" ? { troubles: [`merged, but what held it was not forgotten: ${forgot.why}`] } : {}) })
}

export const ONLY_THE_OPENING = "pr.close's comment is only Tendy's opening, which Tend writes itself: give the words after it, or no comment; nothing was closed"

export const close = async (tend: Tend, ref: PrRef, comment: string | null): Promise<Wrote> => {
  if (comment !== null && !blank(comment) && blank(ownWords(comment))) return invalid(ONLY_THE_OPENING)
  const who = await actRefusal(tend, ref, "closes")
  if (who !== null) return who
  const kept = await readRecord(tend, ref)
  if (kept.kind === "refused") return kept
  const refusal = firstOf([thePerson(tend) ? null : gateRefusal(ref.number, kept.record.gates), holdRefusal(tend, ref, kept.record)])
  if (refusal !== null) return denied(refusal)
  const github = client(tend)
  const closed = await sentOnce(tend, github, (within) => within.rest("PATCH", pullPath(ref), { state: "closed" }))
  if (closed.kind === "fault") return wroteRefusal(closed.fault, ref, "closing it")
  const closer = callerOf(tend)
  const forgot = await change(tend, ref, (now) => ({ record: { ...forgotten(now), claim: null, holding: closer !== null && now.holding?.tendy === closer ? null : now.holding }, value: null }))
  await markStand(tend, ref, null)
  const troubles: { readonly [field: string]: Json } = forgot.kind === "refused" ? { troubles: [`closed, but what held it was not forgotten: ${forgot.why}`] } : {}
  const url = urlOf(closed.value)
  if (comment === null || blank(comment)) return wrote({ closed: true, url, comment: null, ...troubles })
  const said = await sentOnce(tend, github, (within) => within.rest("POST", commentsPath(ref), { body: clipped(commented(comment), BODY_LIMIT) }))
  if (said.kind === "fault") return wrote({ closed: true, url, comment: null, why: `it is closed, but its comment was not posted: ${wroteRefusal(said.fault, ref, "the comment").why}`, ...troubles })
  return wrote({ closed: true, url, comment: urlOf(said.value), ...troubles })
}

export const ready = async (tend: Tend, ref: PrRef): Promise<Wrote> => {
  const github = client(tend)
  const press = await pressing(tend, github, ref)
  if (press.kind === "refused") return press
  const { facts, record } = press
  const closed = notOpen(ref, facts.state, "it is not marked ready")
  if (closed !== null) return closed
  if (!facts.draft) return wrote({ ready: ref.number, sent: false, why: `#${ref.number} is not a draft; nothing was sent` })
  const refusal = firstOf([
    blocksRefusal(ref, "leave draft, so it stays one", draftBlocks(facts, press.rulings, thePerson(tend)).map((one) => one.why)),
    gateRefusal(ref.number, record.gates),
    holdRefusal(tend, ref, record),
    rulesRefusal(ref.number, record.rules, facts.head),
  ])
  if (refusal !== null) return denied(refusal)
  const sent = await sendWrite(tend, github, facts, "ready", PRESS_METHOD)
  if (sent.kind === "fault") return wroteRefusal(sent.fault, ref, "marking it ready")
  return wrote({ ready: ref.number, sent: true })
}

export const draft = async (tend: Tend, ref: PrRef): Promise<Wrote> => {
  const github = client(tend)
  const found = await fresh(github, ref)
  if (found.kind !== "found") return found
  const sent = found.facts.draft ? null : await sendWrite(tend, github, found.facts, "draft", PRESS_METHOD)
  if (sent !== null && sent.kind === "fault") return wroteRefusal(sent.fault, ref, "the move to draft")
  const unkept = thePerson(tend) ? await holding(tend, ref, tend.world.clock.now()) : null
  if (unkept !== null) return { kind: "refused", refusing: "unreachable", why: `#${ref.number} is a draft, but the person's hold was not kept: ${unkept}` }
  return wrote({ draft: ref.number, sent: sent !== null, held: thePerson(tend) })
}

export const autoMerge = async (tend: Tend, ref: PrRef, on: boolean): Promise<Wrote> => {
  if (!thePerson(tend)) return denied(`only the person turns #${ref.number}'s auto-merge on or off`)
  const github = client(tend)
  const press = await pressing(tend, github, ref)
  if (press.kind === "refused") return press
  const { facts, record } = press
  const refusal = on ? firstOf([gateRefusal(ref.number, record.gates), rulesRefusal(ref.number, record.rules, facts.head), facts.draft ? `#${ref.number} is a draft: mark it ready first` : null]) : null
  if (refusal !== null) return denied(refusal)
  const write: Write = on ? "autoMergeOn" : "autoMergeOff"
  const sent = facts.autoMerge === on ? null : await sendWrite(tend, github, facts, write, PRESS_METHOD)
  if (sent !== null && sent.kind === "fault") return wroteRefusal(sent.fault, ref, WRITE_WORDS[write])
  const changed = await change(tend, ref, (now) => ({ record: { ...now, rules: now.rules === null ? null : { ...now.rules, requeue: false } }, value: null }))
  if (changed.kind === "refused") return changed
  return wrote({ autoMerge: on, sent: sent !== null })
}

export const BOT_NUDGE = "pr.botNudge"

export const BOT_NUDGE_SETTING: SettingDeclaration = { id: BOT_NUDGE, label: "The comment that asks the review bot to resolve its threads", default: "", control: { kind: "text", trims: true }, refuses: refusesNothing, critical: { why: "it is posted on pull requests in your name" } }

const nudgesOf = (facts: PrFacts, nudge: string): number => facts.comments.filter((comment) => tends(facts, comment.by) && comment.body.trim() === nudge).length

export const askedSince = (facts: PrFacts, nudge: string): boolean => facts.comments.some((comment) => comment.body.trim() === nudge && madeSinceHead(facts, comment.at))

const askBot = async (tend: Tend, github: Client, ref: PrRef, before: PrFacts, body: string): Promise<Wrote> => {
  const head = before.head
  const unasked = wrote({ posted: null, done: `#${ref.number}: the review bot was already asked at ${short(head)}; nothing was posted` })
  if (askedSince(before, body)) return unasked
  const claimed = await change(tend, ref, (record) => ({ record: { ...record, nudged: head }, value: record.nudged !== head }))
  if (claimed.kind === "refused") return claimed
  if (!claimed.value) return unasked
  const sent = await sentOnce(tend, github, (within) => within.rest("POST", commentsPath(ref), { body }))
  if (sent.kind === "read") return wrote({ posted: urlOf(sent.value), done: `Asked the review bot to resolve its threads on #${ref.number} at ${short(head)}` })
  const after = await fresh(github, ref)
  if (after.kind === "found" && nudgesOf(after.facts, body) > nudgesOf(before, body)) return wrote({ posted: null, done: `Asked the review bot to resolve its threads on #${ref.number} at ${short(head)}` })
  const released = await change(tend, ref, (record) => ({ record: record.nudged === head ? { ...record, nudged: null } : record, value: null }))
  return released.kind === "refused" ? released : wroteRefusal(sent.fault, ref, "the comment asking the review bot")
}

export const resolveBot = async (tend: Tend, ref: PrRef, nudge: string): Promise<Wrote> => {
  if (blank(nudge)) return invalid(`${BOT_NUDGE} is empty: no comment asks the review bot to resolve its threads; the person sets it in settings`)
  const github = client(tend)
  const before = await fresh(github, ref)
  if (before.kind !== "found") return before
  return askBot(tend, github, ref, before.facts, nudge.trim())
}
