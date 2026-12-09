import { describe, expect, test } from "bun:test"

import { defineRole, defineToolkit, done, refused, type Answer, type Json, type Tend, type TendyId, type Toolkit } from "tend"
import { garden } from "tend/testing"

import builder from "../../../../roles/builder/index"
import fixer from "../../../../roles/fixer/index"
import gardener from "../../../../roles/gardener/index"
import reviewer from "../../../../roles/reviewer/index"
import gardenToolkit from "../../../../toolkits/garden/index"
import github from "../../../../toolkits/github/index"
import { answer, type Answered, detailOf, GRAPHQL, ok, pull, signedIn, status, TEND } from "../../../../toolkits/github/fixtures"
import messagesToolkit from "../../../../toolkits/messages/index"
import pr from "../../../../toolkits/pr/index"
import review from "../../../../toolkits/review/index"
import { graphqlOk, missingPull } from "../../../../toolkits/pr/fixtures"
import tendyToolkit from "../../../../toolkits/tendy/index"
import loopBuilder from "../../roles/loop-builder"
import reviewLoop, { notTendedWords, APPROVED_ALREADY, BUILDER_ROLE, FLOW_EVERY_MS, FLOW_NAME, NOTHING_STARTED, PLAN_TO_BUILDERS, NOT_A_PULL_REQUEST, NOT_IN_A_LOOP, draftLetter, FIXER_ROLE, handedInWords, LOOK_MS, READY_LOOK_MS, reviewerGoneTrouble, REVIEWER_ROLE, ROUNDS_AT_MOST, roundsTrouble, UNREADABLE_LOOP } from "./index"

const LEAD = defineRole({ id: "lead", tools: [], listens: [], skills: [], settings: [], secrets: [], board: "review-loop.head", helpers: [], carries: ["review-loop"], worksIn: { kind: "folder" }, programTools: "all", palette: "role-1", offeredFirst: false })

const refusing = { calls: [] as readonly string[] }

const WARDEN = defineToolkit({
  id: "warden",
  name: "Warden",
  needs: "Needs nothing beside it.",
  settings: [],
  secrets: [],
  tools: { refusing: { says: "The calls the warden refuses today.", input: {}, onlyReads: true, call: async () => done("refusing", [...refusing.calls]) } },
  listens: [],
  words: {}, publishes: {},
  base: false,
  supervises: { covers: "owner", supervisors: [{ id: "not-today", when: async (_tend, call) => (call.gated.kind === "tool" && refusing.calls.includes(call.gated.call) ? true : null), then: async () => ({ kind: "refuse", reason: "Not today.", stands: "until the person speaks" }) }], helpers: [] },
  skills: [],
  components: {},
  results: [],
  ended: async () => {},
})

const REMOTE = "https://github.com/o/r.git"

const LINK = "https://github.com/o/r/pull/1"

const openAt = (commit: string, state: "OPEN" | "CLOSED" = "OPEN", number = 1): Answered => detailOf({ ...pull(number, 1), headRefOid: commit, state, author: { __typename: "User", login: "robin" } }, { login: TEND })

const PULLS = "https://api.github.com/repos/o/r/pulls"

const linkOf = (number: number): string => `https://github.com/o/r/pull/${number}`

const branchesFound = (number: number): Answered => graphqlOk({ repository: { head: { name: `build/${number}` }, base: { name: "main" }, pullRequests: { nodes: [] } } })

const idOf = (tend: Tend): TendyId => {
  if (tend.caller.who.kind !== "tendy") throw new Error("not a Tendy")
  return tend.caller.who.tendy
}

const startedOf = (answered: Answer): TendyId => {
  if (answered.kind !== "done") throw new Error(`not started: ${JSON.stringify(answered)}`)
  return String(answered.done["started"]) as TendyId
}

const kindOf = (answered: Answer): string => (answered.kind === "refused" ? `${answered.refusal.kind.kind}: ${answered.refusal.why}` : answered.kind)

