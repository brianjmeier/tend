import { describe, expect, test } from "bun:test"

import type { SessionAskRequest } from "tend"

import { ANSWERS, climb, climbOne, RUNGS, type LadderIo } from "./ladder"
import { BRIAN_WORKING_HOURS, createWorkingHours } from "./lib/working-hours"
import { emptyLedger, engineFor } from "./lib/rules-engine"
import { NO_CLIMB, NO_LADDER, type Ladder, type PullRequest } from "./memory"
import { progressOf, QUEUED_BUDGET_MS, reviewWaitedHoursOf, WAITING_FOR_REVIEW } from "./progress"
import { reviewersByRuleOf, ruleOf, type ReviewerRule } from "./reviewer-rule"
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

const SELF_REVIEWED = { landing: { by: "self-review" as const, land: true, why: "clean" } }
const readyPr = (number: number): PullRequest => {
  const pr = prOf({ ci: "green", reviewBot: "reviewedHead", remembered: SELF_REVIEWED })
  return { ...pr, gh: { ...pr.gh, number, title: `Ready ${number}`, url: `https://github.com/acme/app/pull/${number}` } }
}
const GAVE_UP = "gave up · nothing changed"
/** A ready PR whose fixer gave up for good at its head: a stall only Brian can move. */
const stuckPr = (number: number): PullRequest => {
  const pr = readyPr(number)
  return withMemory(pr, { failures: { ...pr.memory.failures, fix: { at: pr.gh.head, count: 4, why: "nothing changed", retryable: false, by: "worker", limitsKnown: true } } })
}

