import { describe, expect, test } from "bun:test"

import { handFacts, HEAD, OLD_HEAD, person, reviewed, TEND } from "../github/fixtures"
import { NO_RULES, type Rule, type Rules, type SetRule } from "./record"
import { answeredWords, changedNote, GATED_WORDS, HELD_WORDS, inert, judge, movedNote, NOTHING_DONE, owedOf, parseRule, RULE_KINDS, STACKED_WORDS, STILL_DRAFT_WORDS, UNKEPT_METHOD, ruleWords, rulesRefusal, withProof, withRules, type Done, type Names, type Shown, type Stops, type Write } from "./rules"

const names: Names = (hand) => ({ person: "the person", tend: "Tend", "tendy:t-1": "fern", "tendy:t-2": "moss" })[hand] ?? "a Tendy that has ended"

const ruleOf = (written: string): Rule => {
  const read = parseRule(written, 7)
  if (read.kind !== "rule") throw new Error(read.why)
  return read.rule
}

const set = (written: string, by: string): SetRule => ({ rule: ruleOf(written), by, at: Date.parse("2026-01-04T09:00:00Z") })

const book = (sets: readonly SetRule[], changes: Partial<Rules>): Rules => ({ ...NO_RULES, rules: sets, unmet: sets.map((one) => ruleWords(one.rule)), ...changes })

const OPEN: Stops = { held: false, gated: false, stacked: false, draftBlocks: [] }

const shown = (changes: Partial<Shown>): Shown => ({ head: HEAD, draft: false, queued: false, autoMerge: false, autoMergeMethod: null, ...changes })

const allMet = (rules: Rules) => judge(rules, handFacts({}), new Set([4]))

describe("parsing a rule", () => {
  test("each kind reads from its words, and anything else is refused naming the kinds", () => {
    expect([ruleOf("after: #4"), ruleOf("after: 4"), ruleOf("preview"), ruleOf("testRecord"), ruleOf("approvals: 2 at head"), ruleOf("note: wait for the launch")]).toEqual([
      { kind: "after", pr: 4 },
      { kind: "after", pr: 4 },
      { kind: "preview" },
      { kind: "testRecord" },
      { kind: "approvals", count: 2 },
      { kind: "note", text: "wait for the launch" },
    ])
    const soon = parseRule("soon", 7)
    expect(soon.kind === "refused" ? soon.why : "").toContain(RULE_KINDS)
  })

  test("a note with markup or a line break, a count of none and a pull request after itself are refused", () => {
    expect(["note: <b>x</b>", "note: one\ntwo", "approvals: 0", "after: #7", "after: #"].map((one) => parseRule(one, 7).kind)).toEqual(["refused", "refused", "refused", "refused", "refused"])
  })
})

