import { decodeWith, flag, refusesNothing, stampOf as stamp, type Json, type SettingDeclaration, type Tend } from "tend"

import { client, type Client, type Read } from "../github/client"
import { keptFacts, shape, tends, type MergeMethod, type PrFacts } from "../github/facts"
import { draftBlocks, landBlocks } from "./gates"
import { gateInputRefusal, gateRefusal, gatesView, gateWords, liftedFrom, liftedMail, passedGates, withGate, withoutGate, withoutLifted } from "./named-gates"
import { actRefusal } from "./holder"
import { madeSinceHead } from "./owes"
import { handOf } from "./progress"
import { fresh, notOpen, repoPath, type PrRef, type Refused } from "./reads"
import { change, NO_RULES, readRecord, type NamedGate, type PrRecord, type ProofKind, type Rule, type Rules, type SetRule } from "./record"
import { rulingsOf, type Rulings } from "./rulings"
import {
  changedNote,
  judge,
  movedNote,
  parseRule,
  planKeep,
  withProof,
  withRules,
  rulesRefusal,
  rulesView,
  undone,
  unmetAt,
  unmetOf,
  WRITE_WORDS,
  type Names,
  type Note,
  type Write,
} from "./rules"
import { blank, BODY_LIMIT, clipped, commentsPath, invalid, named, pullPath, sentOnce, urlOf, wrote, wroteRefusal, type Wrote } from "./send"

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

const onPersonsWords = (tend: Tend): boolean => thePerson(tend) || tend.checked().some((allowed) => allowed.words !== null)

const ownCode = (tend: Tend): boolean => tend.caller.kind === "toolkit" || tend.caller.kind === "supervisor"

const denied = (why: string): Refused => ({ kind: "refused", refusing: "denied", why })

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
    if (!hand.startsWith(TENDY)) return "Tend"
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
  return sent.kind === "fault" ? `the comment saying why: ${wroteRefusal(sent.fault, ref, "the comment").why}` : null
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

const liftPassed = async (tend: Tend, ref: PrRef, gates: readonly NamedGate[], facts: PrFacts): Promise<{ readonly open: readonly NamedGate[]; readonly troubles: readonly string[] }> => {
  const lifting = passedGates(gates, facts.passedChecks)
  if (lifting.length === 0) return { open: gates, troubles: [] }
  const changed = await change(tend, ref, (record) => {
    const after = withoutLifted(record.gates, lifting)
    return { record: { ...record, gates: after }, value: liftedFrom(record.gates, after) }
  })
  if (changed.kind === "refused") return { open: gates, troubles: [`the passed gates were not lifted: ${changed.why}`] }
  const troubles: string[] = []
  for (const gate of changed.value) {
    const setter = entryOf(tend, gate.by)
    if (gate.by.startsWith(TENDY) && setter === null) troubles.push(`the lifted ${gate.name} gate was not told to its setter: it has ended`)
    if (setter !== null) {
      const told = await tend.mail(setter.id, liftedMail(gate, ref.number))
      if (told.kind === "refused") troubles.push(`the lifted ${gate.name} gate was not told to ${setter.name}: ${told.refusal.why}`)
    }
  }
  return { open: changed.record.gates, troubles }
}

const sameJudging = (now: Rules, judged: Rules): boolean => JSON.stringify([now.rules, now.proofs]) === JSON.stringify([judged.rules, judged.proofs])

const keptSince = (now: Rules | null, judged: Rules, kept: Rules | null): Rules | null => {
  if (now === null || sameJudging(now, judged)) return kept
  const base = kept ?? NO_RULES
  return { ...base, rules: now.rules, proofs: now.proofs, unmet: [...new Set([...base.unmet, ...now.unmet])], judgedAt: null }
}

