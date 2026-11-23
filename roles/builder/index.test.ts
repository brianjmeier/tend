import { describe, expect, test } from "bun:test"
import { resolve } from "node:path"

import { garden } from "tend/testing"

import { loadRegistry, type Registry } from "../../apps/daemon/src/registry/index"
import { RoleId } from "../../packages/protocol/src/index"
import { CallName } from "../../packages/tend/src/ids"
import { realWorld } from "../../packages/world/src/real"
import githubToolkit from "../../toolkits/github/index"
import messagesToolkit from "../../toolkits/messages/index"
import prToolkit from "../../toolkits/pr/index"
import gardenToolkit from "../../toolkits/garden/index"
import tendyToolkit from "../../toolkits/tendy/index"
import { defineRole, defineToolkit, done, refusesNothing, type Tend } from "../../packages/tend/src/index"
import fixer from "../fixer/index"
import gardener from "../gardener/index"
import reviewer from "../reviewer/index"
import { APPROVED, CHANGES_WANTED, READY_FOR_REVIEW, REVIEW_APPROVED } from "../reviewer/outcomes"
import builder, { cameBackLetter, changedLetter, KEPT, NO_RESULT, reviewBrief, ROUNDS_RAN } from "./index"

const ROOT = resolve(import.meta.dir, "../..")
const BUILDER = RoleId.spelled("builder")
const CALLS_NAMED = /`([a-z-]+\.[a-zA-Z]+)`/g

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

