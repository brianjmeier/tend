import { describe, expect, test } from "bun:test"
import { defineRole, type Answer, type Json, type Tend, type TendyId } from "tend"
import { garden, type Garden } from "tend/testing"

import github from "../github/index"
import { answer, detailOf, head, kindOf, pull, signedIn, TEND, why } from "../github/fixtures"
import push from "../push/index"
import { doneOf } from "./fixtures"
import pr from "./index"

const ORIGIN = "git@github.com:o/r.git"
const LINK = "https://github.com/o/r/pull/1"
const ONE = { owner: "o", repo: "r", number: 1 }
const TWO = { owner: "o", repo: "r", number: 2 }

const CALLS = [...Object.keys(pr.tools).map((name) => `pr.${name}`), "push.push", "push.squash"]

const fixerRole = defineRole({ id: "fixer", tools: CALLS, listens: [], skills: [], settings: [], secrets: [], board: "board.garden", helpers: [], carries: [], worksIn: { kind: "worktree" }, programTools: "all", palette: "role-1", offeredFirst: false })

const planted = (): Garden => {
  const g = garden({ toolkits: [github, pr, push], roles: [fixerRole] })
  signedIn(g.world.processes, "t0ken")
  return g
}

const idOf = (tend: Tend): TendyId => {
  if (tend.caller.who.kind !== "tendy") throw new Error("not a Tendy")
  return tend.caller.who.tendy
}

const nameOf = (tend: Tend): string => tend.roster().entries.find((entry) => entry.id === idOf(tend))?.name ?? ""

const fixer = (g: Garden, remote: string): Tend => {
  const worn = g.wear("fixer")
  g.worktree(idOf(worn), remote)
  return worn
}

const shows = (g: Garden, n: number, changes: Json): void => {
  answer(g.world.http, detailOf({ ...pull(n, 1), ...(changes as { readonly [field: string]: Json }) }, { login: TEND }))
}

const standsOn = async (tend: Tend): Promise<string> => {
  const here = await tend.worktree()
  return here.kind === "worktree" ? here.branch : here.why
}

const pushes = (tend: Tend, branch: string): Promise<Answer> => tend.call("push.push", { branch, lease: head(1, 1) })

const held = async (tend: Tend): Promise<Json> => doneOf(await tend.call("pr.held", {})).held ?? null

