import { actsFor, decodedOr, decodeWith, defineToolkit, own, words, doneAll, done, fill, flag, isRecord, json, list, nullable, outcomeOf, refusal, refused, refusesNothing, REPOSITORY, resting, struct, succeeded, text, valueOf, whole, getTendy, type Answer, type Decoder, type Ending, type Got, type Json, type Outcome, type Tend, type TendyId } from "tend"

import { authors, authorsBoard, authorsKey, isListed, NO_AUTHORS, sameLogin, withSeen, type Authors } from "./authors"
import { boardOf, type Posted, type Standing } from "./board"
import { draft as draftShape, dueOf, findingId, heldWords, JUDGMENTS, nextOf, type Draft, type Judgment, type Reader } from "./checking"
import { linesOf, splitReview, VERDICTS, type Patch, type Split, type Verdict } from "./findings"
import { claimOf, eligibleOf, guard, guardianOf, hereOf, isSameRepository, refusedOf, repositoryIn, seen, takenOf, waitedOn, type At, type Guard, type Head, type Known, type Pick, type Repository, type Seen, type Waiting } from "./guardians"
import { CLEARED, draftCard, heldCard, hold, isHeld, REASONS, reviewBoard, type HeldDraft, type HeldStanding, type Hold, type Settled } from "./hold"
import { asksOf, facts, intakeOf, isBot, roundAt, shape, type Facts, type Intake } from "./intake"
import { CHECK_A_FINDING, POST_OR_HOLD } from "./judgment"
import { HELD_FOR_THE_PERSON, lostWords, refusedStartWords, reviewedAbout, unlistedWords, unseenWords, LOOKOUT_ENDS, ADR_WHY, ALREADY_POSTED, BEING_POSTED, RECORD_GONE, APPROVAL_KEPT, ASKED_AGAIN_LETTER, ONLY_ITS_OWN_PRESS, REPOSITORY_MOVED, STOPPED, STOPPED_LETTER, POSTED_ENDS, AUTO_OFF, briefOf, CLEAR_LETTER, conflictWhy, DRAFT_WHY, failingWhy, UNKNOWN_WHY, waitLetter, waitsWords, changedLetter, CLOSED_ENDS, conflictLine, failingLine, HEAD_MOVED, heldLine, HOLD_TAKEN, NO_REASON, noRepositoryWords, NOT_A_TENDY, NOT_OPEN, NOTHING_HANDED, NOTHING_HELD, notAnAuthor, NOT_SEEN, NOT_WANTED, ONLY_HERE, ONLY_THE_PERSON, PRESS_MOVED, STARTED_BY_THE_PERSON, STARTS_ON_THE_NEXT_LOOK, TAKEN_OFF_BY_THE_PERSON, UNKEPT, allDroppedLetter, BEING_CHECKED, CHECKED_BEFORE, CHECKED_ENDS, CHECKED_FIRST, CHECKING_OVER, checkerBrief, DRAFT_HELD, draftHeldWords, NO_FINDING, NOTHING_DRAFTED, NOTHING_TO_CHECK, notPostedLetter, notShownWords, ONE_SENTENCE, ONLY_THE_PERSON_POSTS, unchangedLineWords, unchangedPathWords, uncitedWords, unstartedWhy } from "./words"

export { ALREADY_POSTED, BEING_POSTED, ADR_WHY, NOTHING_HELD, ONLY_ITS_OWN_PRESS, REPOSITORY_MOVED, STOPPED, STOPPED_LETTER, APPROVAL_KEPT, ASK_INSTEAD, POST_ASKS, ASKED_AGAIN_LETTER, AUTO_OFF, NOT_WANTED, briefOf, CLEAR_LETTER, waitLetter, waitsWords, changedLetter, CLOSER_LOOK, notAnAuthor, ONLY_HERE, TAKEN_OFF_BY_THE_PERSON, CLOSED_ENDS, conflictLine, failingLine, HEAD_MOVED, heldLine, HOLD_TAKEN, NO_REASON, NOT_OPEN, ONLY_THE_PERSON, PRESS_MOVED, STARTED_BY_THE_PERSON, STARTS_ON_THE_NEXT_LOOK, UNKEPT } from "./words"

export const LOOK_MS = 5 * 60_000

const BOARD_MS = 60_000

const DESK = ['root = Stack("stack", [head, pulls, authors, talk])', "head = Head([strips])", "strips = Strips()", 'pulls = Columns("pulls")', 'authors = Columns("authors")', 'asks = Asks("inside")', 'talk = Conversation("Talk", [asks, page])', 'page = Page("canvas")'].join("\n")

const REVIEW = ['root = Stack("stack", [head, held, talk])', "head = Head([strips])", "strips = Strips()", 'held = Columns("held")', 'asks = Asks("inside")', 'talk = Conversation("Talk", [asks, page])', 'page = Page("canvas")'].join("\n")

export const AUTO_REVIEW = "reviewers.autoReview"

export const WATCH = "reviewers.watch"

export const GUARDIANS = "reviewers.guardians"

export const GUARDING = ["off", "show", "hand"] as const

type Guarding = (typeof GUARDING)[number]

const GUARDING_WORDS: Readonly<Record<Guarding, string>> = { off: "Off: every review is read here", show: "Show who would guard it, and read it here", hand: "Hand it to its guardian" }

export const TAKE_MS = 60_000

// The take mark is written at most every five minutes; a guardian is taking while its mark is younger than that and two more takes.
const MARK_MS = 5 * 60_000

const FRESH_MS = MARK_MS + 2 * TAKE_MS

const REMEMBERED_LINES = 6

const REMEMBERED_AT_MOST = 600

const PATHS_REMEMBERED = 50

const work = { says: "The work you were handed to review: what its author says it does, and where the change is.", input: {}, onlyReads: true, call: null } as const

const GITHUB_VERDICT: Readonly<Record<Verdict, string>> = { approve: "approve", "ask for changes": "request-changes" }

const post = {
  says: "Posts your review of the work you were handed. The verdict is approve when nothing must change before the work merges, and ask for changes otherwise. The words name the commit you reviewed, then your findings one per line, the most serious first; with approve, what you checked.",
  input: { verdict: { type: "string", enum: VERDICTS }, words: "string" },
  onlyReads: false,
  call: null,
} as const

type Pull = Repository & { readonly number: number; readonly link: string }

type Reviewing = { readonly tendy: string; readonly head: string; readonly round: number; readonly shown: string | null; readonly waits: string | null }

type PostedAt = Posted & { readonly round: number }

type Kept = Pull & { readonly review: Reviewing | null; readonly posted: PostedAt | null; readonly told: readonly string[]; readonly asks: readonly string[]; readonly hold: Hold | null; readonly pressed: At | null; readonly posting: At | null }

const kept = struct<Kept>({
  owner: text,
  repo: text,
  number: whole,
  link: text,
  review: nullable(struct<Reviewing>({ tendy: text, head: text, round: whole, shown: nullable(text), waits: nullable(text) })),
  posted: nullable(struct<PostedAt>({ head: text, round: whole, verdict: words<Verdict>(VERDICTS), by: words<Posted["by"]>(["reviewer", "person"]) })),
  told: list(text),
  asks: list(text),
  hold: nullable(hold),
  pressed: nullable(struct<At>({ head: text, round: whole })),
  posting: nullable(struct<At>({ head: text, round: whole })),
})

type Listed = { readonly kind: "read"; readonly facts: Facts } | { readonly kind: "failed"; readonly number: number }

const SETTLED: Outcome = { kind: "settled" }

const CANVAS = "canvas"

const PASSED = ["PATH", "HOME"]

const drawnHere = (tend: Tend): boolean => tend.madeBy.kind === "pressed" && tend.madeBy.pressed.drawnBy.kind === "toolkit" && String(tend.madeBy.pressed.drawnBy.toolkit) === "reviewers"

const whoOf = (tend: Tend): TendyId | null => (tend.caller.who.kind === "tendy" ? tend.caller.who.tendy : null)

const prefixOf = (lookout: TendyId, repository: Repository): string => `${lookout}/${repository.owner}/${repository.repo}#`.toLowerCase()

const keyOf = (lookout: TendyId, pull: Repository & { readonly number: number }): string => `${prefixOf(lookout, pull)}${pull.number}`

const alive = (tend: Tend, tendy: string): boolean => getTendy(tend.roster(), tendy as TendyId) !== null

const isStartedBy = (tend: Tend, tendy: string, parent: string): boolean => {
  const entry = getTendy(tend.roster(), tendy as TendyId)
  return entry !== null && entry.parent === parent
}

const keptIn = (raw: Json | null): Kept | null => decodedOr<Kept | null>(kept, raw, null)

type Found = { readonly key: string; readonly kept: Kept | null }

const keptOf = async (tend: Tend, key: string): Promise<Kept | null> => keptIn(await tend.store.get(key))

const keptAt = (tend: Tend, keys: readonly string[]): Promise<readonly Found[]> => Promise.all(keys.map(async (key) => ({ key, kept: await keptOf(tend, key) })))

const lookoutOfKey = (key: string): string => key.slice(0, key.indexOf("/"))

const GUARDS = "guards "

const guardsKey = (tendy: string): string => `${GUARDS}${tendy}`

const ASK = "ask "

const askPrefix = (guardian: string): string => `${ASK}${guardian} `

const askKey = (guardian: string, record: string): string => `${askPrefix(guardian)}${record}`

const TOOK = "took "

const tookPrefix = (guardian: string): string => `${TOOK}${guardian} `

const tookKey = (guardian: string, record: string): string => `${tookPrefix(guardian)}${record}`

const PARTS = ["guard", "paths", "draft"] as const

type Part = (typeof PARTS)[number]

const partKey = (part: Part, record: string): string => `${part} ${record}`

const WORDED = [...PARTS.map((part) => partKey(part, "")), ASK, TOOK, GUARDS]

const isRecordKey = (key: string): boolean => key.includes("#") && !WORDED.some((prefix) => key.startsWith(prefix))

type Reviewed = { readonly key: string; readonly kept: Kept; readonly review: Reviewing }

const recordsOfReviewer = async (tend: Tend, tendy: string): Promise<readonly Reviewed[]> => {
  const all = await keptAt(tend, (await tend.store.keys()).filter(isRecordKey))
  return all.flatMap(({ key, kept }) => (kept !== null && kept.review !== null && kept.review.tendy === tendy ? [{ key, kept, review: kept.review }] : []))
}

const autoKey = (lookout: string): string => `${lookout}/auto`.toLowerCase()