describe("the Builder, the role a started Tendy wears to do a piece of work", () => {
  test("it loads with every tool that ships through the real registry, as a role a started Tendy can wear", async () => {
    const code = await registry()
    expect(code.roles().find((info) => info.id === BUILDER)).toMatchObject({ name: "Builder", pickable: true })
  })

  test("every call it picks is a tool of a real tool", async () => {
    const code = await registry()
    expect(builder.tools.filter((call) => code.tool(callOf(call)) === null)).toEqual([])
    expect(["tendy.listen", "tendy.unlisten", "tendy.listeners"].filter((call) => !builder.tools.includes(call as never))).toEqual([])
  })

  test("the Builder and the Fixer each ask for, read and give back a database of their own", () => {
    const calls = ["databases.lease", "databases.held", "databases.release"]
    expect([builder, fixer].map((one) => calls.filter((call) => !one.tools.includes(call as never)))).toEqual([[], []])
  })

  test("the Builder, the Fixer and the Reviewer pick tendy.proposeName, and none of their skills says when to propose a name", () => {
    const named = [builder, fixer, reviewer].map((one) => [one.id, one.tools.includes("tendy.proposeName" as never), ["proposename", "propose a name", "a name for"].filter((word) => one.skills.map((skill) => skill.body).join("\n").toLowerCase().includes(word))])
    expect(named).toEqual([["builder", true, []], ["fixer", true, []], ["reviewer", true, []]] as never)
  })

  test("it picks tendy.takeRole and its skills say nothing of when to take a role; the Fixer does not pick it", async () => {
    const fixer = (await registry()).role(RoleId.spelled("fixer"))
    const words = builder.skills.map((skill) => skill.body).join("\n").toLowerCase()
    expect([builder.tools.includes(CallName.spelled("tendy.takeRole")), fixer?.tools.includes(CallName.spelled("tendy.takeRole")), ["takerole", "take a role", "your role", "fixer"].filter((word) => words.includes(word))]).toEqual([true, false, []])
  })

  test("it picks tendy.leaveResult and tendy.result; its skills say to leave its own result ready for review when its pull request is open and again when every finding is answered, and nothing of whose result to read or what follows", () => {
    const said = (name: string): string => (builder.skills.find((skill) => skill.name === name)?.body ?? "").replace(/\s+/g, " ")
    const words = builder.skills.map((skill) => skill.body).join("\n").toLowerCase()
    expect(["tendy.leaveResult", "tendy.result"].filter((call) => !builder.tools.includes(call as never))).toEqual([])
    expect(said("pull-requests")).toContain("unless the person asks you in words. Say so by leaving your result with `tendy.leaveResult`: the outcome `ready for review`, and in its words the pull request's link, its head commit and what the change does.")
    expect(said("fixing")).toContain("then test and typecheck the scope you touched. When every finding is answered, leave your result again as `ready for review`.")
    expect(["tendy.result", "reviewer", "fixer", "approved", "changes wanted", "what happens next"].filter((word) => words.includes(word))).toEqual([])
  })

  test("it says nothing of who judges it, starts Builders as helpers, and draws a garden's board", () => {
    expect([builder.template, "supervises" in builder, "supervisedBy" in builder, builder.helpers]).toEqual(["garden", false, false, ["builder"]] as never)
  })

  test("it declares two listeners, review and review-back, each looking every 30 s", () => {
    expect(builder.listens.map((listener) => [listener.id, listener.every])).toEqual([["review", 30_000], ["review-back", 30_000]] as never)
  })

  test("it pages its board, answers the person's comments on its pages, and proposes changes with board.add, board.move and board.remove, and picks no lock, discard or drop", () => {
    const picked: readonly string[] = builder.tools
    expect([picked.filter((call) => call.startsWith("board.")), picked.filter((call) => /lock|discard|drop/.test(call))]).toEqual([["board.page", "board.threads", "board.reply", "board.resolve", "board.reopen", "board.add", "board.move", "board.remove"], []])
  })

  test("it has three skills, and each names only calls the role picks or holds from the garden toolkit", () => {
    const picked: readonly string[] = [...builder.tools, ...Object.keys(gardenToolkit.tools).map((tool) => `garden.${tool}`)]
    const unpicked = builder.skills.map((skill): readonly [string, readonly string[]] => [skill.name, [...skill.body.matchAll(CALLS_NAMED)].map((found) => found[1]!).filter((call) => !picked.includes(call))])
    expect(unpicked).toEqual([["pull-requests", []], ["fixing", []], ["delegating", []]])
  })

  test("it asks the person through Tend, and withdraws its own ask; its skills say to ask only when a question the person must answer blocks the work", () => {
    const picked: readonly string[] = builder.tools
    expect([picked.includes("messages.ask"), picked.includes("messages.withdraw")]).toEqual([true, true])
    expect(builder.skills.map((skill) => skill.body).join("\n")).toContain("Only when a question the person must answer blocks the work, ask it in one or two sentences and wait for them.")
  })

  test("it declares builder.repository, a folder or a repository's address left empty until the person names one, and keeps no secret of its own", () => {
    expect([builder.settings, builder.secrets]).toEqual([[{ id: "builder.repository", label: "The repository each Builder works in, in a worktree of its own", default: "", control: { kind: "repository" }, refuses: refusesNothing }], []] as never)
  })

  test("its Tendies work in a worktree of the repository builder.repository names", () => {
    expect(builder.worksIn).toEqual({ kind: "worktree", repository: "builder.repository" } as never)
  })

test("its delegating skill says what each place is for, and writes no flow into them", () => {
    const words = (builder.skills.find((skill) => skill.name === "delegating")?.body ?? "").replace(/\s+/g, " ")
    expect(words).toContain("Say where it starts. `inside` starts it in your own garden, for work it does for you alone. `beside` starts it next to you, in the garden you stand in, as a peer on the same project.")
    const lower = words.toLowerCase()
    expect(["builder", "reviewer", "fixer", "lander", "gardener", "send it", "hand it", "report back", "report to"].filter((word) => lower.includes(word))).toEqual([])
  })

  test("it picks pr.open, and its pull-requests skill says to open it with pr.open once push.push has pushed the branch; a Fixer and a Reviewer calling it are refused as a call their role does not pick", async () => {
    const said = (builder.skills.find((skill) => skill.name === "pull-requests")?.body ?? "").split("\n\n")
    const g = garden({ toolkits: [githubToolkit, prToolkit], roles: [builder, fixer, reviewer] })
    const input = { owner: "o", repo: "r", head: "robin/kettle", base: "main", title: "Sing", body: "" }
    const answers = await Promise.all(["builder", "fixer", "reviewer"].map((role) => g.wear(role).call("pr.open", input)))
    const first = said.findIndex((paragraph) => paragraph.startsWith("Your work ends when the pull request is open as a draft"))
    expect([builder.tools.includes(CallName.spelled("pr.open")), said[first + 1]]).toEqual([true, "Open it with `pr.open`, once `push.push` has pushed your branch."])
    expect(answers.map((one) => (one.kind === "refused" ? [one.refusal.kind.kind, one.refusal.why] : one.kind))).toEqual([
      ["invalid", "github.token is not given yet: set the GitHub token in settings"],
      ["denied", "fixer does not pick pr.open"],
      ["denied", "reviewer does not pick pr.open"],
    ])
  })

  test("a Builder hands a piece of work to a Builder it starts, and writes to it by name", async () => {
    const g = garden({ toolkits: [gardenToolkit, tendyToolkit, messagesToolkit], roles: [gardener, builder] })
    const tend = g.wear("builder")
    const started = await tend.call("garden.start", { role: "builder", brief: "write the missing test", place: "inside" })
    const helper = g.record().starts.at(-1)!
    const name = g.roster.roster().entries.find((entry) => entry.id === helper.tendy)!.name
    const mailed = await tend.call("messages.mail", { to: name, body: "the test is in the shelf module" })
    expect([started.kind, helper.role, mailed.kind, g.record().mails.at(-1)?.to]).toEqual(["done", "builder", "done", helper.tendy] as never)
  })
})

