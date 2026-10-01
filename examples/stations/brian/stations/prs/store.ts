// store.ts — the lane store over one GitHub query: its read, its budget, the stack tree, the lands Brian asked for, and the presses only a PR has. Imports facts, memory, rules, briefs, lanes, view, landing, published, lib/lanes, lib/pr-items.

import { messageOf, quietly } from "./lib/errors"
import { closedFactsOf, factsOf, mergedFactsOf, PULLS_QUERY, type ClosedFacts, type ClosedNode, type GitHubFacts, type PullNode } from "./facts"
import { fixBrief, reviewForAuthor } from "./briefs"
import { briefOf, lanes, giveUpComment, routeOf, routeOfLane, settle, stackOrder, startReviewer, startWorker, type Io } from "./lanes"
import type { Handoff } from "./lib/lanes/lane"
import { makeLaneStore, Resting, type Acting, type Source, type StoreState as LaneStoreState } from "./lib/lanes/store"
import { EMPTY_MEMORY, presses, remember, reviewOnDeskOf, sessionsOf, STATE, SWITCHES, type LaneName, type Memory, type Outcome, type PullRequest, type Report, type Review, type Session, type SwitchName } from "./memory"
import { isClaimedByUs, isMine, noteProviderWall } from "./rules"
import { rowOf, type Row } from "./view"
import { endedWordsOf, endOf, intakeOf, landsText, mergedRowOf, publishedOf, readLands, selfArmedOf, standingsOf, wordsOf, type Disarm, type LandEnd, type LandIntent, type Standing } from "./landing"
import type { PrLand, PrSession } from "./lib/pr-items"
import { sessionsPublishedOf, type ClosedItem } from "./published"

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

const owedKey = (gh: GitHubFacts) => [gh.hasConflicts, gh.isCiGreen, gh.hasChangesRequested, gh.dequeuedReason, gh.threads.length, gh.isDraft, gh.baseRef, gh.promoteFrom].join()
export const fingerprintOf = (prs: PullRequest[]) => prs.map((pr) => `${pr.gh.number}@${pr.gh.head}:${owedKey(pr.gh)}`).join(" ")

const parentOf = (gh: GitHubFacts, all: GitHubFacts[]) => {
  // `main` names the repository's root branch, even if another open PR
  // happens to propose merging a branch with that name into a release.
  if (gh.baseRef === "main") return undefined
  // A base branch is in this repository. The parent's author can differ from
  // the child's; a same-named branch in a fork cannot be that base.
  const matches = all.filter((candidate) => candidate.headRef === gh.baseRef && !candidate.isCrossRepository && candidate.number !== gh.number)
  return matches.length === 1 ? matches[0] : undefined
}

export const withParents = (facts: GitHubFacts[], memories: Map<number, Memory>): PullRequest[] => {
  const prs: PullRequest[] = facts.map((gh) => ({ gh, memory: memories.get(gh.number) ?? EMPTY_MEMORY, parent: null }))
  const byNumber = new Map(prs.map((pr) => [pr.gh.number, pr]))
  for (const pr of prs) pr.parent = byNumber.get(parentOf(pr.gh, facts)?.number ?? -1) ?? null
  // GitHub can have reciprocal bases, especially across authors. A parent
  // graph must be a forest before lane ordering or the page walks it. Drop
  // the highest-numbered link in each cycle so feed order cannot choose it.
  const settled = new Set<number>()
  for (const pr of prs) {
    const trail: PullRequest[] = []
    const at = new Map<number, number>()
    let cursor: PullRequest | null = pr
    while (cursor !== null && !settled.has(cursor.gh.number)) {
      const first = at.get(cursor.gh.number)
      if (first !== undefined) {
        const cycle = trail.slice(first)
        const cut = cycle.reduce((highest, node) => node.gh.number > highest.gh.number ? node : highest)
        cut.parent = null
        break
      }
      at.set(cursor.gh.number, trail.length)
      trail.push(cursor)
      cursor = cursor.parent
    }
    for (const node of trail) settled.add(node.gh.number)
  }
  return prs
}