const isOwnedBy = (tendy: string): ((key: string) => boolean) => {
  const records = `${tendy}/`.toLowerCase()
  const prefixes = [records, ...PARTS.map((part) => partKey(part, records)), askPrefix(tendy), tookPrefix(tendy)]
  return (key) => prefixes.some((prefix) => key.startsWith(prefix)) || key === guardsKey(tendy)
}

const originOf = async (tend: Tend, folder: string): Promise<Repository | null> => {
  const env = PASSED.flatMap((name) => {
    const value = tend.world.env.var(name)
    return value === null ? [] : [[name, value] as const]
  })
  const output = await tend.world.processes.run({ program: "git", args: ["-C", folder, "remote", "get-url", "origin"], cwd: folder, env, stdin: new Uint8Array() }, tend.signal)
  return succeeded(output) ? repositoryIn(new TextDecoder().decode(output.stdout)) : null
}

type Chosen = { readonly kind: "none" } | { readonly kind: "repository"; readonly repository: Repository } | { readonly kind: "unnamed"; readonly chosen: string }

const chosenOf = async (tend: Tend): Promise<Chosen> => {
  const read = tend.setting(REPOSITORY, text)
  const chosen = read.kind === "value" ? read.value.trim() : ""
  if (chosen === "") return { kind: "none" }
  const repository = repositoryIn(chosen) ?? (await originOf(tend, chosen))
  return repository === null ? { kind: "unnamed", chosen } : { kind: "repository", repository }
}

const listedOf = (item: Json): Listed | null => {
  if (!isRecord(item)) return null
  if (item["item"] === "failed") return typeof item["number"] === "number" ? { kind: "failed", number: item["number"] } : null
  const read = decodeWith(facts, item["facts"] ?? null)
  return read.kind === "decoded" ? { kind: "read", facts: read.value } : null
}

const openNumber = (one: Listed): readonly number[] => {
  if (one.kind === "failed") return [one.number]
  return one.facts.state === "open" ? [one.facts.number] : []
}

const pullOf = (repository: Repository, one: Facts): Pull => ({ owner: repository.owner, repo: repository.repo, number: one.number, link: one.url })

const boardKey = (lookout: string): string => `${lookout}/board`.toLowerCase()

const refusedKey = (lookout: string): string => `${lookout}/refused`.toLowerCase()

const lookRefusedWords = (why: string): string => `GitHub refused the last look at the pull requests: ${why}`

type LookRefused = { readonly why: string; readonly until: string | null }

const lookRefused = struct<LookRefused>({ why: text, until: nullable(text) })

const refusedLook = async (tend: Tend, lookout: string): Promise<void> => {
  const read = decodeWith(lookRefused, await tend.store.get(refusedKey(lookout)))
  if (read.kind !== "decoded") return
  const words = lookRefusedWords(read.value.why)
  if (read.value.until !== null) throw resting(Date.parse(read.value.until), words)
  throw new Error(words)
}

type Snapshot = { readonly repository: string; readonly pulls: readonly Facts[] }

const snapshot = struct<Snapshot>({ repository: text, pulls: list(facts) })

const authorsOf = async (tend: Tend, lookout: string): Promise<Authors> => decodedOr(authors, await tend.store.get(authorsKey(lookout)), NO_AUTHORS)

const changedAuthors = (now: Json | null, change: (was: Authors) => Authors): Json | null => {
  if (now === null) return change(NO_AUTHORS)
  const read = decodeWith(authors, now)
  return read.kind === "decoded" ? change(read.value) : now
}

const isOn = (tend: Tend, id: typeof AUTO_REVIEW | typeof WATCH): boolean => {
  const read = tend.setting(id, flag)
  return read.kind === "value" && read.value
}

const guardingOf = (tend: Tend): Guarding => {
  const read = tend.setting(GUARDIANS, words<Guarding>(GUARDING))
  return read.kind === "value" ? read.value : "off"
}

type Lookout = { readonly auto: boolean; readonly repository: Repository | null }

const keptAuto = async (tend: Tend, lookout: string): Promise<boolean> => (await tend.store.get(autoKey(lookout))) === true

// A Reviewer inside the Lookout's garden reads the Lookout's settings live. One a guardian started stands in the guardian's garden, whose settings are its own, so it reads what the Lookout's last look kept.
const lookoutOf = async (tend: Tend, lookout: string, reviewer: string): Promise<Lookout> => {
  if (isStartedBy(tend, reviewer, lookout)) {
    const chosen = await chosenOf(tend)
    return { auto: isOn(tend, AUTO_REVIEW), repository: chosen.kind === "repository" ? chosen.repository : null }
  }
  const seenThere = await snapshotOf(tend, lookout)
  return { auto: await keptAuto(tend, lookout), repository: seenThere === null ? null : repositoryOf(seenThere) }
}

const startKey = (pull: Pull, head: string, round: number): string => `reviewer of ${pull.link} at ${head} after ${round} reviews there`

type Step = (now: Kept) => Kept

const keepingFrom = async (tend: Tend, key: string, first: Kept | null, step: Step, answer: Answer): Promise<Answer> => {
  const seen = { kept: false }
  const written = await tend.store.update(key, (now) => {
    const was = keptIn(now) ?? first
    seen.kept = was !== null
    return was === null ? now : step(was)
  })
  if (written.kind !== "written") return refused("unreachable", UNKEPT)
  return seen.kept ? answer : refused("gone", RECORD_GONE)
}

const keeping = (tend: Tend, key: string, step: Step, answer: Answer): Promise<Answer> => keepingFrom(tend, key, null, step, answer)

const withAsks = (now: Kept, asks: readonly string[]): readonly string[] => [...new Set([...now.asks, ...asks])]

const ofReviewer = (tendy: string, change: (review: Reviewing) => Reviewing): Step => (now) => (now.review !== null && now.review.tendy === tendy ? { ...now, review: change(now.review) } : now)

const waitsFor = (tendy: string, why: string | null): Step => ofReviewer(tendy, (review) => ({ ...review, waits: why }))

const claiming = async (tend: Tend, key: string, at: At, mayPost: (now: Kept) => Answer | null): Promise<Answer> => {
  const result: { answer: Answer } = { answer: refused("gone", RECORD_GONE) }
  const written = await tend.store.update(key, (now) => {
    const was = keptIn(now)
    const refusal = was === null ? refused("gone", RECORD_GONE) : (mayPost(was) ?? claimRefusal(was, at))
    result.answer = refusal ?? done("claimed", at.head)
    return was === null || refusal !== null ? now : { ...was, posting: at }
  })
  return written.kind === "written" ? result.answer : refused("unreachable", UNKEPT)
}

const isAt = (one: At | null, head: string, round: number): boolean => one !== null && one.head === head && one.round === round

const claimRefusal = (was: Kept, at: At): Answer | null => {
  if (isAt(was.posting, at.head, at.round)) return refused("invalid", BEING_POSTED)
  if (isAt(was.posted, at.head, at.round)) return refused("invalid", ALREADY_POSTED)
  return null
}

const released = (tend: Tend, key: string, answer: Answer): Promise<Answer> => keeping(tend, key, (now) => ({ ...now, posting: null }), answer)

const sending = async (tend: Tend, key: string, send: () => Promise<Answer>): Promise<Answer> => {
  const sent = await send().catch(async (error: unknown) => {
    await released(tend, key, done("released", key))
    throw error
  })
  return sent.kind === "done" ? sent : released(tend, key, sent)
}

const VERDICT_OF: Readonly<Record<string, Verdict>> = { APPROVED: "approve", CHANGES_REQUESTED: "ask for changes" }

const oursAtClaim = (one: Facts, claim: At): Verdict | null => {
  const tend = one.tend
  if (tend === null) return null
  const state = one.reviews.filter((review) => sameLogin(review.by.login, tend) && review.state !== "PENDING" && review.head === claim.head).at(claim.round)?.state ?? null
  return state === null ? null : (VERDICT_OF[state] ?? null)
}

const postedAs =
  (at: At, verdict: Verdict, by: Posted["by"]): Step =>
  (now) => ({ ...now, posted: { head: at.head, round: at.round, verdict, by }, hold: null, posting: null })

const settledClaim =
  (one: Facts): Step =>
  (now) => {
    const claim = now.posting
    if (claim === null) return now
    if (claim.head !== one.head) return { ...now, posting: null }
    const verdict = oursAtClaim(one, claim)
    if (verdict === null) return now
    const person = verdict === "approve" && isHeld(now.hold) && now.hold.head === claim.head
    return postedAs(claim, verdict, person ? "person" : "reviewer")(now)
  }

const settling = async (tend: Tend, key: string, was: Kept, one: Facts): Promise<Kept | Answer> => {
  if (was.posting === null) return was
  const written = await keeping(tend, key, settledClaim(one), done("settled", key))
  if (written.kind === "refused") return written
  return (await keptOf(tend, key)) ?? refused("unreachable", UNKEPT)
}

type Round = { readonly head: string; readonly round: number; readonly asks: readonly string[]; readonly closer: boolean; readonly from: Head }

const briefFor = (was: Kept, at: Round): string => briefOf(was.link, was.posted?.head ?? null, at.closer)

const reviewerAt = (tendy: string, at: At, asks: readonly string[]): Step => (now) => ({ ...now, review: { tendy, head: at.head, round: at.round, shown: null, waits: null }, asks: withAsks(now, asks) })

const startReviewer = (tend: Tend, parent: TendyId, brief: string, record: Pull, at: At): Promise<Answer> =>
  tend.startHanded({ role: "reviewer", parent, name: null, brief, machine: null, route: null, once: startKey(record, at.head, at.round), from: "brief" }, ["reviewer"])

const started = async (tend: Tend, key: string, was: Kept, at: Round): Promise<Answer> => {
  const answer = await startReviewer(tend, actsFor(tend.caller), briefFor(was, at), was, at)
  const reviewer = valueOf(answer, "started", text)
  if (reviewer.kind !== "value") return answer
  return keeping(tend, key, reviewerAt(reviewer.value, at, at.asks), answer)
}

const whyNot = (answer: Answer): string => (answer.kind === "refused" ? answer.refusal.why : answer.kind)

type Seeing = { readonly kind: "seen"; readonly seen: readonly Seen[] } | { readonly kind: "unseen"; readonly why: string }

type Look = { readonly me: TendyId; readonly repository: Repository; readonly guarding: Guarding; readonly authors: Authors; readonly seeing: () => Promise<Seeing>; readonly taking: () => Promise<readonly string[]> }

const readSeeing = async (tend: Tend): Promise<Seeing> => {
  const read = valueOf(await tend.call("memory.snapshot", {}), "tendies", list(seen))
  return read.kind === "value" ? { kind: "seen", seen: read.value } : { kind: "unseen", why: whyNot(read) }
}

