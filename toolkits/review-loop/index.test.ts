import { describe, expect, test } from "bun:test"

import { actsFor, defineRole, defineToolkit, getTendy, stampOf, type Answer, type ResultId, type Json, type Tend, type TendyId } from "tend"
import { garden } from "tend/testing"

import build from "../build/index"
import github from "../github/index"
import { answer, detailOf, ends, GRAPHQL, head as pullHead, ok, pull, signedIn, TEND, type Answered } from "../github/fixtures"
import pr from "../pr/index"
import { graphqlOk } from "../pr/fixtures"
import { FORKED_PULL } from "../pr/reviewing"
import review from "../review/index"
import reviewLoop, { FLOW_EVERY_MS, FLOW_NAME, landedLetter, LOOK_MS, notBelowWords, NOTHING_STARTED, notTenderWords, PLAN_TO_BUILDERS, reviewerGoneLetter, roundsLetter } from "./index"

const REMOTE = "https://github.com/o/r.git"

const PULLS = "https://api.github.com/repos/o/r/pulls"

const LINK = "https://github.com/o/r/pull/1"

const BASE = pullHead(0, 1)

const SEAM = defineToolkit({
  id: "seam",
  name: "Seam",
  settings: [],
  secrets: [],
  tools: {
    ask: { says: "Calls a tool.", input: { call: "string", input: { type: "schema", schema: {} } }, onlyReads: false, call: async (tend, input) => tend.call(input.call, input.input as Json) },
    take: { says: "Takes a pull request.", input: { owner: "string", repo: "string", number: "number" }, onlyReads: false, call: async (tend, input) => tend.call("pr.take", input as unknown as Json) },
  },
  listens: [],
  base: false,
  supervises: null,
  words: {},
  publishes: {},
  skills: [],
  components: {},
  results: [],
  ended: async () => {},
})

const role = (id: string, tools: readonly string[], worksIn: "folder" | "reading", board: string, carries: readonly string[]) =>
  defineRole({ id, tools, listens: [], skills: [], settings: [], secrets: [], board, helpers: [], carries, worksIn: { kind: worksIn }, programTools: "all", palette: "role-1", offeredFirst: false })

const LEAD = role("lead", ["seam.ask"], "folder", "review-loop.head", ["review-loop"])

const ROLES = [LEAD, role("builder", ["build.handIn", "build.stop", "seam.ask"], "folder", "board.garden", []), role("reviewer", ["review.post", "pr.view", "pr.logs"], "reading", "board.garden", []), role("fixer", ["seam.take"], "folder", "board.garden", [])]

const idOf = (tend: Tend): TendyId => {
  if (tend.caller.who.kind !== "tendy") throw new Error("not a Tendy")
  return tend.caller.who.tendy
}

const doneOf = (answered: Answer): { readonly [field: string]: Json } => {
  if (answered.kind !== "done") throw new Error(`not done: ${JSON.stringify(answered)}`)
  return answered.done as { readonly [field: string]: Json }
}

const refusedAs = (answered: Answer): readonly string[] => (answered.kind === "refused" ? [answered.refusal.kind.kind, answered.refusal.why] : [answered.kind])

const FINDING = { path: "src/shelf.ts", line: 4, body: "It drops the lid." }

type Shown = { readonly state?: string; readonly isDraft?: boolean; readonly ci?: "SUCCESS" | "PENDING" }