type Page = { rateLimit?: { cost: number; remaining: number; limit: number; resetAt: string }; repository: { closed?: { nodes: ClosedNode[] }; pullRequests: { pageInfo: { hasNextPage: boolean; endCursor: string }; nodes: PullNode[] } } }
/* A PR closed without merging is published this long after it closed (answer 12, 2026-10-01). */
export const CLOSED_KEPT_MS = 7 * 24 * 60 * 60_000
type ParentPage = { rateLimit?: Page["rateLimit"]; repository: { pullRequest: { merged: boolean; baseRefName: string; headRefName: string; isCrossRepository: boolean } | null } }
const PARENT_QUERY = `query($owner: String!, $name: String!, $number: Int!) {
  rateLimit { cost remaining limit resetAt }
  repository(owner: $owner, name: $name) {
    pullRequest(number: $number) { merged baseRefName headRefName isCrossRepository }
  }
}`
/** A child stacked on a PR into main, watched so it is rebased onto main once that parent merged — draft or not (round-2 ruling 2); `head` is the child's head when the merge was seen, and a head that moved since, off draft, is the rebase done. */
type StackWatch = { parent: number; branch: string; merged: boolean; head?: string }
const stackWatchPath = (statePath: string) => `${statePath}.stacks.json`
const stackWatchText = (watches: Map<number, StackWatch>) => JSON.stringify({ version: 1, watches: Object.fromEntries(watches) })
const landPath = (statePath: string) => `${statePath}.lands.json`
type PushApproval = { heldHead: string; baseRef: string; sessionId: string }
const pushApprovalPath = (statePath: string) => `${statePath}.push-approvals.json`
const pushApprovalText = (approvals: Map<number, PushApproval>) => JSON.stringify({ version: 1, approvals: Object.fromEntries(approvals) })
const readPushApprovals = (text: string | null): Map<number, PushApproval> => {
  if (text === null) return new Map()
  const value = JSON.parse(text) as { version?: number; approvals?: Record<string, PushApproval> }
  if (value.version !== 1 || value.approvals === undefined || typeof value.approvals !== "object" || Array.isArray(value.approvals)) throw new Error("Invalid PR push approval file.")
  const approvals = new Map<number, PushApproval>()
  for (const [key, approval] of Object.entries(value.approvals)) {
    const pr = Number(key)
    if (!Number.isSafeInteger(pr) || pr <= 0 || !/^[a-f0-9]{40}$/.test(approval?.heldHead) || typeof approval.baseRef !== "string" || approval.baseRef === "" || typeof approval.sessionId !== "string" || approval.sessionId === "") throw new Error("Invalid PR push approval file.")
    approvals.set(pr, approval)
  }
  return approvals
}
/* Ruling 2026-09-30: a PR he closed through Close keeps its workers' clones, for he may reopen it. `closing`: the PRs he closed here, and whether a read has yet seen each closed — only one seen closed and then listed open again was reopened, so a read that lags the close is no reopen; `kept`: the sessions whose clones the sweep of retired clones leaves on disk, under their PR. A PR closed elsewhere, or merged, goes with its clones as before. */
type Closing = { pr: number; isSeenClosed: boolean }
type Kept = { pr: number; session: string }
type ClosedHere = { closing: Closing[]; kept: Kept[] }
const NOTHING_CLOSED_HERE: ClosedHere = { closing: [], kept: [] }
const closedHerePath = (statePath: string) => `${statePath}.closed-here.json`
const closedHereText = (closedHere: ClosedHere) => JSON.stringify({ version: 1, ...closedHere })
const isPrNumber = (value: unknown): boolean => Number.isSafeInteger(value) && (value as number) > 0
const isClosing = (value: Closing): boolean => isPrNumber(value?.pr) && typeof value.isSeenClosed === "boolean"
const isKept = (value: Kept): boolean => isPrNumber(value?.pr) && typeof value.session === "string" && value.session !== ""
const readClosedHere = (text: string | null): ClosedHere => {
  if (text === null) return NOTHING_CLOSED_HERE
  const value = JSON.parse(text) as { version?: number } & Partial<ClosedHere>
  if (value.version !== 1 || !Array.isArray(value.closing) || !value.closing.every(isClosing) || !Array.isArray(value.kept) || !value.kept.every(isKept)) throw new Error("Invalid PR closed-here file.")
  return { closing: value.closing, kept: value.kept }
}
/** What a read that lists `open` says of the PRs closed here: one listed open after a read saw it closed was reopened, and is closed-here no more; a kept clone stays spared while its PR is closed here or open, and goes to the sweep once it has left the list some other way. */
const closedHereAfterRead = (standing: ClosedHere, open: ReadonlySet<number>): ClosedHere => {
  const closing = standing.closing.flatMap((each): Closing[] => {
    if (!open.has(each.pr)) return [{ pr: each.pr, isSeenClosed: true }]
    return each.isSeenClosed ? [] : [each]
  })
  const isStillSpared = (kept: Kept) => open.has(kept.pr) || closing.some((each) => each.pr === kept.pr)
  return { closing, kept: standing.kept.filter(isStillSpared) }
}
const readStackWatches = (text: string | null): Map<number, StackWatch> => {
  if (text === null) return new Map()
  const value = JSON.parse(text) as { version?: number; watches?: Record<string, StackWatch> }
  if (value.version !== 1 || value.watches === undefined || typeof value.watches !== "object" || Array.isArray(value.watches)) throw new Error("Invalid PR stack watch file.")
  const watches = new Map<number, StackWatch>()
  for (const [key, watch] of Object.entries(value.watches)) {
    const child = Number(key)
    if (!Number.isSafeInteger(child) || child <= 0 || !Number.isSafeInteger(watch?.parent) || watch.parent <= 0 || typeof watch.branch !== "string" || watch.branch === "" || typeof watch.merged !== "boolean" || !(watch.head === undefined || typeof watch.head === "string")) throw new Error("Invalid PR stack watch file.")
    watches.set(child, watch)
  }
  return watches
}