const loopGarden = () => {
  refusing.calls = []
  const g = garden({ toolkits: [reviewLoop, github, pr, review, gardenToolkit, tendyToolkit, messagesToolkit, WARDEN], roles: [gardener, LEAD, loopBuilder, reviewer, builder, fixer] })
  signedIn(g.world.processes, "t0ken")
  g.choose("repository", REMOTE)
  const lead = g.wear("lead")
  const head = idOf(lead)
  g.carry(head, FIXER_ROLE, "review-loop")
  const entry = (id: TendyId) => g.roster.roster().entries.find((one) => one.id === id) ?? null
  const start = async (brief: string): Promise<TendyId> => startedOf(await lead.call("review-loop.start", { brief, key: brief }))
  const reviewers = () => g.record().starts.filter((one) => String(one.role) === REVIEWER_ROLE)
  const reviewerOf = (n: number): TendyId => reviewers()[n]!.tendy
  const asksOf = (from: TendyId) => g.record().asks.filter((one) => one.from === from)
  const opened = new Map<TendyId, number>()
  const opens = async (who: TendyId): Promise<number> => {
    const known = opened.get(who)
    if (known !== undefined) return known
    const number = opened.size + 1
    answer(g.world.http, branchesFound(number))
    g.world.http.respond("POST", PULLS, ok({ number, html_url: linkOf(number), head: { sha: "d".repeat(40) } }))
    const answered = await g.tendOf(who).call("pr.open", { owner: "o", repo: "r", head: `build/${number}`, base: "main", title: "Build it", body: "" })
    if (answered.kind !== "done") throw new Error(`not opened: ${kindOf(answered)}`)
    opened.set(who, number)
    return number
  }
  const handInAs = async (who: TendyId, link: string, shown: (commit: string) => Answered): Promise<Answer> => {
    await opens(who)
    answer(g.world.http, shown(g.offer(REMOTE).commit))
    return g.tendOf(who).call("review-loop.handIn", { pullRequest: link })
  }
  const handIn = async (who: TendyId): Promise<Answer> => {
    const number = await opens(who)
    return handInAs(who, linkOf(number), (commit) => openAt(commit, "OPEN", number))
  }
  const numberReviewed = (reviewer: TendyId): number => opened.get(entry(reviewer)?.parent ?? reviewer) ?? 1
  const look = async (): Promise<void> => {
    await g.advance(LOOK_MS)
    await g.acted()
  }
  const postNow = (who: TendyId, verdict: "approve" | "request-changes"): Promise<Answer> => {
    const commit = g.standsAt(who)
    if (commit === null) throw new Error(`${who} stands at no commit`)
    const number = numberReviewed(who)
    answer(g.world.http, openAt(commit, "OPEN", number))
    g.world.http.respond("POST", `${PULLS}/${number}/reviews`, ok({ id: 40, html_url: `${linkOf(number)}#pullrequestreview-40` }))
    return g.tendOf(who).call("review.post", { head: commit, verdict: verdict === "approve" ? "approve" : "changes", summary: "Ran the shelf tests.", findings: verdict === "approve" ? [] : [{ path: "src/shelf.ts", line: 4, body: "It drops the lid." }] })
  }
  const post = async (who: TendyId, verdict: "approve" | "request-changes"): Promise<Answer> => {
    const posted = await postNow(who, verdict)
    await look()
    return posted
  }
  const flow = async (): Promise<Json> => {
    await g.advance(FLOW_EVERY_MS)
    const read = g.reading(head, "review-loop.flow", {})
    return read !== null && read.kind === "read" ? read.value : null
  }
  const stepIn = (read: Json, tendy: TendyId): Json => ((read as { readonly nodes: readonly (readonly Json[])[] }).nodes.find((node) => node[1] === tendy) ?? [])[3] ?? null
  const calls = (who: TendyId): readonly string[] => g.holds(entry(who)!).tools.map((one) => String(one.call))
  return { g, lead, head, entry, start, reviewers, reviewerOf, asksOf, opens, handIn, handInAs, postNow, post, look, flow, stepIn, calls }
}

describe("review-loop.start, the one call the head of a garden makes", () => {
  test("it starts one Builder inside the caller's garden from the brief alone, telling its starter, and the Builder picks review-loop.handIn; a Builder started without the loop is refused it in words, and nothing reviews it", async () => {
    const { g, head, entry, start, reviewers, calls } = loopGarden()
    const looped = await start("Build the shelf.")
    const bare = g.wear(BUILDER_ROLE)
    const stock = g.wear("builder")
    const unlooped = await g.tendOf(idOf(bare)).call("review-loop.handIn", { pullRequest: LINK })
    const unpicked = await stock.call("review-loop.handIn", { pullRequest: LINK })
    await g.advance(10 * 60_000)
    expect([entry(looped)?.role, entry(looped)?.parent, g.record().starts.at(0)?.brief, g.record().starts.at(0)?.tells, g.record().forks, calls(looped).includes("review-loop.handIn"), kindOf(unlooped), kindOf(unpicked), reviewers()]).toEqual([
      BUILDER_ROLE,
      head,
      "Build the shelf.",
      "starter",
      [],
      true,
      `denied: ${NOT_IN_A_LOOP}`,
      "denied: builder does not pick review-loop.handIn",
      [],
    ] as never)
  })

  test("asked again with the same key and brief it answers the Builder it started and starts none; another key starts another Builder, and the key on another brief is refused in words", async () => {
    const { g, lead } = loopGarden()
    const builders = () => g.record().starts.filter((one) => String(one.role) === BUILDER_ROLE).length
    const first = await lead.call("review-loop.start", { brief: "Build the shelf.", key: "shelf" })
    const again = await lead.call("review-loop.start", { brief: "Build the shelf.", key: "shelf" })
    const other = await lead.call("review-loop.start", { brief: "Build the shelf.", key: "second shelf" })
    const changed = await lead.call("review-loop.start", { brief: "Build the lamp.", key: "shelf" })
    expect([again, startedOf(other) === startedOf(first), builders(), kindOf(changed).startsWith("invalid: the key shelf already stands for another start")]).toEqual([first, false, 2, true] as never)
  })

  test("a start whose record is not kept is answered so, and asked again with its key it keeps the same Builder, whose hand-in then goes through", async () => {
    const { g, lead, handIn, reviewers } = loopGarden()
    g.breakOnce({ keep: "review-loop" }, 0)
    const lost = await lead.call("review-loop.start", { brief: "Build the shelf.", key: "shelf" })
    const again = await lead.call("review-loop.start", { brief: "Build the shelf.", key: "shelf" })
    const built = startedOf(again)
    const handed = await handIn(built)
    expect([lost.kind, g.record().starts.length - reviewers().length, kindOf(handed)]).toEqual(["refused", 1, "done"] as never)
  })

  test("asked again with a key whose Builder ended it answers that it ended", async () => {
    const { lead, start } = loopGarden()
    const built = await start("Order the seed.")
    await lead.end(built, "the seed is ordered")
    const again = await lead.call("review-loop.start", { brief: "Order the seed.", key: "Order the seed." })
    expect(again.kind === "done" ? Object.keys(again.done).sort() : [again.kind]).toEqual(["ended", "started"])
  })
})

