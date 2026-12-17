import { decodeWith, defineTool, doneAll, getTendy, isRecord, list, nullable, refused, struct, tendyAbove, text, valueOf, whole, type Answer, type Json, type Outcome, type Tend, type TendyId, type WorkState } from "tend"

import { client } from "../github/client"
import { THREAD_WORDS_AT_MOST, type PrFacts } from "../github/facts"
import { alive, callerOf, tendedByCaller, tendersOf, linkOf, sameRef, type Tended } from "./tender"
import { mention } from "./hands"
import { READ_WITHIN_MS, readKey } from "./owes"
import { fresh, SETTLED, type PrRef } from "./reads"
import { change, FINDING_VERDICTS, readRecord, type Judged, type PrRecord, type Wait } from "./record"
import { rulingsOf } from "./rulings"
import { named, short } from "./send"
import { echoed, keepVerdict } from "./verdicts"
import { answered, PR, refusing } from "./tools/answers"

export const READ_CLAIM_MS = 60_000

const READ_TOLD_AT_MOST = 200

const READ_ASKED_AT_MOST = 200

export const READER_BRIEF = "Read the findings left on a pull request one at a time with `pr.unread`, and judge each with `pr.judge`."


export const moreLetter = (count: number): string => `${count === 1 ? "One more finding waits" : `${count} more findings wait`} to be read. Read each with \`pr.unread\`, and judge it with \`pr.judge\`.`

const notWaiting = (finding: string, link: string, head: string): string => `${echoed(finding)} does not wait to be read on ${link} at ${short(head)}: read the next one with pr.unread`

const notShown = (finding: string, shown: Shown | null): string =>
  `${echoed(finding)} is not the finding pr.unread last showed you${shown === null ? ", and it has shown you none" : `, ${shown.finding}`}: judge only that one, and read the next with pr.unread`

const wordsMoved = (shown: Shown): string => `the words of ${shown.finding} changed since pr.unread showed them to you: read them again with pr.unread`

const NOTHING_YOURS = "no pull request's findings are yours to read"

const NOT_A_TENDY = refused("denied", "a pull request's findings are read by the Reader pr.read started for them")

const READ_FIRST_OFF = "pr.readFirst is off, so no finding waits to be read"

const TENDING_GONE = "the Tendy you read for no longer tends the pull request you read"

const CUT = `only part of it is shown, at most ${THREAD_WORDS_AT_MOST.toLocaleString("en")} characters: the start of its opening, then how many replies are not shown, then its latest replies whole; the whole thread is on GitHub`

const READER_ROLE = "reader"

const KEPT: Answer = doneAll({ kept: true })

const READING_PREFIX = "reading:"

type Shown = { readonly finding: string; readonly read: string }

type Reading = { readonly holder: string; readonly reader: string | null; readonly starting: number | null; readonly told: readonly string[]; readonly shown: Shown | null }

const reading = struct<Reading>({
  holder: text,
  reader: nullable(text),
  starting: nullable(whole),
  told: list(text),
  shown: nullable(struct<Shown>({ finding: text, read: text })),
})

const readingKey = (ref: PrRef): string => `${READING_PREFIX}${ref.owner.toLowerCase()}/${ref.repo.toLowerCase()}#${ref.number}`

