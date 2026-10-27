import type { SessionAskRequest } from "tend"

import { isStacked, short } from "./facts"
import { engineFor, type Check } from "./lib/rules-engine"
import { stationTroubleOf } from "./lib/lanes/station-trouble"
import { ageOf } from "./lib/text"
import { hasLandedAt, NO_LADDER, type Ladder, type LadderAsk, type LaneName, type PullRequest, type Rung } from "./memory"
import { owesFix } from "./obligations"
import { isBotPastBudget, isClimbable, progressOf, type Progress } from "./progress"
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
  ladder.branch("Ask Brian", [isStalled, on("isNotAskedAtHead", "asked already at this head", (pr) => !isAskedAtHead(pr))], () => ({ rung: "ask", says: "asking you" })),
], ladder.otherwise("Answered", (f) => ({ rung: null, says: answeredWords(f.pr) })))

/** The rung the ladder takes next for a PR of Brian's, given where it stands. */
export const stepOf = (pr: PullRequest, me: string, now: number, progress: Progress = progressOf(pr, me, now)): Step =>
  ladder.show(RUNGS, { pr, me, now, progress }).value

export const ANSWERS = { fixer: "Start a fixer", ready: "Mark ready", close: "Close the PR", mute: "Mute it", park: "Park for a day" } as const

const TRIED_WORDS: Readonly<Record<Rung, string>> = {
  retry: "retried the lane", "self-review": "started self-review", "mark-ready": "marked it ready", "skip-bot": "skipped the review bot",
  "start-fixer": "started a fixer", "reclaim-lease": "reclaimed its lease", "fresh-checkout": "started fresh", "clear-promotion": "cleared its promotion", ask: "asked you",
}

