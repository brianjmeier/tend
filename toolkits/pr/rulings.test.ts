import { describe, expect, test } from "bun:test"
import { decodeWith, refusal, type Json } from "tend"

import { handFacts as factsOf, HEAD, person, reviewed, TEND, threadOf } from "../github/fixtures"
import type { PrFacts } from "../github/facts"
import { gates } from "./gates"
import { owes, unread } from "./owes"
import { DEFAULT_RULINGS, rulingsOf, SETTINGS, type Rulings } from "./rulings"

const handFacts = (changes: Partial<PrFacts>): PrFacts => factsOf({ author: person(TEND), ...changes })

const SCENES: readonly (readonly [string, PrFacts])[] = [
  [
    "approved with feedback",
    handFacts({
      reviews: [reviewed("R1", person("ana"), "APPROVED", HEAD)],
      threads: [threadOf("T1", person("kim"), {})],
    }),
  ],
  ["unapproved", handFacts({ reviews: [] })],
  ["unapproved with feedback", handFacts({ reviews: [], threads: [threadOf("T1", person("kim"), {})] })],
  ["stacked", handFacts({ baseRef: "robin/base" })],
  ["adr", handFacts({ labels: ["adr"] })],
]

const outcomes = (rulings: Rulings): ReadonlyMap<string, string> =>
  new Map(
    SCENES.flatMap(([scene, facts]) => {
      const owed = owes(facts, rulings, [], [])
      return [
        [`${scene}: owes`, JSON.stringify(owed.kind === "owed" ? owed.debts.map((debt) => debt.id) : [])] as const,
        [`${scene}: follow-ups`, JSON.stringify(owed.followUps.map((debt) => debt.id))] as const,
        [`${scene}: unread`, JSON.stringify(unread(facts, rulings, [], []).map((finding) => finding.id))] as const,
        ...gates(facts, rulings).gates.map((one) => [`${scene}: ${one.gate}`, String(one.passes)] as const),
      ]
    }),
  )

const changedBy = (flipped: Partial<Rulings>): readonly string[] => {
  const before = outcomes(DEFAULT_RULINGS)
  const after = outcomes({ ...DEFAULT_RULINGS, ...flipped })
  return [...before].filter(([name, value]) => after.get(name) !== value).map(([name]) => name)
}

describe("the rulings, as a set", () => {
  test("each ruling flipped alone changes exactly the outcomes it names", () => {
    expect({
      followUpsOnceApproved: changedBy({ followUpsOnceApproved: false }),
      landNeedsApproval: changedBy({ landNeedsApproval: false }),
      stackedStayDrafts: changedBy({ stackedStayDrafts: false }),
      adrLabel: changedBy({ adrLabel: "" }),
      readFirst: changedBy({ readFirst: true }),
    }).toEqual({
      followUpsOnceApproved: ["approved with feedback: owes", "approved with feedback: follow-ups"],
      landNeedsApproval: ["unapproved: approved", "unapproved with feedback: approved"],
      stackedStayDrafts: ["stacked: unstacked"],
      adrLabel: ["adr: notAdr"],
      readFirst: ["unapproved with feedback: owes", "unapproved with feedback: unread"],
    })
  })

  test("another ADR label moves the ADR gate to that label", () => {
    const relabelled = { ...DEFAULT_RULINGS, adrLabel: "decision" }
    expect([gates(handFacts({ labels: ["adr"] }), relabelled).lands, gates(handFacts({ labels: ["decision"] }), relabelled).lands]).toEqual([true, false])
  })

  test("every ruling the person can set is a declared setting with a label, its default and a control that can write it", () => {
    expect(SETTINGS.map((one) => [one.id, one.default, one.control.kind])).toEqual([
      ["pr.followUpsOnceApproved", true, "toggle"],
      ["pr.landNeedsApproval", true, "toggle"],
      ["pr.stackedStayDrafts", true, "toggle"],
      ["pr.adrLabel", "adr", "text"],
      ["pr.readFirst", false, "toggle"],
      ["pr.reviewBotOutvotes", true, "toggle"],
      ["pr.protectedReviewers", "", "text"],
      ["pr.dismissalListsFindings", false, "toggle"],
    ])
    expect(SETTINGS.every((one) => one.label.length > 0)).toBe(true)
    expect(SETTINGS.find((one) => one.id === "pr.adrLabel")?.label).toBe("The label that marks an ADR, which lands only with the person's consent")
  })

  test("every ruling that reaches landing or what the Fixer is told asks the person first when pressed on a board", () => {
    expect(SETTINGS.map((one) => [one.id, one.critical?.why ?? null])).toEqual([
      ["pr.followUpsOnceApproved", "it turns reading first off for a pull request once anyone approves it"],
      ["pr.landNeedsApproval", "it decides which pull requests may land without you"],
      ["pr.stackedStayDrafts", "it decides which pull requests may land without you"],
      ["pr.adrLabel", "it decides which pull requests may land without you"],
      ["pr.readFirst", "it decides whether others' comments reach the Fixer before a reader weighs them"],
      ["pr.reviewBotOutvotes", "it decides which change requests Tend dismisses without you"],
      ["pr.protectedReviewers", "it decides which change requests Tend dismisses without you"],
      ["pr.dismissalListsFindings", "it decides which change requests Tend dismisses without you"],
    ])
  })
})

describe("the review bot the gates count", () => {
  const reviewBotOf = (ask: string): string | null => {
    const read = rulingsOf({
      setting: (id, as) => {
        const value: Json = id === "pr.botAsk" ? ask : (SETTINGS.find((one) => one.id === id)?.default ?? null)
        const decoded = decodeWith(as, value)
        return decoded.kind === "decoded" ? { kind: "value", value: decoded.value } : { kind: "refused", refusal: refusal("invalid", decoded.why) }
      },
    })
    return read.kind === "rulings" ? read.rulings.reviewBot : "refused"
  }

  test("is the one bot pr.botAsk names with @, read once with the rulings, and none when it names no single bot", () => {
    expect(["@coderabbitai review", "  @lint-owl[bot] review ", "", "please review", "@lint-owl @spell-cat review"].map(reviewBotOf)).toEqual(["coderabbitai", "lint-owl[bot]", null, null, null])
  })
})