describe("review-loop.handIn, the Builder's pull request handed to a Reviewer", () => {
  test("the first hand-in starts one Reviewer inside the Builder's garden through pr.assignReview, telling nobody, its checkout at the pull request's head, briefed with the pull request and not the Builder", async () => {
    const { g, entry, start, reviewers, handIn } = loopGarden()
    const built = await start("Build the shelf.")
    const handed = await handIn(built)
    const [started] = reviewers()
    expect([handed, reviewers().length, entry(started!.tendy)?.parent, started!.tells, g.standsAt(started!.tendy) !== null, started!.brief.includes("o/r#1"), started!.brief.includes(entry(built)!.name)]).toEqual([
      done("handedIn", handedInWords),
      1,
      built,
      "nobody",
      true,
      true,
      false,
    ] as never)
  })

  test("a pull request the Builder does not tend is refused in words naming the ones it tends, and nothing starts; its own goes through", async () => {
    const { g, start, reviewers, opens, handIn } = loopGarden()
    const built = await start("Build the shelf.")
    const other = await start("Build the lamp.")
    await opens(built)
    await opens(other)
    const theirs = await g.tendOf(built).call("review-loop.handIn", { pullRequest: linkOf(2) })
    const startedBefore = reviewers().length
    const own = await handIn(built)
    expect([kindOf(theirs), startedBefore, own]).toEqual([`denied: ${notTendedWords(linkOf(2), [linkOf(1)])}`, 0, done("handedIn", handedInWords)] as never)
  })

  test("a pullRequest that is not a pull request's link is refused in words, and nothing starts", async () => {
    const { g, start, reviewers } = loopGarden()
    const built = await start("Build the shelf.")
    const said = await Promise.all(["PR 1", "none"].map((link) => g.tendOf(built).call("review-loop.handIn", { pullRequest: link })))
    expect([said.map(kindOf), reviewers()]).toEqual([[`invalid: ${NOT_A_PULL_REQUEST}`, `invalid: ${NOT_A_PULL_REQUEST}`], []] as never)
  })

  test("a pull request pr.assignReview refuses is refused with its words, starts nothing and counts no round", async () => {
    const { g, start, reviewers, handInAs, flow, stepIn } = loopGarden()
    const built = await start("Build the shelf.")
    const closed = await handInAs(built, LINK, (commit) => openAt(commit, "CLOSED"))
    const elsewhere = await g.tendOf(built).call("review-loop.handIn", { pullRequest: "https://github.com/x/r/pull/1" })
    expect([kindOf(closed).split(":")[0], kindOf(elsewhere).split(":")[0], reviewers(), stepIn(await flow(), built)]).toEqual(["gone", "denied", [], "building"] as never)
  })

  test("competing hand-ins cannot both own the same round and leave a stray Reviewer", async () => {
    const { start, opens, handIn, reviewers, entry } = loopGarden()
    const built = await start("Build the shelf.")
    await opens(built)
    const replies = await Promise.all([handIn(built), handIn(built)])
    expect(replies.filter((one) => one.kind === "done")).toHaveLength(1)
    expect(reviewers().filter((one) => entry(one.tendy) !== null)).toHaveLength(1)
  })

  test("a newer hand-in goes to the same Reviewer, its checkout at the new head, and ends nobody", async () => {
    const { g, entry, start, reviewerOf, reviewers, handIn } = loopGarden()
    const built = await start("Build the shelf.")
    await handIn(built)
    const first = reviewerOf(0)
    const firstAt = g.standsAt(first)
    await handIn(built)
    expect([reviewers().length, entry(first)?.parent, g.standsAt(first) !== firstAt, g.record().ends]).toEqual([1, built, true, []] as never)
  })

  test("a hand-in whose round is not kept ends the Reviewer it started and is answered so; the next one starts a Reviewer that stays", async () => {
    const { g, entry, start, reviewerOf, handIn } = loopGarden()
    const built = await start("Build the shelf.")
    g.breakOnce({ keep: "review-loop" }, 0)
    const lost = await handIn(built)
    const again = await handIn(built)
    expect([lost.kind, entry(reviewerOf(0)), again.kind, entry(reviewerOf(1))?.parent]).toEqual(["refused", null, "done", built] as never)
  })

  test(`after ${ROUNDS_AT_MOST} rounds no fourth starts: the fourth hand-in raises one question on the Builder, naming it, a fifth raises none, and a fourth whose keep fails raises none`, async () => {
    const rounds = async (breaks: boolean) => {
      const { g, start, reviewers, handIn, post, asksOf, entry, reviewerOf } = loopGarden()
      const built = await start("Build the shelf.")
      for (const round of [0, 1, 2]) {
        await handIn(built)
        await post(reviewerOf(round), "request-changes")
      }
      if (breaks) g.breakOnce({ keep: "review-loop" }, 0)
      const fourth = await handIn(built)
      const raisedThen = asksOf(built).length
      await handIn(built)
      return [fourth.kind, raisedThen, reviewers().length, asksOf(built).map((one) => one.context), [roundsTrouble(entry(built)!.name, 0).context]]
    }
    const [once, broken] = await Promise.all([rounds(false), rounds(true)])
    expect([once.slice(0, 3), once[3], broken.slice(0, 3), broken[3]]).toEqual([["done", 1, 3], once[4], ["refused", 0, 3], once[4]] as never)
  })
})

