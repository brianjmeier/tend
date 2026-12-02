import { describe, expect, test } from "bun:test"
import type { Json } from "tend"
import type { Garden } from "tend/testing"

import { answer, detailOf, handFacts, head, HEAD, person, pull, reviewed, startOf, TEND, type Pull } from "../github/fixtures"
import { atBar, BAR_WORDS, LANDABLE } from "./bar"
import { planted } from "./fixtures"
import pr from "./index"
import { EMPTY, NO_RULES } from "./record"
import { DEFAULT_RULINGS } from "./rulings"
import { WATCH_LOOK_MS } from "./watch"

const LINK = "https://github.com/o/r/pull/1"

const holding = async (): Promise<Garden> => {
  const g = planted("t0ken")
  await g.wear("fixer").call("pr.take", { owner: "o", repo: "r", number: 1 })
  return g
}

const look = async (g: Garden, shown: Pull): Promise<Json> => {
  answer(g.world.http, detailOf(shown, { login: TEND }))
  await g.advance(WATCH_LOOK_MS)
  await g.acted()
  await g.advance(60_000)
  return g.published(`pr.${LANDABLE}`)
}

const line = (version: number): Json => ({ from: "Pull requests", groups: [{ name: "Pull requests", waits: false }], items: [{ id: "o/r#1", title: "PR 1", end: head(1, version).slice(0, 7), word: BAR_WORDS, tone: "ok", group: "Pull requests", tags: [], progress: null }] })

const NONE: Json = { from: "Pull requests", groups: [{ name: "Pull requests", waits: false }], items: [] }

const pushed = (version: number, approved: boolean): Pull => ({
  ...pull(1, version),
  reviews: startOf(approved ? [{ id: "R9", author: { __typename: "User", login: "ana" }, authorAssociation: "MEMBER", state: "APPROVED", body: "", commit: { oid: head(1, version) } }] : []),
})

describe("the person is told once at the bar", () => {
  test("pr publishes the pull requests at their bar as a list, and the train as a graph", () => {
    expect(pr.publishes.map((one) => [String(one.name), one.shape])).toEqual([[LANDABLE, "list"], ["train", "graph"]])
  })

  test("a pull request whose every gate and merge rule holds at its head is listed once, by code: no letter, ask or start", async () => {
    const g = await holding()
    const first = await look(g, pull(1, 1))
    const again = await look(g, pull(1, 1))
    const { mails, asks, starts } = g.record()
    expect([first, again, mails, asks, starts]).toEqual([line(1), line(1), [], [], []])
  })

  test("a new head that no longer holds takes it off, and once it holds at that head it is listed again for that head", async () => {
    const g = await holding()
    const seen = [await look(g, pull(1, 1)), await look(g, pushed(2, false)), await look(g, pushed(2, true))]
    expect(seen).toEqual([line(1), NONE, line(2)])
  })

  test("a merged pull request is taken off", async () => {
    const g = await holding()
    expect([await look(g, pull(1, 1)), await look(g, { ...pull(1, 1), state: "MERGED" })]).toEqual([line(1), NONE])
  })

  test("a pull request whose holder ended is taken off, though nothing read it since", async () => {
    const g = planted("t0ken")
    const fixer = g.wear("fixer")
    await fixer.call("pr.take", { owner: "o", repo: "r", number: 1 })
    const listed = await look(g, pull(1, 1))
    if (fixer.caller.who.kind !== "tendy") throw new Error("the Fixer is not a Tendy")
    await g.leave(fixer.caller.who.tendy, { kind: "tendy", tendy: g.home })
    await g.advance(60_000)
    expect([listed, g.published(`pr.${LANDABLE}`)]).toEqual([line(1), NONE])
  })

  test("a pull request no Tendy holds is never listed", async () => {
    const g = planted("t0ken")
    await g.wear("fixer").leaveResult("fixed", "abc1234: the lid stays on.")
    expect(await look(g, pull(1, 1))).toEqual(NONE)
  })
})

describe("what the bar is", () => {
  const facts = handFacts({})

  test("every gate GitHub judges holds for the person's own merge, no merge rule is unmet, no named gate stands and the person does not hold it", () => {
    expect(atBar(facts, DEFAULT_RULINGS, EMPTY)).toBe(true)
  })

  test("an ADR is at its bar, since the person may merge one", () => {
    expect(atBar(handFacts({ labels: ["adr"] }), DEFAULT_RULINGS, EMPTY)).toBe(true)
  })

  test("each alone keeps it below: CI not green, no approval at the head, a named gate, an unmet merge rule, the person's hold, and not being open", () => {
    const gated = { ...EMPTY, gates: [{ name: "preview", check: "deploy", by: "person", at: 1 }] }
    const ruled = { ...EMPTY, rules: { ...NO_RULES, rules: [{ rule: { kind: "preview" as const }, by: "person", at: 1 }], unmet: ["a preview at the head"] } }
    const held = { ...EMPTY, held: 5 }
    expect([
      atBar(handFacts({ ci: "running" }), DEFAULT_RULINGS, EMPTY),
      atBar(handFacts({ reviews: [reviewed("R1", person("ana"), "APPROVED", "b".repeat(40))] }), DEFAULT_RULINGS, EMPTY),
      atBar(facts, DEFAULT_RULINGS, gated),
      atBar(facts, DEFAULT_RULINGS, ruled),
      atBar(facts, DEFAULT_RULINGS, held),
      atBar(handFacts({ state: "merged" }), DEFAULT_RULINGS, EMPTY),
    ]).toEqual([false, false, false, false, false, false])
    expect(HEAD).toBe(facts.head)
  })
})
