import { describe, expect, test } from "bun:test"
import { defineRole, defineToolkit, doneAll, type Answer, type GatedCall, type Json, type Tend, type TendyId, type Toolkit } from "tend"
import { garden, type Garden } from "tend/testing"

import github from "../github/index"
import { answer, detailOf, head, ok, pull, signedIn, status, TEND, why, type Pull } from "../github/fixtures"
import { allSent, doneOf, planted, REST, supervisedBy } from "./fixtures"
import pr from "./index"
import { NOBODY_LOOKS } from "./landing"

const LOOK = 5 * 60_000

const GRAPHQL = "https://api.github.com/graphql"
const B = { owner: "o", repo: "r", number: 1 }
const NODE = "PR_tray_1"
const COMMENTS = `${REST}/issues/1/comments`

const DRAFT: Pull = { isDraft: true }
const autoBy = (mergeMethod: string): Pull => ({ autoMergeRequest: { enabledAt: "2026-01-04T00:00:00Z", mergeMethod } })
const AUTO: Pull = autoBy("SQUASH")
const UNSAID_AUTO: Pull = { autoMergeRequest: { enabledAt: "2026-01-04T00:00:00Z" } }
const STACKED: Pull = { baseRefName: "robin/pr-7" }

const shows = (g: Garden, ...changes: readonly Pull[]): void => answer(g.world.http, detailOf(Object.assign({ ...pull(1, 1), id: NODE }, ...changes), { login: TEND }))

const mutates = (g: Garden, times: number): void => Array.from({ length: times }).forEach(() => answer(g.world.http, ok({ data: { done: { pullRequest: { number: 1 } } } })))

const comments = (g: Garden, times: number): void => Array.from({ length: times }).forEach((_, n) => g.world.http.respond("POST", COMMENTS, ok({ id: n + 1, html_url: `https://github.com/o/r/pull/1#issuecomment-${n + 1}` })))

const runs = (g: Garden, times: number): void =>
  Array.from({ length: times }).forEach(() => g.world.http.respond("GET", `${REST}/commits/${head(1, 1)}/check-runs?per_page=100&page=1`, ok({ total_count: 0, check_runs: [] })))

type State = "open" | "merged" | "closed"

const stands = (g: Garden, number: number, state: State, times: number): void =>
  Array.from({ length: times }).forEach(() => g.world.http.respond("GET", `${REST}/pulls/${number}`, ok({ number, merged: state === "merged", state: state === "open" ? "open" : "closed" })))

const queryOf = (body: Json): string => String((body as { readonly query: Json }).query)

const WRITES: readonly (readonly [string, string])[] = [
  ["convertPullRequestToDraft", "draft"],
  ["markPullRequestReadyForReview", "ready"],
  ["disablePullRequestAutoMerge", "autoMergeOff"],
  ["enablePullRequestAutoMerge", "autoMergeOn"],
]

const didFrom = (g: Garden, from: number): readonly string[] =>
  allSent(g)
    .slice(from)
    .flatMap((sent) => {
      if (sent.url === GRAPHQL && queryOf(sent.body).trimStart().startsWith("query")) return []
      if (sent.url === GRAPHQL) return [WRITES.find(([mutation]) => queryOf(sent.body).includes(mutation))?.[1] ?? queryOf(sent.body)]
      if (sent.method === "GET") return []
      if (sent.method === "POST" && sent.url === COMMENTS) return [`comment: ${String((sent.body as { readonly body: Json }).body)}`]
      return [`${sent.method} ${sent.url}`]
    })

const idOf = (tend: Tend): TendyId => {
  if (tend.caller.who.kind !== "tendy") throw new Error("not a Tendy")
  return tend.caller.who.tendy
}

const nameOf = (g: Garden, tendy: TendyId): string => g.roster.roster().entries.find((entry) => entry.id === tendy)?.name ?? ""

const lettersTo = (g: Garden, tendy: TendyId): readonly string[] => g.record().mails.filter((mail) => mail.to === tendy).map((mail) => mail.body)

