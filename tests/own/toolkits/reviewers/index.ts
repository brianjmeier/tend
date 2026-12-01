import { decodeWith, defineToolkit, own, words, doneAll, done, fill, flag, isRecord, json, list, nullable, outcomeOf, refused, refusesNothing, REPOSITORY, struct, succeeded, text, valueOf, whole, getTendy, type Answer, type Ending, type Json, type Outcome, type Tend, type TendyId } from "tend"

import { authors, authorsBoard, authorsKey, isListed, NO_AUTHORS, sameLogin, withSeen, type Authors } from "./authors"
import { boardOf, type Posted, type Standing } from "./board"
import { CLEARED, heldCard, hold, REASONS, reviewBoard, type HeldStanding, type Hold, type Settled } from "./hold"
import { asksOf, facts, intakeOf, isBot, roundAt, type Facts, type Intake } from "./intake"
import { POST_OR_HOLD } from "./judgment"
import { ADR_WHY, ALREADY_POSTED, BEING_POSTED, RECORD_GONE, APPROVAL_KEPT, ASKED_AGAIN_LETTER, ONLY_ITS_OWN_PRESS, REPOSITORY_MOVED, STOPPED, STOPPED_LETTER, POSTED_ENDS, AUTO_OFF, briefOf, CLEAR_LETTER, conflictWhy, DRAFT_WHY, failingWhy, UNKNOWN_WHY, waitLetter, waitsWords, changedLetter, CLOSED_ENDS, conflictLine, failingLine, HEAD_MOVED, heldLine, HOLD_TAKEN, NO_REASON, noRepositoryWords, NOT_A_TENDY, NOT_OPEN, NOTHING_HANDED, NOTHING_HELD, notAnAuthor, NOT_SEEN, NOT_WANTED, ONLY_HERE, ONLY_THE_PERSON, PRESS_MOVED, STARTED_BY_THE_PERSON, STARTS_ON_THE_NEXT_LOOK, UNKEPT } from "./words"

export { ALREADY_POSTED, BEING_POSTED, ADR_WHY, NOTHING_HELD, ONLY_ITS_OWN_PRESS, REPOSITORY_MOVED, STOPPED, STOPPED_LETTER, APPROVAL_KEPT, ASK_INSTEAD, POST_ASKS, ASKED_AGAIN_LETTER, AUTO_OFF, NOT_WANTED, briefOf, CLEAR_LETTER, waitLetter, waitsWords, changedLetter, CLOSER_LOOK, notAnAuthor, ONLY_HERE, CLOSED_ENDS, conflictLine, failingLine, HEAD_MOVED, heldLine, HOLD_TAKEN, NO_REASON, NOT_OPEN, NOTHING_HANDED, ONLY_THE_PERSON, PRESS_MOVED, STARTED_BY_THE_PERSON, STARTS_ON_THE_NEXT_LOOK, UNKEPT } from "./words"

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

