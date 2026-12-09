import { describe, expect, test } from "bun:test"
import { actsFor, defineRole, defineToolkit, doneAll, type Answer, type GatedCall, type Json, type Tend, type TendyId, type Toolkit } from "tend"
import { garden, type Garden } from "tend/testing"

import { answer, detailOf, handFacts, head, kindOf, ok, pull, signedIn, startOf, status, TEND, why, type Pull } from "../github/fixtures"
import { allSent, doneOf, graphqlOk, lostAnswer, ONE, writesSent } from "./fixtures"
import pr from "./index"
import { STILL_DRAFT_WORDS } from "./rules"
import github from "../github/index"

const GRAPHQL = "https://api.github.com/graphql"
const REST = "https://api.github.com/repos/o/r"
const COMMENTS = `${REST}/issues/1/comments`
const MERGE = `${REST}/pulls/1/merge`
const NODE = "PR_kettle_1"
const LINK = "https://github.com/o/r/pull/1#issuecomment-9"
const NUDGE = "@review-bot please resolve the threads you opened"

const CALLS = Object.keys(pr.tools).map((name) => `pr.${name}`)

const role = (id: string) => defineRole({ id, tools: CALLS, listens: [], skills: [], settings: [], secrets: [], board: "board.garden", helpers: [], carries: [], worksIn: { kind: "folder" }, programTools: "all", palette: "role-1", offeredFirst: false })

const WORDED: readonly string[] = ["pr.liftGate", "pr.close", "pr.merge"]

const onWords = defineToolkit({
  id: "words-safety",
  name: "Words safety",
  settings: [],
  secrets: [],
  tools: { rules: { says: "What it rules on.", input: {}, onlyReads: true, call: async () => doneAll({ rules: "lifting gates" }) } },
  listens: [],
  words: {}, publishes: {},
  base: false,
  supervises: {
    covers: "owner",
    supervisors: [
      {
        id: "person-said",
        when: async (_tend: Tend, call: GatedCall) => (call.gated.kind === "tool" && WORDED.includes(call.gated.call) ? call : null),
        then: async (_tend: Tend, call: GatedCall) => ({ kind: "allow" as const, reason: "the person said so", words: call.caller.who.kind === "tendy" ? { kind: "typed" as const, tendy: call.caller.who.tendy, quote: "lift the preview gate on #1" } : null }),
      },
    ],
    helpers: [],
  },
  skills: [],
  components: {},
  ended: async () => {},
})

type Heard = { readonly answers: Answer[]; input: Json }

const lander = (heard: Heard) =>
  defineToolkit({
    id: "lander",
    name: "Lander",
    settings: [],
    secrets: [],
    tools: { idle: { says: "Does nothing.", input: {}, onlyReads: true, call: async () => doneAll({}) } },
    listens: [],
    base: false,
    supervises: null,
    words: {}, publishes: {
      kept: {
        shape: "list",
        every: 60_000,
        read: async (tend: Tend) => {
          heard.answers.push(await tend.call("pr.keepRules", heard.input))
          return []
        },
      },
    },
    skills: [],
    components: {},
    ended: async () => {},
  })

const plantedWith = (supervising: readonly Toolkit[]): { readonly g: Garden; readonly heard: Heard } => {
  const heard: Heard = { answers: [], input: ONE }
  const g = garden({ toolkits: [github, pr, lander(heard), ...supervising], roles: [role("fixer"), role("reviewer")] })
  signedIn(g.world.processes, "t0ken")
  return { g, heard }
}

const planted = (): { readonly g: Garden; readonly heard: Heard } => plantedWith([])

const call = (tend: Tend, name: string, input: Json): Promise<Answer> => tend.call(name, input)

const DRAFT: Pull = { isDraft: true }
const AUTO: Pull = { autoMergeRequest: { enabledAt: "2026-01-04T00:00:00Z", mergeMethod: "SQUASH" } }
const UNAPPROVED: Pull = { reviews: startOf([]) }
const approvedAt = (at: string, ...by: readonly string[]): Pull => ({
  reviews: startOf(by.map((login, n) => ({ id: `R${n}`, author: { __typename: "User", login }, authorAssociation: "MEMBER", state: "APPROVED", body: "", commit: { oid: at } }))),
})
const pushed: Pull = { headRefOid: head(1, 2), ...approvedAt(head(1, 2), "ana") }
const passing = (check: string): Pull => ({
  commits: { nodes: [{ commit: { statusCheckRollup: { state: "SUCCESS", contexts: { pageInfo: { hasNextPage: false }, nodes: [{ __typename: "CheckRun", name: check, status: "COMPLETED", conclusion: "SUCCESS", startedAt: "2026-01-04T00:00:00Z" }] } } } }] },
})

const shows = (g: Garden, ...changes: readonly Pull[]): void => answer(g.world.http, detailOf(Object.assign({ ...pull(1, 1), id: NODE }, ...changes), { login: TEND }))

const mutates = (g: Garden, times: number): void => Array.from({ length: times }).forEach(() => answer(g.world.http, graphqlOk({ done: { pullRequest: { number: 1 } } })))

const comments = (g: Garden, times: number): void => Array.from({ length: times }).forEach((_, n) => g.world.http.respond("POST", COMMENTS, ok({ id: n + 1, html_url: `https://github.com/o/r/pull/1#issuecomment-${n + 1}` })))

const mergedState = (g: Garden, number: number, merged: boolean): void => g.world.http.respond("GET", `${REST}/pulls/${number}`, ok({ number, merged }))

const WRITES: readonly (readonly [string, string])[] = [
  ["dequeuePullRequest", "dequeue"],
  ["convertPullRequestToDraft", "draft"],
  ["markPullRequestReadyForReview", "ready"],
  ["disablePullRequestAutoMerge", "autoMergeOff"],
  ["enablePullRequestAutoMerge", "autoMergeOn"],
]