const readOnce = <T>(read: () => Promise<T>): (() => Promise<T>) => {
  const once: { read: Promise<T> | null } = { read: null }
  return () => {
    if (once.read === null) once.read = read()
    return once.read
  }
}

type DiffPage = { readonly files: readonly Patch[]; readonly remaining: readonly string[]; readonly next: Json }

const diffPage = shape<DiffPage>({ files: list(shape<Patch>({ path: text, patch: text })), remaining: list(text), next: json })

const pathsIn = (done: Json): readonly string[] | null => {
  const read = decodeWith(diffPage, done)
  return read.kind === "decoded" ? [...new Set([...read.value.files.map((one) => one.path), ...read.value.remaining])] : null
}

const pathsOf = async (tend: Tend, pull: Pull): Promise<Got<readonly string[]>> => {
  const answer = await tend.call("pr.diff", { ...refOf(pull), page: 1 })
  if (answer.kind !== "done") return answer
  const paths = pathsIn(answer.done)
  return paths === null ? { kind: "refused", refusal: refusal("invalid", "pr.diff answered no files") } : { kind: "value", value: paths }
}

const takingNow = async (tend: Tend): Promise<readonly string[]> => {
  const since = tend.world.clock.now() - FRESH_MS
  const marks = (await tend.store.keys()).filter((key) => key.startsWith(GUARDS))
  const read = await Promise.all(marks.map(async (key) => ({ tendy: key.slice(GUARDS.length), at: decodedOr<number | null>(whole, await tend.store.get(key), null) })))
  return read.flatMap((one) => (one.at !== null && one.at >= since ? [one.tendy] : []))
}

const counted = shape<{ readonly garden: string; readonly count: number }>({ garden: text, count: whole })

// Memories count toward the living garden they are read as, over every memory that matches, not only those recall's budget answers whole.
const keptAbout = async (tend: Tend, paths: readonly string[]): Promise<Known["kept"]> => {
  const answer = await tend.call("memory.recall", { about: "", touching: [...paths] })
  if (answer.kind !== "done") return {}
  const read = decodeWith(list(counted), answer.done["byGarden"] ?? null)
  if (read.kind !== "decoded") return {}
  return read.value.reduce<Record<string, number>>((all, one) => ({ ...all, [one.garden]: (all[one.garden] ?? 0) + one.count }), {})
}

const pickOf = async (tend: Tend, look: Look, was: Kept, at: Round): Promise<Pick> => {
  const seeing = await look.seeing()
  if (seeing.kind === "unseen") return { kind: "none", why: unseenWords(seeing.why) }
  const pull = { lookout: look.me, machine: String(tend.machine), repository: look.repository, head: at.from, paths: [] }
  if (eligibleOf(pull, seeing.seen).length === 0) return guardianOf(pull, { seen: seeing.seen, taking: [], kept: {} })
  const listed = await pathsOf(tend, was)
  if (listed.kind !== "value") return { kind: "none", why: unlistedWords(whyNot(listed)) }
  const [taking, kept] = await Promise.all([look.taking(), keptAbout(tend, listed.value)])
  return guardianOf({ ...pull, paths: listed.value }, { seen: seeing.seen, taking, kept })
}

const guardOf = async (tend: Tend, key: string): Promise<Guard | null> => decodedOr<Guard | null>(guard, await tend.store.get(partKey("guard", key)), null)

const guardAt = (found: Guard | null, at: At): Guard | null => (found !== null && isAt(found, at.head, at.round) ? found : null)

const keptGuard = async (tend: Tend, key: string, kept: Guard, then: () => Promise<Answer>): Promise<Answer> => {
  const written = await tend.store.put(partKey("guard", key), kept)
  return written.kind === "written" ? then() : refused("unreachable", UNKEPT)
}

type Changed<T> = { readonly kind: "won"; readonly now: T } | { readonly kind: "lost" } | { readonly kind: "unkept" }

const changedAt = async <T extends Json>(tend: Tend, key: string, decoder: Decoder<T>, change: (was: T | null) => T | null): Promise<Changed<T>> => {
  const result: { now: T | null } = { now: null }
  const written = await tend.store.update(key, (raw) => {
    result.now = change(decodedOr<T | null>(decoder, raw, null))
    return result.now ?? raw
  })
  if (written.kind !== "written") return { kind: "unkept" }
  return result.now === null ? { kind: "lost" } : { kind: "won", now: result.now }
}

const guardChanged = (tend: Tend, key: string, change: (was: Guard | null) => Guard | null): Promise<Changed<Guard>> => changedAt(tend, partKey("guard", key), guard, change)

// With no ask out for this round, nobody else may start its Reviewer.
const readHere = (tend: Tend, key: string, was: Kept, at: Round, why: string): Promise<Answer> => keptGuard(tend, key, { kind: "here", head: at.head, round: at.round, why }, () => started(tend, key, was, at))

// The guard is moved here only as it was read: a guardian that claimed the ask in between keeps it, and nothing starts here.
const movedHere = async (tend: Tend, key: string, was: Kept, at: Round, read: Guard, why: string): Promise<Answer> => {
  const changed = await guardChanged(tend, key, (now) => hereOf(now, read, why))
  if (changed.kind === "unkept") return refused("unreachable", UNKEPT)
  return changed.kind === "won" ? started(tend, key, was, at) : done("taken by its guardian", key)
}

type Taken = Extract<Guard, { readonly kind: "taken" }>

const awaited = async (tend: Tend, look: Look, key: string, was: Kept, at: Round, waiting: Waiting): Promise<Answer> => {
  const waited = waitedOn(waiting, { alive: alive(tend, waiting.tendy), taking: (await look.taking()).includes(waiting.tendy) }, tend.world.clock.now())
  return waited.kind === "back" ? movedHere(tend, key, was, at, waiting, waited.why) : done("asked", waiting.tendy)
}

const handed = (tend: Tend, key: string, was: Kept, at: Round, pick: Extract<Pick, { readonly kind: "guardian" }>): Promise<Answer> =>
  keptGuard(tend, key, { kind: "asked", head: at.head, round: at.round, tendy: pick.tendy, name: pick.name, reason: pick.reason, since: tend.world.clock.now() }, async () => {
    const asked = await tend.store.put(askKey(pick.tendy, key), { record: key, head: at.head, round: at.round, asks: [...at.asks], brief: briefFor(was, at) })
    return asked.kind === "written" ? done("asked", pick.tendy) : refused("unreachable", UNKEPT)
  })

const wouldGuard = (tend: Tend, key: string, was: Kept, at: Round, pick: Pick): Promise<Answer> => {
  if (pick.kind === "none") return started(tend, key, was, at)
  return keptGuard(tend, key, { kind: "would", head: at.head, round: at.round, tendy: pick.tendy, name: pick.name, reason: pick.reason }, () => started(tend, key, was, at))
}

const picked = async (tend: Tend, look: Look, key: string, was: Kept, at: Round): Promise<Answer> => {
  if (look.guarding === "off") return started(tend, key, was, at)
  const pick = await pickOf(tend, look, was, at)
  if (look.guarding === "show") return wouldGuard(tend, key, was, at, pick)
  return pick.kind === "guardian" ? handed(tend, key, was, at, pick) : readHere(tend, key, was, at, pick.why)
}

const guarded = (tend: Tend, look: Look, key: string, was: Kept, at: Round, found: Guard | null): Promise<Answer> => {
  if (found === null) return picked(tend, look, key, was, at)
  if (found.kind === "asked" || found.kind === "taking") return awaited(tend, look, key, was, at, found)
  if (found.kind === "refused") return movedHere(tend, key, was, at, found, refusedStartWords(found.name, found.why))
  if (found.kind === "taken") return movedHere(tend, key, was, at, found, lostWords(found.name))
  return started(tend, key, was, at)
}

const lostOf = (tend: Tend, was: Kept, review: Reviewing | null, found: Guard | null): Taken | null => {
  if (review === null || found === null || found.kind !== "taken" || found.reviewer !== review.tendy) return null
  return alive(tend, review.tendy) || isAt(was.posted, review.head, review.round) ? null : found
}

const moved = async (tend: Tend, key: string, review: Reviewing, at: Round): Promise<Answer> => {
  const mailed = await tend.mail(review.tendy as TendyId, review.head === at.head ? ASKED_AGAIN_LETTER : changedLetter)
  if (mailed.kind === "refused") return mailed
  return keeping(tend, key, (now) => ({ ...ofReviewer(review.tendy, (one) => ({ ...one, head: at.head, round: at.round, waits: null }))(now), asks: withAsks(now, at.asks) }), mailed)
}

const cleared = async (tend: Tend, key: string, review: Reviewing): Promise<Answer> => {
  const mailed = await tend.mail(review.tendy as TendyId, CLEAR_LETTER)
  if (mailed.kind === "refused") return mailed
  return keeping(tend, key, waitsFor(review.tendy, null), mailed)
}

const waiting = async (tend: Tend, key: string, was: Kept, why: string): Promise<Answer> => {
  const review = was.review
  if (review === null || review.waits === why || !alive(tend, review.tendy)) return done("not waiting", why)
  const mailed = await tend.mail(review.tendy as TendyId, waitLetter(why))
  if (mailed.kind === "refused") return mailed
  return keeping(tend, key, waitsFor(review.tendy, why), mailed)
}

const reviewed = async (tend: Tend, look: Look, key: string, was: Kept, at: Round): Promise<Answer> => {
  const review = was.review
  const living = review !== null && alive(tend, review.tendy)
  if (living && review.waits !== null && isAt(review, at.head, at.round)) return cleared(tend, key, review)
  const found = await guardOf(tend, key)
  const lost = lostOf(tend, was, review, found)
  if (lost !== null) return movedHere(tend, key, was, at, lost, lostWords(lost.name))
  if (review !== null && isAt(review, at.head, at.round)) return done("already", review.tendy)
  if (living) return moved(tend, key, review, at)
  return guarded(tend, look, key, was, at, guardAt(found, at))
}

const atOf = (told: string): string => told.slice(told.lastIndexOf(" at "))

const answered = async (tend: Tend, key: string, was: Kept, told: string, words: string): Promise<Answer> => {
  if (was.told.includes(told)) return done("told", told)
  const posted = valueOf(await tend.call("pr.reply", { owner: was.owner, repo: was.repo, number: was.number, replies: [{ outcome: "comment", body: words }] }), "posted", whole)
  if (posted.kind !== "value") return posted
  return posted.value === 1 ? keeping(tend, key, (now) => ({ ...now, told: [...now.told.filter((one) => one.endsWith(atOf(told)) && one !== told), told] }), done("told", told)) : done("unsaid", told)
}