const loopGarden = () => {
  const g = garden({ toolkits: [reviewLoop, github, pr, build, review, SEAM], roles: ROLES })
  signedIn(g.world.processes, "t0ken")
  g.choose("repository", REMOTE)
  const lead = g.wear("lead")
  const head = idOf(lead)
  const entry = (id: TendyId) => getTendy(g.roster.roster(), id)
  const start = async (key: string, brief: string): Promise<TendyId> => {
    const builder = String(doneOf(await lead.call("review-loop.start", { key, brief })).started) as TendyId
    if (!g.record().starts.some((one) => one.tendy === builder && g.standsAt(builder) !== null)) g.worktree(builder, REMOTE)
    return builder
  }
  const numbers = new Map<TendyId, number>()
  const heads = new Map<TendyId, string>()
  const handIn = async (builder: TendyId, summary: string): Promise<Answer> => {
    const at = g.commitIn(builder)
    heads.set(builder, at)
    const known = numbers.get(builder)
    const number = known ?? numbers.size + 1
    numbers.set(builder, number)
    const open = known === undefined ? [] : [{ number, url: `https://github.com/o/r/pull/${number}`, isCrossRepository: false }]
    answer(g.world.http, ok({ data: { repository: { defaultBranchRef: { name: "main" }, branch: { target: { oid: at } }, pullRequests: { nodes: open } } } }))
    if (known === undefined) {
      answer(g.world.http, ok({ data: { repository: { head: { name: builder }, base: { name: "main" }, pullRequests: { nodes: [] } } } }))
      g.world.http.respond("POST", PULLS, ok({ number, html_url: `https://github.com/o/r/pull/${number}`, head: { sha: at } }))
    }
    return g.tendOf(builder).call("build.handIn", { branch: builder, head: at, summary })
  }
  const shownAt = (number: number, at: string, branch: string, shown: Shown): Answered =>
    detailOf({ ...pull(number, 1), id: `PR${number}`, headRefOid: at, headRefName: branch, baseRefOid: BASE, state: shown.state ?? "OPEN", isDraft: shown.isDraft ?? true, commits: { nodes: [{ commit: { statusCheckRollup: { state: shown.ci ?? "PENDING" } } }] } }, { login: TEND })
  const shows = (builder: TendyId, shown: Shown = {}): void => answer(g.world.http, shownAt(numbers.get(builder)!, heads.get(builder)!, builder, shown))
  const found = (builder: TendyId): void => {
    const number = numbers.get(builder)!
    answer(g.world.http, graphqlOk({ rateLimit: { cost: 1, remaining: 4000, resetAt: "2026-01-05T10:00:00Z" }, search: { issueCount: 1, nodes: [{ number, title: "Build it", url: `https://github.com/o/r/pull/${number}`, author: { login: TEND }, isDraft: true, headRefName: builder, baseRefName: "main", headRefOid: heads.get(builder)!, updatedAt: "2026-01-04T00:00:00Z", labels: { nodes: [] } }] } }))
  }
  const look = async (): Promise<void> => {
    await g.advance(LOOK_MS)
    await g.acted()
  }
  const reviewers = () => g.record().starts.filter((one) => String(one.role) === "reviewer").map((one) => one.tendy)
  const post = async (reviewer: TendyId, builder: TendyId, verdict: "approve" | "changes"): Promise<Answer> => {
    const posting = () => g.tendOf(reviewer).call("review.post", { head: heads.get(builder)!, verdict, summary: "Ran the shelf tests.", findings: verdict === "approve" ? [] : [FINDING] })
    const first = await posting()
    return first.kind === "done" ? first : posting()
  }
  const asked = (key: string) => g.record().asks.filter((one) => one.from === head && one.key === key)
  const toHead = () => g.record().mails.filter((one) => one.to === head).map((one) => one.body)
  const byHead = () => g.record().mails.filter((one) => one.by.kind === "tendy" && one.by.tendy === head)
  const readies = () => g.world.http.sent().filter((one) => one.url === GRAPHQL && new TextDecoder().decode(one.body).includes("markPullRequestReadyForReview")).length
  const flow = async (): Promise<Json> => doneOf(await lead.call("review-loop.flow", {})).flow ?? null
  const stepOf = (read: Json, tendy: TendyId): Json => ((read as { readonly nodes: readonly (readonly Json[])[] }).nodes.find((node) => node[1] === tendy) ?? [])[3] ?? null
  const reviewedRound = async (builder: TendyId): Promise<Json> => {
    const read = doneOf(await lead.call("seam.ask", { call: "build.handedIn", input: { of: builder } })).result
    return (read as { readonly round: Json } | null)?.round ?? null
  }
  const reviewing = async (key: string): Promise<Json> => (doneOf(await lead.call("seam.ask", { call: "review.reviewed", input: { key } })).reviewed as { readonly reviewer: Json } | null)?.reviewer ?? null
  return { g, lead, head, entry, start, handIn, shows, found, look, reviewers, post, asked, toHead, byHead, readies, flow, stepOf, reviewedRound, reviewing, heads, numbers }
}