describe("changing the rules (eeb329f39)", () => {
  const setting = (by: string, person: boolean, started: readonly string[] = []) => ({ by, person, started, at: 1, names })

  test("a Tendy removes a rule it set, never another hand's: that is refused naming who set it", () => {
    const rules = book([set("preview", "tendy:t-1"), set("after: #4", "tendy:t-2")], {})
    const own = withRules(rules, [ruleOf("after: #4")], setting("tendy:t-1", false))
    const other = withRules(rules, [ruleOf("preview")], setting("tendy:t-1", false))
    expect(own.kind === "rules" ? own.rules.rules.map((one) => one.rule) : own).toEqual([{ kind: "after", pr: 4 }])
    expect(other).toEqual({ kind: "refused", why: 'only the person, whoever set it or the Tendy that started its setter removes "merges after #4"; moss set it: keep it in the rules, or ask the person' })
  })

  test("the Tendy that started a rule's setter removes it too, and no other Tendy does", () => {
    const rules = book([set("preview", "tendy:t-2")], {})
    const starter = withRules(rules, [], setting("tendy:t-1", false, ["tendy:t-2"]))
    const stranger = withRules(rules, [], setting("tendy:t-1", false, ["tendy:t-3"]))
    expect(starter.kind === "rules" ? starter.rules.rules : starter).toEqual([])
    expect(stranger.kind).toBe("refused")
  })

  test("a note stays the person's even for the Tendy that started its writer", () => {
    const rules = book([set("note: wait for the launch", "tendy:t-2")], {})
    expect(withRules(rules, [], setting("tendy:t-1", false, ["tendy:t-2"]))).toEqual({ kind: "refused", why: "only the person clears a note" })
  })

  test("only the person clears a note, even the Tendy that wrote it", () => {
    const rules = book([set("note: wait for the launch", "tendy:t-1")], {})
    expect(withRules(rules, [], setting("tendy:t-1", false))).toEqual({ kind: "refused", why: "only the person clears a note" })
    expect(withRules(rules, [], setting("person", true)).kind).toBe("rules")
  })

  test("a rule kept keeps its setter, a rule added counts unmet until a keep judges it, and a change unjudges the head", () => {
    const rules = book([set("preview", "tendy:t-1")], { unmet: [], judgedAt: HEAD })
    const moved = withRules(rules, [ruleOf("preview"), ruleOf("testRecord")], setting("person", true))
    if (moved.kind !== "rules") throw new Error(moved.why)
    expect(moved.rules.rules.map((one) => one.by)).toEqual(["tendy:t-1", "person"])
    expect([moved.rules.unmet, moved.rules.judgedAt]).toEqual([["a test record posted at this head"], null])
  })

  test("a proof is recorded only for a rule the pull request has", () => {
    const proof = { kind: "preview" as const, head: HEAD, link: "https://github.com/o/r/pull/7#issuecomment-1", by: "tendy:t-1", at: 1 }
    expect(withProof(book([set("testRecord", "person")], {}), proof)).toEqual({ kind: "refused", why: "has no preview rule to meet: set it with pr.mergeRules first" })
    expect(withProof(book([set("preview", "person")], {}), proof).kind).toBe("rules")
  })
})

describe("judging the rules", () => {
  test("an after rule holds once the pull request it names merged", () => {
    const rules = book([set("after: #4", "person")], {})
    expect([judge(rules, handFacts({}), new Set())[0]?.met, judge(rules, handFacts({}), new Set([4]))[0]?.met]).toEqual([false, true])
  })

  test("approvals count only at the head, never Tend's own nor the author's", () => {
    const rules = book([set("approvals: 2", "person")], {})
    const met = (facts: ReturnType<typeof handFacts>) => judge(rules, facts, new Set())[0]?.met
    const ana = reviewed("R1", person("ana"), "APPROVED", HEAD)
    expect(met(handFacts({ reviews: [ana, reviewed("R2", person("kim"), "APPROVED", HEAD)] }))).toBe(true)
    expect(met(handFacts({ reviews: [ana, reviewed("R2", person("kim"), "APPROVED", OLD_HEAD)] }))).toBe(false)
    expect(met(handFacts({ reviews: [ana, reviewed("R2", person(TEND), "APPROVED", HEAD)] }))).toBe(false)
    expect(met(handFacts({ reviews: [ana, reviewed("R2", person("robin"), "APPROVED", HEAD)] }))).toBe(false)
  })

  test("a preview or test record holds only at the head it was recorded at, and a note never holds", () => {
    const proofs = [{ kind: "preview" as const, head: OLD_HEAD, link: "l", by: "person", at: 1 }]
    const rules = book([set("preview", "person"), set("note: launch first", "person")], { proofs })
    expect(judge(rules, handFacts({}), new Set()).map((one) => one.met)).toEqual([false, false])
    expect(judge(rules, handFacts({ head: OLD_HEAD }), new Set()).map((one) => one.met)).toEqual([true, false])
  })
})