const queryOf = (body: Json): string => String((body as { readonly query: Json }).query)

const did = (g: Garden): readonly string[] =>
  allSent(g).flatMap((sent) => {
    if (sent.url === GRAPHQL && queryOf(sent.body).trimStart().startsWith("query")) return []
    if (sent.url === GRAPHQL) return [WRITES.find(([mutation]) => queryOf(sent.body).includes(mutation))?.[1] ?? queryOf(sent.body)]
    if (sent.method === "GET") return []
    if (sent.method === "POST" && sent.url === COMMENTS) return ["comment"]
    if (sent.method === "PUT" && sent.url === MERGE) return ["merge"]
    return [`${sent.method} ${sent.url}`]
  })

const readsOf = (g: Garden): number => allSent(g).filter((sent) => sent.method === "GET" || (sent.url === GRAPHQL && queryOf(sent.body).trimStart().startsWith("query"))).length

const said = (g: Garden): readonly string[] => allSent(g).filter((sent) => sent.method === "POST" && sent.url === COMMENTS).map((sent) => String((sent.body as { readonly body: Json }).body))

const nameOf = (tend: Tend): string => tend.roster().entries.find((entry) => tend.caller.who.kind === "tendy" && entry.id === tend.caller.who.tendy)?.name ?? ""

const keepAs = (tend: Tend): Promise<Answer> => call(tend, "pr.keepRules", ONE)

const rulesAs = (tend: Tend, rules: readonly string[]): Promise<Answer> => call(tend, "pr.mergeRules", { ...ONE, rules })

describe("merge rules: what a keep does", () => {
  test("a pull request without rules or gates keeps nothing: no read, no write", async () => {
    const { g } = planted()
    expect(doneOf(await keepAs(g.wear("fixer")))).toEqual({ kept: "settled", unmet: [], wrote: [], answeredNo: [], lifted: [], waits: [], held: false, gated: [], judgedFrom: "nothing: it has no merge rules or gates" })
    expect(g.world.http.sent()).toEqual([])
  })

  test("a rule change posts one comment saying what changed and what the pull request waits on now", async () => {
    const { g } = planted()
    const fixer = g.wear("fixer")
    shows(g, DRAFT)
    comments(g, 1)
    const done = doneOf(await rulesAs(fixer, ["preview"]))
    expect(did(g)).toEqual(["comment"])
    expect(said(g)).toEqual([`🌱 Tendy here. ${nameOf(fixer).slice(0, 1).toUpperCase()}${nameOf(fixer).slice(1)} changed this pull request's merge rules: added a preview round passed at this head. It now waits on: a preview round passed at this head.`])
    expect(done.unmet).toEqual(["a preview round passed at this head"])
  })

  test("while a rule is unmet a keep turns auto-merge off and puts the pull request back to draft, approved or not, writes no status or banner, and posts one comment naming the rule, its setter and its release; a second keep posts nothing (581a0e2bda)", async () => {
    const { g } = planted()
    const fixer = g.wear("fixer")
    shows(g, DRAFT)
    comments(g, 1)
    await rulesAs(fixer, ["preview"])
    shows(g, AUTO)
    mutates(g, 2)
    comments(g, 1)
    const done = doneOf(await keepAs(fixer))
    shows(g, DRAFT)
    await keepAs(fixer)
    expect(did(g)).toEqual(["comment", "autoMergeOff", "draft", "comment"])
    expect(done.wrote).toEqual(["auto-merge off", "draft"])
    expect(said(g)[1]).toContain(`- a preview round passed at this head, set by ${nameOf(fixer)} at 2026-`)
    expect(said(g)[1]).toContain("It goes back to ready once a preview round passes at its head and is recorded with pr.ruleMet.")
  })

  test("a queued pull request whose rule is unmet is taken out of the merge queue before it goes to draft, so the queue cannot land it", async () => {
    const { g } = planted()
    const fixer = g.wear("fixer")
    shows(g, DRAFT)
    comments(g, 1)
    await rulesAs(fixer, ["preview"])
    shows(g, { isMergeQueueEnabled: true, mergeQueueEntry: { position: 1 } })
    mutates(g, 2)
    comments(g, 1)
    const done = doneOf(await keepAs(fixer))
    expect(did(g)).toEqual(["comment", "dequeue", "draft", "comment"])
    expect(done.wrote).toEqual(["out of the merge queue", "draft"])
  })

  test("auto-merge turned off alone posts nothing", async () => {
    const { g } = planted()
    const fixer = g.wear("fixer")
    shows(g, DRAFT)
    comments(g, 1)
    await rulesAs(fixer, ["preview"])
    shows(g, DRAFT, AUTO)
    mutates(g, 1)
    await keepAs(fixer)
    expect(did(g)).toEqual(["comment", "autoMergeOff"])
  })

  test("an unapproved pull request with a rule unmet goes to draft too, and is marked ready once every rule holds, posting one comment for each; the merged pull request is read once", async () => {
    const { g } = planted()
    const person = g.press(g.home)
    shows(g, UNAPPROVED)
    mergedState(g, 4, false)
    mutates(g, 1)
    comments(g, 2)
    await rulesAs(person, ["after: #4"])
    shows(g, UNAPPROVED, DRAFT)
    mergedState(g, 4, true)
    mutates(g, 1)
    comments(g, 1)
    const done = doneOf(await keepAs(person))
    shows(g, UNAPPROVED)
    await keepAs(person)
    expect(did(g)).toEqual(["draft", "comment", "comment", "ready", "comment"])
    expect(done.wrote).toEqual(["ready"])
    expect(said(g)[2]).toBe("🌱 Tendy here. Every merge rule holds now, so I moved this pull request back to ready.")
    expect(allSent(g).filter((sent) => sent.url === `${REST}/pulls/4`)).toHaveLength(2)
  })

  test("once every rule holds a keep marks the draft it made ready and turns auto-merge on again, and auto-merge on posts nothing (eeb329f39)", async () => {
    const { g } = planted()
    const fixer = g.wear("fixer")
    shows(g, AUTO)
    mutates(g, 2)
    comments(g, 2)
    await rulesAs(fixer, ["approvals: 2"])
    shows(g, DRAFT, approvedAt(head(1, 1), "ana", "kim"))
    mutates(g, 2)
    comments(g, 1)
    doneOf(await keepAs(fixer))
    expect(did(g)).toEqual(["autoMergeOff", "draft", "comment", "comment", "ready", "comment", "autoMergeOn"])
  })

  test("a comment GitHub refuses leaves the draft standing, and the keep is refused naming what failed and what went through", async () => {
    const { g } = planted()
    const fixer = g.wear("fixer")
    shows(g, DRAFT)
    comments(g, 1)
    await rulesAs(fixer, ["preview"])
    shows(g)
    mutates(g, 1)
    g.world.http.respond("POST", COMMENTS, status(422, [], '{"message": "Validation Failed"}'))
    const kept = await keepAs(fixer)
    expect([kindOf(kept), why(kept)]).toEqual(["unreachable", "not kept whole: the comment saying why: GitHub answered HTTP 422; draft went through; a look tries again while automations are on in the looker's garden and Safety lets the call through; otherwise call pr.keepRules once the trouble clears"])
    shows(g, DRAFT)
    await keepAs(fixer)
    expect(did(g)).toEqual(["comment", "draft", "comment"])
  })

  test("an after rule holds the pull request carrying it and no other: the one it names keeps nothing", async () => {
    const { g } = planted()
    const fixer = g.wear("fixer")
    shows(g, DRAFT)
    mergedState(g, 4, false)
    comments(g, 1)
    await rulesAs(fixer, ["after: #4"])
    const sent = g.world.http.sent().length
    expect(doneOf(await call(fixer, "pr.keepRules", { ...ONE, number: 4 })).wrote).toEqual([])
    expect(g.world.http.sent()).toHaveLength(sent)
  })
})

