import { describe, expect, test } from "bun:test"
import { explainRow, NO_FILING, rowOf, SITUATIONS, type PrFiling } from "./view"
import type { TicketKey } from "../projects"
import type { Holder } from "../pr-leases"
import { emptyLedger, engineFor, type Ledger } from "../rules-engine"
import { DEV, NOW, headOf, type WorldPull } from "./testing/world"
import { pullsOf } from "./testing/board"

import type { PullRequest, Switches } from "./memory"
const switches: Switches = { fixing: "off", reviewing: "off" }
const render = (pr: PullRequest, ledger: Ledger) => rowOf(pr, DEV, switches, Date.parse(NOW), ledger, NO_FILING, null)

test("an additional Facts-rooted row check explains its values without separate root registration", () => {
  const engine = engineFor<Parameters<typeof SITUATIONS.otherwise.value>[0]>()
  const check = engine.check("owesFix", "nothing owed", f => f.fix.outstanding.length > 0)
  const rows = SITUATIONS.rows
  SITUATIONS.rows = [engine.branch("Additional Facts check", [check], SITUATIONS.otherwise.value), ...rows]
  try {
    const [pr] = pullsOf({ now: NOW, prs: [{ number: 3801, author: DEV, ci: "failing" }] })
    const explanation = explainRow(pr!, DEV, switches, emptyLedger(), Date.parse(NOW))
    expect(explanation.matched).toBe("Additional Facts check")
    expect(explanation.checks[0]?.reads).toEqual([{ path: "fix.outstanding", kind: "list", length: 1 }])
    const [clear] = pullsOf({ now: NOW, prs: [{ number: 3801, author: DEV }] })
    expect(explainRow(clear!, DEV, switches, emptyLedger(), Date.parse(NOW)).passedOver[0]?.failed.reads).toEqual([
      { path: "fix.outstanding", kind: "list", length: 0 },
    ])
  } finally {
    SITUATIONS.rows = rows
  }
})

for (const fault of [{ ci: "failing" as const }, { hasConflicts: true }, { changesRequestedBy: ["reviewer-alpha"] }, { threads: [{ by: "reviewer-alpha" }] }, { dequeuedReason: "CI failed" }]) {
  test(`a resting own draft with ${JSON.stringify(fault)} is broken without changing its headline or press`, () => {
    const [pr] = pullsOf({ now: NOW, prs: [{ number: 3801, author: DEV, isDraft: true, ...fault }] })
    expect(render(pr!, emptyLedger())).toMatchObject({ plate: "yourDrafts", press: null, state: "broken", headline: "draft", headlineTone: "none" })
  })
}

test("a fix that needs the person stays needs even with a bad gate", () => {
  const [pr] = pullsOf({ now: NOW, prs: [{ number: 3801, author: DEV, ci: "failing" }] })
  expect(render(pr!, emptyLedger())).toMatchObject({ plate: "needsYou", press: "fix", state: "needs", headline: "failing", headlineTone: "bad" })
})

test("a later PR reviewed here says the verdict even when the usual headline is a failed review", () => {
  const [pr] = pullsOf({ now: NOW, prs: [{ number: 3802, myReviewAt: headOf(3802), myVerdictAt: headOf(3802), myVerdict: "CHANGES_REQUESTED", isDraft: true, remembered: { hasGivenUpAtHead: true } }] })
  expect(render(pr!, emptyLedger())).toMatchObject({ plate: "later", state: "resting", press: null, headline: "requested changes at this head", headlineTone: "bad" })
})

test("a reviewed head with a new ask keeps its queued headline while review work remains owed", () => {
  const [pr] = pullsOf({ now: NOW, prs: [{ number: 3802, myReviewAt: headOf(3802), rereviewAsks: [{ id: "again", at: Date.parse(NOW) }] }] })
  const modes: Switches = { fixing: "off", reviewing: "on" }
  expect(rowOf(pr!, DEV, modes, Date.parse(NOW), emptyLedger(), NO_FILING, null)).toMatchObject({ plate: "later", headline: "automatic review queued", headlineTone: "none" })
})

