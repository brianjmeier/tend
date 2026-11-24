import { describe, expect, test } from "bun:test"
import { defineRole, type Json, type Tend, type TendyId } from "tend"
import { garden, type Garden } from "tend/testing"

import { GARDENER } from "../../packages/protocol/src/index"
import github from "../github/index"
import { answer, detailOf, pull, status, TEND, type Answered } from "../github/fixtures"
import { opening, scriptOpen } from "./fixtures"
import pr from "./index"
import { fixerBrief, NEVER_HELD, ORPHAN_LOOK_MS, owesWords, startedWords, startKey, unstartedWords } from "./orphans"

const ONE = { owner: "o", repo: "r", number: 1 }

const RED = { nodes: [{ commit: { statusCheckRollup: { state: "FAILURE" } } }] }

const owing = (): Answered => detailOf({ ...pull(1, 1), commits: RED }, { login: TEND })

const clean = (): Answered => detailOf(pull(1, 1), { login: TEND })

const merged = (): Answered => detailOf({ ...pull(1, 1), state: "MERGED" }, { login: TEND })

const CI_OWED = owesWords(["CI fails at the head"], 0)

const CALLS = [...Object.keys(pr.tools).map((name) => `pr.${name}`)]

const plain = (id: string, carries: readonly string[]) => defineRole({ id, tools: id === GARDENER ? [] : CALLS, listens: [], skills: [], settings: [], secrets: [], board: "board.garden", helpers: [], carries, worksIn: { kind: "folder" } })

const planted = (headCarries: boolean, withFixer: boolean): Garden => {
  const roles = [plain(GARDENER, headCarries ? ["pr"] : []), plain("builder", []), ...(withFixer ? [plain("fixer", [])] : [])]
  const g = garden({ toolkits: [github, pr], roles })
  g.choose("github.token", "t0ken")
  return g
}

const idOf = (tend: Tend): TendyId => {
  if (tend.caller.who.kind !== "tendy") throw new Error("not a Tendy")
  return tend.caller.who.tendy
}

const openedBy = async (g: Garden, role: string): Promise<Tend> => {
  const tend = g.wear(role)
  scriptOpen(g, 1)
  const opened = await tend.call("pr.open", opening(1))
  if (opened.kind !== "done") throw new Error(`not opened: ${JSON.stringify(opened)}`)
  return tend
}

const look = async (g: Garden, answers: readonly Answered[]): Promise<readonly string[]> => {
  answers.forEach((one) => answer(g.world.http, one))
  const seen = (await g.advance(ORPHAN_LOOK_MS)).filter((one) => one.listener === "orphans" && one.for.kind === "tendy" && one.for.tendy === g.home).map((one) => one.seen)
  await g.acted()
  return seen
}

const fixers = (g: Garden): readonly { readonly tendy: TendyId; readonly brief: string; readonly once: string | null }[] => g.record().starts.filter((one) => one.role === "fixer").map((one) => ({ tendy: one.tendy, brief: one.brief, once: one.once }))

const toHome = (g: Garden): readonly string[] => g.record().mails.filter((one) => one.to === g.home).map((one) => one.body)

const heldBy = async (g: Garden, tendy: TendyId): Promise<Json> => {
  const held = await g.tendOf(tendy).call("pr.held", {})
  return held.kind === "done" ? (held.done.held ?? null) : null
}

const nameOf = (g: Garden, tendy: TendyId): string => g.roster.roster().entries.find((one) => one.id === tendy)?.name ?? tendy

const reads = (g: Garden): number => g.world.http.sent().length