const notOpenKeep = async (tend: Tend, ref: PrRef, record: PrRecord, facts: PrFacts, from: string): Promise<Wrote> => {
  const held = record.held !== null
  const gated = record.gates.map(gateWords)
  if (facts.state === "closed") return wrote({ unmet: [], wrote: [], troubles: [`#${ref.number} is closed: nothing is written to it, and its rules, gates and hold stay for a reopen`], held, gated, judgedFrom: from })
  const forgot = await change(tend, ref, (now) => ({ record: forgotten(now), value: null }))
  const troubles = forgot.kind === "refused" ? [`#${ref.number} merged, but what held it was not forgotten: ${forgot.why}`] : []
  return wrote({ unmet: [], wrote: [], troubles, held, gated, judgedFrom: `${from}: #${ref.number} merged, so nothing is written to it and what held it is forgotten` })
}

export const keep = async (tend: Tend, ref: PrRef, given: Given): Promise<Wrote> => {
  const ready = await judging(tend, ref)
  if (ready.kind === "refused") return ready
  const { rules: book, gates, held } = ready.record
  if (book === null && gates.length === 0) return wrote({ unmet: [], wrote: [], troubles: [], held: held !== null, gated: [], judgedFrom: "nothing: it has no merge rules or gates" })
  const github = client(tend)
  const seen = await seenOf(tend, github, ref, given)
  if (seen.kind === "refused") return seen
  const facts = seen.facts
  if (facts.state !== "open") return notOpenKeep(tend, ref, ready.record, facts, seen.from)
  const lifted = await liftPassed(tend, ref, gates, facts)
  const afters = book === null ? { merged: [], troubles: [] } : await mergedSet(github, ref, book, seen.open)
  const judgedBook = book === null ? null : { ...book, merged: afters.merged }
  const judged = judgedBook === null ? [] : judge(judgedBook, facts, new Set(afters.merged))
  const blocks = draftBlocks(facts, ready.rulings, false)
  const plan = planKeep(judgedBook, judged, { head: facts.head, draft: facts.draft, autoMerge: facts.autoMerge, autoMergeMethod: facts.autoMergeMethod }, {
    held: held !== null,
    gated: lifted.open.length > 0,
    stacked: blocks.some((one) => one.gate === "unstacked"),
    draftBlocks: blocks.map((one) => one.why),
  })
  const troubles: string[] = [...lifted.troubles, ...afters.troubles, ...plan.troubles]
  const done: string[] = []
  const after = { kept: plan.kept, noted: judgedBook?.noted ?? null, faulted: false }
  const method = judgedBook?.requeueMethod ?? PRESS_METHOD
  for (const write of plan.writes) {
    const sent = await sendWrite(tend, github, facts, write, method)
    if (sent.kind === "fault") {
      troubles.push(`${WRITE_WORDS[write]}: ${wroteRefusal(sent.fault, ref, WRITE_WORDS[write]).why}`)
      after.kept = after.kept === null || judgedBook === null ? after.kept : undone(after.kept, judgedBook, write)
      after.faulted = true
    }
    if (sent.kind === "read") {
      done.push(WRITE_WORDS[write])
      const note = movedNote(judged, write, facts.head, namesOf(tend))
      const ours = note !== null && note.id !== after.noted && (await claimNote(tend, ref, note.id))
      const trouble = note === null || !ours ? null : await posted(tend, github, ref, note)
      if (note !== null && trouble !== null) await releaseNote(tend, ref, note.id, after.noted)
      if (note !== null && trouble === null) after.noted = note.id
      if (trouble !== null) troubles.push(trouble)
    }
  }
  if (judgedBook !== null) {
    const kept = after.kept === null ? null : { ...after.kept, noted: after.noted, merged: after.faulted && book !== null ? book.merged : after.kept.merged }
    const stored = await change(tend, ref, (record) => ({ record: { ...record, rules: keptSince(record.rules, judgedBook, kept) }, value: null }))
    if (stored.kind === "refused") troubles.push(`what the keep judged was not kept: ${stored.why}`)
  }
  return wrote({ unmet: unmetOf(judged), wrote: done, troubles, held: held !== null, gated: lifted.open.map(gateWords), judgedFrom: seen.from })
}