test("the PR explanation carries the board row and actual PR-root and Facts-root read values", () => {
  const [pr] = pullsOf({ now: NOW, prs: [{ number: 3802, requestedReviewers: [DEV], ci: "failing" }] })
  const explanation = { row: explainRow(pr!, DEV, switches, emptyLedger(), Date.parse(NOW)) }
  expect(explanation.row.matched).toBe("Later")
  expect(explanation.row.passedOver.find(entry => entry.row === "Muted")?.failed.reads).toEqual([
    { path: "me", kind: "value", value: DEV },
    { path: "pr.gh.head", kind: "value", value: headOf(3802) },
    { path: "pr.memory.mutedAt", kind: "value", value: null },
  ])
  expect(explanation.row.passedOver.find(entry => entry.row === "Yours")?.failed.reads).toEqual([
    { path: "me", kind: "value", value: DEV },
    { path: "pr.gh.author", kind: "value", value: "reviewer-alpha" },
  ])
  for (const entry of explanation.row.passedOver) expect(Array.isArray(entry.failed.reads)).toBe(true)
})

test("a shown review row explains outstanding work from the Facts root", () => {
  const [pr] = pullsOf({ now: NOW, prs: [{ number: 3802, requestedReviewers: [DEV] }] })
  const explanation = { row: explainRow(pr!, DEV, switches, emptyLedger(), Date.parse(NOW)) }
  expect(explanation.row.matched).toBe("Asked you")
  expect(explanation.row.checks.find(check => check.name === "owesReview")?.reads).toEqual([
    { path: "review.outstanding", kind: "list", length: 1 },
  ])
})


test("explain includes the facts choosing broken and reviewed-here presentation rows", () => {
  const [own, other] = pullsOf({ now: NOW, prs: [
    { number: 3801, author: DEV, isDraft: true, ci: "failing" },
    { number: 3802, myReviewAt: headOf(3802) },
  ] })
  const broken = explainRow(own!, DEV, switches, emptyLedger(), Date.parse(NOW)).life
  expect(broken.matched).toBe("Broken")
  expect(broken.checks[0]?.reads).toEqual(expect.arrayContaining([
    { path: "state", kind: "value", value: "resting" },
    { path: "pr.gh.isCiFailing", kind: "value", value: true },
    { path: "pr.gh.author", kind: "value", value: DEV },
    { path: "me", kind: "value", value: DEV },
  ]))
  const reviewed = explainRow(other!, DEV, switches, emptyLedger(), Date.parse(NOW)).headline
  expect(reviewed.matched).toBe("Reviewed here")
  expect(reviewed.checks[0]?.reads).toEqual([
    { path: "plate", kind: "value", value: "later" },
    { path: "pr.gh.head", kind: "value", value: headOf(3802) },
    { path: "pr.gh.myLastReviewAt", kind: "value", value: headOf(3802) },
    { path: "review.outstanding", kind: "list", length: 0 },
  ])
  expect(explainRow(own!, DEV, switches, emptyLedger(), Date.parse(NOW)).headline.passedOver[0]?.failed.reads).toEqual(expect.arrayContaining([
    { path: "plate", kind: "value", value: "yourDrafts" },
  ]))
})


test("copied PR checks carry their evidence root into a view table", () => {
  const original = SITUATIONS.rows
  const yours = original.find(row => row.name === "Yours")!
  SITUATIONS.rows = [{ ...yours, checks: yours.checks.map(check => ({ ...check })) }]
  try {
    const [pr] = pullsOf({ now: NOW, prs: [{ number: 3801, author: DEV }] })
    const explanation = explainRow(pr!, DEV, switches, emptyLedger(), Date.parse(NOW))
    expect(explanation.matched).toBe("Yours")
    expect(explanation.checks.flatMap(check => check.reads)).toContainEqual({ path: "pr.gh.author", kind: "value", value: DEV })
    expect(explanation.checks.flatMap(check => check.reads).some(read => read.kind === "absent")).toBe(false)
  } finally {
    SITUATIONS.rows = original
  }
})

test("findings standing with Workers say how many are open; the row counts no rounds", () => {
  const [pr] = pullsOf({ now: NOW, prs: [{ number: 3803, author: DEV, remembered: { kept: { event: "REQUEST_CHANGES", summary: "s", findings: 2, why: "two findings" } } }] })
  const held = { ...pr!, memory: { ...pr!.memory, kept: { ...pr!.memory.kept!, land: false } } }
  expect(render(held, emptyLedger())).toMatchObject({ plate: "queued", state: "queued", headline: "self-review · 2 findings open" })
})

