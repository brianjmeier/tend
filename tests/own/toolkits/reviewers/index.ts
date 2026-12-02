import { actsFor, decodeWith, defineToolkit, own, words, doneAll, done, fill, flag, isRecord, json, list, nullable, outcomeOf, refused, refusesNothing, REPOSITORY, resting, struct, succeeded, text, valueOf, whole, getTendy, type Answer, type Ending, type Json, type Outcome, type Tend, type TendyId } from "tend"

import { authors, authorsBoard, authorsKey, isListed, NO_AUTHORS, sameLogin, withSeen, type Authors } from "./authors"
import { boardOf, type Posted, type Standing } from "./board"
import { CLEARED, heldCard, hold, isHeld, REASONS, reviewBoard, type Held, type HeldStanding, type Hold, type Settled } from "./hold"
import { asksOf, facts, intakeOf, isBot, roundAt, type Facts, type Intake } from "./intake"
import { POST_OR_HOLD } from "./judgment"
import { ADR_WHY, ALREADY_POSTED, BEING_POSTED, RECORD_GONE, APPROVAL_KEPT, ASKED_AGAIN_LETTER, ONLY_ITS_OWN_PRESS, REPOSITORY_MOVED, STOPPED, STOPPED_LETTER, POSTED_ENDS, AUTO_OFF, briefOf, CLEAR_LETTER, conflictWhy, DRAFT_WHY, failingWhy, UNKNOWN_WHY, waitLetter, waitsWords, changedLetter, CLOSED_ENDS, conflictLine, failingLine, HEAD_MOVED, heldLine, HOLD_TAKEN, NO_REASON, noRepositoryWords, NOT_A_TENDY, NOT_OPEN, NOTHING_HANDED, NOTHING_HELD, notAnAuthor, NOT_SEEN, NOT_WANTED, ONLY_HERE, ONLY_THE_PERSON, PRESS_MOVED, STARTED_BY_THE_PERSON, STARTS_ON_THE_NEXT_LOOK, TAKEN_OFF_BY_THE_PERSON, UNKEPT } from "./words"

export { ALREADY_POSTED, BEING_POSTED, ADR_WHY, NOTHING_HELD, ONLY_ITS_OWN_PRESS, REPOSITORY_MOVED, STOPPED, STOPPED_LETTER, APPROVAL_KEPT, ASK_INSTEAD, POST_ASKS, ASKED_AGAIN_LETTER, AUTO_OFF, NOT_WANTED, briefOf, CLEAR_LETTER, waitLetter, waitsWords, changedLetter, CLOSER_LOOK, notAnAuthor, ONLY_HERE, TAKEN_OFF_BY_THE_PERSON, CLOSED_ENDS, conflictLine, failingLine, HEAD_MOVED, heldLine, HOLD_TAKEN, NO_REASON, NOT_OPEN, ONLY_THE_PERSON, PRESS_MOVED, STARTED_BY_THE_PERSON, STARTS_ON_THE_NEXT_LOOK, UNKEPT } from "./words"

export const LOOK_MS = 5 * 60_000

const BOARD_MS = 60_000

const DESK = ['root = Stack("stack", [head, pulls, authors, talk])', "head = Head([strips])", "strips = Strips()", 'pulls = Columns("pulls")', 'authors = Columns("authors")', 'asks = Asks("inside")', 'talk = Conversation("Talk", [asks, page])', 'page = Page("canvas")'].join("\n")

const REVIEW = ['root = Stack("stack", [head, held, talk])', "head = Head([strips])", "strips = Strips()", 'held = Columns("held")', 'asks = Asks("inside")', 'talk = Conversation("Talk", [asks, page])', 'page = Page("canvas")'].join("\n")

export const AUTO_REVIEW = "reviewers.autoReview"

const work = { says: "The work you were handed to review: what its author says it does, and where the change is.", input: {}, onlyReads: true, call: null } as const

const GITHUB_VERDICT = { approve: "approve", "ask for changes": "request-changes" } as const

const post = {
  says: "Posts your review of the work you were handed. The verdict is approve when nothing must change before the work merges, and ask for changes otherwise. The words name the commit you reviewed, then your findings one per line, the most serious first; with approve, what you checked.",
  input: { verdict: { type: "string", enum: ["approve", "ask for changes"] }, words: "string" },
  onlyReads: false,
  call: null,
} as const