const look = async (g: Garden): Promise<void> => {
  await g.advance(LOOK)
  await g.acted()
}

type Waiting = { readonly g: Garden; readonly holder: Tend; readonly from: number }

const waitingOn = (number: number, shown: readonly Pull[]): Promise<Waiting> => waitingWith(number, AUTO, shown)

const waitingWith = (number: number, auto: Pull, shown: readonly Pull[]): Promise<Waiting> => waitingIn(planted("t0ken"), number, auto, shown)

const waitingIn = async (g: Garden, number: number, auto: Pull, shown: readonly Pull[]): Promise<Waiting> => {
  const holder = g.wear("fixer")
  await holder.call("pr.take", B)
  shows(g, auto, ...shown)
  runs(g, shown.length)
  stands(g, number, "open", 1)
  mutates(g, 2)
  comments(g, 2)
  doneOf(await holder.call("pr.mergeRules", { ...B, rules: [`after: #${number}`] }))
  return { g, holder, from: allSent(g).length }
}

const outcomes = async (g: Garden): Promise<readonly Json[]> => (await g.acted()).filter((one) => one.listener === "afters").map((one) => one.outcome as unknown as Json)

const methodsFrom = (g: Garden, from: number): readonly Json[] =>
  allSent(g)
    .slice(from)
    .filter((sent) => sent.url === GRAPHQL && queryOf(sent.body).includes("enablePullRequestAutoMerge"))
    .map((sent) => (sent.body as { readonly variables: { readonly method: Json } }).variables.method ?? null)

const KEEP_REFUSED = "Safety holds pr.keepRules on the work repository for now"

const refusingKeeps: Toolkit = defineToolkit({
  id: "keeps-safety",
  name: "Keeps safety",
  settings: [],
  secrets: [],
  tools: { rules: { says: "What it rules on.", input: {}, onlyReads: true, call: async () => doneAll({ rules: "keeps" }) } },
  listens: [],
  publishes: {},
  base: false,
  supervises: {
    covers: "owner",
    supervisors: [
      {
        id: "no-keeps",
        when: async (_tend: Tend, call: GatedCall) => (call.gated.kind === "tool" && call.gated.call === "pr.keepRules" ? call : null),
        then: async () => ({ kind: "refuse" as const, reason: KEEP_REFUSED, stands: "until the person speaks" as const }),
      },
    ],
    helpers: [],
  },
  parts: {},
  skills: [],
  components: {},
  ended: async () => {},
})

const HEAD_CALLS = ["pr.take", "pr.train", "pr.trainAdd", "pr.trainEdge", "pr.trainUnedge", "pr.trainOff", "pr.held", "pr.leave", "github.pulls"]

const headRole = defineRole({ id: "head", tools: HEAD_CALLS, listens: [], skills: [], settings: [], secrets: [], board: "board.garden", helpers: [], carries: [], worksIn: { kind: "folder" }, programTools: "all", palette: "role-1", offeredFirst: false })

const CHECKED = (check: string): Pull => ({
  commits: { nodes: [{ commit: { statusCheckRollup: { state: "SUCCESS", contexts: { pageInfo: { hasNextPage: false }, nodes: [{ __typename: "CheckRun", name: check, status: "COMPLETED", conclusion: "SUCCESS", startedAt: "2026-01-04T00:00:00Z" }] } } } }] },
})

const answeredNo = (message: string) => ok({ data: { done: null }, errors: [{ type: "UNPROCESSABLE", path: ["done"], message }] })

const showsOf = (g: Garden, number: number, ...changes: readonly Pull[]): void => answer(g.world.http, detailOf(Object.assign({ ...pull(number, 1), id: `PR_tray_${number}` }, ...changes), { login: TEND }))

