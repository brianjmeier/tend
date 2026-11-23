import { describe, expect, test } from "bun:test"
import { resolve } from "node:path"

import { garden } from "tend/testing"

import { loadRegistry, type Registry } from "../../apps/daemon/src/registry/index"
import { RoleId, type Json, type TendyId } from "../../packages/protocol/src/index"
import { CallName } from "../../packages/tend/src/ids"
import { defineRole, defineToolkit, done, refusesNothing } from "../../packages/tend/src/index"
import { realWorld } from "../../packages/world/src/real"
import github from "../../toolkits/github/index"
import { answer, detailOf, GRAPHQL, head, ok, pull, startOf, status, TEND, type Answered } from "../../toolkits/github/fixtures"
import { graphqlOk, missingPull } from "../../toolkits/pr/fixtures"
import { WATCH_LOOK_MS } from "../../toolkits/pr/watch"
import pr from "../../toolkits/pr/index"
import messagesToolkit from "../../toolkits/messages/index"
import gardenToolkit from "../../toolkits/garden/index"
import tendyToolkit from "../../toolkits/tendy/index"
import builder from "../builder/index"
import gardener from "../gardener/index"
import reviewer from "../reviewer/index"
import { REVIEW_APPROVED } from "../reviewer/outcomes"
import fixer, { draftLetter, LETTER_LOG_LINES, OWED_LOOK_MS, READY_LOOK_MS, SETTLED_PULLS, TOLD, TOLD_AT_MOST } from "./index"

const ROOT = resolve(import.meta.dir, "../..")
const FIXER = RoleId.spelled("fixer")
const CALLS_NAMED = /`([a-z-]+\.[a-zA-Z]+)`/g

const PICKS = [
  "pr.find",
  "pr.view",
  "pr.diff",
  "pr.logs",
  "pr.owes",
  "pr.reply",
  "pr.progress",
  "pr.edit",
  "pr.attach",
  "pr.resolveBot",
  "push.push",
  "push.squash",
  "tunnels.tunnel",
  "tunnels.closeTunnel",
  "tunnels.list",
  "databases.lease",
  "databases.held",
  "databases.release",
  "messages.mail",
  "files.give",
  "messages.ask",
  "messages.withdraw",
  "tendy.listen",
  "tendy.unlisten",
  "tendy.listeners",
  "tendy.leaveResult",
  "tendy.result",
  "tendy.proposeName",
  "pr.gates",
  "pr.ready",
]

const NOT_PICKED = [
  "pr.resolve",
  "pr.mergeRules",
  "pr.ruleMet",
  "pr.keepRules",
  "pr.setGate",
  "pr.liftGate",
  "pr.review",
  "pr.merge",
  "pr.draft",
  "pr.autoMerge",
  "pr.claim",
  "pr.release",
  "board.add",
  "board.move",
  "board.remove",
]

const registry = async (): Promise<Registry> => {
  const loaded = await loadRegistry(realWorld().files, (path) => import(path), [ROOT], [])
  if (loaded.kind === "refused") throw new Error(loaded.why)
  return loaded.registry
}

const callOf = (call: string): CallName => {
  const parsed = CallName.parse(call)
  if (parsed.kind === "refused") throw new Error(`${call} is not a call`)
  return parsed.id
}

const fixing = (): string => fixer.skills.find((skill) => skill.name === "fixing")?.body ?? ""

const said = (): string => fixing().replace(/\s+/g, " ")

