import { decodeWith, flag, refusesNothing, tendyAbove, type Answer, type Json, type SettingDeclaration, type Tend } from "tend"

import { client, faultWords, isAnsweredNo, type Client, type Fault, type Read } from "../github/client"
import { absentOr, keptFacts, queueEntry, shape, tends, type MergeMethod, type PrFacts } from "../github/facts"
import { commented, NAME, ownWords } from "../garden/voice"
import { actingOf, adrConsent, handOfActing, UNDRAWN_WORDS } from "./acting"
import { blockedRefusal, blocksView, byWords, changedNote, judge, liftedMail, movedNote, openAt, parseBlock, pressedBlock, sameBlock, unmetOf, withBlocks, withoutLifted, withProof, type Doer, type Doers, type Judged, type Names, type Note } from "./blocks"
import { draftBlocks, landBlocks } from "./gates"
import { answeredWords, owedOf, WRITE_WORDS, type Done, type Owed, type Shown, type Write } from "./owed"
import { madeSinceHead } from "./owes"
import { fresh, isMissing, notOpen, repoPath, type PrRef, type Refused } from "./reads"
import { change, NOT_BLOCKED, readRecord, type AnsweredNo, type Block, type Blocked, type PrRecord, type ProofKind, type SetBlock } from "./record"
import { rulingsOf, type Rulings } from "./rulings"
import { finishWord } from "./word-status"
import { blank, BODY_LIMIT, clipped, commentsPath, denied, invalid, named, pullPath, sentOnce, urlOf, wrote, wroteRefusal, type Wrote } from "./send"
import { actRefusal, callerOf, lookerOf } from "./tender"
import { closedOf, howOf, type Closed } from "./tickets"

const TENDY = "tendy:"

const MUTATION: { readonly [W in Write]: string } = {
  dequeue: "mutation($id: ID!) { dequeuePullRequest(input: { id: $id }) { mergeQueueEntry { position } } }",
  draft: "mutation($id: ID!) { convertPullRequestToDraft(input: { pullRequestId: $id }) { pullRequest { isDraft } } }",
  ready: "mutation($id: ID!) { markPullRequestReadyForReview(input: { pullRequestId: $id }) { pullRequest { isDraft } } }",
  autoMergeOff: "mutation($id: ID!) { disablePullRequestAutoMerge(input: { pullRequestId: $id }) { pullRequest { number } } }",
  autoMergeOn: "mutation($id: ID!, $method: PullRequestMergeMethod!) { enablePullRequestAutoMerge(input: { pullRequestId: $id, mergeMethod: $method }) { pullRequest { number } } }",
}

const ENQUEUE = "mutation($id: ID!, $head: GitObjectID!) { enqueuePullRequest(input: { pullRequestId: $id, expectedHeadOid: $head }) { mergeQueueEntry { position } } }"

export const MERGE_HOWS = ["squash", "merge", "rebase"] as const

export type MergeHow = (typeof MERGE_HOWS)[number]

export const thePerson = (tend: Tend): boolean => actingOf(tend).kind === "person"

export const actingHand = (tend: Tend): string | null => handOfActing(actingOf(tend))

const ownCode = (tend: Tend): boolean => tend.caller.kind === "toolkit" || tend.caller.kind === "supervisor"

const entryOf = (tend: Tend, hand: string) => (hand.startsWith(TENDY) ? (tend.roster().entries.find((entry) => entry.id === hand.slice(TENDY.length)) ?? null) : null)

export const startedBy = (tend: Tend): readonly string[] => {
  const acting = actingOf(tend)
  if (acting.kind !== "tendy") return []
  return tend.roster().entries.flatMap((entry) => (tendyAbove(entry) === acting.tendy ? [`${TENDY}${entry.id}`] : []))
}

const liveOf =
  (tend: Tend) =>
  (hand: string): boolean =>
    !hand.startsWith(TENDY) || entryOf(tend, hand) !== null

const doerOf = (tend: Tend, hand: string): Doer => {
  const entry = entryOf(tend, hand)
  const above = entry === null ? null : tendyAbove(entry)
  return { hand, startedBy: above === null ? null : `${TENDY}${above}` }
}

export const namesOf =
  (tend: Tend): Names =>
  (hand) => {
    if (hand === "person") return "the person"
    if (!hand.startsWith(TENDY)) return NAME
    return entryOf(tend, hand)?.name ?? `a Tendy that has ended (${hand.slice(TENDY.length)})`
  }

export const doersOf =
  (tend: Tend): Doers =>
  (name) => {
    if (name === "person") return { hand: "person", startedBy: null }
    const entry = tend.roster().entries.find((one) => one.id === name || one.name.toLowerCase() === name.toLowerCase())
    return entry === undefined ? null : doerOf(tend, `${TENDY}${entry.id}`)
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
    if (record.blocked === null) return { record, value: true }
    if (record.blocked.noted === id) return { record, value: false }
    return { record: { ...record, blocked: { ...record.blocked, noted: id } }, value: true }
  })
  return changed.kind === "refused" || changed.value
}

