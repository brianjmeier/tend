// store.ts — the one mutable cell: a GitHub snapshot, the memories, the switches. Imports facts, memory, rules, lanes, view.

import { factsOf, mergedFactsOf, PULLS_QUERY, type GitHubFacts, type PullNode } from "./facts"
import { activeWorkers, candidates, lanes, postReview, rereviewBrief, settle, startReviewer, withinCapacity, type Io, type Lane } from "./lanes"
import { decodeState, encodeState, EMPTY_MEMORY, presses, refused, remember, underMode, type Memory, type Mode, type PullRequest, type Session, type Switches, type Watch } from "./memory"
import { isMine, isRunning, isStalled, stops } from "./rules"
import { rowOf, type Row } from "./view"

export const CADENCE_MS = [60_000, 120_000, 240_000] as const
type Step = 0 | 1 | 2

// GitHub prices a GraphQL hour per user, and this reader shares it with every worker and with Brian's own laptop: the store spends at most its share, spread evenly over what is left of the hour.
export const BUDGET_SHARE = 0.5
export type Budget = { cost: number; remaining: number; limit: number; resetAt: number }

export class GitHubRateLimited extends Error { constructor(readonly resetAt: number) { super("GitHub rate limit") } }

export type StoreState = {
  prs: PullRequest[]
  memories: Map<number, Memory>
  switches: Switches
  refreshedAt: number; step: Step; restingUntil: number; fingerprint: string
  budget: Budget | null
}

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

export type Store = ReturnType<typeof makeStore>