describe("the Fixer, the role a Tendy wears for one fix round on a pull request it is handed", () => {
  test("it loads with every tool that ships through the real registry, as a role a started Tendy can wear", async () => {
    const code = await registry()
    expect(code.roles().find((info) => info.id === FIXER)).toMatchObject({ name: "Fixer", pickable: true })
  })

  test("every call it picks is a tool of a real tool", async () => {
    const code = await registry()
    expect(fixer.tools.filter((call) => code.tool(callOf(call)) === null)).toEqual([])
  })

  test("it picks what a fix round calls and nothing else", () => {
    expect([...fixer.tools].map(String).sort()).toEqual([...PICKS].sort())
  })

  test("it picks tendy.leaveResult and tendy.result; its fixing skill says to leave its result when the round is done, fixed or nothing to change, with the link, the head and what changed, and nothing of whose result to read", () => {
    const words = fixer.skills.map((skill) => skill.body).join("\n").toLowerCase()
    expect(["tendy.leaveResult", "tendy.result"].filter((call) => !fixer.tools.includes(call as never))).toEqual([])
    expect(said()).toContain("commit only on the pull request's own branch. When the round is done, leave your result with `tendy.leaveResult`: the outcome `fixed`, or `nothing to change`, and in its words the pull request's link, its head commit and what you changed.")
    expect(["tendy.result", "reviewer", "approved", "what happens next"].filter((word) => words.includes(word))).toEqual([])
  })

  test("it picks no merge rule, gate it sets or lifts, review, merge, draft, claim or board proposal", () => {
    const picked: readonly string[] = fixer.tools
    expect(NOT_PICKED.filter((call) => picked.includes(call))).toEqual([])
  })

  test("it says nothing of who judges it, has no helper, and starts on the pull-request board", () => {
    expect([fixer.template, "supervises" in fixer, "supervisedBy" in fixer, fixer.helpers]).toEqual(["pull-request", false, false, []] as never)
  })

  test("it declares two listeners, owed and ready, each looking every 120 s", () => {
    expect(fixer.listens.map((listener) => [listener.id, listener.every])).toEqual([["owed", 120_000], ["ready", 120_000]] as never)
  })

  test("it declares fixer.repository, a folder or a repository's address left empty until the person names one, keeps no secret, and works in a worktree of it", () => {
    expect([fixer.settings, fixer.secrets, fixer.worksIn]).toEqual([
      [{ id: "fixer.repository", label: "The repository each Fixer works in, in a worktree of its own", default: "", control: { kind: "repository" }, refuses: refusesNothing }],
      [],
      { kind: "worktree", repository: "fixer.repository" },
    ] as never)
  })

  test("it has two skills, fixing and delegating, and each names only calls the role picks or holds from the garden toolkit", () => {
    const picked: readonly string[] = [...fixer.tools, ...Object.keys(gardenToolkit.tools).map((tool) => `garden.${tool}`)]
    const unpicked = fixer.skills.map((skill): readonly [string, readonly string[]] => [skill.name, [...skill.body.matchAll(CALLS_NAMED)].map((found) => found[1]!).filter((call) => !picked.includes(call))])
    expect(unpicked).toEqual([["fixing", []], ["delegating", []]])
  })

  test("it starts a Tendy with the Builder's own words about delegating", () => {
    const delegating = (role: typeof fixer): string => role.skills.find((skill) => skill.name === "delegating")?.body ?? ""
    expect(delegating(fixer)).toBe(delegating(builder))
  })

  test("its delegating skill says what each place is for, and writes no flow into them", () => {
    const words = (fixer.skills.find((skill) => skill.name === "delegating")?.body ?? "").replace(/\s+/g, " ")
    expect(words).toContain("Say where it starts. `inside` starts it in your own garden, for work it does for you alone. `beside` starts it next to you, in the garden you stand in, as a peer on the same project.")
    const lower = words.toLowerCase()
    expect(["builder", "reviewer", "fixer", "lander", "gardener", "send it", "hand it", "report back", "report to"].filter((word) => lower.includes(word))).toEqual([])
  })

})

describe("the fixing skill's words", () => {
  test("every finding is a hypothesis checked against the code first", () => {
    expect(said()).toContain("Treat every finding as a hypothesis: check it against the code before you change anything")
  })

  test("each finding is answered where it was made, with pr.reply", () => {
    expect(said()).toContain("Answer each finding where it was made, with `pr.reply`")
  })

  test("a round with nothing to change leaves the head exactly as it is", () => {
    expect(said()).toContain("A round with nothing to change leaves the head exactly as it is")
  })

  test("a rebase or force-push only for a conflict, a stacked base that moved or a rebase GitHub refused, never because the branch is behind the default branch", () => {
    expect(said()).toContain("Rebase or force-push only for a conflict, a stacked base that moved, or a rebase GitHub refused, never because the branch is behind the default branch.")
  })

  test("a conflicting draft, or one whose stacked base moved, gets the rebase-only pass: rebase, resolve, run what the rebase touched, push; no review or CI fixes; it stays a draft", () => {
    const words = said()
    expect(words).toContain("When the pull request is a draft and conflicts with its base, or its stacked base moved, the round is a rebase-only pass: rebase it onto its base, resolve the conflicts, run the tests and typechecks the rebase touched, and push.")
    expect(words).toContain("Fix no review finding and no failing check, and do not mark it ready: it stays a draft.")
  })

  test("on a pull request with the adr label every push waits for the person's \"Push it.\", a rebase-only pass included", () => {
    expect(said()).toContain('On a pull request with the adr label, every push waits for the person, a rebase-only pass included: commit locally, and push only after they say "Push it."')
  })

  test("it names no Tendy, no role to send work back to and no flow after the fix", () => {
    const words = fixing().replace(CALLS_NAMED, "").toLowerCase()
    expect(["builder", "reviewer", "lander", "gardener", "safety", "tendy", "hand off", "hand it", "report to", "report back", "send it"].filter((word) => words.includes(word))).toEqual([])
  })
})