describe("merge rules: who changes them (eeb329f39)", () => {
  test("only the person or whoever set a rule removes it, and only the person clears a note", async () => {
    const { g } = planted()
    const fixer = g.wear("fixer")
    const reviewer = g.wear("reviewer")
    shows(g, DRAFT)
    comments(g, 1)
    await rulesAs(fixer, ["preview", "note: wait for the launch"])
    const theirs = await rulesAs(reviewer, ["note: wait for the launch"])
    const ownNote = await rulesAs(fixer, ["preview"])
    expect([kindOf(theirs), why(theirs)]).toEqual(["denied", `only the person, whoever set it or the Tendy that started its setter removes "a preview round passed at this head"; ${nameOf(fixer)} set it: keep it in the rules, or ask the person`])
    expect([kindOf(ownNote), why(ownNote)]).toEqual(["denied", "only the person clears a note"])
    shows(g, DRAFT)
    comments(g, 1)
    expect(doneOf(await rulesAs(g.press(g.home), [])).rules).toEqual([])
    expect(said(g)[1]).toBe("🌱 Tendy here. The person changed this pull request's merge rules: cleared a preview round passed at this head and a note the person must clear. It has no merge rules now.")
  })

  test("the Tendy that started a rule's setter clears it, and the comment says it cleared it for the setter; a sibling cannot", async () => {
    const { g } = planted()
    const starter = g.wear("fixer")
    const sibling = g.wear("fixer")
    const child = g.wear("reviewer")
    const entry = g.roster.roster().entries.find((one) => child.caller.who.kind === "tendy" && one.id === child.caller.who.tendy)!
    if (starter.caller.who.kind !== "tendy") throw new Error("the starter is a Tendy")
    g.roster.put({ ...entry, parent: starter.caller.who.tendy })
    shows(g, DRAFT)
    comments(g, 1)
    await rulesAs(child, ["preview"])
    expect(kindOf(await rulesAs(sibling, []))).toBe("denied")
    shows(g, DRAFT)
    comments(g, 1)
    expect(doneOf(await rulesAs(starter, [])).rules).toEqual([])
    expect(said(g).at(-1)).toBe(`🌱 Tendy here. ${nameOf(starter).slice(0, 1).toUpperCase()}${nameOf(starter).slice(1)} changed this pull request's merge rules: cleared a preview round passed at this head for ${nameOf(child)}. It has no merge rules now.`)
  })

  test("a rule met is recorded only with a link into that pull request, and only for a rule it has", async () => {
    const { g } = planted()
    const fixer = g.wear("fixer")
    const elsewhere = await call(fixer, "pr.ruleMet", { ...ONE, rule: "preview", link: "https://github.com/o/r/pull/2#issuecomment-9" })
    expect([kindOf(elsewhere), why(elsewhere)]).toEqual(["invalid", "the link must point into #1, like https://github.com/o/r/pull/1#issuecomment-123: the comment that records it"])
    expect(g.world.http.sent()).toEqual([])
    shows(g)
    const none = await call(fixer, "pr.ruleMet", { ...ONE, rule: "preview", link: LINK })
    expect([kindOf(none), why(none)]).toEqual(["invalid", "o/r#1 has no preview rule to meet: set it with pr.mergeRules first"])
  })
})

