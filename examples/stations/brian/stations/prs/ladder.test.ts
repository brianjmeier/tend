import { describe, expect, test } from "bun:test"

import type { SessionAskRequest } from "tend"

import { ANSWERS, climbOne, RUNGS, type LadderIo } from "./ladder"
import { BRIAN_WORKING_HOURS, createWorkingHours } from "./lib/working-hours"
import { emptyLedger, engineFor } from "./lib/rules-engine"
import { NO_CLIMB, NO_LADDER, type Ladder, type PullRequest } from "./memory"
import { progressOf, reviewWaitedHoursOf } from "./progress"
import { pullsOf } from "./testing/board"
import { DEV, ME, NOW, type WorldPull } from "./testing/world"
import { NO_FILING, rowOf } from "./view"

const START = Date.parse(NOW)
const MINUTE_MS = 60_000

const prOf = (pull: Omit<WorldPull, "number">, ladder: Ladder = NO_LADDER): PullRequest => {
  const [pr] = pullsOf({ now: NOW, prs: [{ number: 1, author: ME, ...pull }] })
  if (pr === undefined) throw new Error("no pull request")
  return { ...pr, readAt: START, climb: { ...NO_CLIMB, ladder } }
}

const withMemory = (pr: PullRequest, memory: Partial<PullRequest["memory"]>): PullRequest => ({ ...pr, memory: { ...pr.memory, ...memory } })

type Fake = { io: LadderIo; calls: string[]; asks: SessionAskRequest[]; saved: () => Ladder; tick: (ms: number) => void; answer: (value: string) => void }
const fakeIo = (): Fake => {
  let now = START
  let saved: Ladder = NO_LADDER
  let answer: string | null = null
  const calls: string[] = []
  const asks: SessionAskRequest[] = []
  const did = (what: string) => async (n: number | PullRequest) => { calls.push(`${what} #${typeof n === "number" ? n : n.gh.number}`) }
  const io: LadderIo = {
    now: () => now,
    hoursAfter: (at) => at + 24 * 60 * MINUTE_MS,
    describe: (at) => new Date(at).toISOString(),
    retry: async (n, lane) => { calls.push(`retry ${lane} #${n}`) },
    selfReview: did("self-review"),
    markReady: did("mark ready"),
    skipBot: did("skip the review bot"),
    startFixer: did("start a fixer"),
    ask: async (request) => {
      asks.push(request)
      return { id: `ask-${asks.length}` }
    },
    answerOf: () => answer,
    answered: {
      fixer: async (n, words) => { calls.push(`answered: fixer #${n} ${words ?? ""}`.trim()) },
      ready: did("answered: mark ready"),
      close: did("answered: close"),
      mute: did("answered: mute"),
    },
    save: async (_n, ladder) => { saved = ladder },
    warn: () => {},
  }
  return { io, calls, asks, saved: () => saved, tick: (ms) => { now += ms }, answer: (value) => { answer = value } }
}

/** Runs the ladder over the same PR facts for `passes` passes, 30s apart, carrying what it remembered. */
const climbFor = async (pr: PullRequest, fake: Fake, passes: number): Promise<PullRequest> => {
  let standing = pr
  for (let pass = 0; pass < passes; pass += 1) {
    await climbOne(standing, DEV, fake.io)
    standing = { ...standing, climb: { ...standing.climb, ladder: fake.saved() } }
    fake.tick(30_000)
  }
  return standing
}

const render = (pr: PullRequest) => rowOf(pr, DEV, { fixing: "on", reviewing: "on" }, START, emptyLedger(), NO_FILING, null)

