import type { SessionAskRequest } from "tend"

import { isStacked, short } from "./facts"
import { engineFor, type Check } from "./lib/rules-engine"
import { stationTroubleOf } from "./lib/lanes/station-trouble"
import type { ReviewerSource } from "./lib/reviewer-requests"
import { ageOf } from "./lib/text"
import { hasLandedAt, NO_LADDER, type Ladder, type LadderAsk, type LaneName, type PullRequest, type Rung } from "./memory"
import { owesFix } from "./obligations"
import { isBotPastBudget, isClimbable, NO_REVIEWER_ASKED, progressOf, type Progress } from "./progress"
import { givenUpLaneOf, givenUpReadingOf, givenUpWorkOf, isBusy } from "./rules"

export type Step = { rung: Rung | null; says: string }

type Facts = { pr: PullRequest; me: string; now: number; progress: Progress }
const ladder = engineFor<Facts>()
const on = (name: string, reason: string, holds: (pr: PullRequest, now: number) => boolean): Check<Facts> => ladder.check(name, reason, (f) => holds(f.pr, f.now))

const triedAtHead = (pr: PullRequest): readonly { rung: Rung; at: number }[] => (pr.climb.ladder.head === pr.gh.head ? pr.climb.ladder.tried : [])
const hasTried = (pr: PullRequest, rung: Rung) => triedAtHead(pr).some((entry) => entry.rung === rung)
const isStalled = ladder.check("isStalled", "not stalled", (f) => f.progress.kind === "stalled")

const retryableLaneOf = (pr: PullRequest): LaneName | null => {
  if (givenUpWorkOf(pr)?.retryable === true) return givenUpLaneOf(pr, false)
  if (givenUpReadingOf(pr)?.retryable === true) return givenUpLaneOf(pr, true)
  const trouble = stationTroubleOf(pr.memory)
  return trouble?.retryable === true ? trouble.lane : null
}
const isDraftOnMain = (pr: PullRequest) => pr.gh.isDraft && !isStacked(pr.gh)
const hasSelfReviewLanded = (pr: PullRequest) => hasLandedAt(pr.memory, pr.gh.head, "self-review")
const hasGivenUpForGood = (pr: PullRequest) => givenUpWorkOf(pr) !== null && givenUpWorkOf(pr)?.retryable !== true
const isAskedAtHead = (pr: PullRequest) => pr.climb.ladder.asked !== null && pr.climb.ladder.asked.head === pr.gh.head

const draftReady = [on("isDraftOnMain", "not a draft on main", isDraftOnMain), on("isCiGreen", "CI not green", (pr) => pr.gh.isCiGreen), on("isNotAdr", "an ADR is readied only by Brian", (pr) => !pr.gh.isAdr)] as const

/** Brian's reviewer rule names someone for this ready, green PR of his, and no one approved or was asked yet. */
const isRuleDue = (pr: PullRequest) =>
  pr.climb.reviewersByRule.length > 0 && !pr.gh.isDraft && pr.gh.isCiGreen && !pr.gh.isApproved && pr.gh.approvals.length === 0 && pr.gh.requestedReviewers.length === 0 && !hasTried(pr, "request-review-by-rule")
const byRuleWords = (pr: PullRequest) => `requesting review from ${pr.climb.reviewersByRule.map((login) => `@${login}`).join(", ")}`

const answeredWords = (pr: PullRequest): string => {
  const answer = pr.climb.ladder.asked?.answer ?? null
  return answer === null ? "asked you" : `you answered “${answer}”`
}

