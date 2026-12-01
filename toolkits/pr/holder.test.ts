import { describe, expect, test } from "bun:test"
import type { Json, Tend, TendyId } from "tend"
import type { Garden } from "tend/testing"

import { kindOf, why } from "../github/fixtures"
import { call, doneOf, ONE, opening, planted, scriptOpen } from "./fixtures"
import { keyOf } from "./record"

const LINK = "https://github.com/o/r/pull/1"

const idOf = (tend: Tend): TendyId => {
  if (tend.caller.who.kind !== "tendy") throw new Error("not a Tendy")
  return tend.caller.who.tendy
}

const nameOf = (tend: Tend): string => tend.roster().entries.find((entry) => entry.id === idOf(tend))?.name ?? ""

const held = async (tend: Tend): Promise<Json> => doneOf(await call(tend, "pr.held", {})).held ?? null

const one = (n: number): Json => ({ owner: "o", repo: "r", number: n, link: `https://github.com/o/r/pull/${n}` })

const opened = async (g: Garden, tend: Tend, n: number): Promise<void> => {
  scriptOpen(g, n)
  doneOf(await call(tend, "pr.open", opening(n)))
}

const keptKeys = async (g: Garden): Promise<readonly string[]> => (await g.keys("pr")).filter((key) => key.startsWith("pr:"))

describe("who holds a pull request: a record pr keeps, never words a Tendy wrote", () => {
  test("a Tendy that opens a pull request holds it, with no result left", async () => {
    const g = planted("t0ken")
    const builder = g.wear("fixer")
    await opened(g, builder, 1)
    expect([await held(builder), builder.roster().entries.find((entry) => entry.id === idOf(builder))?.result ?? null]).toEqual([[one(1)], null])
  })

  test("a Tendy that opens two holds both", async () => {
    const g = planted("t0ken")
    const builder = g.wear("fixer")
    await opened(g, builder, 1)
    await opened(g, builder, 2)
    expect(await held(builder)).toEqual([one(1), one(2)])
  })

  test("a Tendy that only mentions a link in its result holds nothing", async () => {
    const g = planted("t0ken")
    await held(g.wear("reviewer"))
    const mentions = g.wear("fixer")
    await mentions.leaveResult("done", `Looked at ${LINK}: the lid stays on.`)
    expect(await held(mentions)).toEqual([])
  })

  test("pr.take holds a pull request the Tendy did not open, and asks nothing of GitHub", async () => {
    const g = planted(null)
    const fixer = g.wear("fixer")
    expect(doneOf(await call(fixer, "pr.take", ONE))).toEqual({ holds: LINK })
    expect([await held(fixer), g.world.http.sent()]).toEqual([[one(1)], []])
  })

  test("a second take of a held pull request is refused, naming the holder by its name", async () => {
    const g = planted(null)
    const first = g.wear("fixer")
    const second = g.wear("reviewer")
    await call(first, "pr.take", ONE)
    const refused = await call(second, "pr.take", ONE)
    expect([kindOf(refused), why(refused)]).toEqual(["denied", `o/r#1 is held by ${nameOf(first)}: a pull request has one holder while it lives`])
    expect([await held(first), await held(second)]).toEqual([[one(1)], []])
  })

  test("a take of a pull request another opened is refused the same way", async () => {
    const g = planted("t0ken")
    const builder = g.wear("fixer")
    await opened(g, builder, 1)
    const refused = await call(g.wear("reviewer"), "pr.take", ONE)
    expect(why(refused)).toBe(`o/r#1 is held by ${nameOf(builder)}: a pull request has one holder while it lives`)
  })

  test("taking again what the Tendy holds keeps it", async () => {
    const g = planted(null)
    const fixer = g.wear("fixer")
    await call(fixer, "pr.take", ONE)
    expect([doneOf(await call(fixer, "pr.take", ONE)), await held(fixer)]).toEqual([{ holds: LINK }, [one(1)]])
  })

  test("only a Tendy holds: the person's take of one that is not left alone is refused and keeps nothing", async () => {
    const g = planted(null)
    const refused = await g.press(g.home).call("pr.take", ONE)
    expect([kindOf(refused), why(refused), await keptKeys(g)]).toEqual(["invalid", "only a Tendy holds a pull request, and the person called pr.take: the person's take picks up only a pull request left alone, and o/r#1 is not", []])
  })

  test("an ended holder's pull request reads as held by nobody: another takes it", async () => {
    const g = planted(null)
    const first = g.wear("fixer")
    await call(first, "pr.take", ONE)
    await g.leave(idOf(first), { kind: "tendy", tendy: g.home })
    const second = g.wear("reviewer")
    expect(doneOf(await call(second, "pr.take", ONE))).toEqual({ holds: LINK })
    expect(await held(second)).toEqual([one(1)])
  })

  test("an ended holder leaves the pull request known to pr, held by nobody, with nothing sent to GitHub", async () => {
    const g = planted(null)
    const first = g.wear("fixer")
    await call(first, "pr.take", ONE)
    await g.leave(idOf(first), { kind: "tendy", tendy: g.home })
    expect([await keptKeys(g), await held(g.wear("reviewer")), g.world.http.sent()]).toEqual([[keyOf(ONE)], [], []])
  })

  test("a holder gone from the roster with its record still there reads as nobody", async () => {
    const g = planted(null)
    const first = g.wear("fixer")
    await call(first, "pr.take", ONE)
    g.roster.remove(idOf(first))
    expect(doneOf(await call(g.wear("reviewer"), "pr.take", ONE))).toEqual({ holds: LINK })
  })
})