type Side = "author" | "reviewer"
/** The two conversations a PR keeps for its life: the author's writes and fixes it; the reviewer's reviews it and never saw the author's reasoning (WC-05). The other lanes have no worker. */
const SIDE_OF_LANE: Record<LaneName, Side | null> = { fix: "author", review: "reviewer", "self-review": "reviewer", nudge: null, "held-reply": null, cleanup: null }
// A PR's remembered conversation is woken, not replaced, by any lane on its side — never by the other side's.
const wokenOnItsSide: Handoff<PullRequest, LaneName> = (from, to, pr) => {
  const side = SIDE_OF_LANE[from]
  if (side === null || side !== SIDE_OF_LANE[to]) return null
  return pr.memory.sessions[from] ?? null
}

export type Store = ReturnType<typeof makeStore>

export const makeStore = (outer: Io, initial: Partial<StoreState> = {}) => {
  let budget: Budget | null = initial.budget ?? null
  let stackWatches = new Map<number, StackWatch>()
  let pushApprovals = new Map<number, PushApproval>()
  let approvalTail: Promise<unknown> = Promise.resolve()
  let lands = new Map<number, LandIntent>()
  let closed: ClosedFacts[] = []
  let closedHere = NOTHING_CLOSED_HERE
  let closedHereTail: Promise<unknown> = Promise.resolve()
  let landTail: Promise<unknown> = Promise.resolve()
  const { prs, budget: _, ...laneInitial } = initial

  const changeApproval = (edit: (approvals: Map<number, PushApproval>) => void): Promise<void> => {
    const task = approvalTail.then(async () => {
      const next = new Map(pushApprovals)
      edit(next)
      await io.file.write(pushApprovalPath(io.settings.statePath), pushApprovalText(next))
      pushApprovals = next
    })
    approvalTail = task.catch(() => {})
    return task
  }

  const changeClosedHere = (edit: (standing: ClosedHere) => ClosedHere): Promise<void> => {
    const task = closedHereTail.then(async () => {
      const next = edit(closedHere)
      await outer.file.write(closedHerePath(outer.settings.statePath), closedHereText(next))
      closedHere = next
    })
    closedHereTail = task.catch(() => {})
    return task
  }
  /* A worker on a PR he closed here is archived, its clone kept, and the sweep told to leave it; any other leaves with its clone. */
  const retire = async (session: Session): Promise<void> => {
    const subject = subjectOfSession(session.id)
    if (subject === null || !closedHere.closing.some((each) => each.pr === subject.pr)) return outer.workers.retire(session)
    await changeClosedHere((standing) => ({ ...standing, kept: [...standing.kept.filter((each) => each.session !== session.id), { pr: subject.pr, session: session.id }] }))
    await outer.workers.stop(session)
  }

  // Every change Tend makes on GitHub is stamped at this boundary, so no lane can forget to: the PR's lanes wait for a read that began after it.
  const stamped = (acting: Acting<number>): Io => ({ ...outer, github: { ...outer.github, comment: acting(outer.github.comment), post: acting(outer.github.post), autoMerge: acting(outer.github.autoMerge), setDraft: outer.github.setDraft && acting(outer.github.setDraft), close: outer.github.close && acting(outer.github.close) }, workers: { ...outer.workers, retire } })

  // The budget a read reports is the whole read's: every page's cost, and the remaining after the last.
  const readAllPages = async (): Promise<GitHubFacts[]> => {
    const who = { me: io.settings.me, reviewBot: io.settings.reviewBot, now: io.now() }
    const variables = { owner: io.settings.owner, name: io.settings.repo, me: io.settings.me, bot: io.settings.reviewBot }
    const nodes: PullNode[] = []
    const closedNodes: ClosedNode[] = []
    let read: Budget | null = null
    let after: string | null = null
    const account = (page: { rateLimit?: Page["rateLimit"] }) => {
      if (page.rateLimit !== undefined) read = { ...page.rateLimit, cost: (read?.cost ?? 0) + page.rateLimit.cost, resetAt: Date.parse(page.rateLimit.resetAt) }
    }
    do {
      const page = (await io.github.graphql(PULLS_QUERY, { ...variables, after, withClosed: after === null })) as Page
      nodes.push(...page.repository.pullRequests.nodes)
      closedNodes.push(...(page.repository.closed?.nodes ?? []))
      account(page)
      after = page.repository.pullRequests.pageInfo.hasNextPage ? page.repository.pullRequests.pageInfo.endCursor : null
    } while (after !== null)
    const facts = nodes.map((node) => factsOf(node, who))
    const listedOpen = new Set(facts.map((gh) => gh.number))
    if (closedHereText(closedHereAfterRead(closedHere, listedOpen)) !== closedHereText(closedHere)) await changeClosedHere((standing) => closedHereAfterRead(standing, listedOpen))
    const parentMerged = async (watch: StackWatch): Promise<boolean> => {
      const page = (await io.github.graphql(PARENT_QUERY, { owner: io.settings.owner, name: io.settings.repo, number: watch.parent })) as ParentPage
      account(page)
      const parent = page.repository.pullRequest
      return parent?.merged === true && parent.baseRefName === "main" && parent.headRefName === watch.branch && !parent.isCrossRepository
    }
    const byNumber = new Map(facts.map((gh) => [gh.number, gh]))
    const nextWatches = new Map(stackWatches)
    const isRebased = (child: GitHubFacts, watch: StackWatch) => watch.merged && !child.isDraft && watch.head !== undefined && child.head !== watch.head
    for (const [childNumber, watch] of nextWatches) {
      const child = byNumber.get(childNumber)
      if (child === undefined || isRebased(child, watch)) { nextWatches.delete(childNumber); continue }
      const parent = byNumber.get(watch.parent)
      if (parent !== undefined) {
        if (parent.headRef !== watch.branch || parent.baseRef !== "main" || child.baseRef !== watch.branch) nextWatches.delete(childNumber)
      } else if (child.baseRef === "main") {
        if (watch.merged || await parentMerged(watch)) {
          child.promoteFrom = watch.parent
          nextWatches.set(childNumber, { ...watch, merged: true, head: watch.head ?? child.head })
        }
        else nextWatches.delete(childNumber)
      } else if (child.baseRef !== watch.branch) nextWatches.delete(childNumber)
    }
    for (const gh of facts) {
      const parent = parentOf(gh, facts)
      if (parent?.baseRef === "main") nextWatches.set(gh.number, { parent: parent.number, branch: parent.headRef, merged: false })
    }
    if (stackWatchText(nextWatches) !== stackWatchText(stackWatches)) await io.file.write(stackWatchPath(io.settings.statePath), stackWatchText(nextWatches))
    stackWatches = nextWatches
    budget = read
    closed = closedNodes.map(closedFactsOf).filter((gh) => gh.closedAt >= who.now - CLOSED_KEPT_MS)
    return facts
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
    ledger: { station: "prs", subjectOf: (pr) => ({ id: `#${pr.gh.number}`, url: pr.gh.url, title: pr.gh.title }) },
    settle: async (pr, report, filed, io) => {
      if (pr.gh.isAdr && report.kind === "pushed") {
        const approval = pushApprovals.get(pr.gh.number)
        const held = pr.memory.landing
        if (filed.lane !== "fix" || approval?.sessionId !== filed.session.id || approval?.heldHead !== held?.stamp || approval?.baseRef !== pr.gh.baseRef || held.by !== "fix" || held.land !== false)
          return { kind: "question", session: { ...filed.session, running: false }, question: "Worker reported a push without your Push approval. Inspect the branch and GitHub diff manually before continuing." }
        let current: Awaited<ReturnType<typeof io.github.head>>
        try { current = await io.github.head(pr.gh.number) }
        catch {
          return { kind: "question", session: { ...filed.session, running: false }, question: "Tend could not verify the ADR push against GitHub. Inspect the branch and GitHub diff manually before continuing." }
        }
        if (current.head !== report.head || current.baseRef !== approval.baseRef) {
          await changeApproval((approvals) => { approvals.delete(pr.gh.number) })
          return { kind: "question", session: { ...filed.session, running: false }, question: "The ADR push does not match GitHub's current head and base. Inspect the branch and GitHub diff manually before continuing." }
        }
        await changeApproval((approvals) => { approvals.delete(pr.gh.number) })
      } else if (pr.gh.isAdr && filed.lane === "fix" && pushApprovals.has(pr.gh.number)) {
        // A later report replaces the proposed fix; the old approval cannot
        // authorize a different local commit in the same worker.
        await changeApproval((approvals) => { approvals.delete(pr.gh.number) })
      }
      return settle(pr, report, filed, io)
    },
    // Giving up is said where the PR's people look: a review's claim — only someone else's PR is claimed — is a lock other agents honor, so it closes on the PR with the reason rather than decay for a day; and a provider wall pauses new claims for the hour, so one cap does not brick PR after PR.
    onGiveUp: async (pr, lane, outcome, io) => {
      const category = outcome.kind === "failed" ? outcome.error?.category : undefined
      if (category === "budget" || category === "authentication") noteProviderWall(io.now())
      // Best-effort, as every claim withdraw is: a refused close is no reason to lose the tick — the marker decays in a day, the row already says why.
      if (lane === "review" && !pr.gh.isMerged && isClaimedByUs(pr, io.settings.me)) await quietly(io.github.comment(pr.gh.number, giveUpComment(pr, outcome)))
    },
    handoff: wokenOnItsSide,
    keepsConversations: true,
    // A self-review reaches its author. A direct-stack draft becomes ready
    // only while GitHub still shows exactly the pushed head on main.
    afterSettle: async (n, lane, outcome) => {
      if (lane === "fix" && outcome.kind === "handled" && outcome.acted === true && core.subjectOf(n)?.gh.promoteFrom != null) {
        try {
          const before = await io.github.head(n)
          if (before.head !== outcome.stamp || before.baseRef !== "main") throw new Error("GitHub no longer shows the pushed head on main")
          let undraftError: unknown = null
          if (before.isDraft) {
            if (io.github.setDraft === undefined) throw new Error("Changing draft status is unavailable")
            // A transport error can arrive after GitHub accepted the write.
            // Its result is uncertain until the next point read.
            try { await io.github.setDraft(n, false) }
            catch (error) { undraftError = error }
          }
          let after: Awaited<ReturnType<typeof io.github.head>>
          try { after = await io.github.head(n) }
          catch (error) {
            if (before.isDraft) {
              try { await io.github.setDraft!(n, true) }
              catch (restore) { throw new AggregateError([error, restore], "Could not verify or restore the draft after marking it ready.") }
            }
            throw error
          }
          if (after.head !== outcome.stamp || after.baseRef !== "main" || after.isDraft) {
            if (before.isDraft && !after.isDraft) await io.github.setDraft!(n, true)
            if (undraftError !== null && after.head === outcome.stamp && after.baseRef === "main" && after.isDraft) throw undraftError
            throw new Error("GitHub changed the head, base or draft status while marking it ready")
          }
          core.amend(n, (item) => ({ ...item, gh: { ...item.gh, isDraft: false, promoteFrom: null } }))
          core.quicken()
        } catch (error) {
          await core.write(n, { ...core.memoryOf(n), actionError: `The rebase was pushed, but #${n} was not marked ready: ${error instanceof Error ? error.message : String(error)}. Check the branch before marking it ready.` })
          core.quicken()
        }
      }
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

  // One land change at a time: a Cancel land never races the tick that would arm the next PR.
  const landing = <T,>(change: () => Promise<T>): Promise<T> => {
    const task = landTail.then(change)
    landTail = task.catch(() => {})
    return task
  }
  const saveLands = async (next: Map<number, LandIntent>) => {
    if (landsText(next) !== landsText(lands)) await io.file.write(landPath(io.settings.statePath), landsText(next))
    lands = next
  }
  const openPr = (n: number) => core.listed().find((pr) => pr.gh.number === n)
  const prsOf = (intent: LandIntent) => intent.members.map((member) => member.pr)
  const holds = (n: number) => (intent: LandIntent) => prsOf(intent).includes(n)
  const standingWith = (n: number) => [...lands.values()].find((intent) => intent.end === null && holds(n)(intent))
  const endedWith = (n: number) => [...lands.values()].find((intent) => intent.end !== null && holds(n)(intent))
  const isMergedOnGitHub = async (n: number): Promise<boolean> => {
    const page = (await io.github.graphql(PARENT_QUERY, { owner: io.settings.owner, name: io.settings.repo, number: n })) as ParentPage
    return page.repository.pullRequest?.merged === true
  }
  // Each step is the land's own act on one PR; a refusal holds the land there with GitHub's or the lane's words, never retried behind Brian's back.
  const STEPS: Record<NonNullable<Standing["step"]>, (intent: LandIntent, n: number) => Promise<LandIntent>> = {
    check: async (intent, n) => {
      try {
        return (await isMergedOnGitHub(n)) ? { ...intent, merged: [...intent.merged, n] } : { ...intent, closed: [...intent.closed, n] }
      } catch { return intent }
    },
    rebase: async (intent, n) => {
      try {
        await core.actions.press(n, "fix")
        return { ...intent, rebasing: [...intent.rebasing, n] }
      } catch (error) { return { ...intent, refused: [...intent.refused, { pr: n, why: messageOf(error) }] } }
    },
    arm: async (intent, n) => {
      try {
        await io.github.autoMerge(n, true)
        return { ...intent, armed: [...intent.armed, { pr: n, at: io.now() }] }
      } catch (error) { return { ...intent, refused: [...intent.refused, { pr: n, why: `GitHub refused auto merge: ${messageOf(error)}` }] } }
    },
  }
  /* A PR's title and lane sessions as last read open: the ones a merged PR keeps. */
  const freshened = (intent: LandIntent): LandIntent => ({
    ...intent,
    members: intent.members.map((member) => {
      const pr = openPr(member.pr)
      return pr === undefined ? member : { ...member, title: pr.gh.title, url: pr.gh.url, sessions: sessionsPublishedOf(pr.memory) }
    }),
  })
  const ended = (intent: LandIntent, end: LandEnd): LandIntent => ({ ...intent, end: { ...end, at: io.now() } })
  /* Answer 10 (2026-10-01): a land that cannot go on takes back the auto merge it turned on, so nothing it armed merges after it stopped; auto merge it did not turn on is not its to touch. */
  const disarmed = async (intent: LandIntent): Promise<Disarm> => {
    const disarm: Required<Disarm> = { disarmed: [], stillArmed: [] }
    for (const pr of selfArmedOf(intent, openPr, io.settings.me)) {
      try {
        await io.github.autoMerge(pr, false)
        disarm.disarmed.push(pr)
      } catch (error) { disarm.stillArmed.push({ pr, why: messageOf(error) }) }
    }
    return disarm
  }
  const finished = async (intent: LandIntent, end: LandEnd): Promise<LandIntent> =>
    ended(intent, end.state === "Held" ? { ...end, ...(await disarmed(intent)) } : end)
  // Bottom first, each PR read again after the one below moved: a root found merged lets its child's rebase be pressed on the same pass. The land ends by itself on the pass that finds it landed or held.
  const advance = async (intent: LandIntent): Promise<LandIntent> => {
    let moved = freshened(intent)
    for (const [index] of intent.members.entries()) {
      const standing = standingsOf(moved, openPr, io.settings.me)[index]!
      if (standing.step !== null) moved = await STEPS[standing.step](moved, standing.pr)
    }
    const end = endOf(moved, standingsOf(moved, openPr, io.settings.me))
    return end === null ? moved : finished(moved, end)
  }
  /** Every land that stands one step on: a PR whose parent merged and whose rebase is done has its auto merge turned on; a land whose PRs all merged ends Landed, one that cannot go on ends Held. An ended land stays as it ended until Brian clears it. */
  const advanceLands = () => landing(async () => {
    const next = new Map<number, LandIntent>()
    for (const [root, intent] of lands) next.set(root, intent.end === null ? await advance(intent) : intent)
    await saveLands(next)
  })
  const wordsOfLand = (intent: LandIntent): Map<number, string> => (intent.end === null ? wordsOf(standingsOf(intent, openPr, io.settings.me)) : endedWordsOf(intent))
  /** The land's words on each PR it holds, with the land they come from. */
  const landWords = (): Map<number, { intent: LandIntent; reason: string }> =>
    new Map([...lands.values()].flatMap((intent) => [...wordsOfLand(intent)].map(([n, reason]) => [n, { intent, reason }] as const)))
  const landOfRow = (n: number, word: { intent: LandIntent; reason: string } | undefined): Row["land"] =>
    word === undefined ? null : { root: word.intent.root, reason: word.reason, isMerged: word.intent.merged.includes(n), hasEnded: word.intent.end !== null }
  /** The lane sessions each land kept of the PRs it holds, as they stood when last read open. */
  const landSessions = (): Map<number, PrSession[]> =>
    new Map([...lands.values()].flatMap((intent) => intent.members.flatMap((member) => (member.sessions === undefined ? [] : [[member.pr, member.sessions] as const]))))
  /** Each PR closed without merging lately, with the lane sessions PRs still remembers on it and the land's words where a land held it. */
  const closedPublished = (): ClosedItem[] => {
    const words = landWords()
    return closed.map((gh) => ({ gh, isMine: gh.author === io.settings.me, sessions: sessionsPublishedOf(core.memoryOf(gh.number)), landing: words.get(gh.number)?.reason ?? null }))
  }
  /** Each land PRs keeps, as it publishes it. */
  const landsPublished = (): PrLand[] => [...lands.values()].map((intent) => publishedOf(intent, standingsOf(intent, openPr, io.settings.me)))

  const read = (): StoreState => {
    const state = core.read()
    return { ...state, prs: state.subjects, budget }
  }
  const rows = (): Row[] => {
    const { switches } = core.read()
    const now = io.now()
    const words = landWords()
    const open = core.listed().map((pr) => ({ ...rowOf(pr, io.settings.me, switches, now), land: landOfRow(pr.gh.number, words.get(pr.gh.number)) }))
    const listed = new Set(open.map((row) => row.number))
    const merged = [...lands.values()].flatMap((intent) => intent.members
      .filter((member) => intent.merged.includes(member.pr) && !listed.has(member.pr))
      .map((member) => mergedRowOf(member, io.settings.me, landOfRow(member.pr, words.get(member.pr))!)))
    return [...open, ...merged]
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
    if (author !== undefined) return io.workers.send(author, reviewForAuthor(pr, review), ["review"])
    if (!startsFixer) return
    await core.write(n, remember(memory, await startWorker(pr, "fix", io, fixBrief(pr, io.settings.me, review)), "fix"))
    core.quicken()
  }

  const actions = {
    fix:       (n: number, words: string | null = null, caller: "user" | "agent" = "user") => {
      const pr = core.subjectOf(n)
      if (caller === "agent" && pr?.gh.isAdr) {
        if (pr.memory.landing?.by === "fix" && pr.memory.landing.land === false)
          throw new Error("The ADR fix is held for a person; only the person's Push can release it.")
        if (words !== null) throw new Error("Only a person may instruct an ADR fixer; an agent may request a proposal without words.")
      }
      return core.actions.press(n, "fix", words)
    },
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
    push:      async (n: number, caller: "user" | "agent" = "user") => {
      if (caller !== "user") throw new Error("Only a person can approve pushing a held fix.")
      const pr = core.subjectOf(n)
      if (pr?.gh.isAdr) {
        const held = pr.memory.landing
        const session = pr.memory.sessions.fix
        if (held?.by !== "fix" || held.land !== false || held.stamp !== pr.gh.head || session === undefined || pr.memory.question !== null)
          throw new Error(`PR #${n} has no current ADR fix awaiting your Push approval.`)
        const current = await io.github.head(n)
        if (current.head !== held.stamp || current.baseRef !== pr.gh.baseRef)
          throw new Error(`PR #${n} moved since the ADR fix was held. Refresh and inspect it before approving Push.`)
        await changeApproval((approvals) => { approvals.set(n, { heldHead: held.stamp, baseRef: pr.gh.baseRef, sessionId: session.id }) })
      }
      await core.actions.tell(n, "fix", "Push it.")
    },
    // A draft of a head that moved is never posted: the reviewer looks at the diff since, and the draft waits for its replacement.
    post:      async (n: number) => {
      const pr = core.subjectOf(n)
      const draft = core.memoryOf(n).draft
      if (pr === undefined || draft === null) throw new Error(`#${n} has no draft to post`)
      const route = routeOf(pr, io.settings.me)
      if (!route.isPublic) throw new Error(`#${n}'s review is a self-review; it stays inside Tend and is never posted`)
      if (draft.head !== pr.gh.head) return core.write(n, remember(pr.memory, await startReviewer(route, pr, io, briefOf(route, pr, io.settings.me), wokenOnItsSide), route.lane))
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
    /** Close: his open PR is closed on GitHub without merging (answer 12); the next read leaves it off the page and publishes it Closed. */
    close: async (n: number) => {
      const pr = core.subjectOf(n)
      if (pr === undefined || pr.gh.isMerged || !isMine.holds(pr, io.settings.me)) throw new Error("Only your pull requests are closed here.")
      if (io.github.close === undefined) throw new Error("Closing a pull request is unavailable. Refresh and try again.")
      await changeClosedHere((standing) => ({ ...standing, closing: [...standing.closing.filter((each) => each.pr !== n), { pr: n, isSeenClosed: false }] }))
      try { await io.github.close(n) }
      catch (error) {
        await changeClosedHere((standing) => ({ ...standing, closing: standing.closing.filter((each) => each.pr !== n) }))
        throw error
      }
      core.quicken()
    },
    /** A land asked by request `id`: one PR, or the stack from it up. Asked again — by the same id, or for a PR a land that stands already holds — it answers that land. */
    land: (id: string, root: number, isStack: boolean) => landing(async (): Promise<number[]> => {
      const standing = [...lands.values()].find((intent) => intent.id === id) ?? standingWith(root)
      if (standing !== undefined) return prsOf(standing)
      const intake = intakeOf(id, root, isStack, core.listed(), io.settings.me, io.now())
      if ("refusal" in intake) throw new Error(intake.refusal)
      await saveLands(new Map([...lands, [root, intake.intent]]))
      return prsOf(intake.intent)
    }),
    /** Cancel land: Brian withdraws a land that stands. Auto merge goes off on every PR of it not yet merged; a land that merged nothing is gone, one that merged a PR ends Cancelled and keeps it listed until cleared. */
    cancelLand: (n: number) => landing(async () => {
      const intent = standingWith(n)
      if (intent === undefined) throw new Error(endedWith(n) === undefined ? `No land stands on #${n}.` : `The land on #${n} already ended; Clear it instead.`)
      const next = new Map(lands)
      if (intent.merged.length === 0) next.delete(intent.root)
      else next.set(intent.root, ended(intent, { state: "Cancelled" }))
      await saveLands(next)
      const isArmed = (pr: number) => intent.armed.some((armed) => armed.pr === pr) || openPr(pr)?.gh.isAutoMergeOn === true
      const unmerged = prsOf(intent).filter((pr) => !intent.merged.includes(pr) && openPr(pr) !== undefined && isArmed(pr))
      const failures: string[] = []
      for (const pr of unmerged) {
        try { await io.github.autoMerge(pr, false) }
        catch (error) { failures.push(`#${pr}: ${messageOf(error)}`) }
      }
      core.quicken()
      if (failures.length > 0) throw new Error(`The land is cancelled, but auto merge is still on for ${failures.join("; ")}.`)
    }),
    /** Clear: an ended land and the merged PRs it kept listed leave the page. */
    clearLand: (n: number) => landing(async () => {
      const intent = endedWith(n)
      if (intent === undefined) throw new Error(standingWith(n) === undefined ? `No land holds #${n}.` : `The land on #${n} still stands; Cancel land first.`)
      const next = new Map(lands)
      next.delete(intent.root)
      await saveLands(next)
    }),
    // A Worker that opened the PR hands its session over: the PR is watched from that session on.
    adopt:     (n: number, session: Session) => core.actions.adopt(n, "fix", session),
    refuse:    core.actions.refuse,
    setSwitch: core.actions.setSwitch,
  }

  const load = async () => {
    stackWatches = readStackWatches(await io.file.read(stackWatchPath(io.settings.statePath)))
    pushApprovals = readPushApprovals(await io.file.read(pushApprovalPath(io.settings.statePath)))
    lands = readLands(await io.file.read(landPath(io.settings.statePath)))
    closedHere = readClosedHere(await io.file.read(closedHerePath(io.settings.statePath)))
    await core.load()
  }
  const tick = async () => {
    await core.tick()
    await advanceLands()
  }
  return { read, rows, lands: landsPublished, landSessions, closed: closedPublished, keptClones: () => new Set(closedHere.kept.map((each) => each.session)), listed: core.listed, load, refresh: core.refresh, quicken: core.quicken, tick, isRefreshDue: core.isRefreshDue, restingUntil: core.restingUntil, subjectOfSession, actions }
}