describe("the presses that land (53bec6d78, eeb329f39)", () => {
  const metAtFirstHead = async (g: Garden, tend: Tend): Promise<void> => {
    shows(g, DRAFT)
    comments(g, 1)
    await rulesAs(tend, ["preview"])
    shows(g, DRAFT)
    shows(g, DRAFT)
    expect(doneOf(await call(tend, "pr.ruleMet", { ...ONE, rule: "preview", link: LINK })).unmet).toEqual([])
  }

  test("a merge press judges at-head rules at the head GitHub shows at the press: a preview met at the old head counts unmet after a push no keep has judged, the person's press too", async () => {
    const { g } = planted()
    await metAtFirstHead(g, g.wear("fixer"))
    const person = g.press(g.home)
    shows(g, pushed)
    const merged = await call(person, "pr.merge", { ...ONE, how: "squash" })
    shows(g, pushed, DRAFT)
    const readied = await call(person, "pr.ready", ONE)
    expect([kindOf(merged), why(merged)]).toEqual([
      "denied",
      "#1 has unmet merge rules, so it neither merges nor leaves draft and auto-merge stays off: a preview round passed at this head. pr.view lists them; Tend marks it ready once every rule holds",
    ])
    expect(kindOf(readied)).toBe("denied")
    expect(did(g)).toEqual(["comment"])
  })

  test("at the head the keep judged, every rule holding, its holder's merge goes through at that head", async () => {
    const { g } = planted()
    const fixer = g.wear("fixer")
    await call(fixer, "pr.take", ONE)
    await metAtFirstHead(g, fixer)
    shows(g)
    g.world.http.respond("PUT", MERGE, ok({ merged: true, sha: head(1, 1) }))
    expect(doneOf(await call(fixer, "pr.merge", { ...ONE, how: "squash" }))).toEqual({ merged: 1, head: head(1, 1), how: "squash" })
    expect(allSent(g).at(-1)).toEqual({ method: "PUT", url: MERGE, body: { merge_method: "squash", sha: head(1, 1) } })
  })

  const heldAndMet = async (): Promise<{ readonly g: Garden; readonly fixer: Tend }> => {
    const { g } = planted()
    const fixer = g.wear("fixer")
    await call(fixer, "pr.take", ONE)
    await metAtFirstHead(g, fixer)
    return { g, fixer }
  }

  const QUEUED: Pull = { isMergeQueueEnabled: true }

  test("where the base takes a merge queue, the press joins the queue at that head and never tries the direct merge; what held it stays until it lands", async () => {
    const { g, fixer } = await heldAndMet()
    shows(g, QUEUED)
    answer(g.world.http, graphqlOk({ enqueuePullRequest: { mergeQueueEntry: { position: 3 } } }))
    expect(doneOf(await call(fixer, "pr.merge", { ...ONE, how: "squash" }))).toEqual({ queued: 1, head: head(1, 1), position: 3 })
    expect(allSent(g).at(-1)?.body).toMatchObject({ query: expect.stringContaining("enqueuePullRequest"), variables: { id: NODE, head: head(1, 1) } })
    expect(did(g)).not.toContain("merge")
    shows(g, QUEUED)
    expect(doneOf(await call(fixer, "pr.gates", ONE)).held).toMatchObject({ rules: [expect.anything()] })
  })

  test("a pull request already in the merge queue is not sent again: the press answers its place", async () => {
    const { g, fixer } = await heldAndMet()
    shows(g, QUEUED, { mergeQueueEntry: { position: 2 } })
    const before = allSent(g).length
    expect(doneOf(await call(fixer, "pr.merge", { ...ONE, how: "squash" }))).toEqual({ queued: 1, head: head(1, 1), position: 2 })
    expect(allSent(g).slice(before).some((sent) => sent.method === "PUT" || queryOf(sent.body).includes("enqueuePullRequest"))).toBe(false)
  })

  test("the person's Draft press takes a queued pull request out of the merge queue first, then makes it a draft and holds it", async () => {
    const { g } = planted()
    const person = g.press(g.home)
    shows(g, QUEUED, { mergeQueueEntry: { position: 1 } })
    mutates(g, 2)
    expect(doneOf(await call(person, "pr.draft", ONE))).toEqual({ draft: 1, sent: true, dequeued: true, held: true })
    expect(did(g)).toEqual(["dequeue", "draft"])
  })

  test("when the merge queue refuses it, the press is refused with the queue's own words", async () => {
    const { g, fixer } = await heldAndMet()
    shows(g, QUEUED)
    answer(g.world.http, ok({ data: null, errors: [{ type: "UNPROCESSABLE", path: ["enqueuePullRequest"], message: "Pull request is not mergeable" }] }))
    expect(why(await call(fixer, "pr.merge", { ...ONE, how: "squash" }))).toContain("Pull request is not mergeable")
  })

  test("a merged pull request is held by nothing afterwards: its rules, its gates and the person's hold are forgotten", async () => {
    const { g } = planted()
    const person = g.press(g.home)
    await metAtFirstHead(g, person)
    await call(person, "pr.setGate", { ...ONE, name: "preview", until: { check: "deploy" } })
    shows(g, DRAFT)
    await call(person, "pr.draft", ONE)
    shows(g)
    g.world.http.respond("PUT", MERGE, ok({ merged: true, sha: head(1, 1) }))
    expect(doneOf(await call(person, "pr.merge", { ...ONE, how: "squash" }))).toEqual({ merged: 1, head: head(1, 1), how: "squash" })
    shows(g)
    expect(doneOf(await call(person, "pr.gates", ONE)).held).toEqual({ rules: [], unmet: [], gates: [], held: null })
  })

  test("after the person's Draft press no other hand merges or readies the pull request and no keep readies it or turns auto-merge on, until the person's own Merge press (aa5d442f5)", async () => {
    const { g } = planted()
    const person = g.press(g.home)
    const fixer = g.wear("fixer")
    await call(fixer, "pr.take", ONE)
    shows(g, AUTO)
    mergedState(g, 4, false)
    mutates(g, 2)
    comments(g, 2)
    await rulesAs(person, ["after: #4"])
    shows(g, DRAFT)
    expect(doneOf(await call(person, "pr.draft", ONE))).toEqual({ draft: 1, sent: false, dequeued: false, held: true })
    shows(g, DRAFT)
    mergedState(g, 4, true)
    expect(doneOf(await keepAs(fixer)).wrote).toEqual([])
    shows(g, DRAFT)
    const readied = await call(fixer, "pr.ready", ONE)
    shows(g)
    const merged = await call(fixer, "pr.merge", { ...ONE, how: "squash" })
    const held = "the person holds #1: their Draft press keeps it from merging or leaving draft until their own Merge press"
    expect([why(readied), why(merged)]).toEqual([held, held])
    shows(g)
    g.world.http.respond("PUT", MERGE, ok({ merged: true }))
    await call(person, "pr.merge", { ...ONE, how: "squash" })
    shows(g)
    expect(doneOf(await call(fixer, "pr.view", ONE)).held).toMatchObject({ held: null })
    expect(did(g)).toEqual(["autoMergeOff", "draft", "comment", "comment", "merge"])
  })

  test("the Auto merge press is the person's: anyone else is refused, and it does not turn on for a draft or one with unmet rules", async () => {
    const { g } = planted()
    const person = g.press(g.home)
    const theirs = await call(g.wear("fixer"), "pr.autoMerge", { ...ONE, on: false })
    expect([kindOf(theirs), why(theirs)]).toEqual(["denied", "only the person turns #1's auto-merge on or off"])
    shows(g, DRAFT)
    expect(why(await call(person, "pr.autoMerge", { ...ONE, on: true }))).toBe("#1 is a draft: mark it ready first")
    shows(g, DRAFT)
    comments(g, 1)
    await rulesAs(person, ["preview"])
    shows(g)
    expect(why(await call(person, "pr.autoMerge", { ...ONE, on: true }))).toContain("#1 has unmet merge rules")
    expect(did(g)).toEqual(["comment"])
  })

  test("the person's Auto merge off is not turned on again by a keep: Tend only restores what it turned off", async () => {
    const { g } = planted()
    const person = g.press(g.home)
    const fixer = g.wear("fixer")
    shows(g, AUTO)
    mutates(g, 2)
    comments(g, 2)
    await rulesAs(fixer, ["approvals: 2"])
    shows(g, DRAFT)
    expect(doneOf(await call(person, "pr.autoMerge", { ...ONE, on: false }))).toEqual({ autoMerge: false, sent: false })
    shows(g, DRAFT, approvedAt(head(1, 1), "ana", "kim"))
    mutates(g, 1)
    comments(g, 1)
    expect(doneOf(await keepAs(fixer)).wrote).toEqual(["ready"])
  })
})