const claimRefusal = (was: Kept, at: At): Answer | null => {
  if (was.posting !== null && was.posting.head === at.head && was.posting.round === at.round) return refused("invalid", BEING_POSTED)
  if (was.posted !== null && was.posted.head === at.head && was.posted.round === at.round) return refused("invalid", ALREADY_POSTED)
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

const settledClaim =
  (one: Facts): Step =>
  (now) => {
    const claim = now.posting
    if (claim === null) return now
    if (claim.head !== one.head) return { ...now, posting: null }
    const verdict = oursAtClaim(one, claim)
    if (verdict === null) return now
    const person = verdict === "approve" && now.hold !== null && now.hold.words !== null && now.hold.head === claim.head
    return { ...now, posted: { head: claim.head, round: claim.round, verdict, by: person ? "person" : "reviewer" }, hold: null, posting: null }
  }

const settling = async (tend: Tend, key: string, was: Kept, one: Facts): Promise<Kept | Answer> => {
  if (was.posting === null) return was
  const written = await keeping(tend, key, settledClaim(one), done("settled", key))
  if (written.kind === "refused") return written
  return keptIn(await tend.store.get(key)) ?? refused("unreachable", UNKEPT)
}

type Round = { readonly head: string; readonly round: number; readonly asks: readonly string[]; readonly closer: boolean }

const started = async (tend: Tend, key: string, was: Kept, at: Round): Promise<Answer> => {
  const answer = await tend.startHandedOnce(startKey(was, at.head, at.round), "reviewer", briefOf(was.link, was.posted?.head ?? null, at.closer), ["reviewer"])
  const reviewer = valueOf(answer, "started", text)
  if (reviewer.kind !== "value") return answer
  return keeping(tend, key, (now) => ({ ...now, review: { tendy: reviewer.value, head: at.head, round: at.round, shown: null, waits: null }, asks: withAsks(now, at.asks) }), answer)
}

const moved = async (tend: Tend, key: string, was: Kept, review: Reviewing, at: Round): Promise<Answer> => {
  const mailed = await tend.mail(review.tendy as TendyId, review.head === at.head ? ASKED_AGAIN_LETTER : changedLetter)
  if (mailed.kind === "refused") return mailed
  return keeping(tend, key, (now) => ({ ...ofReviewer(review.tendy, (one) => ({ ...one, head: at.head, round: at.round, waits: null }))(now), asks: withAsks(now, at.asks) }), mailed)
}

const cleared = async (tend: Tend, key: string, was: Kept, review: Reviewing): Promise<Answer> => {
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
  if (living && review.waits !== null && review.head === at.head && review.round === at.round) return cleared(tend, key, was, review)
  if (review !== null && review.head === at.head && review.round === at.round) return done("already", review.tendy)
  if (living) return moved(tend, key, was, review, at)
  return started(tend, key, was, at)
}

const atOf = (told: string): string => told.slice(told.lastIndexOf(" at "))

const answered = async (tend: Tend, key: string, was: Kept, told: string, words: string): Promise<Answer> => {
  if (was.told.includes(told)) return done("told", told)
  const posted = valueOf(await tend.call("pr.reply", { owner: was.owner, repo: was.repo, number: was.number, replies: [{ body: words }] }), "posted", whole)
  if (posted.kind !== "value") return posted
  return posted.value === 1 ? keeping(tend, key, (now) => ({ ...now, told: [...now.told.filter((one) => one.endsWith(atOf(told)) && one !== told), told] }), done("told", told)) : done("unsaid", told)
}

const toldAndWaiting = async (tend: Tend, key: string, was: Kept, told: string, line: string, why: string): Promise<Answer> => {
  const said = await answered(tend, key, was, told, line)
  if (said.kind === "refused") return said
  const now = keptIn(await tend.store.get(key)) ?? was
  return waiting(tend, key, now, why)
}

const firstSight = (pull: Pull, one: Facts): Kept => ({ ...pull, review: null, posted: null, told: [], asks: one.tend === null ? [] : asksOf(one, one.tend, []), hold: null, pressed: null, posting: null })

const recordOf = async (tend: Tend, key: string, pull: Pull, one: Facts): Promise<Kept | Answer> => {
  const found = keptIn(await tend.store.get(key))
  if (found !== null) return found
  const first = firstSight(pull, one)
  const written = await keepingFrom(tend, key, first, (now) => now, done("seen", pull.link))
  if (written.kind === "refused") return written
  return keptIn(await tend.store.get(key)) ?? refused("unreachable", UNKEPT)
}

const isKept = (found: Kept | Answer): found is Kept => "link" in found

const postedByThePerson = (was: Kept): string | null => {
  const review = was.review
  const posted = was.posted
  return review !== null && posted !== null && posted.by === "person" && posted.head === review.head && posted.round === review.round ? review.tendy : null
}

const covers = (pressed: At | null, head: string, round: number): boolean => pressed !== null && pressed.head === head && pressed.round === round

const stopped = async (tend: Tend, key: string, was: Kept, intake: Intake, now: At): Promise<Answer> => {
  const review = was.review
  if (intake.kind !== "review" || was.pressed === null || review === null || review.waits === STOPPED || !alive(tend, review.tendy)) return done("not taken", was.link)
  if (review.head === now.head && review.round === now.round) return done("not taken", was.link)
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
  if (!auto && !covers(was.pressed, one.head, round)) return stopped(tend, key, was, intake, { head: one.head, round })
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
  if (read.kind !== "value") return outcomeOf(read)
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
  const mine = `${me}/`.toLowerCase()
  const gone = (await tend.store.keys()).filter((key) => key.startsWith(mine) && key.includes("#") && !open.has(key))
  const kept = await Promise.all(gone.map(async (key) => [key, keptIn(await tend.store.get(key))] as const))
  const ending = await inOrder(kept, ([key, was]) => (was === null ? forgotten(tend, key) : closed(tend, key, was)))
  return firstRefused([...reviewing, ...ending])
}

type Handed = { readonly key: string; readonly head: TendyId; readonly kept: Kept; readonly review: Reviewing }

const handedTo = async (tend: Tend, owner: Tend): Promise<Handed | Answer> => {
  const me = whoOf(tend)
  const head = whoOf(owner)
  if (me === null || head === null) return refused("denied", NOT_A_TENDY)
  const keys = (await owner.store.keys()).filter((key) => key.startsWith(`${head}/`.toLowerCase()))
  const all = await Promise.all(keys.map(async (key) => ({ key, kept: keptIn(await owner.store.get(key)) })))
  const mine = all.find((one) => one.kept?.review?.tendy === me)
  const review = mine?.kept?.review ?? null
  return mine === undefined || mine.kept === null || review === null ? refused("gone", NOTHING_HANDED) : { key: mine.key, head, kept: mine.kept, review }
}

const isHanded = (found: Handed | Answer): found is Handed => "kept" in found

const refOf = (pull: Pull) => ({ owner: pull.owner, repo: pull.repo, number: pull.number })

const viewed = async (tend: Tend, pull: Pull): Promise<{ readonly kind: "facts"; readonly facts: Facts; readonly whole: Json } | Answer> => {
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
  const stale = found.kept.hold !== null && found.kept.hold.words !== null && found.kept.hold.head !== view.facts.head
  const shown = await keeping(owner, found.key, ofReviewer(found.review.tendy, (review) => ({ ...review, shown: view.facts.head })), done("shown", view.facts.head))
  if (shown.kind === "refused") return shown
  if (stale) await tend.draw(CANVAS, CLEARED)
  return doneAll({ pullRequest: found.kept.link, head: view.facts.head, facts: view.whole, diff: diff.done })
}

type Verdict = "approve" | "ask for changes"

const SETTLED_BY: Readonly<Record<Verdict, Settled>> = { approve: "approved", "ask for changes": "changes asked" }

const standingHere = (was: Kept, review: Reviewing, now: Facts): HeldStanding => {
  const held = was.hold
  if (held !== null && held.words !== null && held.head === now.head && held.head === review.shown) return { kind: "held", hold: { ...held, words: held.words } }
  if (held !== null && held.words !== null) return { kind: "settled", what: "moved" }
  const posted = was.posted
  if (posted !== null && posted.head === review.head && posted.round === review.round) return { kind: "settled", what: SETTLED_BY[posted.verdict] }
  return { kind: "none" }
}

const heldRead = async (tend: Tend): Promise<Json> => {
  const garden = tend.caller.garden
  const keys = await tend.store.keys()
  const all = await Promise.all(keys.map(async (key) => ({ key, kept: keptIn(await tend.store.get(key)) })))
  const mine = all.find((one) => one.kept?.review?.tendy === garden)
  const was = mine?.kept ?? null
  const review = was?.review ?? null
  const seen = mine === undefined ? null : await snapshotOf(tend, mine.key.slice(0, mine.key.indexOf("/")))
  const now = seen?.pulls.find((one) => one.number === was?.number) ?? null
  if (was === null || review === null || seen === null || now === null) return reviewBoard("this Reviewer's pull request", { number: 0, link: "", title: "", author: "" }, { kind: "none" })
  return reviewBoard(seen.repository, { number: now.number, link: was.link, title: now.title, author: now.author.login }, standingHere(was, review, now))
}

const pulledOf = (kept: Kept, view: Facts) => ({ link: kept.link, title: view.title })

const posted = async (tend: Tend, owner: Tend, found: Handed, view: Facts, verdict: Verdict, words: string): Promise<Answer> => {
  const claim = await claiming(owner, found.key, { head: view.head, round: found.review.round }, () => null)
  if (claim.kind === "refused") return claim
  const sent = await sending(owner, found.key, () => owner.call("pr.review", { ...refOf(found.kept), commit: view.head, verdict: GITHUB_VERDICT[verdict], body: words }))
  if (sent.kind !== "done") return sent
  const written = await keeping(owner, found.key, (now) => ({ ...now, posted: { head: view.head, round: found.review.round, verdict, by: "reviewer" }, hold: null, posting: null }), done("posted", verdict))
  if (written.kind === "refused") return written
  if ((found.kept.hold?.words ?? null) !== null) await tend.draw(CANVAS, CLEARED)
  return done("posted", verdict)
}

const keepingHold = (tend: Tend, key: string, hold: Hold): Promise<Answer> => keeping(tend, key, (now) => ({ ...now, hold }), done("held", hold.head))

const keptForThePerson = async (tend: Tend, owner: Tend, found: Handed, view: Facts, was: Hold, words: string): Promise<Answer> => {
  const keeping = { ...was, words }
  const written = await keepingHold(owner, found.key, keeping)
  if (written.kind === "refused") return written
  const drawn = await tend.draw(CANVAS, heldCard(pulledOf(found.kept, view), keeping))
  if (drawn.kind === "refused") return drawn
  const told = await answered(owner, found.key, { ...found.kept, hold: keeping }, `held at ${view.head}`, heldLine(view.head))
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

const postedAlready = (kept: Kept, round: number, view: Facts): boolean => roundAt(view) > round || (kept.posted !== null && kept.posted.head === view.head && kept.posted.round === round)

const postOf = async (tend: Tend, input: { readonly verdict: Verdict; readonly words: string }, owner: Tend): Promise<Answer> => {
  const found = await handedTo(tend, owner)
  if (!isHanded(found)) return found
  if (found.review.shown === null) return refused("invalid", HEAD_MOVED)
  if (!(await sameRepository(owner, found.kept))) return refused("invalid", REPOSITORY_MOVED)
  const view = await viewed(tend, found.kept)
  if (view.kind !== "facts") return view
  if (view.facts.state !== "open") return refused("gone", NOT_OPEN)
  if (view.facts.head !== found.review.shown) return refused("invalid", HEAD_MOVED)
  if (postedAlready(found.kept, found.review.round, view.facts)) return keeping(owner, found.key, settledClaim(view.facts), refused("invalid", ALREADY_POSTED))
  if (!autoReview(owner) && !covers(found.kept.pressed, view.facts.head, found.review.round)) return keeping(owner, found.key, waitsFor(found.review.tendy, offWords(found.kept)), refused("invalid", offWords(found.kept)))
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

type Pressed = { readonly key: string; readonly kept: Kept; readonly round: number; readonly hold: Hold & { readonly words: string } }

const heldAt = async (tend: Tend, link: string, head: string): Promise<Pressed | Answer> => {
  const keys = await tend.store.keys()
  const all = await Promise.all(keys.map(async (key) => ({ key, kept: keptIn(await tend.store.get(key)) })))
  const found = all.find((one) => one.kept?.review?.tendy === tend.caller.garden && one.kept.link === link && one.kept.hold?.head === head && one.kept.hold.words !== null)
  const was = found?.kept?.hold ?? null
  const review = found?.kept?.review ?? null
  return found === undefined || found.kept === null || review === null || was === null || was.words === null ? refused("gone", NOTHING_HELD) : { key: found.key, kept: found.kept, round: review.round, hold: { ...was, words: was.words } }
}

const isPressed = (found: Pressed | Answer): found is Pressed => "hold" in found

const personApproves = async (tend: Tend, input: { readonly pullRequest: string; readonly head: string }): Promise<Answer> => {
  if (tend.caller.kind !== "person") return refused("denied", ONLY_THE_PERSON)
  if (!drawnHere(tend)) return refused("denied", ONLY_ITS_OWN_PRESS)
  const found = await heldAt(tend, input.pullRequest, input.head)
  if (!isPressed(found)) return found
  if (!(await sameRepository(tend, found.kept))) return refused("invalid", REPOSITORY_MOVED)
  const view = await viewed(tend, found.kept)
  if (view.kind !== "facts") return view
  if (view.facts.state !== "open") return refused("gone", NOT_OPEN)
  if (view.facts.head !== found.hold.head) return refused("invalid", PRESS_MOVED)
  if (postedAlready(found.kept, found.round, view.facts)) return keeping(tend, found.key, settledClaim(view.facts), refused("invalid", ALREADY_POSTED))
  const at = { head: found.hold.head, round: found.round }
  const claim = await claiming(tend, found.key, at, (now) => (now.hold !== null && now.hold.head === at.head && now.hold.words !== null ? null : refused("gone", NOTHING_HELD)))
  if (claim.kind === "refused") return claim
  const sent = await sending(tend, found.key, () => tend.call("pr.review", { ...refOf(found.kept), commit: at.head, verdict: GITHUB_VERDICT.approve, body: found.hold.words }))
  if (sent.kind !== "done") return sent
  return keeping(tend, found.key, (now) => ({ ...now, posted: { ...at, verdict: "approve", by: "person" }, hold: null, posting: null }), done("posted", "approve"))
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
  const was = keptIn(await tend.store.get(keyOf(garden, pull))) ?? firstSight(pull, one)
  const review = was.review
  const reading = review !== null && was.posted?.head !== review.head && alive(tend, review.tendy) ? review.tendy : null
  const intake = intakeOf(one, was.asks)
  return { facts: one, intake, reading, posted: was.posted, told: was.told.includes(`${intake.kind} at ${one.head}`), hold: was.hold, covered: covers(was.pressed, one.head, roundAt(one)) }
}

const pullsOf = async (tend: Tend): Promise<Json> => {
  const garden = tend.caller.garden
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
  const was = keptIn(await tend.store.get(key)) ?? firstSight(pull, one)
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
  return authorsBoard(await authorsOf(tend, garden), (await snapshotOf(tend, garden))?.pulls ?? [])
}

const ended = async (tend: Tend, { tendy }: Ending): Promise<void> => {
  const spent = (await tend.store.keys()).filter((key) => key.startsWith(`${tendy}/`.toLowerCase()))
  await Promise.all(spent.map((key) => tend.store.remove(key)))
}

export default defineToolkit({
  id: "reviewers",
  name: "Reviewers",
  settings: [{ id: AUTO_REVIEW, label: "Auto Review", default: false, control: { kind: "toggle" }, refuses: refusesNothing }],
  secrets: [],
  tools: {
    addAuthor: {
      says: "Gives an author the closer look in this garden: every approval of their pull requests waits for the person, and their Reviewers read each against its ticket and for security more strictly. Pick among the authors whose pull requests this garden has seen.",
      input: { author: { type: "string", description: "The login of an author this garden has seen." } },
      onlyReads: false,
      call: async (tend, input) => listChanged(tend, input.author, true),
    },
    removeAuthor: {
      says: "Takes an author off this garden's list of authors who get the closer look.",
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