test("a running self-review says self-review", () => {
  const [bare] = pullsOf({ now: NOW, prs: [{ number: 3803, author: DEV }] })
  const pr = { ...bare!, memory: { ...bare!.memory, sessions: { "self-review": { id: "s", running: true, checkout: "", startedAt: 0, lastActiveAt: 0, heldBy: null } } } }
  expect(render(pr, emptyLedger())).toMatchObject({ headline: "self-review" })
})

const HOUR = 3_600_000
const leasedFix = (heldElsewhere: PullRequest["heldElsewhere"]): PullRequest => {
  const [pr] = pullsOf({ now: NOW, prs: [{ number: 3995, author: DEV, ci: "failing" }] })
  return { ...pr!, memory: { ...pr!.memory, pending: "fix" }, heldElsewhere, readAt: Date.parse(NOW) }
}
const takenAt = new Date(Date.parse(NOW) - 3 * HOUR).toISOString()

test("a fix queued behind a session's lease names the session, what it holds and for how long, and offers to open it", () => {
  const row = render(leasedFix({ holder: { kind: "session", id: "sess-1", name: "THE-6096 lead" }, verbs: ["rebase", "merge"], since: takenAt }), emptyLedger())
  expect(row.headline).toBe("Pending fix · its lease is with THE-6096 lead (rebase, merge) · 3h")
  expect(row.waits).toEqual(["its lease is with THE-6096 lead (rebase, merge) · 3h"])
  expect(row.leaseSession).toEqual({ id: "sess-1", name: "THE-6096 lead" })
})

test("a fix queued behind a station's lease names the station and offers no session", () => {
  const row = render(leasedFix({ holder: { kind: "station", id: "backlog" }, verbs: [], since: takenAt }), emptyLedger())
  expect(row.headline).toBe("Pending fix · its lease is with the backlog station · 3h")
  expect(row.leaseSession).toBeNull()
})

const leasedTo = (lease: PullRequest["lease"]): PullRequest => {
  const [pr] = pullsOf({ now: NOW, prs: [{ number: 3997, author: DEV }] })
  return { ...pr!, lease }
}

test("a row held by the PRs station carries the station as its lease holder", () => {
  expect(render(leasedTo({ holder: { kind: "station", id: "fixers" }, asks: [], idleSince: null, rules: [], notice: null, chain: "none", sessions: [], preview: null }), emptyLedger()).lease).toEqual({ holder: { kind: "station", name: "fixers" }, asks: [], idleSince: null, targets: [], blockers: [] })
})

test("a row held by a session carries the session's id and name", () => {
  expect(render(leasedTo({ holder: { kind: "session", id: "sess-1", name: "plucky-vole" }, asks: [], idleSince: null, rules: [], notice: null, chain: "none", sessions: [], preview: null }), emptyLedger()).lease).toEqual({ holder: { kind: "session", id: "sess-1", name: "plucky-vole" }, asks: [], idleSince: null, targets: [], blockers: [] })
})

test("a row held by a resting session carries when it came to rest", () => {
  expect(render(leasedTo({ holder: { kind: "session", id: "sess-1", name: "plucky-vole" }, asks: [], idleSince: NOW, rules: [], notice: null, chain: "none", sessions: [], preview: null }), emptyLedger()).lease).toEqual({ holder: { kind: "session", id: "sess-1", name: "plucky-vole" }, asks: [], idleSince: NOW, targets: [], blockers: [] })
})

test("a row whose lease no one holds carries a free lease", () => {
  expect(render(leasedTo({ holder: null, asks: [], idleSince: null, rules: [], notice: null, chain: "none", sessions: [], preview: null }), emptyLedger()).lease).toEqual({ holder: null, asks: [], idleSince: null, targets: [], blockers: [] })
})