export const RUNGS = ladder.table<Step>([
  ladder.branch("Retry the lane", [isStalled, on("untriedRetry", "retried already at this head", (pr) => !hasTried(pr, "retry")), on("hasRetryable", "nothing retryable", (pr) => retryableLaneOf(pr) !== null)], () => ({ rung: "retry", says: "retrying" })),
  ladder.branch("Mark it ready", [isStalled, on("untriedMarkReady", "marked ready already at this head", (pr) => !hasTried(pr, "mark-ready")), ...draftReady, on("hasSelfReviewLanded", "no self-review landed at this head", hasSelfReviewLanded), on("isUngated", "a gate holds it", (pr) => pr.gates.length === 0)], () => ({ rung: "mark-ready", says: "marking it ready" })),
  ladder.branch("Start self-review", [isStalled, on("untriedSelfReview", "self-review started already at this head", (pr) => !hasTried(pr, "self-review")), ...draftReady, on("hasNoSelfReview", "self-review landed at this head", (pr) => !hasSelfReviewLanded(pr)), on("isNotGivenUp", "gave up at this head", (pr) => givenUpWorkOf(pr) === null)], () => ({ rung: "self-review", says: "starting self-review" })),
  ladder.branch("Skip the review bot", [isStalled, on("untriedSkipBot", "review bot skipped already at this head", (pr) => !hasTried(pr, "skip-bot")), on("isBotPastBudget", "review bot within its budget", isBotPastBudget)], () => ({ rung: "skip-bot", says: "skipping the review bot" })),
  ladder.branch("Start the fixer", [isStalled, on("untriedStartFixer", "a fixer started already at this head", (pr) => !hasTried(pr, "start-fixer")), ladder.check("owesFix", "nothing owed", (f) => owesFix(f.pr, f.me)), on("hasNoWorker", "a worker is on it", (pr) => !isBusy(pr.memory)), on("isFixingOn", "fixing switched off", (pr) => pr.memory.mode !== "off"), on("hasNotGivenUpForGood", "gave up for good at this head", (pr) => !hasGivenUpForGood(pr))], () => ({ rung: "start-fixer", says: "starting a fixer" })),
  ladder.branch("Reclaim the lease", [isStalled, ladder.check("isLeaseHeldByItsOwnSession", "its own sessions let go of its lease by themselves (R-239)", () => false)], () => ({ rung: "reclaim-lease", says: "reclaiming its lease" })),
  ladder.branch("Start fresh", [isStalled, ladder.check("isCheckoutGoneUnreplaced", "a freed checkout's worker is replaced by the station itself (R-236)", () => false)], () => ({ rung: "fresh-checkout", says: "starting fresh" })),
  ladder.branch("Clear the promotion", [isStalled, ladder.check("isPromotionDoneUnread", "a done stack rebase is read from git by the station itself (R-231)", () => false)], () => ({ rung: "clear-promotion", says: "clearing its promotion" })),
  ladder.branch("Request review by rule", [isStalled, on("isRuleDue", "no reviewer rule applies", isRuleDue)], (f) => ({ rung: "request-review-by-rule", says: byRuleWords(f.pr) })),
  ladder.branch("Ask Brian", [isStalled, on("isNotAskedAtHead", "asked already at this head", (pr) => !isAskedAtHead(pr))], () => ({ rung: "ask", says: "asking you" })),
], ladder.otherwise("Answered", (f) => ({ rung: null, says: answeredWords(f.pr) })))

/** The rung the ladder takes next for a PR of Brian's, given where it stands. */
export const stepOf = (pr: PullRequest, me: string, now: number, progress: Progress = progressOf(pr, me, now)): Step =>
  ladder.show(RUNGS, { pr, me, now, progress }).value

export const ANSWERS = { fixer: "Start a fixer", ready: "Mark ready", reviewers: "Request review from …", close: "Close the PR", mute: "Mute it", park: "Park for a day" } as const

const TRIED_WORDS: Readonly<Record<Rung, string>> = {
  retry: "retried the lane", "self-review": "started self-review", "mark-ready": "marked it ready", "skip-bot": "skipped the review bot",
  "start-fixer": "started a fixer", "reclaim-lease": "reclaimed its lease", "fresh-checkout": "started fresh", "clear-promotion": "cleared its promotion", "request-review-by-rule": "requested review by your rule", ask: "asked you",
}

/** A PR the ladder's question lists: since when it has stood stalled. */
export type Asking = { pr: PullRequest; since: number }

const listedLine = ({ pr, since }: Asking, describe: (at: number) => string): string => {
  const tried = triedAtHead(pr).map((entry) => TRIED_WORDS[entry.rung]).filter((words) => words !== TRIED_WORDS.ask)
  return `- #${pr.gh.number} “${pr.gh.title}” (${pr.gh.url}) at ${short(pr.gh.head)}, stalled since ${describe(since)}${tried.length === 0 ? "" : `; Pull Requests already ${tried.join(", ")}`}`
}