const toldAndWaiting = async (tend: Tend, key: string, was: Kept, told: string, line: string, why: string): Promise<Answer> => {
  const said = await answered(tend, key, was, told, line)
  if (said.kind === "refused") return said
  const now = (await keptOf(tend, key)) ?? was
  return waiting(tend, key, now, why)
}

const firstSight = (pull: Pull, one: Facts): Kept => ({ ...pull, review: null, posted: null, told: [], asks: one.tend === null ? [] : asksOf(one, one.tend, []), hold: null, pressed: null, posting: null })

const recordOf = async (tend: Tend, key: string, pull: Pull, one: Facts): Promise<Kept | Answer> => {
  const found = await keptOf(tend, key)
  if (found !== null) return found
  const first = firstSight(pull, one)
  const written = await keepingFrom(tend, key, first, (now) => now, done("seen", pull.link))
  if (written.kind === "refused") return written
  return (await keptOf(tend, key)) ?? refused("unreachable", UNKEPT)
}

const isKept = (found: Kept | Answer): found is Kept => "link" in found

const postedByThePerson = (was: Kept): string | null => {
  const review = was.review
  const posted = was.posted
  return review !== null && posted !== null && posted.by === "person" && isAt(posted, review.head, review.round) ? review.tendy : null
}

const stopped = async (tend: Tend, key: string, was: Kept, intake: Intake, now: At): Promise<Answer> => {
  const review = was.review
  if (intake.kind !== "review" || was.pressed === null || review === null || review.waits === STOPPED || !alive(tend, review.tendy)) return done("not taken", was.link)
  if (isAt(review, now.head, now.round)) return done("not taken", was.link)
  const mailed = await tend.mail(review.tendy as TendyId, STOPPED_LETTER)
  if (mailed.kind === "refused") return mailed
  return keeping(tend, key, waitsFor(review.tendy, STOPPED), mailed)
}

// A Reviewer a guardian started stands in the guardian's garden, and only that garden's Tendy may end it: the guardian's take does, from the record, within a minute.
const endedHere = (tend: Tend, me: TendyId, tendy: string, why: string): Promise<Answer> =>
  isStartedBy(tend, tendy, me) ? tend.end(tendy as TendyId, why) : Promise.resolve(done("left to its guardian", tendy))

const taken = async (tend: Tend, look: Look, one: Facts, auto: boolean): Promise<Answer> => {
  const me = look.me
  const pull = pullOf(look.repository, one)
  const key = keyOf(me, pull)
  const seenNow = await recordOf(tend, key, pull, one)
  if (!isKept(seenNow)) return seenNow
  const was = await settling(tend, key, seenNow, one)
  if (!isKept(was)) return was
  const finished = postedByThePerson(was)
  if (finished !== null && alive(tend, finished)) return endedHere(tend, me, finished, POSTED_ENDS)
  const intake = intakeOf(one, was.asks)
  const round = roundAt(one)
  if (!auto && !isAt(was.pressed, one.head, round)) return stopped(tend, key, was, intake, { head: one.head, round })
  if (!auto && intake.kind !== "review") return done("not taken", one.url)
  if (intake.kind === "conflicts") return toldAndWaiting(tend, key, was, `conflicts at ${one.head}`, conflictLine(intake.base), conflictWhy(intake.base))
  if (intake.kind === "failing") return toldAndWaiting(tend, key, was, `failing at ${one.head}`, failingLine(intake.checks, one.head), failingWhy(intake.checks, one.head))
  if (intake.kind === "review") return reviewed(tend, look, key, was, { head: one.head, round: intake.round, asks: intake.asks, closer: isListed(look.authors, one.author.login), from: headOf(one) })
  return done("not taken", one.url)
}

const headOf = (one: Facts): Head => (one.fork ? { kind: "fork" } : { kind: "here", branch: one.headRef })

const removed = async (tend: Tend, key: string, keys: readonly string[]): Promise<void> => {
  const asked = keys.filter((one) => one.startsWith(ASK) && one.endsWith(` ${key}`))
  await Promise.all([key, ...PARTS.map((part) => partKey(part, key)), ...asked].map((one) => tend.store.remove(one)))
}

const closed = async (tend: Tend, me: TendyId, key: string, was: Kept, keys: readonly string[]): Promise<Answer> => {
  const tendy = was.review?.tendy ?? null
  const ended = tendy !== null && alive(tend, tendy) ? await endedHere(tend, me, tendy, CLOSED_ENDS) : done("ended", key)
  if (ended.kind === "refused") return ended
  await removed(tend, key, keys)
  return ended
}

const forgotten = async (tend: Tend, key: string, keys: readonly string[]): Promise<Answer> => {
  await removed(tend, key, keys)
  return done("forgotten", key)
}

const inOrder = async <T>(all: readonly T[], each: (one: T) => Promise<Answer>): Promise<readonly Answer[]> => {
  const answers: Answer[] = []
  for (const one of all) answers.push(await each(one))
  return answers
}

const firstRefused = (answers: readonly Answer[]): Outcome => {
  const failed = answers.find((one) => one.kind === "refused")
  return failed === undefined ? SETTLED : outcomeOf(failed)
}

const looking = async (tend: Tend): Promise<Chosen | null> => {
  if (whoOf(tend) === null || !isOn(tend, WATCH)) return null
  const chosen = await chosenOf(tend)
  return chosen.kind === "none" ? null : chosen
}

const lookThen = async (tend: Tend, chosen: Chosen): Promise<Outcome> => {
  const me = whoOf(tend)
  if (me === null || chosen.kind === "none") return SETTLED
  if (chosen.kind === "unnamed") return outcomeOf(refused("invalid", noRepositoryWords(chosen.chosen)))
  const repository = chosen.repository
  const read = valueOf(await tend.call("github.pulls", repository), "items", list(json))
  if (read.kind === "refused") await tend.store.put(refusedKey(me), { why: read.refusal.why, until: read.refusal.kind.kind === "resting" ? read.refusal.kind.until : null })
  if (read.kind !== "value") return outcomeOf(read)
  if ((await tend.store.get(refusedKey(me))) !== null) await tend.store.remove(refusedKey(me))
  const items = read.value.map(listedOf).filter((one): one is Listed => one !== null)
  const open = new Set(items.flatMap((one) => openNumber(one)).map((number) => keyOf(me, { ...repository, number })))
  const shown = items.flatMap((one) => (one.kind === "read" && one.facts.state === "open" ? [one.facts] : []))
  const written = await tend.store.put(boardKey(me), { repository: `${repository.owner}/${repository.repo}`, pulls: shown })
  if (written.kind !== "written") return outcomeOf(refused("unreachable", UNKEPT))
  const others = shown.filter((one) => !isBot(one.author) && !sameLogin(one.author.login, one.tend ?? "")).map((one) => one.author.login)
  const seenAuthors: { now: Authors } = { now: NO_AUTHORS }
  const noted = await tend.store.update(authorsKey(me), (now) =>
    changedAuthors(now, (was) => {
      seenAuthors.now = withSeen(was, others)
      return seenAuthors.now
    }),
  )
  if (noted.kind !== "written") return outcomeOf(refused("unreachable", UNKEPT))
  const auto = isOn(tend, AUTO_REVIEW)
  const keptAutoNow = await tend.store.put(autoKey(me), auto)
  if (keptAutoNow.kind !== "written") return outcomeOf(refused("unreachable", UNKEPT))
  const look: Look = { me, repository, guarding: guardingOf(tend), authors: seenAuthors.now, seeing: readOnce(() => readSeeing(tend)), taking: readOnce(() => takingNow(tend)) }
  const reviewing = await inOrder(shown, (one) => taken(tend, look, one, auto))
  const keys = await tend.store.keys()
  const records = `${me}/`.toLowerCase()
  const gone = keys.filter((key) => key.startsWith(records) && key.includes("#") && !open.has(key))
  const ending = await inOrder(await keptAt(tend, gone), ({ key, kept: was }) => (was === null ? forgotten(tend, key, keys) : closed(tend, me, key, was, keys)))
  return firstRefused([...reviewing, ...ending])
}

type Ask = { readonly record: string; readonly head: string; readonly round: number; readonly asks: readonly string[]; readonly brief: string }

const ask = struct<Ask>({ record: text, head: text, round: whole, asks: list(text), brief: text })

type Took = { readonly reviewer: string }

const tookShape = struct<Took>({ reviewer: text })

const dropped = async (tend: Tend, key: string): Promise<Answer> => {
  await tend.store.remove(key)
  return done("dropped", key)
}

const overWhy = (tend: Tend, recordKey: string, record: Kept | null, reviewer: string): string | null => {
  if (record === null) return alive(tend, lookoutOfKey(recordKey)) ? CLOSED_ENDS : LOOKOUT_ENDS
  return postedByThePerson(record) === reviewer ? POSTED_ENDS : null
}

// The start's refusal stays on the guard, so the Lookout reads the review here at its next look and its row says why.
const refusedTake = async (tend: Tend, me: TendyId, key: string, asked: Ask, answer: Answer): Promise<Answer> => {
  const changed = await guardChanged(tend, asked.record, (now) => refusedOf(now, me, asked, whyNot(answer)))
  if (changed.kind === "unkept") return refused("unreachable", UNKEPT)
  await tend.store.remove(key)
  return answer.kind === "refused" ? answer : refused("invalid", whyNot(answer))
}

// The ask is claimed on the guard before anything starts: an ask the Lookout already read here is dropped, and no Reviewer starts for it.
const tookUp = async (tend: Tend, me: TendyId, key: string): Promise<Answer> => {
  const asked = decodedOr<Ask | null>(ask, await tend.store.get(key), null)
  const record = asked === null ? null : await keptOf(tend, asked.record)
  if (asked === null || record === null) return dropped(tend, key)
  const claimed = await guardChanged(tend, asked.record, (now) => claimOf(now, me, asked, tend.world.clock.now()))
  if (claimed.kind === "unkept") return refused("unreachable", UNKEPT)
  if (claimed.kind === "lost") return dropped(tend, key)
  const answer = await startReviewer(tend, me, asked.brief, record, asked)
  const reviewer = valueOf(answer, "started", text)
  if (reviewer.kind !== "value") return refusedTake(tend, me, key, asked, answer)
  const took = await tend.store.put(tookKey(me, asked.record), { reviewer: reviewer.value })
  if (took.kind !== "written") return refused("unreachable", UNKEPT)
  const kept = await keeping(tend, asked.record, reviewerAt(reviewer.value, asked, asked.asks), answer)
  if (kept.kind === "refused") return kept
  const taken = await guardChanged(tend, asked.record, (now) => takenOf(now, me, asked, reviewer.value))
  if (taken.kind === "unkept") return refused("unreachable", UNKEPT)
  await tend.store.remove(key)
  return answer
}