const LINK = "https://github.com/o/r/pull/1"

const RED = { nodes: [{ commit: { statusCheckRollup: { state: "FAILURE" } } }] }

const clean = (): Answered => detailOf(pull(1, 1), { login: TEND })

const failing = (): Answered => detailOf({ ...pull(1, 1), commits: RED }, { login: TEND })

const failingAndAsked = (): Answered => detailOf({ ...pull(1, 1), commits: RED, reviews: startOf([]) }, { login: TEND })

const AT = head(1, 1).slice(0, 7)

const UNREAD_LOGS = "  its logs were not read: GitHub could not be reached: nothing answers POST https://api.github.com/graphql"

const CI_LETTER = `Your pull request ${LINK} at ${AT} owes:\n- fix, owed to CI: CI fails at the head\n${UNREAD_LOGS}`

const THREAD_LINE = "- answer, owed to @ana: @ana's thread is unresolved"

const REST = "https://api.github.com/repos/o/r"

const CHECK_RUNS = `${REST}/commits/${head(1, 1)}/check-runs?per_page=100`

const checkRun = (id: number, name: string, conclusion: string): Json => ({ id, name, status: "completed", conclusion, html_url: `https://github.com/o/r/runs/${id}` })

const logLines = (count: number): string => Array.from({ length: count }, (_, at) => (at + 1 === count ? `##[error]step ${at + 1} failed` : `step ${at + 1}`)).join("\n")

const refusing = { calls: [] as readonly string[] }

const WARDEN = defineToolkit({
  id: "warden",
  name: "Warden",
  settings: [],
  secrets: [],
  tools: { refusing: { says: "The calls the warden refuses today.", input: {}, onlyReads: true, call: async () => done("refusing", [...refusing.calls]) } },
  listens: [],
  publishes: {},
  base: false,
  supervises: { covers: "owner", supervisors: [{ id: "not-today", when: async (_tend, call) => (call.gated.kind === "tool" && refusing.calls.includes(call.gated.call) ? true : null), then: async () => ({ kind: "refuse", reason: "Not today." }) }], helpers: [] },
  parts: {},
  ended: async () => {},
})

const decoder = new TextDecoder()

const owedGarden = (wearing: "fixer" | "builder") => {
  refusing.calls = []
  const g = garden({ toolkits: [github, pr, tendyToolkit, messagesToolkit, WARDEN], roles: [gardener, builder, reviewer, fixer] })
  g.choose("github.token", "t0ken")
  const tend = g.wear(wearing)
  const me = (tend.caller.who.kind === "tendy" ? tend.caller.who.tendy : g.home) as TendyId
  const look = async (answers: readonly Answered[]): Promise<readonly string[]> => {
    const seen: string[] = []
    for (const answered of answers) {
      answer(g.world.http, answered)
      seen.push(...(await g.advance(OWED_LOOK_MS)).filter((one) => one.listener === "owed").map((one) => one.seen))
      await g.acted()
    }
    return seen
  }
  const letters = (): readonly string[] => g.record().mails.filter((mail) => mail.to === me).map((mail) => mail.body)
  const asked = (): readonly Json[] => g.world.http.sent().filter((request) => request.url === GRAPHQL).map((request) => (JSON.parse(decoder.decode(request.body)) as { readonly variables: Json }).variables)
  return { g, tend, me, look, letters, asked }
}

describe("which pull request is a Fixer's own: the first link to one in the words of its own last result", () => {
  test("a Fixer with no result asks nothing and is told nothing", async () => {
    const { look, letters, asked } = owedGarden("fixer")
    const seen = await look([failing(), failing()])
    expect([seen, asked(), letters()]).toEqual([["nothing", "nothing"], [], []])
  })

  test("a result whose words name no pull request asks nothing", async () => {
    const { tend, look, letters, asked } = owedGarden("fixer")
    await tend.leaveResult("fixed", "abc1234: the lid stays on. https://github.com/o/r/issues/4 is closed.")
    const seen = await look([failing(), failing()])
    expect([seen, asked(), letters()]).toEqual([["nothing", "nothing"], [], []])
  })

  test("the first link among other words is the one, and a second link after it is not read", async () => {
    const { tend, look, letters, asked } = owedGarden("fixer")
    await tend.leaveResult("fixed", `Pushed abc1234 to ${LINK}, stacked on https://github.com/o/r/pull/2; tests ran.`)
    await look([failing()])
    expect([asked(), letters()]).toEqual([[{ owner: "o", name: "r", number: 1 }, { owner: "o", name: "r", number: 1 }], [CI_LETTER]])
  })

  test("a result it left while it wore another role is its own: a Builder that names a pull request and becomes a Fixer hears what it owes", async () => {
    const { tend, look, letters } = owedGarden("builder")
    await tend.leaveResult("done", `${LINK} at abc1234: the shelf holds jars.`)
    await tend.takeRole("fixer")
    await look([failing()])
    expect(letters()).toEqual([CI_LETTER])
  })

  test("a Builder in the same garden with the same result hears nothing: the listener is the Fixer's", async () => {
    const { tend, look, letters, asked } = owedGarden("builder")
    await tend.leaveResult("done", `${LINK} at abc1234: the shelf holds jars.`)
    await look([failing(), failing()])
    expect([asked(), letters()]).toEqual([[], []])
  })

  test("a result naming another pull request later is picked up by itself", async () => {
    const { tend, look, letters, asked } = owedGarden("fixer")
    await tend.leaveResult("fixed", `${LINK} at abc1234.`)
    await look([failing()])
    await tend.leaveResult("fixed", "https://github.com/o/r/pull/2 at def5678.")
    await look([detailOf({ ...pull(2, 1), commits: RED }, { login: TEND })])
    expect([asked().map((sent) => (sent as { readonly number: number }).number), letters()]).toEqual([[1, 1, 2, 2], [CI_LETTER, `Your pull request https://github.com/o/r/pull/2 at ${head(2, 1).slice(0, 7)} owes:\n- fix, owed to CI: CI fails at the head\n${UNREAD_LOGS}`]])
  })
})

