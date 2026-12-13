import { describe, expect, test } from "bun:test"

import { bot, handFacts, HEAD, OLD_HEAD, person, reviewed, TEND } from "../github/fixtures"
import type { Author, Dismissal, PrFacts } from "../github/facts"
import { gates, type GateName } from "./gates"
import { DEFAULT_RULINGS } from "./rulings"

const shut = (facts: PrFacts): readonly GateName[] => gates(facts, DEFAULT_RULINGS).gates.filter((one) => !one.passes).map((one) => one.gate)

const whyOf = (facts: PrFacts, name: GateName): string => gates(facts, DEFAULT_RULINGS).gates.find((one) => one.gate === name)?.why ?? "no such gate"

const dismissed = (review: string, by: Author | null): Dismissal => ({ review, by, was: "CHANGES_REQUESTED" })

const kim = person("kim")

const ana = person("ana")

describe("whether a pull request may land", () => {
  test("an approved, green, clean, ready pull request on the default branch lands, every gate saying why", () => {
    const report = gates(handFacts({}), DEFAULT_RULINGS)
    expect(report.lands).toBe(true)
    expect(report.gates.map((one) => one.gate)).toEqual(["readWhole", "approved", "changesAnswered", "ciGreen", "noConflict", "ready", "unstacked", "notAdr"])
    expect(report.gates.every((one) => one.why !== "")).toBe(true)
  })

  test("the land gate counts an approval only at the pull request's head", () => {
    const facts = handFacts({ reviews: [reviewed("R1", ana, "APPROVED", OLD_HEAD)] })
    expect(shut(facts)).toEqual(["approved"])
    expect(whyOf(facts, "approved")).toBe("its approval is of an older head: a person must approve the head")
  })

  test("an approval from someone with no standing in the repository does not open the land gate", () => {
    const facts = handFacts({ reviews: [{ ...reviewed("R1", ana, "APPROVED", HEAD), association: "OTHER" }] })
    expect(shut(facts)).toEqual(["approved"])
    expect(whyOf(facts, "approved")).toBe("no person with a say in this repository has approved it")
    const both = handFacts({ reviews: [{ ...reviewed("R1", ana, "APPROVED", HEAD), association: "OTHER" }, { ...reviewed("R2", kim, "APPROVED", HEAD), association: "COLLABORATOR" }] })
    expect(shut(both)).toEqual([])
  })

  test("a change request blocks until its reviewer approves later", () => {
    expect(shut(handFacts({ reviews: [reviewed("R1", ana, "APPROVED", HEAD), reviewed("R2", kim, "CHANGES_REQUESTED", OLD_HEAD)] }))).toEqual(["changesAnswered"])
    expect(shut(handFacts({ reviews: [reviewed("R2", kim, "CHANGES_REQUESTED", OLD_HEAD), reviewed("R3", person("KIM"), "APPROVED", HEAD)] }))).toEqual([])
  })

  test("a change request blocks until a person dismisses it", () => {
    const reviews = [reviewed("R1", ana, "APPROVED", HEAD), reviewed("R2", kim, "DISMISSED", OLD_HEAD)]
    expect(shut(handFacts({ reviews, dismissals: [dismissed("R2", person("lee"))] }))).toEqual([])
  })

  test("a new commit never clears a change request", () => {
    const facts = handFacts({ reviews: [reviewed("R2", kim, "CHANGES_REQUESTED", OLD_HEAD), reviewed("R1", ana, "APPROVED", HEAD)] })
    expect(facts.head).not.toBe(OLD_HEAD)
    expect(shut(facts)).toEqual(["changesAnswered"])
    expect(whyOf(facts, "changesAnswered")).toBe("@kim requested changes: it stands until they approve or a person dismisses it")
  })

  test("an approval Tend's own login wrote does not satisfy the land gate, whatever case or [bot] suffix GitHub shows", () => {
    expect([person(TEND), person("Tend-Agent"), bot(`${TEND}[bot]`)].map((by) => shut(handFacts({ reviews: [reviewed("R1", by, "APPROVED", HEAD)] })))).toEqual([["approved"], ["approved"], ["approved"]])
  })

  test("a dismissal Tend's own login made does not clear a change request, told by the dismissal event's actor", () => {
    const reviews = [reviewed("R1", ana, "APPROVED", HEAD), reviewed("R2", kim, "DISMISSED", OLD_HEAD)]
    expect([person(TEND), person("TEND-AGENT[bot]"), bot("merge-bot"), null].map((by) => shut(handFacts({ reviews, dismissals: [dismissed("R2", by)] })))).toEqual([
      ["changesAnswered"],
      ["changesAnswered"],
      ["changesAnswered"],
      ["changesAnswered"],
    ])
  })

  test("a dismissal it cannot count says what the facts prove and the one way left, never that a person could still dismiss it", () => {
    const reviews = [reviewed("R1", ana, "APPROVED", HEAD), reviewed("R2", kim, "DISMISSED", OLD_HEAD)]
    const why = (by: Author | null): string => whyOf(handFacts({ reviews, dismissals: [dismissed("R2", by)] }), "changesAnswered")
    expect([why(person(TEND)), why(bot("merge-bot")), why(null)]).toEqual([
      `@kim's change request was dismissed as @${TEND}, the login Tend works as here, so Tend cannot tell that dismissal from its own and never counts it: Tend may not clear a change request for itself. A dismissed review cannot be dismissed again, so it stands until @kim approves`,
      "@kim's change request was dismissed by the bot @merge-bot, not a person, so it stands until @kim approves",
      "GitHub does not say who dismissed @kim's change request, so it stands until @kim approves",
    ])
    expect(why(person("lee"))).toBe("no change request stands")
    const unknown = handFacts({ tend: null, reviews, dismissals: [dismissed("R2", person("lee"))] })
    expect(whyOf(unknown, "changesAnswered")).toContain("GitHub did not identify Tend's login")
  })

  test("a change request never dismissed and one dismissed as Tend each say their own way out", () => {
    const reviews = [reviewed("R1", ana, "APPROVED", HEAD), reviewed("R2", kim, "DISMISSED", OLD_HEAD), reviewed("R3", person("lee"), "CHANGES_REQUESTED", OLD_HEAD)]
    expect(whyOf(handFacts({ reviews, dismissals: [dismissed("R2", person(TEND))] }), "changesAnswered")).toBe(
      `@lee requested changes: it stands until they approve or a person dismisses it; @kim's change request was dismissed as @${TEND}, the login Tend works as here, so Tend cannot tell that dismissal from its own and never counts it: Tend may not clear a change request for itself. A dismissed review cannot be dismissed again, so it stands until @kim approves`,
    )
  })

  test("Tend's hand is told only by the login GitHub names as Tend's: a reviewer who is not that login counts", () => {
    expect(shut(handFacts({ tend: "another-agent", reviews: [reviewed("R1", person(TEND), "APPROVED", HEAD)] }))).toEqual([])
  })

  test("without Tend's login from GitHub, or with reviews cut short, no approval counts and the gate stays shut", () => {
    expect(shut(handFacts({ tend: null }))).toEqual(["readWhole", "approved"])
    expect(shut(handFacts({ whole: false }))).toEqual(["readWhole"])
  })

  test("the author's own approval and a bot's approval do not count", () => {
    expect(shut(handFacts({ reviews: [reviewed("R1", person("robin"), "APPROVED", HEAD)] }))).toEqual(["approved"])
    expect(shut(handFacts({ reviews: [reviewed("R1", bot("merge-bot"), "APPROVED", HEAD)] }))).toEqual(["approved"])
  })

  test("red or running CI, a conflict or an unknown merge state, and a draft each shut their own gate", () => {
    expect(shut(handFacts({ ci: "red" }))).toEqual(["ciGreen"])
    expect(shut(handFacts({ ci: "running" }))).toEqual(["ciGreen"])
    expect(shut(handFacts({ ci: null }))).toEqual(["ciGreen"])
    expect(shut(handFacts({ mergeable: "CONFLICTING" }))).toEqual(["noConflict"])
    expect(shut(handFacts({ mergeable: "UNKNOWN" }))).toEqual(["noConflict"])
    expect(shut(handFacts({ draft: true }))).toEqual(["ready"])
  })

  test("a stacked draft stays a draft: a pull request whose base is not the default branch does not land", () => {
    const facts = handFacts({ draft: true, baseRef: "robin/base" })
    expect(shut(facts)).toEqual(["ready", "unstacked"])
    expect(whyOf(facts, "unstacked")).toBe("it is stacked on robin/base: it stays a draft until its base is main")
    expect(shut(handFacts({ defaultBranch: null }))).toEqual(["unstacked"])
  })

  test("the ADR gate holds a pull request with the ADR label for a person's merge", () => {
    const facts = handFacts({ labels: ["adr"] })
    expect(shut(facts)).toEqual(["notAdr"])
    expect(whyOf(facts, "notAdr")).toBe("it has the adr label: an ADR lands only on a person's merge")
  })
})