const LOOK_MS = 30_000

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

const loop = () => {
  refusing.calls = []
  const g = garden({ toolkits: [gardenToolkit, tendyToolkit, messagesToolkit, WARDEN], roles: [gardener, builder, reviewer, fixer] })
  const tend = g.wear("builder")
  const me = tend.caller.who.kind === "tendy" ? tend.caller.who.tendy : g.home
  const entry = (id: TendyId) => g.roster.roster().entries.find((one) => one.id === id) ?? null
  const reviewers = () => g.record().starts.filter((start) => start.role === "reviewer")
  const reviewerTend = (): Tend => g.tendOf(reviewers().at(-1)!.tendy)
  const look = async (times: number): Promise<readonly string[]> => {
    const seen: string[] = []
    for (let at = 0; at < times; at += 1) {
      seen.push(...(await g.advance(LOOK_MS)).map((one) => `${one.listener} ${one.seen}`))
      await g.acted()
    }
    return seen
  }
  const mailsTo = (to: TendyId) => g.record().mails.filter((mail) => mail.to === to).map((mail) => mail.body)
  return { g, tend, me, name: entry(me)!.name, entry, reviewers, reviewerTend, look, mailsTo }
}

type TendyId = Parameters<ReturnType<typeof garden>["tendOf"]>[0]

