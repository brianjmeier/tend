
import { quietly } from "./lib/errors"
import { builtTicketsOf, NO_PROJECTS, projectIndexOf, type Project, type ProjectIndex, type TicketKey } from "./lib/inbox"
import { projectsOf as projectsNamedBy } from "./page"
import { factsOf, mergedFactsOf, PULLS_QUERY, reviewBotLoginOf, type GitHubFacts, type PullNode } from "./facts"
import { escalationWords, guidedBrief, reviewForAuthor, selfFixWords } from "./briefs"
import { briefOf, lanes, giveUpComment, routeOf, routeOfLane, settle, stackOrder, startReviewer, startWorker, type Io } from "./lanes"
import { fresh, saidOf, type CallerKind, type Handoff } from "./lib/lanes/lane"
import { makeLaneStore, Resting, type Acting, type Filed, type Source, type StoreState as LaneStoreState } from "./lib/lanes/store"
import { currentSession, EMPTY_MEMORY, isHeldAt, isOptionPress, presses, remember, reviewOnDeskOf, sessionsOf, STATE, SWITCHES, type HeldFor, type LaneName, type Memory, type Outcome, type PullRequest, type Report, type Review, type Session, type Departure, type SwitchName, type OptionPress, type QuestionOption, type Verdict } from "./memory"
import { fixSourceOf, isClaimedByUs, isMine, noteProviderWall } from "./rules"
import { rowOf, type Row } from "./view"

const UNSENT_SELF_REVIEW = "Could not send the self-review to a worker:"

const isReviewWord = (outcome: Outcome): boolean => outcome.kind === "drafted" || (outcome.kind === "handled" && Boolean(outcome.kept))

export const BUDGET_SHARE = 0.5
export type Budget = { cost: number; remaining: number; limit: number; resetAt: number }

export class GitHubRateLimited extends Resting { constructor(readonly resetAt: number) { super(resetAt) } }

export type StoreState = LaneStoreState<PullRequest, Review, LaneName, SwitchName, number, HeldFor> & { prs: PullRequest[]; budget: Budget | null }

export const budgetFloorMs = (budget: Budget | null, now: number): number => {
  if (budget === null || budget.cost <= 0 || now >= budget.resetAt) return 0
  const affordable = budget.remaining - budget.limit * (1 - BUDGET_SHARE)
  if (affordable < budget.cost) return Infinity
  return (budget.resetAt - now) / Math.floor(affordable / budget.cost)
}

const owedKey = (gh: GitHubFacts) => [gh.hasConflicts, gh.isCiGreen, gh.hasChangesRequested, gh.dequeued?.at, gh.reviewFeedback.join(), gh.isDraft, gh.baseRef, gh.promoteFrom].join()
export const fingerprintOf = (prs: PullRequest[]) => prs.map((pr) => `${pr.gh.number}@${pr.gh.head}:${owedKey(pr.gh)}`).join(" ")

const parentOf = (gh: GitHubFacts, all: GitHubFacts[]) => {
  if (gh.baseRef === "main") return undefined
  const matches = all.filter((candidate) => candidate.headRef === gh.baseRef && !candidate.isCrossRepository && candidate.number !== gh.number)
  return matches.length === 1 ? matches[0] : undefined
}