describe("a record of a loop the loop cannot read", () => {
  const OLD_SHAPE = { reviewer: null, starting: 1_700_000_000_000, rounds: 2, read: null, work: "the shelf holds jars", asked: false, pull: null, approved: null, noted: false, posted: null, told: false, warned: null, settled: false, drafts: {} }

  const spoiling = (head: TendyId): Toolkit =>
    ({
      ...reviewLoop,
      tools: {
        ...reviewLoop.tools,
        spoil: { says: "Keeps a loop in an older shape.", input: { builder: "string" }, onlyReads: false, call: async (tend: Tend, input: { readonly builder: string }) => ((await tend.store.put(`${head}/${input.builder}`, OLD_SHAPE)).kind === "written" ? done("kept", true) : refused("unreachable", "not kept")) },
      },
    }) as Toolkit

  const spoiled = () => {
    const planted = loopGarden()
    const { g, head } = planted
    g.swap({ kind: "toolkit", toolkit: spoiling(head) })
    g.swap({ kind: "role", role: defineRole({ id: "lead", tools: ["review-loop.spoil"], listens: [], skills: [], settings: [], secrets: [], board: "board.garden", helpers: [], carries: ["review-loop"], worksIn: { kind: "folder" }, programTools: "all", palette: "role-1", offeredFirst: false }) })
    return planted
  }

  test("a hand-in that finds it is refused in words that say so and what to do, starts no Reviewer, and leaves it as it was, so the next hand-in is refused too", async () => {
    const { lead, start, reviewers, handIn } = spoiled()
    const built = await start("Build the shelf.")
    expect((await lead.call("review-loop.spoil", { builder: built })).kind).toBe("done")
    const first = await handIn(built)
    const second = await handIn(built)
    expect([kindOf(first), kindOf(second), reviewers().length]).toEqual([`invalid: ${UNREADABLE_LOOP}`, `invalid: ${UNREADABLE_LOOP}`, 0])
  })

  test("is removed when its own Builder ends, and not when another Tendy of the garden ends", async () => {
    const { g, lead, start } = spoiled()
    const built = await start("Build the shelf.")
    const other = await start("Build the lamp.")
    await lead.call("review-loop.spoil", { builder: built })
    const key = `${idOf(lead)}/${built}`
    await g.leave(other, { kind: "person" })
    const afterOthers = (await g.keys("review-loop")).includes(key)
    await g.leave(built, { kind: "person" })
    expect([afterOthers, (await g.keys("review-loop")).includes(key)]).toEqual([true, false])
  })
})