test("a row with an open ask carries the asker and its why", () => {
  const ask = { pr: 3997, by: { kind: "session" as const, id: "sess-2", name: "plucky-vole" }, why: "push Pack 3", at: NOW }
  expect(render(leasedTo({ holder: { kind: "station", id: "fixers" }, asks: [ask], idleSince: null, rules: [], notice: null, chain: "none", sessions: [], preview: null }), emptyLedger()).lease).toEqual({ holder: { kind: "station", name: "fixers" }, asks: [{ id: "sess-2", name: "plucky-vole", why: "push Pack 3" }], idleSince: null, targets: [], blockers: [] })
})

test("a row with no lease carries none", () => {
  expect(render(leasedTo(null), emptyLedger()).lease).toBeNull()
})

const stuckTrouble ={ kind: "station" as const, lane: null, at: NOW, since: Date.parse(NOW), attempts: 5, retryable: false, why: "Could not write the landing", wait: 0, routed: true }
const withMemory = (pr: PullRequest, memory: Partial<PullRequest["memory"]>): PullRequest => ({ ...pr, memory: { ...pr.memory, ...memory } })
const mineWith = (over: Omit<WorldPull, "number">) => pullsOf({ now: NOW, prs: [{ number: 3964, author: DEV, ...over }] })[0]!

for (const [name, pr, plate, state] of [
  ["a PR with station trouble is Stuck", withMemory(mineWith({ ci: "green" }), { troubles: [stuckTrouble] }), "stuck", "broken"],
  ["a refused report is Stuck", mineWith({ ci: "failing", remembered: { refusal: "needs `land`" } }), "stuck", "broken"],
  ["a pending press held by a lease elsewhere is Queued", withMemory(mineWith({ ci: "failing" }), { pending: "fix" }), "queued", "queued"],
  ["a fix the station gave up on, with a fix press, is Needs you", mineWith({ ci: "failing", remembered: { hasGivenUpAtHead: true } }), "needsYou", "needs"],
  ["a PR with a running fixer stays Working", mineWith({ ci: "failing", remembered: { fix: { state: "running" } } }), "working", "working"],
] as const) {
  test(name, () => {
    expect(render(pr, emptyLedger())).toMatchObject({ plate, state })
  })
}

test("every Working row requires a live worker turn, or a stop, push or station write in flight", () => {
  const live = new Set(["isStopping", "isStationWriting", "isFixReleased", "isReviewRedone", "isJudgingEjection", "isReadingApprovals", "isSelfReviewing", "isFixing", "isSecondPassing", "isWorking"])
  const [pr] = pullsOf({ now: NOW, prs: [{ number: 3801, author: DEV, ci: "failing" }] })
  const rows = SITUATIONS.rows
  try {
    const working = rows.filter((row) => {
      SITUATIONS.rows = [{ ...row, checks: [] }]
      return render(pr!, emptyLedger()).plate === "working"
    })
    expect(working.map((row) => row.name).filter((name) => !rows.find((row) => row.name === name)!.checks.some((check) => live.has(check.name)))).toEqual([])
    expect(working.length).toBeGreaterThan(0)
  } finally {
    SITUATIONS.rows = rows
  }
})

test("a second-generation follow-up a PR filed says on its row that it waits for Brian's spec and why; a first-generation or refused one says nothing", () => {
  const [bare] = pullsOf({ now: NOW, prs: [{ number: 3801, author: DEV }] })
  const filed = (generation: number, state: "accepted" | "refused") => ({
    purpose: "followup" as const, event: `a7-${generation}`, attempt: 1,
    request: { title: `Add X${generation}`, placement: { kind: "backlog-default" as const }, flow: { kind: "file" as const }, filedAs: { kind: "followup" as const, fromPr: 3801, generation } },
    ...(state === "refused" ? { state, refusal: "No team." } : { state }),
  })
  const pr = { ...bare!, filings: [filed(2, "accepted"), filed(1, "accepted"), { ...filed(3, "refused") }] }
  expect(render(pr, emptyLedger()).followupsForSpec).toEqual(["“Add X2” waits for Brian's spec: this PR was itself built from a follow-up, so its follow-ups are not built at once"])
})