describe("the Builder's listener review, the edge from its own result to its Reviewer", () => {
  test("a result with another outcome starts nothing", async () => {
    const { tend, reviewers, look, g } = loop()
    await tend.leaveResult("done", "The shelf is built.")
    await look(3)
    expect([reviewers(), g.record().mails]).toEqual([[], []])
  })

  test("the first ready for review starts one Reviewer beside the Builder, in the garden it stands in, briefed with its name and where to read its words, which the brief does not quote", async () => {
    const { tend, me, name, entry, reviewers, look } = loop()
    const words = "https://example.test/pull/7 at abc123: the shelf holds jars.\nTests ran."
    await tend.leaveResult(READY_FOR_REVIEW, words)
    await look(1)
    const started = reviewers()
    expect(started.map((start) => [start.by, start.place, start.brief])).toEqual([[{ kind: "tendy", tendy: me }, "beside", reviewBrief(name)]] as never)
    expect([entry(started[0]!.tendy)?.parent, entry(started[0]!.tendy)?.role, reviewBrief(name).includes(words), reviewBrief(name).includes(name), reviewBrief(name).includes("`tendy.result`")]).toEqual([entry(me)?.parent, "reviewer", false, true, true] as never)
  })

  test("the Reviewer is started once under a key made of the result's id: a look that starts it again, its id never kept, answers the same Reviewer", async () => {
    const { tend, me, entry, reviewers, look } = loop()
    await tend.leaveResult(READY_FOR_REVIEW, "Ready at abc123, answered with `pr.reply`.")
    await look(1)
    await tend.store.remove(KEPT.reviewer)
    await tend.store.remove(KEPT.sent)
    await look(2)
    expect(reviewers().map((start) => start.once)).toEqual([`review ${entry(me)?.result?.id}`])
  })

  test("the same result on the next looks starts nothing and mails nothing", async () => {
    const { tend, reviewers, reviewerTend, look, mailsTo, me } = loop()
    await tend.leaveResult(READY_FOR_REVIEW, "Ready at abc123.")
    await look(1)
    await reviewerTend().leaveResult(CHANGES_WANTED, "src/shelf.ts:4 drops the lid.")
    await look(4)
    expect([reviewers().length, mailsTo(reviewers()[0]!.tendy), mailsTo(me).length]).toEqual([1, [], 1])
  })

  test("a newer ready for review mails the kept Reviewer that the work changed, with the new words, and starts none", async () => {
    const { tend, name, reviewers, reviewerTend, look, mailsTo } = loop()
    await tend.leaveResult(READY_FOR_REVIEW, "Ready at abc123.")
    await look(1)
    await reviewerTend().leaveResult(CHANGES_WANTED, "src/shelf.ts:4 drops the lid.")
    await look(1)
    await tend.leaveResult(READY_FOR_REVIEW, "Ready at def456: the lid stays.")
    await look(3)
    expect([reviewers().length, mailsTo(reviewers()[0]!.tendy).filter((body) => body !== NO_RESULT)]).toEqual([1, [changedLetter(name)]])
  })

  test("a Reviewer gone from the roster is started anew on the next ready for review", async () => {
    const { g, tend, name, reviewers, look } = loop()
    await tend.leaveResult(READY_FOR_REVIEW, "Ready at abc123.")
    await look(1)
    await g.leave(reviewers()[0]!.tendy)
    await tend.leaveResult(READY_FOR_REVIEW, "Ready at def456.")
    await look(1)
    expect(reviewers().map((start) => start.brief)).toEqual([reviewBrief(name), reviewBrief(name)])
  })

  test("a review that reports failed at a head rests until the work changes: the Reviewer is not briefed again while the same result stands, and a newer ready for review sends it again (R-724)", async () => {
    const { g, tend, me, name, reviewers, reviewerTend, look, mailsTo } = loop()
    await tend.leaveResult(READY_FOR_REVIEW, "Ready at abc123.")
    await look(1)
    await reviewerTend().leaveResult("failed", "Safety refused the read-only tracing, so the review could not finish.")
    for (const turn of [1, 2, 3, 4]) {
      g.endTurn(reviewers()[0]!.tendy)
      await look(turn)
    }
    expect([reviewers().length, mailsTo(reviewers()[0]!.tendy), mailsTo(me)]).toEqual([1, [], [cameBackLetter("failed", "Safety refused the read-only tracing, so the review could not finish.")]])
    await tend.leaveResult(READY_FOR_REVIEW, "Ready at def456: the tracing reads through pr.diff.")
    await look(1)
    expect([reviewers().length, mailsTo(reviewers()[0]!.tendy)]).toEqual([1, [changedLetter(name)]])
  })

  test("a review that reports failed while the Safety checker is down is not briefed again while the work stays, and a newer ready for review briefs it again (R-729)", async () => {
    const { g, tend, name, reviewers, reviewerTend, look, mailsTo } = loop()
    await tend.leaveResult(READY_FOR_REVIEW, "Ready at d8fdaf7.")
    await look(1)
    for (const attempt of [1, 2, 3]) {
      await reviewerTend().leaveResult("failed", `Script failed (attempt ${attempt})\nError: PERMISSION_CHECKER_UNAVAILABLE`)
      g.endTurn(reviewers()[0]!.tendy)
      await look(2)
    }
    expect([reviewers().length, mailsTo(reviewers()[0]!.tendy)]).toEqual([1, []])
    await tend.leaveResult(READY_FOR_REVIEW, "Ready at e91c0a2.")
    await look(1)
    expect(mailsTo(reviewers()[0]!.tendy)).toEqual([changedLetter(name)])
  })

  test("after three rounds the fourth is not sent: the Builder is told once, and the Reviewer hears nothing more", async () => {
    const { tend, me, name, reviewers, reviewerTend, look, mailsTo } = loop()
    for (const round of [1, 2, 3, 4]) {
      await tend.leaveResult(READY_FOR_REVIEW, `Ready, round ${round}.`)
      await look(1)
      await reviewerTend().leaveResult(CHANGES_WANTED, `Round ${round}: src/shelf.ts:4 drops the lid.`)
      await look(1)
    }
    await look(3)
    expect([reviewers().length, mailsTo(reviewers()[0]!.tendy), mailsTo(me).filter((body) => body === ROUNDS_RAN).length]).toEqual([1, [changedLetter(name), changedLetter(name)], 1])
  })
})