const guardedOver = async (tend: Tend, me: TendyId, key: string): Promise<Answer> => {
  const took = decodedOr<Took | null>(tookShape, await tend.store.get(key), null)
  const reviewer = took === null ? null : took.reviewer
  if (reviewer === null || !alive(tend, reviewer)) return dropped(tend, key)
  const recordKey = key.slice(tookPrefix(me).length)
  const why = overWhy(tend, recordKey, await keptOf(tend, recordKey), reviewer)
  if (why === null) return done("guarding", reviewer)
  const ended = await tend.end(reviewer as TendyId, why)
  if (ended.kind === "refused") return ended
  await tend.store.remove(key)
  return ended
}

const isFreshMark = (now: number, was: Json | null): was is number => typeof was === "number" && now - was < MARK_MS

const markedNow = (now: number) => (was: Json | null): Json => (isFreshMark(now, was) ? was : now)

const marking = async (tend: Tend, me: TendyId): Promise<"kept" | "unkept"> => {
  const now = tend.world.clock.now()
  if (isFreshMark(now, await tend.store.get(guardsKey(me)))) return "kept"
  const marked = await tend.store.update(guardsKey(me), markedNow(now))
  return marked.kind === "written" ? "kept" : "unkept"
}

// The mark says this garden takes what it is handed: it is written only after a round whose takes all started, so a guardian that cannot start a Reviewer stops being picked once its mark is stale.
const takeThen = async (tend: Tend, me: TendyId): Promise<Outcome> => {
  const keys = await tend.store.keys()
  const took = await inOrder(
    keys.filter((key) => key.startsWith(askPrefix(me))),
    (key) => tookUp(tend, me, key),
  )
  const over = await inOrder(
    keys.filter((key) => key.startsWith(tookPrefix(me))),
    (key) => guardedOver(tend, me, key),
  )
  if (took.some((one) => one.kind === "refused")) return firstRefused(took)
  if ((await marking(tend, me)) === "unkept") return outcomeOf(refused("unreachable", UNKEPT))
  return firstRefused([...took, ...over])
}

type Handed = Reviewed & { readonly lookout: TendyId }

// Whoever handed the part, the Lookout or a guardian, the record is the Lookout's: it is found by its Reviewer, and the Lookout is read from its key.
const handedTo = async (tend: Tend, owner: Tend): Promise<Handed | Answer> => {
  const me = whoOf(tend)
  if (me === null || whoOf(owner) === null) return refused("denied", NOT_A_TENDY)
  const mine = (await recordsOfReviewer(owner, me))[0] ?? null
  return mine === null ? refused("gone", NOTHING_HANDED) : { ...mine, lookout: lookoutOfKey(mine.key) as TendyId }
}

const isHanded = (found: Handed | Answer): found is Handed => "kept" in found

const refOf = (pull: Pull) => ({ owner: pull.owner, repo: pull.repo, number: pull.number })

type Viewed = { readonly kind: "facts"; readonly facts: Facts; readonly whole: Json }

const viewed = async (tend: Tend, pull: Pull): Promise<Viewed | Answer> => {
  const read = valueOf(await tend.call("pr.view", refOf(pull)), "facts", json)
  if (read.kind !== "value") return read
  const decoded = decodeWith(facts, read.value)
  return decoded.kind === "decoded" ? { kind: "facts", facts: decoded.value, whole: read.value } : refused("unreachable", `the pull request ${pull.link} could not be read: ${decoded.why}`)
}

const workOf = async (tend: Tend, owner: Tend): Promise<Answer> => {
  const found = await handedTo(tend, owner)
  if (!isHanded(found)) return found
  const view = await viewed(tend, found.kept)
  if (view.kind !== "facts") return view
  const diff = await tend.call("pr.diff", { ...refOf(found.kept), page: 1 })
  if (diff.kind !== "done") return diff
  const paths = pathsIn(diff.done)
  if (paths !== null) await owner.store.put(partKey("paths", found.key), [...paths])
  const stale = isHeld(found.kept.hold) && found.kept.hold.head !== view.facts.head
  const shown = await keeping(owner, found.key, ofReviewer(found.review.tendy, (review) => ({ ...review, shown: view.facts.head })), done("shown", view.facts.head))
  if (shown.kind === "refused") return shown
  if (stale) await tend.draw(CANVAS, CLEARED, "own")
  return doneAll({ pullRequest: found.kept.link, head: view.facts.head, facts: view.whole, diff: diff.done })
}

const SETTLED_BY: Readonly<Record<Verdict, Settled>> = { approve: "approved", "ask for changes": "changes asked" }

const heldDraftOf = (draft: Draft | null): HeldDraft | null => (draft !== null && draft.checking.kind === "held" ? { head: draft.head, why: draft.checking.why } : null)

const standingHere = (was: Kept, review: Reviewing, now: Facts, drafted: HeldDraft | null): HeldStanding => {
  if (drafted !== null && drafted.head === now.head) return { kind: "drafted", draft: drafted }
  const held = was.hold
  if (isHeld(held) && held.head === now.head && held.head === review.shown) return { kind: "held", hold: held }
  if (isHeld(held)) return { kind: "settled", what: "moved" }
  const posted = was.posted
  if (posted !== null && isAt(posted, review.head, review.round)) return { kind: "settled", what: SETTLED_BY[posted.verdict] }
  return { kind: "none" }
}

const NO_REVIEW = reviewBoard("this Reviewer's pull request", { number: 0, link: "", title: "", author: "" }, { kind: "none" })

const heldRead = async (tend: Tend): Promise<Json> => {
  const mine = (await recordsOfReviewer(tend, tend.caller.garden))[0] ?? null
  if (mine === null) return NO_REVIEW
  const lookout = lookoutOfKey(mine.key)
  await refusedLook(tend, lookout)
  const seen = await snapshotOf(tend, lookout)
  const now = seen === null ? null : (seen.pulls.find((one) => one.number === mine.kept.number) ?? null)
  if (seen === null || now === null) return NO_REVIEW
  const drafted = heldDraftOf(await draftOf(tend, mine.key))
  return reviewBoard(seen.repository, { number: now.number, link: mine.kept.link, title: now.title, author: now.author.login }, standingHere(mine.kept, mine.review, now, drafted))
}

const pulledOf = (kept: Kept, view: Facts) => ({ link: kept.link, title: view.title })

type Sending = { readonly verdict: Verdict; readonly words: string; readonly by: Posted["by"] }

const reviewSent = async (owner: Tend, key: string, pull: Pull, at: At, mayPost: (now: Kept) => Answer | null, review: Sending): Promise<Answer> => {
  const claim = await claiming(owner, key, at, mayPost)
  if (claim.kind === "refused") return claim
  const sent = await sending(owner, key, () => owner.call("pr.review", { ...refOf(pull), commit: at.head, verdict: GITHUB_VERDICT[review.verdict], body: review.words }))
  if (sent.kind !== "done") return sent
  return keeping(owner, key, postedAs(at, review.verdict, review.by), done("posted", review.verdict))
}

const pathsRead = async (tend: Tend, key: string): Promise<readonly string[]> => decodedOr(list(text), await tend.store.get(partKey("paths", key)), [])

const firstLines = (said: string): string => linesOf(said).slice(0, REMEMBERED_LINES).join("\n").slice(0, REMEMBERED_AT_MOST)

// The review is kept in the Reviewer's own hand, so it rises into the garden that started it when the Reviewer ends. What memory answers never changes what was posted.
const remembered = async (tend: Tend, owner: Tend, found: Handed, outcome: string, said: string): Promise<void> => {
  const paths = await pathsRead(owner, found.key)
  await tend.call("memory.keep", { about: reviewedAbout(found.kept.link, outcome), words: firstLines(said), paths: paths.slice(0, PATHS_REMEMBERED) })
}

const posted = async (tend: Tend, owner: Tend, found: Handed, view: Facts, verdict: Verdict, words: string): Promise<Answer> => {
  const written = await reviewSent(owner, found.key, found.kept, { head: view.head, round: found.review.round }, () => null, { verdict, words, by: "reviewer" })
  if (written.kind !== "done") return written
  if (isHeld(found.kept.hold)) await tend.draw(CANVAS, CLEARED, "own")
  await remembered(tend, owner, found, verdict, words)
  return written
}

const keepingHold = (tend: Tend, key: string, hold: Hold): Promise<Answer> => keeping(tend, key, (now) => ({ ...now, hold }), done("held", hold.head))

const keptForThePerson = async (tend: Tend, owner: Tend, found: Handed, view: Facts, was: Hold, words: string): Promise<Answer> => {
  const held = { ...was, words }
  const written = await keepingHold(owner, found.key, held)
  if (written.kind === "refused") return written
  const drawn = await tend.draw(CANVAS, heldCard(pulledOf(found.kept, view), held), "own")
  if (drawn.kind === "refused") return drawn
  const told = await answered(owner, found.key, { ...found.kept, hold: held }, `held at ${view.head}`, heldLine(view.head))
  if (told.kind === "refused") return told
  await remembered(tend, owner, found, HELD_FOR_THE_PERSON, words)
  return done("kept", APPROVAL_KEPT)
}

const whyWaiting = (view: Facts): string | null => {
  if (view.draft) return DRAFT_WHY
  if (view.labels.some((label) => label.toLowerCase() === "adr")) return ADR_WHY
  if (view.mergeable === "CONFLICTING") return conflictWhy(view.baseRef)
  if (view.mergeable !== "MERGEABLE") return UNKNOWN_WHY
  if (view.ci === "red") return failingWhy(view.failedChecks, view.head)
  return null
}

const offWords = (kept: Kept): string => (kept.pressed === null ? AUTO_OFF : STOPPED)

const postedAlready = (kept: Kept, round: number, view: Facts): boolean => roundAt(view) > round || isAt(kept.posted, view.head, round)

const postableAt = async (tend: Tend, owner: Tend, key: string, kept: Kept, at: At, moved: string, lookout: Lookout): Promise<Viewed | Answer> => {
  if (!isSameRepository(lookout.repository, kept)) return refused("invalid", REPOSITORY_MOVED)
  const view = await viewed(tend, kept)
  if (view.kind !== "facts") return view
  if (view.facts.state !== "open") return refused("gone", NOT_OPEN)
  if (view.facts.head !== at.head) return refused("invalid", moved)
  if (postedAlready(kept, at.round, view.facts)) return keeping(owner, key, settledClaim(view.facts), refused("invalid", ALREADY_POSTED))
  return view
}