describe("a pull request that is no longer open", () => {
  test("a closed or a merged pull request is not marked ready: refused gone, saying which, and nothing is sent", async () => {
    const readiedAs = async (state: string): Promise<readonly Json[]> => {
      const { g } = planted()
      shows(g, DRAFT, { state })
      const answered = await call(g.press(g.home), "pr.ready", ONE)
      return [kindOf(answered), why(answered), did(g)]
    }
    expect([await readiedAs("CLOSED"), await readiedAs("MERGED")]).toEqual([
      ["gone", "#1 is closed, so it is not marked ready", []],
      ["gone", "#1 is merged, so it is not marked ready", []],
    ])
  })
})

describe("facts Tend's own code passes", () => {
  const factsJson = (changes: Parameters<typeof handFacts>[0]): string => JSON.stringify(handFacts({ id: NODE, number: 1, url: "https://github.com/o/r/pull/1", ...changes }))

  test("a keep given the pull request's facts and its repository's open pull requests reads no pull request again, an after rule naming an open one included", async () => {
    const { g, heard } = planted()
    shows(g, DRAFT)
    mergedState(g, 2, false)
    comments(g, 1)
    await rulesAs(g.press(g.home), ["after: #2"])
    const before = readsOf(g)
    heard.input = { ...ONE, facts: factsJson({ autoMerge: true }), open: [2] }
    mutates(g, 2)
    comments(g, 1)
    await g.advance(60_000)
    const done = doneOf(heard.answers[0] ?? { kind: "refused", refusal: { kind: { kind: "gone" }, why: "no keep ran" } } as never)
    expect([done.judgedFrom, done.wrote, readsOf(g) - before]).toEqual(["the facts given", ["auto-merge off", "draft"], 0])
  })

  test("a Tendy's keep is judged from GitHub's own read, never from the facts it passes", async () => {
    const { g } = planted()
    const fixer = g.wear("fixer")
    shows(g, DRAFT)
    comments(g, 1)
    await rulesAs(fixer, ["preview"])
    shows(g)
    mutates(g, 1)
    comments(g, 1)
    const done = doneOf(await call(fixer, "pr.keepRules", { ...ONE, facts: factsJson({ draft: true }), open: [] }))
    expect([done.judgedFrom, done.wrote]).toEqual(["GitHub, read now", ["draft"]])
  })

  test("facts that are not this pull request's facts are refused", async () => {
    const { g, heard } = planted()
    shows(g, DRAFT)
    comments(g, 1)
    await rulesAs(g.press(g.home), ["preview"])
    heard.input = { ...ONE, facts: JSON.stringify({ number: 1 }), open: [] }
    await g.advance(60_000)
    expect(kindOf(heard.answers[0] as Answer)).toBe("invalid")
  })
})