describe("what a keep owes (581a0e2bda, eeb329f39, PULL-10)", () => {
  const unmet = book([set("preview", "person")], {})
  const took = (...accepted: readonly Write[]): Done => ({ accepted, answeredNo: [] })

  test("while a rule is unmet it owes auto-merge off and a draft, approved or not, and records them only once GitHub took them", () => {
    const owed = owedOf(unmet, judge(unmet, handFacts({}), new Set()), shown({ autoMerge: true, autoMergeMethod: "REBASE" }), OPEN)
    const both = owed.next(unmet, took("autoMergeOff", "draft"))
    const refused = owed.next(unmet, NOTHING_DONE)
    expect([owed.writes, owed.waits, both?.drafted, both?.requeue, both?.requeueMethod, both?.judgedAt, refused?.drafted, refused?.requeue]).toEqual([["autoMergeOff", "draft"], ["a preview round passed at this head"], true, true, "REBASE", HEAD, false, false])
  })

  test("once every rule holds it owes the ready of the draft it made and auto-merge on again, and nothing is left owed once both went through", () => {
    const drafted = book([set("after: #4", "person")], { drafted: true, requeue: true, requeueMethod: "SQUASH" })
    const owed = owedOf(drafted, allMet(drafted), shown({ draft: true }), OPEN)
    expect([owed.writes, owed.waits, owed.next(drafted, took("ready", "autoMergeOn"))?.drafted, owed.next(drafted, took("ready", "autoMergeOn"))?.requeue, owed.next(drafted, NOTHING_DONE)?.drafted, owed.next(drafted, NOTHING_DONE)?.requeue]).toEqual([["ready", "autoMergeOn"], [], false, false, true, true])
  })

  test("a draft it did not make stays a draft once the rules hold, and auto-merge it did not turn off stays off", () => {
    const rules = book([set("after: #4", "person")], {})
    expect(owedOf(rules, allMet(rules), shown({ draft: true }), OPEN).writes).toEqual([])
  })

  test("the person's hold or a gate keeps it from readying or turning auto-merge on, says so, and owes them still", () => {
    const rules = book([set("after: #4", "person")], { drafted: true, requeue: true, requeueMethod: "SQUASH" })
    const held = owedOf(rules, allMet(rules), shown({ draft: true }), { ...OPEN, held: true })
    const gated = owedOf(rules, allMet(rules), shown({ draft: true }), { ...OPEN, gated: true })
    expect([held.writes, held.waits, held.next(rules, NOTHING_DONE)?.drafted, held.next(rules, NOTHING_DONE)?.requeue, gated.writes, gated.waits]).toEqual([[], [HELD_WORDS], true, true, [], [GATED_WORDS]])
  })

  test("a gated pull request that drifted is put back to draft with auto-merge off, rules or none, and the draft and the way auto-merge merged are kept as Tend's for when the gate lifts", () => {
    const owed = owedOf(null, [], shown({ autoMerge: true, autoMergeMethod: "MERGE" }), { ...OPEN, gated: true })
    const kept = owed.next(NO_RULES, took("draft", "autoMergeOff"))
    expect([owed.writes, kept?.drafted, kept?.requeue, kept?.requeueMethod, owed.next(NO_RULES, took("draft"))?.drafted]).toEqual([["autoMergeOff", "draft"], true, true, "MERGE", true])
  })

  test("its own gates keeping it a draft is said, the ready is still owed, and auto-merge stays off while it stays a draft", () => {
    const rules = book([set("after: #4", "person")], { drafted: true, requeue: true, requeueMethod: "SQUASH" })
    const owed = owedOf(rules, allMet(rules), shown({ draft: true }), { ...OPEN, draftBlocks: ["CI is still running at the head"] })
    expect([owed.writes, owed.waits, owed.next(rules, NOTHING_DONE)?.drafted, owed.next(rules, NOTHING_DONE)?.requeue]).toEqual([[], ["ready: its gates keep it a draft: CI is still running at the head", STILL_DRAFT_WORDS], true, true])
  })

  test("a stack keeps auto-merge off once the pull request is ready", () => {
    const rules = book([set("after: #4", "person")], { requeue: true, requeueMethod: "SQUASH" })
    const owed = owedOf(rules, allMet(rules), shown({}), { ...OPEN, stacked: true })
    expect([owed.writes, owed.waits, owed.next(rules, NOTHING_DONE)?.requeue]).toEqual([[], [STACKED_WORDS], true])
  })

  test("a queued pull request with an unmet rule is taken out of the merge queue before anything else, and kept to go back in once the rules hold", () => {
    const owed = owedOf(unmet, judge(unmet, handFacts({}), new Set()), shown({ queued: true }), OPEN)
    const out = owed.next(unmet, took("dequeue", "draft"))
    expect([owed.writes, out?.requeue, out?.requeueMethod, owed.next(unmet, took("draft"))?.requeue]).toEqual([["dequeue", "draft"], true, "SQUASH", false])
  })

  test("taken out of the queue with auto-merge on, the way auto-merge merged is the one kept", () => {
    const owed = owedOf(unmet, judge(unmet, handFacts({}), new Set()), shown({ queued: true, autoMerge: true, autoMergeMethod: "REBASE" }), OPEN)
    expect([owed.writes, owed.next(unmet, took("dequeue", "autoMergeOff", "draft"))?.requeueMethod]).toEqual([["dequeue", "autoMergeOff", "draft"], "REBASE"])
  })

  test("the person's hold or a gate takes a queued pull request out of the merge queue, and it goes back in once nothing holds it", () => {
    const rules = book([set("after: #4", "person")], { drafted: true })
    const held = owedOf(rules, allMet(rules), shown({ draft: true, queued: true }), { ...OPEN, held: true })
    const gated = owedOf(rules, allMet(rules), shown({ draft: true, queued: true }), { ...OPEN, gated: true })
    const back = held.next(rules, took("dequeue"))!
    const released = owedOf(back, allMet(back), shown({ draft: true }), OPEN)
    expect([held.writes, gated.writes, back.requeue, released.writes]).toEqual([["dequeue"], ["dequeue"], true, ["ready", "autoMergeOn"]])
  })

  test("a dequeue GitHub answered no at this head is not sent again at it", () => {
    const refused = book([set("preview", "person")], { answeredNo: [{ write: "dequeue", head: HEAD, why: "GitHub answered HTTP 422" }] })
    expect(owedOf(refused, judge(refused, handFacts({}), new Set()), shown({ queued: true }), OPEN).writes).toEqual(["draft"])
  })

  test("auto-merge whose way was never kept is said and given up, not owed for ever", () => {
    const rules = book([set("after: #4", "person")], { requeue: true, requeueMethod: null })
    const owed = owedOf(rules, allMet(rules), shown({}), OPEN)
    expect([owed.writes, owed.waits, owed.next(rules, NOTHING_DONE)]).toEqual([[], [UNKEPT_METHOD], expect.objectContaining({ requeue: false })])
  })

  test("rules cleared with nothing left to undo leave no rules behind", () => {
    expect(owedOf(NO_RULES, [], shown({}), OPEN).next(NO_RULES, NOTHING_DONE)).toBeNull()
  })

  test("a wait write is done once: a draft Tend made that the person readied, or auto-merge Tend turned off that the person turned on, is left as it is", () => {
    const waited = book([set("preview", "person")], { drafted: true, requeue: true, requeueMethod: "SQUASH" })
    expect(owedOf(waited, judge(waited, handFacts({}), new Set()), shown({ autoMerge: true, autoMergeMethod: "MERGE" }), OPEN).writes).toEqual([])
  })

  test("a write GitHub answered no to is not owed again at that head, is said, and is owed again once the head moves", () => {
    const no = { write: "draft" as const, head: HEAD, why: "GitHub answered no" }
    const refused = book([set("preview", "person")], { answeredNo: [no] })
    const atHead = owedOf(refused, judge(refused, handFacts({}), new Set()), shown({}), OPEN)
    const moved = owedOf(refused, judge(refused, handFacts({ head: OLD_HEAD }), new Set()), { ...shown({}), head: OLD_HEAD }, OPEN)
    expect([atHead.writes, atHead.waits.includes(answeredWords(no)), moved.writes]).toEqual([[], true, ["draft"]])
  })

  test("auto-merge on that GitHub answered no to gives the requeue up instead of owing it for ever", () => {
    const rules = book([set("after: #4", "person")], { requeue: true, requeueMethod: "SQUASH" })
    const owed = owedOf(rules, allMet(rules), shown({}), OPEN)
    const kept = owed.next(rules, { accepted: [], answeredNo: [{ write: "autoMergeOn", head: HEAD, why: "Pull request is in clean status" }] })
    expect([owed.writes, kept?.requeue, kept?.requeueMethod]).toEqual([["autoMergeOn"], false, null])
  })

  test("what a keep took is applied to the record as it is now: rules the person took away meanwhile are not brought back, and the draft it made is still Tend's", () => {
    const owed = owedOf(unmet, judge(unmet, handFacts({}), new Set()), shown({}), OPEN)
    const kept = owed.next(NO_RULES, took("draft"))
    expect([kept?.rules, kept?.drafted]).toEqual([[], true])
  })
})