export const makeStore = (outer: Io, initial: Partial<StoreState> = {}) => {
  let state: StoreState = { prs: [], memories: new Map(), switches: { fixing: "off", reviewing: "off" }, refreshedAt: 0, step: 0, restingUntil: 0, fingerprint: "", budget: null, ...initial }

  const beforePress = new Map<number, Memory>()
  const read = () => state
  const memoryOf = (number: number) => state.memories.get(number) ?? EMPTY_MEMORY
  const prOf = (number: number) => state.prs.find((pr) => pr.gh.number === number)

  const persist = () => io.file.write(io.settings.statePath, encodeState(state.memories, state.switches))

  // Every change Tend makes on GitHub is stamped here, at the boundary, so no lane can forget to: the PR's memory carries the act on its next write, and its lanes wait for a read that began after it.
  const acted = new Map<number, number>()
  const write = async (number: number, memory: Memory) => {
    const stamped = { ...memory, actedAt: Math.max(memory.actedAt, acted.get(number) ?? 0) }
    const memories = new Map(state.memories).set(number, stamped)
    state = { ...state, memories, prs: state.prs.map((pr) => (pr.gh.number === number ? { ...pr, memory: stamped } : pr)) }
    await persist()
  }
  const acting = <Args extends unknown[], Result>(change: (number: number, ...args: Args) => Promise<Result>) => async (number: number, ...args: Args): Promise<Result> => {
    const result = await change(number, ...args)
    acted.set(number, outer.now())
    await write(number, memoryOf(number))
    return result
  }
  const io: Io = { ...outer, github: { ...outer.github, comment: acting(outer.github.comment), post: acting(outer.github.post), autoMerge: acting(outer.github.autoMerge), setDraft: outer.github.setDraft && acting(outer.github.setDraft) } }
  const rows = (): Row[] => state.prs.filter((pr) => !pr.gh.isMerged).map((pr) => rowOf(pr, io.settings.me, state.switches, io.now()))

  const setSwitch = async (lane: keyof Switches, mode: Mode) => {
    state = { ...state, switches: { ...state.switches, [lane]: mode } }
    await persist()
  }

  const load = async () => {
    const text = await io.file.read(io.settings.statePath)
    if (text === null) return
    const loaded = decodeState(text)
    state = { ...state, memories: loaded.memories, switches: loaded.switches }
  }

  // The budget a read reports is the whole read's: every page's cost, and the remaining after the last.
  const readAllPages = async (): Promise<{ nodes: PullNode[]; budget: Budget | null }> => {
    const variables = { owner: io.settings.owner, name: io.settings.repo, me: io.settings.me, bot: io.settings.reviewBot }
    const nodes: PullNode[] = []
    let budget: Budget | null = null
    let after: string | null = null
    do {
      const page = (await io.github.graphql(PULLS_QUERY, { ...variables, after })) as Page
      nodes.push(...page.repository.pullRequests.nodes)
      const spent: number = budget?.cost ?? 0
      if (page.rateLimit !== undefined) budget = { ...page.rateLimit, cost: spent + page.rateLimit.cost, resetAt: Date.parse(page.rateLimit.resetAt) }
      after = page.repository.pullRequests.pageInfo.hasNextPage ? page.repository.pullRequests.pageInfo.endCursor : null
    } while (after !== null)
    return { nodes, budget }
  }

  // A session the roster no longer lists is gone for good: the next start delegates afresh.
  const withRoster = (memory: Memory, roster: Map<string, Session>): Memory => {
    if (memory.session === null) return memory
    const live = roster.get(memory.session.id)
    if (live === undefined) return { ...memory, session: null }
    return { ...memory, session: { ...memory.session, running: live.running, lastActiveAt: Math.max(live.lastActiveAt, memory.session.lastActiveAt) } }
  }

  // The sessions the roster showed stopped since the last read; the ones that filed no report quit on their own.
  let stoppedNow = new Set<number>()
  const hasStopped = (before: Memory | undefined, synced: Memory) =>
    before !== undefined && synced.session !== null && isRunning(before.session) && !synced.session.running

  const goneWithASession = (open: PullRequest[], memories: Map<number, Memory>): PullRequest[] =>
    [...memories]
      .filter(([number, memory]) => memory.session !== null && !open.some((pr) => pr.gh.number === number))
      .map(([number, memory]) => ({ gh: mergedFactsOf(prOf(number)?.gh, number), memory, parent: null }))

  // The roster is the daemon's, not GitHub's: it is read on every tick, so a worker that quit or was archived is seen even while GitHub is resting.
  const rosterMemories = async (): Promise<Map<number, Memory>> => {
    const roster = new Map((await io.roster()).map((session) => [session.id, session]))
    const memories = new Map([...state.memories].map(([number, memory]) => [number, withRoster(memory, roster)]))
    for (const [number, memory] of memories) if (hasStopped(state.memories.get(number), memory)) stoppedNow.add(number)
    return memories
  }

  const syncRoster = async () => {
    const memories = await rosterMemories()
    state = { ...state, memories, prs: state.prs.map((pr) => ({ ...pr, memory: memories.get(pr.gh.number) ?? pr.memory })) }
  }

  // A refusal was about the head it was written at; a new head is asked afresh.
  const forgottenAtNewHeads = (memories: Map<number, Memory>, facts: GitHubFacts[]): Map<number, Memory> =>
    new Map([...memories].map(([number, memory]) => {
      const head = facts.find((gh) => gh.number === number)?.head
      const before = prOf(number)?.gh.head
      const hasMovedOn = memory.actionError !== null && head !== undefined && before !== undefined && before !== head
      return [number, hasMovedOn ? { ...memory, actionError: null } : memory]
    }))

  // The read is stamped with when it began: an act after that is not in it.
  const refresh = async () => {
    const who = { me: io.settings.me, reviewBot: io.settings.reviewBot, now: io.now() }
    const { nodes, budget } = await readAllPages()
    const facts = nodes.map((node) => factsOf(node, who))
    const synced = await rosterMemories()
    const memories = forgottenAtNewHeads(synced, facts)
    const open = withParents(facts, memories)
    const prs = [...open, ...goneWithASession(open, memories)]
    const fingerprint = fingerprintOf(prs)
    const unchanged = fingerprint === state.fingerprint
    const step = unchanged ? (Math.min(state.step + 1, 2) as Step) : 0
    state = { ...state, prs, memories, refreshedAt: io.now(), step, fingerprint, budget }
    if ([...memories].some(([number, memory]) => memory !== synced.get(number))) await persist()
  }

  const isRefreshDue = () => io.now() >= state.restingUntil && io.now() - state.refreshedAt >= Math.max(CADENCE_MS[state.step], budgetFloorMs(state.budget, io.now()))
  const quicken = () => { state = { ...state, step: 0, refreshedAt: 0 } }

  const refreshUnlessResting = async () => {
    try { await refresh() }
    catch (error) {
      if (!(error instanceof GitHubRateLimited)) throw error
      // The reset GitHub named on the last read outranks a guessed rest.
      state = { ...state, restingUntil: Math.max(error.resetAt, state.budget?.resetAt ?? 0) }
      await syncRoster()
    }
  }

  // When the next read can happen, if not on the cadence: GitHub's rest after a refusal, or the hour's turn once the share is spent.
  const restingUntil = (): number | null => {
    if (state.restingUntil > io.now()) return state.restingUntil
    return budgetFloorMs(state.budget, io.now()) === Infinity ? state.budget!.resetAt : null
  }

  const settleReports = async () => {
    const withSession = state.prs.filter((pr) => pr.memory.session !== null)
    for (const pr of withSession) {
      const report = await io.reports.take(pr.memory.session!)
      if (report === null) continue
      stoppedNow.delete(pr.gh.number)
      // A push is the worker's act on GitHub, told to us by its report.
      if (report.kind === "pushed") acted.set(pr.gh.number, io.now())
      await write(pr.gh.number, remember(pr.memory, await settle(underMode(pr, state.switches.reviewing), report, io)))
    }
  }

  // A session that stopped and filed nothing quit on its own: a failure at the head it was on.
  const settleQuits = async () => {
    const quit = state.prs.filter((pr) => stoppedNow.has(pr.gh.number) && pr.memory.session !== null && !pr.memory.session.running)
    stoppedNow = new Set()
    for (const pr of quit) await write(pr.gh.number, remember(pr.memory, { kind: "failed", session: pr.memory.session!, head: pr.gh.head }))
  }

  // A stopped session has left the board: the failure is at this head, and the one retry there starts afresh.
  const reapStalled = async () => {
    const stalled = state.prs.filter((pr) => pr.memory.session !== null && isStalled(pr.memory.session, io.now()))
    for (const pr of stalled) {
      await io.workers.stop(pr.memory.session!)
      await write(pr.gh.number, remember(pr.memory, { kind: "failed", session: null, head: pr.gh.head }))
    }
  }

  const tickLane = async (lane: Lane) => {
    const mode = lane.switch === null ? "off" : state.switches[lane.switch]
    const prs = state.prs.map((pr) => underMode(pr, mode))
    for (const pr of prs.filter((pr) => pr.memory.pending === lane.name)) {
      const reasons = stops(lane.rules, pr, io.settings.me)
      if (reasons.length) {
        const previous = beforePress.get(pr.gh.number) ?? { ...pr.memory, pressed: false }
        await write(pr.gh.number, { ...previous, pending: null, actionError: `Could not start ${lane.name} for #${pr.gh.number}: ${reasons.map((rule) => rule.reason).join(", ")}. Refresh and try again.` })
        beforePress.delete(pr.gh.number)
      }
    }
    const picked = candidates(lane, state.prs.map((pr) => underMode(pr, mode)), io.settings.me)
    const batch = lane.needsWorker ? withinCapacity(picked, io.settings.capacity, activeWorkers(prs)) : picked
    await Promise.all(batch.map(async (pr) => {
      try {
        await write(pr.gh.number, remember(pr.memory, await lane.work(pr, io)))
        beforePress.delete(pr.gh.number)
      } catch (error) {
        // One PR's refusal is that PR's to show; the lane goes on to the others, and the board stays up.
        const previous = beforePress.get(pr.gh.number) ?? { ...pr.memory, pressed: false }
        await write(pr.gh.number, refused(previous, pr.gh.head, `Could not start ${lane.name} for #${pr.gh.number}: ${error instanceof Error ? error.message : String(error)}. Try again.`))
        beforePress.delete(pr.gh.number)
      }
    }))
  }

  // The roster is read before the reports are: a report filed while GitHub answered is a report, not a quit.
  const pass = async () => {
    if (isRefreshDue()) await refreshUnlessResting()
    else await syncRoster()
    await settleReports()
    await settleQuits()
    await reapStalled()
    for (const lane of lanes) await tickLane(lane)
  }

  // One tick at a time: a start takes minutes (the clone), and a second tick meanwhile would start the same PR again, since the session is remembered only once the start returns.
  let ticking: Promise<void> | null = null
  const tick = () => {
    if (ticking !== null) return ticking
    ticking = pass().finally(() => { ticking = null })
    return ticking
  }

  // Words for a PR with a worker on it reach that worker now, resting or not; otherwise they ride the next brief.
  const speakOrPress = async (n: number, words: string | null, press: (memory: Memory, words: string | null) => Memory) => {
    const memory = memoryOf(n)
    if (words !== null && memory.session !== null) return io.workers.send(memory.session, words)
    if (isRunning(memory.session) || memory.pending) return
    const next = press(memory, words)
    const lane = lanes.find((lane) => lane.name === (press === presses.review ? "review" : "fix"))!
    const pr = prOf(n)
    if (!pr) throw new Error(`PR #${n} is no longer on the board. Refresh and try again.`)
    const reasons = stops(lane.rules, { ...pr, memory: next }, io.settings.me)
    if (reasons.length && words !== null) { await write(n, next); quicken(); return }
    if (reasons.length) throw new Error(`Cannot ${lane.name} #${n}: ${reasons.map((rule) => rule.reason).join(", ")}. Refresh the PR and try again.`)
    if (memory.pending) return
    beforePress.set(n, memory)
    await write(n, { ...next, pending: lane.name as "fix" | "review", actionError: null })
    quicken()
  }

  const actions = {
    fix:       (n: number, words: string | null = null) => speakOrPress(n, words, presses.fix),
    review:    (n: number, words: string | null = null) => speakOrPress(n, words, presses.review),
    send:      (n: number, words: string) => speakOrPress(n, words, presses.fix),
    answer:    (n: number, text: string) => write(n, presses.answer(memoryOf(n), text)),
    mute:      (n: number) => {
      const pr = prOf(n)
      return write(n, presses.mute(memoryOf(n), pr?.gh.head ?? "", pr !== undefined && isMine.holds(pr, io.settings.me)))
    },
    unmute:    (n: number) => write(n, presses.unmute(memoryOf(n))),
    watch:     (n: number, how: Watch) => write(n, presses.watch(memoryOf(n), how)),
    unwatch:   (n: number) => write(n, presses.unwatch(memoryOf(n))),
    discard:   (n: number) => write(n, presses.discard(memoryOf(n))),
    stop:      async (n: number) => {
      const session = memoryOf(n).session
      if (isRunning(session)) await io.workers.stop(session!)
      beforePress.delete(n)
      await write(n, presses.stopped(memoryOf(n), isRunning(session)))
    },
    // A draft of a head that moved is never posted: the reviewer looks at the diff since, and the draft waits for its replacement.
    post:      async (n: number) => {
      const pr = prOf(n)
      const draft = memoryOf(n).draft
      if (pr === undefined || draft === null) throw new Error(`#${n} has no draft to post`)
      if (draft.head !== pr.gh.head) {
        const reviewing = underMode(pr, state.switches.reviewing)
        return write(n, remember(pr.memory, await startReviewer(reviewing, io, rereviewBrief(reviewing, draft))))
      }
      await postReview(pr, draft, io)
      await write(n, presses.postDone(memoryOf(n), draft.head))
      quicken()
    },
    setDraft: async (n: number, draft: boolean) => {
      const pr = prOf(n)
      if (!pr || !isMine.holds(pr, io.settings.me)) throw new Error("Only your pull requests can be changed between draft and ready here.")
      if (!io.github.setDraft) throw new Error("Changing draft status is unavailable. Refresh and try again.")
      await io.github.setDraft(n, draft)
      state = { ...state, prs: state.prs.map((item) => item.gh.number === n ? { ...item, gh: { ...item.gh, isDraft: draft } } : item) }
      quicken()
    },
    autoMerge: async (n: number, on: boolean) => { await io.github.autoMerge(n, on); quicken() },
    // A Worker that opened the PR hands its session over: the PR is watched from that session on.
    adopt:     (n: number, session: Session) => write(n, presses.adopt(memoryOf(n), session)),
    setSwitch,
  }

  return { read, rows, load, refresh, quicken, tick, isRefreshDue, restingUntil, actions }
}