describe("the Fixer's listener owed, the edge from what its pull request owes to the Fixer", () => {
  test("a failing check is told once, in one letter that names the pull request, and not on the next looks", async () => {
    const { tend, look, letters, asked } = owedGarden("fixer")
    await tend.leaveResult("fixed", `${LINK} at abc1234.`)
    await look([failing(), failing(), failing()])
    expect([letters(), asked().length]).toEqual([[CI_LETTER], 4])
  })

  test("a second debt appearing later is told alone", async () => {
    const { tend, look, letters } = owedGarden("fixer")
    await tend.leaveResult("fixed", `${LINK} at abc1234.`)
    await look([failing(), failingAndAsked(), failingAndAsked()])
    expect(letters()).toEqual([CI_LETTER, `Your pull request ${LINK} at ${AT} owes:\n${THREAD_LINE}`])
  })

  test("every debt not yet told goes in the one letter, one per line, and follow-ups are not listed", async () => {
    const { tend, look, letters } = owedGarden("fixer")
    await tend.leaveResult("fixed", `${LINK} at abc1234.`)
    await look([failingAndAsked(), failing()])
    expect(letters()).toEqual([`${CI_LETTER}\n${THREAD_LINE}`])
  })

  test("a pull request that owes nothing sends nothing, its follow-ups included", async () => {
    const { tend, look, letters, asked } = owedGarden("fixer")
    await tend.leaveResult("fixed", `${LINK} at abc1234.`)
    await look([clean(), clean()])
    expect([letters(), asked().length]).toEqual([[], 2])
  })

  test("a pull request pr.owes answers as not found sends nothing, and the listener goes on looking", async () => {
    const { tend, look, letters, asked } = owedGarden("fixer")
    await tend.leaveResult("fixed", `${LINK} at abc1234.`)
    await look([missingPull, missingPull])
    await look([failing()])
    expect([letters(), asked().length]).toEqual([[CI_LETTER], 4])
  })

  test("a closed or merged pull request sends nothing, whatever its checks, and the listener goes on looking", async () => {
    const { tend, look, letters, asked } = owedGarden("fixer")
    await tend.leaveResult("fixed", `${LINK} at abc1234.`)
    await look([detailOf({ ...pull(1, 1), commits: RED, state: "MERGED" }, { login: TEND }), detailOf({ ...pull(1, 1), commits: RED, state: "CLOSED" }, { login: TEND })])
    expect([letters(), asked().length]).toEqual([[], 2])
  })

  test("a refused pr.owes marks nothing, and the next look sends", async () => {
    const { g, tend, look, letters, asked } = owedGarden("fixer")
    await tend.leaveResult("fixed", `${LINK} at abc1234.`)
    refusing.calls = ["pr.owes"]
    await g.advance(OWED_LOOK_MS)
    await g.acted()
    const whileRefused = [letters().length, asked().length]
    refusing.calls = []
    await look([failing()])
    expect([whileRefused, letters()]).toEqual([[0, 0], [CI_LETTER]])
  })

  test("a pr.owes GitHub fails marks nothing, and the next look sends", async () => {
    const { tend, look, letters } = owedGarden("fixer")
    await tend.leaveResult("fixed", `${LINK} at abc1234.`)
    await look([status(502, [], "")])
    const whileFailing = letters().length
    await look([failing()])
    expect([whileFailing, letters()]).toEqual([0, [CI_LETTER]])
  })

  test("a refused mail marks nothing, and the next look sends", async () => {
    const { g, tend, look, letters } = owedGarden("fixer")
    await tend.leaveResult("fixed", `${LINK} at abc1234.`)
    refusing.calls = ["messages.mail"]
    await look([failing(), failing()])
    const whileRefused = [letters().length, await tend.store.get(TOLD)]
    refusing.calls = []
    await look([failing(), failing()])
    expect([whileRefused, letters()]).toEqual([[0, null], [CI_LETTER]])
  })

  test("over 20 minutes the pr toolkit's watch looks as the Fixer too, with one read of its own: GitHub is asked once per owed look, once by watch and once for the letter's logs, and the debt is told once", async () => {
    const { tend, look, letters, asked } = owedGarden("fixer")
    await tend.leaveResult("fixed", `${LINK} at abc1234.`)
    const seen = await look(Array.from({ length: 10 }, () => failing()))
    expect([WATCH_LOOK_MS < 10 * OWED_LOOK_MS, seen.length, asked().length, letters()]).toEqual([true, 10, 12, [CI_LETTER]])
  })

  test("a letter about a failing check names the head and carries each failing check's last lines up to its last error and where its whole log is", async () => {
    const { g, tend, letters } = owedGarden("fixer")
    await tend.leaveResult("fixed", `${LINK} at abc1234.`)
    answer(g.world.http, failing())
    answer(g.world.http, failing())
    g.world.http.respond("GET", CHECK_RUNS, ok({ total_count: 2, check_runs: [checkRun(12, "e2e", "failure"), checkRun(14, "deploy", "failure")] }))
    g.world.http.respond("GET", `${REST}/actions/jobs/12/logs`, status(200, [], `${logLines(30)}\n`))
    g.world.http.respond("GET", `${REST}/actions/jobs/14/logs`, status(404, [], '{"message": "Not Found"}'))
    await g.advance(OWED_LOOK_MS)
    await g.acted()
    const shown = Array.from({ length: LETTER_LOG_LINES }, (_, at) => `    ${at + 31 - LETTER_LOG_LINES === 30 ? "##[error]step 30 failed" : `step ${at + 31 - LETTER_LOG_LINES}`}`)
    expect(letters()).toEqual([
      [
        `Your pull request ${LINK} at ${AT} owes:`,
        "- fix, owed to CI: CI fails at the head",
        `  e2e (failure), lines ${31 - LETTER_LOG_LINES} to 30 of its log; the whole log is at https://github.com/o/r/runs/12:`,
        ...shown,
        "  deploy (failure): GitHub keeps no log for deploy: it is not a GitHub Actions job, or its log expired: read it at https://github.com/o/r/runs/14",
      ].join("\n"),
    ])
  })

  test("a head that moved between what it owes and its logs is named, and the logs of the newer head are not put in the letter", async () => {
    const { g, tend, letters } = owedGarden("fixer")
    await tend.leaveResult("fixed", `${LINK} at abc1234.`)
    answer(g.world.http, failing())
    answer(g.world.http, detailOf({ ...pull(1, 2), commits: RED }, { login: TEND }))
    g.world.http.respond("GET", `${REST}/commits/${head(1, 2)}/check-runs?per_page=100`, ok({ total_count: 1, check_runs: [checkRun(12, "e2e", "failure")] }))
    g.world.http.respond("GET", `${REST}/actions/jobs/12/logs`, status(200, [], "boom\n"))
    await g.advance(OWED_LOOK_MS)
    await g.acted()
    expect(letters()).toEqual([`Your pull request ${LINK} at ${AT} owes:\n- fix, owed to CI: CI fails at the head\n  its logs were not read: the head moved to ${head(1, 2).slice(0, 7)} since`])
  })

  test("a letter with no failing check reads no logs", async () => {
    const { tend, look, letters, asked } = owedGarden("fixer")
    await tend.leaveResult("fixed", `${LINK} at abc1234.`)
    await look([detailOf({ ...pull(1, 1), reviews: startOf([]) }, { login: TEND })])
    expect([letters(), asked().length]).toEqual([[`Your pull request ${LINK} at ${AT} owes:\n${THREAD_LINE}`], 1])
  })

  test("the ids it told are kept in the Fixer's own store under fixer.told, at most the 200 latest", async () => {
    const { tend, look } = owedGarden("fixer")
    const older = Array.from({ length: TOLD_AT_MOST }, (_, at) => `${LINK} thread:OLD${at}`)
    await tend.store.put(TOLD, older)
    await tend.leaveResult("fixed", `${LINK} at abc1234.`)
    await look([failing()])
    const kept = (await tend.store.get(TOLD)) as readonly string[]
    expect([(await tend.store.keys()).filter((key) => key.startsWith("fixer.")), kept.length, kept[0], kept.at(-1)]).toEqual([[TOLD], TOLD_AT_MOST, `${LINK} thread:OLD1`, `${LINK} ci:${"0".repeat(19)}1${"0".repeat(19)}1`])
  })
})

