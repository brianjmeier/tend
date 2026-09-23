// store.ts — the lane store over one GitHub query: its read, its budget, the stack tree, and the presses only a PR has. Imports facts, memory, rules, briefs, lanes, view, lib/lanes.

import { quietly } from "./lib/errors"
import { factsOf, mergedFactsOf, PULLS_QUERY, type GitHubFacts, type PullNode } from "./facts"
import { fixBrief, reviewForAuthor } from "./briefs"
import { briefOf, lanes, giveUpComment, routeOf, routeOfLane, settle, stackOrder, startReviewer, startWorker, type Io } from "./lanes"
import type { Handoff } from "./lib/lanes/lane"
import { makeLaneStore, Resting, type Acting, type Source, type StoreState as LaneStoreState } from "./lib/lanes/store"
import { EMPTY_MEMORY, presses, remember, reviewOnDeskOf, sessionsOf, STATE, SWITCHES, type LaneName, type Memory, type Outcome, type PullRequest, type Report, type Review, type Session, type SwitchName } from "./memory"
import { isClaimedByUs, isMine, noteProviderWall } from "./rules"
import { rowOf, type Row } from "./view"

/** A review's word settled: held as a draft, or landed and kept for the desk. */
const isReviewWord = (outcome: Outcome): boolean => outcome.kind === "drafted" || (outcome.kind === "handled" && Boolean(outcome.kept))

// GitHub prices a GraphQL hour per user, and this reader shares it with every worker and with Brian's own laptop: the store spends at most its share, spread evenly over what is left of the hour.
export const BUDGET_SHARE = 0.5
export type Budget = { cost: number; remaining: number; limit: number; resetAt: number }

export class GitHubRateLimited extends Resting { constructor(readonly resetAt: number) { super(resetAt) } }

export type StoreState = LaneStoreState<PullRequest, Review, LaneName, SwitchName, number> & { prs: PullRequest[]; budget: Budget | null }

// The least time between reads: the hour's remaining share spread over the reads it affords; none at all once the share is spent; nothing once the hour has turned and the budget is unknown again.
export const budgetFloorMs = (budget: Budget | null, now: number): number => {
  if (budget === null || budget.cost <= 0 || now >= budget.resetAt) return 0
  const affordable = budget.remaining - budget.limit * (1 - BUDGET_SHARE)
  if (affordable < budget.cost) return Infinity
  return (budget.resetAt - now) / Math.floor(affordable / budget.cost)
}

const owedKey = (gh: GitHubFacts) => [gh.hasConflicts, gh.isCiGreen, gh.hasChangesRequested, gh.dequeuedReason, gh.threads.length].join()
export const fingerprintOf = (prs: PullRequest[]) => prs.map((pr) => `${pr.gh.number}@${pr.gh.head}:${owedKey(pr.gh)}`).join(" ")

const parentOf = (gh: GitHubFacts, all: GitHubFacts[]) =>
  all.find((candidate) => candidate.headRef === gh.baseRef && candidate.author === gh.author && candidate.number !== gh.number)

export const withParents = (facts: GitHubFacts[], memories: Map<number, Memory>): PullRequest[] => {
  const prs: PullRequest[] = facts.map((gh) => ({ gh, memory: memories.get(gh.number) ?? EMPTY_MEMORY, parent: null }))
  const byNumber = new Map(prs.map((pr) => [pr.gh.number, pr]))
  for (const pr of prs) pr.parent = byNumber.get(parentOf(pr.gh, facts)?.number ?? -1) ?? null
  return prs
}

type Page = { rateLimit?: { cost: number; remaining: number; limit: number; resetAt: string }; repository: { pullRequests: { pageInfo: { hasNextPage: boolean; endCursor: string }; nodes: PullNode[] } } }

// A PR's remembered session is woken, not replaced, whichever lane wakes it: the fixer that pushed is the one told to review again.
const wokenWhicheverLane: Handoff<PullRequest, LaneName> = (from, _to, pr) => pr.memory.sessions[from] ?? null

export type Store = ReturnType<typeof makeStore>