/** One question for every PR stalled for the same reason: the PR's own options apply to each listed PR, or to the ones the answer names. */
export const askOf = (listed: readonly Asking[], reason: string, describe: (at: number) => string): SessionAskRequest => {
  const numbers = listed.map(({ pr }) => `#${pr.gh.number}`)
  const them = numbers.length === 1 ? numbers.join("") : "each listed PR"
  const ready = listed.some(({ pr }) => pr.gh.isDraft) ? [{ label: ANSWERS.ready, consequence: `Pull Requests marks ${numbers.length === 1 ? them : "each listed draft"} ready for review.` }] : []
  const naming = numbers.length === 1 ? "" : ` Name PRs (${numbers.slice(0, 2).join(", ")}) to act on those alone; otherwise it is all of them.`
  return {
    context: [`${numbers.length === 1 ? "This PR is" : `These ${numbers.length} PRs are`} stalled: ${reason}. Nothing the station can do by itself moves ${numbers.length === 1 ? "it" : "them"}.`, ...listed.map((each) => listedLine(each, describe))].join("\n"),
    questions: [{
      question: `${numbers.length === 1 ? `${them} is` : `${numbers.join(", ")} are`} stalled: ${reason}. What should Pull Requests do?${naming}`,
      options: [
        { label: ANSWERS.fixer, consequence: `A fixer starts on ${them}. Answer in your own words instead to give it an instruction.` },
        ...ready,
        { label: ANSWERS.reviewers, consequence: `Answer “Request review from alice, bob” with GitHub logins: Pull Requests asks them to review ${them}.` },
        { label: ANSWERS.close, consequence: `Pull Requests closes ${them} on GitHub.` },
        { label: ANSWERS.mute, consequence: `${them} is muted: no worker starts on it until you unmute it.` },
        { label: ANSWERS.park, consequence: `${them} rests until the next working day, then the station looks at it again.` },
      ],
    }],
    waits: false,
    assumption: `Nothing changes on ${numbers.join(", ")} until you answer.`,
  }
}

export type LadderIo = {
  now: () => number
  hoursAfter: (at: number) => number
  describe: (at: number) => string
  retry: (n: number, lane: LaneName) => Promise<unknown>
  selfReview: (n: number) => Promise<unknown>
  markReady: (pr: PullRequest) => Promise<unknown>
  skipBot: (n: number) => Promise<unknown>
  startFixer: (n: number) => Promise<unknown>
  ask: (request: SessionAskRequest) => Promise<{ id: string } | null>
  answerOf: (ask: string) => string | null
  withdraw: ((ask: string, why: string) => Promise<void>) | null
  answered: { fixer: (n: number, words: string | null) => Promise<unknown>; ready: (n: number) => Promise<unknown>; close: (n: number) => Promise<unknown>; mute: (n: number) => Promise<unknown>; requestReview: (n: number, reviewers: readonly string[], source: ReviewerSource) => Promise<unknown> }
  save: (n: number, ladder: Ladder) => Promise<void>
  warn: (line: string) => void
}

type Act = keyof typeof ANSWERS | "words"
/** Brian's answer, read: what to do, the reviewers it names, and the PRs it names (none names them all). */
export type Reading = { act: Act; words: string; reviewers: readonly string[]; names: readonly number[] }
const REVIEWERS_PREFIX = /^\s*request (?:a )?reviews? from\b/i
const NOT_LOGINS: ReadonlySet<string> = new Set(["and", "for", "on", "to", "of", "all", "them", "each", "every", "one", "…", "..."])
const LABELLED: readonly Exclude<Act, "words" | "reviewers">[] = ["fixer", "ready", "close", "mute", "park"]