const NODE = "PR_shelf_1"

type Shown = { readonly [field: string]: Json }

const RUNNING: Shown = { commits: { nodes: [{ commit: { statusCheckRollup: { state: "PENDING" } } }] } }
const FAILING: Shown = { commits: RED }
const DRAFT: Shown = { isDraft: true }
const ADR: Shown = { labels: { nodes: [{ name: "adr" }] } }

const shownAs = (n: number, ...changes: readonly Shown[]): Answered => detailOf(Object.assign({ ...pull(n, 1), id: `${NODE}_${n}` }, ...changes), { login: TEND })

const RUNS = `https://api.github.com/repos/o/r/commits/${head(1, 1)}/check-runs?per_page=100&page=1`

const NO_RUNS = ok({ total_count: 0, check_runs: [] })

const stackedRead = detailOf({ ...pull(1, 1), id: `${NODE}_1`, isDraft: true, baseRefName: "robin/base" }, { login: TEND })

const READIED = graphqlOk({ markPullRequestReadyForReview: { pullRequest: { number: 1 } } })

const APPROVED_WORK = `${LINK} at abc1234: the lid stays on.`

const STACKED_WORDS = "#1 does not leave draft, so it stays one: it is stacked on robin/base: it stays a draft until its base is main"

const ADR_WORDS = "#1 does not leave draft, so it stays one: it has the adr label: an ADR lands only on a person's merge"