type Fake = { io: LadderIo; calls: string[]; asks: SessionAskRequest[]; withdrawn: { ask: string; why: string }[]; open: string[]; warned: string[]; saved: (n?: number) => Ladder; tick: (ms: number) => void; answer: (value: string, ask?: string) => void }
const fakeIo = (): Fake => {
  let now = START
  const saved = new Map<number, Ladder>()
  let answer: string | null = null
  const answers = new Map<string, string>()
  const calls: string[] = []
  const asks: SessionAskRequest[] = []
  const withdrawn: { ask: string; why: string }[] = []
  const open: string[] = []
  const warned: string[] = []
  const did = (what: string) => async (n: number | PullRequest) => { calls.push(`${what} #${typeof n === "number" ? n : n.gh.number}`) }
  const io: LadderIo = {
    now: () => now,
    hoursAfter: (at) => at + 24 * 60 * MINUTE_MS,
    describe: (at) => new Date(at).toISOString(),
    retry: async (n, lane) => { calls.push(`retry ${lane} #${n}`) },
    selfReview: did("self-review"),
    markReady: did("mark ready"),
    skipBot: did("skip the review bot"),
    startFixer: async (n, words) => { calls.push(words === null ? `start a fixer #${n}` : `start a fixer #${n}: ${words}`) },
    askHolder: did("ask the lease holder"),
    ask: async (request) => {
      asks.push(request)
      open.push(`ask-${asks.length}`)
      return { id: `ask-${asks.length}` }
    },
    answerOf: (ask) => answers.get(ask) ?? answer,
    isOpen: (ask) => open.includes(ask),
    withdraw: async (ask, why) => {
      withdrawn.push({ ask, why })
      if (!open.includes(ask)) return false
      open.splice(open.indexOf(ask), 1)
      return true
    },
    openAsks: () => open,
    answered: {
      fixer: async (n, words) => { calls.push(`answered: fixer #${n} ${words ?? ""}`.trim()) },
      ready: did("answered: mark ready"),
      close: did("answered: close"),
      mute: did("answered: mute"),
      requestReview: async (n, reviewers) => { calls.push(`request review from ${reviewers.join(", ")} #${n}`) },
    },
    save: async (n, ladder) => { saved.set(n, ladder) },
    warn: (line) => { warned.push(line) },
  }
  return { io, calls, asks, withdrawn, open, warned, saved: (n = 1) => saved.get(n) ?? NO_LADDER, tick: (ms) => { now += ms }, answer: (value, ask) => { if (ask === undefined) answer = value; else answers.set(ask, value) } }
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
    expect(render(once)).toMatchObject({ plate: "stuck", headline: "draft on main · starting self-review · stalled 0m" })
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

  test("a lease held by another session asks that session once when it lets go, never Brian, and the PR waits while it is asked", async () => {
    const pr = { ...prOf({ ci: "green", reviewBot: "reviewedHead" }), heldElsewhere: { holder: { kind: "session" as const, id: "sess-other", name: "golden-stork" }, verbs: [], since: NOW } }
    const fake = fakeIo()
    const stalled = await climbFor(pr, fake, 1)
    expect(progressOf(stalled, DEV, START)).toMatchObject({ kind: "stalled", reason: "its lease is with golden-stork" })
    const asked = await climbFor(stalled, fake, 10)
    expect(fake.calls).toEqual(["ask the lease holder #1"])
    expect(fake.asks).toEqual([])
    expect(progressOf(asked, DEV, START)).toMatchObject({ kind: "waiting", reason: "asked golden-stork for its lease", since: null })
    const handedOn = { ...asked, heldElsewhere: { holder: { kind: "session" as const, id: "sess-next", name: "quiet-heron" }, verbs: [], since: new Date(START + 60 * MINUTE_MS).toISOString() } }
    await climbFor(handedOn, fake, 2)
    expect(fake.calls).toEqual(["ask the lease holder #1", "ask the lease holder #1"])
  })

  test("the holder's own pushes never make the ladder ask it again for the same lease", async () => {
    const pr = { ...prOf({ ci: "green", reviewBot: "reviewedHead" }), heldElsewhere: { holder: { kind: "session" as const, id: "sess-other", name: "golden-stork" }, verbs: [], since: NOW } }
    const fake = fakeIo()
    const asked = await climbFor(pr, fake, 3)
    expect(fake.calls).toEqual(["ask the lease holder #1"])
    const pushed = { ...asked, gh: { ...asked.gh, head: "f00dfeed", reviewBotReviewedAt: "f00dfeed" } }
    const after = await climbFor(pushed, fake, 4)
    expect(fake.calls).toEqual(["ask the lease holder #1"])
    expect(progressOf(after, DEV, START)).toMatchObject({ kind: "waiting", reason: "asked golden-stork for its lease" })
  })

  test("a lease held by a station no session speaks for shows on the PR and asks no one", async () => {
    const pr = { ...prOf({ ci: "green", reviewBot: "reviewedHead" }), heldElsewhere: { holder: { kind: "station" as const, id: "workers" }, verbs: [], since: NOW } }
    const fake = fakeIo()
    const stalled = await climbFor(pr, fake, 4)
    expect(fake.calls).toEqual([])
    expect(fake.asks).toEqual([])
    expect(render(stalled)).toMatchObject({ plate: "stuck", headline: "its lease is with the workers station · nothing left to try · stalled 0m" })
  })

  describe("fixer work never asks Brian", () => {
    const FIXER_WORK: readonly [string, Omit<WorldPull, "number">][] = [
      ["CI failing", { ci: "failing", reviewBot: "reviewedHead" }],
      ["changes requested", { ci: "green", reviewBot: "reviewedHead", changesRequestedBy: ["reviewer-alpha"] }],
      ["conflicts", { ci: "green", reviewBot: "reviewedHead", hasConflicts: true }],
    ]
    for (const [reason, pull] of FIXER_WORK) {
      test(`${reason}: the ladder starts a fixer, and once it has, the reason shows on the PR without a question`, async () => {
        const pr = withMemory(prOf(pull), { mode: "on" })
        expect(progressOf(pr, DEV, START)).toMatchObject({ kind: "stalled", reason })
        const fake = fakeIo()
        const tried = await climbFor(pr, fake, 6)
        expect(fake.calls).toEqual(["start a fixer #1"])
        expect(fake.asks).toEqual([])
        expect(render(tried).headline).toStartWith(`${reason} · nothing left to try`)
      })

      test(`${reason} with fixing off: no fixer and no question`, async () => {
        const fake = fakeIo()
        await climbFor(withMemory(prOf(pull), { mode: "off" }), fake, 6)
        expect(fake.calls).toEqual([])
        expect(fake.asks).toEqual([])
      })
    }

    test("CI running past its budget starts a fixer told to find what holds CI, and asks nothing", async () => {
      const pr = withMemory(prOf({ ci: "running", reviewBot: "reviewedHead", headAgeMinutes: 180 }), { mode: "on" })
      expect(progressOf(pr, DEV, START)).toMatchObject({ kind: "stalled", reason: "CI running past its budget" })
      const fake = fakeIo()
      await climbFor(pr, fake, 6)
      expect(fake.calls).toEqual(["start a fixer #1: CI has run past its budget at this head without finishing. Find what holds it (a hung, queued or missing check) and get it green."])
      expect(fake.asks).toEqual([])
    })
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
    expect(ask?.questions[0]?.options.map((option) => option.label)).toEqual([ANSWERS.fixer, ANSWERS.ready, ANSWERS.reviewers, ANSWERS.close, ANSWERS.mute, ANSWERS.park])
    expect(render(asked)).toMatchObject({ plate: "needsYou", headline: "gave up · nothing changed · asked you" })
    fake.answer(ANSWERS.ready)
    await climbFor(asked, fake, 2)
    expect(fake.calls).toEqual(["answered: mark ready #1"])
    expect(fake.asks).toHaveLength(1)
  })

  test("words of Brian's own instead of an option start a fixer with them", async () => {
    const fake = fakeIo()
    const asked = await climbFor(stuckPr(1), fake, 2)
    expect(fake.asks).toHaveLength(1)
    fake.answer("Rebase it onto main and drop the stray commit")
    await climbFor(asked, fake, 1)
    expect(fake.calls).toEqual(["answered: fixer #1 Rebase it onto main and drop the stray commit"])
  })
})