type Repository = { readonly owner: string; readonly repo: string }

type Pull = Repository & { readonly number: number; readonly link: string }

type Reviewing = { readonly tendy: string; readonly head: string; readonly round: number; readonly shown: string | null; readonly waits: string | null }

type PostedAt = Posted & { readonly round: number }

type Kept = Pull & { readonly review: Reviewing | null; readonly posted: PostedAt | null; readonly told: readonly string[]; readonly asks: readonly string[]; readonly hold: Hold | null; readonly pressed: At | null; readonly posting: At | null }

type At = { readonly head: string; readonly round: number }

const kept = struct<Kept>({
  owner: text,
  repo: text,
  number: whole,
  link: text,
  review: nullable(struct<Reviewing>({ tendy: text, head: text, round: whole, shown: nullable(text), waits: nullable(text) })),
  posted: nullable(struct<PostedAt>({ head: text, round: whole, verdict: words<Posted["verdict"]>(["approve", "ask for changes"]), by: words<Posted["by"]>(["reviewer", "person"]) })),
  told: list(text),
  asks: list(text),
  hold: nullable(hold),
  pressed: nullable(struct<At>({ head: text, round: whole })),
  posting: nullable(struct<At>({ head: text, round: whole })),
})

type Listed = { readonly kind: "read"; readonly facts: Facts } | { readonly kind: "failed"; readonly number: number }

const SETTLED: Outcome = { kind: "settled" }

const CANVAS = "canvas"

const GITHUB_REPOSITORY = /github\.com[:/]([^/\s]+)\/([^/\s]+?)(?:\.git)?\/?$/i

const PASSED = ["PATH", "HOME"]

const drawnHere = (tend: Tend): boolean => tend.madeBy.kind === "pressed" && tend.madeBy.pressed.drawnBy.kind === "toolkit" && String(tend.madeBy.pressed.drawnBy.toolkit) === "reviewers"

const whoOf = (tend: Tend): TendyId | null => (tend.caller.who.kind === "tendy" ? tend.caller.who.tendy : null)

const prefixOf = (head: TendyId, repository: Repository): string => `${head}/${repository.owner}/${repository.repo}#`.toLowerCase()

const keyOf = (head: TendyId, pull: Repository & { readonly number: number }): string => `${prefixOf(head, pull)}${pull.number}`

const alive = (tend: Tend, tendy: string): boolean => getTendy(tend.roster(), tendy as TendyId) !== null

const keptIn = (raw: Json | null): Kept | null => {
  const read = decodeWith(kept, raw)
  return read.kind === "decoded" ? read.value : null
}

type Found = { readonly key: string; readonly kept: Kept | null }

const keptOf = async (tend: Tend, key: string): Promise<Kept | null> => keptIn(await tend.store.get(key))

const keysOf = async (tend: Tend, head: string): Promise<readonly string[]> => (await tend.store.keys()).filter((key) => key.startsWith(`${head}/`.toLowerCase()))

const keptAt = (tend: Tend, keys: readonly string[]): Promise<readonly Found[]> => Promise.all(keys.map(async (key) => ({ key, kept: await keptOf(tend, key) })))