describe("the Builder's listener review-back, the edge from its Reviewer's result to the Builder", () => {
  test("changes wanted is mailed to the Builder once, and its role stays", async () => {
    const { tend, me, entry, reviewerTend, look, mailsTo } = loop()
    await tend.leaveResult(READY_FOR_REVIEW, "Ready at abc123.")
    await look(1)
    await reviewerTend().leaveResult(CHANGES_WANTED, "abc123\nsrc/shelf.ts:4 drops the lid when the jar is full.")
    const first = await look(1)
    const later = await look(3)
    expect([mailsTo(me), entry(me)?.role]).toEqual([[cameBackLetter(CHANGES_WANTED, "abc123\nsrc/shelf.ts:4 drops the lid when the jar is full.")], "builder"] as never)
    expect([first.filter((one) => one.startsWith("review-back")), later.filter((one) => one.startsWith("review-back"))]).toEqual([["review-back acting"], ["review-back nothing", "review-back nothing", "review-back nothing"]])
  })

  test("approved is mailed to the Builder, then its own role becomes fixer, in the same garden", async () => {
    const { tend, me, entry, reviewerTend, look, mailsTo } = loop()
    const parent = entry(me)?.parent
    await tend.leaveResult(READY_FOR_REVIEW, "Ready at abc123.")
    await look(1)
    await reviewerTend().leaveResult(APPROVED, "abc123: ran the shelf tests and the typecheck.")
    await look(3)
    expect([mailsTo(me), entry(me)?.role, entry(me)?.parent]).toEqual([[cameBackLetter(APPROVED, "abc123: ran the shelf tests and the typecheck.")], "fixer", parent] as never)
  })

  test("approved keeps in the Builder's own store, under the key the loop shares, what was approved: the words of the Builder's own result; and then the role becomes fixer", async () => {
    const { tend, me, entry, reviewerTend, look } = loop()
    await tend.leaveResult(READY_FOR_REVIEW, "https://github.com/o/r/pull/1 at abc123: the shelf holds jars.")
    await look(1)
    await reviewerTend().leaveResult(APPROVED, "abc123: ran the shelf tests.")
    await look(3)
    expect([await tend.store.get(REVIEW_APPROVED), entry(me)?.role]).toEqual(["https://github.com/o/r/pull/1 at abc123: the shelf holds jars.", "fixer"] as never)
  })

  test("a keep that fails takes no role, and the next look keeps the value and takes the role", async () => {
    const { tend, me, entry, reviewerTend, look } = loop()
    await tend.leaveResult(READY_FOR_REVIEW, "Ready at abc123.")
    await look(1)
    await reviewerTend().leaveResult(APPROVED, "abc123: ran the shelf tests.")
    const backListener = builder.listens.find((listener) => listener.id === "review-back")!
    const closed: Tend = { ...tend, store: { ...tend.store, put: async () => ({ kind: "closed" }) } }
    const back = await backListener.when(closed)
    const outcome = await backListener.then(closed, back)
    const whileClosed = [outcome.kind, await tend.store.get(REVIEW_APPROVED), entry(me)?.role]
    await look(1)
    expect([whileClosed, typeof (await tend.store.get(REVIEW_APPROVED)), entry(me)?.role]).toEqual([["failed", null, "builder"], "string", "fixer"] as never)
  })

  test("changes wanted keeps nothing under the approval's key", async () => {
    const { tend, reviewerTend, look } = loop()
    await tend.leaveResult(READY_FOR_REVIEW, "Ready at abc123.")
    await look(1)
    await reviewerTend().leaveResult(CHANGES_WANTED, "src/shelf.ts:4 drops the lid.")
    await look(3)
    expect(await tend.store.get(REVIEW_APPROVED)).toBeNull()
  })

  test("a Reviewer's older result from the round before is not read again after a new ask, and the Reviewer that ends a turn with only that is chased", async () => {
    const { g, tend, me, reviewers, reviewerTend, look, mailsTo } = loop()
    await tend.leaveResult(READY_FOR_REVIEW, "Ready at abc123.")
    await look(1)
    await reviewerTend().leaveResult(CHANGES_WANTED, "src/shelf.ts:4 drops the lid.")
    await look(1)
    await tend.leaveResult(READY_FOR_REVIEW, "Ready at def456.")
    await look(1)
    g.endTurn(reviewers()[0]!.tendy)
    await look(3)
    expect([mailsTo(me), mailsTo(reviewers()[0]!.tendy).filter((body) => body === NO_RESULT)]).toEqual([[cameBackLetter(CHANGES_WANTED, "src/shelf.ts:4 drops the lid.")], [NO_RESULT]])
  })

  test("a Reviewer whose turn ended with no newer result is reminded on the next look, once", async () => {
    const { g, tend, reviewers, look, mailsTo } = loop()
    await tend.leaveResult(READY_FOR_REVIEW, "Ready at abc123.")
    await look(1)
    const id = reviewers()[0]!.tendy
    g.endTurn(id)
    await look(1)
    const afterOne = [...mailsTo(id)]
    await look(4)
    expect([afterOne, mailsTo(id)]).toEqual([[NO_RESULT], [NO_RESULT]])
  })

  test("a Reviewer that has not ended a turn since it was asked is not reminded, and a turn running when it was asked does not count", async () => {
    const { g, tend, reviewers, reviewerTend, look, mailsTo, entry } = loop()
    await tend.leaveResult(READY_FOR_REVIEW, "Ready at abc123.")
    await look(1)
    const id = reviewers()[0]!.tendy
    await look(4)
    const unended = mailsTo(id).length
    await reviewerTend().leaveResult(CHANGES_WANTED, "src/shelf.ts:4 drops the lid.")
    await look(1)
    g.roster.put({ ...entry(id)!, state: { kind: "working", verb: "reviewing" } })
    await tend.leaveResult(READY_FOR_REVIEW, "Ready at def456.")
    await look(1)
    g.endTurn(id)
    await look(2)
    const runningWhenAsked = mailsTo(id).filter((body) => body === NO_RESULT).length
    g.endTurn(id)
    await look(1)
    expect([unended, runningWhenAsked, mailsTo(id).filter((body) => body === NO_RESULT).length]).toEqual([0, 0, 1])
  })

  test("a Reviewer whose brief's turn ended before the Builder kept its ask is reminded on the next look", async () => {
    const { g, tend, reviewers, look, mailsTo } = loop()
    await tend.leaveResult(READY_FOR_REVIEW, "Ready at abc123.")
    const ended: Tend = { ...tend, call: async (call, input) => {
      const answer = await tend.call(call, input)
      if (call === "garden.startOnce" && answer.kind === "done") g.endTurn(String(answer.done["started"]) as TendyId)
      return answer
    } }
    const review = builder.listens.find((listener) => listener.id === "review")!
    await review.then(ended, await review.when(ended))
    await look(1)
    expect(mailsTo(reviewers()[0]!.tendy)).toEqual([NO_RESULT])
  })

  test("a Reviewer already working on its brief when it is started is reminded once that turn ends with no result", async () => {
    const { g, tend, reviewers, look, mailsTo } = loop()
    await tend.leaveResult(READY_FOR_REVIEW, "Ready at abc123.")
    const working: Tend = { ...tend, roster: () => ({ ...tend.roster(), entries: tend.roster().entries.map((one) => (one.role === "reviewer" ? { ...one, state: { kind: "working", verb: "reviewing" } } : one)) }) }
    const review = builder.listens.find((listener) => listener.id === "review")!
    await review.then(working, await review.when(working))
    const id = reviewers()[0]!.tendy
    g.endTurn(id)
    await look(1)
    expect(mailsTo(id)).toEqual([NO_RESULT])
  })

  test("a Reviewer whose turn started and ended between two looks is reminded", async () => {
    const { g, tend, reviewers, look, mailsTo, entry } = loop()
    await tend.leaveResult(READY_FOR_REVIEW, "Ready at abc123.")
    await look(1)
    const id = reviewers()[0]!.tendy
    await look(1)
    g.roster.put({ ...entry(id)!, state: { kind: "working", verb: "reviewing" } })
    g.endTurn(id)
    await look(1)
    expect(mailsTo(id)).toEqual([NO_RESULT])
  })

  test("a Reviewer that ended a turn and works again is reminded only on the look that finds it resting", async () => {
    const { g, tend, reviewers, look, mailsTo, entry } = loop()
    await tend.leaveResult(READY_FOR_REVIEW, "Ready at abc123.")
    await look(1)
    const id = reviewers()[0]!.tendy
    g.endTurn(id)
    g.roster.put({ ...entry(id)!, state: { kind: "working", verb: "reviewing" } })
    await look(2)
    const whileWorking = mailsTo(id).length
    g.roster.put({ ...entry(id)!, state: { kind: "idle" } })
    await look(1)
    expect([whileWorking, mailsTo(id)]).toEqual([0, [NO_RESULT]])
  })

  test("two results left in the same instant are two", async () => {
    const { tend, me, entry, reviewers, reviewerTend, mailsTo } = loop()
    const lookNow = async (): Promise<void> => {
      for (const listener of builder.listens) {
        const seen = await listener.when(tend)
        if (seen !== null) await listener.then(tend, seen)
      }
    }
    await tend.leaveResult(READY_FOR_REVIEW, "Ready at abc123.")
    await lookNow()
    await reviewerTend().leaveResult(CHANGES_WANTED, "One: src/shelf.ts:4 drops the lid.")
    const firstAt = entry(reviewers()[0]!.tendy)?.result?.at
    await lookNow()
    await tend.leaveResult(READY_FOR_REVIEW, "Ready at def456.")
    await lookNow()
    await reviewerTend().leaveResult(CHANGES_WANTED, "Two: src/shelf.ts:9 drops the jar.")
    await lookNow()
    expect([entry(reviewers()[0]!.tendy)?.result?.at === firstAt, entry(me)?.result?.at === firstAt, reviewers().length]).toEqual([true, true, 1])
    expect(mailsTo(me)).toEqual([cameBackLetter(CHANGES_WANTED, "One: src/shelf.ts:4 drops the lid."), cameBackLetter(CHANGES_WANTED, "Two: src/shelf.ts:9 drops the jar.")])
  })

  test("a refused mail marks nothing, and the next look sends it", async () => {
    const { g, tend, me, reviewerTend, look, mailsTo } = loop()
    await tend.leaveResult(READY_FOR_REVIEW, "Ready at abc123.")
    await look(1)
    await reviewerTend().leaveResult(CHANGES_WANTED, "src/shelf.ts:4 drops the lid.")
    refusing.calls = ["messages.mail"]
    await look(2)
    const whileRefused = mailsTo(me).length
    refusing.calls = []
    await look(3)
    expect([whileRefused, mailsTo(me)]).toEqual([0, [cameBackLetter(CHANGES_WANTED, "src/shelf.ts:4 drops the lid.")]])
  })

  test("a refused chase marks nothing, and the next look sends it", async () => {
    const { g, tend, reviewers, look, mailsTo } = loop()
    await tend.leaveResult(READY_FOR_REVIEW, "Ready at abc123.")
    await look(1)
    const id = reviewers()[0]!.tendy
    g.endTurn(id)
    refusing.calls = ["messages.mail"]
    await look(3)
    const whileRefused = mailsTo(id).length
    refusing.calls = []
    await look(3)
    expect([whileRefused, mailsTo(id)]).toEqual([0, [NO_RESULT]])
  })

  test("a refused start marks nothing, and the next look starts the Reviewer", async () => {
    const { g, tend, name, reviewers, look } = loop()
    refusing.calls = ["garden.startOnce"]
    await tend.leaveResult(READY_FOR_REVIEW, "Ready at abc123.")
    await look(2)
    const whileRefused = reviewers().length
    refusing.calls = []
    await look(1)
    expect([whileRefused, reviewers().map((start) => start.brief)]).toEqual([0, [reviewBrief(name)]])
  })
})
