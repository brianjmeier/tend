import { describe, expect, test } from "bun:test"

import { bot, handFacts as handed, HEAD, OLD_HEAD, person, reviewed } from "../github/fixtures"
import type { PrFacts } from "../github/facts"
import { NONE, type Asked } from "./asking"
import { botLookAt, type Asks } from "./nudge"
import { EMPTY, NO_RULES } from "./record"
import { DEFAULT_RULINGS } from "./rulings"
import { READY, waitsOf, type Looks } from "./waits"

const handFacts = (changes: Partial<PrFacts>): PrFacts => handed({ checks: [], ...changes })

const NOW = Date.parse("2026-01-04T09:00:00Z")
const AFTER = 15 * 60_000
const RABBIT = "coderabbitai[bot]"
const RESOLVE = "@coderabbitai resolve"

const looking = (facts: PrFacts, asks: Asks | null, asked: Asked = NONE, resolve = "", record = EMPTY): Looks => ({ bot: botLookAt(facts, record, RABBIT, asks, NOW, AFTER, resolve), asked })

const sentAt = (head: string, times: number): Asks => ({ head, slots: Array.from({ length: times }, (_, at) => ({ at: NOW - (times - at) * 20 * 60_000, sent: true })) })

const shorts = (facts: PrFacts, looks: Looks, record = EMPTY): readonly string[] => waitsOf(facts, record, DEFAULT_RULINGS, looks, NOW, AFTER).map((one) => one.short)