export const makeStore = (outer: Io, initial: Partial<StoreState> = {}) => {
  let budget: Budget | null = initial.budget ?? null
  const { prs, budget: _, ...laneInitial } = initial

  // Every change Tend makes on GitHub is stamped at this boundary, so no lane can forget to: the PR's lanes wait for a read that began after it.
  const stamped = (acting: Acting<number>): Io => ({ ...outer, github: { ...outer.github, comment: acting(outer.github.comment), post: acting(outer.github.post), autoMerge: acting(outer.github.autoMerge), setDraft: outer.github.setDraft && acting(outer.github.setDraft) } })

  // The budget a read reports is the whole read's: every page's cost, and the remaining after the last.
  const readAllPages = async (): Promise<GitHubFacts[]> => {
    const who = { me: io.settings.me, reviewBot: io.settings.reviewBot, now: io.now() }
    const variables = { owner: io.settings.owner, name: io.settings.repo, me: io.settings.me, bot: io.settings.reviewBot }
    const nodes: PullNode[] = []
    let read: Budget | null = null
    let after: string | null = null
    do {
      const page = (await io.github.graphql(PULLS_QUERY, { ...variables, after })) as Page
      nodes.push(...page.repository.pullRequests.nodes)
      const spent: number = read?.cost ?? 0
      if (page.rateLimit !== undefined) read = { ...page.rateLimit, cost: spent + page.rateLimit.cost, resetAt: Date.parse(page.rateLimit.resetAt) }
      after = page.repository.pullRequests.pageInfo.hasNextPage ? page.repository.pullRequests.pageInfo.endCursor : null
    } while (after !== null)
    budget = read
    return nodes.map((node) => factsOf(node, who))
  }

  const source: Source<GitHubFacts, PullRequest, Review, LaneName, number> = {
    read: readAllPages,
    build: withParents,
    keyOf: (pr) => pr.gh.number,
    stampOf: (pr) => pr.gh.head,
    ghost: (number, before, memory) => ({ gh: mergedFactsOf(before?.gh, number), memory, parent: null }),
    fingerprint: fingerprintOf,
    label: (number) => `#${number}`,
    order: stackOrder,
    isListed: (pr) => !pr.gh.isMerged,
  }

  const core = makeLaneStore<GitHubFacts, PullRequest, Review, LaneName, SwitchName, number, Report, Io>({
    io: stamped,
    source,
    lanes,
    switches: SWITCHES,
    state: STATE,
    ledger: { context: "prs", subjectOf: (pr) => ({ id: `#${pr.gh.number}`, url: pr.gh.url, title: pr.gh.title }) },
    settle,
    // Giving up is said where the PR's people look: a review's claim — only someone else's PR is claimed — is a lock other agents honor, so it closes on the PR with the reason rather than decay for a day; and a provider wall pauses new claims for the hour, so one cap does not brick PR after PR.
    onGiveUp: async (pr, lane, outcome, io) => {
      const category = outcome.kind === "failed" ? outcome.error?.category : undefined
      if (category === "budget" || category === "authentication") noteProviderWall(io.now())
      // Best-effort, as every claim withdraw is: a refused close is no reason to lose the tick — the marker decays in a day, the row already says why.
      if (lane === "review" && !pr.gh.isMerged && isClaimedByUs(pr, io.settings.me)) await quietly(io.github.comment(pr.gh.number, giveUpComment(pr, outcome)))
    },
    handoff: wokenWhicheverLane,
    // A self-review never waits for a click: held, it reaches the author or a fixer started with it; landed, it reaches the author where there is one. A refused delivery is said on the row.
    afterSettle: async (n, lane, outcome) => {
      if (!routeOfLane(lane).returnsToAuthor || !isReviewWord(outcome)) return
      try { await deliverReview(n, outcome.kind === "drafted") }
      catch (error) { await core.write(n, { ...core.memoryOf(n), actionError: `Could not send the self-review to a worker: ${error instanceof Error ? error.message : String(error)}` }) }
    },
    pace: {
      floorMs: (now) => budgetFloorMs(budget, now),
      restingUntil: (now) => (budgetFloorMs(budget, now) === Infinity ? budget!.resetAt : null),
      // The reset GitHub named on the last read outranks a guessed rest.
      restAfter: (resting) => Math.max(resting.until, budget?.resetAt ?? 0),
    },
  }, { ...laneInitial, ...(prs === undefined ? {} : { subjects: prs }) })
  const io = core.io

  const read = (): StoreState => {
    const state = core.read()
    return { ...state, prs: state.subjects, budget }
  }
  const rows = (): Row[] => {
    const { switches } = core.read()
    const now = io.now()
    return core.listed().map((pr) => rowOf(pr, io.settings.me, switches, now))
  }
  /** The pull request whose memory holds this session, and the lane it is filed under; null when none remembers it. */
  const subjectOfSession = (sessionId: string): { pr: number; lane: LaneName } | null =>
    [...core.read().memories].flatMap(([pr, memory]) => sessionsOf(memory).filter(([, session]) => session.id === sessionId).map(([lane]) => ({ pr, lane })))[0] ?? null

  // The review on the desk — held or landed — goes to the PR's authoring worker; with none, and `startsFixer`, a fixer starts briefed with it and is the author from then on. Nothing reaches GitHub.
  const deliverReview = async (n: number, startsFixer: boolean): Promise<void> => {
    const pr = core.subjectOf(n)
    const memory = core.memoryOf(n)
    const review = reviewOnDeskOf(memory)
    if (pr === undefined || review === null) throw new Error(`#${n} has no review to send`)
    const author = memory.sessions.fix
    if (author !== undefined) return io.workers.send(author, reviewForAuthor(pr, review))
    if (!startsFixer) return
    await core.write(n, remember(memory, await startWorker(pr, "fix", io, fixBrief(pr, io.settings.me, review)), "fix"))
    core.quicken()
  }

  const actions = {
    fix:       (n: number, words: string | null = null) => core.actions.press(n, "fix", words),
    // Review on a draft of mine is its self-review: the press runs it again, past a give-up at this head, handed over or not.
    review:    (n: number, words: string | null = null) => {
      const pr = core.subjectOf(n)
      return core.actions.press(n, pr === undefined ? "review" : routeOf(pr, io.settings.me).lane, words)
    },
    send:      (n: number, words: string) => core.actions.press(n, "fix", words),
    answer:    core.actions.answer,
    mute:      (n: number) => {
      const pr = core.subjectOf(n)
      const mine = pr !== undefined && isMine.holds(pr, io.settings.me)
      return core.actions.mute(n, mine ? "*" : pr?.gh.head ?? "")
    },
    unmute:    core.actions.unmute,
    discard:   core.actions.discard,
    sendReview: (n: number) => deliverReview(n, true),
    stop:      core.actions.stop,
    // Push tells the fixer that held its work to push; it files `pushed` and the row lands.
    push:      (n: number) => core.actions.tell(n, "fix", "Push it."),
    // A draft of a head that moved is never posted: the reviewer looks at the diff since, and the draft waits for its replacement.
    post:      async (n: number) => {
      const pr = core.subjectOf(n)
      const draft = core.memoryOf(n).draft
      if (pr === undefined || draft === null) throw new Error(`#${n} has no draft to post`)
      const route = routeOf(pr, io.settings.me)
      if (!route.isPublic) throw new Error(`#${n}'s review is a self-review; it stays inside Tend and is never posted`)
      if (draft.head !== pr.gh.head) return core.write(n, remember(pr.memory, await startReviewer(route, pr, io, briefOf(route, pr, io.settings.me), wokenWhicheverLane), route.lane))
      await route.land(pr, draft, io)
      await core.write(n, presses.postDone(core.memoryOf(n), draft.head, route.lane))
      core.quicken()
    },
    setDraft: async (n: number, draft: boolean) => {
      const pr = core.subjectOf(n)
      if (!pr || !isMine.holds(pr, io.settings.me)) throw new Error("Only your pull requests can be changed between draft and ready here.")
      if (!io.github.setDraft) throw new Error("Changing draft status is unavailable. Refresh and try again.")
      await io.github.setDraft(n, draft)
      core.amend(n, (item) => ({ ...item, gh: { ...item.gh, isDraft: draft } }))
      core.quicken()
    },
    autoMerge: async (n: number, on: boolean) => { await io.github.autoMerge(n, on); core.quicken() },
    // A Worker that opened the PR hands its session over: the PR is watched from that session on.
    adopt:     (n: number, session: Session) => core.actions.adopt(n, "fix", session),
    refuse:    core.actions.refuse,
    setSwitch: core.actions.setSwitch,
  }

  return { read, rows, listed: core.listed, load: core.load, refresh: core.refresh, quicken: core.quicken, tick: core.tick, isRefreshDue: core.isRefreshDue, restingUntil: core.restingUntil, subjectOfSession, actions }
}