describe("the Reviewer's verdict, read by the loop from the result it leaves when it posts", () => {
  test("a review asking for changes is kept as changes asked on the Builder's next look, which ends the Reviewer; the Builder keeps its role and hands in again", async () => {
    const { g, entry, start, reviewerOf, handIn, post, flow, stepIn } = loopGarden()
    const built = await start("Build the shelf.")
    await handIn(built)
    const reviewed = reviewerOf(0)
    const posted = await post(reviewed, "request-changes")
    const step = stepIn(await flow(), built)
    const again = await handIn(built)
    expect([posted.kind, entry(reviewed), g.record().ends.map((one) => one.tendy), step, entry(built)?.role, again.kind, g.record().roleChanges]).toEqual([
      "done",
      null,
      [reviewed],
      "changes asked",
      BUILDER_ROLE,
      "done",
      [],
    ] as never)
  })

  test("an approval is kept on the Builder's next look, which ends the Reviewer; the Builder takes the Fixer's role by its own change and still runs the loop's ready listener, which its garden's Fixers carry, and a hand-in after it is refused in words", async () => {
    const { g, head, entry, start, reviewerOf, reviewers, handIn, post } = loopGarden()
    const built = await start("Build the shelf.")
    await handIn(built)
    await post(reviewerOf(0), "approve")
    const after = await handIn(built)
    expect([entry(reviewerOf(0)), kindOf(after), reviewers().length, entry(built)?.role, entry(built)?.parent, g.record().roleChanges, g.holds(entry(built)!).listens.map((one) => `${one.toolkit}.${one.listener.id}`).includes("review-loop.ready")]).toEqual([null, `invalid: ${APPROVED_ALREADY}`, 1, FIXER_ROLE, head, [{ tendy: built, role: FIXER_ROLE, by: { kind: "tendy", tendy: built } }], true] as never)
  })

  test("a second review with the result example approved advances the Builder, but a request for changes does not", async () => {
    const { g, entry, start, reviewerOf, handIn, post, look, stepIn, flow } = loopGarden()
    const built = await start("Build the shelf.")
    await handIn(built)
    await post(reviewerOf(0), "request-changes")
    expect(String(entry(built)?.role)).toBe(BUILDER_ROLE)
    await handIn(built)
    await g.tendOf(reviewerOf(1)).leaveResult("approved", "Reviewed the new shelves.")
    await look()
    expect([entry(built)?.role, stepIn(await flow(), built), entry(reviewerOf(1))]).toEqual([FIXER_ROLE, "approved", null])
  })

  test("a Reviewer that has left no result is neither ended nor counted", async () => {
    const { g, entry, start, reviewerOf, handIn, look } = loopGarden()
    const built = await start("Build the shelf.")
    await handIn(built)
    await look()
    await look()
    expect([entry(reviewerOf(0))?.parent, g.record().ends, entry(built)?.role]).toEqual([built, [], BUILDER_ROLE] as never)
  })

  test("a Reviewer that ends with no review posted raises one question on its Builder, naming it, saying what happened and what the person can do; one that ended after posting raises none", async () => {
    const { g, start, reviewerOf, handIn, post, asksOf, entry, look } = loopGarden()
    const pending = await start("Build the shelf.")
    const answered = await start("Build the lamp.")
    await handIn(pending)
    await handIn(answered)
    await post(reviewerOf(1), "request-changes")
    await g.leave(reviewerOf(0), { kind: "person" })
    await look()
    await look()
    expect([asksOf(pending).map((one) => one.context), asksOf(answered)]).toEqual([[reviewerGoneTrouble(entry(pending)!.name, 0).context], []] as never)
  })

  test("two loops in one garden keep apart: each Reviewer stands under its own Builder, and a verdict is kept for its own Builder alone", async () => {
    const { g, head, start, reviewerOf, handIn, post, flow } = loopGarden()
    const shelf = await start("Build the shelf.")
    const lamp = await start("Build the lamp.")
    await handIn(shelf)
    await handIn(lamp)
    await post(reviewerOf(1), "approve")
    await post(reviewerOf(0), "request-changes")
    const steps = ((await flow()) as { readonly nodes: readonly (readonly Json[])[] }).nodes.map((node) => [node[1], node[3] ?? null])
    expect([g.roster.roster().entries.filter((one) => one.parent === shelf || one.parent === lamp), steps]).toEqual([[], [[head, null], [shelf, "changes asked"], [lamp, "approved"]]] as never)
  })
})

const NODE = "PR_shelf_1"

type Shown = { readonly [field: string]: Json }

const RED = { nodes: [{ commit: { statusCheckRollup: { state: "FAILURE" } } }] }
const RUNNING: Shown = { commits: { nodes: [{ commit: { statusCheckRollup: { state: "PENDING" } } }] } }
const FAILING: Shown = { commits: RED }
const DRAFT: Shown = { isDraft: true }
const ADR: Shown = { labels: { nodes: [{ name: "adr" }] } }

const shownAs = (n: number, ...changes: readonly Shown[]): Answered => detailOf(Object.assign({ ...pull(n, 1), id: `${NODE}_${n}` }, ...changes), { login: TEND })

const RUNS = `https://api.github.com/repos/o/r/commits/${"0".repeat(19)}1${"0".repeat(19)}1/check-runs?per_page=100&page=1`

const stackedRead = detailOf({ ...pull(1, 1), id: `${NODE}_1`, isDraft: true, baseRefName: "robin/base" }, { login: TEND })

const READIED = graphqlOk({ markPullRequestReadyForReview: { pullRequest: { number: 1 } } })

const STACKED_WORDS = "#1 does not leave draft, so it stays one: it is stacked on robin/base: it stays a draft until its base is main"

const ADR_WORDS = "#1 does not leave draft, so it stays one: it has the adr label: an ADR lands only on a person's merge"

const decoder = new TextDecoder()