export const withParents = (facts: GitHubFacts[], memories: Map<number, Memory>): PullRequest[] => {
  const prs: PullRequest[] = facts.map((gh) => ({ gh, memory: memories.get(gh.number) ?? EMPTY_MEMORY, parent: null }))
  const byNumber = new Map(prs.map((pr) => [pr.gh.number, pr]))
  for (const pr of prs) pr.parent = byNumber.get(parentOf(pr.gh, facts)?.number ?? -1) ?? null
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

type Page = { rateLimit?: { cost: number; remaining: number; limit: number; resetAt: string }; repository: { pullRequests: { pageInfo: { hasNextPage: boolean; endCursor: string }; nodes: PullNode[] } } }
type ParentPage = { rateLimit?: Page["rateLimit"]; repository: { pullRequest: { merged: boolean; baseRefName: string; headRefName: string; isCrossRepository: boolean } | null } }
const PARENT_QUERY = `query($owner: String!, $name: String!, $number: Int!) {
  rateLimit { cost remaining limit resetAt }
  repository(owner: $owner, name: $name) {
    pullRequest(number: $number) { merged baseRefName headRefName isCrossRepository }
  }
}`
type StackWatch = { parent: number; branch: string; merged: boolean; head?: string }
const stackWatchPath = (statePath: string) => `${statePath}.stacks.json`
const stackWatchText = (watches: Map<number, StackWatch>) => JSON.stringify({ version: 1, watches: Object.fromEntries(watches) })
type PushApproval = { via: "held-fix" | "answer"; heldHead: string; baseRef: string; sessionId: string }
type PreparedPush = { held: string; local: string; sessionId: string }
const preparedPushPath = (statePath: string) => `${statePath}.prepared-pushes.json`
const preparedPushText = (prepared: Map<number, PreparedPush>) => JSON.stringify({ version: 1, prepared: Object.fromEntries(prepared) })
const readPreparedPushes = (text: string | null): Map<number, PreparedPush> => {
  if (text === null) return new Map()
  const value = JSON.parse(text) as { version?: number; prepared?: Record<string, PreparedPush> }
  if (value.version !== 1 || value.prepared === undefined || typeof value.prepared !== "object" || Array.isArray(value.prepared)) throw new Error("Invalid PR prepared push file.")
  const prepared = new Map<number, PreparedPush>()
  for (const [key, push] of Object.entries(value.prepared)) {
    const pr = Number(key)
    if (!Number.isSafeInteger(pr) || pr <= 0 || !/^[a-f0-9]{40}$/.test(push?.held) || !/^[a-f0-9]{40}$/.test(push?.local) || typeof push.sessionId !== "string" || push.sessionId === "") throw new Error("Invalid PR prepared push file.")
    prepared.set(pr, push)
  }
  return prepared
}
const preparedCommitOf = (report: Report): string | null => {
  if (report.kind === "ready") return report.head
  return report.kind === "question" && report.prepared.kind === "commit" ? report.prepared.head : null
}
type GuidedRun = { fixer: Session; cheapId: string; label: string }
const guidedPath = (statePath: string) => `${statePath}.guided.json`
const guidedText = (runs: Map<number, GuidedRun>) => JSON.stringify({ version: 1, runs: Object.fromEntries(runs) })
const readGuided = (text: string | null): Map<number, GuidedRun> => {
  if (text === null) return new Map()
  const value = JSON.parse(text) as { version?: number; runs?: Record<string, GuidedRun> }
  if (value.version !== 1 || value.runs === undefined || typeof value.runs !== "object" || Array.isArray(value.runs)) throw new Error("Invalid PR guided runs file.")
  const runs = new Map<number, GuidedRun>()
  for (const [key, run] of Object.entries(value.runs)) {
    const pr = Number(key)
    if (!Number.isSafeInteger(pr) || pr <= 0 || typeof run?.cheapId !== "string" || typeof run.label !== "string" || typeof run.fixer?.id !== "string") throw new Error("Invalid PR guided runs file.")
    runs.set(pr, run)
  }
  return runs
}
export type Sender = { kind: "person" } | { kind: "fixer"; sessionId: string; reason: string }
const departurePath = (statePath: string) => `${statePath}.to-workers.json`
const departureText = (departures: Map<number, Departure>) => JSON.stringify({ version: 1, departures: Object.fromEntries(departures) })
const readDepartures = (text: string | null): Map<number, Departure> => {
  if (text === null) return new Map()
  const value = JSON.parse(text) as { version?: number; departures?: Record<string, Departure> }
  if (value.version !== 1 || value.departures === undefined || typeof value.departures !== "object" || Array.isArray(value.departures)) throw new Error("Invalid PR departures file.")
  const departures = new Map<number, Departure>()
  for (const [key, departure] of Object.entries(value.departures)) {
    const pr = Number(key)
    if (!Number.isSafeInteger(pr) || pr <= 0 || typeof departure?.sessionId !== "string" || !["person", "fixer"].includes(departure.by) || !(departure.reason === null || typeof departure.reason === "string") || !(departure.leftAt === null || Number.isFinite(departure.leftAt))) throw new Error("Invalid PR departures file.")
    departures.set(pr, departure)
  }
  return departures
}
/** The PR's side of a fixer leaving for Workers: it is the PR's fixer no more, its held fix goes with it, and the
 *  fix lane counts this head handled so nothing wakes or replaces it here. */
const forgetFixer = (memory: Memory, pr: PullRequest): Memory => {
  const { fix: fixer, ...others } = memory.sessions
  const asked = memory.question !== null && fixer !== undefined && currentSession(memory)?.id === fixer.id
  const held = memory.landing?.by === "fix" ? { by: "fix" as const, stamp: memory.landing.stamp } : memory.released
  return { ...memory, sessions: others, question: asked ? null : memory.question, pressed: false, pressedFor: null, pending: null, actionError: null, refusal: null, released: held, handled: { ...memory.handled, fix: pr.gh.head }, handledSources: { ...memory.handledSources, fix: fixSourceOf(pr.gh) } }
}
const pushApprovalPath = (statePath: string) => `${statePath}.push-approvals.json`
const pushApprovalText = (approvals: Map<number, PushApproval>) => JSON.stringify({ version: 2, approvals: Object.fromEntries(approvals) })
const readPushApprovals = (text: string | null): Map<number, PushApproval> => {
  if (text === null) return new Map()
  const value = JSON.parse(text) as { version?: number; approvals?: Record<string, PushApproval> }
  if ((value.version !== 1 && value.version !== 2) || value.approvals === undefined || typeof value.approvals !== "object" || Array.isArray(value.approvals)) throw new Error("Invalid PR push approval file.")
  const approvals = new Map<number, PushApproval>()
  for (const [key, approval] of Object.entries(value.approvals)) {
    const pr = Number(key)
    if (!Number.isSafeInteger(pr) || pr <= 0 || !/^[a-f0-9]{40}$/.test(approval?.heldHead) || typeof approval.baseRef !== "string" || approval.baseRef === "" || typeof approval.sessionId !== "string" || approval.sessionId === "") throw new Error("Invalid PR push approval file.")
    const via = value.version === 1 ? "held-fix" : approval.via
    if (via !== "held-fix" && via !== "answer") throw new Error("Invalid PR push approval file.")
    approvals.set(pr, { via, heldHead: approval.heldHead, baseRef: approval.baseRef, sessionId: approval.sessionId })
  }
  return approvals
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
const SIDE_OF_LANE: Record<LaneName, Side | null> = { fix: "author", review: "reviewer", "self-review": "reviewer", nudge: null, rerequest: null, "held-reply": null, cleanup: null }
const wokenOnItsSide: Handoff<PullRequest, LaneName> = (from, to, pr) => {
  const side = SIDE_OF_LANE[from]
  if (side === null || side !== SIDE_OF_LANE[to]) return null
  return pr.memory.sessions[from] ?? null
}

export type Store = ReturnType<typeof makeStore>

export const makeStore = (outer: Io, initial: Partial<StoreState> = {}) => {
  let budget: Budget | null = initial.budget ?? null
  let index: ProjectIndex = NO_PROJECTS
  let builtTicketOf = (_number: number): TicketKey | null => null
  let stackWatches = new Map<number, StackWatch>()
  let pushApprovals = new Map<number, PushApproval>()
  let preparedPushes = new Map<number, PreparedPush>()
  let guidedRuns = new Map<number, GuidedRun>()
  let departures = new Map<number, Departure>()
  let approvalTail: Promise<unknown> = Promise.resolve()
  const { prs, budget: _, ...laneInitial } = initial

  const changePrepared = (edit: (prepared: Map<number, PreparedPush>) => void): Promise<void> => {
    const task = approvalTail.then(async () => {
      const next = new Map(preparedPushes)
      edit(next)
      await io.file.write(preparedPushPath(io.settings.statePath), preparedPushText(next))
      preparedPushes = next
    })
    approvalTail = task.catch(() => {})
    return task
  }

  const changeGuided = (edit: (runs: Map<number, GuidedRun>) => void): Promise<void> => {
    const task = approvalTail.then(async () => {
      const next = new Map(guidedRuns)
      edit(next)
      await io.file.write(guidedPath(io.settings.statePath), guidedText(next))
      guidedRuns = next
    })
    approvalTail = task.catch(() => {})
    return task
  }
  const changeDepartures = (edit: (next: Map<number, Departure>) => void): Promise<void> => {
    const task = approvalTail.then(async () => {
      const next = new Map(departures)
      edit(next)
      await io.file.write(departurePath(io.settings.statePath), departureText(next))
      departures = next
    })
    approvalTail = task.catch(() => {})
    return task
  }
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

  const stamped = (acting: Acting<number>): Io => ({ ...outer, github: { ...outer.github, comment: acting(outer.github.comment), post: acting(outer.github.post), autoMerge: acting(outer.github.autoMerge), setDraft: outer.github.setDraft && acting(outer.github.setDraft), close: outer.github.close && acting(outer.github.close) } })

  const readAllPages = async (): Promise<GitHubFacts[]> => {
    const who = { me: io.settings.me, reviewBot: io.settings.reviewBot, now: io.now() }
    const variables = { owner: io.settings.owner, name: io.settings.repo, me: io.settings.me, bot: `${reviewBotLoginOf(io.settings.reviewBot)}[bot]` }
    const nodes: PullNode[] = []
    let read: Budget | null = null
    let after: string | null = null
    const account = (page: { rateLimit?: Page["rateLimit"] }) => {
      if (page.rateLimit !== undefined) read = { ...page.rateLimit, cost: (read?.cost ?? 0) + page.rateLimit.cost, resetAt: Date.parse(page.rateLimit.resetAt) }
    }
    do {
      const page = (await io.github.graphql(PULLS_QUERY, { ...variables, after })) as Page
      nodes.push(...page.repository.pullRequests.nodes)
      account(page)
      after = page.repository.pullRequests.pageInfo.hasNextPage ? page.repository.pullRequests.pageInfo.endCursor : null
    } while (after !== null)
    const facts = nodes.map((node) => factsOf(node, who))
    const listedOpen = new Set(facts.map((gh) => gh.number))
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
    return facts
  }

  const source: Source<GitHubFacts, PullRequest, Review, LaneName, number, HeldFor> = {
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

  const settleFiled = async (pr: PullRequest, report: Report, filed: Filed<LaneName>, io: Io): Promise<Outcome> => {
    if (pr.gh.isAdr && report.kind === "pushed") {
      const approval = pushApprovals.get(pr.gh.number)
      const held = pr.memory.landing
      const isHeldFixApproved = approval?.via === "held-fix" && approval.heldHead === held?.stamp && held.by === "fix" && held.land === false
      if (filed.lane !== "fix" || approval?.sessionId !== filed.session.id || approval.baseRef !== pr.gh.baseRef || (approval.via === "held-fix" && !isHeldFixApproved))
        return { kind: "question", session: { ...filed.session, running: false }, question: { text: "Worker reported a push without your Push approval. Inspect the branch and GitHub diff manually before continuing.", options: [] }, draft: null }
      let current: Awaited<ReturnType<typeof io.github.head>>
      try { current = await io.github.head(pr.gh.number) }
      catch {
        return { kind: "question", session: { ...filed.session, running: false }, question: { text: "Tend could not verify the ADR push against GitHub. Inspect the branch and GitHub diff manually before continuing.", options: [] }, draft: null }
      }
      if (current.head !== report.head || current.baseRef !== approval.baseRef) {
        await changeApproval((approvals) => { approvals.delete(pr.gh.number) })
        return { kind: "question", session: { ...filed.session, running: false }, question: { text: "The ADR push does not match GitHub's current head and base. Inspect the branch and GitHub diff manually before continuing.", options: [] }, draft: null }
      }
      await changeApproval((approvals) => { approvals.delete(pr.gh.number) })
    } else if (pr.gh.isAdr && filed.lane === "fix" && pushApprovals.has(pr.gh.number)) {
      await changeApproval((approvals) => { approvals.delete(pr.gh.number) })
    }
    const local = preparedCommitOf(report)
    if (filed.lane === "fix" && local !== null) await changePrepared((prepared) => { prepared.set(pr.gh.number, { held: pr.gh.head, local, sessionId: filed.session.id }) })
    else if (filed.lane === "fix" && preparedPushes.has(pr.gh.number)) await changePrepared((prepared) => { prepared.delete(pr.gh.number) })
    return settle(pr, report, filed, io)
  }

  const ESCALATED_TRANSCRIPT_CHARS = 12_000
  const escalate = async (pr: PullRequest, guiding: GuidedRun, report: Extract<Report, { kind: "question" | "failed" }>, cheap: Session): Promise<Outcome> => {
    const transcript = await io.transcriptOf(cheap).catch((error: unknown) => `(Tend could not read it: ${error instanceof Error ? error.message : String(error)})`)
    await io.workers.send(guiding.fixer, escalationWords(guiding.label, report, transcript.slice(-ESCALATED_TRANSCRIPT_CHARS)), ["brief"])
    const now = io.now()
    return { kind: "started", session: { ...guiding.fixer, running: true, reported: false, startedAt: now, lastActiveAt: now }, stamp: pr.gh.head }
  }

  const settleGuided = async (pr: PullRequest, report: Report, filed: Filed<LaneName>, io: Io): Promise<Outcome> => {
    const guiding = guidedRuns.get(pr.gh.number)
    if (guiding === undefined || filed.lane !== "fix" || guiding.cheapId !== filed.session.id) return settleFiled(pr, report, filed, io)
    await changeGuided((runs) => { runs.delete(pr.gh.number) })
    if (report.kind === "question" || report.kind === "failed") return escalate(pr, guiding, report, filed.session)
    return settleFiled(pr, report, { ...filed, session: { ...guiding.fixer, running: false } }, io)
  }

  const core = makeLaneStore<GitHubFacts, PullRequest, Review, LaneName, SwitchName, number, Report, Io, HeldFor>({
    io: stamped,
    source,
    lanes,
    switches: SWITCHES,
    state: STATE,
    ledger: { station: "prs", subjectOf: (pr) => ({ id: `#${pr.gh.number}`, url: pr.gh.url, title: pr.gh.title }) },
    settle: (pr, report, filed, io) => settleGuided(pr, report, filed, io),
    onGiveUp: async (pr, lane, outcome, io) => {
      const category = outcome.kind === "failed" ? outcome.error?.category : undefined
      if (category === "budget" || category === "authentication") noteProviderWall(io.now())
      if (lane === "review" && !pr.gh.isMerged && isClaimedByUs(pr, io.settings.me)) await quietly(io.github.comment(pr.gh.number, giveUpComment(pr, outcome)))
    },
    handoff: wokenOnItsSide,
    keepsConversations: true,
    afterSettle: async (n, lane, outcome) => {
      if (lane === "fix" && outcome.kind === "handled" && outcome.acted === true && core.subjectOf(n)?.gh.promoteFrom != null) {
        try {
          const before = await io.github.head(n)
          if (before.head !== outcome.stamp || before.baseRef !== "main") throw new Error("GitHub no longer shows the pushed head on main")
          let undraftError: unknown = null
          if (before.isDraft) {
            if (io.github.setDraft === undefined) throw new Error("Changing draft status is unavailable")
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
      try { await deliverReview(n) }
      catch (error) { await core.write(n, { ...core.memoryOf(n), actionError: `${UNSENT_SELF_REVIEW} ${error instanceof Error ? error.message : String(error)}` }) }
    },
    pace: {
      floorMs: (now) => budgetFloorMs(budget, now),
      restingUntil: (now) => (budgetFloorMs(budget, now) === Infinity ? budget!.resetAt : null),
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
    return core.listed().map((pr) => rowOf(pr, io.settings.me, switches, now, index, builtTicketOf, departures.get(pr.gh.number) ?? null))
  }
  const projectsOf = (rows: readonly Row[]): Project[] => projectsNamedBy(rows, index)
  const tick = async () => {
    for (const pr of core.listed().filter(isStuckSelfReview)) await recoverSelfReview(pr)
    const published = await io.backlog()
    index = projectIndexOf(published)
    builtTicketOf = builtTicketsOf(published, io.settings.workspaceRepo)
    await settleDepartures()
    return core.tick()
  }
  const subjectOfSession = (sessionId: string): { pr: number; lane: LaneName } | null =>
    [...core.read().memories].flatMap(([pr, memory]) => sessionsOf(memory).filter(([, session]) => session.id === sessionId).map(([lane]) => ({ pr, lane })))[0] ?? null

  const sendsTo = async (session: Session | undefined, words: string): Promise<boolean> => {
    if (session === undefined) return false
    try {
      await io.workers.send(session, words, ["review"])
      return true
    } catch {
      return false
    }
  }

  const deliverReview = async (n: number): Promise<void> => {
    const pr = core.subjectOf(n)
    const memory = core.memoryOf(n)
    const review = reviewOnDeskOf(memory)
    if (pr === undefined || review === null) throw new Error(`#${n} has no review to send`)
    const reviewer = memory.sessions["self-review"]
    const author = memory.sessions.fix?.id === reviewer?.id ? undefined : memory.sessions.fix
    if (await sendsTo(author, reviewForAuthor(pr, review))) return
    if (review.land) return
    if (await sendsTo(reviewer, selfFixWords(pr, review, io.settings.me))) return
    const { "self-review": _unreviewed, ...handled } = core.memoryOf(n).handled
    await core.write(n, { ...core.memoryOf(n), handled })
    core.quicken()
  }

  const isStuckSelfReview = (pr: PullRequest): boolean => {
    const { memory } = pr
    const isHeld = memory.draft !== null && memory.landing?.by === "self-review" && !memory.landing.land
    const isUnsent = memory.actionError?.startsWith(UNSENT_SELF_REVIEW) === true
    return isMine.holds(pr, io.settings.me) && (isHeld || isUnsent)
  }

  const recoverSelfReview = async (pr: PullRequest): Promise<void> => {
    const n = pr.gh.number
    const memory = core.memoryOf(n)
    const review = reviewOnDeskOf(memory)
    const isCurrent = review !== null && review.head === pr.gh.head
    await core.write(n, {
      ...memory,
      draft: null,
      kept: review,
      actionError: null,
      ...(memory.draft === null ? {} : { landing: null }),
      ...(isCurrent ? { handled: { ...memory.handled, "self-review": review.head } } : {}),
    })
    core.quicken()
    if (!isCurrent) return
    try { await deliverReview(n) }
    catch (error) { await core.write(n, { ...core.memoryOf(n), actionError: `${UNSENT_SELF_REVIEW} ${error instanceof Error ? error.message : String(error)}` }) }
  }

  const approveAdrPush = async (pr: PullRequest, via: PushApproval["via"], heldHead: string, sessionId: string): Promise<void> => {
    const n = pr.gh.number
    const current = await io.github.head(n)
    if (current.head !== heldHead || current.baseRef !== pr.gh.baseRef)
      throw new Error(`PR #${n} moved since the ADR fix was held. Refresh and inspect it before approving Push.`)
    await changeApproval((approvals) => { approvals.set(n, { via, heldHead, baseRef: pr.gh.baseRef, sessionId }) })
  }

  const pushedByStation = async (pr: PullRequest, instead: string): Promise<boolean> => {
    const n = pr.gh.number
    const prepared = preparedPushes.get(n)
    const session = pr.memory.sessions.fix
    if (prepared === undefined || session === undefined || prepared.sessionId !== session.id || prepared.held !== pr.gh.head) return false
    try {
      await io.git.pushPrepared({ checkout: session.checkout, local: prepared.local, branch: pr.gh.headRef, remoteHead: pr.gh.head })
    } catch (error) {
      await core.write(n, { ...core.memoryOf(n), actionError: `Tend could not push the prepared commit itself (${error instanceof Error ? error.message : String(error)}), so ${instead}.` })
      return false
    }
    await io.fileReport(session, { kind: "pushed", head: prepared.local, summary: "", why: "pushed on Brian's Push" })
    await changePrepared((next) => { next.delete(n) })
    return true
  }

  const postAs = async (n: number, verdict: Verdict | null) => {
    const pr = core.subjectOf(n)
    const draft = core.memoryOf(n).draft
    if (pr === undefined || draft === null) throw new Error(`#${n} has no draft to post`)
    const route = routeOf(pr, io.settings.me)
    if (!route.isPublic) throw new Error(`#${n}'s review is a self-review; it stays inside Tend and is never posted`)
    if (draft.head !== pr.gh.head) return core.write(n, presses.release(remember(pr.memory, await startReviewer(route, pr, io, briefOf(route, pr, io.settings), wokenOnItsSide), route.lane), route.lane, draft.head))
    await route.land(pr, { ...draft, verdict: verdict ?? draft.verdict }, io)
    await core.write(n, presses.postDone(core.memoryOf(n), draft.head, route.lane))
    core.quicken()
  }

  const answered = (n: number) => core.write(n, { ...core.memoryOf(n), question: null })

  const OPTION_RUNS: Readonly<Record<OptionPress, (pr: PullRequest, option: QuestionOption, caller: CallerKind) => Promise<void>>> = {
    push: async (pr, option, caller) => {
      if (caller !== "user") throw new Error("Only a person can approve pushing a held fix.")
      if (pr.gh.isAdr) {
        const session = pr.memory.sessions.fix
        if (session === undefined) throw new Error(`PR #${pr.gh.number} has no fixer to carry out your Push.`)
        await approveAdrPush(pr, "answer", pr.gh.head, session.id)
        return core.actions.answer(pr.gh.number, { text: option.label, by: caller })
      }
      if (await pushedByStation(pr, `your answer “${option.label}” went to the fixer`)) return answered(pr.gh.number)
      return core.actions.answer(pr.gh.number, { text: option.label, by: caller })
    },
    approve: async (pr) => { await postAs(pr.gh.number, "APPROVE"); await answered(pr.gh.number) },
    "request-changes": async (pr) => { await postAs(pr.gh.number, "REQUEST_CHANGES"); await answered(pr.gh.number) },
    "mark-ready": async (pr) => { await actions.setDraft(pr.gh.number, false); await answered(pr.gh.number) },
    "convert-to-draft": async (pr) => { await actions.setDraft(pr.gh.number, true); await answered(pr.gh.number) },
    guided: async (pr, option, caller) => {
      if (caller !== "user") throw new Error("Only a person sends a pick to a cheaper model.")
      if (pr.gh.isAdr) throw new Error(`#${pr.gh.number} is an ADR: its fixer carries out your pick itself.`)
      const guided = io.settings.guided
      const fixer = pr.memory.sessions.fix
      const question = pr.memory.question
      if (guided === null) throw new Error("No guided model is set (`guidedModel` in the workflow settings), so a guided pick cannot run.")
      if (fixer === undefined || question === null || option.guidance === null) throw new Error(`#${pr.gh.number} has no fixer question with that guided pick.`)
      const launch = { model: guided.model, checkout: fixer.checkout, ...(guided.thinkingLevel === null ? {} : { thinkingLevel: guided.thinkingLevel }) }
      const { fix: _, ...others } = pr.memory.sessions
      const withoutFixer = { ...pr, memory: { ...pr.memory, sessions: others } }
      const outcome = await startWorker(withoutFixer, "fix", io, guidedBrief(pr, question.text, option, option.guidance), fresh(), launch)
      if (outcome.kind !== "started") throw new Error(`The cheaper session for #${pr.gh.number} did not start.`)
      await changeGuided((runs) => { runs.set(pr.gh.number, { fixer, cheapId: outcome.session.id, label: option.label }) })
      await core.write(pr.gh.number, { ...remember(core.memoryOf(pr.gh.number), outcome, "fix"), question: null })
    },
  }

  const choose = async (n: number, option: number, caller: CallerKind) => {
    const pr = core.subjectOf(n)
    const picked = pr?.memory.question?.options[option]
    if (pr === undefined || picked === undefined) throw new Error(`#${n} has no open question with that choice: it was answered already.`)
    if (picked.press === null || !isOptionPress(picked.press)) return core.actions.answer(n, { text: picked.label, by: caller })
    return OPTION_RUNS[picked.press](pr, picked, caller)
  }

  const depart = async (n: number, fixer: Session) => {
    if (io.toWorkers === undefined) throw new Error("Sending a fixer to Workers is unavailable: this station cannot move its sessions.")
    await io.toWorkers(fixer)
    const pr = core.subjectOf(n)
    if (pr !== undefined) await core.write(n, forgetFixer(core.memoryOf(n), pr))
    await changeDepartures((next) => { const standing = next.get(n); if (standing !== undefined) next.set(n, { ...standing, leftAt: io.now() }) })
  }

  const settleDepartures = async () => {
    const isWaiting = [...departures.values()].some((departure) => departure.leftAt === null)
    const live = isWaiting ? await io.roster() : []
    for (const [n, departure] of departures) {
      const pr = core.subjectOf(n)
      const fixer = pr?.memory.sessions.fix
      if (departure.leftAt !== null) {
        if (pr === undefined || (fixer !== undefined && fixer.id !== departure.sessionId)) await changeDepartures((next) => { next.delete(n) })
        continue
      }
      if (fixer === undefined || fixer.id !== departure.sessionId) { await changeDepartures((next) => { next.delete(n) }); continue }
      if (live.find((session) => session.id === fixer.id)?.running ?? fixer.running) continue
      try { await depart(n, fixer) }
      catch (error) { await core.write(n, { ...core.memoryOf(n), actionError: `Could not send the fixer to Workers: ${error instanceof Error ? error.message : String(error)}.` }) }
    }
  }

  const toWorkers = async (n: number, sender: Sender): Promise<{ pr: number; sessionId: string; status: "moved" | "after-its-turn" }> => {
    const pr = core.subjectOf(n)
    const fixer = pr?.memory.sessions.fix
    if (pr === undefined || fixer === undefined) throw new Error(`#${n} has no fixer to send to Workers.`)
    if (sender.kind === "fixer") {
      if (sender.sessionId !== fixer.id) throw new Error(`Only #${n}'s own fixer sends itself to Workers; a person sends it from the PR's desk.`)
      if (sender.reason.trim() === "") throw new Error("Say why you are going to Workers: `reason` is required.")
      if (pr.gh.isAdr) throw new Error(`#${n} is an ADR: its fix waits on a person's Push, so only a person sends its fixer to Workers.`)
    }
    if (io.toWorkers === undefined) throw new Error("Sending a fixer to Workers is unavailable: this station cannot move its sessions.")
    await changeDepartures((next) => { next.set(n, { sessionId: fixer.id, by: sender.kind, reason: sender.kind === "fixer" ? sender.reason.trim() : null, leftAt: null }) })
    if (!pr.gh.isDraft && io.github.setDraft !== undefined) {
      try { await io.github.setDraft(n, true); core.amend(n, (item) => ({ ...item, gh: { ...item.gh, isDraft: true } })) }
      catch (error) { await core.write(n, { ...core.memoryOf(n), actionError: `Could not convert #${n} to draft: ${error instanceof Error ? error.message : String(error)}.` }) }
    }
    const memory = core.memoryOf(n)
    const quiet = { ...forgetFixer(memory, pr), sessions: { ...memory.sessions, fix: { ...fixer, reported: true } } }
    await core.write(n, quiet)
    if (!fixer.running) {
      await depart(n, fixer)
      return { pr: n, sessionId: fixer.id, status: "moved" }
    }
    if (sender.kind === "person" && io.workers.abort !== undefined) await io.workers.abort(fixer).catch(() => {})
    return { pr: n, sessionId: fixer.id, status: "after-its-turn" }
  }

  const actions = {
    choose,
    fix:       (n: number, words: string | null, caller: CallerKind) => {
      const pr = core.subjectOf(n)
      if (caller === "agent" && pr?.gh.isAdr) {
        if (pr.memory.landing?.by === "fix" && pr.memory.landing.land === false)
          throw new Error("The ADR fix is held for a person; only the person's Push can release it.")
        if (words !== null) throw new Error("Only a person may instruct an ADR fixer; an agent may request a proposal without words.")
      }
      return core.actions.press(n, "fix", saidOf(words, caller))
    },
    review:    (n: number, words: string | null, caller: CallerKind) => {
      const pr = core.subjectOf(n)
      return core.actions.press(n, pr === undefined ? "review" : routeOf(pr, io.settings.me).lane, saidOf(words, caller))
    },
    send:      (n: number, words: string, caller: CallerKind) => core.actions.press(n, "fix", { text: words, by: caller }),
    answer:    (n: number, text: string, caller: CallerKind) => core.actions.answer(n, { text, by: caller }),
    mute:      (n: number) => {
      const pr = core.subjectOf(n)
      const mine = pr !== undefined && isMine.holds(pr, io.settings.me)
      return core.actions.mute(n, mine ? "*" : pr?.gh.head ?? "")
    },
    unmute:    core.actions.unmute,
    discard:   core.actions.discard,
    sendReview: async (n: number) => {
      const pr = core.subjectOf(n)
      await deliverReview(n)
      const draft = core.memoryOf(n).draft
      if (pr === undefined || draft === null) return
      await core.write(n, presses.release(core.memoryOf(n), routeOf(pr, io.settings.me).lane, draft.head))
    },
    stop:      core.actions.stop,
    push:      async (n: number, caller: "user" | "agent") => {
      if (caller !== "user") throw new Error("Only a person can approve pushing a held fix.")
      const pr = core.subjectOf(n)
      if (pr === undefined || !isHeldAt(pr.memory, pr.gh.head, "fix")) throw new Error(`PR #${n} has no fix held at its head: the fixer already pushed it, or is still working.`)
      if (pr.gh.isAdr) {
        const held = pr.memory.landing
        const session = pr.memory.sessions.fix
        if (held?.by !== "fix" || held.land !== false || held.stamp !== pr.gh.head || session === undefined || pr.memory.question !== null)
          throw new Error(`PR #${n} has no current ADR fix awaiting your Push approval.`)
        await approveAdrPush(pr, "held-fix", held.stamp, session.id)
      }
      const pushedHere = pr.gh.isAdr ? false : await pushedByStation(pr, "the fixer was told to push")
      if (!pushedHere) await core.actions.tell(n, "fix", "Push it.")
      await core.write(n, presses.release(core.memoryOf(n), "fix", pr.gh.head))
    },
    post:      (n: number) => postAs(n, null),
    setDraft: async (n: number, draft: boolean) => {
      const pr = core.subjectOf(n)
      if (!pr || !isMine.holds(pr, io.settings.me)) throw new Error("Only your pull requests can be changed between draft and ready here.")
      if (!io.github.setDraft) throw new Error("Changing draft status is unavailable. Refresh and try again.")
      await io.github.setDraft(n, draft)
      core.amend(n, (item) => ({ ...item, gh: { ...item.gh, isDraft: draft } }))
      core.quicken()
    },
    autoMerge: async (n: number, on: boolean) => { await io.github.autoMerge(n, on); core.quicken() },
    close: async (n: number) => {
      const pr = core.subjectOf(n)
      if (pr === undefined || pr.gh.isMerged || !isMine.holds(pr, io.settings.me)) throw new Error("Only your pull requests are closed here.")
      if (io.github.close === undefined) throw new Error("Closing a pull request is unavailable: this station's GitHub connection offers no close.")
      await io.github.close(n)
      core.quicken()
    },
    adopt:     (n: number, session: Session) => core.actions.adopt(n, "fix", session),
    toWorkers,
    refuse:    core.actions.refuse,
    setSwitch: core.actions.setSwitch,
  }

  const load = async () => {
    stackWatches = readStackWatches(await io.file.read(stackWatchPath(io.settings.statePath)))
    pushApprovals = readPushApprovals(await io.file.read(pushApprovalPath(io.settings.statePath)))
    preparedPushes = readPreparedPushes(await io.file.read(preparedPushPath(io.settings.statePath)))
    guidedRuns = readGuided(await io.file.read(guidedPath(io.settings.statePath)))
    departures = readDepartures(await io.file.read(departurePath(io.settings.statePath)))
    await core.load()
  }
  return { read, rows, projectsOf, canGuide: io.settings.guided !== null, listed: core.listed, load, refresh: core.refresh, quicken: core.quicken, tick, isRefreshDue: core.isRefreshDue, restingUntil: core.restingUntil, subjectOfSession, actions }
}