describe("a ready PR nobody approved and nobody was asked to review", () => {
  test("waits for review: not stalled, with no deadline", () => {
    expect(progressOf(readyPr(1), DEV, START)).toMatchObject({ kind: "waiting", reason: WAITING_FOR_REVIEW, since: null })
  })

  test("is never asked about and never sent to a reviewer by itself, however long it waits", async () => {
    const fake = fakeIo()
    const waited = await climbFor(readyPr(1), fake, 3)
    fake.tick(48 * 60 * MINUTE_MS)
    await climbFor(waited, fake, 3)
    expect(fake.calls).toEqual([])
    expect(fake.asks).toEqual([])
  })

  test("a question still open from when it counted as stalled is withdrawn", async () => {
    const fake = fakeIo()
    const pr = readyPr(1)
    const left: Ladder = { ...NO_LADDER, head: pr.gh.head, stalledSince: START, tried: [{ rung: "ask", at: START }], asked: { id: "ask:old", head: pr.gh.head, at: START, why: "no reviewer asked", answer: null, replaces: [] } }
    fake.open.push("ask:old")
    await climbFor({ ...pr, climb: { ...pr.climb, ladder: left } }, fake, 1)
    expect(fake.withdrawn).toEqual([{ ask: "ask:old", why: `no longer needed: #1 is no longer stalled: ${WAITING_FOR_REVIEW}` }])
    expect(fake.saved().asked).toBeNull()
  })
})