const viewBeforePosting = async (tend: Tend, owner: Tend, found: Handed, at: At): Promise<Viewed | Answer> => {
  const lookout = await lookoutOf(owner, found.lookout, found.review.tendy)
  const view = await postableAt(tend, owner, found.key, found.kept, at, HEAD_MOVED, lookout)
  if (view.kind !== "facts") return view
  if (!lookout.auto && !isAt(found.kept.pressed, view.facts.head, found.review.round)) return keeping(owner, found.key, waitsFor(found.review.tendy, offWords(found.kept)), refused("invalid", offWords(found.kept)))
  const why = whyWaiting(view.facts)
  if (why !== null) return keeping(owner, found.key, waitsFor(found.review.tendy, why), refused("invalid", waitsWords(why)))
  return view
}

const delivered = async (tend: Tend, owner: Tend, found: Handed, view: Facts, verdict: Verdict, words: string): Promise<Answer> => {
  const hold = found.kept.hold !== null && found.kept.hold.head === view.head ? found.kept.hold : null
  const listed = isListed(await authorsOf(owner, found.lookout), view.author.login)
  const held = listed ? { head: view.head, reasons: [...(hold?.reasons ?? []), "author on your list" as const], spots: hold?.spots ?? [], words: null } : hold
  if (verdict === "approve" && held !== null) return keptForThePerson(tend, owner, found, view, held, words)
  return posted(tend, owner, found, view, verdict, words)
}

const postOf = async (tend: Tend, input: { readonly verdict: Verdict; readonly words: string }, owner: Tend): Promise<Answer> => {
  const found = await handedTo(tend, owner)
  if (!isHanded(found)) return found
  if (found.review.shown === null) return refused("invalid", HEAD_MOVED)
  const view = await viewBeforePosting(tend, owner, found, { head: found.review.shown, round: found.review.round })
  if (view.kind !== "facts") return view
  const pending = draftRefusal(await draftOf(owner, found.key), view.facts.head, found.review.round)
  if (pending !== null) return pending
  const split = await splitOf(tend, found.kept, input.words)
  if (split.kind !== "split") return split.kind === "wrong" ? refused("invalid", wrongWords(split)) : split
  if (split.findings.length === 0 && input.verdict === "ask for changes") return refused("invalid", NO_FINDING)
  if (split.findings.length === 0) return delivered(tend, owner, found, view.facts, input.verdict, input.words)
  return drafted(tend, owner, found, view.facts, input.verdict, split)
}

const DRAFT = partKey("draft", "")

type Drafted = { readonly key: string; readonly draft: Draft }

const draftIn = (raw: Json | null): Draft | null => decodedOr<Draft | null>(draftShape, raw, null)

const draftOf = async (tend: Tend, record: string): Promise<Draft | null> => draftIn(await tend.store.get(partKey("draft", record)))

const draftsAt = async (tend: Tend, keys: readonly string[]): Promise<readonly Drafted[]> => {
  const read = await Promise.all(keys.filter((key) => key.startsWith(DRAFT)).map(async (key) => ({ key, draft: draftIn(await tend.store.get(key)) })))
  return read.flatMap((one) => (one.draft === null ? [] : [{ key: one.key, draft: one.draft }]))
}

const draftsOf = async (tend: Tend): Promise<readonly Drafted[]> => draftsAt(tend, await tend.store.keys())

const recordOfDraft = (key: string): string => key.slice(DRAFT.length)

const draftRefusal = (draft: Draft | null, head: string, round: number): Answer | null => {
  if (draft === null || !isAt(draft, head, round)) return null
  return refused("invalid", draft.checking.kind === "held" ? DRAFT_HELD : BEING_CHECKED)
}

const draftChanged = async (tend: Tend, key: string, change: (was: Draft) => Draft | null): Promise<Draft | null> => {
  const changed = await changedAt(tend, key, draftShape, (was) => (was === null ? null : change(was)))
  return changed.kind === "won" ? changed.now : null
}

const patchesFrom = async (tend: Tend, pull: Pull, page: number, before: readonly Patch[]): Promise<Got<readonly Patch[]>> => {
  const answer = await tend.call("pr.diff", { ...refOf(pull), page })
  if (answer.kind !== "done") return answer
  const read = decodeWith(diffPage, answer.done)
  if (read.kind !== "decoded") return { kind: "refused", refusal: refusal("invalid", `pr.diff answered no patches: ${read.why}`) }
  const patches = [...before, ...read.value.files]
  return read.value.next === null ? { kind: "value", value: patches } : patchesFrom(tend, pull, page + 1, patches)
}

// Words of one line are the opening alone, so they post as before with no diff read.
const splitOf = async (tend: Tend, pull: Pull, said: string): Promise<Split | Answer> => {
  if (linesOf(said).length < 2) return splitReview(said, [])
  const patches = await patchesFrom(tend, pull, 1, [])
  return patches.kind === "value" ? splitReview(said, patches.value) : patches
}

const wrongWords = (split: Extract<Split, { readonly kind: "wrong" }>): string => {
  const wrong = split.wrong
  if (wrong.kind === "uncited") return uncitedWords(split.words)
  if (wrong.kind === "unchanged path") return unchangedPathWords(split.words, wrong.path)
  return unchangedLineWords(split.words, wrong.path, wrong.line)
}

const checkerKey = (draft: Draft): string => `checker of ${draft.link} at ${draft.head} after ${draft.round} reviews there`

type Started = { readonly kind: "reading"; readonly reader: string } | { readonly kind: "held"; readonly why: string }

const readerFor = async (owner: Tend, draft: Draft): Promise<Started> => {
  const me = whoOf(owner)
  if (me === null) return { kind: "held", why: unstartedWhy(NOT_A_TENDY) }
  const start = await owner.startHanded({ role: "reader", parent: me, name: null, brief: checkerBrief(draft.link), machine: null, route: null, once: checkerKey(draft), from: "brief" }, ["checker"])
  if (start.kind === "done" && "ended" in start.done) return { kind: "held", why: CHECKED_BEFORE }
  const reader = valueOf(start, "started", text)
  return reader.kind === "value" ? { kind: "reading", reader: reader.value } : { kind: "held", why: unstartedWhy(whyNot(start)) }
}

const readerOf = (draft: Draft): string | null => (draft.checking.kind === "reading" ? draft.checking.reader : null)

// A held draft is the person's: its author is told once, as for a held approval, and its reader ends.
const heldDraft = async (tend: Tend, owner: Tend, found: Handed, key: string, why: string): Promise<Answer> => {
  const before = await draftOf(owner, found.key)
  if (before === null || before.checking.kind === "held") return done("held", why)
  const drawn = await tend.draw(CANVAS, draftCard(before.link, why, heldWords(before)), "own")
  if (drawn.kind === "refused") return drawn
  const told = await answered(owner, found.key, found.kept, `held at ${before.head}`, heldLine(before.head))
  if (told.kind === "refused") return told
  const now = await draftChanged(owner, key, (was) => (was.checking.kind === "held" ? null : { ...was, shown: null, checking: { kind: "held", why } }))
  if (now === null) return done("held", why)
  const reader = readerOf(before)
  if (reader !== null && alive(owner, reader)) await owner.end(reader as TendyId, why)
  return done("held", why)
}

const drafted = async (tend: Tend, owner: Tend, found: Handed, view: Facts, verdict: Verdict, split: Extract<Split, { readonly kind: "split" }>): Promise<Answer> => {
  const key = partKey("draft", found.key)
  const fresh: Draft = { link: found.kept.link, reviewer: found.review.tendy, head: view.head, round: found.review.round, verdict, opening: split.opening, findings: split.findings.map((one) => ({ ...one, judged: null })), shown: null, checking: { kind: "starting", since: owner.world.clock.now() } }
  const kept = await changedAt(owner, key, draftShape, (was) => (was === null || !isAt(was, fresh.head, fresh.round) ? fresh : null))
  if (kept.kind === "unkept") return refused("unreachable", UNKEPT)
  if (kept.kind === "lost") return refused("invalid", BEING_CHECKED)
  const started = await readerFor(owner, fresh)
  if (started.kind === "held") {
    const held = await heldDraft(tend, owner, found, key, started.why)
    return held.kind === "refused" ? held : done("kept", draftHeldWords(started.why))
  }
  const reading = await draftChanged(owner, key, (was) => (was.checking.kind === "starting" && isAt(was, fresh.head, fresh.round) ? { ...was, checking: { kind: "reading", reader: started.reader, since: owner.world.clock.now() } } : null))
  return reading === null ? refused("unreachable", UNKEPT) : done("kept", CHECKED_FIRST)
}

const readingBy = async (owner: Tend, reader: string): Promise<Drafted | null> => (await draftsOf(owner)).find((one) => readerOf(one.draft) === reader) ?? null

const unread = { says: "The next finding of the review you check that waits for your verdict: where it points, its words, and the lines it cites. finding is null when nothing waits.", input: {}, onlyReads: true, call: null } as const

const judge = { says: "Keeps your verdict on the finding pr.unread last showed you: needs-change, needs-answer or nothing, and why in one sentence on one line.", input: { finding: "string", verdict: { type: "string", enum: JUDGMENTS }, why: "string" }, onlyReads: false, call: null } as const

const unreadOf = async (tend: Tend, owner: Tend): Promise<Answer> => {
  const me = whoOf(tend)
  const mine = me === null ? null : await readingBy(owner, me)
  if (mine === null) return refused("gone", NOTHING_TO_CHECK)
  const at = nextOf(mine.draft)
  const next = at === null ? null : (mine.draft.findings[at] ?? null)
  const waiting = mine.draft.findings.filter((one) => one.judged === null).length
  if (at === null || next === null) return doneAll({ pull: mine.draft.link, head: mine.draft.head, finding: null, waiting })
  const shown = await draftChanged(owner, mine.key, (was) => (readerOf(was) === me ? { ...was, shown: at } : null))
  if (shown === null) return refused("unreachable", UNKEPT)
  return doneAll({ pull: mine.draft.link, head: mine.draft.head, finding: { id: findingId(at), by: "a review of this pull request, before it is posted", where: `${next.path} line ${next.line}`, words: next.words, cut: null, lines: next.lines }, waiting })
}

const BREAK = /[\r\n\v\f\u0085\u2028\u2029]/

const SENTENCE_AT_MOST = 300

const isOneSentence = (why: string): boolean => why.trim() !== "" && !BREAK.test(why.trim()) && [...why.trim()].length <= SENTENCE_AT_MOST