for (const by of ["fix", "self-review", "review"] as const) {
  test(`no row above Ready to land files an approved, clean PR of yours whose ${by} landed at this head`, () => {
    const [pr] = pullsOf({ now: NOW, prs: [{ number: 4101, author: DEV, ci: "green", isApproved: true, remembered: { landing: { by, land: true, why: "clean" } } }] })
    const original = SITUATIONS.rows
    const ready = original.findIndex(row => row.name === "Ready to land")
    try {
      const shadowing = original.slice(0, ready).filter(row => {
        SITUATIONS.rows = [row]
        return explainRow(pr!, DEV, switches, emptyLedger(), Date.parse(NOW)).matched === row.name
      }).map(row => row.name)
      expect(shadowing).toEqual([])
    } finally {
      SITUATIONS.rows = original
    }
    expect(explainRow(pr!, DEV, switches, emptyLedger(), Date.parse(NOW)).matched).toBe("Ready to land")
    expect(render(pr!, emptyLedger())).toMatchObject({ plate: "ready", press: "autoMerge" })
  })
}

describe("Give lease to… targets", () => {
  const candidate = (id: string, name: string, refs: { kind: string; id: string }[] = [], supervisor: string | null = null) => ({ id, name, title: null, refs, supervisor })
  const unrelated = Array.from({ length: 80 }, (_, index) => candidate(`sess-other-${index}`, `other-${index}`, [{ kind: "pr", id: `#${5000 + index}` }]))
  const sessions = [
    ...unrelated.slice(0, 40),
    candidate("sess-lead", "sage-yak", [{ kind: "fixers-lead", id: "fixers" }]),
    candidate("sess-boss", "gilded-egret"),
    candidate("sess-worker", "tawny-stork", [{ kind: "ticket", id: "THE-6124" }], "sess-boss"),
    candidate("sess-asker", "plucky-vole", [{ kind: "pr", id: "#3997" }]),
    ...unrelated.slice(40),
  ]
  const filing: PrFiling = { ...NO_FILING, builtTicketOf: () => "THE-6124" as TicketKey }
  const leased = (holder: Holder, asks: { by: { kind: "session"; id: string; name: string }; why: string }[]) =>
    rowOf(leasedTo({ holder, asks: asks.map((ask) => ({ pr: 3997, at: NOW, ...ask })), idleSince: null, rules: [], notice: null, chain: "none", sessions, preview: null }), DEV, switches, Date.parse(NOW), emptyLedger(), filing, null)

  test("the asker, the PR's Worker, its supervisor and the Fixers lead come first, each labelled, and no one else", () => {
    const row = leased({ kind: "station", id: "fixers" }, [{ by: { kind: "session", id: "sess-asker", name: "plucky-vole" }, why: "push Pack 3" }])
    expect(row.lease?.targets).toEqual([
      { id: "sess-asker", name: "plucky-vole", why: "asks: push Pack 3" },
      { id: "sess-worker", name: "tawny-stork", why: "works on #3997" },
      { id: "sess-boss", name: "gilded-egret", why: "supervises it" },
      { id: "sess-lead", name: "sage-yak", why: "Fixers lead" },
    ])
  })

  test("the holder and an asker that is not a live named session are left out", () => {
    const row = leased({ kind: "session", id: "sess-worker", name: "tawny-stork" }, [{ by: { kind: "session", id: "a94a4973-2b11-4c1f-9d2e-0123456789ab", name: "a94a4973-2b11-4c1f-9d2e-0123456789ab" }, why: "rebase" }])
    expect(row.lease?.targets.map((target) => target.id)).toEqual(["sess-asker", "sess-boss", "sess-lead"])
  })
})

test("an approved PR whose draft write has not landed reads as held, not ready: no Merge press, the unmet rules named", () => {
  const [pr] = pullsOf({ now: NOW, prs: [{ number: 3997, author: DEV, ci: "green", isApproved: true, recordedReviews: [{ id: "a", head: headOf(3997), by: "reviewer-alpha", state: "APPROVED", body: "LGTM" }] }] })
  const row = render({ ...pr!, lease: { rules: [{ words: "Merges after #4107", rule: "merges after #4107", met: false, setBy: "Brian" }], notice: null, holder: null, asks: [], idleSince: null, chain: "none", sessions: [], preview: null } }, emptyLedger())
  expect(row).toMatchObject({ headline: "held — Merges after #4107", press: null, next: "Merge · held — Merges after #4107" })
  expect(row.gates.find((gate) => gate.id === "land")?.facts).toEqual(["held"])
})