export const askOf = (pr: PullRequest, progress: Progress, now: number, describe: (at: number) => string): SessionAskRequest => {
  const n = pr.gh.number
  const tried = triedAtHead(pr).map((entry) => TRIED_WORDS[entry.rung])
  const since = progress.since ?? now
  const ready = pr.gh.isDraft ? [{ label: ANSWERS.ready, consequence: `Pull Requests marks #${n} ready for review.` }] : []
  return {
    context: `#${n} “${pr.gh.title}” (${pr.gh.url}) at ${short(pr.gh.head)} has been stalled since ${describe(since)}: ${progress.reason}. ${tried.length === 0 ? "Nothing the station can do by itself applies." : `Pull Requests already ${tried.join(", ")}, and it is still stalled.`}`,
    questions: [{
      question: `#${n} is stalled: ${progress.reason}. What should Pull Requests do?`,
      options: [
        { label: ANSWERS.fixer, consequence: `A fixer starts on #${n}. Answer in your own words instead to give it an instruction.` },
        ...ready,
        { label: ANSWERS.close, consequence: `Pull Requests closes #${n} on GitHub.` },
        { label: ANSWERS.mute, consequence: `#${n} is muted: no worker starts on it until you unmute it.` },
        { label: ANSWERS.park, consequence: `#${n} rests until the next working day, then the station looks at it again.` },
      ],
    }],
    waits: false,
    assumption: `Nothing changes on #${n} until you answer.`,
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
  answered: { fixer: (n: number, words: string | null) => Promise<unknown>; ready: (n: number) => Promise<unknown>; close: (n: number) => Promise<unknown>; mute: (n: number) => Promise<unknown> }
  save: (n: number, ladder: Ladder) => Promise<void>
  warn: (line: string) => void
}

type Answer = (n: number, io: LadderIo, standing: Ladder) => Promise<Ladder>
const acting = (act: (io: LadderIo, n: number) => Promise<unknown>): Answer => async (n, io, standing) => {
  await act(io, n)
  return standing
}
const ANSWER_ACTS: Readonly<Record<string, Answer>> = {
  [ANSWERS.fixer]: acting((io, n) => io.answered.fixer(n, null)),
  [ANSWERS.ready]: acting((io, n) => io.answered.ready(n)),
  [ANSWERS.close]: acting((io, n) => io.answered.close(n)),
  [ANSWERS.mute]: acting((io, n) => io.answered.mute(n)),
  [ANSWERS.park]: async (_n, io, standing) => ({ ...standing, parkedUntil: io.hoursAfter(io.now()) }),
}
const answerWith = (pr: PullRequest, answer: string, io: LadderIo, standing: Ladder): Promise<Ladder> =>
  (ANSWER_ACTS[answer] ?? acting((each, n) => each.answered.fixer(n, answer)))(pr.gh.number, io, standing)

const takeAnswer = async (pr: PullRequest, standing: Ladder, io: LadderIo): Promise<Ladder> => {
  const asked = standing.asked
  if (asked === null || asked.answer !== null) return standing
  const answer = io.answerOf(asked.id)
  if (answer === null) return standing
  const recorded: Ladder = { ...standing, asked: { ...asked, answer } }
  try { return await answerWith(pr, answer, io, recorded) }
  catch (error) {
    io.warn(`[prs] #${pr.gh.number}: Brian's answer “${answer}” could not run: ${error instanceof Error ? error.message : String(error)}`)
    return recorded
  }
}

type RungAct = (pr: PullRequest, progress: Progress, io: LadderIo) => Promise<LadderAsk | null>
const doing = (act: (io: LadderIo, pr: PullRequest) => Promise<unknown>): RungAct => async (pr, _progress, io) => {
  await act(io, pr)
  return null
}
const RUNG_ACTS: Readonly<Record<Rung, RungAct>> = {
  retry: doing((io, pr) => io.retry(pr.gh.number, retryableLaneOf(pr) ?? "fix")),
  "self-review": doing((io, pr) => io.selfReview(pr.gh.number)),
  "mark-ready": doing((io, pr) => io.markReady(pr)),
  "skip-bot": doing((io, pr) => io.skipBot(pr.gh.number)),
  "start-fixer": doing((io, pr) => io.startFixer(pr.gh.number)),
  "reclaim-lease": doing(async () => undefined),
  "fresh-checkout": doing(async () => undefined),
  "clear-promotion": doing(async () => undefined),
  ask: async (pr, progress, io) => {
    const raised = await io.ask(askOf(pr, progress, io.now(), io.describe))
    return raised === null ? null : { id: raised.id, head: pr.gh.head, at: io.now(), why: progress.reason, answer: null }
  },
}

const QUIET: ReadonlySet<Progress["kind"]> = new Set(["waiting", "stalled"])

/** One pass of the unblock ladder over one PR: remember when it went quiet and stalled, then, once stalled a whole pass, take the next rung. */
export const climbOne = async (pr: PullRequest, me: string, io: LadderIo): Promise<void> => {
  const now = io.now()
  const before = pr.climb.ladder
  const atHead: Ladder = before.head === pr.gh.head ? before : { ...NO_LADDER, head: pr.gh.head, parkedUntil: before.parkedUntil, asked: before.asked }
  const answered = await takeAnswer(pr, atHead, io)
  const subject: PullRequest = { ...pr, climb: { ...pr.climb, ladder: answered } }
  const progress = progressOf(subject, me, now)
  const wasStalled = answered.stalledSince !== null
  const stood: Ladder = {
    ...answered,
    quietSince: QUIET.has(progress.kind) ? answered.quietSince ?? now : null,
    stalledSince: progress.kind === "stalled" ? answered.stalledSince ?? now : null,
  }
  const step = wasStalled && progress.kind === "stalled" ? stepOf(subject, me, now, progress) : { rung: null, says: "" }
  const rung = step.rung
  if (rung === null) {
    if (JSON.stringify(stood) !== JSON.stringify(before)) await io.save(pr.gh.number, stood)
    return
  }
  let asked: LadderAsk | null = null
  try { asked = await RUNG_ACTS[rung](subject, progress, io) }
  catch (error) { io.warn(`[prs] #${pr.gh.number}: the ladder's ${rung} failed: ${error instanceof Error ? error.message : String(error)}`) }
  if (rung === "ask" && asked === null) {
    await io.save(pr.gh.number, stood)
    return
  }
  await io.save(pr.gh.number, { ...stood, tried: [...stood.tried, { rung, at: now }], asked: asked ?? stood.asked })
}

/** The ladder's pass over every open PR of Brian's. */
export const climb = async (prs: readonly PullRequest[], me: string, io: LadderIo): Promise<void> => {
  for (const pr of prs.filter((each) => isClimbable(each, me))) await climbOne(pr, me, io)
}

/** How long a PR has stood stalled, in words: "stalled 3h". */
export const stalledWords = (progress: Progress, now: number): string => {
  const age = progress.since === null ? "" : ageOf(new Date(progress.since).toISOString(), now)
  return age === "" ? "stalled" : `stalled ${age}`
}