const judgeOf = async (tend: Tend, input: { readonly finding: string; readonly verdict: Judgment; readonly why: string }, owner: Tend): Promise<Answer> => {
  const me = whoOf(tend)
  const mine = me === null ? null : await readingBy(owner, me)
  if (me === null || mine === null) return refused("gone", NOTHING_TO_CHECK)
  const shown = mine.draft.shown === null ? null : findingId(mine.draft.shown)
  if (shown === null || shown !== input.finding) return refused("invalid", notShownWords(input.finding, shown))
  if (!isOneSentence(input.why)) return refused("invalid", ONE_SENTENCE)
  const judged = await draftChanged(owner, mine.key, (was) => (readerOf(was) === me && was.shown === mine.draft.shown ? { ...was, shown: null, findings: was.findings.map((one, at) => (at === was.shown ? { ...one, judged: { verdict: input.verdict, why: input.why.trim() } } : one)) } : null))
  if (judged === null) return refused("unreachable", UNKEPT)
  const waiting = judged.findings.filter((one) => one.judged === null).length
  if (waiting === 0) await owner.end(me, CHECKED_ENDS)
  return doneAll({ kept: input.finding, verdict: input.verdict, waiting })
}

const CHECKER_LIFE_MS = 2 * 60_000

const checkerEndWhy = async (tend: Tend, owner: Tend): Promise<string | null> => {
  const me = whoOf(tend)
  if (me === null) return null
  return (await readingBy(owner, me)) === null ? CHECKING_OVER : null
}

const checkerEnds = async (tend: Tend, owner: Tend): Promise<Outcome> => {
  const me = whoOf(tend)
  if (me === null) return SETTLED
  const ended = await owner.end(me, CHECKING_OVER)
  return ended.kind === "refused" ? outcomeOf(ended) : SETTLED
}

export const CHECKED_MS = 30_000

const readerNow = (tend: Tend, draft: Draft): Reader => {
  const reader = readerOf(draft)
  const entry = reader === null ? null : getTendy(tend.roster(), reader as TendyId)
  return entry === null ? { kind: "gone" } : { kind: "living", state: entry.state, turns: entry.turns }
}

const draftedBy = async (tend: Tend, owner: Tend): Promise<Drafted | null> => {
  const me = whoOf(tend)
  return me === null ? null : ((await draftsOf(owner)).find((one) => one.draft.reviewer === me) ?? null)
}

const dueDraftKey = async (tend: Tend, owner: Tend): Promise<string | null> => {
  const mine = await draftedBy(tend, owner)
  if (mine === null) return null
  return dueOf(mine.draft, readerNow(owner, mine.draft), owner.world.clock.now()).kind === "wait" ? null : mine.key
}

const forgetDraft = async (tend: Tend, key: string, draft: Draft): Promise<void> => {
  await tend.store.update(key, (raw) => {
    const now = draftIn(raw)
    return now !== null && isAt(now, draft.head, draft.round) && now.reviewer === draft.reviewer ? null : raw
  })
}

// A checked draft that can no longer post is dropped and its Reviewer is told why; one GitHub or the store could not take is tried again.
const unposted = async (owner: Tend, mine: Drafted, answer: Answer): Promise<Outcome> => {
  if (answer.kind === "refused" && answer.refusal.kind.kind === "unreachable") return outcomeOf(answer)
  const mailed = await owner.mail(mine.draft.reviewer as TendyId, notPostedLetter(mine.draft.link, whyNot(answer)))
  if (mailed.kind === "refused") return outcomeOf(mailed)
  await forgetDraft(owner, mine.key, mine.draft)
  return SETTLED
}

const postChecked = async (tend: Tend, owner: Tend, mine: Drafted, words: string): Promise<Outcome> => {
  const found = await handedTo(tend, owner)
  if (!isHanded(found)) return unposted(owner, mine, found)
  const view = await viewBeforePosting(tend, owner, found, { head: mine.draft.head, round: mine.draft.round })
  if (view.kind !== "facts") return unposted(owner, mine, view)
  const sent = await delivered(tend, owner, found, view.facts, mine.draft.verdict, words)
  if (sent.kind !== "done") return unposted(owner, mine, sent)
  await forgetDraft(owner, mine.key, mine.draft)
  return SETTLED
}

const droppedAll = async (owner: Tend, mine: Drafted, reasons: readonly { readonly finding: string; readonly why: string }[]): Promise<Outcome> => {
  const mailed = await owner.mail(mine.draft.reviewer as TendyId, allDroppedLetter(mine.draft.link, reasons))
  if (mailed.kind === "refused") return outcomeOf(mailed)
  await forgetDraft(owner, mine.key, mine.draft)
  return SETTLED
}

const checkedThen = async (tend: Tend, key: string, owner: Tend): Promise<Outcome> => {
  const draft = draftIn(await owner.store.get(key))
  if (draft === null || draft.reviewer !== whoOf(tend)) return SETTLED
  const mine = { key, draft }
  const due = dueOf(mine.draft, readerNow(owner, mine.draft), owner.world.clock.now())
  if (due.kind === "post") return postChecked(tend, owner, mine, due.words)
  if (due.kind === "dropped") return droppedAll(owner, mine, due.reasons)
  if (due.kind === "wait") return SETTLED
  const found = await handedTo(tend, owner)
  if (!isHanded(found)) return SETTLED
  return outcomeOf(await heldDraft(tend, owner, found, mine.key, due.why))
}

type Ready = { readonly key: string; readonly kept: Kept; readonly at: At; readonly reviewer: string; readonly send: () => Promise<Answer> }

const isReady = (found: Ready | Answer): found is Ready => "send" in found

const personPosts = async (tend: Tend, notThePerson: string, ready: () => Promise<Ready | Answer>): Promise<Answer> => {
  if (tend.caller.kind !== "person") return refused("denied", notThePerson)
  if (!drawnHere(tend)) return refused("denied", ONLY_ITS_OWN_PRESS)
  const found = await ready()
  if (!isReady(found)) return found
  const view = await postableAt(tend, tend, found.key, found.kept, found.at, PRESS_MOVED, await lookoutOf(tend, lookoutOfKey(found.key), found.reviewer))
  if (view.kind !== "facts") return view
  return found.send()
}

const draftHeldAt = async (tend: Tend, link: string, head: string): Promise<Drafted | null> =>
  (await draftsOf(tend)).find((one) => one.draft.reviewer === tend.caller.garden && one.draft.link === link && one.draft.head === head && one.draft.checking.kind === "held") ?? null

const draftReady = async (tend: Tend, input: { readonly pullRequest: string; readonly head: string }): Promise<Ready | Answer> => {
  const mine = await draftHeldAt(tend, input.pullRequest, input.head)
  const record = mine === null ? null : recordOfDraft(mine.key)
  const kept = record === null ? null : await keptOf(tend, record)
  if (mine === null || record === null || kept === null) return refused("gone", NOTHING_DRAFTED)
  const at = { head: mine.draft.head, round: mine.draft.round }
  const send = async (): Promise<Answer> => {
    const sent = await reviewSent(tend, record, kept, at, () => null, { verdict: mine.draft.verdict, words: heldWords(mine.draft), by: "person" })
    if (sent.kind !== "done") return sent
    await forgetDraft(tend, mine.key, mine.draft)
    return sent
  }
  return { key: record, kept, at, reviewer: mine.draft.reviewer, send }
}

const personPostsHeld = (tend: Tend, input: { readonly pullRequest: string; readonly head: string }): Promise<Answer> => personPosts(tend, ONLY_THE_PERSON_POSTS, () => draftReady(tend, input))

// A toolkit whose parts differ in tools gets its parts' inputs untyped, so the hold's input is read here.
const holdIn = (input: { readonly [field: string]: Json }): { readonly reasons: readonly (typeof REASONS)[number][]; readonly weakSpots: readonly string[] } => {
  const reasons = decodeWith(list(words<(typeof REASONS)[number]>(REASONS)), input["reasons"] ?? null)
  const spots = decodeWith(list(text), input["weakSpots"] ?? null)
  return { reasons: reasons.kind === "decoded" ? reasons.value : [], weakSpots: spots.kind === "decoded" ? spots.value : [] }
}

const holdOf = async (tend: Tend, input: { readonly reasons: readonly (typeof REASONS)[number][]; readonly weakSpots: readonly string[] }, owner: Tend): Promise<Answer> => {
  const found = await handedTo(tend, owner)
  if (!isHanded(found)) return found
  if (found.review.shown === null) return refused("invalid", HEAD_MOVED)
  if (input.reasons.length === 0) return refused("invalid", NO_REASON)
  const reasons = [...new Set(input.reasons)]
  const holding = await keepingHold(owner, found.key, { head: found.review.shown, reasons, spots: input.weakSpots, words: null })
  return holding.kind === "refused" ? holding : done("held", HOLD_TAKEN)
}

const heldAt = async (tend: Tend, input: { readonly pullRequest: string; readonly head: string }): Promise<Ready | Answer> => {
  const found = (await recordsOfReviewer(tend, tend.caller.garden)).find(({ kept }) => kept.link === input.pullRequest && isHeld(kept.hold) && kept.hold.head === input.head) ?? null
  const hold = found === null ? null : found.kept.hold
  if (found === null || !isHeld(hold)) return refused("gone", NOTHING_HELD)
  const at = { head: hold.head, round: found.review.round }
  return { key: found.key, kept: found.kept, at, reviewer: found.review.tendy, send: () => reviewSent(tend, found.key, found.kept, at, (now) => (isHeld(now.hold) && now.hold.head === at.head ? null : refused("gone", NOTHING_HELD)), { verdict: "approve", words: hold.words, by: "person" }) }
}

const personApproves = (tend: Tend, input: { readonly pullRequest: string; readonly head: string }): Promise<Answer> => personPosts(tend, ONLY_THE_PERSON, () => heldAt(tend, input))

const snapshotOf = async (tend: Tend, garden: string): Promise<Snapshot | null> => decodedOr<Snapshot | null>(snapshot, await tend.store.get(boardKey(garden)), null)

const repositoryOf = (snapshot: Snapshot): Repository | null => {
  const [owner, repo, ...rest] = snapshot.repository.split("/")
  return owner === undefined || repo === undefined || owner === "" || repo === "" || rest.length > 0 ? null : { owner, repo }
}

const standingOf = async (tend: Tend, isAlive: (tendy: string) => boolean, garden: TendyId, repository: Repository, one: Facts): Promise<Standing> => {
  const pull = pullOf(repository, one)
  const key = keyOf(garden, pull)
  const [found, guarded, draft] = await Promise.all([keptOf(tend, key), guardOf(tend, key), draftOf(tend, key)])
  const was = found === null ? firstSight(pull, one) : found
  const review = was.review
  const reading = review !== null && (was.posted === null || was.posted.head !== review.head) && isAlive(review.tendy) ? review.tendy : null
  const intake = intakeOf(one, was.asks)
  return { facts: one, intake, reading, posted: was.posted, told: was.told.includes(`${intake.kind} at ${one.head}`), hold: was.hold, covered: isAt(was.pressed, one.head, roundAt(one)), guard: guarded, drafted: heldDraftOf(draft) }
}