const READING_KEY = /^reading:([^/]+)\/([^#]+)#(\d+)$/

const tendedOfKey = (key: string): Tended | null => {
  const found = READING_KEY.exec(key)
  if (found === null) return null
  const ref = { owner: found[1]!, repo: found[2]!, number: Number(found[3]) }
  return { ...ref, link: linkOf(ref) }
}

const ADDED_SINCE_FIRST: Pick<Reading, "shown"> = { shown: null }

const shownByWords = (raw: { readonly [key: string]: Json }): { readonly [key: string]: Json } => (isRecord(raw.shown) && typeof raw.shown.read !== "string" ? { ...raw, shown: null } : raw)

const readingIn = (raw: Json | null): Reading | null => {
  const read = decodeWith(reading, isRecord(raw) ? shownByWords({ ...ADDED_SINCE_FIRST, ...raw }) : raw)
  return read.kind === "decoded" ? read.value : null
}

const freshReading = (holder: TendyId): Reading => ({ holder, reader: null, starting: null, told: [], shown: null })

const readerUnder = (tend: Tend, kept: Reading): TendyId | null => {
  const reader = kept.reader
  if (!alive(tend, reader)) return null
  const entry = getTendy(tend.roster(), reader)
  return entry !== null && tendyAbove(entry) === kept.holder ? reader : null
}

const toldEntry = (head: string, finding: string): string => `${head} ${finding}`

const toldWith = (told: readonly string[], head: string, ids: readonly string[]): readonly string[] => [...told, ...ids.map((id) => toldEntry(head, id)).filter((entry) => !told.includes(entry))].slice(-READ_TOLD_AT_MOST)

const keptAt = async (tend: Tend, key: string, move: (now: Reading) => Reading | null): Promise<Answer> => {
  const written = await tend.store.update(key, (raw) => {
    const now = readingIn(raw)
    return now === null ? raw : move(now)
  })
  return written.kind === "written" ? KEPT : refused("unreachable", `the call ended before pr could keep who reads ${key.slice(READING_PREFIX.length)}; nothing was kept`)
}

type Waiting = { readonly id: string; readonly to: string; readonly shown: Json }

type Read = { readonly kind: "read"; readonly tended: Tended; readonly facts: PrFacts; readonly unread: readonly Waiting[] }

type Kept = { readonly key: string; readonly tended: Tended; readonly kept: Reading }

const readings = async (tend: Tend): Promise<readonly Kept[]> => {
  const keys = (await tend.store.keys()).filter((key) => key.startsWith(READING_PREFIX))
  const all = await Promise.all(
    keys.map(async (key): Promise<readonly Kept[]> => {
      const tended = tendedOfKey(key)
      const kept = readingIn(await tend.store.get(key))
      return tended === null || kept === null ? [] : [{ key, tended, kept }]
    }),
  )
  return all.flat()
}

const readingOf = async (tend: Tend, me: TendyId): Promise<Kept | null> => (await readings(tend)).find((one) => one.kept.reader === me) ?? null

const judgedNow = (record: PrRecord, facts: PrFacts, finding: string): boolean => record.verdicts.some((one) => one.finding === finding && one.read === readKey(facts, finding))

const waitingIn = (record: PrRecord, facts: PrFacts, now: number): readonly Waiting[] =>
  record.waits.flatMap((wait) => {
    if (wait.head !== facts.head || now >= wait.owedAt || judgedNow(record, facts, wait.finding)) return []
    const found = foundOf(facts, AT_THE_HEAD, wait.finding)
    return found === null ? [] : [{ id: wait.finding, to: found.to, shown: found.shown }]
  })

const unreadTended = async (tend: Tend, tended: Tended): Promise<Read | Answer> => {
  const kept = await readRecord(tend, tended)
  if (kept.kind === "refused") return refusing(kept)
  const found = await fresh(client(tend), tended)
  if (found.kind !== "found") return refusing(found)
  return { kind: "read", tended, facts: found.facts, unread: waitingIn(kept.record, found.facts, tend.world.clock.now()) }
}

type Place = { readonly where: string; readonly words: string; readonly cut: boolean; readonly to: string }

type ReviewKind = "comment-review" | "approval"

export type ReviewPlaces = { readonly [K in ReviewKind]: string }

const AT_THE_HEAD: ReviewPlaces = { "comment-review": "the review it left at the head", approval: "the review that approved it" }

export const AT_ANY_HEAD: ReviewPlaces = { "comment-review": "a review", approval: "the review that approved it" }

const isReviewKind = (kind: string): kind is ReviewKind => kind === "comment-review" || kind === "approval"

const placeOf = (facts: PrFacts, places: ReviewPlaces, kind: string, id: string): Place | null => {
  const review = isReviewKind(kind) ? (facts.reviews.find((one) => one.id === id) ?? null) : null
  if (isReviewKind(kind) && review !== null) return { where: places[kind], words: review.body, cut: false, to: mention(review.by) }
  const comment = kind === "comment" ? (facts.comments.find((one) => one.id === id) ?? null) : null
  if (comment !== null) return { where: "the pull request's conversation", words: comment.body, cut: false, to: mention(comment.by) }
  const thread = kind === "thread" ? (facts.threads.find((one) => one.id === id) ?? null) : null
  if (thread === null) return null
  const to = mention(thread.openedBy)
  if (thread.path === null) return { where: "a review thread", words: thread.words, cut: thread.wordsCut, to }
  return { where: thread.line === null ? thread.path : `${thread.path} line ${thread.line}`, words: thread.words, cut: thread.wordsCut, to }
}

export type FindingShown = { readonly id: string; readonly by: string; readonly where: string; readonly words: string; readonly cut: string | null }

export const foundOf = (facts: PrFacts, places: ReviewPlaces, finding: string): { readonly to: string; readonly shown: FindingShown } | null => {
  const split = finding.indexOf(":")
  const place = placeOf(facts, places, finding.slice(0, split), finding.slice(split + 1))
  return place === null ? null : { to: place.to, shown: { id: finding, by: place.to, where: place.where, words: place.words, cut: place.cut ? CUT : null } }
}

type Found = { readonly kind: "found"; readonly read: Read; readonly key: string; readonly kept: Reading }

const readBy = async (tend: Tend, me: TendyId): Promise<Found | Answer> => {
  const mine = await readingOf(tend, me)
  if (mine === null) return refused("gone", NOTHING_YOURS)
  const read = await unreadTended(tend, mine.tended)
  if (read.kind !== "read") return read
  return { kind: "found", read, key: mine.key, kept: mine.kept }
}

const unreadOf = async (tend: Tend): Promise<Answer> => {
  const me = callerOf(tend)
  if (me === null) return NOT_A_TENDY
  const found = await readBy(tend, me)
  if (found.kind !== "found") return found
  const { read, key } = found
  const next = read.unread[0] ?? null
  const words = next === null ? null : readKey(read.facts, next.id)
  const kept = await keptAt(tend, key, (now) => ({ ...now, shown: next === null || words === null ? null : { finding: next.id, read: words } }))
  if (kept.kind !== "done") return kept
  return doneAll({ pull: read.tended.link, head: read.facts.head, finding: next === null ? null : next.shown, waiting: read.unread.length })
}

type Judging = { readonly finding: string; readonly verdict: string; readonly why: string }

const judgeOf = async (tend: Tend, input: Judging): Promise<Answer> => {
  const me = callerOf(tend)
  if (me === null) return NOT_A_TENDY
  const found = await readBy(tend, me)
  if (found.kind !== "found") return found
  const { read, key, kept } = found
  const head = read.facts.head
  if (kept.shown === null || kept.shown.finding !== input.finding) return refused("invalid", notShown(input.finding, kept.shown))
  const waiting = read.unread.find((one) => one.id === input.finding) ?? null
  if (waiting === null) return refused("gone", notWaiting(input.finding, read.tended.link, head))
  if (kept.shown.read !== readKey(read.facts, input.finding)) return refused("gone", wordsMoved(kept.shown))
  const judged = await keepVerdict(tend, read.tended, { finding: input.finding, read: kept.shown.read, verdict: input.verdict, why: input.why, to: waiting.to, by: me, at: tend.world.clock.now() })
  if (judged.kind !== "done") return answered(judged)
  const cleared = await keptAt(tend, key, (now) => ({ ...now, shown: null }))
  return cleared.kind === "done" ? answered(judged) : cleared
}

type Asked = { readonly owner: string; readonly repo: string; readonly number: number; readonly head: string; readonly unread: readonly string[]; readonly readAsNothing: readonly string[] }

const FINDING = /^(comment-review|comment|thread):\S{1,200}$/

const askedRefusal = (asked: Asked): string | null => {
  if (asked.unread.length > READ_ASKED_AT_MOST) return `at most ${READ_ASKED_AT_MOST} findings wait to be read at once, not ${asked.unread.length}`
  if (asked.readAsNothing.length > READ_ASKED_AT_MOST) return `at most ${READ_ASKED_AT_MOST} findings are named as read as needing nothing at once, not ${asked.readAsNothing.length}`
  const wrong = [...asked.unread, ...asked.readAsNothing].find((id) => !FINDING.test(id)) ?? null
  if (wrong !== null) return `a finding is named as pr.owes names it, comment-review:, comment: or thread: and its id, not ${echoed(wrong)}`
  return asked.head.trim() === "" ? "pr.read names the head pr.owes read" : null
}

const endedReader = async (tend: Tend, key: string, me: TendyId, why: string): Promise<Answer> => {
  const kept = readingIn(await tend.store.get(key))
  if (kept === null || kept.holder !== me) return doneAll({ waiting: 0 })
  const reader = readerUnder(tend, kept)
  const removed = await tend.store.remove(key)
  if (removed.kind !== "written") return refused("unreachable", `the call ended before pr could forget who reads ${key.slice(READING_PREFIX.length)}; call it again`)
  if (reader === null) return doneAll({ waiting: 0 })
  const ended = await tend.end(reader, why)
  return ended.kind === "refused" ? ended : doneAll({ waiting: 0 })
}

const waitsWith = (waits: readonly Wait[], head: string, ids: readonly string[], owedAt: number): readonly Wait[] => {
  const atHead = waits.filter((one) => one.head === head)
  return [...atHead, ...ids.filter((id) => !atHead.some((one) => one.finding === id)).map((finding) => ({ finding, head, owedAt, why: null }))].slice(-READ_ASKED_AT_MOST)
}

const stillNamed = async (tend: Tend, tended: Tended, named: readonly string[]): Promise<Answer> => {
  const unnamed = (one: Judged): boolean => one.verdict === "nothing" && !named.includes(one.finding)
  const now = await readRecord(tend, tended)
  if (now.kind === "refused") return refusing(now)
  if (!now.record.verdicts.some(unnamed)) return KEPT
  const changed = await change(tend, tended, (record) => ({ record: { ...record, verdicts: record.verdicts.filter((one) => !unnamed(one)) }, value: null }))
  return changed.kind === "refused" ? refusing(changed) : KEPT
}

const keptWaits = async (tend: Tend, tended: Tended, move: (waits: readonly Wait[]) => readonly Wait[]): Promise<Answer> => {
  const changed = await change(tend, tended, (record) => ({ record: { ...record, waits: move(record.waits) }, value: null }))
  return changed.kind === "refused" ? refusing(changed) : KEPT
}

type Claim = "start" | "tell" | "wait"

const claimed = (tend: Tend, me: TendyId, tenders: ReadonlySet<TendyId>, was: Reading | null, now: number): { readonly claim: Claim; readonly next: Reading } => {
  if (was !== null && was.holder !== me && tenders.has(was.holder as TendyId)) return { claim: "wait", next: was }
  const mine = was !== null && was.holder === me ? was : freshReading(me)
  if (readerUnder(tend, mine) !== null) return { claim: "tell", next: mine }
  if (mine.starting !== null && now - mine.starting < READ_CLAIM_MS) return { claim: "wait", next: mine }
  return { claim: "start", next: { ...mine, reader: null, starting: now, told: [], shown: null } }
}

const orphanOf = async (tend: Tend, tender: TendyId): Promise<TendyId | null> => {
  const named = new Set((await readings(tend)).map((one) => one.kept.reader))
  return tend.roster().entries.find((one) => tendyAbove(one) === tender && one.helping === null && one.role === READER_ROLE && !named.has(one.id))?.id ?? null
}

const told = async (tend: Tend, key: string, reader: TendyId, head: string, ids: readonly string[], kept: Reading): Promise<Answer> => {
  const untold = ids.filter((id) => !kept.told.includes(toldEntry(head, id)))
  if (untold.length === 0) return doneAll({ waiting: ids.length })
  const mailed = await tend.mail(reader, moreLetter(untold.length))
  if (mailed.kind === "refused") return mailed
  const marked = await keptAt(tend, key, (now) => ({ ...now, told: toldWith(now.told, head, untold) }))
  return marked.kind === "done" ? doneAll({ waiting: ids.length }) : marked
}

const owedNow = (tend: Tend, tended: Tended, head: string, findings: readonly string[], why: string): Promise<Answer> => {
  const now = tend.world.clock.now()
  return keptWaits(tend, tended, (waits) => waits.map((one) => (one.head === head && findings.includes(one.finding) ? { ...one, owedAt: Math.min(one.owedAt, now), why } : one)))
}

const failedWhy = (state: WorkState, turns: number): string | null => {
  if (state.kind === "held") return "its reader's model refused it or reached a limit"
  if (state.kind === "stoppedByDaemon") return "its reader was stopped"
  return state.kind === "idle" && turns > 0 ? "its reader ended its turn without judging it" : null
}

const toldOrOwed = async (tend: Tend, tended: Tended, key: string, reader: TendyId, asked: Asked, kept: Reading): Promise<Answer> => {
  const entry = getTendy(tend.roster(), reader)
  const why = entry === null ? null : failedWhy(entry.state, entry.turns)
  const waited = asked.unread.filter((id) => kept.told.includes(toldEntry(asked.head, id)))
  if (why === null || waited.length === 0) return told(tend, key, reader, asked.head, asked.unread, kept)
  const owed = await owedNow(tend, tended, asked.head, waited, why)
  return owed.kind === "done" ? told(tend, key, reader, asked.head, asked.unread, kept) : owed
}

const unstarted = async (tend: Tend, tended: Tended, key: string, asked: Asked, why: string): Promise<Answer> => {
  await keptAt(tend, key, (kept) => ({ ...kept, starting: null }))
  const owed = await owedNow(tend, tended, asked.head, asked.unread, `its reader could not start (${why})`)
  if (owed.kind !== "done") return owed
  return refused("unreachable", `no reader could start for the findings on ${tended.link} (${why}), so the ${asked.unread.length} that wait are owed to you unread from now`)
}

const started = async (tend: Tend, tended: Tended, key: string, me: TendyId, asked: Asked): Promise<Answer> => {
  const orphan = await orphanOf(tend, me)
  if (orphan !== null) {
    const adopted = await keptAt(tend, key, (now) => ({ ...now, reader: orphan, starting: null, told: [] }))
    return adopted.kind === "done" ? told(tend, key, orphan, asked.head, asked.unread, freshReading(me)) : adopted
  }
  const start = await tend.start({ role: READER_ROLE, parent: me, name: null, brief: READER_BRIEF, machine: null, route: null, repository: null, once: null, reads: { kind: "tip" }, tells: "nobody" })
  const reader = valueOf(start, "started", text)
  if (reader.kind !== "value") return unstarted(tend, tended, key, asked, start.kind === "refused" ? start.refusal.why : "the start answered no Tendy")
  const kept = await keptAt(tend, key, (now) => ({ ...now, reader: reader.value, starting: null, told: toldWith([], asked.head, asked.unread) }))
  return kept.kind === "done" ? doneAll({ waiting: asked.unread.length }) : refused("unreachable", `a reader of ${tended.link} started, and pr could not keep that it did: pr.read takes it up again ${READ_CLAIM_MS / 1000} seconds after it started`)
}

const readOf = async (tend: Tend, asked: Asked): Promise<Answer> => {
  const me = callerOf(tend)
  if (me === null) return NOT_A_TENDY
  const ruled = rulingsOf(tend)
  if (ruled.kind === "refused") return { kind: "refused", refusal: ruled.refusal }
  const tended = (await tendedByCaller(tend)).find((one) => sameRef(one, asked)) ?? null
  if (tended === null) return refused("denied", `pr.read reads only the findings of a pull request you tend, and you do not tend ${named(asked)}`)
  const wrong = askedRefusal(asked)
  if (wrong !== null) return refused("invalid", wrong)
  const key = readingKey(tended)
  const pruned = await stillNamed(tend, tended, asked.readAsNothing)
  if (pruned.kind !== "done") return pruned
  if (!ruled.rulings.readFirst) return endedReader(tend, key, me, READ_FIRST_OFF)
  if (asked.unread.length === 0) return endedReader(tend, key, me, `nothing waits to be read on ${tended.link} at ${short(asked.head)}`)
  const now = tend.world.clock.now()
  const waited = await keptWaits(tend, tended, (waits) => waitsWith(waits, asked.head, asked.unread, now + READ_WITHIN_MS))
  if (waited.kind !== "done") return waited
  const tenders = await tendersOf(tend, tended)
  const claim: { taken: Claim; kept: Reading } = { taken: "wait", kept: freshReading(me) }
  const written = await tend.store.update(key, (raw) => {
    const was = claimed(tend, me, tenders, readingIn(raw), now)
    claim.taken = was.claim
    claim.kept = was.next
    return was.next
  })
  if (written.kind !== "written") return refused("unreachable", `the call ended before pr could keep who reads ${tended.link}; call it again`)
  if (claim.taken === "wait") return doneAll({ waiting: asked.unread.length })
  if (claim.taken === "tell") return toldOrOwed(tend, tended, key, claim.kept.reader as TendyId, asked, claim.kept)
  return started(tend, tended, key, me, asked)
}

export type Stale = { readonly key: string; readonly why: string }

export const staleReadings = async (tend: Tend): Promise<readonly Stale[]> => {
  const me = callerOf(tend)
  if (me === null) return []
  const mine = (await readings(tend)).filter((one) => one.kept.holder === me)
  if (mine.length === 0) return []
  const ruled = rulingsOf(tend)
  if (ruled.kind === "rulings" && !ruled.rulings.readFirst) return mine.map((one) => ({ key: one.key, why: READ_FIRST_OFF }))
  const tended = await tendedByCaller(tend)
  return mine.filter((one) => !tended.some((pull) => sameRef(pull, one.tended))).map((one) => ({ key: one.key, why: TENDING_GONE }))
}

export const endStale = async (tend: Tend, stale: readonly Stale[]): Promise<Outcome> => {
  const me = callerOf(tend)
  if (me === null) return SETTLED
  const outcomes: Outcome[] = []
  for (const one of stale) {
    const ended = await endedReader(tend, one.key, me, one.why)
    outcomes.push(ended.kind === "refused" ? { kind: "failed", refusal: ended.refusal } : SETTLED)
  }
  return outcomes.find((outcome) => outcome.kind !== "settled") ?? SETTLED
}

export const endReading = async (tend: Tend, tendy: TendyId): Promise<void> => {
  const keys = (await tend.store.keys()).filter((key) => key.startsWith(READING_PREFIX))
  await Promise.all(
    keys.map(async (key) => {
      const kept = readingIn(await tend.store.get(key))
      if (kept === null || kept.holder === tendy) return tend.store.remove(key)
      return kept.reader === tendy ? keptAt(tend, key, (now) => ({ ...now, reader: null, starting: null, shown: null })) : null
    }),
  )
}

const UNREAD_SAYS = "The next finding on the pull request you read that waits for your verdict: who wrote it, where, and their words, whether they were cut, and how many wait. finding is null when nothing waits."

const JUDGE_SAYS = "Keeps your verdict on the finding pr.unread last showed you, at the pull request's head: needs-change, needs-answer or nothing, and why in one sentence on one line."

const READ_SAYS = "Has the findings pr.owes answered as unread read by a Reader inside your garden, with the head it read them at; nothing unread ends their reading. readAsNothing names those pr.owes answered as read as needing nothing; any other kept as needing nothing leaves your board."

export const readingTools = {
  read: defineTool({ says: READ_SAYS, input: { ...PR, head: "string", unread: { type: "array", items: "string" }, readAsNothing: { type: "array", items: "string" } }, onlyReads: false, call: (tend, input) => readOf(tend, input) }),
  unread: defineTool({ says: UNREAD_SAYS, input: {}, onlyReads: true, call: (tend) => unreadOf(tend) }),
  judge: defineTool({ says: JUDGE_SAYS, input: { finding: "string", verdict: { type: "string", enum: FINDING_VERDICTS }, why: "string" }, onlyReads: false, call: (tend, input) => judgeOf(tend, input) }),
}