const waitsIn = async (g: Garden, holder: Tend, number: number, rules: readonly string[]): Promise<void> => {
  const ref = { ...B, number }
  await holder.call("pr.take", ref)
  showsOf(g, number, AUTO)
  rules.flatMap((rule) => (rule.startsWith("after: #") ? [Number(rule.slice(8))] : [])).forEach((after) => stands(g, after, "open", 1))
  mutates(g, 2)
  Array.from({ length: 2 }).forEach((_, n) => g.world.http.respond("POST", `${REST}/issues/${number}/comments`, ok({ id: n + 1, html_url: `https://github.com/o/r/pull/${number}#issuecomment-${n + 1}` })))
  doneOf(await holder.call("pr.mergeRules", { ...ref, rules }))
}

const READY_NOTE = "comment: 🌱 Tendy here. Every merge rule holds now, so I moved this pull request back to ready."

describe("the keeper looks when a pull request another waits on merges (AFTER-193)", () => {
  test("A merges: one look later B, which Tend drafted with auto-merge on, is ready with auto-merge on again and one comment saying why; a second look reads B alone and writes nothing", async () => {
    const { g, from } = await waitingOn(4, [])
    stands(g, 4, "merged", 2)
    shows(g, DRAFT)
    shows(g, DRAFT)
    mutates(g, 2)
    comments(g, 1)
    await look(g)
    const first = didFrom(g, from)
    const sent = allSent(g).length
    shows(g, AUTO)
    await look(g)
    expect([first, allSent(g).slice(sent).map((one) => one.url)]).toEqual([["ready", READY_NOTE, "autoMergeOn"], [GRAPHQL]])
  })

  test("A still open, B a draft Tend made: each look reads A once and B once, and writes nothing to B", async () => {
    const { g, from } = await waitingOn(4, [])
    stands(g, 4, "open", 2)
    shows(g, DRAFT)
    shows(g, DRAFT)
    await look(g)
    await look(g)
    expect([didFrom(g, from), allSent(g).map((one) => one.url).slice(from)]).toEqual([[], [`${REST}/pulls/4`, GRAPHQL, `${REST}/pulls/4`, GRAPHQL]])
  })

  test("A closes without merging: B stays as it is, nothing is written to it on GitHub, and its holder is told once; a second look tells nobody", async () => {
    const { g, holder, from } = await waitingOn(4, [])
    stands(g, 4, "closed", 2)
    await look(g)
    await look(g)
    expect([didFrom(g, from), lettersTo(g, idOf(holder))]).toEqual([
      [],
      [`#4 closed without merging, so o/r#1 still waits on it, and Tend leaves it as it is: the person or ${nameOf(g, idOf(holder))} removes "merges after #4" with pr.mergeRules.`],
    ])
    shows(g, DRAFT)
    const rules = doneOf(await holder.call("pr.gates", B)).held as { readonly unmet: readonly string[] }
    expect(rules.unmet).toEqual(["merges after #4"])
  })

  test("the person's Draft press still holds B after A merges: nothing is written, and the next look reads B but not A again and writes nothing either", async () => {
    const { g, from } = await waitingOn(4, [])
    shows(g, DRAFT)
    doneOf(await g.press(g.home).call("pr.draft", B))
    stands(g, 4, "merged", 2)
    shows(g, DRAFT)
    shows(g, DRAFT)
    await look(g)
    const sent = allSent(g).length
    shows(g, DRAFT)
    await look(g)
    expect([didFrom(g, from), allSent(g).slice(sent).some((one) => one.url === `${REST}/pulls/4`)]).toEqual([[], false])
  })

  test("a named gate still holds B after A merges: the after wait is released and nothing is written", async () => {
    const { g, holder, from } = await waitingOn(4, [])
    doneOf(await holder.call("pr.setGate", { ...B, name: "preview", until: { check: "deploy" } }))
    stands(g, 4, "merged", 2)
    shows(g, DRAFT)
    shows(g, DRAFT)
    await look(g)
    shows(g, DRAFT)
    const gates = doneOf(await holder.call("pr.gates", B)).held as { readonly unmet: readonly string[]; readonly gates: readonly Json[] }
    expect([didFrom(g, from), gates.unmet, gates.gates.length]).toEqual([[], [], 1])
  })

  test("the stack's gate still holds B after A merges: B is not marked ready and auto-merge stays off, so nothing merges it", async () => {
    const { g, holder, from } = await waitingOn(4, [STACKED])
    stands(g, 4, "merged", 2)
    shows(g, DRAFT, STACKED)
    shows(g, DRAFT, STACKED)
    runs(g, 2)
    await look(g)
    shows(g, DRAFT, STACKED)
    runs(g, 1)
    const gates = doneOf(await holder.call("pr.gates", B)).held as { readonly unmet: readonly string[] }
    expect([didFrom(g, from), gates.unmet]).toEqual([[], []])
  })

  test("with automations off in the garden the look writes nothing and reads nothing", async () => {
    const { g, holder, from } = await waitingOn(4, [])
    g.automate(g.home, "off")
    stands(g, 4, "merged", 2)
    shows(g, DRAFT)
    mutates(g, 2)
    comments(g, 1)
    await look(g)
    expect([allSent(g).length - from, lettersTo(g, idOf(holder))]).toEqual([0, []])
  })

  test("an after naming a pull request that cannot be seen is said to the holder once in words, never thrown, and B stays as it is", async () => {
    const { g, holder, from } = await waitingOn(9, [])
    g.world.http.respond("GET", `${REST}/pulls/9`, status(404, [], '{"message": "Not Found"}'))
    g.world.http.respond("GET", `${REST}/pulls/9`, status(404, [], '{"message": "Not Found"}'))
    await look(g)
    await look(g)
    const outcomes = (await g.acted()).filter((one) => one.listener === "afters").map((one) => one.outcome.kind)
    expect([didFrom(g, from), lettersTo(g, idOf(holder)), outcomes.includes("crashed")]).toEqual([
      [],
      [`#9 cannot be seen: closed, never existed, or out of reach, so o/r#1 may wait on it for good, and Tend leaves it as it is: the person or ${nameOf(g, idOf(holder))} removes "merges after #9" with pr.mergeRules.`],
      false,
    ])
  })

  test("a release write GitHub refuses after A merges is a trouble the look answers with, auto-merge waits for the ready, and the next look tries both again", async () => {
    const { g, from } = await waitingOn(4, [])
    stands(g, 4, "merged", 2)
    shows(g, DRAFT)
    shows(g, DRAFT)
    answer(g.world.http, status(502, [], ""))
    await look(g)
    const first = await outcomes(g)
    shows(g, DRAFT)
    shows(g, DRAFT)
    mutates(g, 2)
    comments(g, 1)
    await look(g)
    expect([first.map((one) => (one as { readonly kind: string }).kind), JSON.stringify(first).includes("ready: GitHub answered HTTP 502"), didFrom(g, from)]).toEqual([["failed"], true, ["ready", "ready", READY_NOTE, "autoMergeOn"]])
  })

  test("two pull requests whose keeps fail in one look are each named once in the outcome, in the order of their records, whichever was taken first", async () => {
    const g = planted("t0ken")
    const holder = g.wear("fixer")
    const waits = async (number: number, after: number): Promise<void> => {
      const ref = { ...B, number }
      await holder.call("pr.take", ref)
      answer(g.world.http, detailOf(Object.assign({ ...pull(number, 1), id: `PR_tray_${number}` }, AUTO), { login: TEND }))
      stands(g, after, "open", 1)
      mutates(g, 2)
      Array.from({ length: 2 }).forEach((_, n) => g.world.http.respond("POST", `${REST}/issues/${number}/comments`, ok({ id: n + 1, html_url: `https://github.com/o/r/pull/${number}#issuecomment-${n + 1}` })))
      doneOf(await holder.call("pr.mergeRules", { ...ref, rules: [`after: #${after}`] }))
    }
    await waits(2, 5)
    await waits(1, 4)
    const fails = (number: number, after: number): void => {
      stands(g, after, "merged", 2)
      Array.from({ length: 2 }).forEach(() => answer(g.world.http, detailOf(Object.assign({ ...pull(number, 1), id: `PR_tray_${number}` }, DRAFT), { login: TEND })))
      answer(g.world.http, status(502, [], ""))
    }
    fails(1, 4)
    fails(2, 5)
    await g.advance(LOOK)
    const said = JSON.stringify(await outcomes(g))
    expect([said.match(/o\/r#\d+: /g), said.match(/ready: GitHub answered HTTP 502/g)?.length, said.includes("o/r#1: o/r#1"), said.includes("o/r#2: o/r#2")]).toEqual([["o/r#1: ", "o/r#2: "], 2, false, false])
  })

  test("a fault reading A releases nothing and is a trouble; the next look reads A again", async () => {
    const { g, from } = await waitingOn(4, [])
    g.world.http.respond("GET", `${REST}/pulls/4`, status(502, [], ""))
    await look(g)
    const first = await outcomes(g)
    stands(g, 4, "merged", 2)
    shows(g, DRAFT)
    shows(g, DRAFT)
    mutates(g, 2)
    comments(g, 1)
    await look(g)
    expect([first.map((one) => (one as { readonly kind: string }).kind), JSON.stringify(first).includes("#4 could not be read"), didFrom(g, from)]).toEqual([["failed"], true, ["ready", READY_NOTE, "autoMergeOn"]])
  })

  test("auto-merge goes back on by the method it had when Tend turned it off, a rebase staying a rebase", async () => {
    const { g, from } = await waitingWith(4, autoBy("REBASE"), [])
    stands(g, 4, "merged", 2)
    shows(g, DRAFT)
    shows(g, DRAFT)
    mutates(g, 2)
    comments(g, 1)
    await look(g)
    expect([didFrom(g, from), methodsFrom(g, from)]).toEqual([["ready", READY_NOTE, "autoMergeOn"], ["REBASE"]])
  })

  test("auto-merge whose method was never kept is not turned back on by any method Tend picks: the holder is told so once", async () => {
    const { g, holder, from } = await waitingWith(4, UNSAID_AUTO, [])
    stands(g, 4, "merged", 2)
    shows(g, DRAFT)
    shows(g, DRAFT)
    mutates(g, 1)
    comments(g, 1)
    await look(g)
    await look(g)
    expect([didFrom(g, from), lettersTo(g, idOf(holder)).filter((one) => one.includes("which way it merged was not kept")).length]).toEqual([["ready", READY_NOTE], 1])
  })

  test("two keeps of B at once post the ready comment once", async () => {
    const { g, holder, from } = await waitingOn(4, [])
    stands(g, 4, "merged", 2)
    shows(g, DRAFT)
    shows(g, DRAFT)
    mutates(g, 4)
    comments(g, 2)
    await Promise.all([holder.call("pr.keepRules", B), holder.call("pr.keepRules", B)])
    expect(didFrom(g, from).filter((one) => one === READY_NOTE)).toEqual([READY_NOTE])
  })

  test("B merged outside Tend: when A merges nothing is written to B, what held it is forgotten, and the next look reads nothing", async () => {
    const { g, from } = await waitingOn(4, [])
    stands(g, 4, "merged", 1)
    shows(g, DRAFT, { state: "MERGED" })
    shows(g, DRAFT, { state: "MERGED" })
    await look(g)
    const sent = allSent(g).length
    await look(g)
    expect([didFrom(g, from), allSent(g).length - sent]).toEqual([[], 0])
  })

  test("B closed outside Tend: when A merges nothing is written to B, its holder is told once, and its rules, gates and the person's hold stay for a reopen", async () => {
    const { g, holder, from } = await waitingOn(4, [])
    doneOf(await holder.call("pr.setGate", { ...B, name: "preview", until: { check: "deploy" } }))
    shows(g, DRAFT)
    doneOf(await g.press(g.home).call("pr.draft", B))
    stands(g, 4, "merged", 2)
    shows(g, DRAFT, { state: "CLOSED" })
    await look(g)
    stands(g, 4, "merged", 1)
    shows(g, DRAFT, { state: "CLOSED" })
    await look(g)
    shows(g, DRAFT)
    const kept = doneOf(await holder.call("pr.gates", B)).held as { readonly rules: readonly Json[]; readonly gates: readonly Json[]; readonly held: Json }
    expect([didFrom(g, from), lettersTo(g, idOf(holder)).filter((one) => one.includes("o/r#1 is closed")).length, kept.rules.length, kept.gates.length, kept.held === null]).toEqual([[], 1, 1, 1, false])
  })

  test("the look asks Tend for the keep as a call Safety judges: when Safety refuses it nothing is written, and the looker is told once", async () => {
    const { g, holder, from } = await waitingIn(supervisedBy("t0ken", refusingKeeps), 4, AUTO, [])
    stands(g, 4, "merged", 2)
    shows(g, DRAFT)
    shows(g, DRAFT)
    await look(g)
    await look(g)
    expect([didFrom(g, from), lettersTo(g, idOf(holder)).filter((one) => one.includes(KEEP_REFUSED)).length]).toEqual([[], 1])
  })

  test("a looker whose role does not pick pr.keepRules, as a head that holds and drew the wait, is refused by admission, and it is told so once, not left in silence", async () => {
    const g = garden({ toolkits: [github, pr], roles: [headRole] })
    signedIn(g.world.processes, "t0ken")
    const head = g.wear("head")
    await head.call("pr.take", { owner: "o", repo: "r", number: 4 })
    await head.call("pr.take", B)
    answer(g.world.http, detailOf({ ...pull(4, 1), id: "PR_tray_4" }, { login: TEND }))
    doneOf(await head.call("pr.trainAdd", { owner: "o", repo: "r", number: 4 }))
    shows(g)
    doneOf(await head.call("pr.trainAdd", B))
    shows(g, AUTO)
    stands(g, 4, "open", 1)
    mutates(g, 2)
    comments(g, 2)
    doneOf(await head.call("pr.trainEdge", { from: { owner: "o", repo: "r", number: 4 }, to: B, kind: "after", steps: [] }))
    const from = allSent(g).length
    stands(g, 4, "merged", 1)
    shows(g, DRAFT)
    await look(g)
    expect([didFrom(g, from), lettersTo(g, idOf(head)).filter((one) => one.includes("pr.keepRules")).length]).toEqual([[], 1])
  })

  test("A merges while B's CI still runs: nothing is readied and auto-merge stays off on the draft; once CI is green the next look readies it and turns auto-merge on", async () => {
    const RUNNING: Pull = { commits: { nodes: [{ commit: { statusCheckRollup: { state: "PENDING" } } }] } }
    const { g, from } = await waitingOn(4, [])
    stands(g, 4, "merged", 2)
    shows(g, DRAFT, RUNNING)
    shows(g, DRAFT, RUNNING)
    runs(g, 4)
    await look(g)
    const first = didFrom(g, from)
    shows(g, DRAFT)
    shows(g, DRAFT)
    mutates(g, 2)
    comments(g, 1)
    await look(g)
    expect([first, didFrom(g, from)]).toEqual([[], ["ready", READY_NOTE, "autoMergeOn"]])
  })

  test("a keep that fails where no look will come back says that nothing looks again by itself and names pr.keepRules", async () => {
    const g = planted("t0ken")
    const person = g.press(g.home)
    shows(g, AUTO)
    stands(g, 4, "open", 1)
    answer(g.world.http, status(502, [], ""))
    answer(g.world.http, status(502, [], ""))
    comments(g, 1)
    const set = await person.call("pr.mergeRules", { ...B, rules: ["after: #4"] })
    expect([set.kind, why(set).endsWith(NOBODY_LOOKS)]).toEqual(["refused", true])
  })

  test("an after naming a pull request in another repository is refused in words when it is written", async () => {
    const g = planted("t0ken")
    const refused: Answer = await g.wear("fixer").call("pr.mergeRules", { ...B, rules: ["after: o/other#4"] })
    expect([refused.kind, why(refused)]).toEqual(["refused", '"after: o/other#4" names no pull request: write after: #<pr>, like after: #41'])
  })
})

describe("every waiting record is read on every look, each wait write is done once, a refusal GitHub answered is not a fault, and the record follows the effect (AFTER-193, round 4)", () => {
  test("S1: an auto-merge off GitHub failed under an accepted draft is sent again on the next look, and the draft is not", async () => {
    const g = planted("t0ken")
    const holder = g.wear("fixer")
    await holder.call("pr.take", B)
    shows(g, AUTO)
    stands(g, 4, "open", 1)
    answer(g.world.http, status(502, [], ""))
    mutates(g, 1)
    comments(g, 1)
    const set = await holder.call("pr.mergeRules", { ...B, rules: ["after: #4"] })
    const from = allSent(g).length
    stands(g, 4, "open", 2)
    shows(g, DRAFT, AUTO)
    shows(g, DRAFT, AUTO)
    mutates(g, 1)
    await look(g)
    expect([set.kind, didFrom(g, from)]).toEqual(["refused", ["autoMergeOff"]])
  })

  test("a pull request the person readied by hand while it waits is left as it is, with an approvals rule as without (N6)", async () => {
    const left = async (rules: readonly string[]): Promise<readonly string[]> => {
      const g = planted("t0ken")
      await waitsIn(g, g.wear("fixer"), 1, rules)
      const from = allSent(g).length
      stands(g, 4, "open", 2)
      shows(g)
      shows(g)
      mutates(g, 2)
      comments(g, 2)
      await look(g)
      return didFrom(g, from)
    }
    expect([await left(["after: #4"]), await left(["after: #4", "approvals: 1"])]).toEqual([[], []])
  })

  test("S2: an approvals rule that is met, with nothing drafted and auto-merge off, writes nothing and tells nobody over three looks", async () => {
    const g = planted("t0ken")
    const holder = g.wear("fixer")
    await waitsIn(g, holder, 1, ["approvals: 1"])
    const from = allSent(g).length
    Array.from({ length: 6 }).forEach(() => shows(g))
    mutates(g, 2)
    await look(g)
    await look(g)
    await look(g)
    expect([didFrom(g, from), lettersTo(g, idOf(holder))]).toEqual([[], []])
  })

  test("S3: a keep racing the person's pr.mergeRules with no rules brings no rule back, and nothing drafts the pull request again", async () => {
    const { g, holder, from } = await waitingOn(4, [])
    shows(g)
    shows(g)
    stands(g, 4, "open", 1)
    mutates(g, 1)
    comments(g, 2)
    const [kept, cleared] = await Promise.all([holder.call("pr.keepRules", B), g.press(g.home).call("pr.mergeRules", { ...B, rules: [] })])
    shows(g)
    const left = (doneOf(await holder.call("pr.gates", B)).held as { readonly rules: readonly Json[] }).rules
    expect([kept.kind, cleared.kind, left, didFrom(g, from).includes("draft")]).toEqual(["done", "done", [], false])
  })

  test("two keeps at once after A merges post the ready comment once, and the next look finds nothing owed", async () => {
    const { g, holder, from } = await waitingOn(4, [])
    stands(g, 4, "merged", 2)
    shows(g, DRAFT)
    shows(g, DRAFT)
    mutates(g, 4)
    comments(g, 2)
    await Promise.all([holder.call("pr.keepRules", B), holder.call("pr.keepRules", B)])
    const sent = allSent(g).length
    shows(g, AUTO)
    shows(g, AUTO)
    await look(g)
    expect([didFrom(g, from).filter((one) => one === READY_NOTE).length, didFrom(g, sent)]).toEqual([1, []])
  })

  test("S4: auto-merge on that GitHub answers no to is not a failure: it is sent once, the holder is told once in words, and the next looks write nothing", async () => {
    const { g, holder, from } = await waitingOn(4, [])
    stands(g, 4, "merged", 2)
    shows(g, DRAFT)
    shows(g, DRAFT)
    mutates(g, 1)
    answer(g.world.http, answeredNo("Pull request is in clean status"))
    comments(g, 1)
    await look(g)
    const first = await outcomes(g)
    Array.from({ length: 6 }).forEach(() => shows(g))
    mutates(g, 3)
    await look(g)
    await look(g)
    await look(g)
    const letters = lettersTo(g, idOf(holder))
    expect([first.map((one) => (one as { readonly kind: string }).kind), methodsFrom(g, from).length, letters.length, letters[0]?.includes("can merge now")]).toEqual([["settled"], 1, 1, true])
  })

  test("S5: a named gate's drift draft is kept as Tend's, so when the gate lifts the pull request is readied and auto-merge goes back on", async () => {
    const g = planted("t0ken")
    const holder = g.wear("fixer")
    await holder.call("pr.take", B)
    doneOf(await holder.call("pr.setGate", { ...B, name: "preview", until: { check: "deploy" } }))
    const from = allSent(g).length
    shows(g, AUTO)
    shows(g, AUTO)
    mutates(g, 2)
    comments(g, 2)
    await look(g)
    shows(g, DRAFT, CHECKED("deploy"))
    shows(g, DRAFT, CHECKED("deploy"))
    mutates(g, 2)
    comments(g, 2)
    await look(g)
    expect(didFrom(g, from).filter((one) => !one.startsWith("comment"))).toEqual(["autoMergeOff", "draft", "ready", "autoMergeOn"])
  })

  test("a look over three pull requests waiting on open ones reads each waited-on pull request once and each waiting one once, and writes nothing", async () => {
    const g = planted("t0ken")
    const holder = g.wear("fixer")
    await waitsIn(g, holder, 1, ["after: #4"])
    await waitsIn(g, holder, 2, ["after: #5"])
    await waitsIn(g, holder, 3, ["after: #6"])
    const from = allSent(g).length
    stands(g, 4, "open", 1)
    stands(g, 5, "open", 1)
    stands(g, 6, "open", 1)
    showsOf(g, 1, DRAFT)
    showsOf(g, 2, DRAFT)
    showsOf(g, 3, DRAFT)
    await look(g)
    const reads = allSent(g).slice(from).map((one) => (one.url === GRAPHQL ? "detail" : one.url.replace(REST, "")))
    expect([reads, didFrom(g, from)]).toEqual([["/pulls/4", "detail", "/pulls/5", "detail", "/pulls/6", "detail"], []])
  })

  test("R1: an untyped GraphQL error on auto-merge on is a fault: the look fails, auto-merge is not given up, and the next look sends it again", async () => {
    const { g, holder, from } = await waitingOn(4, [])
    stands(g, 4, "merged", 2)
    shows(g, DRAFT)
    shows(g, DRAFT)
    mutates(g, 1)
    answer(g.world.http, ok({ data: null, errors: [{ message: "Something went wrong while executing your query. This may be the result of a timeout" }] }))
    comments(g, 1)
    await look(g)
    const first = await outcomes(g)
    shows(g)
    shows(g)
    mutates(g, 1)
    await look(g)
    const letters = lettersTo(g, idOf(holder))
    expect([first.map((one) => (one as { readonly kind: string }).kind), methodsFrom(g, from).length, letters.some((one) => one.includes("can merge now"))]).toEqual([["failed"], 2, false])
  })

  test("R1: an untyped GraphQL error on a wait's draft is a fault: the draft is owed again on the next look", async () => {
    const g = planted("t0ken")
    const holder = g.wear("fixer")
    await holder.call("pr.take", B)
    shows(g)
    stands(g, 4, "open", 1)
    answer(g.world.http, ok({ data: null, errors: [{ message: "Something went wrong while executing your query. This may be the result of a timeout" }] }))
    await holder.call("pr.mergeRules", { ...B, rules: ["after: #4"] })
    const from = allSent(g).length
    stands(g, 4, "open", 2)
    shows(g)
    shows(g)
    mutates(g, 1)
    comments(g, 1)
    await look(g)
    expect(didFrom(g, from).filter((one) => !one.startsWith("comment"))).toEqual(["draft"])
  })
})