const releaseNote = async (tend: Tend, ref: PrRef, id: string, was: string | null): Promise<void> => {
  await change(tend, ref, (record) => ({ record: record.blocked === null || record.blocked.noted !== id ? record : { ...record, blocked: { ...record.blocked, noted: was } }, value: null }))
}

const posted = async (tend: Tend, github: Client, ref: PrRef, note: Note): Promise<string | null> => {
  const sent = await sentOnce(tend, github, (within) => within.rest("POST", commentsPath(ref), { body: note.words }))
  return sent.kind === "fault" ? wroteRefusal(sent.fault, ref, "the comment").why : null
}

export const blockedNow = (tend: Tend, record: PrRecord, head: string) => blocksView(openAt(record.blocked, head), namesOf(tend))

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

type PullStands = { readonly kind: "merged" } | { readonly kind: "unmerged" } | { readonly kind: "missing" } | { readonly kind: "trouble"; readonly why: string }

const standsOf = async (github: Client, ref: PrRef, number: number): Promise<PullStands> => {
  const read = await github.rest("GET", `${repoPath(ref)}/pulls/${number}`, null)
  if (read.kind === "fault" && isMissing(read.fault)) return { kind: "missing" }
  if (read.kind === "fault") return { kind: "trouble", why: wroteRefusal(read.fault, { ...ref, number }, "the read").why }
  const decoded = decodeWith(mergedPull, read.value)
  return decoded.kind === "decoded" && decoded.value.merged ? { kind: "merged" } : { kind: "unmerged" }
}

const missingWords = (ref: PrRef, number: number): string => `#${number} is not a pull request GitHub shows in ${ref.owner}/${ref.repo}, so the block on it never ends by itself: remove it with pr.unblock #${number}`

const prNumbers = (book: Blocked): readonly number[] => book.blocks.flatMap((set) => (set.block.kind === "pr" ? [set.block.pr] : []))

type Afters = { readonly merged: readonly number[]; readonly troubles: readonly string[]; readonly missing: readonly string[] }

const mergedSet = async (github: Client, ref: PrRef, book: Blocked, open: readonly number[]): Promise<Afters> => {
  const merged: number[] = [...book.merged]
  const troubles: string[] = []
  const missing: string[] = []
  for (const number of prNumbers(book).filter((one) => !merged.includes(one) && !open.includes(one))) {
    const read = await standsOf(github, ref, number)
    if (read.kind === "merged") merged.push(number)
    if (read.kind === "missing") missing.push(missingWords(ref, number))
    if (read.kind === "trouble") troubles.push(`#${number} could not be read, so it counts unmerged: ${read.why}`)
  }
  return { merged, troubles, missing }
}

type Failure = { readonly what: string; readonly why: string }

type Ending = { readonly set: SetBlock; readonly why: string }

type Moving = { readonly set: SetBlock; readonly to: string; readonly why: string }

type Lifted = { readonly record: PrRecord; readonly lifted: readonly string[]; readonly failed: readonly Failure[] }

export const passedChecks = (book: Blocked, facts: PrFacts): readonly Ending[] =>
  book.blocks.flatMap((set) => (set.block.kind === "check" && facts.passedChecks.includes(set.block.check) ? [{ set, why: `its ${set.block.check} check passed` }] : []))

export const hasTickets = (book: Blocked): boolean => book.blocks.some((set) => set.block.kind === "ticket")

type Tickets = { readonly ending: readonly Ending[]; readonly moving: readonly Moving[]; readonly failed: readonly Failure[] }

const LIFTS = ["done", "canceled"]

const unreadTicket = (closed: Closed): Failure => {
  const ticket = closed.ticket
  if (closed.closing.kind === "gone") return { what: `the ticket ${ticket}`, why: `Linear answers it as gone, which a moved key, a lost permission or a Linear error look like too, so it does not lift: remove it with pr.unblock ${ticket} once it is truly gone` }
  return { what: `the ticket ${ticket}`, why: `Linear answers it as ${howOf(closed.closing)}, which Tend cannot follow to an open ticket, so it does not lift` }
}

const ticketOf = (set: SetBlock): string | null => (set.block.kind === "ticket" ? set.block.ticket : null)

const closedTickets = async (tend: Tend, book: Blocked): Promise<Tickets> => {
  const tickets = book.blocks.flatMap((set) => (set.block.kind === "ticket" ? [set.block.ticket] : []))
  if (tickets.length === 0) return { ending: [], moving: [], failed: [] }
  const read = await closedOf(tend, tickets)
  if (read.kind === "refused") return { ending: [], moving: [], failed: [{ what: "the tickets it is blocked by", why: `not read, so none lifts: ${read.why}` }] }
  const ending: Ending[] = []
  const moving: Moving[] = []
  const failed: Failure[] = []
  for (const set of book.blocks) {
    const closed = read.closed.find((one) => one.ticket === ticketOf(set))
    if (closed === undefined) continue
    const of = closed.closing.of
    if (LIFTS.includes(closed.closing.kind)) ending.push({ set, why: `${closed.ticket} closed (${closed.closing.kind})` })
    else if (closed.closing.kind === "duplicate" && of !== null && of !== closed.ticket) moving.push({ set, to: of, why: `${closed.ticket} closed as a duplicate of ${of}` })
    else failed.push(unreadTicket(closed))
  }
  return { ending, moving, failed }
}