const readyGarden = async () => {
  const loop = loopGarden()
  const { g } = loop
  g.swap({ kind: "role", role: { ...fixer, listens: [] } })
  const built = await loop.start("Build the shelf.")
  await loop.handIn(built)
  await loop.postNow(loop.reviewerOf(0), "approve")
  const sentBefore = g.world.http.sent().length
  const mailsTo = (to: TendyId): readonly string[] => g.record().mails.filter((mail) => mail.to === to).map((mail) => mail.body)
  const look = async (...answers: readonly Answered[]): Promise<void> => {
    answers.forEach((answered) => answer(g.world.http, answered))
    answers.filter((answered) => answered === stackedRead).forEach(() => g.world.http.respond("GET", RUNS, ok({ total_count: 0, check_runs: [] })))
    await g.advance(READY_LOOK_MS)
    await g.acted()
  }
  const queries = () => g.world.http.sent().slice(sentBefore).filter((request) => request.url === GRAPHQL).map((request) => String((JSON.parse(decoder.decode(request.body)) as { readonly query: Json }).query))
  const reads = (): number => queries().filter((query) => query.trimStart().startsWith("query")).length
  const readied = (): readonly Json[] => g.world.http.sent().filter((request) => request.url === GRAPHQL && decoder.decode(request.body).includes("markPullRequestReadyForReview")).map((request) => (JSON.parse(decoder.decode(request.body)) as { readonly variables: Json }).variables)
  const drafts = (): readonly string[] => mailsTo(built).filter((body) => body.includes("stays a draft"))
  return { ...loop, built, look, reads, readied, drafts, mailsTo }
}

describe("the loop's ready listener, run by the Builder whose pull request was approved: it leaves draft once CI is green", () => {
  test("it looks every 120 s", () => {
    expect([reviewLoop.listens.find((one) => one.id === "ready")?.every, READY_LOOK_MS]).toEqual([120_000, 120_000])
  })

  test("the listener reads the gates and readies the pull request itself: the Builder's own call of pr.gates or pr.ready is refused", async () => {
    const { g, start } = loopGarden()
    const built = g.tendOf(await start("Build the shelf."))
    const ref = { owner: "o", repo: "r", number: 1 }
    expect([kindOf(await built.call("pr.gates", ref)), kindOf(await built.call("pr.ready", ref))]).toEqual([`denied: ${BUILDER_ROLE} does not pick pr.gates`, `denied: ${BUILDER_ROLE} does not pick pr.ready`])
  })

  test("a Builder of the loop's role started without the loop, and one whose work is not approved, read no gate and ready nothing", async () => {
    const { g, start, handIn } = loopGarden()
    const plain = g.wear(BUILDER_ROLE)
    await plain.leaveResult("done", `${LINK} at abc1234.`)
    const unapproved = await start("Build the shelf.")
    await handIn(unapproved)
    const before = g.world.http.sent().length
    await g.advance(READY_LOOK_MS)
    await g.acted()
    expect(g.world.http.sent().length - before).toBe(0)
  })

  test("a pull request already ready is settled: nothing is sent to GitHub, and on the next looks it reads no gate", async () => {
    const { look, reads, readied, drafts } = await readyGarden()
    await look(shownAs(1))
    const first = reads()
    await look(shownAs(1))
    await look(shownAs(1))
    expect([first, reads(), readied(), drafts()]).toEqual([1, 1, [], []])
  })

  test("while its check runs nothing is sent and nobody is told; once green it is marked ready once, and never again", async () => {
    const { look, readied, drafts, reads } = await readyGarden()
    await look(shownAs(1, DRAFT, RUNNING))
    await look(shownAs(1, DRAFT, RUNNING))
    const whileRunning = [readied().length, drafts().length, reads()]
    await look(shownAs(1, DRAFT), shownAs(1, DRAFT), READIED)
    const once = readied().length
    const before = reads()
    await look(shownAs(1))
    await look(shownAs(1))
    expect([whileRunning, once, readied(), reads() - before, drafts()]).toEqual([[0, 0, 2], 1, [{ id: `${NODE}_1` }], 0, []])
  })

  test("a red check sends nothing, and this listener writes no letter", async () => {
    const { look, readied, drafts, reads } = await readyGarden()
    await look(shownAs(1, DRAFT, FAILING))
    await look(shownAs(1, DRAFT, FAILING))
    expect([readied(), drafts(), reads()]).toEqual([[], [], 2])
  })

  test("a stacked draft is told once in the refusal's own words, not on the next looks, and once its base is the default branch it is marked ready", async () => {
    const { look, readied, drafts } = await readyGarden()
    await look(stackedRead, stackedRead)
    await look(stackedRead, stackedRead)
    await look(stackedRead, stackedRead)
    const whileStacked = [readied().length, drafts()]
    await look(shownAs(1, DRAFT), shownAs(1, DRAFT), READIED)
    expect([whileStacked, readied().length, drafts()]).toEqual([[0, [draftLetter(LINK, STACKED_WORDS)]], 1, [draftLetter(LINK, STACKED_WORDS)]])
    expect(draftLetter(LINK, STACKED_WORDS)).toBe(`Your pull request ${LINK} stays a draft: ${STACKED_WORDS}`)
  })

  test("a new reason it stays a draft is told once, after the first", async () => {
    const { look, drafts } = await readyGarden()
    const adr = shownAs(1, DRAFT, ADR)
    await look(stackedRead, stackedRead)
    await look(adr, adr)
    await look(adr, adr)
    expect(drafts()).toEqual([draftLetter(LINK, STACKED_WORDS), draftLetter(LINK, ADR_WORDS)])
  })

  test("a draft with the adr label is told once and stays a draft", async () => {
    const { look, readied, drafts } = await readyGarden()
    const adr = shownAs(1, DRAFT, ADR)
    await look(adr, adr)
    await look(adr, adr)
    expect([readied(), drafts()]).toEqual([[], [draftLetter(LINK, ADR_WORDS)]])
  })

  test("a pull request the pr toolkit answers as gone, because GitHub has none or it is closed or merged, is settled: nothing is sent, nobody is told, and it is not read again", async () => {
    const goneAs = async (...shown: readonly Answered[]): Promise<Json> => {
      const { g, look, readied, drafts, reads } = await readyGarden()
      await look(...shown)
      const outcomes = (await g.acted()).filter((one) => one.listener === "ready").map((one) => one.outcome.kind)
      const before = reads()
      await look(shownAs(1, DRAFT))
      return [outcomes, reads() - before, readied(), drafts()]
    }
    const settledQuietly = [["settled"], 0, [], []]
    expect([await goneAs(missingPull), await goneAs(shownAs(1, DRAFT, { state: "CLOSED" })), await goneAs(shownAs(1, { state: "MERGED" }))]).toEqual([
      settledQuietly,
      settledQuietly,
      settledQuietly,
    ])
  })

  test("a pull request closed between the gates read and the ready press is settled too: nothing is sent and it is not read again", async () => {
    const { g, look, readied, drafts, reads } = await readyGarden()
    await look(shownAs(1, DRAFT), shownAs(1, DRAFT, { state: "CLOSED" }))
    const outcomes = (await g.acted()).filter((one) => one.listener === "ready").map((one) => one.outcome.kind)
    const before = reads()
    await look(shownAs(1, DRAFT, { state: "CLOSED" }))
    expect([outcomes, reads() - before, readied(), drafts()]).toEqual([["settled"], 0, [], []])
  })

  test("a refused pr.gates marks nothing, and the next look readies it", async () => {
    const { look, readied, reads } = await readyGarden()
    refusing.calls = ["pr.gates"]
    await look()
    const whileRefused = [reads(), readied().length]
    refusing.calls = []
    await look(shownAs(1, DRAFT), shownAs(1, DRAFT), READIED)
    expect([whileRefused, readied().length]).toEqual([[0, 0], 1])
  })

  test("a refused mail keeps no told words, and the next look tells it once", async () => {
    const { look, drafts } = await readyGarden()
    refusing.calls = ["messages.mail"]
    await look(stackedRead, stackedRead)
    const whileRefused = drafts().length
    refusing.calls = []
    await look(stackedRead, stackedRead)
    await look(stackedRead, stackedRead)
    expect([whileRefused, drafts()]).toEqual([0, [draftLetter(LINK, STACKED_WORDS)]])
  })

  test("a pr.ready GitHub does not answer marks nothing, and the next look sends it again", async () => {
    const { look, readied, drafts } = await readyGarden()
    await look(shownAs(1, DRAFT), shownAs(1, DRAFT), status(502, [], ""))
    const whileLost = readied().length
    await look(shownAs(1, DRAFT), shownAs(1, DRAFT), READIED)
    await look(shownAs(1))
    expect([whileLost, readied().length, drafts()]).toEqual([1, 2, []])
  })
})