const readyGarden = (wearing: "fixer" | "builder") => {
  const owed = owedGarden(wearing)
  const { g } = owed
  const look = async (...answers: readonly Answered[]): Promise<void> => {
    answers.forEach((answered) => answer(g.world.http, answered))
    answers.filter((answered) => answered === stackedRead).forEach(() => g.world.http.respond("GET", RUNS, NO_RUNS))
    await g.advance(READY_LOOK_MS)
    await g.acted()
  }
  const queries = () => g.world.http.sent().filter((request) => request.url === GRAPHQL).map((request) => String((JSON.parse(decoder.decode(request.body)) as { readonly query: Json }).query))
  const reads = (): number => queries().filter((query) => query.trimStart().startsWith("query")).length
  const readied = (): readonly Json[] => g.world.http.sent().filter((request) => request.url === GRAPHQL && decoder.decode(request.body).includes("markPullRequestReadyForReview")).map((request) => (JSON.parse(decoder.decode(request.body)) as { readonly variables: Json }).variables)
  const drafts = (): readonly string[] => owed.letters().filter((body) => body.includes("stays a draft"))
  return { ...owed, look, reads, readied, drafts }
}

describe("the Fixer's listener ready, the edge from an approved review to its draft pull request leaving draft", () => {
  test("it looks every 120 s", () => {
    expect(fixer.listens.find((listener) => listener.id === "ready")?.every).toBe(READY_LOOK_MS)
    expect(READY_LOOK_MS).toBe(120_000)
  })

  test("a Fixer with an approval kept and no result asks GitHub nothing", async () => {
    const { tend, look, reads, readied, letters } = readyGarden("fixer")
    await tend.store.put(REVIEW_APPROVED, APPROVED_WORK)
    await look()
    await look()
    expect([reads(), readied(), letters()]).toEqual([0, [], []])
  })

  test("a Fixer the person started, with no approval kept, reads no gate and readies nothing: only owed asks", async () => {
    const { tend, look, reads, readied, drafts } = readyGarden("fixer")
    await tend.leaveResult("fixed", `${LINK} at abc1234.`)
    await look(shownAs(1, DRAFT))
    await look(shownAs(1, DRAFT))
    expect([reads(), readied(), drafts()]).toEqual([2, [], []])
  })

  test("a pull request already ready is kept as settled: nothing is sent to GitHub, and on the next looks it reads no gate", async () => {
    const { tend, look, reads, readied, letters } = readyGarden("fixer")
    await tend.store.put(REVIEW_APPROVED, APPROVED_WORK)
    await tend.leaveResult("fixed", `${LINK} at abc1234.`)
    await look(shownAs(1), shownAs(1))
    const first = reads()
    await look(shownAs(1))
    await look(shownAs(1))
    expect([first, reads(), readied(), letters()]).toEqual([2, 4, [], []])
  })

  test("while its check runs nothing is sent and nobody is told; once green it is marked ready once, and never again", async () => {
    const { tend, look, readied, letters, reads } = readyGarden("fixer")
    await tend.store.put(REVIEW_APPROVED, APPROVED_WORK)
    await tend.leaveResult("fixed", `${LINK} at abc1234.`)
    await look(shownAs(1, DRAFT, RUNNING), shownAs(1, DRAFT, RUNNING))
    await look(shownAs(1, DRAFT, RUNNING), shownAs(1, DRAFT, RUNNING))
    const whileRunning = [readied().length, letters().length, reads()]
    await look(shownAs(1, DRAFT), shownAs(1, DRAFT), shownAs(1, DRAFT), READIED)
    const once = readied().length
    const before = reads()
    await look(shownAs(1))
    await look(shownAs(1))
    expect([whileRunning, once, readied(), reads() - before, letters()]).toEqual([[0, 0, 4], 1, [{ id: `${NODE}_1` }], 2, []])
  })

  test("a red check sends nothing, and this listener writes no letter: what fails is owed's to tell", async () => {
    const { tend, look, readied, drafts, reads } = readyGarden("fixer")
    await tend.store.put(REVIEW_APPROVED, APPROVED_WORK)
    await tend.leaveResult("fixed", `${LINK} at abc1234.`)
    await look(shownAs(1, DRAFT, FAILING), shownAs(1, DRAFT, FAILING))
    await look(shownAs(1, DRAFT, FAILING), shownAs(1, DRAFT, FAILING))
    expect([readied(), drafts(), reads()]).toEqual([[], [], 4])
  })

  test("a stacked draft is told once in the refusal's own words, not on the next looks, and once its base is the default branch it is marked ready", async () => {
    const { tend, look, readied, drafts } = readyGarden("fixer")
    await tend.store.put(REVIEW_APPROVED, APPROVED_WORK)
    await tend.leaveResult("fixed", `${LINK} at abc1234.`)
    const stacked = stackedRead
    await look(stacked, stacked, stacked)
    await look(stacked, stacked, stacked)
    await look(stacked, stacked, stacked)
    const whileStacked = [readied().length, drafts()]
    await look(shownAs(1, DRAFT), shownAs(1, DRAFT), shownAs(1, DRAFT), READIED)
    expect([whileStacked, readied().length, drafts()]).toEqual([[0, [`Your pull request ${LINK} stays a draft: ${STACKED_WORDS}`]], 1, [`Your pull request ${LINK} stays a draft: ${STACKED_WORDS}`]])
    expect(draftLetter(LINK, STACKED_WORDS)).toBe(`Your pull request ${LINK} stays a draft: ${STACKED_WORDS}`)
  })

  test("a new reason it stays a draft is told once, after the first", async () => {
    const { tend, look, drafts } = readyGarden("fixer")
    await tend.store.put(REVIEW_APPROVED, APPROVED_WORK)
    await tend.leaveResult("fixed", `${LINK} at abc1234.`)
    const stacked = stackedRead
    const adr = shownAs(1, DRAFT, ADR)
    await look(stacked, stacked, stacked)
    await look(adr, adr, adr)
    await look(adr, adr, adr)
    expect(drafts()).toEqual([draftLetter(LINK, STACKED_WORDS), draftLetter(LINK, ADR_WORDS)])
  })

  test("a draft with the adr label is told once and stays a draft", async () => {
    const { tend, look, readied, drafts } = readyGarden("fixer")
    await tend.store.put(REVIEW_APPROVED, APPROVED_WORK)
    await tend.leaveResult("fixed", `${LINK} at abc1234.`)
    const adr = shownAs(1, DRAFT, ADR)
    await look(adr, adr, adr)
    await look(adr, adr, adr)
    expect([readied(), drafts()]).toEqual([[], [draftLetter(LINK, ADR_WORDS)]])
  })

  test("a pull request the pr toolkit answers as gone, because GitHub has none or it is closed or merged, is settled: nothing is sent, nobody is told, and it is not read again", async () => {
    const goneAs = async (...shown: readonly Answered[]): Promise<Json> => {
      const { g, tend, look, readied, drafts, reads } = readyGarden("fixer")
      await tend.store.put(REVIEW_APPROVED, APPROVED_WORK)
      await tend.leaveResult("fixed", `${LINK} at abc1234.`)
      await look(...shown)
      const outcomes = (await g.acted()).filter((one) => one.listener === "ready").map((one) => one.outcome.kind)
      const before = reads()
      await look(shownAs(1, DRAFT))
      return [outcomes, await tend.store.get(SETTLED_PULLS), reads() - before, readied(), drafts()]
    }
    const settledQuietly = [["settled"], [LINK], 1, [], []]
    expect([await goneAs(missingPull, missingPull), await goneAs(shownAs(1, DRAFT, { state: "CLOSED" }), shownAs(1, DRAFT, { state: "CLOSED" })), await goneAs(shownAs(1, { state: "MERGED" }), shownAs(1, { state: "MERGED" }))]).toEqual([
      settledQuietly,
      settledQuietly,
      settledQuietly,
    ])
  })

  test("a pull request closed between the gates read and the ready press is settled too: nothing is sent and it is not read again", async () => {
    const { g, tend, look, readied, drafts, reads } = readyGarden("fixer")
    await tend.store.put(REVIEW_APPROVED, APPROVED_WORK)
    await tend.leaveResult("fixed", `${LINK} at abc1234.`)
    await look(shownAs(1, DRAFT), shownAs(1, DRAFT), shownAs(1, DRAFT, { state: "CLOSED" }))
    const outcomes = (await g.acted()).filter((one) => one.listener === "ready").map((one) => one.outcome.kind)
    const before = reads()
    await look(shownAs(1, DRAFT, { state: "CLOSED" }))
    expect([outcomes, await tend.store.get(SETTLED_PULLS), reads() - before, readied(), drafts()]).toEqual([["settled"], [LINK], 1, [], []])
  })

  test("a refused pr.gates marks nothing, and the next look readies it", async () => {
    const { g, tend, look, readied, reads } = readyGarden("fixer")
    await tend.store.put(REVIEW_APPROVED, APPROVED_WORK)
    await tend.leaveResult("fixed", `${LINK} at abc1234.`)
    refusing.calls = ["pr.gates"]
    await look(shownAs(1, DRAFT))
    const whileRefused = [reads(), readied().length]
    refusing.calls = []
    await look(shownAs(1, DRAFT), shownAs(1, DRAFT), shownAs(1, DRAFT), READIED)
    expect([whileRefused, readied().length]).toEqual([[1, 0], 1])
  })

  test("a refused mail keeps no told words, and the next look tells it once", async () => {
    const { g, tend, look, drafts } = readyGarden("fixer")
    await tend.store.put(REVIEW_APPROVED, APPROVED_WORK)
    await tend.leaveResult("fixed", `${LINK} at abc1234.`)
    const stacked = stackedRead
    refusing.calls = ["messages.mail"]
    await look(stacked, stacked, stacked)
    const whileRefused = drafts().length
    refusing.calls = []
    await look(stacked, stacked, stacked)
    await look(stacked, stacked, stacked)
    expect([whileRefused, drafts()]).toEqual([0, [draftLetter(LINK, STACKED_WORDS)]])
  })

  test("a pr.ready GitHub does not answer marks nothing, and the next look sends it again", async () => {
    const { tend, look, readied, drafts } = readyGarden("fixer")
    await tend.store.put(REVIEW_APPROVED, APPROVED_WORK)
    await tend.leaveResult("fixed", `${LINK} at abc1234.`)
    await look(shownAs(1, DRAFT), shownAs(1, DRAFT), shownAs(1, DRAFT), status(502, [], ""))
    const whileLost = readied().length
    await look(shownAs(1, DRAFT), shownAs(1, DRAFT), shownAs(1, DRAFT), READIED)
    await look(shownAs(1))
    expect([whileLost, readied().length, drafts()]).toEqual([1, 2, []])
  })

  test("the approval is of one pull request: a result that names another later reads no gate and marks nothing ready, and what was approved names no pull request marks none", async () => {
    const { tend, look, readied, reads } = readyGarden("fixer")
    await tend.store.put(REVIEW_APPROVED, APPROVED_WORK)
    await tend.leaveResult("fixed", `${LINK} at abc1234.`)
    await look(shownAs(1, DRAFT), shownAs(1, DRAFT), shownAs(1, DRAFT), READIED)
    await tend.leaveResult("fixed", "https://github.com/o/r/pull/2 at def5678.")
    const before = reads()
    await look(shownAs(2, DRAFT))
    const another = [readied(), reads() - before, await tend.store.get(SETTLED_PULLS)]
    await tend.store.put(REVIEW_APPROVED, "The shelf holds jars; no pull request yet.")
    await look(shownAs(2, DRAFT))
    expect([another, readied(), reads() - before]).toEqual([[[{ id: `${NODE}_1` }], 1, [LINK]], [{ id: `${NODE}_1` }], 2])
  })

  test("a Builder in the same garden with the same store and result reads no gate and readies nothing: the listener is the Fixer's", async () => {
    const { tend, look, reads, readied, drafts } = readyGarden("builder")
    await tend.store.put(REVIEW_APPROVED, APPROVED_WORK)
    await tend.leaveResult("done", `${LINK} at abc1234.`)
    await look(shownAs(1, DRAFT))
    await look(shownAs(1, DRAFT))
    expect([reads(), readied(), drafts()]).toEqual([0, [], []])
  })
})