describe("the unblock ladder", () => {
  test("a draft on main with green CI and no self-review starts self-review after one stalled pass, then is marked ready once self-review lands at its head", async () => {
    const draft = prOf({ isDraft: true, ci: "green" })
    expect(render(draft).plateLabel).toBe("Your drafts")
    const fake = fakeIo()
    const once = await climbFor(draft, fake, 1)
    expect(fake.calls).toEqual([])
    expect(render(once)).toMatchObject({ plate: "stuck", headline: "stalled 0m · draft on main · starting self-review" })
    const twice = await climbFor(once, fake, 1)
    expect(fake.calls).toEqual(["self-review #1"])
    const reviewed = { ...prOf({ isDraft: true, ci: "green", remembered: { landing: { by: "self-review", land: true, why: "clean" } } }), climb: twice.climb }
    await climbFor(reviewed, fake, 1)
    expect(fake.calls).toEqual(["self-review #1", "mark ready #1"])
  })

  test("CodeRabbit rate-limited past its budget is skipped, and the PR carries on without it", async () => {
    const pr = prOf({ ci: "green", reviewBot: "pending", headAgeMinutes: 120, lastCommitBy: ME })
    expect(progressOf(pr, DEV, START)).toMatchObject({ kind: "stalled", reason: "review bot down or rate-limited" })
    const fake = fakeIo()
    await climbFor(pr, fake, 3)
    expect(fake.calls).toEqual(["skip the review bot #1"])
    const within = prOf({ ci: "green", reviewBot: "pending", headAgeMinutes: 40, lastCommitBy: ME })
    expect(progressOf(within, DEV, START)).toMatchObject({ kind: "waiting", reason: "review bot running" })
  })

  test("changes requested with no fixer on it starts the fixer", async () => {
    const pr = withMemory(prOf({ ci: "green", changesRequestedBy: ["reviewer-alpha"] }), { mode: "on" })
    const fake = fakeIo()
    await climbFor(pr, fake, 2)
    expect(fake.calls).toEqual(["start a fixer #1"])
  })

  test("a lease held by another session passes over the reclaim rung, which R-239 now keeps for the PR's own sessions upstream, and the ladder asks Brian", async () => {
    const pr = { ...prOf({ ci: "green", reviewBot: "reviewedHead" }), heldElsewhere: { holder: { kind: "session" as const, id: "sess-other", name: "golden-stork" }, verbs: [], since: NOW } }
    const fake = fakeIo()
    const stalled = await climbFor(pr, fake, 1)
    const shown = engineFor<Parameters<typeof RUNGS.otherwise.value>[0]>().show(RUNGS, { pr: stalled, me: DEV, now: START, progress: progressOf(stalled, DEV, START) })
    expect(shown.passedOver).toContainEqual({ row: "Reclaim the lease", failed: { name: "isLeaseHeldByItsOwnSession", hold: "refused", reason: "its own sessions let go of its lease by themselves (R-239)" } })
    expect(shown.matched).toBe("Ask Brian")
  })

  test("a trouble retrying cannot fix asks Brian once, with concrete options; a second pass at the same head asks nothing; answering Mark ready marks it ready", async () => {
    const pr = withMemory(prOf({ isDraft: true, ci: "failing" }), { failures: { ...prOf({}).memory.failures, fix: { at: prOf({}).gh.head, count: 4, why: "nothing changed", retryable: false, by: "worker", limitsKnown: true } } })
    const fake = fakeIo()
    const asked = await climbFor(pr, fake, 4)
    expect(fake.calls).toEqual([])
    expect(fake.asks).toHaveLength(1)
    const [ask] = fake.asks
    expect(ask).toMatchObject({ waits: false, assumption: "Nothing changes on #1 until you answer." })
    expect(ask?.context).toContain("gave up · nothing changed")
    expect(ask?.questions[0]?.options.map((option) => option.label)).toEqual([ANSWERS.fixer, ANSWERS.ready, ANSWERS.close, ANSWERS.mute, ANSWERS.park])
    expect(render(asked)).toMatchObject({ plate: "needsYou", headline: "stalled · gave up · nothing changed · asked you" })
    fake.answer(ANSWERS.ready)
    await climbFor(asked, fake, 2)
    expect(fake.calls).toEqual(["answered: mark ready #1"])
    expect(fake.asks).toHaveLength(1)
  })

  test("words of Brian's own instead of an option start a fixer with them", async () => {
    const pr = prOf({ ci: "green", reviewBot: "reviewedHead" })
    const fake = fakeIo()
    const asked = await climbFor(pr, fake, 2)
    expect(fake.asks).toHaveLength(1)
    fake.answer("Rebase it onto main and drop the stray commit")
    await climbFor(asked, fake, 1)
    expect(fake.calls).toEqual(["answered: fixer #1 Rebase it onto main and drop the stray commit"])
  })
})

describe("a requested human review's deadline, in working hours", () => {
  const MONDAY_NOON_PT = Date.parse("2026-09-14T19:00:00Z")
  const reviewAsked = (pushedAt: string): PullRequest => {
    const pr = prOf({ ci: "green", reviewBot: "reviewedHead", requestedReviewers: ["reviewer-alpha"] })
    const headAgeMs = MONDAY_NOON_PT - Date.parse(pushedAt)
    return { ...pr, readAt: MONDAY_NOON_PT, gh: { ...pr.gh, headAgeMs }, climb: { ...NO_CLIMB, reviewWaitedHours: reviewWaitedHoursOf(headAgeMs, createWorkingHours(BRIAN_WORKING_HOURS), MONDAY_NOON_PT) } }
  }

  test("waits within 24 working hours of the head: the weekend and nights do not count", () => {
    expect(progressOf(reviewAsked("2026-09-11T19:00:00Z"), DEV, MONDAY_NOON_PT)).toMatchObject({ kind: "waiting", reason: "review asked" })
  })

  test("past 24 working hours it is stalled, naming how long the review was asked", () => {
    expect(progressOf(reviewAsked("2026-09-09T16:00:00Z"), DEV, MONDAY_NOON_PT)).toMatchObject({ kind: "stalled", reason: "review asked 30 working hours ago" })
  })
})

describe("an ADR draft", () => {
  test("is never readied by the ladder, even with self-review landed and CI green: it is asked about", async () => {
    const adr = prOf({ isDraft: true, isAdr: true, ci: "green", remembered: { landing: { by: "self-review", land: true, why: "clean" } } })
    const fake = fakeIo()
    await climbFor(adr, fake, 3)
    expect(fake.calls).toEqual([])
    expect(fake.asks).toHaveLength(1)
  })
})