describe("the refusal a merge or ready press meets (53bec6d78)", () => {
  test("names the unmet rules, and counts an at-head rule unmet at a head no keep has judged", () => {
    const met = book([set("preview", "person"), set("after: #4", "person")], { unmet: [], judgedAt: OLD_HEAD })
    expect(rulesRefusal(7, met, OLD_HEAD)).toBeNull()
    expect(rulesRefusal(7, met, HEAD)).toContain(": a preview round passed at this head. ")
    expect(rulesRefusal(7, null, HEAD)).toBeNull()
  })
})

describe("the comments Tend posts (06264d13f4)", () => {
  const unmetRules = book([set("note: launch on tuesday, see https://example.test", "tendy:t-1"), set("after: #4", "person")], {})
  const judged = judge(unmetRules, handFacts({}), new Set())

  test("a draft names each unmet rule, who set it and when, and what releases it", () => {
    expect(movedNote(judged, "draft", HEAD, names)?.words).toBe(
      [
        "🌱 Tendy here. I moved this pull request to draft: its merge rules are not all met, and a draft is what keeps GitHub from merging it.",
        "- a note the person must clear, set by fern at 2026-01-04T09:00:00.000Z",
        "- merges after #4, set by the person at 2026-01-04T09:00:00.000Z",
        "It goes back to ready once the person clears the note and #4 merges.",
      ].join("\n"),
    )
  })

  test("auto-merge changes post nothing, and neither does a draft no rule asked for", () => {
    expect([movedNote(judged, "autoMergeOff", HEAD, names), movedNote(judged, "autoMergeOn", HEAD, names), movedNote([], "draft", HEAD, names)]).toEqual([null, null, null])
  })

  test("never carry a note's words, a mention or a link a caller supplied", () => {
    const mentioning: Names = (hand) => (hand === "tendy:t-1" ? "@ana https://example.test" : names(hand))
    const words = [movedNote(judged, "draft", HEAD, mentioning)?.words, changedNote("tendy:t-1", 1, [], unmetRules, [], mentioning)?.words].join("\n")
    expect(words).not.toContain("tuesday")
    expect(words).not.toContain("@ana")
    expect(words).not.toContain("https://")
    expect(inert("@ana https://x")).toBe("@\u200bana https:\u200b//x")
  })

  test("a rule change says what changed and what the pull request waits on now", () => {
    const now = book([set("after: #4", "person"), set("preview", "tendy:t-2")], { unmet: ["a preview round passed at this head"] })
    expect(changedNote("tendy:t-2", 1, [set("after: #4", "person")], now, [], names)?.words).toBe("🌱 Tendy here. Moss changed this pull request's merge rules: added a preview round passed at this head. It now waits on: a preview round passed at this head.")
    expect(changedNote("person", 1, [set("after: #4", "person")], book([], {}), [], names)?.words).toBe("🌱 Tendy here. The person changed this pull request's merge rules: cleared merges after #4. It has no merge rules now.")
    expect(changedNote("person", 1, [set("after: #4", "person")], book([set("after: #4", "person")], {}), [], names)).toBeNull()
  })

  test("a rule its setter's starter cleared says it was cleared for the setter", () => {
    expect(changedNote("tendy:t-1", 1, [set("preview", "tendy:t-2")], book([], {}), ["tendy:t-2"], names)?.words).toBe(
      "🌱 Tendy here. Fern changed this pull request's merge rules: cleared a preview round passed at this head for moss. It has no merge rules now.",
    )
  })
})