const firstRound = async (loop: ReturnType<typeof loopGarden>, builder: TendyId, shown: Shown = {}): Promise<TendyId> => {
  await loop.handIn(builder, "Build the shelf")
  loop.found(builder)
  loop.shows(builder, shown)
  await loop.look()
  return loop.reviewers().at(-1)!
}

const changesAsked = async (loop: ReturnType<typeof loopGarden>, builder: TendyId, reviewer: TendyId): Promise<void> => {
  await loop.post(reviewer, builder, "changes")
  loop.shows(builder)
  await loop.look()
}

const nextRound = async (loop: ReturnType<typeof loopGarden>, builder: TendyId, summary: string): Promise<void> => {
  await loop.handIn(builder, summary)
  loop.shows(builder)
  await loop.look()
}

const approvedThenPushed = async (loop: ReturnType<typeof loopGarden>, builder: TendyId, reviewer: TendyId): Promise<string> => {
  await loop.post(reviewer, builder, "approve")
  loop.shows(builder)
  await loop.look()
  const pushed = loop.g.commitIn(builder)
  loop.heads.set(builder, pushed)
  loop.shows(builder, { ci: "SUCCESS" })
  loop.shows(builder, { ci: "SUCCESS" })
  await loop.look()
  return pushed
}

const postedOn = async (loop: ReturnType<typeof loopGarden>, reviewer: TendyId, builder: TendyId, verdict: "approve" | "changes"): Promise<readonly Json[]> => {
  loop.shows(builder, { ci: "SUCCESS" })
  loop.g.world.http.respond("POST", `${PULLS}/1/reviews`, ok({ id: 40, html_url: `${LINK}#pullrequestreview-40` }))
  const posted = await loop.g.tendOf(reviewer).call("review.post", { head: loop.heads.get(builder)!, verdict, summary: "Ran the shelf tests.", findings: verdict === "approve" ? [] : [FINDING] })
  return [posted.kind, loop.g.world.http.sent().filter((one) => one.method === "POST" && one.url === `${PULLS}/1/reviews`).length]
}

describe("review-loop.start gives each ticket's work to a Builder through build.assign", () => {
  test("a Builder's hand-in and its stop tell the head nothing, and its free result is refused", async () => {
    const loop = loopGarden()
    const { g, start, shows, look, toHead } = loop
    const built = await start("shelf", "Build the shelf.")
    await firstRound(loop, built)
    const handedIn = toHead()
    const left = await g.tendOf(built).leaveResult("done", "The shelf is built.")
    const stopped = await g.tendOf(built).call("build.stop", { why: "The shelf needs a wall to hang on." })
    shows(built)
    await look()
    expect([handedIn, left.kind, stopped.kind, toHead()]).toEqual([[], "refused", "done", []] as never)
  })

  test("it starts one Builder under the head, named from the key, telling nobody, from the brief alone; the same key and brief start none and send no letter", async () => {
    const { g, lead, head, entry, start } = loopGarden()
    const built = await start("shelf", "Build the shelf.")
    const again = await lead.call("review-loop.start", { key: "shelf", brief: "Build the shelf." })
    expect([entry(built)?.parent, entry(built)?.role, entry(built)?.name, g.record().starts.map((one) => [one.brief, one.tells]), doneOf(again).started, g.record().mails]).toEqual([head, "builder", "shelf", [["Build the shelf.", "nobody"]], built, []] as never)
  })

  test("the head carries the loop and holds the skill from a plan to Builders; a Builder it starts carries nothing of the loop", async () => {
    const { g, head, entry, start } = loopGarden()
    const built = await start("shelf", "Build the shelf.")
    const tools = (who: TendyId) => g.holds(entry(who)!).tools.map((one) => String(one.call))
    const skills = (who: TendyId) => g.holds(entry(who)!).skills.map((one) => String(one.name))
    expect([tools(head).includes("review-loop.start"), skills(head).includes(PLAN_TO_BUILDERS), tools(built).filter((one) => one.startsWith("review-loop.")), skills(built).includes(PLAN_TO_BUILDERS)]).toEqual([true, true, [], false] as never)
  })
})