describe("gates a Tendy sets (39699bf6d, 2d029d9d8)", () => {
  const gateAs = (tend: Tend, name: string, check: string) => call(tend, "pr.setGate", { ...ONE, name, until: { check } })

  test("a gated pull request that left draft with auto-merge on is put back and refused a merge or a ready press naming the gate; once its check passes the gate lifts, its setter is told, and the draft Tend made is readied with auto-merge back on", async () => {
    const { g } = planted()
    const fixer = g.wear("fixer")
    await call(fixer, "pr.take", ONE)
    expect(doneOf(await gateAs(fixer, "preview", "deploy"))).toEqual({ gated: 1, gate: "preview (until its deploy check passes)" })
    shows(g, AUTO)
    mutates(g, 2)
    expect(doneOf(await keepAs(fixer))).toMatchObject({ wrote: ["auto-merge off", "draft"], gated: ["preview (until its deploy check passes)"] })
    shows(g)
    const merged = await call(fixer, "pr.merge", { ...ONE, how: "squash" })
    shows(g, DRAFT)
    const readied = await call(g.press(g.home), "pr.ready", ONE)
    expect([why(merged), why(readied)]).toEqual([
      "#1 is gated by preview (until its deploy check passes): it stays a draft with auto-merge off, and it does not merge, until then: it lifts by itself when that check passes at the head, and lifting it by hand is the person's",
      "#1 is gated by preview (until its deploy check passes): it stays a draft with auto-merge off, and it does not merge, until then: it lifts by itself when that check passes at the head, and lifting it by hand is the person's",
    ])
    shows(g, DRAFT, passing("deploy"))
    mutates(g, 2)
    expect(doneOf(await keepAs(fixer))).toMatchObject({ kept: "settled", wrote: ["ready", "auto-merge on"], gated: [], waits: [] })
    expect(g.record().mails.map((mail) => mail.body)).toEqual(["The preview gate on #1 lifted: its deploy check passed. Tend no longer keeps #1 a draft for it."])
    expect(did(g)).toEqual(["autoMergeOff", "draft", "ready", "autoMergeOn"])
  })

  test("a Tendy replaces only a gate it set and never lifts one, even when a supervisor allows its lift: the gate lifts by itself when its check passes, or by the person's hand", async () => {
    const { g } = planted()
    const fixer = g.wear("fixer")
    await gateAs(fixer, "preview", "deploy")
    const replaced = await gateAs(g.wear("reviewer"), "preview", "e2e")
    const lifted = await call(fixer, "pr.liftGate", { ...ONE, name: "preview" })
    expect([kindOf(replaced), kindOf(lifted)]).toEqual(["denied", "denied"])
    expect(why(lifted)).toBe("#1's preview gate lifts by itself when its check passes at the head; lifting it by hand is the person's, never a Tendy's")
    expect(doneOf(await call(g.press(g.home), "pr.liftGate", { ...ONE, name: "preview" }))).toEqual({ lifted: "preview" })
    const words = plantedWith([onWords]).g
    const heard = words.wear("fixer")
    await gateAs(heard, "preview", "deploy")
    expect(kindOf(await call(heard, "pr.liftGate", { ...ONE, name: "preview" }))).toBe("denied")
    expect([g.world.http.sent(), words.world.http.sent()]).toEqual([[], []])
  })

  test("a gate whose setter ended still lifts, and the keep says nobody was told", async () => {
    const { g } = planted()
    const fixer = g.wear("fixer")
    await gateAs(fixer, "preview", "deploy")
    await g.leave(fixer.caller.who.kind === "tendy" ? fixer.caller.who.tendy : g.home, { kind: "tendy", tendy: g.home })
    shows(g, DRAFT, passing("deploy"))
    expect(doneOf(await keepAs(g.press(g.home))).lifted).toEqual(["preview: its setter has ended, so nobody was told"])
  })

  test("a gate waits for a check and nothing else: one naming a file is not a gate Tend knows", async () => {
    const { g } = planted()
    const answered = await call(g.wear("fixer"), "pr.setGate", { ...ONE, name: "report", until: { file: "reports/*.md" } })
    expect(kindOf(answered)).toBe("invalid")
    expect(why(answered)).toContain("check")
  })

  test("pr.view and pr.gates say the rules, the gates and the hold, each with who set it and what releases it", async () => {
    const { g } = planted()
    const person = g.press(g.home)
    await gateAs(person, "preview", "deploy")
    shows(g, DRAFT)
    comments(g, 1)
    await rulesAs(person, ["testRecord"])
    shows(g, DRAFT)
    await call(person, "pr.draft", ONE)
    shows(g, DRAFT)
    const held = doneOf(await call(person, "pr.gates", ONE)).held
    expect(held).toEqual({
      rules: [{ rule: "a test record posted at this head", setBy: "the person", at: "2026-01-05T09:00:00.000Z", met: false, releases: "a test record is posted at its head and recorded with pr.ruleMet" }],
      unmet: ["a test record posted at this head"],
      gates: [{ name: "preview", until: "its deploy check passes at the head", setBy: "the person", at: "2026-01-05T09:00:00.000Z", releases: "its deploy check passing at the head, or the person lifting it by hand" }],
      held: { by: "the person", at: "2026-01-05T09:00:00.000Z", releases: "the person's own pr.merge press" },
    })
  })
})