describe("the look for an open pull request nobody holds", () => {
  test("a pull request whose holder ended, and which owes something, gets one Fixer inside the garden, recorded as its holder, and the garden's conversation says so once", async () => {
    const g = planted(true, true)
    const builder = await openedBy(g, "builder")
    await g.leave(idOf(builder))
    await look(g, [owing()])
    const [fixer] = fixers(g)
    expect(fixers(g)).toEqual([{ tendy: fixer!.tendy, brief: fixerBrief(ONE), once: startKey(ONE, idOf(builder)) }])
    expect(g.roster.roster().entries.find((one) => one.id === fixer!.tendy)?.parent).toBe(g.home)
    expect(await heldBy(g, fixer!.tendy)).toEqual([{ ...ONE, link: "https://github.com/o/r/pull/1" }])
    expect(toHome(g)).toEqual([startedWords(ONE, nameOf(g, fixer!.tendy), CI_OWED)])
  })

  test("a second look starts nothing and says nothing more", async () => {
    const g = planted(true, true)
    await g.leave(idOf(await openedBy(g, "builder")))
    await look(g, [owing()])
    await look(g, [owing()])
    expect([fixers(g).length, toHome(g).length]).toEqual([1, 1])
  })

  test("a pull request that owes nothing starts nothing, and is looked at again on the next look", async () => {
    const g = planted(true, true)
    await g.leave(idOf(await openedBy(g, "builder")))
    const before = reads(g)
    await look(g, [clean()])
    await look(g, [owing()])
    expect([reads(g) - before, fixers(g).length]).toEqual([2, 1])
  })

  test("a live holder is left alone, and GitHub is not asked", async () => {
    const g = planted(true, true)
    await openedBy(g, "builder")
    const before = reads(g)
    expect([await look(g, [owing()]), reads(g) - before, fixers(g)]).toEqual([["nothing"], 0, []])
  })

  test("a Fixer the look started that ends in turn is a new orphaning: one more Fixer, and no more", async () => {
    const g = planted(true, true)
    await g.leave(idOf(await openedBy(g, "builder")))
    await look(g, [owing()])
    const first = fixers(g)[0]!.tendy
    await g.leave(first)
    await look(g, [owing()])
    await look(g, [owing()])
    expect(fixers(g).map((one) => one.once)).toEqual([expect.any(String), startKey(ONE, first)])
  })

  test("a pull request GitHub says is merged is dropped: no Fixer, and the next look asks nothing", async () => {
    const g = planted(true, true)
    await g.leave(idOf(await openedBy(g, "builder")))
    await look(g, [merged()])
    const before = reads(g)
    expect([await look(g, [owing()]), reads(g) - before, fixers(g)]).toEqual([["nothing"], 0, []])
  })

  test("a pull request GitHub cannot find is dropped the same way", async () => {
    const g = planted(true, true)
    await g.leave(idOf(await openedBy(g, "builder")))
    await look(g, [status(404, [], "")])
    const before = reads(g)
    expect([await look(g, [owing()]), reads(g) - before]).toEqual([["nothing"], 0])
  })

  test("a read of GitHub that fails is the look's failure, starts nothing, and the next look with GitHub reachable starts the one Fixer", async () => {
    const g = planted(true, true)
    await g.leave(idOf(await openedBy(g, "builder")))
    await look(g, [status(502, [], "")])
    const outcomes = (await g.acted()).filter((one) => one.listener === "orphans").map((one) => one.outcome)
    const startedOnFault = fixers(g).length
    await look(g, [owing()])
    expect([outcomes, startedOnFault, fixers(g).length]).toEqual([[{ kind: "crashed", words: "pr.orphans crashed: https://github.com/o/r/pull/1 could not be read: GitHub answered HTTP 502" }], 0, 1])
  })

  test("a Fixer that cannot be started: the garden's conversation says once why, and no later look says it again", async () => {
    const g = planted(true, false)
    await g.leave(idOf(await openedBy(g, "builder")))
    await look(g, [owing()])
    await look(g, [owing()])
    expect([fixers(g), toHome(g)]).toEqual([[], [unstartedWords(ONE, CI_OWED, "no role is called fixer")]])
  })

  test("a pull request opened by the person is held by nobody from the start, and its orphaning is never held", async () => {
    const g = planted(true, true)
    scriptOpen(g, 1)
    await g.press(g.home).call("pr.open", opening(1))
    await look(g, [owing()])
    expect(fixers(g).map((one) => one.once)).toEqual([startKey(ONE, NEVER_HELD)])
  })

  test("a pull request opened outside pr is not known, and nothing asks GitHub about it", async () => {
    const g = planted(true, true)
    g.wear("builder")
    expect([await look(g, [owing()]), reads(g), fixers(g)]).toEqual([["nothing"], 0, []])
  })

  test("a garden whose own Tendy holds no pr has no look", async () => {
    const g = planted(false, true)
    await g.leave(idOf(await openedBy(g, "builder")))
    const before = reads(g)
    expect([await look(g, [owing()]), reads(g) - before, fixers(g)]).toEqual([[], 0, []])
  })

  test("with automations off in the garden the look does not run", async () => {
    const g = planted(true, true)
    await g.leave(idOf(await openedBy(g, "builder")))
    g.automate(g.home, "off")
    const before = reads(g)
    await look(g, [owing()])
    expect([reads(g) - before, fixers(g)]).toEqual([0, []])
  })
})

describe("a Fixer the look started has spent its take", () => {
  test("it holds the pull request it was started for, and a take of another is refused, naming that one", async () => {
    const g = planted(true, true)
    await g.leave(idOf(await openedBy(g, "builder")))
    await look(g, [owing()])
    const fixer = g.tendOf(fixers(g)[0]!.tendy)
    const refused = await fixer.call("pr.take", { owner: "o", repo: "r", number: 2 })
    expect([refused.kind === "refused" ? refused.refusal.why : refused.kind, await heldBy(g, fixers(g)[0]!.tendy)]).toEqual([
      "a Tendy takes one pull request, and you were started to fix o/r#1: o/r#2 is not taken",
      [{ ...ONE, link: "https://github.com/o/r/pull/1" }],
    ])
  })
})

describe("what the look says", () => {
  test("one debt is named; several are counted and the first named; only findings waiting to be read are counted", () => {
    expect([owesWords(["CI fails at the head"], 0), owesWords(["CI fails at the head", "it conflicts with main"], 2), owesWords([], 1), owesWords([], 3)]).toEqual([
      "it owes this: CI fails at the head",
      "it owes 2 things, first: CI fails at the head",
      "one finding waits to be read",
      "3 findings wait to be read",
    ])
  })
})