describe("a Tendy that takes a pull request another opened pushes its branch", () => {
  test("taking it puts the Tendy's worktree on the head branch, and the Tendy pushes that branch under a lease, never its own", async () => {
    const g = planted()
    const taker = fixer(g, ORIGIN)
    shows(g, 1, {})
    const took = await taker.call("pr.take", ONE)
    const pushed = await pushes(taker, "robin/pr-1")
    const own = await pushes(taker, idOf(taker))
    expect([doneOf(took), await standsOn(taker), pushed.kind, kindOf(own)]).toEqual([{ holds: LINK, branch: "robin/pr-1" }, "robin/pr-1", "done", "denied"])
    expect(g.record().pushes.map((one) => one.push)).toEqual([{ to: "refs/heads/robin/pr-1", lease: head(1, 1) } as never])
  })

  test("a Tendy that holds no pull request is refused the head branch as before", async () => {
    const g = planted()
    const stranger = fixer(g, ORIGIN)
    const pushed = await pushes(stranger, "robin/pr-1")
    expect([kindOf(pushed), why(pushed)]).toEqual(["denied", `this worktree may push only refs/heads/${idOf(stranger)}, the branch it holds, not refs/heads/robin/pr-1`])
  })

  test("a holder is refused the default branch and another pull request's branch", async () => {
    const g = planted()
    const taker = fixer(g, ORIGIN)
    shows(g, 1, {})
    await taker.call("pr.take", ONE)
    const refusals = [await pushes(taker, "main"), await pushes(taker, "robin/pr-2")]
    expect(refusals.map(kindOf)).toEqual(["denied", "denied"])
    expect(g.record().pushes).toEqual([])
  })

  test("a pull request from a fork is not taken, and the worktree does not move", async () => {
    const g = planted()
    const taker = fixer(g, ORIGIN)
    shows(g, 1, { isCrossRepository: true })
    const took = await taker.call("pr.take", ONE)
    expect([kindOf(took), why(took), await held(taker), g.record().moves]).toEqual([
      "invalid",
      "o/r#1 comes from a fork, so its branch lives in another repository than o/r: your worktree cannot push it, so it is not taken and your worktree stays where it was",
      [],
      [],
    ])
  })

  test("a refusal from moving the worktree reaches the Tendy, nothing is held and its take stays unspent", async () => {
    const g = planted()
    const first = fixer(g, ORIGIN)
    const second = fixer(g, ORIGIN)
    shows(g, 1, { headRefName: "robin/shelf" })
    shows(g, 2, { headRefName: "robin/shelf" })
    await first.call("pr.take", ONE)
    const refused = await second.call("pr.take", TWO)
    expect([kindOf(refused), why(refused)]).toEqual(["denied", `o/r#2 is not taken: robin/shelf is checked out in ${nameOf(first)}'s worktree, and a branch is checked out in one worktree at a time`])
    expect([await held(second), await standsOn(second), await standsOn(first)]).toEqual([[], idOf(second), "robin/shelf"])
    shows(g, 2, { headRefName: "robin/pr-2" })
    expect(doneOf(await second.call("pr.take", TWO))).toEqual({ holds: "https://github.com/o/r/pull/2", branch: "robin/pr-2" })
  })

  test("a take the pull request toolkit refuses after the move puts the worktree back where it stood", async () => {
    const g = planted()
    const taker = fixer(g, ORIGIN)
    shows(g, 1, {})
    shows(g, 2, {})
    await taker.call("pr.take", ONE)
    const second = await taker.call("pr.take", TWO)
    expect([kindOf(second), await standsOn(taker), await pushes(taker, "robin/pr-1").then((one) => one.kind)]).toEqual(["denied", "robin/pr-1", "done"])
  })

  test("a holder whose worktree Tend still keeps on its own branch is put on the head branch by taking again", async () => {
    const g = planted()
    const taker = g.wear("fixer")
    await taker.call("pr.take", ONE)
    g.worktree(idOf(taker), ORIGIN)
    const before = await pushes(taker, "robin/pr-1")
    shows(g, 1, {})
    const again = await taker.call("pr.take", ONE)
    const after = await pushes(taker, "robin/pr-1")
    expect([kindOf(before), doneOf(again), after.kind, await held(taker)]).toEqual(["denied", { holds: LINK, branch: "robin/pr-1" }, "done", [{ owner: "o", repo: "r", number: 1, link: LINK }]])
  })

  test("a Tendy whose worktree is of another repository takes it as before, asking nothing of GitHub and moving nothing", async () => {
    const g = planted()
    const taker = fixer(g, "git@github.com:o/elsewhere.git")
    expect([doneOf(await taker.call("pr.take", ONE)), g.world.http.sent(), g.record().moves]).toEqual([{ holds: LINK }, [], []])
  })

  test("a remote that only names github.com inside its host or path is another repository: the take moves nothing", async () => {
    const g = planted()
    const takers = ["https://evilgithub.com/o/r.git", "https://example.com/github.com/o/r.git", "git@notgithub.com:o/r.git"].map((remote) => fixer(g, remote))
    const took = await Promise.all(takers.map(async (one, at) => doneOf(await one.call("pr.take", { ...ONE, number: at + 1 }))))
    expect([took.length, g.world.http.sent(), g.record().moves]).toEqual([3, [], []])
  })

  test("a Tendy that leaves the pull request it took stands on its own branch again and no longer pushes the head branch", async () => {
    const g = planted()
    const taker = fixer(g, ORIGIN)
    shows(g, 1, {})
    await taker.call("pr.take", ONE)
    const left = await taker.call("pr.leave", { ...ONE, why: "the person took it over" })
    const refused = await pushes(taker, "robin/pr-1")
    expect([left.kind, await standsOn(taker), kindOf(refused), (await pushes(taker, idOf(taker))).kind]).toEqual(["done", idOf(taker), "denied", "done"])
  })
})