describe("who merges a pull request (AFTER-126)", () => {
  test("a Tendy that does not hold it is refused its merge in words naming its holder and how to ask, and GitHub is not called", async () => {
    const { g } = planted()
    const holder = g.wear("fixer")
    const other = g.wear("fixer")
    await call(holder, "pr.take", ONE)
    const merged = await call(other, "pr.merge", { ...ONE, how: "squash" })
    expect([kindOf(merged), why(merged), g.world.http.sent()]).toEqual([
      "denied",
      `o/r#1 is held by ${nameOf(holder)}, and only its holder or the person's own press merges it: write to ${nameOf(holder)} with messages.mail`,
      [],
    ] as never)
  })

  test("with Safety on, a supervisor allowing a Tendy's merge does not make it the holder: it is refused naming pr.take, and GitHub is not called", async () => {
    const { g } = plantedWith([onWords])
    const merged = await call(g.wear("fixer"), "pr.merge", { ...ONE, how: "squash" })
    expect([kindOf(merged), why(merged), g.world.http.sent()]).toEqual(["denied", "nobody holds o/r#1, and only its holder or the person's own press merges it: hold it first with pr.take", []] as never)
  })
})

describe("who closes a pull request (AFTER-126)", () => {
  const CLOSE = `${REST}/pulls/1`
  const closed = (g: Garden): void => g.world.http.respond("PATCH", CLOSE, ok({ html_url: "https://github.com/o/r/pull/1" }))
  const closeAs = (tend: Tend): Promise<Answer> => call(tend, "pr.close", ONE)
  const kept = async (g: Garden): Promise<readonly string[]> => (await g.keys("pr")).filter((key) => key.startsWith("pr:"))

  test("its holder closes it; then its record is forgotten and nobody holds it, its claim gone too", async () => {
    const { g } = planted()
    const fixer = g.wear("fixer")
    await call(fixer, "pr.take", ONE)
    await call(fixer, "pr.claim", { ...ONE, minutes: 30 })
    closed(g)
    expect(doneOf(await closeAs(fixer))).toEqual({ closed: true, url: "https://github.com/o/r/pull/1", comment: null })
    expect([allSent(g).map((sent) => [sent.method, sent.url]), doneOf(await call(fixer, "pr.held", {})).held, await kept(g)]).toEqual([[["PATCH", CLOSE]], [], []] as never)
  })

  test("a Tendy that does not hold it is refused in words naming its holder and how to ask, or saying nobody holds it, and GitHub is not called", async () => {
    const { g } = planted()
    const holder = g.wear("fixer")
    const other = g.wear("fixer")
    const unheld = await closeAs(other)
    await call(holder, "pr.take", ONE)
    const held = await closeAs(other)
    expect([[kindOf(unheld), why(unheld)], [kindOf(held), why(held)], g.world.http.sent()]).toEqual([
      ["denied", "nobody holds o/r#1, and only its holder or the person's own press closes it: hold it first with pr.take"],
      ["denied", `o/r#1 is held by ${nameOf(holder)}, and only its holder or the person's own press closes it: write to ${nameOf(holder)} with messages.mail`],
      [],
    ] as never)
  })

  test("the person's press closes it; with Safety on, a supervisor allowing a Tendy's close does not, and the refusal names pr.take", async () => {
    const { g } = planted()
    closed(g)
    const pressed = await closeAs(g.press(g.home))
    const words = plantedWith([onWords]).g
    const worded = await closeAs(words.wear("fixer"))
    expect([pressed.kind, [kindOf(worded), why(worded)], writesSent(g).length, words.world.http.sent()]).toEqual(["done", ["denied", "nobody holds o/r#1, and only its holder or the person's own press closes it: hold it first with pr.take"], 1, []] as never)
  })

  test("its holder is refused a close while the person's Draft press holds it or a named gate stands, in the words a merge is refused, and nothing is sent", async () => {
    const { g } = planted()
    const fixer = g.wear("fixer")
    await call(fixer, "pr.take", ONE)
    shows(g, DRAFT)
    await call(g.press(g.home), "pr.draft", ONE)
    const drafted = await closeAs(fixer)
    const gated = plantedWith([]).g
    const gater = gated.wear("fixer")
    await call(gater, "pr.take", ONE)
    await call(gater, "pr.setGate", { ...ONE, name: "preview", until: { check: "deploy" } })
    const gatedClose = await closeAs(gater)
    expect([[kindOf(drafted), why(drafted)], [kindOf(gatedClose), why(gatedClose)], writesSent(g), gated.world.http.sent()]).toEqual([
      ["denied", "the person holds #1: their Draft press keeps it from merging or leaving draft until their own Merge press"],
      ["denied", "#1 is gated by preview (until its deploy check passes): it stays a draft with auto-merge off, and it does not merge, until then: it lifts by itself when that check passes at the head, and lifting it by hand is the person's"],
      [],
      [],
    ] as never)
  })
})

describe("pr.resolveBot (bf0247ffd)", () => {
  const withNudge = (): Garden => {
    const { g } = planted()
    g.choose("pr.botNudge", NUDGE)
    return g
  }

  test("posts only the comment the person's setting names, once per head", async () => {
    const g = withNudge()
    const fixer = g.wear("fixer")
    shows(g)
    comments(g, 1)
    expect(doneOf(await call(fixer, "pr.resolveBot", ONE)).done).toBe(`Asked the review bot to resolve its threads on #1 at ${head(1, 1).slice(0, 7)}`)
    shows(g)
    expect(doneOf(await call(fixer, "pr.resolveBot", ONE)).posted).toBeNull()
    expect(said(g)).toEqual([NUDGE])
  })

  test("a post GitHub did not answer that landed is not repeated", async () => {
    const g = withNudge()
    const fixer = g.wear("fixer")
    shows(g)
    g.world.http.respond("POST", COMMENTS, lostAnswer)
    shows(g, { comments: { nodes: [{ id: "C9", author: { __typename: "User", login: TEND }, body: NUDGE }] } })
    expect(doneOf(await call(fixer, "pr.resolveBot", ONE)).posted).toBeNull()
    shows(g)
    await call(fixer, "pr.resolveBot", ONE)
    expect(said(g)).toEqual([NUDGE])
  })

  test("with no nudge set it posts nothing and says where to set it", async () => {
    const { g } = planted()
    const answered = await call(g.wear("fixer"), "pr.resolveBot", ONE)
    expect([kindOf(answered), why(answered)]).toEqual(["invalid", "pr.botNudge is empty: no comment asks the review bot to resolve its threads; the person sets it in settings"])
    expect(g.world.http.sent()).toEqual([])
  })
})