describe("what a pull request waits on, at its head", () => {
  test("a push after the bot approved waits on the bot first, with Tend asking, and never on approval before it", () => {
    const facts = handFacts({ reviews: [reviewed("R1", person("ana"), "APPROVED", HEAD), reviewed("R2", bot(RABBIT), "APPROVED", OLD_HEAD)] })
    const waits = waitsOf(facts, EMPTY, DEFAULT_RULINGS, looking(facts, null), NOW, AFTER)
    expect(waits[0]).toMatchObject({ who: "tend", short: "Tend asks coderabbitai" })
    expect(waits[0]?.line).toContain("has not reviewed aaaaaaa")
  })

  test("once Tend asked, it says so and that no one else should ask", () => {
    const facts = handFacts({ reviews: [reviewed("R1", person("ana"), "APPROVED", HEAD)] })
    const [first] = waitsOf(facts, EMPTY, DEFAULT_RULINGS, looking(facts, sentAt(HEAD, 1)), NOW, AFTER)
    expect(first).toMatchObject({ who: "tend", short: "Tend asked coderabbitai" })
    expect(first?.then).toContain("Do not ask it yourself")
  })

  test("with its three asks used up, the bot that has not reviewed is the person's to unstick", () => {
    const facts = handFacts({})
    const [first] = waitsOf(facts, EMPTY, DEFAULT_RULINGS, looking(facts, sentAt(HEAD, 3)), NOW, AFTER)
    expect(first).toMatchObject({ who: "you", tone: "waits", short: "coderabbitai stuck: yours" })
  })

  test("asks at an older head do not count at the new one", () => {
    const facts = handFacts({})
    expect(shorts(facts, looking(facts, sentAt(OLD_HEAD, 3)))[0]).toBe("Tend asks coderabbitai")
  })

  test("a bot that reviewed the head waits on nothing, so it is ready to merge", () => {
    const facts = handFacts({ reviews: [reviewed("R1", person("ana"), "APPROVED", HEAD), reviewed("R2", bot(RABBIT), "APPROVED", HEAD)] })
    expect(waitsOf(facts, EMPTY, DEFAULT_RULINGS, looking(facts, null), NOW, AFTER)).toEqual([READY])
  })

  test("a person whose review is at an older head is requested again by Tend, then awaited once requested", () => {
    const before = handFacts({ reviews: [reviewed("R1", person("ana"), "CHANGES_REQUESTED", OLD_HEAD), reviewed("R2", bot(RABBIT), "APPROVED", HEAD)] })
    expect(waitsOf(before, EMPTY, DEFAULT_RULINGS, looking(before, null), NOW, AFTER)[0]).toMatchObject({ who: "tend", short: "Tend re-requests ana" })
    const after = handFacts({ requestedReviewers: ["ana"], reviews: before.reviews })
    expect(waitsOf(after, EMPTY, DEFAULT_RULINGS, looking(after, null), NOW, AFTER)[0]).toMatchObject({ who: "reviewer", short: "ana re-requested" })
  })

  test("a person asked for a review who has not given one is awaited", () => {
    const facts = handFacts({ requestedReviewers: ["marco"], reviews: [reviewed("R2", bot(RABBIT), "APPROVED", HEAD)] })
    expect(shorts(facts, looking(facts, null))).toEqual(["marco requested"])
  })

  test("the gates follow: red CI, a conflict, a draft", () => {
    const red = handFacts({ ci: "red", reviews: [reviewed("R1", person("ana"), "APPROVED", HEAD), reviewed("R2", bot(RABBIT), "APPROVED", HEAD)] })
    expect(shorts(red, looking(red, null))).toEqual(["CI red"])
    const conflict = handFacts({ mergeable: "CONFLICTING", reviews: red.reviews })
    expect(shorts(conflict, looking(conflict, null))).toEqual(["conflicts with main"])
    const draft = handFacts({ draft: true, reviews: red.reviews })
    expect(shorts(draft, looking(draft, null))).toEqual(["draft"])
  })

  test("a pull request in the merge queue waits only on the queue", () => {
    const facts = handFacts({ queuePosition: 2, reviews: [reviewed("R1", person("ana"), "APPROVED", HEAD), reviewed("R2", bot(RABBIT), "APPROVED", HEAD)] })
    expect(waitsOf(facts, EMPTY, DEFAULT_RULINGS, looking(facts, null), NOW, AFTER)).toEqual([expect.objectContaining({ who: "queue", tone: "ok", short: "2nd in queue" })])
  })

  test("the person's hold comes before everything", () => {
    const facts = handFacts({ ci: "red" })
    expect(waitsOf(facts, { ...EMPTY, held: NOW }, DEFAULT_RULINGS, looking(facts, null), NOW, AFTER)[0]).toMatchObject({ who: "person", short: "the person's hold", line: "The person holds it.", then: "It does not merge until the person releases it." })
  })

  test("with no bot ask set, no bot wait is invented", () => {
    const facts = handFacts({})
    expect(shorts(facts, { bot: null, asked: NONE })).toEqual(["ready to merge"])
  })

  test("a wait under a minute says one minute", () => {
    const facts = handFacts({})
    const last: Asks = { head: HEAD, slots: [{ at: NOW - 14 * 60_000 - 30_000, sent: true }] }
    expect(waitsOf(facts, EMPTY, DEFAULT_RULINGS, looking(facts, last), NOW, AFTER)[0]?.then).toContain("waits 1 more minute for")
  })

  test("an unmet merge rule stands in for ready", () => {
    const facts = handFacts({})
    const ruled = { ...EMPTY, rules: { ...NO_RULES, rules: [{ rule: { kind: "preview" as const }, by: "person", at: 1 }], unmet: ["a preview at the head"] } }
    expect(shorts(facts, { bot: null, asked: NONE }, ruled)).toEqual(["merge rules unmet"])
  })

  test("every short is at most three words", () => {
    const facts = handFacts({ ci: "running", requestedReviewers: ["marco"], reviews: [reviewed("R1", person("ana"), "APPROVED", OLD_HEAD)] })
    for (const one of waitsOf(facts, EMPTY, DEFAULT_RULINGS, looking(facts, sentAt(HEAD, 2)), NOW, AFTER)) expect(one.short.split(/\s+/).length).toBeLessThanOrEqual(3)
  })

  test("red CI comes before the bot Tend is still to ask, since nothing is asked while it is red", () => {
    const facts = handFacts({ ci: "red", reviews: [reviewed("R1", person("ana"), "APPROVED", HEAD)] })
    expect(shorts(facts, looking(facts, null))).toEqual(["CI red", "Tend asks coderabbitai"])
  })

  test("right after Tend's third ask, the bot is still Tend's to wait on, not the person's", () => {
    const facts = handFacts({})
    const third: Asks = { head: HEAD, slots: [{ at: NOW - 40 * 60_000, sent: true }, { at: NOW - 20 * 60_000, sent: true }, { at: NOW - 60_000, sent: true }] }
    expect(waitsOf(facts, EMPTY, DEFAULT_RULINGS, looking(facts, third), NOW, AFTER)[0]).toMatchObject({ who: "tend", short: "Tend asked coderabbitai" })
  })

  test("with its asks used up and a resolve comment set, Tend resolves the bot itself, and once it did, the bot waits on no one", () => {
    const facts = handFacts({})
    const resolving = waitsOf(facts, EMPTY, DEFAULT_RULINGS, looking(facts, sentAt(HEAD, 3), NONE, RESOLVE), NOW, AFTER)[0]
    const nudged = { ...EMPTY, nudged: HEAD }
    expect([resolving?.who, resolving?.short, shorts(facts, looking(facts, sentAt(HEAD, 3), NONE, RESOLVE, nudged), nudged)]).toEqual(["tend", "Tend resolves coderabbitai", ["ready to merge"]])
  })

  test("an ask claimed and never marked sent counts toward three, as the clock counts it", () => {
    const facts = handFacts({})
    const lost: Asks = { head: HEAD, slots: [{ at: NOW - 60 * 60_000, sent: true }, { at: NOW - 40 * 60_000, sent: true }, { at: NOW - 20 * 60_000, sent: false }] }
    expect(shorts(facts, looking(facts, lost))[0]).toBe("coderabbitai stuck: yours")
  })

  test("a reviewer GitHub refused to request again is the person's to ask", () => {
    const facts = handFacts({ reviews: [reviewed("R1", person("ana"), "APPROVED", OLD_HEAD), reviewed("R2", bot(RABBIT), "APPROVED", HEAD)] })
    expect(waitsOf(facts, EMPTY, DEFAULT_RULINGS, looking(facts, null, { asked: [], refused: ["ana"] }), NOW, AFTER)[0]).toMatchObject({ who: "you", short: "ana: ask yourself" })
  })
})