const toldOf = async (tend: Tend, ref: PrRef, ended: Ending): Promise<string> => {
  const names = namesOf(tend)
  const by = byWords(ended.set.block, names)
  const setter = entryOf(tend, ended.set.by)
  if (setter === null) return ended.set.by.startsWith(TENDY) ? `${by}: its setter has ended, so nobody was told` : by
  const told = await tend.mail(setter.id, liftedMail(ended.set, ref.number, ended.why, names))
  return told.kind === "refused" ? `${by}: ${setter.name} was not told: ${told.refusal.why}` : `${by}: ${setter.name} was told`
}

const sameSet = (one: SetBlock, other: SetBlock): boolean => sameBlock(one.block, other.block) && one.by === other.by && one.at === other.at

const movedTo = (book: Blocked, moves: readonly Moving[]): Blocked => {
  const left = withoutLifted(
    book,
    moves.map((one) => one.set),
  )
  const added = moves.flatMap((one): readonly SetBlock[] => [{ block: { kind: "ticket", ticket: one.to }, by: one.set.by, at: one.set.at }])
  const fresh = added.filter((set, at) => !left.blocks.some((kept) => sameBlock(kept.block, set.block)) && added.findIndex((one) => sameBlock(one.block, set.block)) === at)
  return { ...left, blocks: [...left.blocks, ...fresh], unmet: [...left.unmet, ...fresh.map((set) => set.block)] }
}

const movedOf = async (tend: Tend, ref: PrRef, moved: Moving): Promise<string> => {
  const names = namesOf(tend)
  const from = byWords(moved.set.block, names)
  const setter = entryOf(tend, moved.set.by)
  if (setter === null) return moved.set.by.startsWith(TENDY) ? `${from}: now ${moved.to}; its setter has ended, so nobody was told` : `${from}: now ${moved.to}`
  const told = await tend.mail(setter.id, `#${ref.number} is now blocked by ${moved.to}, not ${from}: ${moved.why}.`)
  return told.kind === "refused" ? `${from}: now ${moved.to}; ${setter.name} was not told: ${told.refusal.why}` : `${from}: now ${moved.to}; ${setter.name} was told`
}

type Changes = { readonly gone: readonly Ending[]; readonly moved: readonly Moving[] }

const liftEnded = async (tend: Tend, ref: PrRef, record: PrRecord, book: Blocked, facts: PrFacts): Promise<Lifted> => {
  const tickets = await closedTickets(tend, book)
  const ending = [...passedChecks(book, facts), ...tickets.ending]
  if (ending.length === 0 && tickets.moving.length === 0) return { record, lifted: [], failed: tickets.failed }
  const changed = await change<Changes>(tend, ref, (now) => {
    const kept = now.blocked
    if (kept === null) return { record: now, value: { gone: [], moved: [] } }
    const gone = ending.filter((one) => kept.blocks.some((set) => sameSet(set, one.set)))
    const moved = tickets.moving.filter((one) => kept.blocks.some((set) => sameSet(set, one.set)))
    const lifted = withoutLifted(
      kept,
      gone.map((one) => one.set),
    )
    return { record: { ...now, blocked: movedTo(lifted, moved) }, value: { gone, moved } }
  })
  if (changed.kind === "refused") return { record, lifted: [], failed: [...tickets.failed, { what: "the blocks that ended", why: `not lifted: ${changed.why}` }] }
  const lifted: string[] = []
  for (const one of changed.value.gone) lifted.push(await toldOf(tend, ref, one))
  for (const one of changed.value.moved) lifted.push(await movedOf(tend, ref, one))
  return { record: changed.record, lifted, failed: tickets.failed }
}

const sameJudging = (now: Blocked, judged: Blocked): boolean => JSON.stringify([now.blocks, now.proofs]) === JSON.stringify([judged.blocks, judged.proofs])

type KeptAfter = { readonly blocked: Blocked | null; readonly same: boolean }

const keptAfter = (now: Blocked | null, plan: Planned, done: Done, merged: readonly number[]): KeptAfter => {
  const base = now ?? NOT_BLOCKED
  const same = (now === null && plan.book === null) || (now !== null && plan.book !== null && sameJudging(now, plan.book))
  const next = plan.owed.next(base, done)
  if (next === null) return { blocked: null, same }
  const cached = [...new Set([...base.merged, ...merged])]
  return { blocked: same ? { ...next, merged: cached } : { ...next, unmet: base.unmet, judgedAt: null, merged: cached }, same }
}

type Answered = { readonly write: Write; readonly head: string; readonly says: string }

type Said = { readonly wrote: readonly string[]; readonly answeredNo: readonly Answered[]; readonly lifted: readonly string[]; readonly blockedBy: readonly string[]; readonly judgedFrom: string }

export type KeepAnswer =
  | ({ readonly kind: "settled" } & Said)
  | ({ readonly kind: "waits"; readonly waits: readonly string[] } & Said)
  | ({ readonly kind: "failed"; readonly failed: readonly Failure[]; readonly waits: readonly string[]; readonly again: string } & Said)
  | Refused