describe("a Tendy that no longer holds a pull request, or never held it, neither merges nor closes it (AFTER-126)", () => {
  const acts = async (tend: Tend): Promise<readonly (readonly [string, string])[]> => {
    const merged = await call(tend, "pr.merge", { ...ONE, how: "squash" })
    const closed = await call(tend, "pr.close", ONE)
    return [
      [kindOf(merged), why(merged)],
      [kindOf(closed), why(closed)],
    ]
  }
  const tendyOf = (tend: Tend): TendyId => (tend.caller.who.kind === "tendy" ? tend.caller.who.tendy : ("" as TendyId))
  const refusedFor = (holder: string | null): readonly (readonly [string, string])[] =>
    ["merges", "closes"].map((act) => [
      "denied",
      holder === null
        ? `nobody holds o/r#1, and only its holder or the person's own press ${act} it: hold it first with pr.take`
        : `o/r#1 is held by ${holder}, and only its holder or the person's own press ${act} it: write to ${holder} with messages.mail`,
    ])

  test("a holder that left it with pr.leave is refused, and GitHub is not called", async () => {
    const { g } = planted()
    const fixer = g.wear("fixer")
    await call(fixer, "pr.take", ONE)
    await call(fixer, "pr.leave", { ...ONE, why: "the person will finish it by hand" })
    expect([await acts(fixer), g.world.http.sent()]).toEqual([refusedFor(null), []] as never)
  })

  test("a holder whose pull request another took over is refused, naming the one that holds it now, and GitHub is not called", async () => {
    const { g } = planted()
    const lead = g.wear("fixer")
    const started = await lead.start({ role: "fixer", parent: actsFor(lead.caller), name: null, brief: "Fix the kettle.", machine: null, route: null, once: null, reads: { kind: "tip" }, tells: "nobody" })
    const first = g.tendOf((started.kind === "done" ? started.done.started : "") as TendyId)
    await call(first, "pr.take", ONE)
    await call(lead, "pr.leave", { ...ONE, why: "the person said to leave it" })
    const second = g.wear("fixer")
    await call(second, "pr.take", ONE)
    expect([await acts(first), g.world.http.sent()]).toEqual([refusedFor(nameOf(second)), []] as never)
  })

  test("a holder that was ended is refused before pr is reached, as no Tendy on the roster, and GitHub is not called", async () => {
    const { g } = planted()
    const fixer = g.wear("fixer")
    await call(fixer, "pr.take", ONE)
    await g.leave(tendyOf(fixer), { kind: "tendy", tendy: g.home })
    const gone = ["unknown", `no Tendy ${tendyOf(fixer)} is on the roster`]
    expect([await acts(fixer), g.world.http.sent()]).toEqual([[gone, gone], []] as never)
  })

  test("a Tendy in another garden that does not hold it is refused, naming its holder, and GitHub is not called", async () => {
    const { g } = planted()
    const holder = g.wear("fixer")
    await call(holder, "pr.take", ONE)
    const lead = g.wear("fixer")
    const started = await lead.start({ role: "fixer", parent: actsFor(lead.caller), name: null, brief: "Fix the lid.", machine: null, route: null, once: null, reads: { kind: "tip" }, tells: "nobody" })
    const elsewhere = g.tendOf((started.kind === "done" ? started.done.started : "") as TendyId)
    expect([await acts(elsewhere), g.world.http.sent()]).toEqual([refusedFor(nameOf(holder)), []] as never)
  })
})

describe("only a holding pr recorded decides a merge or a close, never a pull-request link in a Tendy's result (AFTER-126)", () => {
  const LINKED = "https://github.com/o/r/pull/1"
  const NOBODY = (act: string): readonly [string, string] => [
    "denied",
    `nobody holds o/r#1, and only its holder or the person's own press ${act} it: hold it first with pr.take`,
  ]
  const acts = async (tend: Tend): Promise<readonly (readonly [string, string])[]> => {
    const merged = await call(tend, "pr.merge", { ...ONE, how: "squash" })
    const closed = await call(tend, "pr.close", ONE)
    return [
      [kindOf(merged), why(merged)],
      [kindOf(closed), why(closed)],
    ]
  }

  test("a Tendy alive before pr first kept who holds what, whose result names a link it never took, is refused its merge and its close, and GitHub is not called", async () => {
    const { g } = planted()
    const old = g.wear("fixer")
    await old.leaveResult("fixed", `${LINKED} at abc1234.`)
    expect([await acts(old), g.world.http.sent()]).toEqual([[NOBODY("merges"), NOBODY("closes")], []] as never)
  })

  test("after its holder closes it, the holder's result naming its link does not make it the holder again", async () => {
    const { g } = planted()
    const fixer = g.wear("fixer")
    await call(fixer, "pr.take", ONE)
    g.world.http.respond("PATCH", `${REST}/pulls/1`, ok({ html_url: LINKED }))
    await call(fixer, "pr.close", ONE)
    await fixer.leaveResult("closed", `${LINKED} is closed.`)
    const sent = g.world.http.sent().length
    expect([await acts(fixer), g.world.http.sent().length]).toEqual([[NOBODY("merges"), NOBODY("closes")], sent] as never)
  })
})