describe("PRs stalled for the same reason in one pass", () => {
  const passOver = async (prs: readonly PullRequest[], fake: Fake): Promise<PullRequest[]> => {
    await climb(prs, DEV, fake.io)
    fake.tick(30_000)
    return prs.map((pr) => ({ ...pr, climb: { ...pr.climb, ladder: fake.saved(pr.gh.number) } }))
  }

  test("are asked about in one question listing each, and answering “Request review from bob” for all requests bob on every one", async () => {
    const fake = fakeIo()
    const stalled = await passOver([stuckPr(4094), stuckPr(4095), stuckPr(4096)], fake)
    const asked = await passOver(stalled, fake)
    expect(fake.asks).toHaveLength(1)
    const context = fake.asks[0]?.context ?? ""
    for (const n of [4094, 4095, 4096]) {
      expect(context).toContain(`#${n} “Ready ${n}” (https://github.com/acme/app/pull/${n})`)
      expect(fake.saved(n).asked?.id).toBe("ask-1")
    }
    await passOver(asked, fake)
    expect(fake.asks).toHaveLength(1)
    fake.answer("Request review from bob for all")
    await passOver(asked, fake)
    expect(fake.calls).toEqual(["request review from bob #4094", "request review from bob #4095", "request review from bob #4096"])
  })

  test("an answer naming some of them acts on those alone", async () => {
    const fake = fakeIo()
    const asked = await passOver(await passOver([stuckPr(4094), stuckPr(4095)], fake), fake)
    fake.answer("Request review from @bob, carol on #4095")
    await passOver(asked, fake)
    expect(fake.calls).toEqual(["request review from bob, carol #4095"])
  })
})

describe("open questions asked one PR at a time", () => {
  test("are replaced by one question for their reason, which withdraws them, and an answer that reached an old one first still runs for its PR", async () => {
    const fake = fakeIo()
    const askedAlone = (n: number, id: string): PullRequest => {
      const pr = stuckPr(n)
      return { ...pr, climb: { ...pr.climb, ladder: { ...NO_LADDER, head: pr.gh.head, tried: [{ rung: "ask", at: START }], asked: { id, head: pr.gh.head, at: START, why: GAVE_UP, answer: null, replaces: [] } } } }
    }
    const prs = [askedAlone(4094, "old-4094"), askedAlone(4095, "old-4095")]
    fake.open.push("old-4094", "old-4095")
    await climb(prs, DEV, fake.io)
    expect(fake.asks).toHaveLength(1)
    expect(fake.asks[0]?.context).toContain("#4094")
    expect(fake.asks[0]?.context).toContain("#4095")
    for (const n of [4094, 4095]) expect(fake.saved(n).asked).toMatchObject({ id: "ask-1", replaces: [`old-${n}`] })
    expect(fake.withdrawn).toEqual([{ ask: "old-4094", why: "asked again together with #4094, #4095" }, { ask: "old-4095", why: "asked again together with #4094, #4095" }])
    const merged = prs.map((pr) => ({ ...pr, climb: { ...pr.climb, ladder: fake.saved(pr.gh.number) } }))
    await climb(merged, DEV, fake.io)
    expect(fake.asks).toHaveLength(1)
    fake.answer(ANSWERS.close, "old-4095")
    await climb(merged, DEV, fake.io)
    expect(fake.calls).toEqual(["answered: close #4095"])
  })
})