const repositoryIn = (address: string): Repository | null => {
  const found = GITHUB_REPOSITORY.exec(address.trim())
  return found === null ? null : { owner: found[1]!, repo: found[2]! }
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

const boardKey = (head: string): string => `${head}/board`.toLowerCase()

const refusedKey = (head: string): string => `${head}/refused`.toLowerCase()

const lookRefusedWords = (why: string): string => `GitHub refused the last look at the pull requests: ${why}`

type LookRefused = { readonly why: string; readonly until: string | null }

const lookRefused = struct<LookRefused>({ why: text, until: nullable(text) })

const refusedLook = async (tend: Tend, head: string): Promise<void> => {
  const read = decodeWith(lookRefused, await tend.store.get(refusedKey(head)))
  if (read.kind !== "decoded") return
  const words = lookRefusedWords(read.value.why)
  if (read.value.until !== null) throw resting(Date.parse(read.value.until), words)
  throw new Error(words)
}

type Snapshot = { readonly repository: string; readonly pulls: readonly Facts[] }

const snapshot = struct<Snapshot>({ repository: text, pulls: list(facts) })

const authorsOf = async (tend: Tend, head: string): Promise<Authors> => {
  const read = decodeWith(authors, await tend.store.get(authorsKey(head)))
  return read.kind === "decoded" ? read.value : NO_AUTHORS
}

const changedAuthors = (now: Json | null, change: (was: Authors) => Authors): Json | null => {
  if (now === null) return change(NO_AUTHORS)
  const read = decodeWith(authors, now)
  return read.kind === "decoded" ? change(read.value) : now
}

const autoReview = (tend: Tend): boolean => {
  const auto = tend.setting(AUTO_REVIEW, flag)
  return auto.kind === "value" && auto.value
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

type Round = { readonly head: string; readonly round: number; readonly asks: readonly string[]; readonly closer: boolean }

const started = async (tend: Tend, key: string, was: Kept, at: Round): Promise<Answer> => {
  const answer = await tend.startHanded({ role: "reviewer", parent: actsFor(tend.caller), name: null, brief: briefOf(was.link, was.posted?.head ?? null, at.closer), machine: null, route: null, once: startKey(was, at.head, at.round), from: "brief" }, ["reviewer"])
  const reviewer = valueOf(answer, "started", text)
  if (reviewer.kind !== "value") return answer
  return keeping(tend, key, (now) => ({ ...now, review: { tendy: reviewer.value, head: at.head, round: at.round, shown: null, waits: null }, asks: withAsks(now, at.asks) }), answer)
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

const reviewed = async (tend: Tend, key: string, was: Kept, at: Round): Promise<Answer> => {
  const review = was.review
  const living = review !== null && alive(tend, review.tendy)
  if (living && review.waits !== null && isAt(review, at.head, at.round)) return cleared(tend, key, review)
  if (review !== null && isAt(review, at.head, at.round)) return done("already", review.tendy)
  if (living) return moved(tend, key, review, at)
  return started(tend, key, was, at)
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

const taken = async (tend: Tend, me: TendyId, repository: Repository, one: Facts, auto: boolean): Promise<Answer> => {
  const pull = pullOf(repository, one)
  const key = keyOf(me, pull)
  const seen = await recordOf(tend, key, pull, one)
  if (!isKept(seen)) return seen
  const was = await settling(tend, key, seen, one)
  if (!isKept(was)) return was
  const finished = postedByThePerson(was)
  if (finished !== null && alive(tend, finished)) return tend.end(finished as TendyId, POSTED_ENDS)
  const intake = intakeOf(one, was.asks)
  const round = roundAt(one)
  if (!auto && !isAt(was.pressed, one.head, round)) return stopped(tend, key, was, intake, { head: one.head, round })
  if (!auto && intake.kind !== "review") return done("not taken", one.url)
  if (intake.kind === "conflicts") return toldAndWaiting(tend, key, was, `conflicts at ${one.head}`, conflictLine(intake.base), conflictWhy(intake.base))
  if (intake.kind === "failing") return toldAndWaiting(tend, key, was, `failing at ${one.head}`, failingLine(intake.checks, one.head), failingWhy(intake.checks, one.head))
  if (intake.kind === "review") return reviewed(tend, key, was, { head: one.head, round: intake.round, asks: intake.asks, closer: isListed(await authorsOf(tend, me), one.author.login) })
  return done("not taken", one.url)
}

const closed = async (tend: Tend, key: string, was: Kept): Promise<Answer> => {
  const tendy = was.review?.tendy ?? null
  const ended = tendy !== null && alive(tend, tendy) ? await tend.end(tendy as TendyId, CLOSED_ENDS) : done("ended", key)
  if (ended.kind === "refused") return ended
  await tend.store.remove(key)
  return ended
}

const forgotten = async (tend: Tend, key: string): Promise<Answer> => {
  await tend.store.remove(key)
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
  if (whoOf(tend) === null) return null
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
  await tend.store.remove(refusedKey(me))
  const items = read.value.map(listedOf).filter((one): one is Listed => one !== null)
  const open = new Set(items.flatMap((one) => openNumber(one)).map((number) => keyOf(me, { ...repository, number })))
  const shown = items.flatMap((one) => (one.kind === "read" && one.facts.state === "open" ? [one.facts] : []))
  const written = await tend.store.put(boardKey(me), { repository: `${repository.owner}/${repository.repo}`, pulls: shown })
  if (written.kind !== "written") return outcomeOf(refused("unreachable", UNKEPT))
  const others = shown.filter((one) => !isBot(one.author) && !sameLogin(one.author.login, one.tend ?? "")).map((one) => one.author.login)
  const noted = await tend.store.update(authorsKey(me), (now) => changedAuthors(now, (was) => withSeen(was, others)))
  if (noted.kind !== "written") return outcomeOf(refused("unreachable", UNKEPT))
  const auto = autoReview(tend)
  const reviewing = await inOrder(shown, (one) => taken(tend, me, repository, one, auto))
  const gone = (await keysOf(tend, me)).filter((key) => key.includes("#") && !open.has(key))
  const ending = await inOrder(await keptAt(tend, gone), ({ key, kept: was }) => (was === null ? forgotten(tend, key) : closed(tend, key, was)))
  return firstRefused([...reviewing, ...ending])
}

type Handed = { readonly key: string; readonly head: TendyId; readonly kept: Kept; readonly review: Reviewing }

const handedTo = async (tend: Tend, owner: Tend): Promise<Handed | Answer> => {
  const me = whoOf(tend)
  const head = whoOf(owner)
  if (me === null || head === null) return refused("denied", NOT_A_TENDY)
  const all = await keptAt(owner, await keysOf(owner, head))
  const mine = all.find((one) => one.kept?.review?.tendy === me)
  const review = mine?.kept?.review ?? null
  return mine === undefined || mine.kept === null || review === null ? refused("gone", NOTHING_HANDED) : { key: mine.key, head, kept: mine.kept, review }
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
  const stale = isHeld(found.kept.hold) && found.kept.hold.head !== view.facts.head
  const shown = await keeping(owner, found.key, ofReviewer(found.review.tendy, (review) => ({ ...review, shown: view.facts.head })), done("shown", view.facts.head))
  if (shown.kind === "refused") return shown
  if (stale) await tend.draw(CANVAS, CLEARED, "own")
  return doneAll({ pullRequest: found.kept.link, head: view.facts.head, facts: view.whole, diff: diff.done })
}

type Verdict = "approve" | "ask for changes"

const SETTLED_BY: Readonly<Record<Verdict, Settled>> = { approve: "approved", "ask for changes": "changes asked" }

const standingHere = (was: Kept, review: Reviewing, now: Facts): HeldStanding => {
  const held = was.hold
  if (isHeld(held) && held.head === now.head && held.head === review.shown) return { kind: "held", hold: held }
  if (isHeld(held)) return { kind: "settled", what: "moved" }
  const posted = was.posted
  if (posted !== null && isAt(posted, review.head, review.round)) return { kind: "settled", what: SETTLED_BY[posted.verdict] }
  return { kind: "none" }
}

const heldRead = async (tend: Tend): Promise<Json> => {
  const garden = tend.caller.garden
  const all = await keptAt(tend, await tend.store.keys())
  const mine = all.find((one) => one.kept?.review?.tendy === garden)
  const was = mine?.kept ?? null
  const review = was?.review ?? null
  const head = mine === undefined ? null : mine.key.slice(0, mine.key.indexOf("/"))
  if (head !== null) await refusedLook(tend, head)
  const seen = head === null ? null : await snapshotOf(tend, head)
  const now = seen?.pulls.find((one) => one.number === was?.number) ?? null
  if (was === null || review === null || seen === null || now === null) return reviewBoard("this Reviewer's pull request", { number: 0, link: "", title: "", author: "" }, { kind: "none" })
  return reviewBoard(seen.repository, { number: now.number, link: was.link, title: now.title, author: now.author.login }, standingHere(was, review, now))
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

const posted = async (tend: Tend, owner: Tend, found: Handed, view: Facts, verdict: Verdict, words: string): Promise<Answer> => {
  const written = await reviewSent(owner, found.key, found.kept, { head: view.head, round: found.review.round }, () => null, { verdict, words, by: "reviewer" })
  if (written.kind !== "done") return written
  if (isHeld(found.kept.hold)) await tend.draw(CANVAS, CLEARED, "own")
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
  return told.kind === "refused" ? told : done("kept", APPROVAL_KEPT)
}

const whyWaiting = (view: Facts): string | null => {
  if (view.draft) return DRAFT_WHY
  if (view.labels.some((label) => label.toLowerCase() === "adr")) return ADR_WHY
  if (view.mergeable === "CONFLICTING") return conflictWhy(view.baseRef)
  if (view.mergeable !== "MERGEABLE") return UNKNOWN_WHY
  if (view.ci === "red") return failingWhy(view.failedChecks, view.head)
  return null
}

const sameRepository = async (tend: Tend, pull: Pull): Promise<boolean> => {
  const chosen = await chosenOf(tend)
  return chosen.kind === "repository" && chosen.repository.owner.toLowerCase() === pull.owner.toLowerCase() && chosen.repository.repo.toLowerCase() === pull.repo.toLowerCase()
}

const offWords = (kept: Kept): string => (kept.pressed === null ? AUTO_OFF : STOPPED)

const postedAlready = (kept: Kept, round: number, view: Facts): boolean => roundAt(view) > round || isAt(kept.posted, view.head, round)

const postableAt = async (tend: Tend, owner: Tend, key: string, kept: Kept, at: At, moved: string): Promise<Viewed | Answer> => {
  if (!(await sameRepository(owner, kept))) return refused("invalid", REPOSITORY_MOVED)
  const view = await viewed(tend, kept)
  if (view.kind !== "facts") return view
  if (view.facts.state !== "open") return refused("gone", NOT_OPEN)
  if (view.facts.head !== at.head) return refused("invalid", moved)
  if (postedAlready(kept, at.round, view.facts)) return keeping(owner, key, settledClaim(view.facts), refused("invalid", ALREADY_POSTED))
  return view
}

const postOf = async (tend: Tend, input: { readonly verdict: Verdict; readonly words: string }, owner: Tend): Promise<Answer> => {
  const found = await handedTo(tend, owner)
  if (!isHanded(found)) return found
  if (found.review.shown === null) return refused("invalid", HEAD_MOVED)
  const view = await postableAt(tend, owner, found.key, found.kept, { head: found.review.shown, round: found.review.round }, HEAD_MOVED)
  if (view.kind !== "facts") return view
  if (!autoReview(owner) && !isAt(found.kept.pressed, view.facts.head, found.review.round)) return keeping(owner, found.key, waitsFor(found.review.tendy, offWords(found.kept)), refused("invalid", offWords(found.kept)))
  const why = whyWaiting(view.facts)
  if (why !== null) return keeping(owner, found.key, waitsFor(found.review.tendy, why), refused("invalid", waitsWords(why)))
  const hold = found.kept.hold !== null && found.kept.hold.head === view.facts.head ? found.kept.hold : null
  const listed = isListed(await authorsOf(owner, found.head), view.facts.author.login)
  const held = listed ? { head: view.facts.head, reasons: [...(hold?.reasons ?? []), "author on your list" as const], spots: hold?.spots ?? [], words: null } : hold
  if (input.verdict === "approve" && held !== null) return keptForThePerson(tend, owner, found, view.facts, held, input.words)
  return posted(tend, owner, found, view.facts, input.verdict, input.words)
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

type Pressed = { readonly key: string; readonly kept: Kept; readonly round: number; readonly hold: Held }

const heldAt = async (tend: Tend, link: string, head: string): Promise<Pressed | Answer> => {
  const all = await keptAt(tend, await tend.store.keys())
  const found = all.find((one) => one.kept?.review?.tendy === tend.caller.garden && one.kept.link === link && one.kept.hold?.head === head && one.kept.hold.words !== null)
  const kept = found?.kept ?? null
  if (found === undefined || kept === null || kept.review === null || !isHeld(kept.hold)) return refused("gone", NOTHING_HELD)
  return { key: found.key, kept, round: kept.review.round, hold: kept.hold }
}

const isPressed = (found: Pressed | Answer): found is Pressed => "hold" in found

const personApproves = async (tend: Tend, input: { readonly pullRequest: string; readonly head: string }): Promise<Answer> => {
  if (tend.caller.kind !== "person") return refused("denied", ONLY_THE_PERSON)
  if (!drawnHere(tend)) return refused("denied", ONLY_ITS_OWN_PRESS)
  const found = await heldAt(tend, input.pullRequest, input.head)
  if (!isPressed(found)) return found
  const at = { head: found.hold.head, round: found.round }
  const view = await postableAt(tend, tend, found.key, found.kept, at, PRESS_MOVED)
  if (view.kind !== "facts") return view
  return reviewSent(tend, found.key, found.kept, at, (now) => (isHeld(now.hold) && now.hold.head === at.head ? null : refused("gone", NOTHING_HELD)), { verdict: "approve", words: found.hold.words, by: "person" })
}

const snapshotOf = async (tend: Tend, garden: string): Promise<Snapshot | null> => {
  const read = decodeWith(snapshot, await tend.store.get(boardKey(garden)))
  return read.kind === "decoded" ? read.value : null
}

const repositoryOf = (snapshot: Snapshot): Repository | null => {
  const [owner, repo, ...rest] = snapshot.repository.split("/")
  return owner === undefined || repo === undefined || owner === "" || repo === "" || rest.length > 0 ? null : { owner, repo }
}

const standingOf = async (tend: Tend, garden: TendyId, repository: Repository, one: Facts): Promise<Standing> => {
  const pull = pullOf(repository, one)
  const was = (await keptOf(tend, keyOf(garden, pull))) ?? firstSight(pull, one)
  const review = was.review
  const reading = review !== null && was.posted?.head !== review.head && alive(tend, review.tendy) ? review.tendy : null
  const intake = intakeOf(one, was.asks)
  return { facts: one, intake, reading, posted: was.posted, told: was.told.includes(`${intake.kind} at ${one.head}`), hold: was.hold, covered: isAt(was.pressed, one.head, roundAt(one)) }
}

const pullsOf = async (tend: Tend): Promise<Json> => {
  const garden = tend.caller.garden
  await refusedLook(tend, garden)
  const seen = await snapshotOf(tend, garden)
  const repository = seen === null ? null : repositoryOf(seen)
  if (seen === null || repository === null) return boardOf("this garden's repository", autoReview(tend), [])
  return boardOf(seen.repository, autoReview(tend), await Promise.all(seen.pulls.map((one) => standingOf(tend, garden, repository, one))))
}

const startOf = async (tend: Tend, input: { readonly pullRequest: string }): Promise<Answer> => {
  if (tend.caller.kind !== "person") return refused("denied", STARTED_BY_THE_PERSON)
  if (!drawnHere(tend)) return refused("denied", ONLY_ITS_OWN_PRESS)
  const garden = tend.caller.garden
  const seen = await snapshotOf(tend, garden)
  const one = seen?.pulls.find((pull) => pull.url === input.pullRequest) ?? null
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
  return authorsBoard(await authorsOf(tend, garden), (await snapshotOf(tend, garden))?.pulls ?? [])
}

const ended = async (tend: Tend, { tendy }: Ending): Promise<void> => {
  const spent = await keysOf(tend, tendy)
  await Promise.all(spent.map((key) => tend.store.remove(key)))
}

export default defineToolkit({
  id: "reviewers",
  name: "Reviewers",
  settings: [{ id: AUTO_REVIEW, label: "Auto Review", default: false, control: { kind: "toggle" }, refuses: refusesNothing, critical: { why: "it posts reviews of pull requests in your name" } }],
  secrets: [],
  tools: {
    addAuthor: {
      says: "Gives an author the closer look in this garden: every approval of their pull requests waits for the person, and their Reviewers read each against its ticket and for security more strictly. Pick among the authors whose pull requests this garden has seen. The person and the Tendy that heads this garden add.",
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
  },
  listens: [{ id: "look", every: LOOK_MS, when: looking, then: lookThen }],
  publishes: { pulls: { shape: "list", every: BOARD_MS, params: [], read: async (tend) => pullsOf(tend) }, authors: { shape: "list", every: BOARD_MS, params: [], read: authorsRead }, held: { shape: "list", every: BOARD_MS, params: [], read: heldRead } },
  base: false,
  supervises: null,
  parts: {
    reviewer: {
      tools: {
        hold: {
          says: "Holds your approval of the head you read for the person, by your skill post-or-hold: the reasons that apply, and each weak spot as one numbered line. Then post \"approve\" with review.post; it is kept, not posted.",
          input: { reasons: { type: "array", items: { type: "string", enum: [...REASONS] }, description: "The reasons that apply, at least one." }, weakSpots: { type: "array", items: "string", description: "Each weak spot as one numbered line: what could go wrong, and what you could not show." } },
          onlyReads: false,
          call: holdOf,
        },
      },
      fills: { "review.work": fill(work, async (tend, _input, owner) => workOf(tend, owner)), "review.post": fill(post, postOf) },
      listens: [],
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