const rulesAnswer = async (tend: Tend, ref: PrRef, kept: Wrote, more: readonly string[]): Promise<Wrote> => {
  const now = await readRecord(tend, ref)
  if (now.kind === "refused") return now
  const said = kept.kind === "done" ? kept.done : { unmet: null, wrote: [], troubles: [`the next keep judges them: ${kept.why}`] }
  const troubles = [...((said.troubles ?? []) as readonly Json[]), ...more]
  return wrote({ rules: rulesView(now.record.rules, namesOf(tend)), unmet: said.unmet ?? null, wrote: said.wrote ?? [], troubles })
}

type RulesMoved = { readonly kind: "moved"; readonly before: readonly SetRule[] } | { readonly kind: "refused"; readonly why: string }

export const mergeRules = async (tend: Tend, ref: PrRef, written: readonly string[]): Promise<Wrote> => {
  const parsed = written.map((one) => parseRule(one, ref.number))
  const bad = parsed.find((one) => one.kind === "refused")
  if (bad?.kind === "refused") return invalid(bad.why)
  const next = parsed.flatMap((one) => (one.kind === "rule" ? [one.rule] : []))
  return moveRules(tend, ref, () => next)
}

export const moveRules = async (tend: Tend, ref: PrRef, nextOf: (book: Rules) => readonly Rule[]): Promise<Wrote> => {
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
  return rulesAnswer(tend, ref, kept, trouble === null ? [] : [trouble])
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
    const result = withGate(record.gates, gate, onPersonsWords(tend), ref.number, namesOf(tend))
    return result.kind === "refused" ? { record, value: result.why } : { record: { ...record, gates: result.gates }, value: null }
  })
  if (changed.kind === "refused") return changed
  if (changed.value !== null) return denied(changed.value)
  return wrote({ gated: ref.number, gate: gateWords(gate) })
}

export const liftGate = async (tend: Tend, ref: PrRef, name: string): Promise<Wrote> => {
  if (!onPersonsWords(tend)) return denied(`only the person lifts a gate, or a call allowed on the person's own words: a Tendy waiting on #${ref.number}'s ${name} gate never lifts it`)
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

const forgotten = (now: PrRecord): PrRecord => ({ ...now, rules: null, gates: [], held: null, nudged: null, nudgeRefused: null, verdicts: [], bar: null })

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
  const sent = await sentOnce(tend, github, (within) => within.rest("PUT", `${pullPath(ref)}/merge`, { merge_method: how, sha: facts.head }))
  if (sent.kind === "fault") return wroteRefusal(sent.fault, ref, "the merge")
  const forgot = await change(tend, ref, (now) => ({ record: forgotten(now), value: null }))
  return wrote({ merged: ref.number, head: facts.head, how, ...(forgot.kind === "refused" ? { troubles: [`merged, but what held it was not forgotten: ${forgot.why}`] } : {}) })
}

export const close = async (tend: Tend, ref: PrRef, comment: string | null): Promise<Wrote> => {
  const who = await actRefusal(tend, ref, "closes")
  if (who !== null) return who
  const kept = await readRecord(tend, ref)
  if (kept.kind === "refused") return kept
  const refusal = firstOf([thePerson(tend) ? null : gateRefusal(ref.number, kept.record.gates), holdRefusal(tend, ref, kept.record)])
  if (refusal !== null) return denied(refusal)
  const github = client(tend)
  const closed = await sentOnce(tend, github, (within) => within.rest("PATCH", pullPath(ref), { state: "closed" }))
  if (closed.kind === "fault") return wroteRefusal(closed.fault, ref, "closing it")
  const forgot = await change(tend, ref, (now) => ({ record: { ...forgotten(now), claim: null, holding: null }, value: null }))
  const troubles: { readonly [field: string]: Json } = forgot.kind === "refused" ? { troubles: [`closed, but what held it was not forgotten: ${forgot.why}`] } : {}
  const url = urlOf(closed.value)
  if (comment === null || blank(comment)) return wrote({ closed: true, url, comment: null, ...troubles })
  const said = await sentOnce(tend, github, (within) => within.rest("POST", commentsPath(ref), { body: clipped(comment, BODY_LIMIT) }))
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

export const BOT_NUDGE_SETTING: SettingDeclaration = { id: BOT_NUDGE, label: "The comment that asks the review bot to resolve its threads", default: "", control: { kind: "text", trims: true }, refuses: refusesNothing }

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
