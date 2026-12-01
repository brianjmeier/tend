import { describe, expect, test } from "bun:test"
import { defineRole, type Answer, type Json, type Tend, type TendyId } from "tend"
import { garden, type Garden } from "tend/testing"

import github from "../github/index"
import { answer, detailOf, head, kindOf, pull, signedIn, TEND, why } from "../github/fixtures"
import push from "../push/index"
import { doneOf } from "./fixtures"
import pr from "./index"
import { EMPTY, keyOf } from "./record"

const ORIGIN = "git@github.com:o/r.git"
const LINK = "https://github.com/o/r/pull/1"
const ONE = { owner: "o", repo: "r", number: 1 }
const TWO = { owner: "o", repo: "r", number: 2 }

const planting = { ...pr, tools: { ...pr.tools, plant: { says: "Keeps a value as pr kept it before.", input: { key: "string", value: "string" }, onlyReads: false, call: async (tend: Tend, input: { readonly key: string; readonly value: string }) => {
  const kept = await tend.store.put(input.key, JSON.parse(input.value) as Json)
  return kept.kind === "written" ? { kind: "done", done: { kept: input.key } } : { kind: "refused", refusal: { kind: { kind: "unreachable" }, why: "not kept" } }
} } } } as typeof pr

const CALLS = [...Object.keys(planting.tools).map((name) => `pr.${name}`), "push.push", "push.squash"]

const fixerRole = defineRole({ id: "fixer", tools: CALLS, listens: [], skills: [], settings: [], secrets: [], board: "board.garden", helpers: [], carries: [], worksIn: { kind: "worktree" }, programTools: "all", palette: "role-1", offeredFirst: false })

const planted = (): Garden => {
  const g = garden({ toolkits: [github, planting, push], roles: [fixerRole] })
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

const LINK_TWO = "https://github.com/o/r/pull/2"
const heldOne = { owner: "o", repo: "r", number: 1, link: LINK }
const heldTwo = { owner: "o", repo: "r", number: 2, link: LINK_TWO }

describe("a Tendy holds any number of pull requests, its one worktree on one branch at a time", () => {
  test("a Tendy takes a second pull request and holds both, its worktree on the one it took last", async () => {
    const g = planted()
    const taker = fixer(g, ORIGIN)
    shows(g, 1, {})
    shows(g, 2, {})
    const first = await taker.call("pr.take", ONE)
    const second = await taker.call("pr.take", TWO)
    expect([doneOf(first), doneOf(second), await held(taker), await standsOn(taker)]).toEqual([
      { holds: LINK, branch: "robin/pr-1" },
      { holds: LINK_TWO, branch: "robin/pr-2" },
      [heldOne, heldTwo],
      "robin/pr-2",
    ])
  })

  test("taking again one it holds moves its worktree there, and it pushes each pull request's branch from where its worktree stands", async () => {
    const g = planted()
    const taker = fixer(g, ORIGIN)
    for (const n of [1, 2, 1]) shows(g, n, {})
    await taker.call("pr.take", ONE)
    await taker.call("pr.take", TWO)
    const onTwo = [(await pushes(taker, "robin/pr-2")).kind, kindOf(await pushes(taker, "robin/pr-1"))]
    const back = await taker.call("pr.take", ONE)
    const onOne = [(await pushes(taker, "robin/pr-1")).kind, kindOf(await pushes(taker, "robin/pr-2"))]
    expect([onTwo, doneOf(back), onOne, await held(taker)]).toEqual([["done", "denied"], { holds: LINK, branch: "robin/pr-1" }, ["done", "denied"], [heldOne, heldTwo]])
  })

  test("a move refused for changes not committed keeps both holds and the worktree where it stood", async () => {
    const g = planted()
    const taker = fixer(g, ORIGIN)
    for (const n of [1, 2, 1]) shows(g, n, {})
    await taker.call("pr.take", ONE)
    await taker.call("pr.take", TWO)
    g.worktreeChanged(idOf(taker))
    const refused = await taker.call("pr.take", ONE)
    expect([kindOf(refused), why(refused), await held(taker), await standsOn(taker)]).toEqual([
      "invalid",
      `o/r#1 is not taken: ${nameOf(taker)}'s worktree has changes that are not committed, so it stays on robin/pr-2: commit them or drop them first`,
      [heldOne, heldTwo],
      "robin/pr-2",
    ])
  })

  test("leaving one keeps the other held, and the worktree goes back to its own branch only off the branch of the one left", async () => {
    const g = planted()
    const taker = fixer(g, ORIGIN)
    shows(g, 1, {})
    shows(g, 2, {})
    await taker.call("pr.take", ONE)
    await taker.call("pr.take", TWO)
    await taker.call("pr.leave", { ...ONE, why: "the person closed it" })
    const afterOne = [await held(taker), await standsOn(taker)]
    await taker.call("pr.leave", { ...TWO, why: "the person took it over" })
    expect([afterOne, await held(taker), await standsOn(taker)]).toEqual([[[heldTwo], "robin/pr-2"], [], idOf(taker)])
  })

  test("two Tendies cannot hold the same pull request: the second is refused naming the holder, asking GitHub nothing, and its worktree stays", async () => {
    const g = planted()
    const first = fixer(g, ORIGIN)
    const second = fixer(g, ORIGIN)
    shows(g, 1, {})
    await first.call("pr.take", ONE)
    const sent = g.world.http.sent().length
    const refused = await second.call("pr.take", ONE)
    expect([kindOf(refused), why(refused), g.world.http.sent().length - sent, await standsOn(second), await held(second)]).toEqual([
      "denied",
      `o/r#1 is held by ${nameOf(first)}: a pull request has one holder while it lives`,
      0,
      idOf(second),
      [],
    ])
  })

  test("what pr kept in the old shapes still reads: a Tendy's one take and a holding with no branch are a set of one it adds to, and leaving moves nothing", async () => {
    const g = planted()
    const taker = fixer(g, ORIGIN)
    const me = idOf(taker)
    const record = { ...EMPTY, holding: { pull: ONE, garden: g.home, tendy: me, was: null, left: null, fixers: null } }
    await taker.call("pr.plant", { key: `take:${me}`, value: JSON.stringify({ pull: ONE, how: "taken" }) })
    await taker.call("pr.plant", { key: keyOf(ONE), value: JSON.stringify(record) })
    const before = await held(taker)
    shows(g, 2, {})
    const second = await taker.call("pr.take", TWO)
    const both = await held(taker)
    const left = await taker.call("pr.leave", { ...ONE, why: "done with it" })
    expect([before, doneOf(second), both, left.kind, await standsOn(taker), await held(taker)]).toEqual([[heldOne], { holds: LINK_TWO, branch: "robin/pr-2" }, [heldOne, heldTwo], "done", "robin/pr-2", [heldTwo]])
  })
})