const pullsOf = async (tend: Tend): Promise<Json> => {
  const garden = tend.caller.garden
  await refusedLook(tend, garden)
  const seen = await snapshotOf(tend, garden)
  const repository = seen === null ? null : repositoryOf(seen)
  if (seen === null || repository === null) return boardOf("this garden's repository", isOn(tend, AUTO_REVIEW), [])
  const roster = tend.roster()
  const isAlive = (tendy: string): boolean => getTendy(roster, tendy as TendyId) !== null
  return boardOf(seen.repository, isOn(tend, AUTO_REVIEW), await Promise.all(seen.pulls.map((one) => standingOf(tend, isAlive, garden, repository, one))))
}

const startOf = async (tend: Tend, input: { readonly pullRequest: string }): Promise<Answer> => {
  if (tend.caller.kind !== "person") return refused("denied", STARTED_BY_THE_PERSON)
  if (!drawnHere(tend)) return refused("denied", ONLY_ITS_OWN_PRESS)
  const garden = tend.caller.garden
  const seen = await snapshotOf(tend, garden)
  const one = seen === null ? null : (seen.pulls.find((pull) => pull.url === input.pullRequest) ?? null)
  const repository = seen === null ? null : repositoryOf(seen)
  if (seen === null || one === null || repository === null) return refused("gone", NOT_SEEN)
  const pull = pullOf(repository, one)
  const key = keyOf(garden, pull)
  const was = (await keptOf(tend, key)) ?? firstSight(pull, one)
  const intake = intakeOf(one, was.asks)
  if (intake.kind !== "review") return refused("invalid", NOT_WANTED)
  return keepingFrom(tend, key, was, (now) => ({ ...now, pressed: { head: one.head, round: intake.round } }), done("asked", STARTS_ON_THE_NEXT_LOOK))
}

const listOwner = async (tend: Tend): Promise<string | null> => {
  if (tend.caller.kind === "person") return tend.caller.garden
  const me = whoOf(tend)
  return me !== null && (await snapshotOf(tend, me)) !== null ? me : null
}

type Change = { readonly kind: "changed"; readonly login: string } | { readonly kind: "refused"; readonly answer: Answer }

const listChanged = async (tend: Tend, author: string, on: boolean): Promise<Answer> => {
  if (tend.caller.kind === "person" && !drawnHere(tend)) return refused("denied", ONLY_ITS_OWN_PRESS)
  if (tend.caller.kind !== "person" && !on) return refused("denied", TAKEN_OFF_BY_THE_PERSON)
  const garden = await listOwner(tend)
  if (garden === null) return refused("denied", ONLY_HERE)
  const change: { current: Change } = { current: { kind: "refused", answer: refused("unreachable", UNKEPT) } }
  const written = await tend.store.update(authorsKey(garden), (now) =>
    changedAuthors(now, (was) => {
      const login = was.seen.find((one) => sameLogin(one, author)) ?? null
      change.current = login === null ? { kind: "refused", answer: refused("invalid", notAnAuthor(author, was.seen)) } : { kind: "changed", login }
      const others = was.listed.filter((one) => login === null || !sameLogin(one, login))
      return { ...was, listed: on && login !== null ? [...others, login] : others }
    }),
  )
  if (written.kind !== "written") return refused("unreachable", UNKEPT)
  const result: Change = change.current
  if (result.kind === "refused") return result.answer
  return done(on ? "added" : "taken off", result.login)
}

const authorsRead = async (tend: Tend): Promise<Json> => {
  const garden = tend.caller.garden
  await refusedLook(tend, garden)
  const seen = await snapshotOf(tend, garden)
  return authorsBoard(await authorsOf(tend, garden), seen === null ? [] : seen.pulls)
}

// A draft goes with the Reviewer that wrote it; its reader then finds nothing to check and ends.
const ended = async (tend: Tend, { tendy }: Ending): Promise<void> => {
  const keys = await tend.store.keys()
  const written = (await draftsAt(tend, keys)).filter((one) => one.draft.reviewer === tendy).map((one) => one.key)
  const spent = [...keys.filter(isOwnedBy(tendy)), ...written]
  await Promise.all(spent.map((key) => tend.store.remove(key)))
}


export default defineToolkit({
  id: "reviewers",
  name: "Reviewers",
  settings: [
    { id: AUTO_REVIEW, label: "Auto Review", default: false, control: { kind: "toggle" }, refuses: refusesNothing, critical: { why: "it posts reviews of pull requests in your name" } },
    { id: WATCH, label: "Watch this repository's pull requests here", default: false, control: { kind: "toggle" }, refuses: refusesNothing, critical: null },
    { id: GUARDIANS, label: "Guardians: a Tendy that changes the same files reviews a pull request in its own garden", default: "off", control: { kind: "select", options: GUARDING.map((value) => ({ value, words: GUARDING_WORDS[value] })) }, refuses: refusesNothing, critical: null },
  ],
  secrets: [],
  tools: {
    addAuthor: {
      says: "Gives an author the closer look in this garden: every approval of their pull requests waits for the person, and their Reviewers read each against its ticket and for security more strictly. Pick among the authors whose pull requests this garden has seen. The person and this garden's Lookout add.",
      input: { author: { type: "string", description: "The login of an author this garden has seen." } },
      onlyReads: false,
      call: async (tend, input) => listChanged(tend, input.author, true),
    },
    removeAuthor: {
      says: "Takes an author off this garden's list of authors who get the closer look, for the person alone: its press is on the author's row under Closer look on the garden's board. A Tendy that wants an author off asks the person.",
      input: { author: { type: "string", description: "The login of an author on the list." } },
      onlyReads: false,
      call: async (tend, input) => listChanged(tend, input.author, false),
    },
    start: {
      says: "Starts the review of a pull request this garden is waiting to review while Auto Review is off, for the person alone: its press is on the pull request's row of the garden's board.",
      input: { pullRequest: "string" },
      onlyReads: false,
      call: startOf,
    },
    approve: {
      says: "Posts a held approval as it was kept, for the person alone: its press is on the board of the Reviewer that held it.",
      input: { pullRequest: "string", head: "string" },
      onlyReads: false,
      call: personApproves,
    },
    postHeld: {
      says: "Posts a review held for the person as it was kept, with every finding its check did not drop, for the person alone: its press is on the board of the Reviewer that wrote it.",
      input: { pullRequest: "string", head: "string" },
      onlyReads: false,
      call: personPostsHeld,
    },
  },
  listens: [
    { id: "look", every: LOOK_MS, when: looking, then: lookThen },
    { id: "take", every: TAKE_MS, when: async (tend) => whoOf(tend), then: takeThen },
  ],
  publishes: { pulls: { shape: "list", every: BOARD_MS, params: [], read: async (tend) => pullsOf(tend) }, authors: { shape: "list", every: BOARD_MS, params: [], read: authorsRead }, held: { shape: "list", every: BOARD_MS, params: [], read: heldRead } },
  base: false,
  supervises: null,
  parts: {
    checker: {
      tools: {},
      fills: { "pr.unread": fill(unread, async (tend, _input, owner) => unreadOf(tend, owner)), "pr.judge": fill(judge, judgeOf) },
      listens: [{ id: "life", every: CHECKER_LIFE_MS, when: checkerEndWhy, then: (tend: Tend, _seen: unknown, owner: Tend) => checkerEnds(tend, owner) }],
      skills: [{ name: "checking", description: "How you check each finding of a review against the lines it cites before it is posted. Read it before you start.", body: CHECK_A_FINDING }],
      owes: null,
    },
    reviewer: {
      tools: {
        hold: {
          says: "Holds your approval of the head you read for the person, by your skill post-or-hold: the reasons that apply, and each weak spot as one numbered line. Then post \"approve\" with review.post; it is kept, not posted.",
          input: { reasons: { type: "array", items: { type: "string", enum: [...REASONS] }, description: "The reasons that apply, at least one." }, weakSpots: { type: "array", items: "string", description: "Each weak spot as one numbered line: what could go wrong, and what you could not show." } },
          onlyReads: false,
          call: (tend: Tend, input: { readonly [field: string]: Json }, owner: Tend) => holdOf(tend, holdIn(input), owner),
        },
      },
      fills: { "review.work": fill(work, async (tend, _input, owner) => workOf(tend, owner)), "review.post": fill(post, postOf) },
      listens: [{ id: "checked", every: CHECKED_MS, when: dueDraftKey, then: (tend: Tend, seen: unknown, owner: Tend) => (typeof seen === "string" ? checkedThen(tend, seen, owner) : Promise.resolve(SETTLED)) }],
      skills: [{ name: "post-or-hold", description: "When an approval of yours posts by itself and when you hold it for the person. Read it before you post a review.", body: POST_OR_HOLD }],
      owes: "review.post",
    },
  },
  skills: [],
  components: {
    desk: {
      params: [],
      regions: [
        { id: "pulls", title: "Pull requests", area: { column: 1, row: 1, columns: 12, rows: 1 }, component: "bound-list", source: own("reviewers.pulls") },
        { id: "authors", title: "Closer look", area: { column: 1, row: 2, columns: 12, rows: 1 }, component: "bound-list", source: own("reviewers.authors") },
        { id: "canvas", title: null, area: { column: 1, row: 3, columns: 8, rows: 1 }, component: "canvas", source: own("garden.canvas") },
        { id: "asks", title: "Needs you", area: { column: 9, row: 3, columns: 4, rows: 1 }, component: "needs-you", source: own("garden.asks") },
        { id: "conversation", title: null, area: { column: 1, row: 4, columns: 12, rows: 1 }, component: "conversation", source: own("garden.conversation") },
      ],
      template: DESK,
    },
    review: {
      params: [],
      regions: [
        { id: "held", title: "Your decision", area: { column: 1, row: 1, columns: 12, rows: 1 }, component: "bound-list", source: own("reviewers.held") },
        { id: "canvas", title: null, area: { column: 1, row: 2, columns: 8, rows: 1 }, component: "canvas", source: own("garden.canvas") },
        { id: "asks", title: "Needs you", area: { column: 9, row: 2, columns: 4, rows: 1 }, component: "needs-you", source: own("garden.asks") },
        { id: "conversation", title: null, area: { column: 1, row: 3, columns: 12, rows: 1 }, component: "conversation", source: own("garden.conversation") },
      ],
      template: REVIEW,
    },
  },
  ended,
})