export const LOOKS_AGAIN = "a look tries again while automations are on in the looker's garden and Safety lets the call through; otherwise call pr.keepBlocks once the trouble clears"

export const NOBODY_LOOKS = "nothing looks at it again by itself: call pr.keepBlocks once the trouble clears"

const againOf = (tend: Tend, record: PrRecord): string => (lookerOf(tend, record) === null ? NOBODY_LOOKS : LOOKS_AGAIN)

const answerOf = (tend: Tend, record: PrRecord, said: Said, waits: readonly string[], failed: readonly Failure[]): KeepAnswer => {
  if (failed.length > 0) return { kind: "failed", failed, waits, again: againOf(tend, record), ...said }
  return waits.length === 0 ? { kind: "settled", ...said } : { kind: "waits", waits, ...said }
}

const NOTHING_SAID = { wrote: [], answeredNo: [], lifted: [], blockedBy: [] }

const notOpenKeep = async (tend: Tend, ref: PrRef, record: PrRecord, facts: PrFacts, from: string): Promise<KeepAnswer> => {
  if (facts.state === "closed") return answerOf(tend, record, { ...NOTHING_SAID, judgedFrom: from }, [`#${ref.number} is closed: nothing is written to it, and its blocks stay for a reopen`], [])
  const forgot = await change(tend, ref, (now) => ({ record: forgotten(now), value: null }))
  const failed = forgot.kind === "refused" ? [{ what: "what blocked it", why: `not forgotten: ${forgot.why}` }] : []
  return answerOf(tend, record, { ...NOTHING_SAID, judgedFrom: `${from}: #${ref.number} merged, so nothing is written to it and what blocked it is forgotten` }, [], failed)
}

const shownOf = (facts: PrFacts): Shown => ({ head: facts.head, draft: facts.draft, queued: facts.queuePosition !== null, autoMerge: facts.autoMerge, autoMergeMethod: facts.autoMergeMethod })

export type Planned = { readonly owed: Owed; readonly judged: readonly Judged[]; readonly book: Blocked | null }