describe("a Tendy from before records holds by the words of its result, until it has one", () => {
  test("a Tendy alive when pr first kept who holds what still holds the pull request its result names", async () => {
    const g = planted(null)
    const old = g.wear("fixer")
    await old.leaveResult("fixed", `${LINK} at abc1234.`)
    expect(await held(old)).toEqual([one(1)])
  })

  test("a Tendy with a record is never read by words", async () => {
    const g = planted(null)
    const old = g.wear("fixer")
    await old.leaveResult("fixed", "https://github.com/o/r/pull/2 at abc1234.")
    const before = await held(old)
    await call(old, "pr.take", ONE)
    expect([before, await held(old)]).toEqual([[one(2)], [one(1)]])
  })
})

describe("a Tendy takes one pull request", () => {
  const TWO = { owner: "o", repo: "r", number: 2 }

  test("a Tendy that holds a pull request it took is refused a second take, in words naming the one it holds", async () => {
    const g = planted(null)
    const fixer = g.wear("fixer")
    await call(fixer, "pr.take", ONE)
    const refused = await call(fixer, "pr.take", TWO)
    expect([kindOf(refused), why(refused), await held(fixer)]).toEqual(["denied", "a Tendy takes one pull request, and you took o/r#1: o/r#2 is not taken", [one(1)]])
  })

  test("a Tendy that takes five pull requests at once holds one: the other four are refused and nothing is kept for them", async () => {
    const g = planted(null)
    const fixer = g.wear("fixer")
    const answers = await Promise.all([2, 3, 4, 5, 6].map((number) => call(fixer, "pr.take", { owner: "o", repo: "r", number })))
    const refusals = answers.filter((answer) => kindOf(answer) === "denied").map(why)
    expect([answers.map(kindOf).filter((kind) => kind === "done").length, refusals.every((words) => words.startsWith("a Tendy takes one pull request, and you took o/r#2")), refusals.length, await held(fixer)]).toEqual([1, true, 4, [one(2)]])
    const other = g.wear("reviewer")
    expect(kindOf(await call(other, "pr.take", { owner: "o", repo: "r", number: 3 }))).toBe("done")
  })

  test("a Tendy ended and restored has spent its take: a take of another is refused, and it may take again the one it took", async () => {
    const g = planted(null)
    const fixer = g.wear("fixer")
    await call(fixer, "pr.take", ONE)
    const entry = g.roster.roster().entries.find((one) => one.id === idOf(fixer))
    if (entry === undefined) throw new Error("the fixer is not on the roster")
    await g.leave(entry.id, { kind: "tendy", tendy: g.home })
    g.roster.put(entry)
    const restored = g.tendOf(entry.id)
    const refused = await call(restored, "pr.take", TWO)
    expect([kindOf(refused), why(refused), doneOf(await call(restored, "pr.take", ONE))]).toEqual(["denied", "a Tendy takes one pull request, and you took o/r#1: o/r#2 is not taken", { holds: LINK }])
  })

  test("a restored Tendy refused the one it took, because another took it meanwhile, has still spent its take: a take of another is refused", async () => {
    const g = planted(null)
    const first = g.wear("fixer")
    await call(first, "pr.take", ONE)
    const entry = g.roster.roster().entries.find((one) => one.id === idOf(first))
    if (entry === undefined) throw new Error("the fixer is not on the roster")
    await g.leave(entry.id, { kind: "tendy", tendy: g.home })
    const other = g.wear("fixer")
    await call(other, "pr.take", ONE)
    g.roster.put(entry)
    const restored = g.tendOf(entry.id)
    const again = await call(restored, "pr.take", ONE)
    const another = await call(restored, "pr.take", TWO)
    expect([kindOf(again), kindOf(another), why(another)]).toEqual(["denied", "denied", "a Tendy takes one pull request, and you took o/r#1: o/r#2 is not taken"])
  })

  test("the pull requests a Tendy opens are not takes: it opens two and still takes one, and no more", async () => {
    const g = planted("t0ken")
    const builder = g.wear("fixer")
    await opened(g, builder, 1)
    await opened(g, builder, 2)
    const first = await call(builder, "pr.take", { owner: "o", repo: "r", number: 3 })
    const second = await call(builder, "pr.take", { owner: "o", repo: "r", number: 4 })
    expect([kindOf(first), why(second), await held(builder)]).toEqual(["done", "a Tendy takes one pull request, and you took o/r#3: o/r#4 is not taken", [one(1), one(2), one(3)]])
  })

  test("a pull request a Tendy from before records holds by its words is refused to another's take, naming that Tendy", async () => {
    const g = planted(null)
    const old = g.wear("fixer")
    await old.leaveResult("fixed", `${LINK} at abc1234.`)
    const refused = await call(g.wear("reviewer"), "pr.take", ONE)
    expect([kindOf(refused), why(refused), await held(old)]).toEqual(["denied", `o/r#1 is held by ${nameOf(old)}: a pull request has one holder while it lives`, [one(1)]])
  })
})

describe("a garden that ends lets go of the pull requests opened in it", () => {
  test("its Tendy that opened one ends, then the garden's own Tendy ends: pr keeps nothing for it, and another Tendy takes it", async () => {
    const g = planted("t0ken")
    const lead = g.wear("fixer")
    const started = await lead.start("fixer", "Fix the kettle.", "inside", null)
    const inner = g.tendOf((started.kind === "done" ? started.done.started : "") as TendyId)
    await opened(g, inner, 1)
    await g.leave(idOf(inner), { kind: "tendy", tendy: g.home })
    const before = await keptKeys(g)
    await g.leave(idOf(lead), { kind: "tendy", tendy: g.home })
    expect([before, await keptKeys(g), doneOf(await call(g.wear("reviewer"), "pr.take", ONE))]).toEqual([[keyOf(ONE)], [], { holds: LINK }])
  })
})