describe("questions of the ladder's that no PR stands on", () => {
  test("are withdrawn on the next pass, while the ones a PR stands on, as its question or one it replaced, stay", async () => {
    const fake = fakeIo()
    const pr = stuckPr(4101)
    const standing: Ladder = { ...NO_LADDER, head: pr.gh.head, stalledSince: START, tried: [{ rung: "ask", at: START }], asked: { id: "ask:standing", head: pr.gh.head, at: START, why: GAVE_UP, answer: null, replaces: ["ask:replaced"] } }
    fake.open.push("ask:standing", "ask:replaced", "ask:of-a-closed-pr", "ask:forgotten")
    await climb([{ ...pr, climb: { ...pr.climb, ladder: standing } }], DEV, fake.io)
    expect(fake.withdrawn).toEqual([{ ask: "ask:of-a-closed-pr", why: "no longer needed" }, { ask: "ask:forgotten", why: "no longer needed" }])
    expect(fake.asks).toEqual([])
  })

  test("a withdraw nobody could carry out leaves the PR's question remembered, to try again", async () => {
    const fake = fakeIo()
    const asked = await climbFor(stuckPr(1), fake, 2)
    expect(asked.climb.ladder.asked).toMatchObject({ id: "ask-1", answer: null })
    const moved = { ...asked, gh: { ...asked.gh, head: "f00dfeed" } }
    await climbOne(moved, DEV, { ...fake.io, withdraw: async () => false })
    expect(fake.saved().asked).toMatchObject({ id: "ask-1" })
  })

  test("a question withdrawn earlier in the same pass is not withdrawn again, though the board's list still shows it", async () => {
    const fake = fakeIo()
    const asked = await climbFor(stuckPr(1), fake, 2)
    const moved = { ...asked, gh: { ...asked.gh, head: "f00dfeed" } }
    await climb([moved], DEV, { ...fake.io, openAsks: () => ["ask-1"] })
    expect(fake.withdrawn).toEqual([{ ask: "ask-1", why: "no longer needed: #1's head moved to f00dfee" }])
  })
})

describe("a question no board holds any more", () => {
  test("is let go when its lead session is gone, and the PR is asked again without a warning each pass", async () => {
    const fake = fakeIo()
    const asked = await climbFor(stuckPr(1), fake, 2)
    expect(asked.climb.ladder.asked).toMatchObject({ id: "ask-1" })
    fake.open.splice(0)
    const again = await climbFor(asked, fake, 3)
    expect(fake.asks).toHaveLength(2)
    expect(again.climb.ladder.asked).toMatchObject({ id: "ask-2", answer: null })
    expect(fake.warned).toEqual([])
  })

  test("a PR missing from one pass, whose question the sweep withdrew, is asked again when it comes back", async () => {
    const fake = fakeIo()
    const once = (prs: readonly PullRequest[]) => climb(prs, DEV, fake.io)
    await once([stuckPr(1)])
    await once([{ ...stuckPr(1), climb: { ...NO_CLIMB, ladder: fake.saved() } }])
    expect(fake.saved().asked).toMatchObject({ id: "ask-1" })
    await once([])
    expect(fake.withdrawn).toEqual([{ ask: "ask-1", why: "no longer needed" }])
    await once([{ ...stuckPr(1), climb: { ...NO_CLIMB, ladder: fake.saved() } }])
    await once([{ ...stuckPr(1), climb: { ...NO_CLIMB, ladder: fake.saved() } }])
    expect(fake.asks).toHaveLength(2)
    expect(fake.saved().asked).toMatchObject({ id: "ask-2", answer: null })
  })
})

describe("questions left open for fixer work", () => {
  test("are never merged into a new question to Brian, even on a Tend that cannot withdraw them", async () => {
    const fake = fakeIo()
    const leftOpen = (n: number): PullRequest => {
      const pr = withMemory({ ...prOf({ ci: "failing", reviewBot: "reviewedHead" }), gh: { ...prOf({}).gh, number: n, isCiFailing: true } }, { mode: "off" })
      fake.open.push(`old-${n}`)
      return { ...pr, climb: { ...pr.climb, ladder: { ...NO_LADDER, head: pr.gh.head, stalledSince: START, tried: [{ rung: "ask", at: START }], asked: { id: `old-${n}`, head: pr.gh.head, at: START, why: "CI failing", answer: null, replaces: [] } } } }
    }
    await climb([leftOpen(4094), leftOpen(4095)], DEV, { ...fake.io, withdraw: null })
    expect(fake.asks).toEqual([])
  })
})

describe("a stalled row's words", () => {
  test("lead with the reason, put how long last, and never read a bare “stalled”", async () => {
    const fake = fakeIo()
    const once = await climbFor(stuckPr(1), fake, 1)
    expect(render(once).headline).toBe(`${GAVE_UP} · asking you · stalled 0m`)
    const asked = await climbFor(once, fake, 1)
    const headline = render(asked).headline
    expect(headline.startsWith(GAVE_UP)).toBe(true)
    expect(headline).toContain("asked you")
    expect(headline).not.toBe("stalled")
  })
})