describe("a hand-in goes to one Reviewer at its head, assigned by the head's look", () => {
  test("the hand-in opens one draft pull request the Builder tends, inside its call; the next look assigns one Reviewer under the head at the hand-in's head, keyed by the pull request's link; the same hand-in again opens and starts nothing, and nobody is mailed", async () => {
    const loop = loopGarden()
    const { g, head, entry, start, shows, look, reviewers, heads, reviewing } = loop
    const built = await start("shelf", "Build the shelf.")
    const reviewer = await firstRound(loop, built)
    const again = await g.tendOf(built).call("build.handIn", { branch: built, head: heads.get(built)!, summary: "Build the shelf" })
    shows(built)
    await look()
    const tended = doneOf(await g.tendOf(built).call("seam.ask", { call: "pr.tended", input: {} })).tended
    const opened = g.world.http.sent().filter((one) => one.method === "POST" && one.url === PULLS).length
    expect([doneOf(again), opened, tended, reviewers(), entry(reviewer)?.parent, g.standsAt(reviewer), await reviewing(LINK), g.record().mails]).toEqual([
      { number: 1, url: LINK, opened: true },
      1,
      [{ owner: "o", repo: "r", number: 1, link: LINK }],
      [reviewer],
      head,
      heads.get(built),
      reviewer,
      [],
    ] as never)
  })

  test("changes asked: the findings go to the same Builder, whose build round counts them, and the same Reviewer reviews the next head; the third hand-in is assigned and asks nothing; the fourth is not assigned, one ask stands on the head and the head is told once; a fifth raises none", async () => {
    const loop = loopGarden()
    const { g, entry, start, reviewers, asked, toHead, reviewedRound, heads } = loop
    const built = await start("shelf", "Build the shelf.")
    const reviewer = await firstRound(loop, built)
    await changesAsked(loop, built, reviewer)
    const findingsMailed = g.record().mails.filter((one) => one.to === built).map((one) => one.body.includes("src/shelf.ts:4: It drops the lid."))
    await nextRound(loop, built, "Keep the lid on")
    const secondAt = g.standsAt(reviewer) === heads.get(built)
    await changesAsked(loop, built, reviewer)
    await nextRound(loop, built, "Keep the lid shut")
    const third = heads.get(built)
    const atThird = [await reviewedRound(built), g.standsAt(reviewer), asked("rounds-used-up").length, toHead()]
    await changesAsked(loop, built, reviewer)
    await nextRound(loop, built, "Keep the lid tight")
    const atFourth = [await reviewedRound(built), g.standsAt(reviewer), asked("rounds-used-up").length, toHead()]
    await nextRound(loop, built, "Keep the lid tighter")
    const atFifth = [await reviewedRound(built), g.standsAt(reviewer), asked("rounds-used-up").length, toHead()]
    const told = [roundsLetter(entry(built)!.name)]
    expect([findingsMailed, secondAt, atThird, atFourth, atFifth, reviewers(), entry(built)?.role]).toEqual([[true], true, [3, third, 0, []], [4, third, 1, told], [5, third, 1, told], [reviewer], "builder"] as never)
  })

  test("approve makes the Builder a Fixer by the head's one role change, and its pull request leaves draft once, when CI turns green", async () => {
    const loop = loopGarden()
    const { g, head, entry, start, look, shows, post, readies, toHead } = loop
    const built = await start("shelf", "Build the shelf.")
    const reviewer = await firstRound(loop, built)
    await post(reviewer, built, "approve")
    shows(built)
    await look()
    const running = readies()
    shows(built, { ci: "SUCCESS" })
    shows(built, { ci: "SUCCESS" })
    answer(g.world.http, graphqlOk({ done: { pullRequest: { isDraft: false } } }))
    await look()
    shows(built, { ci: "SUCCESS", isDraft: false })
    await look()
    expect([entry(built)?.role, g.record().roleChanges, running, readies(), toHead()]).toEqual(["fixer", [{ tendy: built, role: "fixer", by: { kind: "tendy", tendy: head } }], 0, 1, []] as never)
  })

  test("a head pushed after approval goes to the same Reviewer through pr.assignReview and stays a draft though CI is green; approved there, the review is posted on the pull request and it leaves draft once", async () => {
    const loop = loopGarden()
    const { g, entry, start, look, shows, readies, reviewers } = loop
    const built = await start("shelf", "Build the shelf.")
    const reviewer = await firstRound(loop, built)
    const pushed = await approvedThenPushed(loop, built, reviewer)
    const unreviewed = [g.standsAt(reviewer), readies()]
    const posted = await postedOn(loop, reviewer, built, "approve")
    shows(built, { ci: "SUCCESS" })
    shows(built, { ci: "SUCCESS" })
    answer(g.world.http, graphqlOk({ done: { pullRequest: { isDraft: false } } }))
    await look()
    expect([entry(built)?.role, reviewers(), unreviewed, posted, readies()]).toEqual(["fixer", [reviewer], [pushed, 0], ["done", 1], 1] as never)
  })

  test("a head pushed after approval that its Reviewer asks changes of has the review posted on the pull request: the Fixer gets no letter to hand in with build.handIn, its build round stays, and it stays a draft", async () => {
    const loop = loopGarden()
    const { g, entry, start, look, shows, readies, reviewedRound } = loop
    const built = await start("shelf", "Build the shelf.")
    const reviewer = await firstRound(loop, built)
    await approvedThenPushed(loop, built, reviewer)
    const posted = await postedOn(loop, reviewer, built, "changes")
    shows(built, { ci: "SUCCESS" })
    await look()
    const handInLetters = g.record().mails.filter((one) => one.to === built && one.body.includes("build.handIn"))
    expect([entry(built)?.role, posted, handInLetters, await reviewedRound(built), readies()]).toEqual(["fixer", ["done", 1], [], 1, 0] as never)
  })

  test("approved at the third round, a head pushed after counts no round: its Reviewer reads it, no ask is raised, and approved again it leaves draft once", async () => {
    const loop = loopGarden()
    const { g, start, look, shows, readies, reviewers, asked, toHead } = loop
    const built = await start("shelf", "Build the shelf.")
    const reviewer = await firstRound(loop, built)
    await changesAsked(loop, built, reviewer)
    await nextRound(loop, built, "Keep the lid on")
    await changesAsked(loop, built, reviewer)
    await nextRound(loop, built, "Keep the lid shut")
    const pushed = await approvedThenPushed(loop, built, reviewer)
    const atPush = g.standsAt(reviewer)
    const posted = await postedOn(loop, reviewer, built, "approve")
    shows(built, { ci: "SUCCESS" })
    shows(built, { ci: "SUCCESS" })
    answer(g.world.http, graphqlOk({ done: { pullRequest: { isDraft: false } } }))
    await look()
    expect([atPush, posted, asked("rounds-used-up").length, toHead(), reviewers(), readies()]).toEqual([pushed, ["done", 1], 0, [], [reviewer], 1] as never)
  })

  test("a look that cannot send the findings, nor then write its record, sends them at the next look: the Builder is never left without them", async () => {
    const loop = loopGarden()
    const { g, start, shows, look, post, flow, stepOf } = loop
    const built = await start("shelf", "Build the shelf.")
    const reviewer = await firstRound(loop, built)
    await post(reviewer, built, "changes")
    g.breakOnce("mail", 0)
    g.breakOnce({ keep: "review-loop" }, 1)
    shows(built)
    await look()
    shows(built)
    await look()
    const findings = g.record().mails.filter((one) => one.to === built && one.body.includes("src/shelf.ts:4: It drops the lid."))
    expect([findings.length, stepOf(await flow(), built)]).toEqual([1, "changes asked"] as never)
  })

  test("a garden whose repository is a checkout here, its origin on GitHub, has a hand-in assigned its Reviewer as one chosen by its address", async () => {
    const loop = loopGarden()
    const { g, start, found, shows, look, reviewers, heads, numbers } = loop
    const HERE = "/work/shelf"
    g.choose("repository", HERE)
    g.world.processes.scriptArgs("git", ["-C", HERE, "remote", "get-url", "origin"], ends(0, "https://github.com/o/r\n"))
    const built = await start("shelf", "Build the shelf.")
    g.worktree(built, HERE)
    const at = g.commitIn(built)
    heads.set(built, at)
    numbers.set(built, 1)
    doneOf(await g.tendOf(built).call("build.handIn", { branch: built, head: at, summary: "Build the shelf" }))
    found(built)
    shows(built)
    await look()
    const reviewer = reviewers()[0]!
    expect([reviewers().length, g.standsAt(reviewer)]).toEqual([1, at] as never)
  })

  test("a Reviewer's free result that says approved, with no typed review, moves nothing", async () => {
    const loop = loopGarden()
    const { g, entry, start, look, shows } = loop
    const built = await start("shelf", "Build the shelf.")
    const reviewer = await firstRound(loop, built)
    g.roster.put({ ...entry(reviewer)!, result: { id: "r-free" as ResultId, outcome: "approved", words: "Looks good.", at: stampOf(g.clock.now()) }, owing: "nothing" })
    shows(built)
    await look()
    expect([entry(built)?.role, g.record().roleChanges, g.record().mails]).toEqual(["builder", [], []] as never)
  })

  test("a Builder whose turn ends with no hand-in hears nothing from the loop, and nor does the head", async () => {
    const { g, start, look, byHead, toHead } = loopGarden()
    const built = await start("shelf", "Build the shelf.")
    g.endTurn(built)
    await look()
    await look()
    expect([byHead(), toHead(), g.world.http.sent()]).toEqual([[], [], []])
  })

  test("a Reviewer gone before its review raises one ask on the head and tells the head once", async () => {
    const loop = loopGarden()
    const { g, entry, start, look, shows, asked, toHead } = loop
    const built = await start("shelf", "Build the shelf.")
    const reviewer = await firstRound(loop, built)
    await g.leave(reviewer, { kind: "person" })
    shows(built)
    await look()
    shows(built)
    await look()
    expect([asked("reviewer-ended").length, toHead(), loop.stepOf(await loop.flow(), built)]).toEqual([1, [reviewerGoneLetter(entry(built)!.name)], "Reviewer ended"] as never)
  })

  test("a merged pull request is written merged and tells the head it landed once; a closed one is written closed and tells nothing", async () => {
    const merging = loopGarden()
    const merged = await merging.start("shelf", "Build the shelf.")
    await firstRound(merging, merged)
    merging.shows(merged, { state: "MERGED" })
    await merging.look()
    await merging.look()
    const closing = loopGarden()
    const closed = await closing.start("shelf", "Build the shelf.")
    await firstRound(closing, closed)
    closing.shows(closed, { state: "CLOSED" })
    await closing.look()
    await closing.look()
    expect([merging.toHead(), merging.stepOf(await merging.flow(), merged), closing.toHead(), closing.stepOf(await closing.flow(), closed)]).toEqual([[landedLetter(LINK)], "landed", [], "closed"] as never)
  })

  test("over one whole run, from start through a round of changes to approval, ready and merged, the head's mail holds one letter: landed", async () => {
    const loop = loopGarden()
    const { g, start, look, shows, post, toHead, readies } = loop
    const built = await start("shelf", "Build the shelf.")
    const reviewer = await firstRound(loop, built)
    await changesAsked(loop, built, reviewer)
    await nextRound(loop, built, "Keep the lid on")
    await post(reviewer, built, "approve")
    shows(built, { ci: "SUCCESS" })
    shows(built, { ci: "SUCCESS" })
    answer(g.world.http, graphqlOk({ done: { pullRequest: { isDraft: false } } }))
    await look()
    shows(built, { state: "MERGED", isDraft: false, ci: "SUCCESS" })
    await look()
    expect([toHead(), readies()]).toEqual([[landedLetter(LINK)], 1])
  })
})