export const planned = (record: PrRecord, facts: PrFacts, merged: readonly number[], rulings: Rulings, names: Names): Planned => {
  const book = record.blocked === null ? null : { ...record.blocked, merged }
  const judged = book === null ? [] : judge(book, facts, new Set(merged))
  const blocks = draftBlocks(facts, rulings, false)
  const owed = owedOf(book, judged, shownOf(facts), { stacked: blocks.some((one) => one.gate === "unstacked"), draftBlocks: blocks.map((one) => one.why) }, names)
  return { owed, judged, book }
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
    ? `auto-merge was on before the wait, and GitHub will not turn it back on because ${named(ref)} can merge now: merging it is its tender's or the person's`
    : `auto-merge was on before the wait, and GitHub answered no to turning it back on (${no.why}): Tend leaves it off, and turning it on or merging it is its tender's or the person's`

const saysOf = (ref: PrRef, facts: PrFacts, no: AnsweredNo): string => (no.write === "autoMergeOn" ? onRefusedWords(ref, facts, no) : answeredWords(no))

type Pass = { readonly answer: KeepAnswer; readonly again: boolean }

const keepOnce = async (tend: Tend, ref: PrRef, given: Given): Promise<Pass> => {
  const answer = (kept: KeepAnswer): Pass => ({ answer: kept, again: false })
  const ready = await judging(tend, ref)
  if (ready.kind === "refused") return answer(ready)
  const record = ready.record
  if (record.blocked === null) return answer({ kind: "settled", ...NOTHING_SAID, judgedFrom: "nothing: nothing blocks it" })
  const github = client(tend)
  const seen = await seenOf(tend, github, ref, given)
  if (seen.kind === "refused") return answer(seen)
  const facts = seen.facts
  if (facts.state !== "open") return answer(await notOpenKeep(tend, ref, record, facts, seen.from))
  const names = namesOf(tend)
  const lifted = await liftEnded(tend, ref, record, record.blocked, facts)
  const book = lifted.record.blocked
  const afters = book === null ? { merged: [], troubles: [], missing: [] } : await mergedSet(github, ref, book, seen.open)
  const plan = planned(lifted.record, facts, afters.merged, ready.rulings, names)
  const sent = await written(tend, github, ref, facts, plan)
  const done: Done = { accepted: sent.accepted, answeredNo: sent.answeredNo }
  const failed: Failure[] = [...lifted.failed, ...afters.troubles.map((why) => ({ what: "a pull request it is blocked by", why })), ...sent.failed]
  const stored = plan.book !== null || sent.accepted.length > 0 || sent.answeredNo.length > 0 ? await change(tend, ref, (now) => {
    const after = keptAfter(now.blocked, plan, done, afters.merged)
    return { record: { ...now, blocked: after.blocked }, value: after.same }
  }) : null
  if (stored !== null && stored.kind === "refused") failed.push({ what: "what the keep judged", why: `not kept: ${stored.why}` })
  const answered = sent.answeredNo.map((no) => ({ write: no.write, head: no.head, says: saysOf(ref, facts, no) }))
  const said = { wrote: sent.accepted.map((write) => WRITE_WORDS[write]), answeredNo: answered, lifted: lifted.lifted, blockedBy: unmetOf(plan.judged).map((block) => byWords(block, names)), judgedFrom: seen.from }
  const kept = answerOf(tend, record, said, [...plan.owed.waits, ...afters.missing, ...answered.map((one) => one.says)], failed)
  return { answer: kept, again: stored !== null && stored.kind === "changed" && !stored.value }
}

const joined = (first: KeepAnswer, then: KeepAnswer): KeepAnswer => {
  if (first.kind === "refused" || then.kind === "refused") return then
  return { ...then, wrote: [...first.wrote, ...then.wrote], lifted: [...first.lifted, ...then.lifted], answeredNo: [...first.answeredNo, ...then.answeredNo] }
}

export const keep = async (tend: Tend, ref: PrRef, given: Given): Promise<KeepAnswer> => {
  const first = await keepOnce(tend, ref, given)
  if (!first.again) return first.answer
  const then = await keepOnce(tend, ref, { facts: null, open: [] })
  return joined(first.answer, then.answer)
}

const failedWords = (kept: Extract<KeepAnswer, { readonly kind: "failed" }>): string => {
  const wrote = kept.wrote.length === 0 ? "nothing was written" : `${kept.wrote.join(", ")} went through`
  return `${kept.failed.map((one) => `${one.what}: ${one.why}`).join("; ")}; ${wrote}; ${kept.again}`
}

const unreachable = (why: string): Refused => ({ kind: "refused", refusing: "unreachable", why })

const saidOf = (kept: Exclude<KeepAnswer, Refused>): { readonly [field: string]: Json } => {
  const base = { kept: kept.kind, wrote: kept.wrote, answeredNo: kept.answeredNo, lifted: kept.lifted, blockedBy: kept.blockedBy, judgedFrom: kept.judgedFrom }
  return kept.kind === "settled" ? { ...base, waits: [] } : { ...base, waits: kept.waits }
}

export const keepAnswer = (ref: PrRef, kept: KeepAnswer): Wrote => {
  if (kept.kind === "refused") return kept
  if (kept.kind === "failed") return unreachable(`not kept whole: ${failedWords(kept)}`)
  return wrote(saidOf(kept))
}

export const keepBlocks = async (tend: Tend, ref: PrRef, given: Given): Promise<Wrote> => keepAnswer(ref, await keep(tend, ref, given))

const blocksAnswer = async (tend: Tend, ref: PrRef, kept: KeepAnswer, more: readonly Failure[]): Promise<Wrote> => {
  const now = await readRecord(tend, ref)
  if (now.kind === "refused") return now
  const blocks = blocksView((now.record.blocked ?? NOT_BLOCKED).blocks, namesOf(tend))
  const notes = more.map((one) => `${one.what}: ${one.why}`)
  if (kept.kind === "refused") return unreachable(`the blocks are written, but nothing was judged: ${[kept.why, ...notes].join("; ")}; ${againOf(tend, now.record)}`)
  if (kept.kind === "failed") return unreachable(`the blocks are written, but not kept whole: ${[failedWords(kept), ...notes].join("; ")}`)
  if (notes.length > 0) return unreachable(`the blocks are written and kept, but ${notes.join("; ")}`)
  return wrote({ blocks, ...saidOf(kept) })
}

type BlocksMoved = { readonly kind: "moved"; readonly before: readonly SetBlock[] } | { readonly kind: "refused"; readonly why: string }

export type Moved = { readonly kind: "moved"; readonly answer: Wrote; readonly kept: boolean } | Refused

export const moveBlocks = async (tend: Tend, ref: PrRef, nextOf: (book: Blocked) => readonly Block[]): Promise<Moved> => {
  const by = actingHand(tend)
  if (by === null) return denied(UNDRAWN_WORDS)
  const at = tend.world.clock.now()
  const names = namesOf(tend)
  const started = startedBy(tend)
  const changed = await change<BlocksMoved>(tend, ref, (record) => {
    const book = record.blocked ?? NOT_BLOCKED
    const result = withBlocks(book, nextOf(book), { by, person: thePerson(tend), started, at, names, live: liveOf(tend) })
    if (result.kind === "refused") return { record, value: result }
    return { record: { ...record, blocked: result.blocked }, value: { kind: "moved", before: book.blocks } }
  })
  if (changed.kind === "refused") return changed
  if (changed.value.kind === "refused") return denied(changed.value.why)
  const kept = await keep(tend, ref, { facts: null, open: [] })
  const now = await readRecord(tend, ref)
  if (now.kind === "refused") return now
  const note = changedNote(by, at, changed.value.before, now.record.blocked ?? NOT_BLOCKED, started, names)
  const trouble = note === null ? null : await posted(tend, client(tend), ref, note)
  const answer = await blocksAnswer(tend, ref, kept, trouble === null ? [] : [{ what: "the comment saying what changed", why: trouble }])
  return { kind: "moved", answer, kept: answer.kind === "done" }
}

const ticketRefusal = async (tend: Tend, block: Block): Promise<Refused | null> => {
  if (block.kind !== "ticket") return null
  const read = await closedOf(tend, [block.ticket])
  if (read.kind === "refused") return unreachable(`Tend cannot tell whether ${block.ticket} is open, so nothing is blocked by it: ${read.why}`)
  const closed = read.closed.find((one) => one.ticket === block.ticket)
  if (closed === undefined) return null
  return invalid(closed.closing.kind === "gone" ? `${block.ticket} is not a ticket Linear knows, so nothing is blocked by it` : `${block.ticket} is closed already (${howOf(closed.closing)}), so nothing is blocked by it`)
}

const pullRefusal = async (tend: Tend, ref: PrRef, block: Block): Promise<Refused | null> => {
  if (block.kind !== "pr") return null
  const stands = await standsOf(client(tend), ref, block.pr)
  if (stands.kind === "missing") return invalid(`#${block.pr} is not a pull request in ${ref.owner}/${ref.repo}, so nothing is blocked by it`)
  return stands.kind === "trouble" ? unreachable(`Tend cannot tell whether #${block.pr} is a pull request in ${ref.owner}/${ref.repo}, so nothing is blocked by it: ${stands.why}`) : null
}

const blockRefusal = async (tend: Tend, ref: PrRef, block: Block): Promise<Refused | null> => (await ticketRefusal(tend, block)) ?? (await pullRefusal(tend, ref, block))

const added = (tend: Tend, ref: PrRef, block: Block): Promise<Moved> => moveBlocks(tend, ref, (book) => [...book.blocks.map((set) => set.block), block])

export const blockBy = async (tend: Tend, ref: PrRef, written: string): Promise<Wrote> => {
  const read = parseBlock(written, ref.number, doersOf(tend))
  if (read.kind === "refused") return invalid(read.why)
  const refused = await blockRefusal(tend, ref, read.block)
  if (refused !== null) return refused
  const moved = await added(tend, ref, read.block)
  return moved.kind === "moved" ? moved.answer : moved
}

const notBlockedWords = (ref: PrRef, written: string, book: Blocked | null, names: Names): string => {
  const now = (book ?? NOT_BLOCKED).blocks.map((set) => byWords(set.block, names))
  return now.length === 0 ? `nothing blocks #${ref.number}` : `#${ref.number} is not blocked by ${written.trim()}; it is blocked by ${now.join(", ")}`
}

const namedBlock = (tend: Tend, ref: PrRef, book: Blocked | null, written: string): Block | null => {
  const names = namesOf(tend)
  const blocks = (book ?? NOT_BLOCKED).blocks
  const shown = blocks.find((set) => byWords(set.block, names) === written.trim())
  if (shown !== undefined) return shown.block
  const read = parseBlock(written, ref.number, doersOf(tend))
  return read.kind === "block" && blocks.some((set) => sameBlock(set.block, read.block)) ? read.block : null
}

export const unblock = async (tend: Tend, ref: PrRef, written: string): Promise<Wrote> => {
  const kept = await readRecord(tend, ref)
  if (kept.kind === "refused") return kept
  const book = kept.record.blocked
  const target = namedBlock(tend, ref, book, written)
  if (target === null) return invalid(notBlockedWords(ref, written, book, namesOf(tend)))
  const moved = await moveBlocks(tend, ref, (now) => now.blocks.map((set) => set.block).filter((one) => !sameBlock(one, target)))
  return moved.kind === "moved" ? moved.answer : moved
}

const plainLink = (link: string): boolean => !/[\s()<>]/.test(link)

export const proved = async (tend: Tend, ref: PrRef, kind: ProofKind, link: string): Promise<Wrote> => {
  const prefix = `https://github.com/${ref.owner}/${ref.repo}/pull/${ref.number}`
  const into = link === prefix || link.startsWith(`${prefix}#`) || link.startsWith(`${prefix}/`)
  if (!into || !plainLink(link)) return invalid(`the link must point into #${ref.number}, like ${prefix}#issuecomment-123: the comment that records it`)
  const found = await fresh(client(tend), ref)
  if (found.kind !== "found") return found
  const by = actingHand(tend)
  if (by === null) return denied(UNDRAWN_WORDS)
  const proof = { kind, head: found.facts.head, link, by, at: tend.world.clock.now() }
  const changed = await change<string | null>(tend, ref, (record) => {
    const result = withProof(record.blocked ?? NOT_BLOCKED, proof)
    return result.kind === "refused" ? { record, value: result.why } : { record: { ...record, blocked: result.blocked }, value: null }
  })
  if (changed.kind === "refused") return changed
  if (changed.value !== null) return invalid(`${named(ref)} ${changed.value}`)
  return blocksAnswer(tend, ref, await keep(tend, ref, { facts: null, open: [] }), [])
}

type Pressing = { readonly kind: "pressing"; readonly rulings: Rulings; readonly record: PrRecord; readonly facts: PrFacts } | Refused

const pressing = async (tend: Tend, github: Client, ref: PrRef): Promise<Pressing> => {
  const ready = await judging(tend, ref)
  if (ready.kind === "refused") return ready
  const found = await fresh(github, ref)
  return found.kind === "found" ? { kind: "pressing", rulings: ready.rulings, record: ready.record, facts: found.facts } : found
}

const blocksRefusal = (ref: PrRef, what: string, whys: readonly string[]): string | null => (whys.length === 0 ? null : `#${ref.number} does not ${what}: ${whys.join("; ")}`)

const firstOf = (refusals: readonly (string | null)[]): string | null => refusals.find((one) => one !== null) ?? null

const forgotten = (now: PrRecord): PrRecord => ({ ...now, blocked: null, nudged: null, nudgeRefused: null, verdicts: [] })

const enqueuedShape = shape({ enqueuePullRequest: shape({ mergeQueueEntry: absentOr(queueEntry, null) }) })

const GITHUB_SAID_NO = "GitHub answered no: "

const githubWords = (fault: Fault): string => {
  if (fault.kind === "tried") return githubWords(fault.last)
  if (fault.kind === "status") return fault.message ?? `HTTP ${fault.status}`
  if (fault.kind === "graphql") return fault.why
  return faultWords(fault)
}

const mergeRefusal = (fault: Fault, ref: PrRef, what: string): Refused => {
  const refusal = wroteRefusal(fault, ref, what)
  return refusal.refusing === "unreachable" && isAnsweredNo(fault) ? denied(`${GITHUB_SAID_NO}${githubWords(fault)}`) : refusal
}

export const githubSaidNo = (answer: Answer): string | null =>
  answer.kind === "refused" && answer.refusal.kind.kind === "denied" && answer.refusal.why.startsWith(GITHUB_SAID_NO) ? answer.refusal.why.slice(GITHUB_SAID_NO.length) : null

const enqueued = async (tend: Tend, github: Client, ref: PrRef, facts: PrFacts): Promise<Wrote> => {
  const sent = await sentOnce(tend, github, (within) => within.graphql(ENQUEUE, { id: facts.id, head: facts.head }))
  if (sent.kind === "fault") return mergeRefusal(sent.fault, ref, "adding it to the merge queue")
  const read = decodeWith(enqueuedShape, sent.value)
  return wrote({ queued: ref.number, head: facts.head, position: read.kind === "decoded" ? (read.value.enqueuePullRequest.mergeQueueEntry?.position ?? null) : null })
}

export const headMovedWords = (number: number, asked: string, shown: string): string => `#${number} is at ${shown.slice(0, 7)} now, not ${asked.slice(0, 7)} as asked: read it again with pr.view, and merge the head you mean; nothing was merged`

export const merge = async (tend: Tend, ref: PrRef, how: MergeHow, head: string, adr = false, expectedTender?: Json): Promise<Wrote> => {
  const consent = adrConsent(tend, adr, expectedTender)
  const who = await actRefusal(tend, ref, "merges", consent)
  if (who !== null) return who
  const github = client(tend)
  const press = await pressing(tend, github, ref)
  if (press.kind === "refused") return press
  const { facts, record } = press
  if (facts.head !== head) return invalid(headMovedWords(ref.number, head, facts.head))
  const refusal = firstOf([blocksRefusal(ref, "land yet", landBlocks(facts, press.rulings, consent !== null || thePerson(tend)).map((one) => one.why)), blockedRefusal(ref.number, record.blocked, facts.head, namesOf(tend))])
  if (refusal !== null) return denied(refusal)
  if (consent !== null) {
    const changed = await actRefusal(tend, ref, "merges", consent)
    if (changed !== null) return changed
  }
  if (facts.queuePosition !== null) return wrote({ queued: ref.number, head: facts.head, position: facts.queuePosition })
  if (facts.mergeQueue) return enqueued(tend, github, ref, facts)
  const sent = await sentOnce(tend, github, (within) => within.rest("PUT", `${pullPath(ref)}/merge`, { merge_method: how, sha: facts.head }))
  if (sent.kind === "fault") return mergeRefusal(sent.fault, ref, "the merge")
  const forgot = await change(tend, ref, (now) => ({ record: forgotten(now), value: null }))
  await finishWord(tend, ref, record.tending, "merged")
  return wrote({ merged: ref.number, head: facts.head, how, ...(forgot.kind === "refused" ? { troubles: [`merged, but what blocked it was not forgotten: ${forgot.why}`] } : {}) })
}

export const ONLY_THE_OPENING = "pr.close's comment is only Tendy's opening, which Tend writes itself: give the words after it, or no comment; nothing was closed"

const lastJudged = (book: Blocked | null): string => (book === null ? "" : (book.judgedAt ?? ""))

export const close = async (tend: Tend, ref: PrRef, comment: string | null): Promise<Wrote> => {
  if (comment !== null && !blank(comment) && blank(ownWords(comment))) return invalid(ONLY_THE_OPENING)
  const who = await actRefusal(tend, ref, "closes")
  if (who !== null) return who
  const kept = await readRecord(tend, ref)
  if (kept.kind === "refused") return kept
  const refusal = blockedRefusal(ref.number, kept.record.blocked, lastJudged(kept.record.blocked), namesOf(tend))
  if (refusal !== null) return denied(refusal)
  const github = client(tend)
  const closed = await sentOnce(tend, github, (within) => within.rest("PATCH", pullPath(ref), { state: "closed" }))
  if (closed.kind === "fault") return wroteRefusal(closed.fault, ref, "closing it")
  const closer = callerOf(tend)
  const forgot = await change(tend, ref, (now) => ({ record: { ...forgotten(now), claim: null, tending: closer !== null && now.tending?.tendy === closer ? null : now.tending }, value: null }))
  await finishWord(tend, ref, kept.record.tending, "closed")
  const troubles: { readonly [field: string]: Json } = forgot.kind === "refused" ? { troubles: [`closed, but what blocked it was not forgotten: ${forgot.why}`] } : {}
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
  const refusal = firstOf([blocksRefusal(ref, "leave draft, so it stays one", draftBlocks(facts, press.rulings, thePerson(tend)).map((one) => one.why)), blockedRefusal(ref.number, record.blocked, facts.head, namesOf(tend))])
  if (refusal !== null) return denied(refusal)
  const sent = await sendWrite(tend, github, facts, "ready", PRESS_METHOD)
  if (sent.kind === "fault") return wroteRefusal(sent.fault, ref, "marking it ready")
  return wrote({ ready: ref.number, sent: true })
}

type Drafting = { readonly kind: "drafted"; readonly sent: boolean; readonly dequeued: boolean } | Refused

const drafting = async (tend: Tend, ref: PrRef): Promise<Drafting> => {
  const github = client(tend)
  const found = await fresh(github, ref)
  if (found.kind !== "found") return found
  const out = found.facts.queuePosition === null ? null : await sendWrite(tend, github, found.facts, "dequeue", PRESS_METHOD)
  if (out !== null && out.kind === "fault") return wroteRefusal(out.fault, ref, "taking it out of the merge queue")
  const sent = found.facts.draft ? null : await sendWrite(tend, github, found.facts, "draft", PRESS_METHOD)
  if (sent !== null && sent.kind === "fault") return wroteRefusal(sent.fault, ref, "the move to draft")
  return { kind: "drafted", sent: sent !== null, dequeued: out !== null }
}

const keptAsTends = async (tend: Tend, ref: PrRef, block: Block, made: Extract<Drafting, { readonly kind: "drafted" }>): Promise<boolean> => {
  const changed = await change(tend, ref, (now) => {
    const book = now.blocked
    if (book === null || !book.unmet.some((one) => sameBlock(one, block))) return { record: now, value: false }
    const requeue = book.requeue || made.dequeued
    const requeueMethod = made.dequeued && !book.requeue ? (book.requeueMethod ?? PRESS_METHOD) : book.requeueMethod
    return { record: { ...now, blocked: { ...book, drafted: book.drafted || made.sent, requeue, requeueMethod } }, value: true }
  })
  return changed.kind === "changed" && changed.value
}

export const draft = async (tend: Tend, ref: PrRef, blockedBy: string): Promise<Wrote> => {
  const presser = actingHand(tend)
  if (presser === null) return denied(UNDRAWN_WORDS)
  const made = await drafting(tend, ref)
  if (made.kind === "refused") return made
  const base = { draft: ref.number, sent: made.sent, dequeued: made.dequeued }
  if (blank(blockedBy)) return wrote(base)
  const read = pressedBlock(blockedBy, ref.number, doersOf(tend), doerOf(tend, presser))
  if (read.kind === "refused") return wrote({ ...base, notBlocked: read.why })
  const refused = await blockRefusal(tend, ref, read.block)
  if (refused !== null) return wrote({ ...base, notBlocked: refused.why })
  const moved = await added(tend, ref, read.block)
  if (moved.kind === "refused") return wrote({ ...base, notBlocked: moved.why })
  const open = await keptAsTends(tend, ref, read.block, made)
  const met: { readonly [field: string]: Json } = open ? {} : { alreadyMet: `${byWords(read.block, namesOf(tend))} is met already, so it stays a draft only until someone marks it ready` }
  return moved.answer.kind === "done" ? wrote({ ...base, ...moved.answer.done, ...met }) : moved.answer
}

export const autoMerge = async (tend: Tend, ref: PrRef, on: boolean): Promise<Wrote> => {
  if (!thePerson(tend)) return denied(`only the person turns #${ref.number}'s auto-merge on or off`)
  const github = client(tend)
  const press = await pressing(tend, github, ref)
  if (press.kind === "refused") return press
  const { facts, record } = press
  const refusal = on ? firstOf([blockedRefusal(ref.number, record.blocked, facts.head, namesOf(tend)), facts.draft ? `#${ref.number} is a draft: mark it ready first` : null]) : null
  if (refusal !== null) return denied(refusal)
  const write: Write = on ? "autoMergeOn" : "autoMergeOff"
  const sent = facts.autoMerge === on ? null : await sendWrite(tend, github, facts, write, PRESS_METHOD)
  if (sent !== null && sent.kind === "fault") return wroteRefusal(sent.fault, ref, WRITE_WORDS[write])
  const changed = await change(tend, ref, (now) => ({ record: { ...now, blocked: now.blocked === null ? null : { ...now.blocked, requeue: false } }, value: null }))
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