describe("a pending press that never started", () => {
  test("is asked about once its queue budget runs out, and the question stays open until something real changes", async () => {
    const pr = withMemory(readyPr(1), { pending: "fix" })
    const fake = fakeIo()
    const queued = await climbFor(pr, fake, 1)
    expect(progressOf(queued, DEV, START)).toMatchObject({ kind: "waiting", reason: "queued" })
    fake.tick(QUEUED_BUDGET_MS)
    const asked = await climbFor(queued, fake, 3)
    expect(fake.asks).toHaveLength(1)
    expect(asked.climb.ladder.asked).toMatchObject({ why: "pending fix never started", answer: null })
    await climbFor(asked, fake, 200)
    expect(fake.withdrawn).toEqual([])
    expect(fake.asks).toHaveLength(1)
    expect(render(asked).plate).toBe("needsYou")
  })
})

describe("a draft stacked on an open parent", () => {
  test("waits for its parent even while it owes a fix: that fix is the fix lane's, not a stall", () => {
    const parent = { ...prOf({}), gh: { ...prOf({}).gh, number: 3995, isMerged: false } }
    const draft = withMemory(prOf({ isDraft: true, ci: "green", changesRequestedBy: ["reviewer-alpha"] }), { mode: "on" })
    const stacked = { ...draft, gh: { ...draft.gh, number: 3997, baseRef: "brian/the-parent" }, parent }
    expect(progressOf(stacked, DEV, START)).toMatchObject({ kind: "waiting", reason: "lands after #3995" })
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
  test("is never readied by the ladder, even with self-review landed and CI green, and a draft on main is never a question: it shows as one", async () => {
    const adr = prOf({ isDraft: true, isAdr: true, ci: "green", remembered: { landing: { by: "self-review", land: true, why: "clean" } } })
    const fake = fakeIo()
    const tried = await climbFor(adr, fake, 3)
    expect(fake.calls).toEqual([])
    expect(fake.asks).toEqual([])
    expect(render(tried)).toMatchObject({ plate: "stuck", headline: "draft on main · nothing left to try · stalled 0m" })
  })
})

describe("Brian's reviewer rule", () => {
  const TARUN = ruleOf({ logins: ["@tarun"], project: null }, [], START, "brian")
  const readyGreen = { ci: "green" as const, reviewBot: "reviewedHead" as const }
  const ruled = (pr: PullRequest, rule: ReviewerRule | null, project = "unfiled"): PullRequest =>
    ({ ...pr, climb: { ...pr.climb, reviewersByRule: reviewersByRuleOf(rule, pr.gh.author, project) } })
  const numbered = (n: number, pull: Omit<WorldPull, "number">): PullRequest => {
    const pr = prOf(pull)
    return { ...pr, gh: { ...pr.gh, number: n } }
  }

  type Many = { io: LadderIo; calls: string[]; asks: SessionAskRequest[]; withdrawn: Fake["withdrawn"]; ladders: Map<number, Ladder> }
  const manyIo = (): Many => {
    const one = fakeIo()
    const ladders = new Map<number, Ladder>()
    return { io: { ...one.io, save: async (n, ladder) => { ladders.set(n, ladder) } }, calls: one.calls, asks: one.asks, withdrawn: one.withdrawn, ladders }
  }
  const after = (prs: readonly PullRequest[], many: Many): PullRequest[] =>
    prs.map((pr) => ({ ...pr, climb: { ...pr.climb, ladder: many.ladders.get(pr.gh.number) ?? pr.climb.ladder } }))

  test("with no rule, a ready, green PR with no reviewer gets no request and no question: it waits for review", async () => {
    const fake = fakeIo()
    const waited = await climbFor(ruled(prOf(readyGreen), null), fake, 2)
    expect(fake.calls).toEqual([])
    expect(fake.asks).toEqual([])
    expect(progressOf(waited, DEV, START)).toMatchObject({ kind: "waiting", reason: WAITING_FOR_REVIEW })
  })

  test("set, it requests tarun on every ready, green PR of Brian's with no reviewer on the same pass, and each reads Waiting “review asked”; a draft or a red-CI PR gets nothing", async () => {
    const prs = [numbered(1, readyGreen), numbered(2, readyGreen), numbered(3, { ...readyGreen, isDraft: true }), numbered(4, { ci: "failing" }), numbered(5, { ...readyGreen, requestedReviewers: ["alice"] }), numbered(6, { ...readyGreen, isApproved: true })].map((pr) => ruled(pr, TARUN))
    const many = manyIo()
    await climb(prs, DEV, many.io)
    expect(many.calls).toEqual(["request review from tarun #1", "request review from tarun #2"])
    for (const pr of after(prs, many).slice(0, 2)) expect(progressOf(pr, DEV, START)).toMatchObject({ kind: "waiting", reason: "review asked" })
    await climb(after(prs, many), DEV, many.io)
    expect(many.calls.filter((call) => call.startsWith("request review"))).toEqual(["request review from tarun #1", "request review from tarun #2"])
  })

  test("a PR that turns from draft to ready and green gets tarun on the next pass, without stalling first", async () => {
    const fake = fakeIo()
    const draft = await climbFor(ruled(prOf({ ...readyGreen, isDraft: true }), TARUN), fake, 1)
    expect(fake.calls).toEqual([])
    const ready = ruled({ ...prOf(readyGreen), climb: { ...draft.climb, ladder: { ...draft.climb.ladder, stalledSince: null, quietSince: null } } }, TARUN)
    await climbFor(ready, fake, 1)
    expect(fake.calls).toEqual(["request review from tarun #1"])
  })

  test("narrowed to project P, it requests only on PRs filed under P", async () => {
    const narrowed = ruleOf({ logins: ["tarun"], project: "p" }, [{ id: "p", name: "Payments" }, { id: "q", name: "Quotes" }], START, "brian")
    const prs = [ruled(numbered(1, readyGreen), narrowed, "p"), ruled(numbered(2, readyGreen), narrowed, "q"), ruled(numbered(3, readyGreen), narrowed, "unfiled")]
    const many = manyIo()
    await climb(prs, DEV, many.io)
    expect(many.calls).toEqual(["request review from tarun #1"])
    expect(() => ruleOf({ logins: ["tarun"], project: "z" }, [{ id: "p", name: "Payments" }], START, "brian")).toThrow("No Linear project “z”")
    expect(() => ruleOf({ logins: ["not a login!"], project: null }, [], START, "brian")).toThrow("is not a GitHub login")
  })

  test("cleared, it requests no further reviewers, and the requests it made stay", async () => {
    const many = manyIo()
    const first = [ruled(numbered(1, readyGreen), TARUN)]
    await climb(first, DEV, many.io)
    const later = [ruled(numbered(2, readyGreen), null), ...after(first, many).map((pr) => ruled(pr, null))]
    await climb(later, DEV, many.io)
    expect(many.calls).toEqual(["request review from tarun #1"])
    expect(progressOf(after(later, many)[1]!, DEV, START)).toMatchObject({ kind: "waiting", reason: "review asked" })
  })

  const askedForBoth = async () => {
    const many = manyIo()
    const prs = [stuckPr(4067), stuckPr(4101)].map((pr) => ruled(pr, null))
    await climb(prs, DEV, many.io)
    await climb(after(prs, many), DEV, many.io)
    expect(many.asks).toHaveLength(1)
    for (const pr of after(prs, many)) expect(pr.climb.ladder.asked).toMatchObject({ id: "ask-1", why: GAVE_UP, answer: null })
    return { many, asked: after(prs, many) }
  }

  test("an open question for two PRs: a reviewer requested on one by hand withdraws it and asks again for the other alone", async () => {
    const { many, asked } = await askedForBoth()
    const [first, second] = asked
    const byHand = { ...first!, gh: { ...first!.gh, requestedReviewers: ["REDDITARUN"] } }
    await climb([byHand, second!], DEV, many.io)
    expect(many.withdrawn).toEqual([{ ask: "ask-1", why: "no longer needed: #4067 is no longer stalled: review asked" }])
    expect(many.asks).toHaveLength(2)
    expect(many.asks[1]!.questions[0]!.question).toStartWith(`#4101 is stalled: ${GAVE_UP}.`)
    expect(many.ladders.get(4067)!.asked).toBeNull()
    expect(many.ladders.get(4101)!.asked).toMatchObject({ id: "ask-2", why: GAVE_UP, answer: null, replaces: [] })
  })

  test("the head moves on a PR with an open question: the question is withdrawn", async () => {
    const fake = fakeIo()
    const asked = await climbFor(stuckPr(1), fake, 2)
    expect(asked.climb.ladder.asked).toMatchObject({ id: "ask-1", answer: null })
    const moved = { ...asked, gh: { ...asked.gh, head: "f00dfeed" } }
    await climbFor(moved, fake, 1)
    expect(fake.withdrawn).toEqual([{ ask: "ask-1", why: "no longer needed: #1's head moved to f00dfee" }])
    expect(fake.saved().asked).toBeNull()
  })

  test("a withdrawn question takes the earlier questions it replaced with it, but not one another PR still stands on", async () => {
    const fake = fakeIo()
    const pr = stuckPr(4101)
    const asked: Ladder = { ...NO_LADDER, head: pr.gh.head, stalledSince: START, tried: [{ rung: "ask", at: START }], asked: { id: "ask:612274d4", head: pr.gh.head, at: START, why: GAVE_UP, answer: null, replaces: ["ask:65a216ba", "ask:1baa57b0"] } }
    const other = stuckPr(4107)
    const standing: Ladder = { ...NO_LADDER, head: other.gh.head, stalledSince: START, tried: [{ rung: "ask", at: START }], asked: { id: "ask:1baa57b0", head: other.gh.head, at: START, why: GAVE_UP, answer: null, replaces: [] } }
    const reviewed = { ...pr, gh: { ...pr.gh, requestedReviewers: ["alanpog"] }, climb: { ...pr.climb, ladder: asked } }
    fake.open.push("ask:612274d4", "ask:65a216ba", "ask:1baa57b0")
    await climb([reviewed, { ...other, climb: { ...other.climb, ladder: standing } }], DEV, fake.io)
    expect(fake.withdrawn.map((each) => each.ask)).toEqual(["ask:612274d4", "ask:65a216ba"])
    expect(fake.saved(4101).asked).toBeNull()
  })

  test("a Tend that cannot withdraw a question leaves it open, as before", async () => {
    const { many, asked } = await askedForBoth()
    const [first, second] = asked
    const byHand = { ...first!, gh: { ...first!.gh, requestedReviewers: ["REDDITARUN"] } }
    await climb([byHand, second!], DEV, { ...many.io, withdraw: null })
    expect(many.withdrawn).toEqual([])
    expect(many.asks).toHaveLength(1)
    expect(many.ladders.get(4101)!.asked).toMatchObject({ id: "ask-1", answer: null })
  })

  test("a login that is the PR's author is skipped", async () => {
    const both = ruleOf({ logins: ["tarun", "Brian"], project: null }, [], START, "brian")
    const fake = fakeIo()
    await climbFor(ruled(prOf(readyGreen), both), fake, 1)
    expect(fake.calls).toEqual(["request review from tarun #1"])
    const onlyAuthor = ruleOf({ logins: ["brian"], project: null }, [], START, "brian")
    expect(reviewersByRuleOf(onlyAuthor, "brian", "unfiled")).toEqual([])
  })
})