describe("review-loop.take puts work already in progress in", () => {
  const plantedFixer = async (loop: ReturnType<typeof loopGarden>, name: string): Promise<TendyId> => {
    const started = await loop.lead.start({ role: "fixer", parent: actsFor(loop.lead.caller), name, brief: "Fix the kettle.", machine: null, route: null, once: null, reads: { kind: "tip" }, tells: "nobody" })
    return String(doneOf(started).started) as TendyId
  }

  test("a Tendy not one level down and one that does not tend the pull request are refused in words; a Fixer that tends it is put in, stays a Fixer, and one Reviewer is assigned at its head through pr.assignReview, whose review is posted on the pull request", async () => {
    const loop = loopGarden()
    const { g, lead, head, entry, look, reviewers } = loop
    const fixer = await plantedFixer(loop, "Kettle")
    const other = await plantedFixer(loop, "Lamp")
    const stranger = idOf(g.wear("fixer"))
    doneOf(await g.tendOf(fixer).call("seam.take", { owner: "o", repo: "r", number: 1 }))
    const notBelow = await lead.call("review-loop.take", { tendy: stranger, owner: "o", repo: "r", number: 1 })
    const notTender = await lead.call("review-loop.take", { tendy: other, owner: "o", repo: "r", number: 1 })
    const offered = g.offer(REMOTE)
    const shown = detailOf({ ...pull(1, 1), id: "PR1", headRefOid: offered.commit, baseRefOid: BASE, isDraft: false }, { login: TEND })
    answer(g.world.http, shown)
    answer(g.world.http, shown)
    const taken = await lead.call("review-loop.take", { tendy: fixer, owner: "o", repo: "r", number: 1 })
    const reviewer = reviewers()[0]!
    answer(g.world.http, shown)
    g.world.http.respond("POST", `${PULLS}/1/reviews`, ok({ id: 40, html_url: `${LINK}#pullrequestreview-40` }))
    const posted = await g.tendOf(reviewer).call("review.post", { head: offered.commit, verdict: "approve", summary: "Ran the kettle tests.", findings: [] })
    answer(g.world.http, shown)
    await look()
    const reviewsPosted = g.world.http.sent().filter((one) => one.method === "POST" && one.url === `${PULLS}/1/reviews`).length
    expect([refusedAs(notBelow), refusedAs(notTender), doneOf(taken), reviewers().length, entry(reviewer)?.parent, g.standsAt(reviewer), posted.kind, reviewsPosted, entry(fixer)?.role, g.record().roleChanges, loop.toHead()]).toEqual([
      ["denied", notBelowWords(stranger)],
      ["denied", notTenderWords("Lamp", LINK)],
      { taken: { link: LINK, reviewer } },
      1,
      head,
      offered.commit,
      "done",
      1,
      "fixer",
      [],
      [],
    ] as never)
  })

  test("a take whose pull request cannot be reviewed is refused and keeps nothing: the next look asks GitHub nothing and the flow draws no Tendy", async () => {
    const loop = loopGarden()
    const { g, lead, look, reviewers, flow, stepOf } = loop
    const fixer = await plantedFixer(loop, "Kettle")
    doneOf(await g.tendOf(fixer).call("seam.take", { owner: "o", repo: "r", number: 1 }))
    const forked = detailOf({ ...pull(1, 1), id: "PR1", headRefOid: g.offer(REMOTE).commit, baseRefOid: BASE, isDraft: false, isCrossRepository: true }, { login: TEND })
    answer(g.world.http, forked)
    answer(g.world.http, forked)
    const taken = await lead.call("review-loop.take", { tendy: fixer, owner: "o", repo: "r", number: 1 })
    const sent = g.world.http.sent().length
    await look()
    expect([refusedAs(taken), reviewers(), g.world.http.sent().length - sent, stepOf(await flow(), fixer)]).toEqual([["denied", FORKED_PULL], [], 0, null] as never)
  })

  test("a taken pull request whose head moves goes to the same Reviewer at the new head; a head past the rounds count raises one ask on the head and assigns nothing, and the next raises none", async () => {
    const loop = loopGarden()
    const { g, lead, look, reviewers, asked, toHead } = loop
    const fixer = await plantedFixer(loop, "Kettle")
    doneOf(await g.tendOf(fixer).call("seam.take", { owner: "o", repo: "r", number: 1 }))
    const shownAt = (commit: string) => detailOf({ ...pull(1, 1), id: "PR1", headRefOid: commit, baseRefOid: BASE, isDraft: false }, { login: TEND })
    const moved = async (looks: number): Promise<string> => {
      const commit = g.offer(REMOTE).commit
      for (const _ of Array.from({ length: looks })) answer(g.world.http, shownAt(commit))
      await look()
      return commit
    }
    const first = g.offer(REMOTE).commit
    answer(g.world.http, shownAt(first))
    answer(g.world.http, shownAt(first))
    await lead.call("review-loop.take", { tendy: fixer, owner: "o", repo: "r", number: 1 })
    const reviewer = reviewers()[0]!
    const second = await moved(2)
    const atSecond = g.standsAt(reviewer)
    const third = await moved(2)
    const atThird = [g.standsAt(reviewer), asked("rounds-used-up").length]
    await moved(1)
    const atFourth = [g.standsAt(reviewer), asked("rounds-used-up").length, toHead()]
    await moved(1)
    const told = [roundsLetter("Kettle")]
    expect([atSecond, atThird, atFourth, [g.standsAt(reviewer), asked("rounds-used-up").length, toHead()], reviewers()]).toEqual([second, [third, 0], [third, 1, told], [third, 1, told], [reviewer]] as never)
  })
})