export const readAnswer = (answer: string): Reading => {
  const names = [...answer.matchAll(/#(\d+)/g)].map((match) => Number(match[1]))
  if (REVIEWERS_PREFIX.test(answer)) {
    const reviewers = answer.replace(REVIEWERS_PREFIX, "").replace(/#\d+/g, " ").split(/[\s,;]+/)
      .map((word) => word.replace(/^@/, "").replace(/[.!]+$/, ""))
      .filter((word) => word !== "" && !NOT_LOGINS.has(word.toLowerCase()) && /^[A-Za-z0-9][A-Za-z0-9-]*(\/[A-Za-z0-9_.-]+)?$/.test(word))
    return { act: "reviewers", words: answer, reviewers, names }
  }
  const act = LABELLED.find((key) => answer.trim().toLowerCase().startsWith(ANSWERS[key].toLowerCase())) ?? "words"
  return { act, words: answer, reviewers: [], names }
}

type Answer = (n: number, io: LadderIo, standing: Ladder, reading: Reading) => Promise<Ladder>
const acting = (act: (io: LadderIo, n: number, reading: Reading) => Promise<unknown>): Answer => async (n, io, standing, reading) => {
  await act(io, n, reading)
  return standing
}
const ANSWER_ACTS: Readonly<Record<Act, Answer>> = {
  fixer: acting((io, n) => io.answered.fixer(n, null)),
  ready: acting((io, n) => io.answered.ready(n)),
  reviewers: async (n, io, standing, reading) => {
    if (reading.reviewers.length === 0) {
      io.warn(`[prs] #${n}: Brian's answer “${reading.words}” names no GitHub login to ask for review, so the ladder asks again.`)
      return { ...standing, asked: null }
    }
    await io.answered.requestReview(n, reading.reviewers, { kind: "answer", answer: reading.words, logins: reading.reviewers })
    return standing
  },
  close: acting((io, n) => io.answered.close(n)),
  mute: acting((io, n) => io.answered.mute(n)),
  park: async (_n, io, standing) => ({ ...standing, parkedUntil: io.hoursAfter(io.now()) }),
  words: acting((io, n, reading) => io.answered.fixer(n, reading.words)),
}

const answerOf = (asked: LadderAsk, io: LadderIo): string | null =>
  [asked.id, ...asked.replaces].map((id) => io.answerOf(id)).find((answer) => answer !== null) ?? null

const takeAnswer = async (pr: PullRequest, standing: Ladder, io: LadderIo): Promise<Ladder> => {
  const asked = standing.asked
  if (asked === null || asked.answer !== null) return standing
  const answer = answerOf(asked, io)
  if (answer === null) return standing
  const reading = readAnswer(answer)
  if (reading.names.length > 0 && !reading.names.includes(pr.gh.number)) return { ...standing, asked: null }
  const recorded: Ladder = { ...standing, asked: { ...asked, answer } }
  try { return await ANSWER_ACTS[reading.act](pr.gh.number, io, recorded, reading) }
  catch (error) {
    io.warn(`[prs] #${pr.gh.number}: Brian's answer “${answer}” could not run: ${error instanceof Error ? error.message : String(error)}`)
    return recorded
  }
}

const doing = (act: (io: LadderIo, pr: PullRequest) => Promise<unknown>) => act
const RUNG_ACTS: Readonly<Record<Exclude<Rung, "ask">, (io: LadderIo, pr: PullRequest) => Promise<unknown>>> = {
  retry: doing((io, pr) => io.retry(pr.gh.number, retryableLaneOf(pr) ?? "fix")),
  "self-review": doing((io, pr) => io.selfReview(pr.gh.number)),
  "mark-ready": doing((io, pr) => io.markReady(pr)),
  "skip-bot": doing((io, pr) => io.skipBot(pr.gh.number)),
  "start-fixer": doing((io, pr) => io.startFixer(pr.gh.number)),
  "reclaim-lease": doing(async () => undefined),
  "fresh-checkout": doing(async () => undefined),
  "clear-promotion": doing(async () => undefined),
  "request-review-by-rule": doing((io, pr) => io.answered.requestReview(pr.gh.number, pr.climb.reviewersByRule, { kind: "rule", logins: pr.climb.reviewersByRule })),
}

/** The rule answers a question asked only because no reviewer was asked: the ladder lets it go. */
const supersededAsk = (ladder: Ladder, pr: PullRequest): LadderAsk | null =>
  ladder.asked !== null && ladder.asked.head === pr.gh.head && ladder.asked.answer === null && ladder.asked.why === NO_REVIEWER_ASKED ? null : ladder.asked

const QUIET: ReadonlySet<Progress["kind"]> = new Set(["waiting", "stalled"])

/** Where a PR stands after its own pass: its ladder, its progress were no question open, the question its rule's request let go, and, when it reached the ask rung, the reason to ask about. */
type Passed = { pr: PullRequest; ladder: Ladder; unasked: Progress; superseded: LadderAsk | null; asking: { reason: string; since: number } | null }

const passOne = async (pr: PullRequest, me: string, io: LadderIo): Promise<Passed> => {
  const now = io.now()
  const before = pr.climb.ladder
  const atHead: Ladder = before.head === pr.gh.head ? before : { ...NO_LADDER, head: pr.gh.head, parkedUntil: before.parkedUntil, asked: before.asked }
  const answered = await takeAnswer(pr, atHead, io)
  const subject: PullRequest = { ...pr, climb: { ...pr.climb, ladder: answered } }
  const progress = progressOf(subject, me, now)
  const wasStalled = answered.stalledSince !== null
  const unasked = progressOf({ ...subject, climb: { ...subject.climb, ladder: { ...answered, asked: null } } }, me, now)
  const stood: Ladder = {
    ...answered,
    quietSince: QUIET.has(progress.kind) ? answered.quietSince ?? now : null,
    stalledSince: progress.kind === "stalled" ? answered.stalledSince ?? now : null,
  }
  const laddered = wasStalled && progress.kind === "stalled" ? stepOf(subject, me, now, progress).rung : null
  const rung: Rung | null = isRuleDue(subject) ? "request-review-by-rule" : laddered
  if (rung === "ask") return { pr, ladder: stood, unasked, superseded: null, asking: { reason: progress.reason, since: progress.since ?? now } }
  if (rung === null) {
    if (JSON.stringify(stood) !== JSON.stringify(before)) await io.save(pr.gh.number, stood)
    return { pr, ladder: stood, unasked, superseded: null, asking: null }
  }
  try { await RUNG_ACTS[rung](io, subject) }
  catch (error) { io.warn(`[prs] #${pr.gh.number}: the ladder's ${rung} failed: ${error instanceof Error ? error.message : String(error)}`) }
  const climbed: Ladder = { ...stood, tried: [...stood.tried, { rung, at: now }], asked: rung === "request-review-by-rule" ? supersededAsk(stood, pr) : stood.asked }
  await io.save(pr.gh.number, climbed)
  return { pr, ladder: climbed, unasked, superseded: climbed.asked === null ? stood.asked : null, asking: null }
}

/** Why a PR's open question no longer needs Brian, or null while it still does. */
const clearedWhy = (each: Passed): string | null => {
  if (each.superseded !== null) return `#${each.pr.gh.number} has review requested by your rule`
  const asked = each.ladder.asked
  if (asked === null || asked.answer !== null) return null
  if (asked.head !== each.pr.gh.head) return `#${each.pr.gh.number}'s head moved to ${short(each.pr.gh.head)}`
  if (each.unasked.kind !== "stalled") return `#${each.pr.gh.number} is no longer stalled: ${each.unasked.reason}`
  return each.unasked.reason === asked.why ? null : `#${each.pr.gh.number} is stalled for another reason: ${each.unasked.reason}`
}

const openAskOf = (each: Passed): LadderAsk | null => each.superseded ?? (each.ladder.asked !== null && each.ladder.asked.answer === null ? each.ladder.asked : null)

/** Withdraws each open question a PR on it no longer needs, with the earlier ones it replaced that no PR still stands on; the PRs still on it are asked about again, on a question of their own. */
const withdrawCleared = async (passed: readonly Passed[], withdraw: (ask: string, why: string) => Promise<void>, io: LadderIo): Promise<Passed[]> => {
  const cleared = new Map(passed.flatMap((each) => {
    const why = clearedWhy(each)
    return why === null ? [] : [[each, why] as const]
  }))
  const held = new Set(passed.flatMap((each) => openAskOf(each)?.id ?? []))
  const asks = new Map([...cleared.keys()].flatMap((each) => {
    const ask = openAskOf(each)
    return ask === null ? [] : [[ask.id, ask] as const]
  }))
  const withdrawn = new Set<string>()
  const tryWithdraw = async (id: string, why: string): Promise<boolean> => {
    try {
      await withdraw(id, why)
      return true
    } catch (error) {
      io.warn(`[prs] the ladder could not withdraw ${id}: ${error instanceof Error ? error.message : String(error)}`)
      return false
    }
  }
  for (const [id, ask] of asks) {
    const why = `no longer needed: ${[...cleared].filter(([each]) => openAskOf(each)?.id === id).map(([, words]) => words).join("; ")}`
    if (!(await tryWithdraw(id, why))) continue
    withdrawn.add(id)
    for (const earlier of ask.replaces.filter((each) => !held.has(each))) await tryWithdraw(earlier, why)
  }
  const settled: Passed[] = []
  for (const each of passed) {
    const ask = openAskOf(each)
    if (ask === null || !withdrawn.has(ask.id)) settled.push(each)
    else if (cleared.has(each)) {
      const ladder = { ...each.ladder, asked: null }
      await io.save(each.pr.gh.number, ladder)
      settled.push({ ...each, ladder, superseded: null })
    } else settled.push({ ...each, ladder: { ...each.ladder, asked: null }, asking: each.asking ?? { reason: ask.why, since: ask.at } })
  }
  return settled
}

const isOpenAt = (pr: PullRequest, ladder: Ladder): ladder is Ladder & { asked: LadderAsk } => ladder.asked !== null && ladder.asked.head === pr.gh.head && ladder.asked.answer === null

/** Asks once for a reason: the PRs newly stalled for it and the ones still on an earlier question for it go on one question, which replaces the earlier ones. */
const askTogether = async (reason: string, passed: readonly Passed[], io: LadderIo): Promise<void> => {
  const fresh = passed.filter((each) => each.asking?.reason === reason)
  const open = passed.filter((each) => isOpenAt(each.pr, each.ladder) && each.ladder.asked?.why === reason)
  const earlier = [...new Set(open.flatMap(({ ladder }) => (ladder.asked === null ? [] : [ladder.asked.id])))]
  if (fresh.length === 0 && earlier.length <= 1) return
  const listed = [...open, ...fresh].sort((a, b) => a.pr.gh.number - b.pr.gh.number)
  const now = io.now()
  const sinceOf = (each: Passed) => each.asking?.since ?? each.ladder.asked?.at ?? now
  const raised = await io.ask(askOf(listed.map((each) => ({ pr: each.pr, since: sinceOf(each) })), reason, io.describe))
  if (raised === null) {
    for (const each of fresh) await io.save(each.pr.gh.number, each.ladder)
    return
  }
  for (const each of listed) {
    const before = isOpenAt(each.pr, each.ladder) ? each.ladder.asked : null
    const replaces = before === null ? [] : [...new Set([before.id, ...before.replaces])]
    const asked: LadderAsk = { id: raised.id, head: each.pr.gh.head, at: before?.at ?? now, why: reason, answer: null, replaces }
    const tried = each.asking === null ? each.ladder.tried : [...each.ladder.tried, { rung: "ask" as const, at: now }]
    await io.save(each.pr.gh.number, { ...each.ladder, tried, asked })
  }
}

const climbEach = async (prs: readonly PullRequest[], me: string, io: LadderIo): Promise<void> => {
  const climbed: Passed[] = []
  for (const pr of prs) climbed.push(await passOne(pr, me, io))
  const passed = io.withdraw === null ? climbed : await withdrawCleared(climbed, io.withdraw, io)
  const reasons = new Set(passed.flatMap((each) => [...(each.asking === null ? [] : [each.asking.reason]), ...(isOpenAt(each.pr, each.ladder) ? [each.ladder.asked.why] : [])]))
  for (const reason of reasons) await askTogether(reason, passed, io)
}

/** One pass of the unblock ladder over one PR: remember when it went quiet and stalled, then, once stalled a whole pass, take the next rung. */
export const climbOne = (pr: PullRequest, me: string, io: LadderIo): Promise<void> => climbEach([pr], me, io)

/** The ladder's pass over every open PR of Brian's: each takes its own rung, and those that reach the ask rung are asked about together, one question per reason. */
export const climb = (prs: readonly PullRequest[], me: string, io: LadderIo): Promise<void> => climbEach(prs.filter((each) => isClimbable(each, me)), me, io)

/** How long a PR has stood stalled, in words: "stalled 3h". */
export const stalledWords = (progress: Progress, now: number): string => {
  const age = progress.since === null ? "" : ageOf(new Date(progress.since).toISOString(), now)
  return age === "" ? "stalled" : `stalled ${age}`
}