describe("the flow on the head's board, read from what the loop keeps", () => {
  const flowOf = (g: ReturnType<typeof loopGarden>["g"], head: TendyId): Json => {
    const read = g.reading(head, "review-loop.flow", {})
    return read !== null && read.kind === "read" ? read.value : null
  }

  const stepOf = (flow: Json, tendy: TendyId): Json => ((flow as { readonly nodes: readonly (readonly Json[])[] }).nodes.find((node) => node[1] === tendy) ?? [])[3] ?? null

  test("with the toolkit carried and nothing started, it draws no Tendy and says in one line how a Builder is started", async () => {
    const { g, head } = loopGarden()
    await g.advance(LOOK_MS)
    expect(flowOf(g, head)).toEqual({ name: FLOW_NAME, none: NOTHING_STARTED, nodes: [], edges: [] })
  })

  test("three Builders in three steps stand under the head that started them, the Reviewer beside the work it reviews, and where each stands in words, while what waits on the person is its card's to say", async () => {
    const { g, head, start, reviewerOf, handIn, post } = loopGarden()
    const building = await start("Order the seed.")
    const reviewed = await start("Hang the nets.")
    const waiting = await start("Count the crates.")
    await handIn(reviewed)
    for (const round of [1, 2, 3]) {
      await handIn(waiting)
      await post(reviewerOf(round), "request-changes")
    }
    await handIn(waiting)
    await g.advance(LOOK_MS)
    expect(flowOf(g, head)).toEqual({
      name: FLOW_NAME,
      none: NOTHING_STARTED,
      nodes: [
        ["tendy", head, ""],
        ["tendy", building, "", "building"],
        ["tendy", reviewed, "", "in review, round 1 of 3"],
        ["tendy", reviewerOf(0), "", "reviewing"],
        ["tendy", waiting, "", "3 rounds done"],
      ],
      edges: [
        [head, building, "started", "started by"],
        [head, reviewed, "started", "started by"],
        [reviewerOf(0), reviewed, "reviews", "reviewed by"],
        [head, waiting, "started", "started by"],
      ],
    })
  })

  test("the head that carries the loop holds the skill from a plan to Builders, and a Builder it starts holds the skill of handing in instead", async () => {
    const { g, head, entry, start } = loopGarden()
    const built = await start("Order the seed.")
    const skills = (who: TendyId) => g.holds(entry(who)!).skills.map((one) => String(one.name))
    expect([skills(head).includes(PLAN_TO_BUILDERS), skills(built).includes(PLAN_TO_BUILDERS), skills(built).includes("handing-in")]).toEqual([true, false, true])
  })

  test("a Tendy reads the same flow the person sees with review-loop.flow", async () => {
    const { g, head, lead, start } = loopGarden()
    const building = await start("Order the seed.")
    await g.advance(LOOK_MS)
    const read = await lead.call("review-loop.flow", {})
    expect(read).toEqual(done("flow", flowOf(g, head)) as never)
    expect(flowOf(g, head)).toEqual({ name: FLOW_NAME, none: NOTHING_STARTED, nodes: [["tendy", head, ""], ["tendy", building, "", "building"]], edges: [[head, building, "started", "started by"]] })
  })

  test("a pull request marked ready reads so, and one the pr toolkit answers as gone, missing or closed, reads gone and never ready", async () => {
    const stepAfter = async (...shown: readonly Answered[]): Promise<Json> => {
      const { g, head, built, look } = await readyGarden()
      await look(...shown)
      await g.advance(LOOK_MS)
      return stepOf(flowOf(g, head), built)
    }
    expect([await stepAfter(shownAs(1, DRAFT), shownAs(1, DRAFT), READIED), await stepAfter(shownAs(1)), await stepAfter(missingPull), await stepAfter(shownAs(1, DRAFT, { state: "CLOSED" }))]).toEqual(["pull request ready", "pull request ready", "pull request gone", "pull request gone"])
  })

  test("a head whose board does not show the flow gets it proposed by its first start, after what the board holds; a start while it waits proposes nothing more; once kept it draws the flow, and no start proposes it again", async () => {
    const { g, head, start } = loopGarden()
    g.swap({ kind: "role", role: defineRole({ id: "lead", tools: [], listens: [], skills: [], settings: [], secrets: [], board: "board.garden", helpers: [], carries: ["review-loop"], worksIn: { kind: "folder" }, programTools: "all", palette: "role-1", offeredFirst: false }) })
    await start("Order the seed.")
    const first = g.board(head).proposals.map((proposal) => proposal.edit)
    await start("Hang the nets.")
    const waiting = g.board(head).proposals.length
    g.lock(head)
    await start("Count the crates.")
    await g.advance(LOOK_MS)
    expect([first, waiting, g.board(head).proposals.length, (flowOf(g, head) as { readonly name: Json }).name]).toEqual([[{ kind: "add", region: { id: "flow", title: "Who builds what: each Builder, its Reviewer and where it stands", component: "review-loop.flow" } }], 1, 0, FLOW_NAME] as never)
  })

  test("a flow the person dropped is not proposed again by the head's next starts", async () => {
    const { g, head, start } = loopGarden()
    g.swap({ kind: "role", role: defineRole({ id: "lead", tools: [], listens: [], skills: [], settings: [], secrets: [], board: "board.garden", helpers: [], carries: ["review-loop"], worksIn: { kind: "folder" }, programTools: "all", palette: "role-1", offeredFirst: false }) })
    await start("Order the seed.")
    const proposed = g.board(head).proposals.map((proposal) => proposal.id)
    expect(proposed.map((id) => g.drop(head, id).kind)).toEqual(["done"])
    await start("Hang the nets.")
    await start("Count the crates.")
    expect([g.board(head).proposals, g.board(head).template.regions.filter((region) => region.component === "review-loop.flow")]).toEqual([[], []])
  })

  test("a head whose board already shows the flow gets no proposal from its starts", async () => {
    const { g, head, start } = loopGarden()
    await start("Order the seed.")
    await start("Hang the nets.")
    expect(g.board(head).proposals).toEqual([])
  })

  test("a Builder whose Reviewer ended before it posted reads Reviewer ended, before the person answers and after, with no Reviewer drawn", async () => {
    const { g, head, start, reviewerOf, handIn, asksOf, entry, look } = loopGarden()
    const built = await start("Order the seed.")
    await handIn(built)
    await g.leave(reviewerOf(0), { kind: "person" })
    await look()
    const before = stepOf(flowOf(g, head), built)
    const asked = asksOf(built).find((one) => one.context === reviewerGoneTrouble(entry(built)!.name, 0).context)
    expect((await g.answer(asked!.id, "Go on unreviewed")).kind).toBe("done")
    await look()
    const after = flowOf(g, head) as { readonly nodes: readonly Json[]; readonly edges: readonly (readonly Json[])[] }
    expect([before, stepOf(after, built), after.nodes.length, after.edges.map((edge) => edge[2])]).toEqual(["Reviewer ended", "Reviewer ended", 2, ["started"]] as never)
  })
})