describe("the flow on the head's board, read from what the loop keeps", () => {
  test("with nothing started it draws no Tendy and says in one line how a Builder is started", async () => {
    const { g, head } = loopGarden()
    await g.advance(FLOW_EVERY_MS)
    const read = g.reading(head, "review-loop.flow", {})
    expect(read !== null && read.kind === "read" ? read.value : null).toEqual({ name: FLOW_NAME, none: NOTHING_STARTED, nodes: [], edges: [] })
  })

  test("a Builder building and one in review stand under the head, the Reviewer beside the work it reviews, and a Tendy reads the same flow the person sees", async () => {
    const loop = loopGarden()
    const { g, head, start, flow } = loop
    const building = await start("seed", "Order the seed.")
    const reviewed = await start("nets", "Hang the nets.")
    const reviewer = await firstRound(loop, reviewed)
    await g.advance(FLOW_EVERY_MS)
    const read = g.reading(head, "review-loop.flow", {})
    expect([await flow(), read !== null && read.kind === "read" ? read.value : null]).toEqual([
      {
        name: FLOW_NAME,
        none: NOTHING_STARTED,
        nodes: [["tendy", head, ""], ["tendy", building, "", "building"], ["tendy", reviewed, "", "in review, round 1 of 3"], ["tendy", reviewer, "", "reviewing"]],
        edges: [[head, building, "started", "started by"], [head, reviewed, "started", "started by"], [reviewer, reviewed, "reviews", "reviewed by"]],
      },
      await flow(),
    ] as never)
  })

  test("a head whose board does not show the flow gets it proposed by its first start; once dropped, no start proposes it again", async () => {
    const { g, head, start } = loopGarden()
    g.swap({ kind: "role", role: role("lead", ["seam.ask"], "folder", "board.garden", ["review-loop"]) })
    await start("seed", "Order the seed.")
    const proposed = g.board(head).proposals.map((proposal) => proposal.edit)
    const dropped = g.board(head).proposals.map((proposal) => g.drop(head, proposal.id).kind)
    await start("nets", "Hang the nets.")
    expect([proposed, dropped, g.board(head).proposals]).toEqual([[{ kind: "add", region: { id: "flow", title: "Who builds what: each Builder, its Reviewer and where it stands", component: "review-loop.flow" } }], ["done"], []] as never)
  })

  test("a head whose board already shows the flow gets no proposal from its starts", async () => {
    const { g, head, start } = loopGarden()
    await start("seed", "Order the seed.")
    expect(g.board(head).proposals).toEqual([])
  })
})

test("the loop's look is every two minutes and is the toolkit's one listener", () => {
  expect(reviewLoop.listens.map((one) => [one.id, one.every])).toEqual([["look", LOOK_MS]])
})
